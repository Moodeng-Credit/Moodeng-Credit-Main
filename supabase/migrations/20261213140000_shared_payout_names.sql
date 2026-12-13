-- Risk check: the "cash-out goes to the same place as another borrower" line now says who and whose address
-- (George 2026-12-13: "I don't know who is the other person, and if we knew then we could ask").
--
-- Before: the line came from fraud_signal_alerts (shared_payout_destination), whose list of accounts is frozen
-- on the day the alert is first written, and the line named nobody. It was also mostly false: the tracer walked
-- through the lender's wallet into the next borrower's cash-out (fixed in trace-loan-fund-flow the same day).
--
-- Now: app_private.shared_payout_lines(p_user) builds the line live from loan_fund_flow, and risk_check_input
-- puts it in fraud_alerts in place of the stored shared_payout_destination alerts. riskVerdict.ts prints an
-- alert type it has no words for as the type itself, so the sentence is the "type": no function redeploy is
-- needed for it to show on the Fund pop-up and the request card. Still a yellow line, never a stop.
--   "loan money ends at the same address as @ana, @ben: 0xaaaa…0001 = this borrower's own GCrypto cash-out address"
--   "loan money was sent to @ben's Moodeng wallet (0xbbbb…0001)"

create or replace function app_private.shared_payout_lines(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with mine as (
    select distinct lower(f.terminal_destination) as d
    from public.loan_fund_flow f
    where f.borrower_user_id = p_user
      and lower(f.terminal_destination) not in (select lower(i.address) from public.flow_ignore_destinations i)
  ),
  x as (
    select m.d,
      left(m.d, 6) || '…' || right(m.d, 4) as short,
      (select array_agg(distinct '@' || coalesce(nullif(u.username, ''), 'no-name'))
         from public.loan_fund_flow f join public.users u on u.id = f.borrower_user_id
        where lower(f.terminal_destination) = m.d and f.borrower_user_id <> p_user and not coalesce(u.is_test, false)) as others,
      (select max(e.label) from public.known_exchange_addresses e where lower(e.address) = m.d) as exchange_label,
      (select max(coalesce(w.exchange, 'exchange')) from public.withdrawals w
        where w.borrower_user_id = p_user and lower(w.destination_address) = m.d) as my_exchange,
      (select max('@' || coalesce(nullif(u.username, ''), 'no-name') || '''s own ' || coalesce(w.exchange, 'exchange') || ' cash-out address')
         from public.withdrawals w join public.users u on u.id = w.borrower_user_id
        where w.borrower_user_id <> p_user and lower(w.destination_address) = m.d) as their_cashout,
      (select max('@' || coalesce(nullif(u.username, ''), 'no-name'))
         from public.wallet_usage_log wl join public.users u on u.id = wl.user_id
        where lower(wl.wallet_address) = m.d and wl.user_id <> p_user and wl.role is distinct from 'lender'
          and not coalesce(u.is_test, false)) as wallet_owner
    from mine m
  ),
  lines as (
    select case
        when x.others is not null then
          'loan money ends at the same address as ' || array_to_string(x.others[1:3], ', ')
          || case when cardinality(x.others) > 3 then ' +' || (cardinality(x.others) - 3) || ' more' else '' end
          || ': ' || x.short || ' = '
          || case
               when x.exchange_label is not null then 'a shared exchange address (' || x.exchange_label || ')'
               when x.my_exchange is not null then 'this borrower''s own ' || x.my_exchange || ' cash-out address'
               when x.their_cashout is not null then x.their_cashout
               when x.wallet_owner is not null then x.wallet_owner || '''s Moodeng wallet'
               else 'an address none of them cash out to with us'
             end
        else 'loan money was sent to ' || x.wallet_owner || '''s Moodeng wallet (' || x.short || ')'
      end as line
    from x
    where x.others is not null or x.wallet_owner is not null
    order by cardinality(x.others) desc nulls last
    limit 3
  )
  select jsonb_agg(jsonb_build_object('type', l.line, 'at', current_date)) from lines l;
$$;

revoke all on function app_private.shared_payout_lines(uuid) from public, anon, authenticated;

create or replace function app_private.risk_check_input(p_user uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  u public.users;
  v_review jsonb;
  v_strong int;
  v_loan_ids text[];
begin
  select * into u from public.users where id = p_user;
  if u.id is null then
    return null;
  end if;

  begin
    v_review := app_private.borrower_review_input(p_user);
  exception when others then
    v_review := null;
  end;

  select coalesce(nullif(btrim(value, ' "'), '')::int, 2) into v_strong
    from public.telegram_bot_settings where key = 'linked_hold_strong_loans';
  v_strong := coalesce(v_strong, 2);

  select array_agg(l.id::text) into v_loan_ids from public.loans l where l.borrower_user_id = p_user;

  return jsonb_strip_nulls(jsonb_build_object(
    'account', jsonb_strip_nulls(jsonb_build_object(
      'joined', u.created_at::date,
      'market', coalesce(u.market, 'PH'),
      'loan_access', u.loan_access_status,
      'account_status', u.account_status,
      'is_test', coalesce(u.is_test, false),
      'ghosted', u.ghosted_at is not null,
      'blocked_for_good', u.blocked_for_good_at is not null,
      'requests_blocked', coalesce(u.loan_requests_blocked, false),
      'didit_id', u.didit_id_status,
      'liveness', u.liveness_status,
      'wallet_face', u.wallet_face_status,
      'whatsapp_verified', u.whatsapp_verified_at is not null,
      'messenger_verified', u.messenger_verified_at is not null,
      'blacklisted', exists (select 1 from public.kyc_blacklist b where b.user_id = p_user))),

    -- Didit: same document / same face / same address as another account, and Didit's own warnings.
    'id_matches', (
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'kind', m.kind, 'severity', m.severity,
               'other', o.username, 'other_status', o.loan_access_status,
               'detail', left(m.detail, 160))) order by m.created_at desc)
        from public.kyc_identity_matches m
        left join public.users o on o.id = case when m.user_a = p_user then m.user_b else m.user_a end
       where (m.user_a = p_user or m.user_b = p_user) and m.kind <> 'didit_warning'),
    'didit_warnings', (
      select to_jsonb(k.warnings) from public.kyc_identities k
       where k.user_id = p_user and coalesce(array_length(k.warnings, 1), 0) > 0
       order by k.session_created_at desc nulls last limit 1),

    -- Same WhatsApp / Facebook / phone / wallet / cash-out / ID with ANY account (the mule check).
    'shared_with', public.funding_links(p_user),
    -- Linked (incl. home internet) to an account that is rejected / ghosted / blocked / overdue.
    'linked_bad', (
      select jsonb_agg(jsonb_build_object('other', x->>'username', 'via', x->'via', 'why', x->>'why'))
        from jsonb_array_elements(public.linked_accounts(p_user)) x
       where coalesce((x->>'bad')::boolean, false)),
    -- Linked to a borrower who is still new (one new borrower per home).
    'linked_new', (select case when jsonb_array_length(h) > 0 then h end from public.linked_hold_links(p_user, v_strong) h),
    'linked_alert', (
      select jsonb_strip_nulls(jsonb_build_object(
               'alerted', a.alerted_at is not null, 'auto_rejected', a.auto_rejected_at is not null,
               'team_cleared', a.team_cleared_at is not null,
               'on_hold', a.hold_at is not null and a.hold_released_at is null))
        from public.linked_account_alerts a where a.user_id = p_user),

    -- Daily fraud scan hits that name this borrower or one of their loans (last 180 days).
    'fraud_alerts', nullif(coalesce(app_private.shared_payout_lines(p_user), '[]'::jsonb) || coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'type', f.signal_type, 'at', f.created_at::date, 'review', f.review_status)) order by f.created_at desc)
        from (select * from public.fraud_signal_alerts f
               where f.created_at > now() - interval '180 days'
                 and f.signal_type not in ('embedded_wallet_grant_stuck', 'shared_payout_destination')
                 and (f.subject_key = p_user::text
                      or f.subject_key = any(coalesce(v_loan_ids, '{}'))
                      or f.details::text like '%' || p_user::text || '%')
               order by f.created_at desc limit 10) f), '[]'::jsonb), '[]'::jsonb),
    'risk_score', (
      select jsonb_build_object('score', r.score, 'band', r.band, 'at', r.computed_at::date)
        from public.risk_scores r where r.user_id = p_user order by r.computed_at desc limit 1),

    'devices', jsonb_build_object(
      'devices', (select count(distinct d.device_hash) from public.auth_device_log d where d.user_id = p_user),
      'device_shared_accounts', (
        select count(distinct d2.user_id) from public.auth_device_log d
          join public.auth_device_log d2 on d2.device_hash = d.device_hash and d2.user_id <> d.user_id
          join public.users o on o.id = d2.user_id and not coalesce(o.is_test, false)
         where d.user_id = p_user),
      'hosting_ip_days', (select count(distinct i.seen_on) from public.auth_ip_log i where i.user_id = p_user and coalesce(i.is_hosting, false)),
      'other_countries', (
        select jsonb_agg(distinct i.country_iso) from public.auth_ip_log i
         where i.user_id = p_user and i.country_iso is not null
           and i.country_iso <> case when coalesce(u.market, 'PH') = 'ID' then 'ID' else 'PH' end)),

    'pre_screening', (v_review -> 'pre_screening') || coalesce((
      select jsonb_strip_nulls(jsonb_build_object('auto_flags', p.auto_check->'flags', 'auto_result', p.auto_check->>'result'))
        from public.pre_screenings p
       where p.user_id = p_user and p.auto_check is not null
       order by p.created_at desc limit 1), '{}'::jsonb),
    'income_documents', v_review -> 'income_documents',
    'proof_reads', (
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'at', q.submitted_at::date, 'team_review', q.review,
               'worry', q.ai_read->'worry', 'lines', q.ai_read->'lines')) order by q.submitted_at desc)
        from (select * from public.proof_requests where user_id = p_user and ai_read is not null
               order by submitted_at desc nulls last limit 3) q),
    -- 30-day bank / e-wallet statements (statement step): read here, not through v_review, so a failed
    -- borrower_review_input never hides them.
    'statements', app_private.statement_facts(p_user),

    'call', jsonb_strip_nulls(jsonb_build_object(
      'booked_for', u.video_call_starts_at,
      'outcome', u.video_call_outcome,
      'moves', (select count(*) from public.call_events e where e.user_id = p_user and e.kind in ('moved', 'team_moved')),
      'no_shows', (select count(*) from public.video_call_no_shows n where n.user_id = p_user and n.active and n.kind = 'no_show'),
      'sheet', (select jsonb_strip_nulls(jsonb_build_object('score', s.score, 'red_flags', left(s.red_flags, 300), 'notes', left(s.notes, 300)))
                  from public.call_screenings s where s.user_id = p_user order by s.updated_at desc nulls last limit 1),
      'transcript_risk', (select t.risk_level from public.call_transcripts t where t.user_id = p_user and t.risk_level is not null
                           order by t.received_at desc limit 1),
      'brief_watch', (select b.brief->'watch' from public.call_briefs b where b.user_id = p_user order by b.created_at desc limit 1))),

    'loan_history', v_review -> 'loan_history',
    'recent_loans', v_review -> 'recent_loans',
    'ai_review', (
      select jsonb_strip_nulls(jsonb_build_object('verdict', r.verdict, 'repay_chance', r.repay_chance, 'flags', r.flags, 'at', r.created_at::date))
        from public.borrower_ai_reviews r where r.user_id = p_user order by r.created_at desc limit 1)
  ));
end;
$function$;

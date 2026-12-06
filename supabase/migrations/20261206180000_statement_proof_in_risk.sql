-- Statements count as proof of income (George 2026-12-06). A borrower uploaded a 30-day GCash statement in the
-- loan-request statement step (public.borrower_statements, status 'complete') and two minutes later the pre-fund
-- risk check said "no proof of income anywhere yet": app_private.risk_check_input only read income documents and
-- proof requests, never borrower_statements. app_private.borrower_review_input (the AI borrower read behind
-- borrower_ai_reviews) had the same gap. Both now carry a 'statements' fact (the latest 3), which riskVerdict.ts
-- check 8 reads and which goes to the AI with the rest of the facts.
--
-- Also: a full card in the Telegram Pre Screening group for each finished statement that has files, like the card
-- for proof sent on Messenger. When a statement leaves 'open' (statement_submit → complete / partial / alternative,
-- statement_mark → no_statement) the trigger asks kyc-cross-check {"statement_card": id}, which claims the row
-- (team_posted_at, once per statement), posts the card and saves where it went (team_card).
--
-- DEPLOY ORDER: kyc-cross-check first (it must know "statement_card"; an unknown body falls through to the full
-- Didit cross-check), then this migration.
--
-- Both function bodies below are the LIVE bodies (pg_get_functiondef, 2026-12-06) with only the 'statements' key
-- added.

-- 1) The fact ------------------------------------------------------------------------------------------------------
create or replace function app_private.statement_facts(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'at', coalesce(s.submitted_at, s.created_at)::date,
           'context', s.context,
           'status', s.status,
           'source_app', s.source_app,
           'income_in_php', s.income_in_php,
           'days_covered', s.days_covered,
           'bet_total_php', s.bet_total_php,
           'bet_days', s.bet_days,
           'lender_out_php', s.lender_out_php,
           'holder_match', s.holder_match,
           'holder_said_mine', s.holder_said_mine,
           'unlock', s.unlock,
           'route', s.route,
           'problems', case when coalesce(cardinality(s.problems), 0) > 0 then to_jsonb(s.problems) end))
         order by coalesce(s.submitted_at, s.created_at) desc)
    from (select * from public.borrower_statements s
           where s.user_id = p_user
             and (s.status in ('complete', 'partial') or jsonb_array_length(coalesce(s.files, '[]'::jsonb)) > 0)
           order by coalesce(s.submitted_at, s.created_at) desc
           limit 3) s
$function$;
revoke all on function app_private.statement_facts(uuid) from public, anon, authenticated;

-- 2) The risk check input (live body + 'statements') ----------------------------------------------------------------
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
    'fraud_alerts', (
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'type', f.signal_type, 'at', f.created_at::date, 'review', f.review_status)) order by f.created_at desc)
        from (select * from public.fraud_signal_alerts f
               where f.created_at > now() - interval '180 days'
                 and f.signal_type <> 'embedded_wallet_grant_stuck'
                 and (f.subject_key = p_user::text
                      or f.subject_key = any(coalesce(v_loan_ids, '{}'))
                      or f.details::text like '%' || p_user::text || '%')
               order by f.created_at desc limit 10) f),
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

-- 3) The AI borrower read input (live body + 'statements') ----------------------------------------------------------
create or replace function app_private.borrower_review_input(p_user uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  u public.users;
  v_ceiling jsonb;
  v_team public.borrower_limit_ceilings;
  v_ps jsonb;
  v_docs jsonb;
  v_loans jsonb;
  v_hist jsonb;
  v_next jsonb;
begin
  select * into u from public.users where id = p_user;
  if u.id is null then
    return null;
  end if;

  begin
    v_ceiling := app_private.limit_ceiling(p_user);
  exception when others then
    v_ceiling := null;
  end;
  select * into v_team from public.borrower_limit_ceilings where user_id = p_user;

  select jsonb_strip_nulls(jsonb_build_object(
      'graded', p.graded_at::date,
      'score', p.score,
      'verdict', p.verdict,
      'team_decision', p.team_decision,
      'repay_chance', p.repay_chance,
      'summary', left(p.grade->>'summary', 400),
      'flags', p.grade->'flags',
      'income_proof', jsonb_strip_nulls(jsonb_build_object(
        'type', p.grade->'income'->'read'->>'doc_type',
        'monthly_in_php', p.grade->'income'->'read'->>'monthly_in',
        'net_pay_php', p.grade->'income'->'read'->>'net_pay',
        'months_covered', p.grade->'income'->'read'->>'months_covered',
        'score_of_10', p.grade->'income'->>'score',
        'note', left(p.grade->'income'->>'note', 240))),
      'said_money', (select left(x->>'transcript', 240) from jsonb_array_elements(case when jsonb_typeof(p.grade->'answers') = 'array' then p.grade->'answers' else '[]'::jsonb end) x where x->>'q' = 'money_q1' limit 1),
      'backup_plan', (select left(x->>'transcript', 200) from jsonb_array_elements(case when jsonb_typeof(p.grade->'answers') = 'array' then p.grade->'answers' else '[]'::jsonb end) x where x->>'q' = 'money_q2' limit 1),
      'employment_proof', (select (x->>'score') || '/10 ' || left(x->>'note', 200) from jsonb_array_elements(case when jsonb_typeof(p.grade->'answers') = 'array' then p.grade->'answers' else '[]'::jsonb end) x where x->>'q' = 'coe' limit 1),
      'borrowed_before', (select left(x->>'transcript', 200) from jsonb_array_elements(case when jsonb_typeof(p.grade->'answers') = 'array' then p.grade->'answers' else '[]'::jsonb end) x where x->>'q' = 'borrowed' limit 1),
      'medical', p.grade->'medical'->>'note'))
  into v_ps
  from public.pre_screenings p
  where p.user_id = p_user and p.grade is not null
  order by p.graded_at desc nulls last
  limit 1;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'at', d.created_at::date,
      'type', d.doc_type,
      'verdict', d.verdict,
      'risk', d.risk,
      'score', d.score,
      'team_decision', d.decision,
      'monthly_php', app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type),
      'net_pay', d.metrics->>'net_pay',
      'months_covered', d.metrics->>'months_covered',
      'repay_chance', d.repay_chance,
      'flags', (select jsonb_agg(f->>'code') from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f),
      'note', left(d.ai_note, 200))) order by d.created_at desc), '[]'::jsonb)
  into v_docs
  from (select * from public.income_documents where user_id = p_user and status = 'done' order by created_at desc limit 6) d;

  select jsonb_build_object(
      'funded', count(*),
      'repaid', count(*) filter (where l.repayment_status::text = 'Paid'),
      'repaid_on_time', count(*) filter (where l.repayment_status::text = 'Paid' and coalesce(app_private.is_loan_repaid_on_time(l), false)),
      'repaid_late', count(*) filter (where l.repayment_status::text = 'Paid' and not coalesce(app_private.is_loan_repaid_on_time(l), false)),
      'open', count(*) filter (where l.repayment_status is null or l.repayment_status::text <> 'Paid'),
      'open_past_due', count(*) filter (where (l.repayment_status is null or l.repayment_status::text <> 'Paid') and now() >= app_private.loan_past_due_at(l)),
      'open_due_within_24h', count(*) filter (where (l.repayment_status is null or l.repayment_status::text <> 'Paid') and now() < app_private.loan_past_due_at(l) and app_private.loan_past_due_at(l) <= now() + interval '24 hours'),
      'largest_usd', max(l.loan_amount))
  into v_hist
  from public.loans l
  where l.borrower_user_id = p_user and l.loan_status::text = 'Lent' and l.refunded_at is null;

  select coalesce(jsonb_agg(x order by x->>'funded' desc), '[]'::jsonb) into v_loans
  from (
    select jsonb_strip_nulls(jsonb_build_object(
        'usd', l.loan_amount,
        'reason', left(l.reason, 160),
        'funded', l.funded_at::date,
        'due', l.due_date::date,
        'repaid', l.repaid_at::date,
        'status', coalesce(l.repayment_status::text, 'open'),
        'on_time', case when l.repayment_status::text = 'Paid' then coalesce(app_private.is_loan_repaid_on_time(l), false) end,
        'days_held', case when l.repaid_at is not null and l.funded_at is not null then round(extract(epoch from (l.repaid_at - l.funded_at)) / 86400.0, 1) end)) x
    from public.loans l
    where l.borrower_user_id = p_user and l.loan_status::text = 'Lent' and l.refunded_at is null
    order by l.funded_at desc nulls last
    limit 8
  ) s;

  select jsonb_build_object('verdict', r.verdict, 'timing', r.timing, 'afford', r.afford, 'reasons', r.reasons, 'at', r.created_at::date)
  into v_next
  from public.repay_next_loan_reads r where r.user_id = p_user order by r.created_at desc limit 1;

  return jsonb_strip_nulls(jsonb_build_object(
    'on_tiers', (u.created_at >= timestamptz '2026-09-01 00:00:00+07' and coalesce(u.market, '') <> 'ID'),
    'joined', u.created_at::date,
    'market', coalesce(u.market, 'PH'),
    'approved', u.loan_access_status,
    'limit_usd', u.cs,
    'growth_paused', u.credit_progression_paused,
    'job', left(u.profession, 120),
    'income_type', u.income_type,
    'signup_income_band_usd', u.monthly_income,
    'signup_expenses_band_usd', u.monthly_expenses,
    'other_income', left(u.other_income, 120),
    'payday', nullif(concat_ws(' ', u.payday_type, u.payday_start, u.payday_end), ''),
    'age', u.about_age,
    'kids', u.about_kids,
    'tier', v_ceiling,
    'team_tier_note', left(v_team.note, 400),
    'team_tier_set_at', v_team.set_at::date,
    'pre_screening', v_ps,
    'income_documents', v_docs,
    -- 30-day bank / e-wallet statements they uploaded (money in, betting, other lenders).
    'statements', app_private.statement_facts(p_user),
    'loan_history', v_hist,
    'recent_loans', v_loans,
    'last_repay_next_read', v_next));
end;
$function$;

-- 4) The Pre Screening card: once per statement --------------------------------------------------------------------
alter table public.borrower_statements
  add column if not exists team_posted_at timestamptz,
  add column if not exists team_card jsonb;
comment on column public.borrower_statements.team_posted_at is
  'When kyc-cross-check {"statement_card": id} claimed this statement for its Pre Screening card (once per statement; reset to null when the post failed).';
comment on column public.borrower_statements.team_card is
  'Where the Pre Screening card went: {"chat": .., "msg": ..}, or {"skipped": reason}.';

-- Fires once, when a statement leaves 'open' with files on it. Never blocks the borrower's submit: any error is a
-- warning. SECURITY DEFINER (owner postgres) so it reads the vault whoever submits.
create or replace function app_private.statement_finished_card()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    if jsonb_array_length(coalesce(new.files, '[]'::jsonb)) > 0 and new.team_posted_at is null then
      perform net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1)
          || '/functions/v1/kyc-cross-check',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
        ),
        body := jsonb_build_object('statement_card', new.id),
        timeout_milliseconds := 60000
      );
    end if;
  exception when others then
    raise warning 'statement card not requested: %', sqlerrm;
  end;
  return null;
end;
$function$;
revoke all on function app_private.statement_finished_card() from public, anon, authenticated;

drop trigger if exists borrower_statements_finished_card on public.borrower_statements;
create trigger borrower_statements_finished_card
  after update of status on public.borrower_statements
  for each row
  when (old.status = 'open' and new.status <> 'open')
  execute function app_private.statement_finished_card();

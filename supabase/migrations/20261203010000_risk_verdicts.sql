-- One risk verdict per borrower (George 2026-12-02: "a single AI system, check for fraud clues, for mule accounts,
-- sum up AI history of income documents, crosscheck if they are mule for other users using same WhatsApp and
-- Facebook… 1 by 1 by 1… tell us before we fund them and before the call").
--
-- Nothing new is detected here: app_private.risk_check_input(user) gathers what the existing checks already found
-- (Didit ID matches, funding_links, linked_accounts, linked holds, fraud_signal_alerts, risk_scores, devices/IP,
-- pre-screening, every income-doc AI read, proof-link AI reads, the call sheet, loan history, the AI borrower read)
-- into one JSON. _shared/riskVerdict.ts turns it into an ordered checklist + 🟢/🟡/🔴 and an AI summary, and saves
-- each run in public.risk_verdicts:
--   stage 'pre_call' = the secondary warning on the "📋 Call in N min" team post,
--   stage 'pre_fund' = the final warning on the new-request card and in the Fund window,
--   stage 'manual'   = "Run the check again" in the Fund window.
-- Advisory: it never rejects, holds or blocks anyone. A 🔴 in the Fund window needs a tick, like funding_links.

create table if not exists public.risk_verdicts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  stage text not null check (stage in ('pre_call', 'pre_fund', 'manual')),
  loan_id uuid,
  verdict text not null check (verdict in ('go', 'careful', 'stop')),
  rule_verdict text not null check (rule_verdict in ('go', 'careful', 'stop')),
  checks jsonb not null default '[]'::jsonb,
  ai jsonb,
  model text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists risk_verdicts_user_idx on public.risk_verdicts (user_id, created_at desc);
create index if not exists risk_verdicts_loan_idx on public.risk_verdicts (loan_id) where loan_id is not null;
alter table public.risk_verdicts enable row level security;
-- Team-only: read and written by edge functions with the service role (no policies = no browser access).
revoke all on public.risk_verdicts from anon, authenticated;

create or replace function app_private.risk_check_input(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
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
$$;

create or replace function public.risk_check_input_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select app_private.risk_check_input(p_user) $$;

revoke all on function app_private.risk_check_input(uuid) from public, anon, authenticated;
revoke all on function public.risk_check_input_for(uuid) from public, anon, authenticated;
grant execute on function public.risk_check_input_for(uuid) to service_role;

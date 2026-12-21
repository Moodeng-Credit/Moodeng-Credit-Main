-- Someone is sick: four quick questions on the loan request (George, 2026-12-15).
--
-- Loans for a sick person went out without anyone asking how bad it is. New people are asked in the pre-screening;
-- a returning borrower never was. When the reason they typed mentions illness the
-- form now asks: who, how serious, more costs to come, who else pays (src/lib/sickReason.ts). One tap each.
--
-- Health information, so NOT on public.loans (open requests there are readable by everyone): its own table, no
-- client access at all. Written only by save_loan_sick_answers (their own open request), read only by admins
-- (admin_loan_sick_answers), the AI borrower read and the risk check. Goes with the request when that is deleted.
--
-- Nothing here approves, blocks or holds a request: the team sees the answers and decides.
-- No trigger on loans (a borrower-invoked trigger that touched app_private broke every request on 2026-11-25).
--
-- ORDER: deploy loan-request-telegram-notification FIRST. An older copy does not know the action 'sick_answers' and would
-- treat it as a new request (a second team card and lender post).
-- TURN OFF: update public.telegram_bot_settings set value = 'off' where key = 'sick_questions';
--
-- Safe to run twice.
-- ROLLBACK: re-run the previous app_private.borrower_review_input (20261206180000 or later), app_private.risk_check_input
--   (20261213140000) and public.admin_borrower_tier_panel, then drop the functions and the table made here.

set lock_timeout = '5s';

-- ── 1. The answers ──
create table if not exists public.loan_sick_answers (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  who text not null check (who in ('me', 'child', 'parent', 'partner', 'other', 'nobody')),
  severity text check (severity in ('better', 'treated', 'hospital', 'long_term', 'rather_not')),
  more_costs text check (more_costs in ('none', 'under_2k', '2k_10k', 'over_10k', 'not_sure')),
  payer text check (payer in ('family', 'insurance', 'charity', 'no_one')),
  created_at timestamptz not null default now(),
  -- "No one is sick" ends the questions; anyone else = all of them answered.
  constraint loan_sick_answers_complete check (
    (who = 'nobody' and severity is null and more_costs is null and payer is null)
    or (who <> 'nobody' and severity is not null and more_costs is not null and payer is not null))
);
create index if not exists loan_sick_answers_user_idx on public.loan_sick_answers (user_id);
alter table public.loan_sick_answers enable row level security;
revoke all on public.loan_sick_answers from public, anon, authenticated;

-- The switch: telegram_bot_settings.sick_questions ('on' / 'off'). Off = the form asks nothing.
insert into public.telegram_bot_settings (key, value) values ('sick_questions', 'on') on conflict (key) do nothing;
create or replace function public.sick_questions_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'sick_questions'), false);
$$;
revoke all on function public.sick_questions_on() from public, anon;
grant execute on function public.sick_questions_on() to authenticated;

-- ── 2. The team's line under the request card (loan-request-telegram-notification, action 'sick_answers') ──
create or replace function private.sick_answers_followup(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'vault', 'net'
as $$
declare
  project_url text;
  service_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1;
  select decrypted_secret into service_key from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1;
  if project_url is null or service_key is null then
    raise warning 'Sick-person follow-up skipped: Supabase project URL or secret key missing from vault.';
    return;
  end if;
  perform net.http_post(
    url := project_url || '/functions/v1/loan-request-telegram-notification',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
    body := jsonb_build_object('loanId', p_loan_id, 'action', 'sick_answers'),
    -- the function waits up to ~6 s for the card's id before it posts
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function private.sick_answers_followup(uuid) from public, anon, authenticated;

-- ── 3. Saved by the borrower, for their own open request, once ──
create or replace function public.save_loan_sick_answers(
  p_loan_id uuid, p_who text, p_severity text default null, p_more_costs text default null, p_payer text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  saved int;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.loans l
    where l.id = p_loan_id and l.borrower_user_id = me and l.loan_status = 'Requested'
  ) then
    raise exception 'Not your request' using errcode = '42501';
  end if;
  -- The table's own checks refuse an unknown or a missing answer. The first answers stand.
  insert into public.loan_sick_answers (loan_id, user_id, who, severity, more_costs, payer)
  values (p_loan_id, me, p_who, p_severity, p_more_costs, p_payer)
  on conflict (loan_id) do nothing;
  get diagnostics saved = row_count;
  if saved = 1 then
    begin
      perform private.sick_answers_followup(p_loan_id);
    exception when others then
      raise warning 'sick-person follow-up not sent: %', sqlerrm;
    end;
  end if;
  return true;
end;
$$;
revoke all on function public.save_loan_sick_answers(uuid, text, text, text, text) from public, anon;
grant execute on function public.save_loan_sick_answers(uuid, text, text, text, text) to authenticated;

-- ── 4. Read by the team (Fund popup) and by the AI reads ──
create or replace function public.admin_loan_sick_answers(p_loan_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'reason', l.reason,
      'answers', (select jsonb_build_object('who', s.who, 'severity', s.severity, 'more_costs', s.more_costs, 'payer', s.payer, 'at', s.created_at)
                    from public.loan_sick_answers s where s.loan_id = l.id))
    from public.loans l where l.id = p_loan_id);
end;
$$;
revoke all on function public.admin_loan_sick_answers(uuid) from public, anon;
grant execute on function public.admin_loan_sick_answers(uuid) to authenticated;

-- The answers in plain words for the AI reads; null when there are none.
create or replace function app_private.loan_sick_facts(p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.who = 'nobody' then jsonb_build_object('who', 'they say nobody is sick') else jsonb_build_object(
    'who', case s.who when 'me' then 'the borrower' when 'other' then 'another relative or friend' else 'their ' || s.who end,
    'how_serious', case s.severity when 'better' then 'getting better' when 'treated' then 'still being treated'
      when 'hospital' then 'in the hospital now' when 'long_term' then 'a long-term illness' else 'would rather not say' end,
    'more_costs_to_come', case s.more_costs when 'none' then 'none' when 'under_2k' then 'under 2,000 pesos'
      when '2k_10k' then '2,000 to 10,000 pesos' when 'over_10k' then 'over 10,000 pesos' else 'not sure' end,
    'who_else_pays', case s.payer when 'family' then 'family helps' when 'insurance' then 'insurance or PhilHealth'
      when 'charity' then 'government or charity' else 'no one else' end) end
  from public.loan_sick_answers s where s.loan_id = p_loan;
$$;
revoke all on function app_private.loan_sick_facts(uuid) from public, anon, authenticated;

-- Their newest request still waiting for a yes; null when there is none. Never raises (the AI reads go on without it).
create or replace function app_private.open_loan_request_facts(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select jsonb_strip_nulls(jsonb_build_object(
      'usd', l.loan_amount,
      'reason', left(l.reason, 240),
      'asked', l.created_at::date,
      'due', l.due_date::date,
      'sick_person', app_private.loan_sick_facts(l.id)))
    from public.loans l
    where l.borrower_user_id = p_user and l.loan_status::text = 'Requested'
    order by l.created_at desc
    limit 1);
exception when others then
  return null;
end;
$$;
revoke all on function app_private.open_loan_request_facts(uuid) from public, anon, authenticated;

-- ── 5. The AI borrower read: the request waiting for a yes (its reason was never in there: only sent loans were) ──
-- Live text of 2026-12-15 + the open_request line and recent_loans.sick_person.
CREATE OR REPLACE FUNCTION app_private.borrower_review_input(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'sick_person', app_private.loan_sick_facts(l.id),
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
    -- The request waiting for a yes: its reason and, for a sick-person reason, their answers (20261215120000).
    'open_request', app_private.open_loan_request_facts(p_user),
    'last_repay_next_read', v_next));
end;
$function$;

-- ── 6. The risk check gets the same open_request. Live text of 2026-12-15 + one line. ──
CREATE OR REPLACE FUNCTION app_private.risk_check_input(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'open_request', v_review -> 'open_request',
    'ai_review', (
      select jsonb_strip_nulls(jsonb_build_object('verdict', r.verdict, 'repay_chance', r.repay_chance, 'flags', r.flags, 'at', r.created_at::date))
        from public.borrower_ai_reviews r where r.user_id = p_user order by r.created_at desc limit 1)
  ));
end;
$function$;

-- ── 7. Fund popup: a request newer than the last AI read makes that read old, so it is asked again. ──
-- Live text of 2026-12-15 + the request's own time.
CREATE OR REPLACE FUNCTION public.admin_borrower_tier_panel(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_review jsonb;
  v_changed timestamptz;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select greatest(
      (select max(greatest(d.created_at, coalesce(d.decided_at, d.created_at))) from public.income_documents d where d.user_id = p_user and d.status = 'done'),
      (select max(greatest(coalesce(l.funded_at, '-infinity'::timestamptz), coalesce(l.repaid_at, '-infinity'::timestamptz))) from public.loans l where l.borrower_user_id = p_user),
      -- A request newer than the read: the read has not seen its reason (or their sick-person answers) yet.
      (select max(greatest(l.created_at, coalesce(s.created_at, l.created_at))) from public.loans l
         left join public.loan_sick_answers s on s.loan_id = l.id
        where l.borrower_user_id = p_user and l.loan_status::text = 'Requested'),
      (select c.set_at from public.borrower_limit_ceilings c where c.user_id = p_user))
  into v_changed;
  select jsonb_build_object(
      'tier_suggested', r.tier_suggested, 'tier_now', r.tier_now, 'repay_chance', r.repay_chance,
      'verdict', r.verdict, 'summary', r.summary, 'reasons', r.reasons, 'flags', r.flags,
      'lessons_live', r.lessons_live, 'made_by', r.made_by, 'at', r.created_at,
      'stale', coalesce(v_changed > r.created_at, false))
  into v_review
  from public.borrower_ai_reviews r where r.user_id = p_user order by r.created_at desc limit 1;
  return jsonb_build_object(
    'input', app_private.borrower_review_input(p_user),
    'review', v_review,
    'tiers', jsonb_build_array(
      jsonb_build_object('id', 'g1', 'name', 'No loan', 'cap', 10, 'band', 'under ₱10,000'),
      jsonb_build_object('id', 'g2', 'name', 'Starter', 'cap', 25, 'band', '₱10,000–14,000'),
      jsonb_build_object('id', 'g3', 'name', 'Core', 'cap', 35, 'band', '₱14,000–20,000'),
      jsonb_build_object('id', 'g4', 'name', 'Growth', 'cap', 60, 'band', '₱20,000–25,000'),
      jsonb_build_object('id', 'g5', 'name', 'Prime', 'cap', 80, 'band', 'over ₱25,000')));
end;
$function$;

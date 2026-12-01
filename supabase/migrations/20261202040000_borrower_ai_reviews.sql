-- AI borrower reviews + the "why this tier" panel in the Fund popup (George, 2026-12-01).
--
-- 1. public.ai_brain_lessons: the ONE place the AIs' learned lessons live (the weekly learning job
--    proposes them, the team approves them; only status 'live' lessons are ever put in a prompt).
-- 2. public.borrower_ai_reviews: every AI read of a borrower (suggested tier, repay chance, verdict,
--    reasons). ADVISORY ONLY: nothing here writes a tier or a limit. Only the panel's "Change tier"
--    (public.admin_set_limit_ceiling, a person's tap with a reason) does.
-- 3. app_private.borrower_review_input(user): everything the AI and the panel read, in one jsonb
--    (no names, phones, emails or wallet addresses).
-- 4. public.admin_borrower_tier_panel(user): the panel's single call (admins only).
--
-- No triggers on loans or users. Read-only for borrowers (RLS on, no policies).
-- ROLLBACK: drop function public.admin_borrower_tier_panel(uuid); drop function
-- app_private.borrower_review_input(uuid); drop table public.borrower_ai_reviews; drop table public.ai_brain_lessons;

create table if not exists public.ai_brain_lessons (
  id uuid primary key default gen_random_uuid(),
  area text not null default 'lending' check (area in ('lending', 'tier', 'repay', 'prescreen')),
  lesson text not null check (length(lesson) between 5 and 400),
  evidence jsonb,
  status text not null default 'proposed' check (status in ('proposed', 'live', 'retired')),
  source text not null default 'weekly',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
alter table public.ai_brain_lessons enable row level security;
create index if not exists ai_brain_lessons_status_idx on public.ai_brain_lessons (status, created_at desc);

create table if not exists public.borrower_ai_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  tier_now text,
  tier_suggested text check (tier_suggested is null or tier_suggested in ('g1', 'g2', 'g3', 'g4', 'g5')),
  repay_chance integer check (repay_chance is null or repay_chance between 0 and 100),
  verdict text check (verdict is null or verdict in ('lend', 'careful', 'hold')),
  summary text,
  reasons jsonb,
  flags jsonb,
  -- facts at the time of the review, so the weekly learning job only scores reads made BEFORE a loan was funded
  funded_loans_before integer,
  lessons_live integer,
  model text,
  made_by text not null default 'admin' check (made_by in ('admin', 'batch')),
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.borrower_ai_reviews enable row level security;
create index if not exists borrower_ai_reviews_user_idx on public.borrower_ai_reviews (user_id, created_at desc);

create or replace function app_private.borrower_review_input(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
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
      'open_past_due', count(*) filter (where (l.repayment_status is null or l.repayment_status::text <> 'Paid') and l.due_date < now()),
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
    'loan_history', v_hist,
    'recent_loans', v_loans,
    'last_repay_next_read', v_next));
end;
$$;

revoke all on function app_private.borrower_review_input(uuid) from public, anon, authenticated;

-- The edge functions' door to the facts above (service role only; app_private is not exposed).
create or replace function public.borrower_review_input_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select app_private.borrower_review_input(p_user);
$$;
revoke all on function public.borrower_review_input_for(uuid) from public, anon, authenticated;
grant execute on function public.borrower_review_input_for(uuid) to service_role;

-- Who the batch reads next: approved real borrowers with no AI read yet, or whose last read is older
-- than p_days. Never-read first, then the oldest. Service role only.
create or replace function public.borrower_reviews_due(p_limit integer default 10, p_days integer default 7)
returns table (user_id uuid)
language sql
stable
security definer
set search_path to ''
as $$
  select u.id
  from public.users u
  left join lateral (
    select max(r.created_at) as last_at from public.borrower_ai_reviews r where r.user_id = u.id
  ) r on true
  where u.loan_access_status = 'approved'
    and coalesce(u.is_test, false) = false
    and coalesce(u.user_role, '') <> 'lender'
    and (r.last_at is null or r.last_at < now() - make_interval(days => greatest(coalesce(p_days, 7), 1)))
  order by r.last_at nulls first, u.created_at
  limit least(greatest(coalesce(p_limit, 10), 1), 40);
$$;
revoke all on function public.borrower_reviews_due(integer, integer) from public, anon, authenticated;
grant execute on function public.borrower_reviews_due(integer, integer) to service_role;

-- Nightly refresh switch (loan-weekly-digest event 'ai_review_batch'): off until the team turns it on.
insert into public.telegram_bot_settings (key, value) values ('ai_review_batch', 'off')
on conflict (key) do nothing;

-- Nightly refresh, 02:00-05:59 Bangkok every 15 minutes, 8 borrowers a call. Checks the switch and
-- whether anyone is due IN SQL first, so an off switch or an empty queue costs no HTTP call.
create or replace function private.ai_review_batch_tick()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce((select value from public.telegram_bot_settings where key = 'ai_review_batch'), 'off') <> 'on' then
    return;
  end if;
  if not exists (select 1 from public.borrower_reviews_due(1, 7)) then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)),
    body := jsonb_build_object('event', 'ai_review_batch', 'limit', 8),
    timeout_milliseconds := 150000);
end;
$$;
revoke all on function private.ai_review_batch_tick() from public, anon, authenticated;

select cron.unschedule('ai-review-batch') where exists (select 1 from cron.job where jobname = 'ai-review-batch');
select cron.schedule('ai-review-batch', '*/15 19-22 * * *', $cron$select private.ai_review_batch_tick()$cron$);

-- The Fund popup's panel: the facts above + the latest AI read + the tier choices. Admins only.
create or replace function public.admin_borrower_tier_panel(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_review jsonb;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select jsonb_build_object(
      'tier_suggested', r.tier_suggested, 'tier_now', r.tier_now, 'repay_chance', r.repay_chance,
      'verdict', r.verdict, 'summary', r.summary, 'reasons', r.reasons, 'flags', r.flags,
      'lessons_live', r.lessons_live, 'made_by', r.made_by, 'at', r.created_at)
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
$$;

revoke all on function public.admin_borrower_tier_panel(uuid) from public, anon;
grant execute on function public.admin_borrower_tier_panel(uuid) to authenticated;

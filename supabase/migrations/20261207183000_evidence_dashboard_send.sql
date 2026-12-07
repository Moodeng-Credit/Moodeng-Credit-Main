-- Evidence record, phase 4 follow-up (owner request, 2026-12-07): the dashboard's "electric bill" and "GScore" cards can
-- be sent. Behind the evidence_dashboard switch (20261207100000; default off). With the switch off the app never calls
-- any of this and nothing changes. No rule, limit, tier, score or decision reads anything here.
--
-- The phone uploads the photo to its own folder in the private income-docs bucket (<user id>/evidence/<card>-<id>.<ext>;
-- the pre-screenings bucket only takes files for an open pre-screening), then calls check-loan-input kind
-- evidence_card_read (supabase/functions/_shared/evidenceCardRead.ts). The server reads it with the same reader sign-up
-- uses and writes the result to public.borrower_evidence itself (service role): the phone never writes a result.
--
-- 1) public.evidence_card_attempts: one row per dashboard upload that was let through to a read (user, card, path,
--    readable once read). RLS on, no policies, no grants: only the service role and the functions below touch it.
-- 2) public.evidence_card_begin(p_user, p_card, p_path) → jsonb {ok, id?, reason?}. Service role only. The gate for one
--    read: the evidence_dashboard switch is on for them, not the Indonesia track, card bill | gscore, and at most 6
--    reads per card per person per day (Asia/Manila). Counted and recorded in one step (locked per person and card),
--    BEFORE the AI read, so a failed read still counts.
-- 3) public.evidence_card_call(p_user) → jsonb {ok, reason?}. Service role only. "Show it to us in your call" after 3
--    GScore screenshots that could not be read: debts:gscore {status: 'call', shown_in_call_needed: true}, source
--    dashboard (the shape public.evidence_signup_save stores). Never overwrites a GScore that was read.
-- 4) public.evidence_dashboard_cards(), rebuilt from 20261207170000 with two changes:
--      bill        also true when the server read a bill from the dashboard (borrower_evidence bills:bill, readable)
--      gscore_call NEW boolean: they chose "Show it to us in your call" on the dashboard (the card hides; it is not done)
--    Everything else is exactly as in 20261207170000.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. Edge function: check-loan-input (redeploy).
-- ROLLBACK: re-create public.evidence_dashboard_cards() from 20261207170000;
--           drop function public.evidence_card_begin(uuid, text, text); drop function public.evidence_card_call(uuid);
--           drop table public.evidence_card_attempts;
--           (rows with key bills:bill or source dashboard in borrower_evidence are harmless records)
-- Tests: supabase/tests/evidence_dashboard_send.test.sql.

-- 1) Attempts ----------------------------------------------------------------------------------------------------
create table if not exists public.evidence_card_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  card text not null check (card in ('bill', 'gscore')),
  path text not null check (length(path) between 1 and 300),
  readable boolean,
  created_at timestamptz not null default now()
);

create index if not exists evidence_card_attempts_user_card_idx on public.evidence_card_attempts (user_id, card, created_at desc);

alter table public.evidence_card_attempts enable row level security;
revoke all on public.evidence_card_attempts from public, anon, authenticated;

-- 2) The gate for one read ---------------------------------------------------------------------------------------
create or replace function public.evidence_card_begin(p_user uuid, p_card text, p_path text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_count int;
  v_id bigint;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if p_card is null or p_card not in ('bill', 'gscore') then
    return jsonb_build_object('ok', false, 'reason', 'bad_card');
  end if;
  if p_path is null or p_path !~ ('^' || p_user::text || '/evidence/' || p_card || '-[A-Za-z0-9-]{1,64}\.(jpg|png|webp|heic|heif|pdf)$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  if not app_private.evidence_switch_on('evidence_dashboard', p_user)
     or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_card_begin:' || p_user::text || ':' || p_card, 0));
  select count(*) into v_count from public.evidence_card_attempts a
   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day;
  if v_count >= 6 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  insert into public.evidence_card_attempts (user_id, card, path) values (p_user, p_card, p_path) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

revoke all on function public.evidence_card_begin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.evidence_card_begin(uuid, text, text) to service_role;

-- 3) "Show it to us in your call" (GScore) -----------------------------------------------------------------------
create or replace function public.evidence_card_call(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not app_private.evidence_switch_on('evidence_dashboard', p_user)
     or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  -- Offered after 3 screenshots that could not be read.
  if (select count(*) from public.evidence_card_attempts a
       where a.user_id = p_user and a.card = 'gscore' and a.readable is false) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'too_soon');
  end if;
  insert into public.borrower_evidence (user_id, claim, key, value, source)
  values (p_user, 'debts', 'debts:gscore', jsonb_build_object('status', 'call', 'shown_in_call_needed', true), 'dashboard')
  on conflict (user_id, key) do update
     set value = excluded.value, claim = excluded.claim, source = excluded.source, updated_at = now()
   where coalesce(public.borrower_evidence.value ->> 'status', '') <> 'read';
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.evidence_card_call(uuid) from public, anon, authenticated;
grant execute on function public.evidence_card_call(uuid) to service_role;

-- 4) The read, rebuilt from 20261207170000 (bill from the dashboard too; gscore_call) -----------------------------
create or replace function public.evidence_dashboard_cards()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_from date := (date_trunc('month', (now() at time zone 'Asia/Manila')) - interval '1 month')::date;
  v_to date := (date_trunc('month', (now() at time zone 'Asia/Manila')) - interval '1 day')::date;
  v_lands text;
  v_app text;
  v_history boolean;
  v_halves int;
  v_full boolean;
  v_bill boolean;
  v_gscore boolean;
  v_gscore_call boolean;
  v_intake jsonb;
  v_any_doc boolean;
  v_job boolean;
  v_job_start boolean;
  v_pay boolean;
  v_hidden text[];
begin
  if v_me is null or not app_private.evidence_switch_on('evidence_dashboard', v_me) then
    return jsonb_build_object('on', false);
  end if;
  -- Philippines only: the Indonesia track sees nothing new.
  if exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('on', false);
  end if;

  -- Where their pay lands (their sign-up answer).
  select e.value ->> 'where' into v_lands
    from public.borrower_evidence e
   where e.user_id = v_me and e.key = 'pay_lands:where'
     and e.value ->> 'where' in ('gcash', 'maya', 'bank', 'cash');

  -- Money history they sent: income documents (read, not declined, readable), statements (complete or partial),
  -- and the sign-up reads: the history card, and the proof card when it is itself a history (cards.ts
  -- proofIsHistory: not a payslip, money in found). Newest first for the app; any 28+ day one = "a month is on file".
  with h as (
    select case d.doc_type when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' else 'bank' end as app,
           coalesce(app_private.evidence_try_date(d.extracted ->> 'period_end'), d.created_at::date)
             - app_private.evidence_try_date(d.extracted ->> 'period_start') + 1 as days,
           d.created_at as at
      from public.income_documents d
     where d.user_id = v_me and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
       and coalesce(d.decision, '') <> 'declined'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
    union all
    select case when s.source_app in ('gcash', 'maya') then s.source_app when s.source_app is null then null else 'bank' end,
           case when s.status = 'complete' then coalesce(s.days_covered, 28) else coalesce(s.days_covered, 0) end,
           coalesce(s.submitted_at, s.created_at)
      from public.borrower_statements s
     where s.user_id = v_me and s.status in ('complete', 'partial')
    union all
    select case r.read ->> 'doc_type' when 'gcash_history' then 'gcash' when 'maya_history' then 'maya'
                                       when 'bank_statement' then 'bank'
                                       else case when r.card = 'gcash' then 'gcash' end end,
           app_private.evidence_read_days(r.read),
           p.created_at
      from public.pre_screenings p
     cross join lateral (values
       ('gcash', app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash')),
       ('proof', app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof'))) r(card, read)
     where p.user_id = v_me and r.read is not null
       and (r.card = 'gcash'
            or (coalesce(r.read ->> 'doc_type', '') <> 'payslip'
                and jsonb_typeof(r.read -> 'monthly_php') = 'number' and (r.read ->> 'monthly_php')::numeric > 0))
  )
  select (select h.app from h where h.app is not null order by h.at desc limit 1),
         coalesce(bool_or(h.days >= 28), false)
    into v_app, v_history
    from h;

  -- Payslips for the last full month (each separate payslip the reader listed, else the document's own period).
  with docs as (
    select d.extracted, d.metrics
      from public.income_documents d
     where d.user_id = v_me and d.status = 'done' and d.doc_type = 'payslip'
       and coalesce(d.decision, '') <> 'declined'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
  ), slips as (
    select app_private.evidence_try_date(sl ->> 'period_start') as s, app_private.evidence_try_date(sl ->> 'period_end') as e,
           coalesce(docs.metrics -> 'pay_month' ->> 'status' = 'full', false) as month_whole
      from docs, jsonb_array_elements(case when jsonb_typeof(docs.extracted -> 'slips') = 'array'
                                           then docs.extracted -> 'slips' else '[]'::jsonb end) sl
    union all
    select app_private.evidence_try_date(docs.extracted ->> 'period_start'), app_private.evidence_try_date(docs.extracted ->> 'period_end'),
           coalesce(docs.metrics -> 'pay_month' ->> 'status' = 'full', false)
      from docs
     where case when jsonb_typeof(docs.extracted -> 'slips') = 'array' then jsonb_array_length(docs.extracted -> 'slips') = 0 else true end
  ), in_month as (
    select distinct s, e, month_whole from slips where e between v_from and v_to
  )
  select count(distinct (s, e)) filter (where s is not null and e - s between 9 and 18),
         coalesce(bool_or(month_whole or (s is not null and e - s >= 25)), false)
    into v_halves, v_full
    from in_month;
  v_full := v_full or v_halves >= 2;

  -- A bill photo read at sign-up, or read from the dashboard (written by the server: bills:bill, readable).
  v_bill := exists (
    select 1 from public.pre_screenings p
     where p.user_id = v_me and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'bill') is not null)
    or exists (
    select 1 from public.borrower_evidence e
     where e.user_id = v_me and e.key = 'bills:bill' and e.value -> 'readable' = 'true'::jsonb);

  -- A GScore screenshot that was read (a "can't" or "in the call" answer is not a screenshot on file).
  v_gscore := exists (
    select 1 from public.borrower_evidence e
     where e.user_id = v_me and e.key = 'debts:gscore' and e.value ->> 'status' = 'read');
  -- They chose "Show it to us in your call" on the dashboard: the card hides (it is not done).
  v_gscore_call := exists (
    select 1 from public.borrower_evidence e
     where e.user_id = v_me and e.key = 'debts:gscore' and e.source = 'dashboard' and e.value ->> 'status' = 'call');

  -- The plain-words list: what they told us or a paper shows.
  -- Their sign-up answers ({work, band, …} at the top level, as cards.ts IntakeAnswers), newest pre-screening first.
  select coalesce(p.intake, p.draft_intake) into v_intake
    from public.pre_screenings p
   where p.user_id = v_me and jsonb_typeof(coalesce(p.intake, p.draft_intake)) = 'object'
   order by p.created_at desc
   limit 1;
  v_any_doc := exists (
    select 1 from public.income_documents d
     where d.user_id = v_me and d.status = 'done' and coalesce(d.decision, '') <> 'declined'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false');
  v_job := coalesce(v_intake ->> 'work', '') in ('job', 'sell', 'family') or v_any_doc;
  v_job_start := exists (select 1 from public.borrower_evidence e where e.user_id = v_me and e.key = 'job_start:band');
  v_pay := coalesce(v_intake ->> 'band', '') <> '' or v_any_doc;

  select coalesce(array_agg(z.card order by z.card), '{}') into v_hidden
    from public.evidence_card_snoozes z
   where z.user_id = v_me and z.until > now();

  return jsonb_build_object(
    'on', true,
    'month', to_char(v_from, 'YYYY-MM'),
    'pay_lands', v_lands,
    'sent_app', v_app,
    'history', v_history,
    'payslip', case when v_full then 'full' when v_halves = 1 then 'half' else 'none' end,
    'bill', v_bill,
    'gscore', v_gscore,
    'gscore_call', v_gscore_call,
    'job', v_job,
    'job_start', v_job_start,
    'pay', v_pay,
    'hidden', to_jsonb(v_hidden));
exception when others then
  return jsonb_build_object('on', false);
end;
$function$;

revoke all on function public.evidence_dashboard_cards() from public, anon;
grant execute on function public.evidence_dashboard_cards() to authenticated;

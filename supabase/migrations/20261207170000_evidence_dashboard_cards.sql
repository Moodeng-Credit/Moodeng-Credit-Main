-- Evidence record, phase 4 (team request, 2026-12-07): the dashboard section "Help Moodeng say yes". Behind the
-- evidence_dashboard switch (20261207100000; default off). With the switch off the app never calls these functions
-- and nothing changes. No rule, limit, tier, score or decision reads anything here.
--
-- 1) public.evidence_dashboard_cards() → jsonb, for the signed-in person (auth.uid()) only. Off (switch off, signed
--    out, Indonesia track, anything unreadable) = {"on": false}. On = what the cards need and nothing more:
--      on        true
--      month     'YYYY-MM', the last full month in Asia/Manila (the month the cards name)
--      pay_lands gcash | maya | bank | cash | null      their sign-up answer (borrower_evidence pay_lands:where)
--      sent_app  gcash | maya | bank | null             the app of the newest money history they sent
--      history   boolean  a readable month (28+ days) of money history is on file
--      payslip   none | half | full                     their payslips for that month: exactly one half-month
--                                                         payslip = half; a whole month (two halves, a monthly
--                                                         payslip, or the reader's added-up month) = full
--      bill      boolean  a readable bill photo is on file (sign-up bill card)
--      gscore    boolean  a GScore screenshot was read (borrower_evidence debts:gscore status read)
--      job, job_start, pay   booleans: they told us (or a paper shows) their work, when they started, their pay
--      hidden    text[]   cards they tapped "Not now" on in the last 7 days
--    "On file" means there and readable, never "it fits": a history with betting in it, or pay that does not add
--    up, is still on file (its claim may be 'off' for the team; it is not missing). Never returned: any score, the
--    GScore number, risk, decision, flags, betting, names or amounts.
-- 2) public.evidence_dashboard_not_now(p_card) → jsonb {ok, reason?}: hides one card for 7 days, for the signed-in
--    person, only when the switch is on for them and they are not on the Indonesia track. Cards: history,
--    other_half, bill, gscore (later PRs add theirs here).
-- 3) public.evidence_card_snoozes: one row per (user, card). RLS on, no policies, no grants: only the two functions
--    above (security definer) read or write it. Kept out of borrower_evidence on purpose: that table is the claims
--    record and every extra row there is read as a claim.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function.
-- ROLLBACK: drop function public.evidence_dashboard_cards(); drop function public.evidence_dashboard_not_now(text);
--           drop function app_private.evidence_try_date(text); drop function app_private.evidence_intake_read(jsonb, jsonb, text);
--           drop function app_private.evidence_read_days(jsonb); drop table public.evidence_card_snoozes;
-- Tests: supabase/tests/evidence_dashboard_cards.test.sql.

-- 1) "Not now" ---------------------------------------------------------------------------------------------------
create table if not exists public.evidence_card_snoozes (
  user_id uuid not null references public.users(id) on delete cascade,
  card text not null check (card in ('history', 'other_half', 'bill', 'gscore')),
  until timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, card)
);

alter table public.evidence_card_snoozes enable row level security;
revoke all on public.evidence_card_snoozes from public, anon, authenticated;

-- A 'YYYY-MM-DD' text as a date; anything else (or an impossible date) = null. Never raises.
create or replace function app_private.evidence_try_date(p text)
returns date language plpgsql immutable set search_path to '' as $function$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}' then
    return null;
  end if;
  return left(p, 10)::date;
exception when others then
  return null;
end;
$function$;

revoke all on function app_private.evidence_try_date(text) from public, anon, authenticated;

-- A sign-up card read that counts (as src/lib/intake/cards.ts usable + readFor): read, readable, and for the file the
-- answer still points at (a new upload makes an old read stale). Otherwise null. Never raises.
create or replace function app_private.evidence_intake_read(p_answers jsonb, p_reads jsonb, p_card text)
returns jsonb language plpgsql immutable set search_path to '' as $function$
declare
  r jsonb := p_reads -> p_card;
  files jsonb := p_answers -> p_card -> 'files';
begin
  if r is null or jsonb_typeof(r) <> 'object' or coalesce(r ->> 'status', '') <> 'read'
     or coalesce(r -> 'readable', 'false'::jsonb) <> 'true'::jsonb
     or files is null or jsonb_typeof(files) <> 'array' then
    return null;
  end if;
  if not exists (select 1 from jsonb_array_elements(files) f where jsonb_typeof(f) = 'object' and f ->> 'path' = r ->> 'path') then
    return null;
  end if;
  return r;
exception when others then
  return null;
end;
$function$;

revoke all on function app_private.evidence_intake_read(jsonb, jsonb, text) from public, anon, authenticated;

-- How many days a read covers: the longer of its history span and its period (as cards.ts proofIsHistory).
create or replace function app_private.evidence_read_days(p_read jsonb)
returns numeric language plpgsql immutable set search_path to '' as $function$
begin
  return greatest(
    coalesce(case when jsonb_typeof(p_read -> 'history' -> 'span_days') = 'number' then (p_read -> 'history' ->> 'span_days')::numeric end, 0),
    coalesce(case when jsonb_typeof(p_read -> 'period_days') = 'number' then (p_read ->> 'period_days')::numeric end, 0));
exception when others then
  return 0;
end;
$function$;

revoke all on function app_private.evidence_read_days(jsonb) from public, anon, authenticated;

-- 2) The read ----------------------------------------------------------------------------------------------------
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

  -- A bill photo read at sign-up.
  v_bill := exists (
    select 1 from public.pre_screenings p
     where p.user_id = v_me and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'bill') is not null);

  -- A GScore screenshot that was read (a "can't" or "in the call" answer is not a screenshot on file).
  v_gscore := exists (
    select 1 from public.borrower_evidence e
     where e.user_id = v_me and e.key = 'debts:gscore' and e.value ->> 'status' = 'read');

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

-- 3) "Not now" (7 days) ------------------------------------------------------------------------------------------
create or replace function public.evidence_dashboard_not_now(p_card text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not app_private.evidence_switch_on('evidence_dashboard', v_me)
     or exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p_card is null or p_card not in ('history', 'other_half', 'bill', 'gscore') then
    return jsonb_build_object('ok', false, 'reason', 'bad_card');
  end if;
  insert into public.evidence_card_snoozes (user_id, card, until)
  values (v_me, p_card, now() + interval '7 days')
  on conflict (user_id, card) do update set until = excluded.until, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.evidence_dashboard_not_now(text) from public, anon;
grant execute on function public.evidence_dashboard_not_now(text) to authenticated;

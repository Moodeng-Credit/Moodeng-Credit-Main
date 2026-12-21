-- "Help Moodeng say yes": a card that asks for a PAY PAPER (team request, 2026-12-14). A borrower who sent only a bank
-- or wallet history showed money landing, not a paper that says the pay; no dashboard card asked for one (other_half
-- only shows once a payslip is on file). Behind the evidence_dashboard switch, like the rest: off = nothing changes.
-- No rule, limit, tier, score or decision reads anything here.
--
-- 1) public.evidence_card_snoozes: the card check also takes 'pay_paper'.
-- 2) public.evidence_dashboard_not_now(p_card): also takes 'pay_paper'. Otherwise as in 20261207170000.
-- 3) public.evidence_dashboard_cards(), rebuilt from 20261207183000 with one change:
--      pay_paper  NEW boolean: a paper that SAYS the pay is on file. Any of:
--                 - an income document (read, not declined, readable) that is a payslip, platform earnings, seller
--                   payout, freelance earnings, business permit or SSS contributions (incomeDocs.ts PAY_PAPER_TYPES);
--                 - a usable pay paper found inside a history send (income_documents.metrics.pay_papers: the reads
--                   agreed, it is theirs, a pay figure is printed; incomeDocPapers.ts usablePaper);
--                 - the sign-up proof card read as a payslip.
--    Everything else is exactly as in 20261207183000.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function.
-- ROLLBACK: re-create public.evidence_dashboard_cards() from 20261207183000 and public.evidence_dashboard_not_now(text)
--           from 20261207170000; delete from public.evidence_card_snoozes where card = 'pay_paper'; then put the old
--           check back (card in ('history', 'other_half', 'bill', 'gscore')).
-- Tests: supabase/tests/evidence_dashboard_pay_paper.test.sql.

-- 1) "Not now" takes the new card ----------------------------------------------------------------------------------
alter table public.evidence_card_snoozes drop constraint if exists evidence_card_snoozes_card_check;
alter table public.evidence_card_snoozes
  add constraint evidence_card_snoozes_card_check check (card in ('history', 'pay_paper', 'other_half', 'bill', 'gscore'));

-- 2) public.evidence_dashboard_not_now ---------------------------------------------------------------------------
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
  if p_card is null or p_card not in ('history', 'pay_paper', 'other_half', 'bill', 'gscore') then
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

-- 3) The read, with pay_paper ---------------------------------------------------------------------------------------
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
  v_pay_paper boolean;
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

  -- A paper that SAYS the pay (not money landing): a pay-paper document, a usable pay paper found inside a history
  -- send (metrics.pay_papers), or the sign-up proof card read as a payslip.
  v_pay_paper := exists (
    select 1 from public.income_documents d
     where d.user_id = v_me and d.status = 'done'
       and coalesce(d.decision, '') <> 'declined'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
       and (d.doc_type in ('payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings', 'business_permit', 'sss_contributions')
            or exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(d.metrics -> 'pay_papers') = 'array'
                                                      then d.metrics -> 'pay_papers' else '[]'::jsonb end) pp
               where pp -> 'agreed' = 'true'::jsonb and pp -> 'name_matches' = 'true'::jsonb
                 and jsonb_typeof(pp -> 'amount') = 'number' and (pp ->> 'amount')::numeric > 0
                 and coalesce(pp ->> 'per', '') <> '' and coalesce(pp ->> 'currency', '') <> ''
                 and pp ->> 'kind' in ('coe', 'salary_notice', 'contract', 'payslip'))))
    or exists (
    select 1 from public.pre_screenings p
     where p.user_id = v_me
       and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof') ->> 'doc_type' = 'payslip');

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
    'pay_paper', v_pay_paper,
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

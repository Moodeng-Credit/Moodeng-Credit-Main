-- The raise's money history must cover ONE MONTH: 28 days or more (George, 2026-12-14: "yes, 28 days and change
-- the button"). It was any readable history, or a statement of 14 days. Why a month: pay lands on the 15th and the
-- 30th, so 14 days can hold one payday or none, and misses most monthly bills and deductions.
-- 28, not 30: February, and exports that come out a day or two short; the dashboard's history card uses 28 too.
--   income document (GCash / Maya / bank history): period_start to period_end (or the day it was sent) >= 28 days.
--                                                  No period_start read = not a month.
--   statement: days_covered >= 28.      sign-up GCash read: the days the reader found >= 28.
-- Only the history part of app_private.raise_proof_parts changes; the rest is as 20261214140000.
set lock_timeout = '5s';

create or replace function app_private.raise_proof_parts(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
  v_income boolean;
  v_history boolean;
  v_bill boolean;
  v_checking boolean;
  v_kind text;
begin
  v_income := exists (
    select 1 from public.income_documents d
     where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
       and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
       and (d.doc_type in ('payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings', 'business_permit', 'sss_contributions')
            or exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(d.metrics -> 'pay_papers') = 'array'
                                                      then d.metrics -> 'pay_papers' else '[]'::jsonb end) pp
               where pp -> 'agreed' = 'true'::jsonb and pp -> 'name_matches' = 'true'::jsonb
                 and jsonb_typeof(pp -> 'amount') = 'number' and (pp ->> 'amount')::numeric > 0
                 and pp ->> 'kind' in ('coe', 'salary_notice', 'contract', 'payslip'))))
    or exists (
    select 1 from public.pre_screenings p
     where p.user_id = p_user and p.created_at >= v_since
       and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof') ->> 'doc_type' = 'payslip');

  -- One month of history: 28 days or more (the dashboard's own "a month is on file", evidence_dashboard_cards).
  v_history := exists (
    select 1 from public.income_documents d
     where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
       and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
       and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
       and coalesce(app_private.evidence_try_date(d.extracted ->> 'period_end'), d.created_at::date)
             - app_private.evidence_try_date(d.extracted ->> 'period_start') + 1 >= 28)
    or exists (
    select 1 from public.borrower_statements b
     where b.user_id = p_user and b.status in ('complete', 'partial')
       and coalesce(b.days_covered, 0) >= 28 and b.submitted_at >= v_since)
    or exists (
    select 1 from public.pre_screenings p
     where p.user_id = p_user and p.created_at >= v_since
       and app_private.evidence_read_days(
             app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash')) >= 28);

  v_bill := exists (
    select 1 from public.pre_screenings p
     where p.user_id = p_user
       and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'bill') is not null)
    or exists (
    select 1 from public.borrower_evidence e
     where e.user_id = p_user and e.key = 'bills:bill' and e.value -> 'readable' = 'true'::jsonb);

  v_checking := exists (
    select 1 from public.income_documents d
     where d.user_id = p_user and d.created_at >= now() - interval '1 day' and d.status in ('pending', 'processing'));

  select case when lower(coalesce(u.income_type, '')) in ('freelance', 'self-employed', 'self_employed', 'business', 'gig')
              then 'earnings' else 'payslip' end
    into v_kind from public.users u where u.id = p_user;

  return jsonb_build_object('income', v_income, 'history', v_history, 'bill', v_bill,
                            'checking', v_checking, 'income_kind', coalesce(v_kind, 'payslip'));
end;
$function$;

revoke all on function app_private.raise_proof_parts(uuid) from public, anon, authenticated;

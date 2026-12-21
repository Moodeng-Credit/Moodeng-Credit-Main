-- The raise's income proof also counts payslips sent at the OLDER pre-screening (George, 2026-12-14: "fix it").
-- Before the intake flow, a borrower's payslips were saved on pre_screenings.income_files and added up into
-- pre_screenings.payslip_month (20261203220000). app_private.raise_proof_parts only read the intake's own
-- "proof" read, so those borrowers were asked for a payslip we already hold.
-- Now "income" is also true when a pre-screening of the last 90 days has a payslip_month that counts
-- (app_private.payslip_month_php is not null: the read agreed and shows pay above zero).
-- Nothing else changes: history and bill are still needed, same 90-day window, same switches.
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
  v_days numeric;
  v_sent boolean;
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
       and (app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof') ->> 'doc_type' = 'payslip'
            or app_private.payslip_month_php(p.payslip_month) is not null));

  -- One month of history: 28 days or more. v_days = the longest history on file (null: none, or no dates read);
  -- v_sent = some readable history is on file, so the card can say why a short one got no tick.
  select max(h.days), count(*) > 0 into v_days, v_sent from (
    select (coalesce(app_private.evidence_try_date(d.extracted ->> 'period_end'), d.created_at::date)
             - app_private.evidence_try_date(d.extracted ->> 'period_start') + 1)::numeric as days
      from public.income_documents d
     where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
       and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
       and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
    union all
    select coalesce(b.days_covered, 0)::numeric
      from public.borrower_statements b
     where b.user_id = p_user and b.status in ('complete', 'partial') and b.submitted_at >= v_since
    union all
    select app_private.evidence_read_days(r.read)
      from public.pre_screenings p
     cross join lateral (select app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash') as read) r
     where p.user_id = p_user and p.created_at >= v_since and r.read is not null) h;
  v_history := coalesce(v_days, 0) >= 28;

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
                            'checking', v_checking, 'income_kind', coalesce(v_kind, 'payslip'),
                            'history_sent', coalesce(v_sent, false),
                            'history_days', case when v_days >= 1 and v_days < 100000 then round(v_days)::int end);
end;
$function$;

revoke all on function app_private.raise_proof_parts(uuid) from public, anon, authenticated;

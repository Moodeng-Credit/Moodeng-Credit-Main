-- Pre-screening payslips added up to one month (George, 2026-12-03). The list and its sum are read by
-- supabase/functions/_shared/prescreenPayslip.ts; here is how they count. A whole month counts in full
-- (gross calibrated, counted_pay); half a month counts as what it shows, not doubled, until the other half
-- comes. Rows without a list, or with a list that does not fit the grader's read, count exactly as before.
-- Rows marked "grandfathered" (a borrower whose half was already doubled) keep the doubling, on gross.
alter table public.pre_screenings add column if not exists payslip_month jsonb;
comment on column public.pre_screenings.payslip_month is
  'Payslips in the proof of income, added up (prescreenPayslip.ts): {status full|part|unknown, gross, net, months, count, slips, agreed, grandfathered, asked_at}';

create or replace function app_private.payslip_month_php(p_month jsonb)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_pay numeric;
  v_months numeric;
begin
  if p_month is null or jsonb_typeof(p_month) <> 'object' or coalesce(p_month->>'agreed', '') <> 'true' then
    return null;
  end if;
  v_pay := app_private.counted_pay(app_private.safe_num(p_month->>'gross'), app_private.safe_num(p_month->>'net'));
  if coalesce(v_pay, 0) <= 0 then
    return null;
  end if;
  if p_month->>'status' = 'full' then
    v_months := app_private.safe_num(p_month->>'months');
    return round(v_pay / case when v_months between 0.85 and 3 then v_months else 1 end);
  end if;
  -- A borrower's half that was already doubled stays doubled (on gross now) until the other half comes.
  if p_month->>'status' = 'part' and p_month->>'grandfathered' = 'true' then
    return round(v_pay * 2);
  end if;
  if p_month->>'status' in ('part', 'unknown') then
    return round(v_pay);
  end if;
  return null;
exception when others then
  return null;
end;
$function$;
revoke all on function app_private.payslip_month_php(jsonb) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('app_private.limit_ai_evidence(uuid)'::regprocedure);
  v_old1 text := $q$select p.grade->'income' as inc, p.graded_at,$q$;
  v_new1 text := $q$select p.grade->'income' as inc, p.payslip_month as pm, p.graded_at,$q$;
  v_old2 text := $q$select app_private.prescreen_payslip_monthly_php(ps.inc->'read') as php,$q$;
  v_new2 text := $q$select case when app_private.prescreen_payslip_monthly_php(ps.inc->'read') is not null
        then coalesce(app_private.payslip_month_php(ps.pm), app_private.prescreen_payslip_monthly_php(ps.inc->'read')) end as php,$q$;
begin
  if position(v_old1 in v_def) = 0 or position(v_old2 in v_def) = 0 then
    raise exception 'limit_ai_evidence is not the version this migration expects';
  end if;
  execute replace(replace(v_def, v_old1, v_new1), v_old2, v_new2);
end $$;

-- Income questions: when the figure shown is the payslip's own, the added-up payslips replace it.
do $$
declare
  v_def text := pg_get_functiondef('app_private.limit_intake_evidence(uuid)'::regprocedure);
  v_old text := $q$select app_private.safe_num(p.intake_result->>'shownPhp') as php,$q$;
  v_new text := $q$select case
             when p.intake_reads->'proof'->>'doc_type' = 'payslip'
              and app_private.safe_num(p.intake_result->>'shownPhp') = app_private.safe_num(p.intake_reads->'proof'->>'monthly_php')
             then coalesce(app_private.payslip_month_php(p.payslip_month), app_private.safe_num(p.intake_result->>'shownPhp'))
             else app_private.safe_num(p.intake_result->>'shownPhp') end as php,$q$;
begin
  if position(v_old in v_def) = 0 then
    raise exception 'limit_intake_evidence is not the version this migration expects';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

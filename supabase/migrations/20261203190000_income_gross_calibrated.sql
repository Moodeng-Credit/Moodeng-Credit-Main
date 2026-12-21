-- Income tiers read gross pay, calibrated for deductions (George, 2026-12-03). Gross, minus only the
-- deductions past 20% of it (tax, SSS, PhilHealth and Pag-IBIG are normal; more than that is usually salary
-- loans). Never below net. Mirrors countedPay in supabase/functions/_shared/incomeLadder.ts.
create or replace function app_private.counted_pay(p_gross numeric, p_net numeric)
returns numeric
language sql
immutable
set search_path to ''
as $function$
  select case
    when coalesce(p_gross, 0) > 0 and coalesce(p_net, 0) > 0 then
      case when p_gross < p_net then p_net else p_net + least(p_gross - p_net, p_gross * 0.2) end
    when coalesce(p_gross, 0) > 0 then p_gross
    when coalesce(p_net, 0) > 0 then p_net
  end;
$function$;
revoke all on function app_private.counted_pay(numeric, numeric) from public, anon, authenticated;

-- Same as 20261203030000 except that a payslip counts counted_pay(gross, net) instead of net.
create or replace function app_private.income_doc_monthly_php(p_metrics jsonb, p_currency text, p_doc_type text)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_net numeric;
  v_gross numeric;
  v_pay numeric;
  v_months numeric;
  v_regular numeric;
  v_in numeric;
begin
  if coalesce(upper(p_currency), 'PHP') <> 'PHP' then
    return null;
  end if;
  begin
    v_net := nullif(p_metrics->>'net_pay', '')::numeric;
    v_gross := nullif(p_metrics->>'gross_pay', '')::numeric;
    v_months := nullif(p_metrics->>'months_covered', '')::numeric;
    v_regular := case
      when jsonb_typeof(p_metrics) = 'object' and p_metrics ? 'pay' then nullif(p_metrics->'pay'->>'monthly', '')::numeric
      else nullif(p_metrics->'regular_deposits'->0->>'amount', '')::numeric
    end;
    v_in := nullif(p_metrics->>'monthly_in', '')::numeric;
  exception when others then
    return null;
  end;
  v_pay := app_private.counted_pay(v_gross, v_net);
  if p_doc_type = 'payslip' and coalesce(v_pay, 0) > 0 then
    return round(v_pay / case when coalesce(v_months, 0) between 0.4 and 3 then v_months else 1 end);
  end if;
  if coalesce(v_regular, 0) > 0 then
    return round(v_regular);
  end if;
  if coalesce(v_in, 0) > 0 then
    return round(v_in);
  end if;
  if coalesce(v_net, 0) > 0 then
    return round(v_net);
  end if;
  return null;
end;
$function$;

-- Payslips read in pre-screening: the same counted pay. Only the line that reads the pay changes.
do $$
declare
  v_def text := pg_get_functiondef('app_private.prescreen_payslip_monthly_php(jsonb)'::regprocedure);
  v_old text := $q$v_net := app_private.safe_num(v_read->>'net_pay');$q$;
  v_new text := $q$v_net := app_private.counted_pay(app_private.safe_num(v_read->>'gross_pay'), app_private.safe_num(v_read->>'net_pay'));$q$;
begin
  if position(v_old in v_def) = 0 then
    raise exception 'prescreen_payslip_monthly_php is not the version this migration expects';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- A COE / salary notice prints gross: it counts as printed (it was cut to 85% to guess the net).
do $$
declare
  v_def text := pg_get_functiondef('app_private.prescreen_coe_monthly_php(jsonb, date)'::regprocedure);
  v_old text := 'v_monthly := v_monthly * 0.85;';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'prescreen_coe_monthly_php is not the version this migration expects';
  end if;
  execute replace(v_def, v_old, 'v_monthly := v_monthly;');
end $$;

-- Payslips already read: copy their gross into the metrics the ceiling reads (a read of one payslip only:
-- a gross below net means several were mixed, and counted_pay then keeps the net).
update public.income_documents d
set metrics = d.metrics || jsonb_build_object('gross_pay', app_private.safe_num(d.extracted->'payslip'->>'gross_pay'))
where d.doc_type = 'payslip'
  and jsonb_typeof(d.metrics) = 'object'
  and not (d.metrics ? 'gross_pay')
  and app_private.safe_num(d.extracted->'payslip'->>'gross_pay') > 0;

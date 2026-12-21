-- Income ceiling: a regular deposit only counts as income when it looks like pay (2026-12-01).
-- A 29-day GCash history (Oct 31 → Nov 28) touches two calendar months, so a small ₱1,000 transfer seen
-- twice was "regular" and became a store owner's monthly income (~$17/month against ₱40.5k/month in).
-- Documents read from now on carry metrics.pay (incomeDocs computeMetrics): the regular deposit that looks
-- like pay, per month, or null when none does. Rows read before then have no "pay" key and keep the old rule
-- (the first regular deposit). Mirrors docMonthlyPhp in supabase/functions/_shared/incomeLadder.ts.
create or replace function app_private.income_doc_monthly_php(p_metrics jsonb, p_currency text, p_doc_type text)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_net numeric;
  v_months numeric;
  v_regular numeric;
  v_in numeric;
begin
  if coalesce(upper(p_currency), 'PHP') <> 'PHP' then
    return null;
  end if;
  begin
    v_net := nullif(p_metrics->>'net_pay', '')::numeric;
    v_months := nullif(p_metrics->>'months_covered', '')::numeric;
    v_regular := case
      when jsonb_typeof(p_metrics) = 'object' and p_metrics ? 'pay' then nullif(p_metrics->'pay'->>'monthly', '')::numeric
      else nullif(p_metrics->'regular_deposits'->0->>'amount', '')::numeric
    end;
    v_in := nullif(p_metrics->>'monthly_in', '')::numeric;
  exception when others then
    return null;
  end;
  if p_doc_type = 'payslip' and coalesce(v_net, 0) > 0 then
    return round(v_net / case when coalesce(v_months, 0) between 0.2 and 3 then v_months else 1 end);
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

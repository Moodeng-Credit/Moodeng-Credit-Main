-- Turnover is not income (owner, 2026-12-12).
--
-- With no payslip and no pay deposit, a money history's income was ALL the money in (metrics.monthly_in). A
-- wallet that money passes through read as a big earner. The grading (supabase/functions/_shared/incomeDocs.ts
-- notIncomeRows) now also saves metrics.income_in: money in per month after taking out what is plainly not
-- income (money that went round with their own accounts, loans paid out to them, reversals, and money that
-- left again for the same amount within a day). This function uses it when the key is there:
--   key present, a number  -> that number
--   key present, null      -> no figure (the read could not be trusted)
--   key absent (older rows) -> monthly_in, as before
-- Everything else is unchanged from 20261202140000 / 20261203 (counted pay, payslip scaling).
-- The tier-2 cap on AI-approved histories with no regular pay (20261210130000) stays as it is.
-- Rollback: re-run the function body from 20261202140000_income_doc_pay_deposit.sql (or later) from git.
--
-- 2. app_private.income_doc_weak_history ("no regular pay in it") counted ANY repeating amount
--    (metrics.regular_deposits) as regular pay. A history with two ₱1,500 top-ups seen in two months and no pay
--    deposit was therefore "real proof", and its whole turnover set the tier once the AI approved it. Rows that
--    carry the `pay` key (read since 2026-12-01) are now judged by `pay` alone, as the grading does since
--    2026-12-12 (hasRegularPay); older rows keep the regular_deposits rule. A person's approval still lifts it.
--    Rollback: the function body from 20261210130000_short_history_tier_cap_2.sql.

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
    v_in := case
      when jsonb_typeof(p_metrics) = 'object' and p_metrics ? 'income_in' then nullif(p_metrics->>'income_in', '')::numeric
      else nullif(p_metrics->>'monthly_in', '')::numeric
    end;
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

create or replace function app_private.income_doc_weak_history(p_doc_type text, p_metrics jsonb, p_decided_by text)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select coalesce(p_doc_type, '') <> 'payslip'
    and (p_decided_by is null or p_decided_by like 'auto%')
    and (
      coalesce(app_private.safe_num(p_metrics->>'months_covered'), 0) < 0.5
      or (
        (
          (jsonb_typeof(p_metrics) = 'object' and p_metrics ? 'pay')
          or coalesce(jsonb_array_length(case when jsonb_typeof(p_metrics->'regular_deposits') = 'array' then p_metrics->'regular_deposits' end), 0) = 0
        )
        and coalesce(app_private.safe_num(case when jsonb_typeof(p_metrics->'pay') = 'object' then p_metrics->'pay'->>'monthly' end), 0) <= 0
      )
    )
$function$;

revoke all on function app_private.income_doc_weak_history(text, jsonb, text) from public, anon, authenticated;

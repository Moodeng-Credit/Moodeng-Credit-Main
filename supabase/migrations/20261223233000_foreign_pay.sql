-- Pay in another currency counts (George, 2026-12-23).
--
-- A borrower who works in Japan sent a payslip in yen and it was approved, but app_private.income_doc_monthly_php answered
-- "no figure" for anything not in pesos: his pay counted for nothing and his tier stayed on what he said at sign-up. The
-- team's notes printed the yen as pesos.
--
-- 1. app_private.php_per_unit(currency): pesos for one unit. THE SAME RATES as PER_USD in
--    supabase/functions/_shared/foreignPay.ts (57 pesos to the dollar), a little low on purpose. Change both
--    (src/test/foreignPayRates.test.ts compares them). Null = no rate = not counted, as before. Rupiah stays out:
--    Indonesia has its own limits.
-- 2. income_doc_monthly_php: the same figure as before, times that rate. A document in pesos: nothing changes.
--    Everything after it stays: only an APPROVED document counts, a weak history still stops at tier 2, and nobody's
--    limit moves by itself (this is the ceiling, not the limit).
-- 3. pay_landings.currency: what payslip_net is in. Null = a row saved before this: shown as pesos, as before.
-- 4. app_private.open_issues (team notes): the amounts in their own currency.
--
-- Apply BEFORE deploying the functions: they write pay_landings.currency. Safe to run twice.
-- Tests: supabase/tests/foreign_pay.test.sql.
-- Rollback: income_doc_monthly_php from 20261212150000_income_doc_income_in.sql and open_issues from
-- 20261223220000_team_notes.sql; leave the column (the functions write it).
set lock_timeout = '5s';

create or replace function app_private.php_per_unit(p_currency text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case coalesce(nullif(upper(trim(p_currency)), ''), 'PHP')
    when 'PHP' then 1
    when 'USD' then 57 / 1.0
    when 'THB' then 57 / 33.0
    when 'QAR' then 57 / 3.64
    when 'SAR' then 57 / 3.75
    when 'AED' then 57 / 3.67
    when 'OMR' then 57 / 0.385
    when 'BHD' then 57 / 0.376
    when 'KWD' then 57 / 0.307
    when 'HKD' then 57 / 7.8
    when 'JPY' then 57 / 165.0
    when 'KRW' then 57 / 1400.0
    when 'TWD' then 57 / 34.0
    when 'SGD' then 57 / 1.35
    when 'MYR' then 57 / 4.4
    when 'MOP' then 57 / 8.1
    when 'CNY' then 57 / 7.0
    when 'EUR' then 57 / 0.96
    when 'GBP' then 57 / 0.81
    when 'CAD' then 57 / 1.48
    when 'AUD' then 57 / 1.6
    when 'NZD' then 57 / 1.95
    when 'ILS' then 57 / 3.6
  end;
$$;
revoke all on function app_private.php_per_unit(text) from public, anon, authenticated;

create or replace function app_private.money_text(p_amount numeric, p_currency text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(nullif(upper(trim(p_currency)), ''), 'PHP') = 'PHP' then '₱' else upper(trim(p_currency)) || ' ' end
    || to_char(p_amount, 'FM999,999,999,990');
$$;
revoke all on function app_private.money_text(numeric, text) from public, anon, authenticated;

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
  v_rate numeric := app_private.php_per_unit(p_currency);
begin
  if v_rate is null then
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
    return round(v_rate * v_pay / case when coalesce(v_months, 0) between 0.4 and 3 then v_months else 1 end);
  end if;
  if coalesce(v_regular, 0) > 0 then
    return round(v_rate * v_regular);
  end if;
  if coalesce(v_in, 0) > 0 then
    return round(v_rate * v_in);
  end if;
  if coalesce(v_net, 0) > 0 then
    return round(v_rate * v_net);
  end if;
  return null;
end;
$function$;

alter table public.pay_landings add column if not exists currency text;
comment on column public.pay_landings.currency is 'What payslip_net is in (JPY). Null = saved before 2026-12-23: shown as pesos.';

create or replace function app_private.open_issues(p_user uuid, p_for_loan boolean)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
  v_pay public.pay_landings;
  v_cash boolean;
  v_text text;
  v_php numeric;
  v_names text[];
  v_doc record;
  r record;
  out jsonb := '[]'::jsonb;
begin
  -- Their pay, looked for in the histories they sent
  select * into v_pay from public.pay_landings l where l.user_id = p_user and l.checked_at >= v_since;
  v_cash := exists (select 1 from public.paid_in_cash_says c where c.user_id = p_user and c.said_at >= v_since);
  if v_pay.status = 'not_landed' then
    out := out || jsonb_build_object('key', 'pay_not_found', 'text',
      'Pay not proven: ' || coalesce(app_private.money_text(v_pay.payslip_net, v_pay.currency), 'the pay on their payslip')
      || coalesce(' from payday ' || to_char(v_pay.payday, 'FMDD Mon'), '') || ' is not in the history they sent.'
      || case when v_cash then ' They say they are paid in cash.' else '' end);
  end if;

  -- Papers the loan form asks for. Only for a loan: somebody just let in was not asked for them yet.
  if p_for_loan and app_private.papers_rule_on() then
    select string_agg(replace(regexp_replace(p->>'label', '^(Your|The) ', ''), 'your', 'their'), ', ' order by n) into v_text
    from jsonb_array_elements(coalesce(app_private.paper_states(p_user, coalesce(
      (select l.reason from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1),
      (select d.reason from public.loan_request_drafts d where d.user_id = p_user), '')), '[]'::jsonb)) with ordinality x(p, n)
    where p->>'state' is distinct from 'done' and not (p->>'id' = 'papers_pay_lands' and v_pay.status = 'not_landed');
    if v_text is not null then
      out := out || jsonb_build_object('key', 'papers', 'text', 'Papers not finished: ' || v_text || '.');
    end if;
  end if;

  -- Betting
  select max(x.php), array_agg(distinct n) filter (where n is not null) into v_php, v_names
  from app_private.betting_finds(p_user, v_since) x left join lateral unnest(x.names) n on true;
  if v_php is not null or v_names is not null then
    out := out || jsonb_build_object('key', 'betting', 'text', 'Betting in their papers'
      || coalesce(': ₱' || to_char(nullif(v_php, 0), 'FM999,999,990'), '')
      || coalesce(' (' || array_to_string(v_names[1:4], ', ') || ')', '') || '.');
  end if;

  -- The newest history we could read: money straight in and out, and no pay in it
  select d.metrics, d.flags, d.extracted->>'currency' as currency into v_doc from public.income_documents d
  where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since and coalesce(d.decision, '') <> 'declined'
    and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and jsonb_typeof(d.metrics) = 'object'
  order by d.created_at desc limit 1;
  if found then
    select sum((n->>'total')::numeric) into v_php
    from jsonb_array_elements(case when jsonb_typeof(v_doc.metrics->'not_income') = 'array' then v_doc.metrics->'not_income' else '[]'::jsonb end) n
    where n->>'kind' = 'in_and_out' and jsonb_typeof(n->'total') = 'number';
    if jsonb_typeof(v_doc.metrics->'total_in') = 'number' and v_php >= 0.3 * (v_doc.metrics->>'total_in')::numeric and v_php > 0 then
      out := out || jsonb_build_object('key', 'passing', 'text',
        'Money passing through: ' || app_private.money_text(v_php, v_doc.currency) || ' of the ' || app_private.money_text((v_doc.metrics->>'total_in')::numeric, v_doc.currency)
        || ' that came in went out again within a day, same amount.');
    end if;
    if v_pay.status is distinct from 'landed' and v_pay.status is distinct from 'not_landed'
       and jsonb_typeof(v_doc.flags) = 'array' and v_doc.flags @> '[{"code": "no_regular_income"}]' then
      out := out || jsonb_build_object('key', 'no_pay_seen', 'text', 'No regular pay in the newest history they sent.');
    end if;
  end if;

  -- What our checks marked on a paper: the newest of each kind
  for r in
    select distinct on (k.key) k.key, d.created_at, d.doc_type, f->>'detail' as detail
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
    cross join lateral (select case f->>'code' when 'ai_generator' then 'ai_label' else f->>'code' end as key) k
    where d.user_id = p_user and d.created_at >= v_since and coalesce(d.decision, '') <> 'declined'
      and k.key in ('ai_label', 'name_mismatch', 'payslip_math', 'payslip_sent_before_period_end', 'repayment_vs_income')
    order by k.key, d.created_at desc
  loop
    out := out || jsonb_build_object('key', r.key, 'text', case r.key
      when 'ai_label' then 'AI label on a photo of their ' || replace(coalesce(r.doc_type, 'paper'), '_', ' ') || ', sent '
        || to_char(r.created_at at time zone 'Asia/Bangkok', 'FMDD Mon') || '. A photo enhancer can do this too: ask for the original.'
      else left(coalesce(r.detail, replace(r.key, '_', ' ')), 240) end);
  end loop;
  return out;
end;
$function$;

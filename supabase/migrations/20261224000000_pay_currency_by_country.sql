-- The pay questions in the money of the country they are in (George, 2026-12-23: "if the ip check says japan, then yes, can
-- we make it dynamic like that"). A borrower in Japan was asked for his pay next to a peso sign.
--
-- 1. app_private.pay_currency_here(user): the currency of the country of their newest sign-in in the last 30 days
--    (auth_ip_log, written by record-session-ip), leaving out VPNs and hosting. Null = ask in pesos: the Philippines, a
--    country we have no rate for, no sign-in on file, and Indonesia's own market.
-- 2. pay_card_state / pay_route_state also say that currency. An older app ignores it.
-- 3. save_pay_answers / save_pay_route also take `currency` + `typed` (what they typed). THE AMOUNTS SAVED STAY PESOS, worked
--    out here with app_private.php_per_unit, so every rule that reads them is unchanged; `currency` and `typed` are kept
--    beside them for the team. No currency = exactly as before.
--
-- Apply BEFORE the website: the new app sends the two new keys only when these functions offered a currency.
-- Safe to run twice. Tests: supabase/tests/pay_currency.sh.
-- Rollback: pay_card_state and save_pay_answers from 20261214190000_pay_card.sql, pay_route_state and save_pay_route from
-- 20261216130000_pay_route_card.sql. Answers already saved stay right: their amounts are pesos.
set lock_timeout = '5s';

create or replace function app_private.pay_currency_here(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when app_private.php_per_unit(x.currency) is not null then x.currency end
  from (
    select case i.country_iso
      when 'JP' then 'JPY' when 'KR' then 'KRW' when 'TW' then 'TWD' when 'HK' then 'HKD' when 'MO' then 'MOP' when 'CN' then 'CNY'
      when 'SG' then 'SGD' when 'MY' then 'MYR' when 'TH' then 'THB'
      when 'SA' then 'SAR' when 'AE' then 'AED' when 'QA' then 'QAR' when 'KW' then 'KWD' when 'BH' then 'BHD' when 'OM' then 'OMR' when 'IL' then 'ILS'
      when 'US' then 'USD' when 'CA' then 'CAD' when 'GB' then 'GBP' when 'AU' then 'AUD' when 'NZ' then 'NZD'
      when 'IT' then 'EUR' when 'ES' then 'EUR' when 'FR' then 'EUR' when 'DE' then 'EUR' when 'IE' then 'EUR' when 'NL' then 'EUR'
      when 'BE' then 'EUR' when 'AT' then 'EUR' when 'PT' then 'EUR' when 'GR' then 'EUR' when 'FI' then 'EUR' when 'LU' then 'EUR'
      when 'MT' then 'EUR' when 'CY' then 'EUR'
    end as currency
    from public.auth_ip_log i
    join public.users u on u.id = i.user_id and u.market is distinct from 'ID'
    where i.user_id = p_user and not i.is_hosting and i.country_iso is not null and i.last_seen_at > now() - interval '30 days'
    order by i.last_seen_at desc
    limit 1) x
  -- No currency: php_per_unit reads "none" as pesos.
  where x.currency is not null;
$$;
revoke all on function app_private.pay_currency_here(uuid) from public, anon, authenticated;

-- A whole amount as they typed it, 7 digits at most (the box takes no more); null = not one.
create or replace function app_private.typed_amount(p jsonb)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) = 'number' and (p #>> '{}') ~ '^\d{1,7}$' then (p #>> '{}')::int end;
$$;
revoke all on function app_private.typed_amount(jsonb) from public, anon, authenticated;

-- What they typed in whole pesos, never 0 for an amount above 0; null for pesos or a currency with no rate. The same sum as
-- inPesos in src/lib/payCurrency.ts.
create or replace function app_private.typed_php(p_typed int, p_currency text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_typed is null or coalesce(p_currency, 'PHP') = 'PHP' then null when p_typed = 0 then 0
    else greatest(1, round(p_typed * app_private.php_per_unit(p_currency))) end
  where app_private.php_per_unit(p_currency) is not null;
$$;
revoke all on function app_private.typed_php(int, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pay_card_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'show', coalesce(
      auth.uid() IS NOT NULL
      AND coalesce((SELECT lower(btrim(s.value)) FROM public.telegram_bot_settings s WHERE s.key = 'pay_card'), 'off') = 'on'
      AND (SELECT u.pay_answers_at IS NULL FROM public.users u WHERE u.id = auth.uid()),
      false),
    'currency', app_private.pay_currency_here(auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.save_pay_answers(p_answers jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k text;
  v_num jsonb := '{}'::jsonb;
  v_loans jsonb;
  v_left text;
  n numeric;
  v_gross int;
  v_loan int;
  v_count int;
  v_currency text := upper(btrim(p_answers ->> 'currency'));
  v_other boolean;
  v_typed jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  v_other := coalesce(v_currency, 'PHP') <> 'PHP';
  FOREACH k IN ARRAY ARRAY['gross', 'net', 'loan_month', 'advance', 'paluwagan', 'remit'] LOOP
    IF jsonb_typeof(p_answers -> k) IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
    END IF;
    n := (p_answers ->> k)::numeric;
    -- Typed in another currency: the pesos are worked out here, never taken from the phone.
    IF v_other THEN
      v_typed := v_typed || jsonb_build_object(k, app_private.typed_amount(p_answers -> 'typed' -> k));
      n := app_private.typed_php((v_typed ->> k)::int, v_currency);
      IF n IS NULL THEN
        RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF n <> trunc(n) OR n < 0 OR n > 2000000 THEN
      RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
    END IF;
    v_num := v_num || jsonb_build_object(k, n::int);
  END LOOP;
  v_gross := (v_num ->> 'gross')::int;
  v_loan := (v_num ->> 'loan_month')::int;
  IF v_gross <= 0 OR (v_num ->> 'net')::int <= 0 OR (v_num ->> 'net')::int > v_gross THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;

  v_loans := p_answers -> 'loans';
  IF jsonb_typeof(v_loans) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_count FROM jsonb_array_elements(v_loans) e
   WHERE jsonb_typeof(e) = 'string' AND (e #>> '{}') IN ('sss', 'pagibig', 'company', 'coop');
  IF v_count <> jsonb_array_length(v_loans)
     OR v_count <> (SELECT count(DISTINCT e) FROM jsonb_array_elements(v_loans) e) THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  v_left := CASE WHEN jsonb_typeof(p_answers -> 'months_left') = 'string' THEN p_answers ->> 'months_left' END;
  IF v_count = 0 THEN
    IF v_loan <> 0 OR coalesce(jsonb_typeof(p_answers -> 'months_left'), 'null') <> 'null' THEN
      RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
    END IF;
  ELSIF v_loan <= 0 OR v_loan > v_gross OR v_left IS NULL OR v_left NOT IN ('lt4', '4to12', 'gt12', 'unsure') THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;

  UPDATE public.users
     SET pay_answers = v_num || jsonb_build_object('loans', v_loans, 'months_left', v_left)
           || CASE WHEN v_other THEN jsonb_build_object('currency', v_currency, 'typed', v_typed)
                   WHEN v_currency = 'PHP' THEN '{"currency": "PHP"}'::jsonb
                   ELSE '{}'::jsonb END,
         pay_answers_at = now()
   WHERE id = auth.uid();
  RETURN FOUND;
END;
$$;

create or replace function public.pay_route_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'show', app_private.pay_route_card_on() and u.pay_route_at is null and u.market is distinct from 'ID',
      'net', case when jsonb_typeof(u.pay_answers -> 'net') = 'number' then (u.pay_answers ->> 'net')::numeric end,
      'days', to_jsonb(u.payday_days),
      -- "Your pay" comes first: the currency they used there, and whether they chose pesos.
      'currency', coalesce(c.used, app_private.pay_currency_here(u.id)),
      'pesos_picked', u.pay_answers ->> 'currency' is not distinct from 'PHP',
      'net_typed', case when c.used is not null and jsonb_typeof(u.pay_answers #> '{typed,net}') = 'number' then (u.pay_answers #>> '{typed,net}')::numeric end)
    from public.users u
    cross join lateral (select nullif(u.pay_answers ->> 'currency', 'PHP') as used) c
    where u.id = auth.uid()), jsonb_build_object('show', false));
$$;

create or replace function public.save_pay_route(p_route jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_where text := p_route ->> 'where';
  v_when text := p_route ->> 'when';
  v_who text := p_route ->> 'who';
  v_account text := nullif(btrim(regexp_replace(coalesce(p_route ->> 'account', ''), '\s+', ' ', 'g')), '');
  v_from text := nullif(btrim(regexp_replace(coalesce(p_route ->> 'from', ''), '\s+', ' ', 'g')), '');
  v_days smallint[];
  v_amount numeric;
  v_currency text := nullif(upper(btrim(p_route ->> 'currency')), 'PHP');
  v_typed int;
  v_want int;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  -- Switched off (or Indonesia): nothing is saved, the form goes on without the card.
  if not app_private.pay_route_card_on() or exists (select 1 from public.users u where u.id = v_uid and u.market = 'ID') then return false; end if;
  if p_route is null or jsonb_typeof(p_route) <> 'object' or length(p_route::text) > 2000
     or v_where is null or v_where not in ('gcash', 'maya', 'bank', 'cash')
     or v_when is null or v_when not in ('once', 'twice', 'weekly', 'changes')
     or v_who is null or v_who not in ('employer', 'customers', 'family')
     or jsonb_typeof(p_route -> 'amount') is distinct from 'number'
     or jsonb_typeof(p_route -> 'days') is distinct from 'array' then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  v_amount := (p_route ->> 'amount')::numeric;
  -- Typed in another currency: the pesos are worked out here, never taken from the phone.
  if v_currency is not null then
    v_typed := app_private.typed_amount(p_route -> 'typed');
    v_amount := app_private.typed_php(v_typed, v_currency);
    if v_typed is null or v_typed < 1 or v_amount is null then raise exception 'bad answer' using errcode = '22023'; end if;
  end if;
  if v_amount <> trunc(v_amount) or v_amount < 1 or v_amount > 2000000 then raise exception 'bad answer' using errcode = '22023'; end if;
  if v_where = 'bank' then
    if v_account is null or length(v_account) not between 2 and 40 or v_account !~ '[[:alpha:]]{2}' then raise exception 'bad answer' using errcode = '22023'; end if;
  else
    v_account := null;
  end if;
  if v_who = 'customers' then
    v_from := null;
  elsif not app_private.pay_route_name_ok(v_from) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_route -> 'days') d where jsonb_typeof(d) <> 'number' or (d #>> '{}') !~ '^\d{1,2}$' or (d #>> '{}')::int not between 1 and 31) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct (d #>> '{}')::smallint order by (d #>> '{}')::smallint), '{}') into v_days from jsonb_array_elements(p_route -> 'days') d;
  v_want := case v_when when 'once' then 1 when 'twice' then 2 else 0 end;
  if cardinality(v_days) <> v_want or jsonb_array_length(p_route -> 'days') <> v_want then raise exception 'bad answer' using errcode = '22023'; end if;

  update public.users
     set pay_route = jsonb_build_object('where', v_where, 'account', v_account, 'when', v_when, 'days', to_jsonb(v_days),
                                        'amount', v_amount::int, 'who', v_who, 'from', v_from)
                     || case when v_currency is null then '{}'::jsonb else jsonb_build_object('currency', v_currency, 'typed', v_typed) end,
         pay_route_at = now(),
         payday_days = v_days,
         payday_days_at = now()
   where id = v_uid;
  if not found then return false; end if;
  if v_where = 'cash' then
    insert into public.paid_in_cash_says (user_id, said_at) values (v_uid, now())
    on conflict (user_id) do update set said_at = excluded.said_at;
  else
    -- "I'm paid in cash", said on the papers screen before, is no longer what they say.
    delete from public.paid_in_cash_says where user_id = v_uid;
  end if;
  return true;
end;
$$;

-- The same as before: signed-in people only.
revoke all on function public.pay_card_state(), public.save_pay_answers(jsonb), public.pay_route_state(), public.save_pay_route(jsonb) from public, anon;
grant execute on function public.pay_card_state(), public.save_pay_answers(jsonb), public.pay_route_state(), public.save_pay_route(jsonb) to authenticated, service_role;

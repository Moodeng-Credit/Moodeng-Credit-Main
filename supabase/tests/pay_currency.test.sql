-- Tests for 20261224000000_pay_currency_by_country.sql: run by supabase/tests/pay_currency.sh, after the two cards' own
-- tests passed on top of it. Made-up people only. Expected last line "N/N passed".
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create function pg_temp.seen(n int, p_country text, p_days int default 0, p_vpn boolean default false) returns void language sql as $$
  insert into public.auth_ip_log (user_id, ip_hash, country_iso, last_seen_at, is_hosting) values (pg_temp.u(n), gen_random_uuid()::text, p_country, now() - make_interval(days => p_days, secs => 5), p_vpn) $$;
create function pg_temp.route(p_patch jsonb default '{}') returns text language plpgsql as $$
begin return public.save_pay_route('{"where": "bank", "account": "Sample Bank", "when": "once", "days": [25], "amount": 5, "who": "employer", "from": "Sample Trading"}'::jsonb || p_patch)::text;
exception when others then return sqlstate; end $$;
create function pg_temp.pay(p_patch jsonb default '{}') returns text language plpgsql as $$
begin return public.save_pay_answers('{"gross": 5, "net": 5, "loans": [], "loan_month": 0, "months_left": null, "advance": 0, "paluwagan": 0, "remit": 0}'::jsonb || p_patch)::text;
exception when others then return sqlstate; end $$;
insert into public.telegram_bot_settings values ('pay_route_card', 'on'), ('pay_card', 'on') on conflict (key) do update set value = 'on';
delete from public.users;
insert into public.users (id, username, market) select pg_temp.u(n), 'p' || n, case when n = 9 then 'ID' end from generate_series(1, 9) n;

-- Which currency
select pg_temp.seen(1, 'JP');
select pg_temp.seen(2, 'PH');
select pg_temp.seen(3, 'PH', 3), pg_temp.seen(3, 'JP', 0, true);
select pg_temp.seen(4, 'JP', 5), pg_temp.seen(4, 'PH', 0);
select pg_temp.seen(5, 'JP', 31);
select pg_temp.seen(6, 'ZA');
select pg_temp.seen(7, 'JP', 2), pg_temp.seen(7, null, 0);
select pg_temp.seen(9, 'JP');
select pg_temp.check('currency: ' || t, app_private.pay_currency_here(pg_temp.u(n)) is not distinct from want, app_private.pay_currency_here(pg_temp.u(n)))
  from (values ('Japan = yen', 1, 'JPY'), ('Philippines = pesos', 2, null), ('a VPN in Japan does not count', 3, null), ('back home = pesos', 4, null), ('a month ago = pesos', 5, null),
    ('a country with no rate = pesos', 6, null), ('a sign-in with no country is skipped', 7, 'JPY'), ('never seen = pesos', 8, null), ('Indonesia''s own market: never', 9, null)) t(t, n, want);
create temp table codes as select distinct (regexp_matches(prosrc, 'then ''([A-Z]{3})''', 'g'))[1] c from pg_proc where proname = 'pay_currency_here';
select pg_temp.check('every currency offered has a rate', (select count(*) = 22 and bool_and(app_private.php_per_unit(c) is not null) from codes), (select string_agg(c, ' ' order by c) from codes));

-- What the cards say
select pg_temp.as_user(1);
select pg_temp.check('pay card: shown, in yen', public.pay_card_state() = '{"show": true, "currency": "JPY"}', public.pay_card_state()::text);
select pg_temp.check('route card: shown, in yen', public.pay_route_state() @> '{"show": true, "currency": "JPY", "pesos_picked": false, "net_typed": null}', public.pay_route_state()::text);
select pg_temp.as_user(2);
select pg_temp.check('at home: no currency', public.pay_card_state() = '{"show": true, "currency": null}' and public.pay_route_state() @> '{"show": true, "currency": null, "pesos_picked": false}');

-- "Your pay" in yen
select pg_temp.as_user(1);
select pg_temp.check('pay refused: ' || p::text, pg_temp.pay(p) = '22023', pg_temp.pay(p)) from (values
  ('{"currency": "JPY"}'::jsonb), ('{"currency": "JPY", "typed": {"gross": 250000}}'), ('{"currency": "XYZ", "typed": {"gross": 9, "net": 9, "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0}}'),
  ('{"currency": "JPY", "typed": {"gross": 200000, "net": 250000, "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0}}'),
  ('{"currency": "JPY", "typed": {"gross": 250000, "net": 1.5, "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0}}'),
  ('{"currency": "JPY", "typed": {"gross": 250000, "net": -1, "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0}}'),
  ('{"currency": "KWD", "typed": {"gross": 9999999, "net": 9, "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0}}')) t(p);
select pg_temp.check('nothing saved by those', (select pay_answers is null from public.users where id = pg_temp.u(1)));
select pg_temp.check('pay saved in yen', pg_temp.pay('{"currency": "JPY", "typed": {"gross": 250000, "net": 200000, "loan_month": 0, "advance": 1, "paluwagan": 0, "remit": 30000, "x": 1}}') = 'true');
select pg_temp.check('pesos worked out here, the yen kept beside', (select pay_answers from public.users where id = pg_temp.u(1)) =
  '{"gross": 86364, "net": 69091, "loans": [], "loan_month": 0, "months_left": null, "advance": 1, "paluwagan": 0, "remit": 10364, "currency": "JPY", "typed": {"gross": 250000, "net": 200000, "loan_month": 0, "advance": 1, "paluwagan": 0, "remit": 30000}}'::jsonb,
  (select pay_answers::text from public.users where id = pg_temp.u(1)));
select pg_temp.check('the next card knows', public.pay_route_state() @> '{"currency": "JPY", "net": 69091, "net_typed": 200000, "pesos_picked": false}', public.pay_route_state()::text);
delete from public.auth_ip_log where user_id = pg_temp.u(1);
select pg_temp.check('and keeps yen when the next sign-in says nothing', public.pay_route_state() @> '{"currency": "JPY", "net_typed": 200000}');

-- "How do you get paid?" in yen
select pg_temp.check('route refused: ' || p::text, pg_temp.route(p) = '22023', pg_temp.route(p)) from (values
  ('{"currency": "JPY"}'::jsonb), ('{"currency": "JPY", "typed": 0}'), ('{"currency": "JPY", "typed": "200000"}'), ('{"currency": "JPY", "typed": 10000000}'), ('{"currency": "IDR", "typed": 5000000}'), ('{"currency": "KWD", "typed": 10776}')) t(p);
select pg_temp.check('route saved in yen', pg_temp.route('{"currency": "jpy", "typed": 200000}') = 'true');
select pg_temp.check('route: pesos worked out here', (select pay_route from public.users where id = pg_temp.u(1)) =
  '{"where": "bank", "account": "Sample Bank", "when": "once", "days": [25], "amount": 69091, "who": "employer", "from": "Sample Trading", "currency": "JPY", "typed": 200000}'::jsonb, (select pay_route::text from public.users where id = pg_temp.u(1)));

-- Abroad, but paid in pesos
select pg_temp.as_user(7);
select pg_temp.check('pesos chosen', pg_temp.pay('{"gross": 20000, "net": 18000, "currency": "PHP"}') = 'true');
select pg_temp.check('pesos chosen: saved as typed', (select pay_answers ->> 'currency' = 'PHP' and pay_answers ->> 'net' = '18000' and not pay_answers ? 'typed' from public.users where id = pg_temp.u(7)));
select pg_temp.check('the next card starts in pesos, yen one tap away', public.pay_route_state() @> '{"currency": "JPY", "pesos_picked": true, "net": 18000, "net_typed": null}', public.pay_route_state()::text);
select pg_temp.check('route in pesos: as before', pg_temp.route('{"amount": 18000}') = 'true');
select pg_temp.check('route in pesos: no new keys', (select pay_route ->> 'amount' = '18000' and not pay_route ? 'currency' and not pay_route ? 'typed' from public.users where id = pg_temp.u(7)));

select pg_temp.check('nobody can call the helpers', not has_function_privilege(r, f, 'execute')) from unnest(array['anon', 'authenticated']) r,
  unnest(array['app_private.pay_currency_here(uuid)', 'app_private.typed_php(int, text)', 'app_private.typed_amount(jsonb)']) f;
select pg_temp.check('visitors cannot call the cards, signed-in people can', not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'))
  from unnest(array['public.pay_card_state()', 'public.pay_route_state()', 'public.save_pay_answers(jsonb)', 'public.save_pay_route(jsonb)']) f;

select 'FAIL ' || name || coalesce(' | ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

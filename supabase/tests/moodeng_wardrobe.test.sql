-- Behaviour tests for 20261201203000_moodeng_wardrobe.sql (Moodeng's wardrobe), on ONE throwaway database: the
-- same chain as bakery_clarity.test.sql (pandesal_economy.test.sql's part 1 stand-ins, the release, the four
-- Pandesal files, voucher mode copy, bakery clarity) plus 20261130170500_flood_guard and THIS migration, then
-- this file with -v run_tests=1. Run with the migration applied once and twice. Never against production.
-- Expected final line: "N/N passed". Made-up people (numbered ids).
--
-- Proven: switch off / spending off / Indonesia = nothing written; buy debits "to spend" through the ledger and
-- never touches cs or "earned"; refusals (short, owned, unknown, not approved) take nothing; the request key
-- replays; wear / switch / no outfit; prices from settings are clamped; rate limit; grants.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.mk(n int, p_status text default 'approved') returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), 15, '10_14k', 'full-time', '2026-11-10+07', p_status, false) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.points(n int, p_points numeric) returns void language plpgsql as $$
begin
  perform private.award_trust_points(pg_temp.u(n), 'loan_repayment', gen_random_uuid(), 'on_time_repayment', (p_points * 1000000)::bigint, '{}'::jsonb);
end $$;
create or replace function pg_temp.spend(n int) returns bigint language sql as $$
  select floor(app_private.pandesal_balance(pg_temp.u(n)) / 1000000.0)::bigint $$;
create or replace function pg_temp.earned(n int) returns bigint language sql as $$
  select coalesce((select points_total from public.user_trust_points where user_id = pg_temp.u(n)), 0) $$;
create or replace function pg_temp.rows(n int) returns bigint language sql as $$
  select (select count(*) from public.wardrobe_owned where user_id = pg_temp.u(n))
       + (select count(*) from public.wardrobe_worn where user_id = pg_temp.u(n))
       + (select count(*) from public.pandesal_ledger where user_id = pg_temp.u(n) and ref_type = 'wardrobe') $$;
create or replace function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('22222222-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.item(s jsonb, p_id text) returns jsonb language sql as $$
  select i from jsonb_array_elements(s->'items') i where i->>'id' = p_id $$;
create or replace function pg_temp.fresh() returns void language sql as $$
  delete from app_private.flood_guard_counters where bucket like 'wardrobe_%' $$;
create temp table t as select timestamptz '2026-12-28 12:00:00+08' as n;
grant select on t to authenticated;

select pg_temp.mk(950); select pg_temp.points(950, 100);
select pg_temp.mk(951); select pg_temp.points(951, 30);
select pg_temp.mk(952); select pg_temp.points(952, 100);
update public.users set market = 'ID' where id = pg_temp.u(952);
select pg_temp.mk(953, 'pending'); select pg_temp.points(953, 100);
select pg_temp.mk(954); select pg_temp.points(954, 100);

-- ════ the migration's own setup ═════════════════════════════════════════════════════════════════════════
select pg_temp.check('setup: switch rows exist and default to off; eight active items, prices 20..60',
  (select value from public.telegram_bot_settings where key = 'wardrobe') = 'off'
  and (select value from public.telegram_bot_settings where key = 'wardrobe_test_user_ids') = ''
  and (select count(*) from public.wardrobe_items where active) = 8
  and (select min(price) = 20 and max(price) = 60 from public.wardrobe_items));

-- ════ off ═══════════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('off: shelf, buy and wear all answer off; nothing written',
  app_private.wardrobe_at(pg_temp.u(950), (select n from t)) = '{"ok": false, "reason": "off"}'::jsonb
  and app_private.wardrobe_buy_at(pg_temp.u(950), 'salakot', pg_temp.k(1), (select n from t)) = '{"ok": false, "reason": "off"}'::jsonb
  and app_private.wardrobe_wear_at(pg_temp.u(950), 'salakot', (select n from t)) = '{"ok": false, "reason": "off"}'::jsonb
  and pg_temp.rows(950) = 0 and not exists (select 1 from public.pandesal_wallets where user_id = pg_temp.u(950)));
select pg_temp.sw('wardrobe', 'on');
select pg_temp.check('wardrobe on but spending off: still off, nothing written',
  app_private.wardrobe_at(pg_temp.u(950), (select n from t))->>'reason' = 'off'
  and app_private.wardrobe_buy_at(pg_temp.u(950), 'salakot', null, (select n from t))->>'reason' = 'off'
  and pg_temp.rows(950) = 0);
select pg_temp.sw('pandesal_spend', 'on');

-- ════ shelf ═════════════════════════════════════════════════════════════════════════════════════════════
create temp table s1 as select app_private.wardrobe_at(pg_temp.u(950), (select n from t)) as s;
select pg_temp.check('shelf: ok, 8 items in order, nothing owned or worn, to_spend = 100, words carry no tier/limit',
  (select (s->>'ok')::boolean and jsonb_array_length(s->'items') = 8 and (s->>'to_spend')::int = 100 and s->'worn' = 'null'::jsonb
     and (select array_agg(i->>'id') from jsonb_array_elements(s->'items') i) = array['salakot','jeepney','crown','chef','raincoat','jersey','barong','gradcap']
     and not exists (select 1 from jsonb_array_elements(s->'items') i where (i->>'owned')::boolean or (i->>'worn')::boolean)
     and s::text !~* 'tier|limit|cs' from s1), (select s::text from s1));

-- ════ buy ═══════════════════════════════════════════════════════════════════════════════════════════════
create temp table before950 as select (select cs from public.users where id = pg_temp.u(950)) as cs, pg_temp.earned(950) as e;
select pg_temp.fresh();
create temp table b1 as select app_private.wardrobe_buy_at(pg_temp.u(950), 'salakot', pg_temp.k(1), (select n from t)) as r;
select pg_temp.check('buy: ok, price 20, to_spend 100 -> 80, not a repeat',
  (select r = '{"ok": true, "item": "salakot", "price": 20, "to_spend": 80, "repeat": false}'::jsonb from b1), (select r::text from b1));
select pg_temp.check('buy: one ledger row, kind spend, ref_type wardrobe, -20 Pandesal, ref = the owned row''s buy_id',
  (select count(*) = 1 from public.pandesal_ledger g join public.wardrobe_owned o on o.buy_id = g.ref_id
     where g.user_id = pg_temp.u(950) and g.kind = 'spend' and g.ref_type = 'wardrobe' and g.delta = -20000000 and g.note = 'salakot'));
select pg_temp.check('buy: never touches the limit (cs) or "earned"',
  (select cs from public.users where id = pg_temp.u(950)) = (select cs from before950) and pg_temp.earned(950) = (select e from before950));
create temp table b2 as select app_private.wardrobe_buy_at(pg_temp.u(950), 'salakot', pg_temp.k(1), (select n from t)) as r;
select pg_temp.check('same request key again: the first answer with repeat true; nothing more taken',
  (select r->>'repeat' = 'true' and r->>'item' = 'salakot' and (r->>'to_spend')::int = 80 from b2)
  and pg_temp.spend(950) = 80 and (select count(*) from public.wardrobe_owned where user_id = pg_temp.u(950)) = 1, (select r::text from b2));
select pg_temp.check('double-buy with a new key: refused owned, nothing taken',
  app_private.wardrobe_buy_at(pg_temp.u(950), 'salakot', pg_temp.k(2), (select n from t)) = '{"ok": false, "reason": "owned"}'::jsonb
  and pg_temp.spend(950) = 80 and pg_temp.rows(950) = 2);
select pg_temp.check('short: graduation cap 60 with 30 -> short, need 30, nothing written (no wallet opened)',
  app_private.wardrobe_buy_at(pg_temp.u(951), 'gradcap', pg_temp.k(3), (select n from t)) = '{"ok": false, "reason": "short", "need": 30}'::jsonb
  and pg_temp.rows(951) = 0 and pg_temp.spend(951) = 30);
select pg_temp.check('exactly enough: salakot 20 with 30 -> ok, 10 left; then crown 25 -> short need 15',
  (app_private.wardrobe_buy_at(pg_temp.u(951), 'salakot', null, (select n from t))->>'to_spend')::int = 10
  and app_private.wardrobe_buy_at(pg_temp.u(951), 'crown', null, (select n from t)) = '{"ok": false, "reason": "short", "need": 15}'::jsonb);
select pg_temp.check('unknown or inactive item: unknown_item, nothing taken',
  app_private.wardrobe_buy_at(pg_temp.u(950), 'tiara', null, (select n from t)) = '{"ok": false, "reason": "unknown_item"}'::jsonb
  and app_private.wardrobe_buy_at(pg_temp.u(950), null, null, (select n from t)) = '{"ok": false, "reason": "unknown_item"}'::jsonb
  and pg_temp.spend(950) = 80);
select pg_temp.check('not approved: not_now, nothing written',
  app_private.wardrobe_buy_at(pg_temp.u(953), 'salakot', null, (select n from t)) = '{"ok": false, "reason": "not_now"}'::jsonb
  and pg_temp.rows(953) = 0);

-- ════ wear ══════════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.fresh();
-- (a stable read in the same statement as a write sees the statement's start: each write is its own statement)
create temp table w1 as select app_private.wardrobe_wear_at(pg_temp.u(950), 'salakot', (select n from t)) as r;
select pg_temp.check('wear what you own: ok; the shelf says worn',
  (select r from w1) = '{"ok": true, "worn": "salakot"}'::jsonb
  and app_private.wardrobe_at(pg_temp.u(950), (select n from t))->>'worn' = 'salakot'
  and (pg_temp.item(app_private.wardrobe_at(pg_temp.u(950), (select n from t)), 'salakot')->>'worn')::boolean);
select pg_temp.check('wear what you do not own: not_owned; still wearing the salakot',
  app_private.wardrobe_wear_at(pg_temp.u(950), 'gradcap', (select n from t)) = '{"ok": false, "reason": "not_owned"}'::jsonb
  and (select item_id from public.wardrobe_worn where user_id = pg_temp.u(950)) = 'salakot');
select app_private.wardrobe_buy_at(pg_temp.u(950), 'chef', null, (select n from t));
create temp table w3 as select app_private.wardrobe_wear_at(pg_temp.u(950), 'chef', (select n from t)) as r;
select pg_temp.check('switch outfit: one worn row, now the chef; only one item says worn',
  (select r->>'worn' from w3) = 'chef'
  and (select count(*) from public.wardrobe_worn where user_id = pg_temp.u(950)) = 1
  and (select count(*) from jsonb_array_elements(app_private.wardrobe_at(pg_temp.u(950), (select n from t))->'items') i where (i->>'worn')::boolean) = 1);
create temp table w2 as select app_private.wardrobe_wear_at(pg_temp.u(950), null, (select n from t)) as r;
select pg_temp.check('no outfit (null): worn row gone, shelf worn null, both still owned',
  (select r from w2) = '{"ok": true, "worn": null}'::jsonb
  and app_private.wardrobe_at(pg_temp.u(950), (select n from t))->'worn' = 'null'::jsonb
  and (select count(*) from public.wardrobe_owned where user_id = pg_temp.u(950)) = 2);
create or replace function pg_temp.fk_refuses() returns boolean language plpgsql as $$
begin
  insert into public.wardrobe_worn (user_id, item_id) values (pg_temp.u(950), 'gradcap');
  return false;
exception when foreign_key_violation then
  return true;
end $$;
select pg_temp.check('the table itself refuses wearing something not owned (foreign key)', pg_temp.fk_refuses());
select app_private.wardrobe_wear_at(pg_temp.u(950), 'chef', (select n from t));

-- ════ test mode, Indonesia, switch off again ════════════════════════════════════════════════════════════
select pg_temp.sw('wardrobe', 'test'); select pg_temp.sw('wardrobe_test_user_ids', ' ' || upper(pg_temp.u(954)::text) || ' , x');
select pg_temp.check('test: only the listed id (case and spaces ignored) gets it',
  (app_private.wardrobe_at(pg_temp.u(954), (select n from t))->>'ok')::boolean
  and app_private.wardrobe_at(pg_temp.u(950), (select n from t))->>'reason' = 'off');
select pg_temp.sw('wardrobe', 'on');
select pg_temp.check('Indonesia: nothing, whatever the switch says; nothing written',
  app_private.wardrobe_at(pg_temp.u(952), (select n from t))->>'reason' = 'off'
  and app_private.wardrobe_buy_at(pg_temp.u(952), 'salakot', null, (select n from t))->>'reason' = 'off'
  and app_private.wardrobe_wear_at(pg_temp.u(952), null, (select n from t))->>'reason' = 'off'
  and pg_temp.rows(952) = 0);
select pg_temp.sw('wardrobe', 'off');
select pg_temp.check('switched off after buying: shelf / buy / wear answer off; what they own and wear is kept, balance unchanged',
  app_private.wardrobe_at(pg_temp.u(950), (select n from t))->>'reason' = 'off'
  and app_private.wardrobe_buy_at(pg_temp.u(950), 'gradcap', null, (select n from t))->>'reason' = 'off'
  and app_private.wardrobe_wear_at(pg_temp.u(950), null, (select n from t))->>'reason' = 'off'
  and (select count(*) from public.wardrobe_owned where user_id = pg_temp.u(950)) = 2
  and (select item_id from public.wardrobe_worn where user_id = pg_temp.u(950)) = 'chef'
  and pg_temp.spend(950) = 50);
select pg_temp.sw('wardrobe', 'on');

-- ════ prices from settings, clamped ═════════════════════════════════════════════════════════════════════
select pg_temp.sw('pandesal_economy', '{"wardrobe": {"prices": {"salakot": 1, "barong": 9999, "jersey": "abc", "crown": 33}}}');
select pg_temp.check('prices: settings override the catalogue, clamped 5..500; junk = the catalogue price',
  app_private.wardrobe_price('salakot') = 5 and app_private.wardrobe_price('barong') = 500
  and app_private.wardrobe_price('jersey') = 40 and app_private.wardrobe_price('crown') = 33 and app_private.wardrobe_price('chef') = 30
  and (pg_temp.item(app_private.wardrobe_at(pg_temp.u(954), (select n from t)), 'crown')->>'price')::int = 33);
select pg_temp.fresh();
select pg_temp.check('buy charges the settings price: crown 33',
  (app_private.wardrobe_buy_at(pg_temp.u(954), 'crown', null, (select n from t))->>'to_spend')::int = 67);
delete from public.telegram_bot_settings where key = 'pandesal_economy';

-- ════ rate limit ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.fresh();
create temp table burst as select i, app_private.wardrobe_buy_at(pg_temp.u(954), 'crown', null, (select n from t))->>'reason' as r from generate_series(1, 11) i;
select pg_temp.check('rate limit: 10 buys a minute (refusals count), the 11th is too_fast; a replay is never limited',
  (select count(*) from burst where r = 'owned') = 10 and (select r from burst where i = 11) = 'too_fast'
  and (app_private.wardrobe_buy_at(pg_temp.u(950), 'salakot', pg_temp.k(1), (select n from t))->>'repeat')::boolean,
  (select string_agg(r, ',' order by i) from burst));
select pg_temp.fresh();

-- ════ who may call ═════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('grants: app users may call the three public RPCs, never the app_private ones or the tables; anon nothing',
  has_function_privilege('authenticated', 'public.my_wardrobe()', 'execute')
  and has_function_privilege('authenticated', 'public.wardrobe_buy(text, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.wardrobe_wear(text)', 'execute')
  and not has_function_privilege('anon', 'public.my_wardrobe()', 'execute')
  and not has_function_privilege('anon', 'public.wardrobe_buy(text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.wardrobe_buy_at(uuid, text, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.wardrobe_wear_at(uuid, text, timestamptz)', 'execute')
  and not has_table_privilege('authenticated', 'public.wardrobe_owned', 'insert')
  and not has_table_privilege('authenticated', 'public.wardrobe_worn', 'select')
  and not has_table_privilege('authenticated', 'public.wardrobe_items', 'update'));
set role authenticated;
select pg_temp.as_user(pg_temp.u(951));
create temp table au as select public.my_wardrobe() as s, public.wardrobe_wear('salakot') as w, public.wardrobe_buy('chef', null) as b;
reset role;
select pg_temp.check('as the borrower: own shelf, wear own item, buy refused short (10 left)',
  (select (s->>'to_spend')::int = 10 and w = '{"ok": true, "worn": "salakot"}'::jsonb and b = '{"ok": false, "reason": "short", "need": 20}'::jsonb from au),
  (select s::text || ' ' || w::text || ' ' || b::text from au));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- PART 1: no stand-ins of its own: load pandesal_economy.test.sql's part 1 (and the release chain's) first.
select 1;
\endif

-- Behaviour tests for 20270101200000_moodengs_room.sql (things for Moodeng's room), on ONE throwaway database.
-- Never against production. Order:
--   1. this file (no variables)          the stand-ins below
--   2. 20261201203000_moodeng_wardrobe.sql, then 20270101200000_moodengs_room.sql (once and twice)
--   3. this file with -v run_tests=1     expected final line: "N/N passed"
-- The stand-ins copy only the SHAPE of the Pandesal ledger (balance, lock, post): the real ledger is proven in
-- pandesal_economy.test.sql and moodeng_wardrobe.test.sql, and wardrobe_buy_at is not changed here. Made-up people.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('22222222-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.bal(n int) returns bigint language sql as $$
  select (app_private.pandesal_balance(pg_temp.u(n)) / 1000000)::bigint $$;
insert into public.users (id) values (pg_temp.u(1)), (pg_temp.u(2));
insert into public.pandesal_ledger (user_id, kind, delta) values (pg_temp.u(1), 'earn', 40000000), (pg_temp.u(2), 'earn', 10000000);

select pg_temp.check('catalogue: ten room things 8..45, eight outfits, all still "wear"',
  (select count(*) = 10 and min(price) = 8 and max(price) = 45 from public.wardrobe_items where place = 'room')
  and (select count(*) = 8 from public.wardrobe_items where place = 'wear'));
select pg_temp.check('switch off: nothing, and nothing can be bought',
  app_private.wardrobe_at(pg_temp.u(1), now()) = '{"ok": false, "reason": "off"}'::jsonb
  and app_private.wardrobe_buy_at(pg_temp.u(1), 'mat', pg_temp.k(1), now())->>'reason' = 'off' and pg_temp.bal(1) = 40);
update public.telegram_bot_settings set value = 'on' where key = 'wardrobe';

create temp table s1 as select app_private.wardrobe_at(pg_temp.u(1), now()) as s;
select pg_temp.check('read: "items" is only the outfits, as before; "room" is the ten things, cheapest first, none owned',
  (select jsonb_array_length(s->'items') = 8 and not exists (select 1 from jsonb_array_elements(s->'items') i where i->>'id' = 'mat')
     and (select array_agg(i->>'id' order by n) from jsonb_array_elements(s->'room') with ordinality r(i, n))
         = array['mat','sampaguita','plant','curtains','fan','radio','capiz','rattan','painting','fishbowl']
     and not exists (select 1 from jsonb_array_elements(s->'room') i where (i->>'owned')::boolean) from s1), (select s::text from s1));

create temp table b1 as select app_private.wardrobe_buy_at(pg_temp.u(1), 'mat', pg_temp.k(1), now()) as r;
select pg_temp.check('buy: mat for 8, 40 -> 32, one ledger row with ref_type wardrobe',
  (select r = '{"ok": true, "item": "mat", "price": 8, "to_spend": 32, "repeat": false}'::jsonb from b1)
  and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(1) and kind = 'spend' and ref_type = 'wardrobe' and delta = -8000000 and note = 'mat'),
  (select r::text from b1));
create temp table b2 as select app_private.wardrobe_buy_at(pg_temp.u(1), 'mat', pg_temp.k(1), now()) as r;
select pg_temp.check('same key again: repeat, nothing taken',
  (select (r->>'repeat')::boolean and r->>'item' = 'mat' from b2) and pg_temp.bal(1) = 32);
create temp table b3 as select app_private.wardrobe_buy_at(pg_temp.u(1), 'mat', pg_temp.k(2), now()) as r;
select pg_temp.check('new key, already hers: owned, nothing taken', (select r->>'reason' = 'owned' from b3) and pg_temp.bal(1) = 32);
create temp table b4 as select app_private.wardrobe_buy_at(pg_temp.u(2), 'fishbowl', pg_temp.k(3), now()) as r;
select pg_temp.check('short: 45 with 10 -> need 35, nothing taken or written',
  (select r = '{"ok": false, "reason": "short", "need": 35}'::jsonb from b4) and pg_temp.bal(2) = 10
  and not exists (select 1 from public.wardrobe_owned where user_id = pg_temp.u(2)));
create temp table b5 as select app_private.wardrobe_buy_at(pg_temp.u(2), 'sampaguita', pg_temp.k(4), now()) as r;
select pg_temp.check('a newcomer with 10 can have one on the first day', (select (r->>'ok')::boolean and (r->>'to_spend')::int = 0 from b5));
select pg_temp.check('read after: the mat is hers, for her only',
  (select count(*) = 1 from jsonb_array_elements(app_private.wardrobe_at(pg_temp.u(1), now())->'room') i where (i->>'owned')::boolean and i->>'id' = 'mat')
  and (select count(*) = 0 from jsonb_array_elements(app_private.wardrobe_at(pg_temp.u(2), now())->'room') i where (i->>'owned')::boolean and i->>'id' = 'mat'));

create temp table w1 as select app_private.wardrobe_wear_at(pg_temp.u(1), 'mat', now()) as r;
select pg_temp.check('a room thing cannot be worn', (select r->>'reason' = 'not_owned' from w1) and not exists (select 1 from public.wardrobe_worn));
create temp table b6 as select app_private.wardrobe_buy_at(pg_temp.u(1), 'salakot', pg_temp.k(5), now()) as r;
create temp table w2 as select app_private.wardrobe_wear_at(pg_temp.u(1), 'salakot', now()) as r;
select pg_temp.check('an outfit still can, and the read says so',
  (select r->>'worn' = 'salakot' from w2) and app_private.wardrobe_at(pg_temp.u(1), now())->>'worn' = 'salakot');
create temp table w3 as select app_private.wardrobe_wear_at(pg_temp.u(1), null, now()) as r;
select pg_temp.check('no outfit: ok', (select (r->>'ok')::boolean from w3) and not exists (select 1 from public.wardrobe_worn));

update public.wardrobe_items set active = false where place = 'room';
select pg_temp.check('rollback (room things inactive): "room" is empty and none can be bought',
  app_private.wardrobe_at(pg_temp.u(1), now())->'room' = '[]'::jsonb
  and app_private.wardrobe_buy_at(pg_temp.u(1), 'plant', pg_temp.k(6), now())->>'reason' = 'unknown_item');
update public.wardrobe_items set active = true where place = 'room';
select pg_temp.check('grants: app users cannot call the inner functions or read the tables',
  not has_function_privilege('authenticated', 'app_private.wardrobe_at(uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.wardrobe_wear_at(uuid, text, timestamptz)', 'execute')
  and not has_table_privilege('authenticated', 'public.wardrobe_items', 'select'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
\else
\set ON_ERROR_STOP 1
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema if not exists app_private;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, market text);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.pandesal_ledger (id bigint generated always as identity, user_id uuid, kind text, delta bigint, ref_type text, ref_id uuid, note text, created_at timestamptz default now());
create function app_private.pe_setting(p text) returns text language sql stable as $$ select value from public.telegram_bot_settings where key = p $$;
create function app_private.pe_cfg() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function app_private.pe_on(p text, u uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.pe_int(p text, d integer, lo integer, hi integer) returns integer language sql immutable as $$ select least(greatest(coalesce(p::integer, d), lo), hi) $$;
create function app_private.pe_units(p integer) returns bigint language sql immutable as $$ select p::bigint * 1000000 $$;
create function app_private.pandesal_ok(u uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.pandesal_balance(u uuid) returns bigint language sql stable as $$ select coalesce(sum(delta), 0)::bigint from public.pandesal_ledger where user_id = u $$;
create function app_private.pandesal_sync(u uuid, n timestamptz) returns bigint language plpgsql as $$ begin perform 1 from public.users where id = u for update; return app_private.pandesal_balance(u); end $$;
create function app_private.pandesal_post(u uuid, k text, d bigint, rt text, ri uuid, nt text, n timestamptz) returns bigint language plpgsql as $$
begin insert into public.pandesal_ledger (user_id, kind, delta, ref_type, ref_id, note, created_at) values (u, k, d, rt, ri, nt, n); return app_private.pandesal_balance(u); end $$;
create function app_private.flood_guard_take(u uuid, b text, m integer, d integer) returns boolean language sql as $$ select true $$;
\endif

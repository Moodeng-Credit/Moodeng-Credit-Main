-- Tests for 20261220110000_reach_card.sql ("How do we reach you?"). Run on a throwaway local Postgres with
-- supabase/tests/reach_card.sh:
--   1. this file (stand-ins, the \else block)
--   2. 20261220110000_reach_card.sql TWICE (it must be safe to re-run)
--   3. this file with -v run_tests=1. Expected last line "N/N passed".
-- Made-up people and numbers only.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('reach_card', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.ans(p_patch jsonb default '{}') returns jsonb language sql as $$
  select '{"prefer": "whatsapp", "awake": "night", "phone": "+639170000001", "phone_verified": false, "phone_taken": false}'::jsonb || p_patch $$;
create or replace function pg_temp.refused(p_patch jsonb) returns boolean language plpgsql as $$
begin perform public.save_reach(pg_temp.ans(p_patch)); return false; exception when sqlstate '22023' then return true; end $$;
create or replace function pg_temp.reach(n int) returns jsonb language sql as $$ select reach from public.users where id = pg_temp.u(n) $$;

-- Switch
select pg_temp.as_user(1);
select pg_temp.check('switch missing: not shown', public.reach_state()->>'show' = 'false');
select pg_temp.check('switch missing: nothing saved', not public.save_reach(pg_temp.ans()) and pg_temp.reach(1) is null);
select pg_temp.sw('test');
select pg_temp.check('test: a normal account does not see it', public.reach_state()->>'show' = 'false');
select pg_temp.check('test: a normal account cannot save', not public.save_reach(pg_temp.ans()) and pg_temp.reach(1) is null);
select pg_temp.as_user(4);
select pg_temp.check('test: a test account sees it', public.reach_state()->>'show' = 'true');
select pg_temp.sw('garbage');
select pg_temp.check('anything unexpected = off', public.reach_state()->>'show' = 'false');
select pg_temp.sw('on');
select pg_temp.as_user(1);
select pg_temp.check('on: shown, with the lines they have', public.reach_state() = '{"show": true, "messenger": false, "whatsapp": true, "phone": null}'::jsonb, public.reach_state()::text);
select pg_temp.as_user(4);
select pg_temp.check('a confirmed sign-in phone comes with the state', public.reach_state()->>'phone' = '+639170000004', public.reach_state()::text);
select pg_temp.as_user(2);
select pg_temp.check('Indonesia: never shown', public.reach_state()->>'show' = 'false');
select pg_temp.check('Indonesia: not saved', not public.save_reach(pg_temp.ans()) and pg_temp.reach(2) is null);
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: not shown', public.reach_state()->>'show' = 'false');
do $$ begin perform public.save_reach(pg_temp.ans()); perform pg_temp.check('signed out: cannot save', false);
exception when sqlstate '42501' then perform pg_temp.check('signed out: cannot save', true); end $$;

-- What is refused
select pg_temp.as_user(1);
select pg_temp.check('refused: ' || p::text, pg_temp.refused(p)) from (values
  ('{"prefer": "email"}'::jsonb), ('{"prefer": null}'), ('{"awake": "evening"}'), ('{"awake": null}'),
  ('{"phone": "09170000001"}'), ('{"phone": "+6281234567890"}'), ('{"phone": "+63917000000"}'), ('{"phone": "+63 917 abc 0001"}'), ('{"phone": 639170000001}'),
  ('{"phone_taken": "yes"}'), ('{"phone_verified": 1}'),
  ('{"prefer": "messenger"}'), -- Messenger not confirmed for this person
  ('{"prefer": "call", "phone": null}'), ('{"prefer": "sms"}'), ('{"network": "globe"}'), ('{"network": "smart", "phone": null}')) t(p);
do $$ begin perform public.save_reach('[1]'::jsonb); perform pg_temp.check('refused: an array', false);
exception when sqlstate '22023' then perform pg_temp.check('refused: an array', true); end $$;
select pg_temp.check('nothing was saved by a refused answer', (select reach is null and reach_at is null from public.users where id = pg_temp.u(1)));

-- The app can't write the answer into users itself
grant select, insert, update on public.users to authenticated;
set role authenticated;
update public.users set reach = '{"prefer": "sms"}', reach_at = now(), username = 'one-b' where id = '00000000-0000-0000-0000-000000000001';
insert into public.users (id, username, reach, reach_at) values ('00000000-0000-0000-0000-000000000009', 'nine', '{"x": 1}', now());
reset role;
select pg_temp.check('the app cannot write the answer itself, the rest of its update goes on',
  (select reach is null and reach_at is null and username = 'one-b' from public.users where id = pg_temp.u(1))
  and (select reach is null and reach_at is null from public.users where id = pg_temp.u(9)));

-- Saved: phone typed only (no code), the server decides verified / taken and the time
select pg_temp.check('saved', public.save_reach(pg_temp.ans('{"phone": "+63 917 000 0001", "phone_verified": true, "deal_at": "2000-01-01", "hack": 1}')));
select pg_temp.check('typed only: not verified though the app said so, only these keys, deal_at from the server',
  pg_temp.reach(1) - 'deal_at' = '{"prefer": "whatsapp", "awake": "night", "phone": "+639170000001", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb
  and (pg_temp.reach(1)->>'deal_at')::timestamptz > now() - interval '1 minute', pg_temp.reach(1)::text);
select pg_temp.check('answered: never shown again', public.reach_state()->>'show' = 'false');

-- A number another account signed in with = taken, even if the app did not say so
update public.users set reach = null, reach_at = null where id = pg_temp.u(1);
select pg_temp.check('saved with a taken number', public.save_reach(pg_temp.ans('{"phone": "+639170000004", "prefer": "call"}')));
select pg_temp.check('taken by another account', (pg_temp.reach(1)->>'phone_taken')::boolean and not (pg_temp.reach(1)->>'phone_verified')::boolean, pg_temp.reach(1)::text);
update public.users set reach = null, reach_at = null where id = pg_temp.u(1);
update public.users set reach = null, reach_at = null where id = pg_temp.u(1);
select pg_temp.check('a Smart number: saved as typed, network kept, a phone call allowed',
  public.save_reach(pg_temp.ans('{"phone": "+639180000001", "prefer": "call", "network": "smart"}'))
  and pg_temp.reach(1)->>'network' = 'smart' and not (pg_temp.reach(1)->>'phone_verified')::boolean and pg_temp.reach(1)->>'prefer' = 'call', pg_temp.reach(1)::text);
update public.users set reach = null, reach_at = null where id = pg_temp.u(1);
select pg_temp.check('the app said taken', public.save_reach(pg_temp.ans('{"phone_taken": true}')) and (pg_temp.reach(1)->>'phone_taken')::boolean);

-- Their own confirmed sign-in phone = verified
select pg_temp.as_user(4);
select pg_temp.check('own confirmed phone: verified, Messenger allowed',
  public.save_reach('{"prefer": "messenger", "awake": "day", "phone": "+639170000004"}')
  and (pg_temp.reach(4)->>'phone_verified')::boolean and not (pg_temp.reach(4)->>'phone_taken')::boolean, pg_temp.reach(4)::text);
-- No phone at all is allowed when another line is preferred (the card itself always asks for one)
select pg_temp.as_user(5);
select pg_temp.check('no phone, Messenger', public.save_reach('{"prefer": "messenger", "awake": "day", "phone": null}')
  and pg_temp.reach(5)->'phone' = 'null'::jsonb and not (pg_temp.reach(5)->>'phone_verified')::boolean);

-- The team's block
select pg_temp.as_user(1);
do $$ begin perform public.admin_user_reach(pg_temp.u(1)); perform pg_temp.check('a borrower cannot read the team block', false);
exception when sqlstate '42501' then perform pg_temp.check('a borrower cannot read the team block', true); end $$;
select pg_temp.as_user(7);
select pg_temp.check('admin: the block', (select r->>'on' = 'true' and r->'reach'->>'prefer' = 'messenger' and r->>'sign_in_phone' = 'true'
  and (r->>'messenger_last_seen')::timestamptz = '2026-12-18 10:00+00' and r->>'reach_at' is not null from (select public.admin_user_reach(pg_temp.u(4)) r) x),
  public.admin_user_reach(pg_temp.u(4))::text);
select pg_temp.check('admin: someone not asked', (select r->'reach' = 'null'::jsonb and r->>'sign_in_phone' = 'false' from (select public.admin_user_reach(pg_temp.u(7)) r) x));

-- Rights
select pg_temp.check('visitors cannot call the card', not has_function_privilege('anon', 'public.save_reach(jsonb)', 'execute') and not has_function_privilege('anon', 'public.reach_state()', 'execute')
  and has_function_privilege('authenticated', 'public.save_reach(jsonb)', 'execute') and has_function_privilege('authenticated', 'public.reach_state()', 'execute'));
select pg_temp.check('the switch helper is not callable from outside', not has_function_privilege('authenticated', 'app_private.reach_card_on(uuid)', 'execute'));
select pg_temp.check('visitors cannot call the team block', not has_function_privilege('anon', 'public.admin_user_reach(uuid)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema auth;
grant usage on schema app_private, public, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table auth.users (id uuid primary key, phone text, phone_confirmed_at timestamptz);
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select auth.uid() = '00000000-0000-0000-0000-000000000007'::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id uuid primary key, username text, market text, is_test boolean, messenger_verified_at timestamptz, whatsapp_verified_at timestamptz);
create table public.messenger_contacts (contact_id text primary key, last_seen_at timestamptz, user_id uuid);
insert into public.users (id, username, market, is_test, messenger_verified_at, whatsapp_verified_at) values
  ('00000000-0000-0000-0000-000000000001', 'one', null, false, null, now()),
  ('00000000-0000-0000-0000-000000000002', 'two', 'ID', false, now(), now()),
  ('00000000-0000-0000-0000-000000000004', 'four', 'PH', true, now(), null),
  ('00000000-0000-0000-0000-000000000005', 'five', null, false, now(), null),
  ('00000000-0000-0000-0000-000000000007', 'admin', null, false, null, null);
insert into auth.users (id, phone, phone_confirmed_at) values
  ('00000000-0000-0000-0000-000000000004', '639170000004', now()),
  ('00000000-0000-0000-0000-000000000005', '639170000005', null);
insert into public.messenger_contacts values ('c4a', '2026-12-10 10:00+00', '00000000-0000-0000-0000-000000000004'), ('c4b', '2026-12-18 10:00+00', '00000000-0000-0000-0000-000000000004');
\endif

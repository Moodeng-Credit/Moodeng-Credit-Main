-- Behaviour tests for migration 20261130110000_base_lessons.sql: the switch, my_base_lessons(), base_lesson_event()
-- (ownership, validation, size cap, rate limit, progress rules), admin_base_lessons(), RLS and grants.
--
-- Run against a THROWAWAY Postgres only (never production), e.g. PGlite or:
--   createdb basetest
--   psql -d basetest -f supabase/tests/base_lessons.test.sql                 -- part 1: stand-ins (Supabase-like roles + defaults)
--   psql -d basetest -f supabase/migrations/20261130110000_base_lessons.sql  (twice, to prove that is safe)
--   psql -d basetest -v run_tests=1 -f supabase/tests/base_lessons.test.sql
--
-- Expected final line: "N/N passed". Every person here is made up (numbered ids).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false); end $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- run one statement as the signed-in role; returns the SQLSTATE it failed with, or 'ok'
create or replace function pg_temp.try_sql(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.ev(p jsonb) returns jsonb language sql as $$ select public.base_lesson_event(p) $$;
create or replace function pg_temp.prog(n int) returns public.base_lesson_progress language sql as $$
  select * from public.base_lesson_progress where user_id = pg_temp.u(n) $$;

insert into public.users (id, market) select pg_temp.u(n), case when n = 9 then 'ID' else 'PH' end from generate_series(1, 12) n;
insert into public.admin_users (user_id, active) values (pg_temp.u(12), true);

-- ════ A. grants, RLS, signed-out ═══════════════════════════════════════════════════════════════════════════
select pg_temp.check('RLS is on for both tables',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.base_lesson_progress'::regclass, 'public.base_lesson_attempts'::regclass)));
select pg_temp.check('no table privileges for anon or authenticated (Supabase default grants revoked)',
  not has_table_privilege('authenticated', 'public.base_lesson_progress', 'select')
  and not has_table_privilege('authenticated', 'public.base_lesson_attempts', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'public.base_lesson_attempts', 'select'));
select pg_temp.check('anon cannot execute the RPCs; authenticated can; nobody but the owner can run the switch helper',
  not has_function_privilege('anon', 'public.my_base_lessons()', 'execute')
  and not has_function_privilege('anon', 'public.base_lesson_event(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.admin_base_lessons(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_base_lessons()', 'execute')
  and has_function_privilege('authenticated', 'public.base_lesson_event(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.base_lessons_on(uuid)', 'execute'));
select pg_temp.check('every function is SECURITY DEFINER with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where (s.nspname, p.proname) in (('public', 'my_base_lessons'), ('public', 'base_lesson_event'), ('public', 'admin_base_lessons'), ('app_private', 'base_lessons_on'))),
  (select string_agg(p.proname || coalesce(array_to_string(p.proconfig, ','), '-'), ' ') from pg_proc p where p.proname like '%base_lesson%'));

set role authenticated;
select pg_temp.as_user(1);
select pg_temp.check('authenticated: a direct read of the tables is refused', pg_temp.try_sql('select * from public.base_lesson_attempts') = '42501');
select pg_temp.check('authenticated: a direct write to progress is refused',
  pg_temp.try_sql('insert into public.base_lesson_progress (user_id) values (''00000000-0000-0000-0000-000000000001'')') = '42501');
select pg_temp.as_user(null);
select pg_temp.check('signed out (no auth.uid()): my_base_lessons refuses', pg_temp.try_sql('select public.my_base_lessons()') = '42501');
select pg_temp.check('signed out: base_lesson_event refuses',
  pg_temp.try_sql($q$select public.base_lesson_event('{"action":"start","kind":"lesson","where":"cashout"}')$q$) = '42501');
reset role;
set role anon;
select pg_temp.as_user(1);
select pg_temp.check('anon role: my_base_lessons is not executable', pg_temp.try_sql('select public.my_base_lessons()') = '42501');
reset role;

-- ════ B. the switch ═══════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('default after the migration: {"mode":"off"}', (select value::jsonb ->> 'mode' from public.telegram_bot_settings where key = 'base_lessons') = 'off');
set role authenticated;
select pg_temp.as_user(1);
select pg_temp.check('off: my_base_lessons = {"enabled": false} and nothing else', public.my_base_lessons() = '{"enabled": false}'::jsonb, public.my_base_lessons()::text);
select pg_temp.check('off: events are ignored, nothing stored',
  pg_temp.ev('{"action":"start","kind":"lesson","where":"cashout"}') = '{"ignored": true}'::jsonb);
reset role;
select pg_temp.check('off: no rows written', not exists (select 1 from public.base_lesson_attempts) and not exists (select 1 from public.base_lesson_progress));
update public.telegram_bot_settings set value = '{"mode":"test","user_ids":["00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000009","00000000-0000-0000-0000-000000000012"]}' where key = 'base_lessons';
set role authenticated;
select pg_temp.as_user(1);
select pg_temp.check('test: a listed account is on', (public.my_base_lessons() ->> 'enabled')::boolean);
select pg_temp.as_user(2);
select pg_temp.check('test: an account not in the list is off', public.my_base_lessons() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(9);
select pg_temp.check('test: a listed account in market ID is still off (no Base lessons in Indonesia)', public.my_base_lessons() = '{"enabled": false}'::jsonb);
reset role;
update public.telegram_bot_settings set value = 'on' where key = 'base_lessons';
select pg_temp.check('plain text on works', app_private.base_lessons_on(pg_temp.u(2)));
update public.telegram_bot_settings set value = 'all' where key = 'base_lessons';
select pg_temp.check('plain text all works', app_private.base_lessons_on(pg_temp.u(2)));
update public.telegram_bot_settings set value = '{"mode":"test","user_ids":[]}' where key = 'base_lessons';
select pg_temp.check('test with an empty list = nobody', not app_private.base_lessons_on(pg_temp.u(1)));
update public.telegram_bot_settings set value = '{"mode":"bogus"}' where key = 'base_lessons';
select pg_temp.check('unknown mode = off', not app_private.base_lessons_on(pg_temp.u(2)));
update public.telegram_bot_settings set value = '{not json' where key = 'base_lessons';
select pg_temp.check('broken value = off', not app_private.base_lessons_on(pg_temp.u(2)));
update public.telegram_bot_settings set value = '{"mode":"on"}' where key = 'base_lessons';
select pg_temp.check('on: everyone (outside market ID)', app_private.base_lessons_on(pg_temp.u(5)));

-- ════ C. a first-timer, start to finish ═══════════════════════════════════════════════════════════════════
set role authenticated;
select pg_temp.as_user(1);
create temp table c0 as select public.my_base_lessons() as s;
select pg_temp.check('first-timer: nothing done, no history',
  (select (s ->> 'enabled')::boolean and s ->> 'lesson_passed_at' is null and s ->> 'pinball_done_at' is null and s ->> 'basket_done_at' is null
          and not (s ? 'pinball_again') and not (s ->> 'history_cashout')::boolean and not (s ->> 'history_repay')::boolean from c0),
  (select s::text from c0));
create temp table c1 as select pg_temp.ev('{"action":"start","kind":"lesson","where":"cashout","app":"PDAX","lang":"fil","device":"android_messenger"}') as r;
select pg_temp.check('start returns an attempt id', (select r ->> 'attempt_id' is not null and r ->> 'status' = 'started' from c1), (select r::text from c1));
create temp table c2 as select pg_temp.ev(jsonb_build_object('action', 'finish', 'attempt_id', (select r ->> 'attempt_id' from c1), 'kind', 'lesson', 'where', 'cashout',
  'app', 'PDAX', 'lang', 'fil', 'seconds', 41.37, 'check_tries', 2, 'read_again', 1, 'tap_version', false,
  'wrong', jsonb_build_array(jsonb_build_object('net', 'Worldchain', 'at', 'q1'), jsonb_build_object('net', 'Worldchain', 'at', 'q2'), jsonb_build_object('net', 'Solana', 'at', 'q3')),
  'answers', jsonb_build_array(jsonb_build_object('q', 1, 'pick', 'Worldchain', 'ok', false), jsonb_build_object('q', 1, 'pick', 'Base', 'ok', true)),
  'panels', jsonb_build_array(jsonb_build_object('i', 0, 'ms', 3200), jsonb_build_object('i', 1, 'ms', 5100)))) as r;
select pg_temp.check('finish updates the same row', (select r ->> 'status' = 'finished' and r ->> 'attempt_id' = (select r ->> 'attempt_id' from c1) from c2), (select r::text from c2));
create temp table c3 as select public.my_base_lessons() as s;
select pg_temp.check('lesson finished -> lesson_passed_at set, games still to do',
  (select s ->> 'lesson_passed_at' is not null and s ->> 'pinball_done_at' is null from c3));
create temp table c4 as select pg_temp.ev(('{"action":"finish","attempt_id":"' || (select r ->> 'attempt_id' from c1) || '","kind":"lesson","where":"cashout"}')::jsonb) as r;
select pg_temp.check('a second finish for the same attempt changes nothing (already)', (select (r ->> 'already')::boolean from c4));
reset role;
select pg_temp.check('the attempt row holds everything measured',
  (select status = 'finished' and seconds = 41.4 and wrong_picks = 3 and wrong_networks = array['Solana', 'Worldchain'] and check_tries = 2 and read_again = 1
          and jsonb_array_length(answers) = 2 and jsonb_array_length(panels) = 2 and app = 'PDAX' and lang = 'fil' and device = 'android_messenger' and ended_at is not null
   from public.base_lesson_attempts where user_id = pg_temp.u(1) and kind = 'lesson'),
  (select row_to_json(a)::text from public.base_lesson_attempts a where user_id = pg_temp.u(1) and kind = 'lesson'));
set role authenticated;
select pg_temp.as_user(1);
select pg_temp.ev('{"action":"finish","kind":"pinball","where":"cashout","app":"PDAX","seconds":33,"wrong":[{"net":"Polygon","at":"lane"}]}');
select pg_temp.check('finish without a start (start lost) inserts a finished row and moves progress: pinball done',
  (select public.my_base_lessons() ->> 'pinball_done_at' is not null));
select pg_temp.ev('{"action":"finish","kind":"basket","where":"repay","app":"PDAX","replay":true}');
select pg_temp.check('a replay never moves progress (basket still to do)', (select public.my_base_lessons() ->> 'basket_done_at' is null));
select pg_temp.ev('{"action":"finish","kind":"basket","where":"play"}');
select pg_temp.check('the Play list (where=play) is always a replay', (select public.my_base_lessons() ->> 'basket_done_at' is null));
select pg_temp.ev('{"action":"finish","kind":"basket","where":"cashout"}');
select pg_temp.check('a basket outside repay does not count as the repay lesson', (select public.my_base_lessons() ->> 'basket_done_at' is null));
select pg_temp.ev('{"action":"abandon","kind":"basket","where":"repay"}');
select pg_temp.check('an abandoned basket (Skip for now) does not count', (select public.my_base_lessons() ->> 'basket_done_at' is null));
select pg_temp.ev('{"action":"finish","kind":"basket","where":"repay"}');
select pg_temp.check('basket finished at repay -> basket_done_at set', (select public.my_base_lessons() ->> 'basket_done_at' is not null));
reset role;
select pg_temp.check('replay rows are marked replay', (select count(*) = 2 from public.base_lesson_attempts where user_id = pg_temp.u(1) and replay));
select pg_temp.check('abandoned rows are kept with their status', (select count(*) = 1 from public.base_lesson_attempts where user_id = pg_temp.u(1) and status = 'abandoned'));

-- ════ D. the cash-out check is one tick box: nothing brings the pinball back ═══════════════════════════════
-- (the pinball_again column is left in the table, unused: no event sets it, no answer carries it)
set role authenticated;
select pg_temp.as_user(1);
select pg_temp.ev('{"action":"finish","kind":"cashout_tick","where":"cashout","app":"PDAX","seconds":4}');
select pg_temp.ev('{"action":"finish","kind":"cashout_tick","where":"cashout","app":"PDAX","wrong":[{"net":"Worldchain","at":"tick"}]}');
select pg_temp.check('my_base_lessons() carries no pinball_again', not (public.my_base_lessons() ? 'pinball_again'));
select pg_temp.ev('{"action":"abandon","kind":"pinball","where":"cashout"}');
select pg_temp.check('a skipped pinball later changes nothing: pinball_done_at kept', public.my_base_lessons() ->> 'pinball_done_at' is not null);
select pg_temp.ev('{"action":"finish","kind":"pinball","where":"cashout","replay":true}');
select pg_temp.ev('{"action":"finish","kind":"cashout_tick","where":"cashout","wrong":[{"net":"Solana","at":"tick"}]}');
select pg_temp.ev('{"action":"finish","kind":"pinball","where":"play"}');
reset role;
select pg_temp.check('a wrong pick sent with a tick is recorded on the attempt and never sets pinball_again (column left, unused)',
  (select not pinball_again and pinball_again_set_at is null from public.base_lesson_progress where user_id = pg_temp.u(1))
  and (select count(*) = 2 from public.base_lesson_attempts where user_id = pg_temp.u(1) and kind = 'cashout_tick' and wrong_picks = 1));
select pg_temp.check('admin_base_lessons() carries no pinball_again either',
  (select pg_get_functiondef('public.admin_base_lessons(uuid)'::regprocedure) not like '%pinball_again%'));

-- ════ E. ownership ═══════════════════════════════════════════════════════════════════════════════════════
set role authenticated;
select pg_temp.as_user(2);
create temp table e1 as select pg_temp.ev('{"action":"start","kind":"pinball","where":"cashout"}') as r;
select pg_temp.as_user(3);
select pg_temp.check('another account cannot finish my attempt',
  pg_temp.try_sql('select public.base_lesson_event(''{"action":"finish","kind":"pinball","where":"cashout","attempt_id":"' || (select r ->> 'attempt_id' from e1) || '"}'')') = '22023');
select pg_temp.check('... and my progress did not move for them', public.my_base_lessons() ->> 'pinball_done_at' is null);
select pg_temp.as_user(2);
select pg_temp.check('the attempt kind must match its start',
  pg_temp.try_sql('select public.base_lesson_event(''{"action":"finish","kind":"basket","where":"repay","attempt_id":"' || (select r ->> 'attempt_id' from e1) || '"}'')') = '22023');
select pg_temp.check('admin_base_lessons refuses a non-admin', pg_temp.try_sql('select public.admin_base_lessons(''00000000-0000-0000-0000-000000000001'')') = '42501');
reset role;
select pg_temp.check('the started attempt of person 2 is still started (walked away)',
  (select status = 'started' from public.base_lesson_attempts where id = (select (r ->> 'attempt_id')::uuid from e1)));

-- ════ F. validation and the size cap ═════════════════════════════════════════════════════════════════════
set role authenticated;
select pg_temp.as_user(4);
create temp table f as select v.name, pg_temp.try_sql('select public.base_lesson_event(' || quote_literal(v.p) || '::jsonb)') as st from (values
  ('not an object', '[1,2]'),
  ('no action', '{"kind":"lesson","where":"cashout"}'),
  ('bad action', '{"action":"delete","kind":"lesson","where":"cashout"}'),
  ('bad kind', '{"action":"start","kind":"loan","where":"cashout"}'),
  ('bad where', '{"action":"start","kind":"lesson","where":"loan_request"}'),
  ('bad app', '{"action":"start","kind":"lesson","where":"cashout","app":"Binance"}'),
  ('bad lang', '{"action":"start","kind":"lesson","where":"cashout","lang":"id"}'),
  ('replay not boolean', '{"action":"start","kind":"lesson","where":"cashout","replay":"yes"}'),
  ('seconds negative', '{"action":"finish","kind":"lesson","where":"cashout","seconds":-1}'),
  ('seconds as text', '{"action":"finish","kind":"lesson","where":"cashout","seconds":"9"}'),
  ('wrong not an array', '{"action":"finish","kind":"lesson","where":"cashout","wrong":{"net":"Solana"}}'),
  ('wrong net with SQL in it', '{"action":"finish","kind":"lesson","where":"cashout","wrong":[{"net":"x''; drop table users;--","at":"q1"}]}'),
  ('wrong net too long', '{"action":"finish","kind":"lesson","where":"cashout","wrong":[{"net":"ABCDEFGHIJKLMNOPQRSTUVWXYZ","at":"q1"}]}'),
  ('answer q out of range', '{"action":"finish","kind":"lesson","where":"cashout","answers":[{"q":7,"pick":"Base","ok":true}]}'),
  ('answer ok not boolean', '{"action":"finish","kind":"lesson","where":"cashout","answers":[{"q":1,"pick":"Base","ok":"yes"}]}'),
  ('panel ms too big', '{"action":"finish","kind":"lesson","where":"cashout","panels":[{"i":0,"ms":99999999}]}'),
  ('check_tries too big', '{"action":"finish","kind":"lesson","where":"cashout","check_tries":5000}'),
  ('attempt id not a uuid', '{"action":"finish","kind":"lesson","where":"cashout","attempt_id":"abc"}'),
  ('unknown attempt id', '{"action":"finish","kind":"lesson","where":"cashout","attempt_id":"11111111-1111-1111-1111-111111111111"}')
) v(name, p);
select pg_temp.check('every bad payload is refused with 22023 (' || count(*) || ' cases)', bool_and(st = '22023'),
  string_agg(name || '=' || st, ', ') filter (where st <> '22023')) from f;
select pg_temp.check('more than 40 wrong picks is refused',
  pg_temp.try_sql('select public.base_lesson_event(' || quote_literal(jsonb_build_object('action', 'finish', 'kind', 'pinball', 'where', 'cashout',
    'wrong', (select jsonb_agg(jsonb_build_object('net', 'Solana', 'at', 'lane')) from generate_series(1, 41)))::text) || '::jsonb)') = '22023');
select pg_temp.check('a payload over 8 KB is refused',
  pg_temp.try_sql('select public.base_lesson_event(' || quote_literal(jsonb_build_object('action', 'start', 'kind', 'lesson', 'where', 'cashout', 'pad', repeat('x', 9000))::text) || '::jsonb)') = '22023');
select pg_temp.check('the device hint is cleaned and cut to 40 characters',
  (select (pg_temp.ev(jsonb_build_object('action', 'start', 'kind', 'toss', 'where', 'play', 'device', 'ios_fb<script>' || repeat('a', 60))) ->> 'attempt_id') is not null));
reset role;
select pg_temp.check('... stored as letters/digits/underscore only', (select device = left('ios_fbscript' || repeat('a', 60), 40) from public.base_lesson_attempts where user_id = pg_temp.u(4) and kind = 'toss'));
select pg_temp.check('nothing was stored for the refused payloads', (select count(*) = 1 from public.base_lesson_attempts where user_id = pg_temp.u(4)));

-- ════ G. rate limit: 30 events a minute per account ═══════════════════════════════════════════════════════
update public.base_lesson_progress set rl_window = null, rl_count = 0;
set role authenticated;
select pg_temp.as_user(5);
create temp table g (i int, st text);
do $$ begin for i in 1..31 loop
  insert into g values (i, pg_temp.try_sql('select public.base_lesson_event(''{"action":"start","kind":"toss","where":"play"}'')'));
end loop; end $$;
select pg_temp.check('events 1-30 in one minute go through, the 31st is refused (53400)',
  (select bool_and(st = 'ok') from g where i <= 30) and (select st from g where i = 31) = '53400', (select string_agg(i || ':' || st, ' ') from g where st <> 'ok'));
select pg_temp.as_user(6);
select pg_temp.check('the limit is per account (person 6 is fine)', pg_temp.try_sql('select public.base_lesson_event(''{"action":"start","kind":"toss","where":"play"}'')') = 'ok');
reset role;
update public.base_lesson_progress set rl_window = now() - interval '61 seconds' where user_id = pg_temp.u(5);
set role authenticated;
select pg_temp.as_user(5);
select pg_temp.check('a minute later person 5 can send again', pg_temp.try_sql('select public.base_lesson_event(''{"action":"start","kind":"toss","where":"play"}'')') = 'ok');
reset role;

-- ════ H. returning borrowers: history before they ever met the lessons ═══════════════════════════════════
insert into public.withdrawals (borrower_user_id, created_at) values (pg_temp.u(7), now() - interval '20 days');
insert into public.loans (id, borrower_user_id, repayment_status, funded_at, repaid_at, repaid_amount) values
  (gen_random_uuid(), pg_temp.u(7), 'Paid', now() - interval '40 days', now() - interval '10 days', 22),
  (gen_random_uuid(), pg_temp.u(8), 'Not Paid', now() - interval '5 days', null, 0);
set role authenticated;
select pg_temp.as_user(7);
select pg_temp.check('cashed out and repaid before launch: returning on both sides',
  (public.my_base_lessons() ->> 'history_cashout')::boolean and (public.my_base_lessons() ->> 'history_repay')::boolean);
select pg_temp.as_user(8);
select pg_temp.ev('{"action":"start","kind":"lesson","where":"cashout"}');
reset role;
insert into public.withdrawals (borrower_user_id, created_at) values (pg_temp.u(8), now() + interval '1 minute');
update public.loans set repaid_amount = 5 where borrower_user_id = pg_temp.u(8);
set role authenticated;
select pg_temp.as_user(8);
select pg_temp.check('a new borrower whose cash-out came after their first lesson is not "history" (the games still count)',
  not (public.my_base_lessons() ->> 'history_cashout')::boolean);
select pg_temp.check('a part-payment on a loan funded before their first lesson counts as repay history',
  (public.my_base_lessons() ->> 'history_repay')::boolean);
reset role;

-- ════ I. admin summary ═══════════════════════════════════════════════════════════════════════════════════
set role authenticated;
select pg_temp.as_user(12);
create temp table i1 as select public.admin_base_lessons(pg_temp.u(1)) as a;
reset role;
select pg_temp.check('admin summary: passed, tries, wrong networks picked, games abandoned',
  (select a ->> 'lesson_passed_at' is not null and (a ->> 'check_tries')::int = 2 and (a ->> 'lesson_wrong_answers')::int = 3
          and (a -> 'wrong_networks' ->> 'Worldchain')::int = 3 and (a -> 'wrong_networks' ->> 'Solana')::int = 2
          and (a -> 'abandoned' ->> 'basket')::int = 1 and (a -> 'abandoned' ->> 'pinball')::int = 1
          and (a ->> 'replays')::int = 4 and (a ->> 'switch_on')::boolean from i1),
  (select a::text from i1));

select name, ok, detail from results where not ok;
select (count(*) filter (where ok)) || '/' || count(*) || ' passed' as summary from results;
\else
-- ── part 1: stand-ins for what Supabase has (roles, default grants, auth.uid(), the tables the functions read) ──
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
create schema if not exists private;
grant usage on schema public, auth to anon, authenticated;
-- Supabase gives anon + authenticated everything on new public tables and functions by default
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table if not exists public.users (id uuid primary key, market text);
create table if not exists public.loans (id uuid primary key, borrower_user_id uuid, repayment_status text, funded_at timestamptz,
  repaid_at timestamptz, repaid_amount numeric);
create table if not exists public.withdrawals (id uuid primary key default gen_random_uuid(), borrower_user_id uuid not null references public.users (id),
  created_at timestamptz default now());
create table if not exists public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz not null default now());
create table if not exists public.admin_users (user_id uuid primary key, active boolean not null default true);
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid() and active = true) $$;
grant usage on schema private to authenticated;
grant execute on function private.current_user_is_admin() to authenticated;
\endif

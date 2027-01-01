-- Behaviour tests for 20270102200000_where_people_stop.sql, on ONE throwaway local database. Never against production.
-- Order: part 1 of supabase/tests/base_lessons.test.sql (its stand-ins), 20261130110000_base_lessons.sql,
-- 20261206000000_base_lesson_repay_saves.sql, then
--   a. this file (no variables)                     the table of 20261128200000_chomp_bonus_proof.sql, nothing else of it
--   b. 20270102200000_where_people_stop.sql         once and twice
--   c. this file with -v run_tests=1                expected final line: "N/N passed"
-- Everyone here is made up.
\set ON_ERROR_STOP 1

\if :{?run_tests}
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.fails(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.s(n int) returns public.chomp_sessions language sql as $$ select * from public.chomp_sessions where id = pg_temp.u(900 + n) $$;
create or replace function pg_temp.a(p uuid) returns public.base_lesson_attempts language sql as $$ select * from public.base_lesson_attempts where id = p $$;

insert into public.users (id) select pg_temp.u(n) from generate_series(41, 44) n;
insert into public.admin_users (user_id, active) values (pg_temp.u(44), true);
insert into public.telegram_bot_settings (key, value) values ('base_lessons', '{"mode":"on"}') on conflict (key) do update set value = excluded.value;
insert into public.chomp_sessions (id, user_id, last_level, last_level_at, bonus_granted) values (pg_temp.u(901), pg_temp.u(41), 2, now(), true), (pg_temp.u(902), pg_temp.u(42), 0, null, false);

-- ── how a run of Shark Chomp ends ──
select pg_temp.me(41);
select pg_temp.check('left: the six columns', public.chomp_run_end(pg_temp.u(901), '{"end_how":"left","end_wave":1,"end_seconds":12.7,"sharks_bitten":1,"hearts_lost":2,"guided":true}') = '{"ok": true}'
  and (select (x.end_how, x.end_wave, x.end_seconds, x.sharks_bitten, x.hearts_lost, x.guided) = ('left', 1, 12, 1, 2, true) from pg_temp.s(1) x));
select pg_temp.check('came back and lost: the later call stands', public.chomp_run_end(pg_temp.u(901), '{"end_how":"over","end_wave":3,"end_seconds":80,"sharks_bitten":9,"hearts_lost":4,"guided":true}') = '{"ok": true}'
  and (select (x.end_how, x.end_wave) = ('over', 3) from pg_temp.s(1) x));
select pg_temp.check('what the rewards read is untouched', (select x.last_level = 2 and x.last_level_at is not null and x.bonus_granted from pg_temp.s(1) x));
select pg_temp.check('numbers are held to a sane range', public.chomp_run_end(pg_temp.u(901), '{"end_how":"over","end_wave":-4,"end_seconds":1e12,"sharks_bitten":99999999999,"hearts_lost":-1}') = '{"ok": true}'
  and (select x.end_wave = 1 and x.end_seconds = 86400 and x.sharks_bitten = 5000 and x.hearts_lost = 0 and x.guided is null from pg_temp.s(1) x));
select pg_temp.check('words where numbers belong are nothing', public.chomp_run_end(pg_temp.u(901), '{"end_how":"over","end_wave":"two","guided":"yes"}') = '{"ok": true}'
  and (select x.end_wave is null and x.guided is null from pg_temp.s(1) x));
select pg_temp.check('an unknown or missing end is refused', public.chomp_run_end(pg_temp.u(901), '{"end_how":"won"}') = '{"ok": false}' and public.chomp_run_end(pg_temp.u(901), '{}') = '{"ok": false}'
  and public.chomp_run_end(pg_temp.u(901), '[]') = '{"ok": false}' and public.chomp_run_end(pg_temp.u(901), null) = '{"ok": false}' and (select x.end_how = 'over' from pg_temp.s(1) x));
select pg_temp.check('someone else''s run: nothing', public.chomp_run_end(pg_temp.u(902), '{"end_how":"left"}') = '{"ok": false}' and (select x.end_how is null from pg_temp.s(2) x));
select pg_temp.me(null);
select pg_temp.check('signed out: nothing', public.chomp_run_end(pg_temp.u(901), '{"end_how":"left"}') = '{"ok": false}');
select pg_temp.check('signed-in people only', has_function_privilege('authenticated', 'public.chomp_run_end(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'public.chomp_run_end(uuid, jsonb)', 'execute'));

-- ── where the lesson is left ──
select pg_temp.me(43);
create temp table t as select (public.base_lesson_event('{"action":"start","kind":"lesson","where":"repay","app":"PDAX"}') ->> 'attempt_id')::uuid as id;
create or replace function pg_temp.ev(p text) returns jsonb language sql as $$ select public.base_lesson_event(p::jsonb || jsonb_build_object('kind', 'lesson', 'where', 'repay', 'app', 'PDAX', 'attempt_id', (select id from t))) $$;
select pg_temp.check('left while reading', pg_temp.ev('{"action":"abandon","seconds":9,"panels":[{"i":0,"ms":3000}],"left_card":1,"left_question":null}') ->> 'status' = 'abandoned'
  and (select x.status = 'abandoned' and x.left_card = 1 and x.left_question is null and jsonb_array_length(x.panels) = 1 from pg_temp.a((select id from t)) x));
select pg_temp.check('left again further on: the newer spot', pg_temp.ev('{"action":"abandon","seconds":30,"left_card":3,"left_question":1}') ->> 'status' = 'abandoned'
  and (select x.left_card = 3 and x.left_question = 1 from pg_temp.a((select id from t)) x));
select pg_temp.me(44);
select pg_temp.check('the team sees the last one', (public.admin_base_lessons(pg_temp.u(43)) -> 'last_left') - 'at' = '{"card": 3, "question": 1, "app": "PDAX"}');
select pg_temp.me(43);
select pg_temp.check('held to the lesson''s size', pg_temp.ev('{"action":"abandon","left_card":900,"left_question":-5}') ->> 'status' = 'abandoned' and (select x.left_card = 12 and x.left_question = 0 from pg_temp.a((select id from t)) x));
select pg_temp.check('a spot that is no number is refused', pg_temp.fails($$select pg_temp.ev('{"action":"abandon","left_card":"two"}')$$) = '22023' and pg_temp.fails($$select pg_temp.ev('{"action":"abandon","left_question":[1]}')$$) = '22023');
select pg_temp.check('came back and finished: finished wins', pg_temp.ev('{"action":"finish","seconds":70,"answers":[{"q":1,"pick":"Base","ok":true}]}') ->> 'status' = 'finished'
  and (select x.status = 'finished' and x.left_card is null and x.left_question is null and x.seconds = 70 from pg_temp.a((select id from t)) x));
select pg_temp.check('and the lesson is passed', (select lesson_passed_at is not null from public.base_lesson_progress where user_id = pg_temp.u(43)));
select pg_temp.check('a late "left" does not undo it', (pg_temp.ev('{"action":"abandon","left_card":1}') ->> 'already')::boolean and (select x.status = 'finished' from pg_temp.a((select id from t)) x));
select pg_temp.check('still one attempt', (select count(*) = 1 from public.base_lesson_attempts where user_id = pg_temp.u(43)));
select pg_temp.me(42);
select pg_temp.check('nobody finishes another person''s attempt', pg_temp.fails($$select pg_temp.ev('{"action":"finish"}')$$) = '22023');
select pg_temp.me(44);
select pg_temp.check('nothing left: nothing said', public.admin_base_lessons(pg_temp.u(43)) -> 'last_left' = 'null');
select pg_temp.me(43);
select pg_temp.check('still admins only', pg_temp.fails($$select public.admin_base_lessons(pg_temp.u(43))$$) = '42501');

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' :: ' || coalesce(detail, '') end from results order by id;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
create table if not exists public.chomp_sessions (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users(id) on delete cascade,
   started_at timestamptz not null default now(),
   last_level integer not null default 0,
   last_level_at timestamptz,
   bonus_granted boolean not null default false
);
alter table public.chomp_sessions enable row level security;
revoke all on public.chomp_sessions from anon, authenticated;
\endif

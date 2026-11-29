-- Behaviour tests for migration 20261128200000_chomp_bonus_proof.sql (Shark bonus needs proof of play).
--
-- Run against a THROWAWAY Postgres database only (never production). Part 1 creates minimal stand-ins for
-- the Supabase pieces the migrations need (auth.uid(), roles anon / authenticated, users, trust points,
-- limit_boost_spins, voucher_blocked_users); then apply the previous version and this migration (twice, to
-- show it is safe to re-run), then run the tests:
--
--   createdb chomptest
--   psql -d chomptest -f supabase/tests/chomp_bonus_proof.test.sql                 -- part 1 creates stubs
--   psql -d chomptest -f supabase/migrations/20261128060000_shark_bonus_bank.sql
--   psql -d chomptest -f supabase/migrations/20261128200000_chomp_bonus_proof.sql
--   psql -d chomptest -f supabase/migrations/20261128200000_chomp_bonus_proof.sql
--   psql -d chomptest -v run_tests=1 -f supabase/tests/chomp_bonus_proof.test.sql
--
-- Expected final line: "50/50 passed". All people here are made up (u1..u13). Time is moved by shifting a
-- session's started_at / last_level_at into the past (pg_temp.wait), so it doesn't depend on the clock.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.start(p uuid) returns uuid language plpgsql as $$
begin perform pg_temp.as_user(p); return public.chomp_start(); end $$;
create or replace function pg_temp.claim(p uuid, lvl int, sess uuid) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(p); return public.chomp_level_reward(lvl, sess); end $$;
-- "secs seconds pass" for a session.
create or replace function pg_temp.wait(sess uuid, secs int) returns void language sql as $$
  update public.chomp_sessions set started_at = started_at - make_interval(secs => secs),
    last_level_at = last_level_at - make_interval(secs => secs) where id = sess $$;
-- Levels 1..n in order, 10 seconds apart; returns the last level's reward.
create or replace function pg_temp.play(p uuid, sess uuid, n int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  for i in 1..n loop
    perform pg_temp.wait(sess, 10);
    r := pg_temp.claim(p, i, sess);
  end loop;
  return r;
end $$;
create temp table s (name text primary key, id uuid);
grant all on s to authenticated;

insert into public.users (id, loan_access_status) values
  (pg_temp.u(1), 'approved'),   -- happy path: a waiting spin gets the +$1
  (pg_temp.u(2), 'approved'),   -- happy path: nothing waiting, saved in the bank
  (pg_temp.u(3), 'approved'),   -- no session (old client)
  (pg_temp.u(4), 'approved'),   -- someone else's session
  (pg_temp.u(5), 'approved'),   -- owns that session
  (pg_temp.u(6), 'approved'),   -- jumps to level 3
  (pg_temp.u(7), 'approved'),   -- too fast
  (pg_temp.u(8), 'approved'),   -- session older than 2 hours
  (pg_temp.u(9), 'approved'),   -- 30 runs a day
  (pg_temp.u(10), 'rejected'),  -- not eligible
  (pg_temp.u(11), 'approved'),  -- same level twice
  (pg_temp.u(12), 'approved'),  -- never had a spin: nothing to give
  (pg_temp.u(13), 'approved');  -- bonus yesterday (25 h ago): today is fine
-- Waiting spins (applied_at null) and spin history (applied).
insert into public.limit_boost_spins (user_id, drawn, bonus, unlocks_at, applied_at) values
  (pg_temp.u(1), 3, 0, now() + interval '1 day', null), (pg_temp.u(1), 3, 0, now() + interval '2 days', null),
  (pg_temp.u(2), 3, 0, now() - interval '5 days', now() - interval '5 days'),
  (pg_temp.u(3), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(4), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(5), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(6), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(7), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(8), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(10), 3, 0, now() + interval '1 day', null),
  (pg_temp.u(11), 3, 0, now() + interval '1 day', null), (pg_temp.u(11), 3, 0, now() + interval '2 days', null),
  (pg_temp.u(13), 3, 0, now() + interval '1 day', null);

-- ── shape and the old one-argument call ─────────────────────────────────────────────────────────
set role authenticated;
select pg_temp.as_user(pg_temp.u(3));
create temp table r3 as select public.chomp_level_reward(3) as r;
reset role;
insert into results select 'old one-argument call still works: same keys {points, bonus, banked}',
  (select array(select jsonb_object_keys(r) order by 1) = array['banked', 'bonus', 'points'] from r3), (select r::text from r3);
insert into results select 'no session: the point as before, no bonus',
  (select r = '{"points": 1, "bonus": false, "banked": false}'::jsonb from r3), (select r::text from r3);
insert into results select 'no session: the waiting spin keeps bonus 0',
  (select bool_and(bonus = 0) from public.limit_boost_spins where user_id = pg_temp.u(3)), null;
create temp table r3b as select pg_temp.claim(pg_temp.u(3), 4, null) as r;
insert into results select 'explicit null session = no session (points, no bonus)',
  (select r = '{"points": 1, "bonus": false, "banked": false}'::jsonb from r3b), (select r::text from r3b);
insert into results select 'the old one-argument signature is gone (no ambiguity)',
  to_regprocedure('public.chomp_level_reward(integer)') is null
  and to_regprocedure('public.chomp_level_reward(integer, uuid)') is not null, null;

-- ── happy path: waiting spin ────────────────────────────────────────────────────────────────────
set role authenticated;
select pg_temp.as_user(pg_temp.u(1));
insert into s select 'u1a', public.chomp_start();
reset role;
insert into results select 'chomp_start (as authenticated) returns a session', (select id is not null from s where name = 'u1a'), null;
insert into results select 'the session belongs to them, starts at level 0',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id
          where s.name = 'u1a' and c.user_id = pg_temp.u(1) and c.last_level = 0 and not c.bonus_granted), null;
create temp table r1 as select pg_temp.play(pg_temp.u(1), (select id from s where name = 'u1a'), 3) as r;
insert into results select 'levels 1, 2, 3 in order with time: +$1 on the waiting spin',
  (select r = '{"points": 1, "bonus": true, "banked": false}'::jsonb from r1), (select r::text from r1);
insert into results select 'the earliest waiting spin got bonus 1, the later one not',
  (select array_agg(bonus order by unlocks_at) = array[1, 0]::numeric[] from public.limit_boost_spins where user_id = pg_temp.u(1)), null;
insert into results select 'session marked bonus_granted, at level 3',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u1a' and c.bonus_granted and c.last_level = 3), null;
insert into results select 'levels 1, 2 and 3 each earned their point',
  (select count(*) = 3 from public.trust_point_events where user_id = pg_temp.u(1)), null;
-- 4th and 5th level in the same session
select pg_temp.wait((select id from s where name = 'u1a'), 10);
create temp table r1d as select pg_temp.claim(pg_temp.u(1), 4, (select id from s where name = 'u1a')) as r;
select pg_temp.wait((select id from s where name = 'u1a'), 10);
create temp table r1e as select pg_temp.claim(pg_temp.u(1), 5, (select id from s where name = 'u1a')) as r;
insert into results select 'level 4 in the same session: no second bonus',
  (select (r->>'bonus')::boolean = false from r1d), (select r::text from r1d);
insert into results select 'level 5 in the same session: no second bonus',
  (select (r->>'bonus')::boolean = false from r1e), (select r::text from r1e);
insert into results select 'the second waiting spin still has bonus 0',
  (select array_agg(bonus order by unlocks_at) = array[1, 0]::numeric[] from public.limit_boost_spins where user_id = pg_temp.u(1)), null;
insert into results select 'the session still moved on to level 5',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u1a' and c.last_level = 5), null;
-- A second run the same day
insert into s select 'u1b', pg_temp.start(pg_temp.u(1));
create temp table r1b as select pg_temp.play(pg_temp.u(1), (select id from s where name = 'u1b'), 3) as r;
insert into results select 'second session the same day, played properly: no second bonus',
  (select (r->>'bonus')::boolean = false from r1b), (select r::text from r1b);
insert into results select 'second session: the second spin still has bonus 0',
  (select array_agg(bonus order by unlocks_at) = array[1, 0]::numeric[] from public.limit_boost_spins where user_id = pg_temp.u(1)), null;

-- ── happy path: nothing waiting → saved in the bank ─────────────────────────────────────────────
insert into s select 'u2', pg_temp.start(pg_temp.u(2));
create temp table r2 as select pg_temp.play(pg_temp.u(2), (select id from s where name = 'u2'), 3) as r;
insert into results select 'nothing waiting: the +$1 is saved (bonus + banked)',
  (select r = '{"points": 1, "bonus": true, "banked": true}'::jsonb from r2), (select r::text from r2);
insert into results select 'nothing waiting: a bank row exists',
  exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(2)), null;

-- ── someone else's session ──────────────────────────────────────────────────────────────────────
insert into s select 'u5', pg_temp.start(pg_temp.u(5));
create temp table r4 as select pg_temp.play(pg_temp.u(4), (select id from s where name = 'u5'), 3) as r;
insert into results select 'someone else''s session: points, no bonus',
  (select r = '{"points": 1, "bonus": false, "banked": false}'::jsonb from r4), (select r::text from r4);
insert into results select 'someone else''s session: their spin keeps bonus 0, the owner''s session did not move',
  (select bool_and(bonus = 0) from public.limit_boost_spins where user_id = pg_temp.u(4))
  and exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u5' and c.last_level = 0), null;

-- ── level 3 without 1 and 2 ─────────────────────────────────────────────────────────────────────
insert into s select 'u6', pg_temp.start(pg_temp.u(6));
select pg_temp.wait((select id from s where name = 'u6'), 600);
create temp table r6 as select pg_temp.claim(pg_temp.u(6), 3, (select id from s where name = 'u6')) as r;
insert into results select 'level 3 straight away (no 1, 2): points, no bonus',
  (select r = '{"points": 1, "bonus": false, "banked": false}'::jsonb from r6), (select r::text from r6);
insert into results select 'level 3 straight away: session not moved, spin bonus 0',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u6' and c.last_level = 0)
  and (select bool_and(bonus = 0) from public.limit_boost_spins where user_id = pg_temp.u(6)), null;
-- skipping level 2
select pg_temp.wait((select id from s where name = 'u6'), 10);
select pg_temp.claim(pg_temp.u(6), 1, (select id from s where name = 'u6'));
select pg_temp.wait((select id from s where name = 'u6'), 10);
create temp table r6b as select pg_temp.claim(pg_temp.u(6), 3, (select id from s where name = 'u6')) as r;
insert into results select 'levels 1 then 3 (skipping 2): no bonus',
  (select (r->>'bonus')::boolean = false from r6b), (select r::text from r6b);

-- ── in order but too fast ───────────────────────────────────────────────────────────────────────
insert into s select 'u7', pg_temp.start(pg_temp.u(7));
create temp table r7 as select
  pg_temp.claim(pg_temp.u(7), 1, (select id from s where name = 'u7')) as a,
  pg_temp.claim(pg_temp.u(7), 2, (select id from s where name = 'u7')) as b,
  pg_temp.claim(pg_temp.u(7), 3, (select id from s where name = 'u7')) as c;
insert into results select 'levels 1, 2, 3 instantly: no bonus (points still)',
  (select (c->>'bonus')::boolean = false and (a->>'points')::int = 1 from r7), (select c::text from r7);
insert into results select 'too fast: the session did not move, spin bonus 0',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u7' and c.last_level = 0)
  and (select bool_and(bonus = 0) from public.limit_boost_spins where user_id = pg_temp.u(7)), null;
-- Just under the floor (2 s) vs at the floor (3 s), on a fresh run.
insert into s select 'u7b', pg_temp.start(pg_temp.u(7));
select pg_temp.wait((select id from s where name = 'u7b'), 2);
select pg_temp.claim(pg_temp.u(7), 1, (select id from s where name = 'u7b'));
insert into results select '2 seconds after the start: too soon, session stays at 0',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u7b' and c.last_level = 0), null;
select pg_temp.wait((select id from s where name = 'u7b'), 1);
select pg_temp.claim(pg_temp.u(7), 1, (select id from s where name = 'u7b'));
insert into results select '3 seconds after the start: counts, session at 1',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u7b' and c.last_level = 1), null;
select pg_temp.wait((select id from s where name = 'u7b'), 3);
select pg_temp.claim(pg_temp.u(7), 2, (select id from s where name = 'u7b'));
select pg_temp.wait((select id from s where name = 'u7b'), 3);
create temp table r7b as select pg_temp.claim(pg_temp.u(7), 3, (select id from s where name = 'u7b')) as r;
insert into results select 'each level 3 seconds apart: the bonus is given',
  (select (r->>'bonus')::boolean from r7b), (select r::text from r7b);

-- ── session older than 2 hours ──────────────────────────────────────────────────────────────────
insert into s select 'u8', pg_temp.start(pg_temp.u(8));
select pg_temp.play(pg_temp.u(8), (select id from s where name = 'u8'), 2);
select pg_temp.wait((select id from s where name = 'u8'), 7200);
create temp table r8 as select pg_temp.claim(pg_temp.u(8), 3, (select id from s where name = 'u8')) as r;
insert into results select 'session started over 2 hours ago: points, no bonus',
  (select r = '{"points": 1, "bonus": false, "banked": false}'::jsonb from r8), (select r::text from r8);
insert into results select 'old session: spin bonus 0, session not moved',
  (select bool_and(bonus = 0) from public.limit_boost_spins where user_id = pg_temp.u(8))
  and exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u8' and c.last_level = 2), null;

-- ── 30 runs a day ───────────────────────────────────────────────────────────────────────────────
-- 2 old runs (25 h ago) don't count.
insert into public.chomp_sessions (user_id, started_at) values
  (pg_temp.u(9), now() - interval '25 hours'), (pg_temp.u(9), now() - interval '25 hours');
create temp table runs as select n, pg_temp.start(pg_temp.u(9)) as id from generate_series(1, 31) n;
insert into results select 'runs 1–30 in 24 hours get a session',
  (select count(*) = 30 from runs where n <= 30 and id is not null), (select count(*)::text from runs where id is not null);
insert into results select 'the 31st run in 24 hours gets null',
  (select id is null from runs where n = 31), null;
insert into results select 'the refused run wrote nothing',
  (select count(*) = 32 from public.chomp_sessions where user_id = pg_temp.u(9)), null;

-- ── not eligible ────────────────────────────────────────────────────────────────────────────────
insert into s select 'u10', pg_temp.start(pg_temp.u(10));
create temp table r10 as select pg_temp.play(pg_temp.u(10), (select id from s where name = 'u10'), 3) as r;
insert into results select 'not an approved borrower: nothing, as before',
  (select r = '{"points": 0, "bonus": false, "banked": false, "reason": "not_eligible"}'::jsonb from r10), (select r::text from r10);
insert into results select 'not eligible: spin bonus 0', (select bool_and(bonus = 0) from public.limit_boost_spins where user_id = pg_temp.u(10)), null;

-- ── the same level twice (a double tap / two calls at once) ─────────────────────────────────────
insert into s select 'u11', pg_temp.start(pg_temp.u(11));
create temp table r11 as select pg_temp.play(pg_temp.u(11), (select id from s where name = 'u11'), 3) as a;
create temp table r11b as select pg_temp.claim(pg_temp.u(11), 3, (select id from s where name = 'u11')) as b;
select pg_temp.wait((select id from s where name = 'u11'), 10);
create temp table r11c as select pg_temp.claim(pg_temp.u(11), 3, (select id from s where name = 'u11')) as c;
insert into results select 'level 3 claimed twice: only the first gives the bonus',
  (select (a->>'bonus')::boolean from r11) and (select (b->>'bonus')::boolean = false from r11b)
  and (select (c->>'bonus')::boolean = false from r11c), null;
insert into results select 'level 3 twice: only one spin has the bonus',
  (select array_agg(bonus order by unlocks_at) = array[1, 0]::numeric[] from public.limit_boost_spins where user_id = pg_temp.u(11)), null;
insert into results select 'level 3 twice: the session stays at 3',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u11' and c.last_level = 3), null;

-- ── nothing to give doesn't use up the session ──────────────────────────────────────────────────
insert into s select 'u12', pg_temp.start(pg_temp.u(12));
create temp table r12 as select pg_temp.play(pg_temp.u(12), (select id from s where name = 'u12'), 3) as r;
insert into results select 'never had a spin: no bonus, nothing saved (as before)',
  (select (r->>'bonus')::boolean = false and (r->>'banked')::boolean = false from r12)
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(12)), (select r::text from r12);
insert into results select 'never had a spin: the session is not marked bonus_granted',
  exists (select 1 from public.chomp_sessions c join s on s.id = c.id where s.name = 'u12' and not c.bonus_granted), null;

-- ── a bonus yesterday doesn't block today ───────────────────────────────────────────────────────
insert into public.chomp_sessions (user_id, started_at, last_level, last_level_at, bonus_granted)
  values (pg_temp.u(13), now() - interval '27 hours', 3, now() - interval '27 hours', true);
insert into s select 'u13', pg_temp.start(pg_temp.u(13));
create temp table r13 as select pg_temp.play(pg_temp.u(13), (select id from s where name = 'u13'), 3) as r;
insert into results select 'last bonus over 24 hours ago: today''s run gets one',
  (select (r->>'bonus')::boolean from r13), (select r::text from r13);

-- ── signed out ──────────────────────────────────────────────────────────────────────────────────
create temp table before_out as select count(*) as n from public.chomp_sessions;
set role authenticated;
select pg_temp.as_user(null);
insert into results select 'signed out: chomp_start returns null', public.chomp_start() is null, null;
do $$ begin
  perform public.chomp_level_reward(3, (select id from s where name = 'u1b'));
  insert into results values ('signed out: chomp_level_reward refuses (as before)', false, 'no error');
exception when sqlstate '28000' then
  insert into results values ('signed out: chomp_level_reward refuses (as before)', true, null);
end $$;
reset role;
insert into results select 'signed out: nothing written',
  (select count(*) from public.chomp_sessions) = (select n from before_out), null;

-- ── privileges ──────────────────────────────────────────────────────────────────────────────────
insert into results select 'anon cannot run chomp_start', not has_function_privilege('anon', 'public.chomp_start()', 'execute'), null;
insert into results select 'anon cannot run chomp_level_reward',
  not has_function_privilege('anon', 'public.chomp_level_reward(integer, uuid)', 'execute'), null;
insert into results select 'authenticated can run both',
  has_function_privilege('authenticated', 'public.chomp_start()', 'execute')
  and has_function_privilege('authenticated', 'public.chomp_level_reward(integer, uuid)', 'execute'), null;
insert into results select 'chomp_sessions: no direct access for anon or authenticated',
  not has_table_privilege('anon', 'public.chomp_sessions', 'select')
  and not has_table_privilege('authenticated', 'public.chomp_sessions', 'select')
  and not has_table_privilege('authenticated', 'public.chomp_sessions', 'insert')
  and not has_table_privilege('authenticated', 'public.chomp_sessions', 'update'), null;
insert into results select 'chomp_sessions: row level security on',
  (select relrowsecurity from pg_class where oid = 'public.chomp_sessions'::regclass), null;

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins for the Supabase pieces the migrations depend on.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Like Supabase: new tables and functions in public are open to anon / authenticated unless revoked.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create schema if not exists app_private;
create schema if not exists private;
create table public.users (
  id uuid primary key, loan_access_status text, account_status text not null default 'active',
  ghosted_at timestamptz, blocked_for_good_at timestamptz);
create table app_private.voucher_blocked_users (user_id uuid primary key);
create table public.limit_boost_spins (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  drawn numeric not null, unlocks_at timestamptz not null default now(), applied_at timestamptz default now(),
  bonus numeric not null default 0);
create table public.trust_point_events (
  id bigserial primary key, user_id uuid, source_type text, source_id uuid, event_type text, delta bigint, metadata jsonb,
  created_at timestamptz not null default now(), unique (user_id, source_type, source_id));
-- The real one also keeps a running total; here: one row per (user, source), applied = it was new.
create or replace function private.award_trust_points(
  user_id_input uuid, source_type_input text, source_id_input uuid, event_type_input text, delta_input bigint,
  metadata_input jsonb default '{}'::jsonb)
returns table(applied boolean, event_id bigint, points_total bigint) language plpgsql security definer set search_path to '' as $$
declare v_id bigint;
begin
  insert into public.trust_point_events (user_id, source_type, source_id, event_type, delta, metadata)
  values (user_id_input, source_type_input, source_id_input, event_type_input, delta_input, metadata_input)
  on conflict do nothing returning id into v_id;
  return query select v_id is not null, v_id, 0::bigint;
end $$;
\endif

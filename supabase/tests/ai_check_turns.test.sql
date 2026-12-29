-- Tests for 20261225211010_ai_check_turns.sql. On a throwaway local Postgres, never on a real one, from the top folder
-- of the repo:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/ai_check_turns.test.sql; dropdb scratch
-- It makes small stand-ins, runs the migration twice, then the tests. Made-up people only. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
-- As on live: a new function in public is open to these roles until the file says otherwise.
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create schema app_private;
create table app_private.flood_guard_counters (
  subject uuid not null, bucket text not null, minute_at timestamptz not null default now(), minute_n integer not null default 0,
  day_on date not null default ((now() at time zone 'Asia/Manila')::date), day_n integer not null default 0,
  dropped bigint not null default 0, last_drop_at timestamptz, updated_at timestamptz not null default now(),
  primary key (subject, bucket));
-- The real counter function, cut out of its own file.
\set take `sed -n '/^create or replace function app_private.flood_guard_take/,/^\$function\$;/p' supabase/migrations/20261130170500_flood_guard.sql`
:take
revoke all on function app_private.flood_guard_take(uuid, text, integer, integer) from public;
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- How many of n asks get a yes, asked as the edge function asks.
create function pg_temp.yes(p_user int, p_kind text, n int) returns bigint language plpgsql as $$
declare v bigint;
begin
  set local role service_role;
  select count(*) filter (where public.ai_check_take(('00000000-0000-0000-0000-00000000000' || p_user)::uuid, p_kind)) into v from generate_series(1, n);
  reset role;
  return v;
end $$;

\i supabase/migrations/20261225211010_ai_check_turns.sql
\i supabase/migrations/20261225211010_ai_check_turns.sql

select pg_temp.check('the counter is the one on live', (select md5(prosrc) = '93603f6c2d5756665c3190eb6e85b732' from pg_proc where proname = 'flood_guard_take'));
select pg_temp.check('only the edge functions may ask',
  has_function_privilege('service_role', 'public.ai_check_take(uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.ai_check_take(uuid,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ai_check_take(uuid,text)', 'execute')
  and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.proname = 'ai_check_take' and a.grantee = 0));
select pg_temp.check('60 a day, then no', v = 60, v::text) from pg_temp.yes(1, 'text', 70) v;
select pg_temp.check('papers: 150 a day, then no', v = 150, v::text) from pg_temp.yes(1, 'paper', 155) v;
select pg_temp.check('another kind has its own count', v = 5, v::text) from pg_temp.yes(1, 'clip', 5) v;
select pg_temp.check('another person has their own count', v = 5, v::text) from pg_temp.yes(2, 'text', 5) v;
select pg_temp.check('what went over is kept to look at', day_n = 60 and dropped = 10)
  from app_private.flood_guard_counters where subject = pg_temp.u(1) and bucket = 'ai_check_text';
update app_private.flood_guard_counters set day_on = day_on - 1, minute_at = now() - interval '1 day' where subject = pg_temp.u(1);
select pg_temp.check('the next day starts again', v = 1, v::text) from pg_temp.yes(1, 'text', 1) v;
select pg_temp.check('nobody or no kind: yes, and nothing is counted', public.ai_check_take(null, 'text') and public.ai_check_take(pg_temp.u(9), null)
  and not exists (select 1 from app_private.flood_guard_counters where subject = pg_temp.u(9)));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

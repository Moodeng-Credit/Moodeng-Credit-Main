-- Tests for 20261225211020_messenger_stamp_daily_limit.sql. On a throwaway local Postgres, never on a real one, from
-- the top folder of the repo:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/messenger_stamp_daily_limit.test.sql; dropdb scratch
-- It makes small stand-ins, loads the two functions from their own old files, runs the migration twice, then the tests.
-- Made-up people only. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema auth;
create schema app_private;
grant usage on schema auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.contact_verification_codes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, channel text not null, code text not null,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '30 minutes',
  verified_at timestamptz);
create table app_private.flood_guard_counters (
  subject uuid not null, bucket text not null, minute_at timestamptz not null default now(), minute_n integer not null default 0,
  day_on date not null default ((now() at time zone 'Asia/Manila')::date), day_n integer not null default 0,
  dropped bigint not null default 0, last_drop_at timestamptz, updated_at timestamptz not null default now(),
  primary key (subject, bucket));
-- The real counter function, cut out of its own file.
\set take `sed -n '/^create or replace function app_private.flood_guard_take/,/^\$function\$;/p' supabase/migrations/20261130170500_flood_guard.sql`
:take
revoke all on function app_private.flood_guard_take(uuid, text, integer, integer) from public;
\i supabase/migrations/20261011010000_messenger_chat_opened.sql
\i supabase/migrations/20261013120000_messenger_chat_opened_by_code.sql
grant execute on function public.mark_messenger_chat_opened() to anon, service_role;
grant execute on function public.mark_messenger_chat_opened_by_code(text) to service_role;

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.fns() returns text language sql as $$
  select string_agg(p.proname || ' ' || md5(p.prosrc) || ' ' || p.proacl::text || ' ' || p.proconfig::text || ' ' || p.prosecdef, E'\n' order by p.proname)
    from pg_proc p where p.proname like 'mark_messenger_chat_opened%' $$;
-- A new code for this person (the app removes the one before it).
create function pg_temp.new_code(n int, p_code text) returns void language sql as $$
  delete from public.contact_verification_codes where user_id = pg_temp.u(n) and verified_at is null;
  insert into public.contact_verification_codes (user_id, channel, code) values (pg_temp.u(n), 'messenger', p_code) $$;
-- One tap, as the app or as the /fb page does it. True = the time was noted.
create function pg_temp.tap(n int, p_code text default null) returns boolean language plpgsql as $$
declare v boolean;
begin
  update public.contact_verification_codes set chat_opened_at = null where user_id = pg_temp.u(n) and verified_at is null;
  if p_code is null then
    perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true);
    set local role authenticated;
    perform public.mark_messenger_chat_opened();
  else
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    perform public.mark_messenger_chat_opened_by_code(p_code);
  end if;
  reset role;
  select coalesce(bool_or(chat_opened_at is not null), false) into v
    from public.contact_verification_codes where user_id = pg_temp.u(n);
  return v;
end $$;

select pg_temp.check('the old files give the bodies the migration knows',
  (select array_agg(md5(prosrc) order by proname) from pg_proc where proname like 'mark_messenger_chat_opened%')
  = array['2a13eca7c62d1b014d505042872f9421', '4e16dbb519b03678b1d313b69f744945']);
create temp table before as select p.proname, p.proacl::text acl, p.proconfig::text cfg from pg_proc p where p.proname like 'mark_messenger_chat_opened%';

\i supabase/migrations/20261225211020_messenger_stamp_daily_limit.sql
create temp table once as select pg_temp.fns() f;
\i supabase/migrations/20261225211020_messenger_stamp_daily_limit.sql
select pg_temp.check('running it again changes nothing', f = pg_temp.fns()) from once;
select pg_temp.check('grants and search_path stay as they were',
  not exists (select 1 from pg_proc p join before b using (proname) where p.proacl::text <> b.acl or p.proconfig::text <> b.cfg));

select pg_temp.new_code(1, 'MDNG-AAAA11');
select pg_temp.check('the app: 6 taps a day are noted, the next ones are not, and nothing fails',
  v = '{t,t,t,t,t,t,f,f}', v::text) from (select array_agg(pg_temp.tap(1)) v from generate_series(1, 8)) x;
select pg_temp.new_code(1, 'MDNG-AAAA22');
select pg_temp.check('a new code does not start the count again', not pg_temp.tap(1));
select pg_temp.check('the /fb page shares the count', not pg_temp.tap(1, 'MDNG-AAAA22'));
select pg_temp.check('the /fb page still logs a right code as right', (select count(*) = 1 and bool_and(ok) from public.messenger_handoff_attempts));

-- Over the limit an earlier time is left alone.
update public.contact_verification_codes set chat_opened_at = '2026-01-01' where code = 'MDNG-AAAA22';
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
select public.mark_messenger_chat_opened(), public.mark_messenger_chat_opened_by_code('MDNG-AAAA22');
select pg_temp.check('over the limit the noted time does not move', chat_opened_at = '2026-01-01', chat_opened_at::text)
  from public.contact_verification_codes where code = 'MDNG-AAAA22';

select pg_temp.new_code(2, 'MDNG-BBBB11');
select pg_temp.check('the /fb page alone: 6 a day, small letters too', v = '{t,t,t,t,t,t,f}', v::text)
  from (select array_agg(pg_temp.tap(2, 'mdng-bbbb11')) v from generate_series(1, 7)) x;
select pg_temp.new_code(3, 'MDNG-CCCC11');
select pg_temp.check('somebody else is not affected', pg_temp.tap(3) and pg_temp.tap(3, 'MDNG-CCCC11'));

update app_private.flood_guard_counters set day_on = day_on - 1, minute_at = now() - interval '1 day' where subject = pg_temp.u(1);
select pg_temp.check('the next day it is noted again', pg_temp.tap(1));

-- No live code: nothing noted, nothing counted, no error.
insert into public.contact_verification_codes (user_id, channel, code, verified_at) values (pg_temp.u(4), 'messenger', 'MDNG-DDDD11', now());
insert into public.contact_verification_codes (user_id, channel, code, expires_at) values (pg_temp.u(4), 'messenger', 'MDNG-DDDD22', now() - interval '1 minute');
insert into public.contact_verification_codes (user_id, channel, code) values (pg_temp.u(4), 'whatsapp', 'MDNG-DDDD33');
select pg_temp.check('a used, old or WhatsApp code is not noted', not pg_temp.tap(4) and not pg_temp.tap(4, 'MDNG-DDDD11')
  and not pg_temp.tap(4, 'MDNG-DDDD22') and not pg_temp.tap(4, 'MDNG-DDDD33'));
select pg_temp.check('and not counted', not exists (select 1 from app_private.flood_guard_counters where subject = pg_temp.u(4)));
select set_config('request.jwt.claim.sub', '', false);
select public.mark_messenger_chat_opened();
select pg_temp.check('nobody signed in: quiet, nothing counted', (select count(*) = 3 from app_private.flood_guard_counters));
-- Wrong codes still stop all noting for a while, as before.
insert into public.messenger_handoff_attempts (ok) select false from generate_series(1, 21);
select pg_temp.check('too many wrong codes: the /fb page stops, the app does not', not pg_temp.tap(3, 'MDNG-CCCC11') and pg_temp.tap(3));

-- Another body on live: the file stops and leaves it alone.
create or replace function public.mark_messenger_chat_opened() returns void language sql security definer set search_path = public as 'select null::void';
create temp table changed as select pg_temp.fns() f;
\set ON_ERROR_STOP 0
\set VERBOSITY sqlstate
begin;
\i supabase/migrations/20261225211020_messenger_stamp_daily_limit.sql
commit;
\set VERBOSITY default
\set ON_ERROR_STOP 1
select pg_temp.check('another body on live: the file stops and changes nothing', f = pg_temp.fns()) from changed;

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

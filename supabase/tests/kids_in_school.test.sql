-- Tests for 20270103120000_kids_in_school on ONE throwaway local database: stand-ins, the two "About you" migrations as they are, this one twice, then
-- the checks. Made-up people only. Run from the repo root: createdb x && psql -X -v ON_ERROR_STOP=1 -d x -f supabase/tests/kids_in_school.test.sql
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'sub', '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
create table public.telegram_bot_settings (key text primary key, value text not null);
create table public.users (id uuid primary key);
set check_function_bodies = off;
create function public.admin_user_dossier(p_user_id uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('user', (select jsonb_build_object('id', u.id, 'about_age', u.about_age, 'about_kids', u.about_kids, 'about_you_at', u.about_you_at)
    from public.users u where u.id = p_user_id)) $$;
set check_function_bodies = on;
\i supabase/migrations/20261124230000_about_you_card.sql
\i supabase/migrations/20261214180000_about_family_size.sql
insert into public.users (id) select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 3) n;
\i supabase/migrations/20270103120000_kids_in_school.sql
\i supabase/migrations/20270103120000_kids_in_school.sql

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- One call as somebody; the answer, or ERR and its code.
create function pg_temp.save(n int, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', case when n is null then '' else jsonb_build_object('sub', pg_temp.u(n))::text end, false);
  execute 'set role ' || case when n is null then 'anon' else 'authenticated' end;
  begin execute p_sql into r; exception when others then r := 'ERR ' || sqlstate; end;
  reset role;
  return r;
end $$;
create function pg_temp.has(n int) returns text language sql as
  $$ select concat_ws('/', about_kids, coalesce(about_others::text, '-'), coalesce(about_kids_in_school::text, '-'), (about_kids_in_school_at is not null)::text)
     from public.users where id = pg_temp.u(n) $$;
create function pg_temp.is(what text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', what, got, want; end if; raise notice 'ok %', what; end $$;

select pg_temp.is('saved', pg_temp.save(1, $q$select public.save_about_you(p_gender => 'female', p_age => 31, p_kids => 3, p_others => 1, p_kids_in_school => 2)$q$), 'true');
select pg_temp.is('on the row', pg_temp.has(1), '3/1/2/true');
select pg_temp.is('an older app, same kids', pg_temp.save(1, $q$select public.save_about_you(p_gender => 'female', p_age => 31, p_kids => 3, p_others => 2)$q$), 'true');
select pg_temp.is('keeps the answer', pg_temp.has(1), '3/2/2/true');
select pg_temp.is('another number of kids', pg_temp.save(1, $q$select public.save_about_you(p_gender => 'female', p_age => 31, p_kids => 4)$q$), 'true');
select pg_temp.is('the answer is open again', pg_temp.has(1), '4/2/-/false');
select pg_temp.is('three answers only', pg_temp.save(2, $q$select public.save_about_you('male', 40, 2)$q$), 'true');
select pg_temp.is('left empty', pg_temp.has(2), '2/-/-/false');
select pg_temp.is('none in school counts', pg_temp.save(2, $q$select public.save_about_you('male', 40, 2, 0, 0)$q$), 'true');
select pg_temp.is('as zero', pg_temp.has(2), '2/0/0/true');
select pg_temp.is('more than the kids', pg_temp.save(2, $q$select public.save_about_you('male', 40, 2, 0, 3)$q$), 'ERR 22023');
select pg_temp.is('below zero', pg_temp.save(2, $q$select public.save_about_you('male', 40, 2, 0, -1)$q$), 'ERR 22023');
select pg_temp.is('nothing moved', pg_temp.has(2), '2/0/0/true');
select pg_temp.is('signed out', pg_temp.save(null, $q$select public.save_about_you('male', 40, 2, 0, 1)$q$), 'ERR 42501');
select pg_temp.is('only their own row', pg_temp.has(3), '-/-/false');
select pg_temp.is('one function', (select count(*)::text from pg_proc where proname = 'save_about_you'), '1');
select pg_temp.is('the team sees it', (public.admin_user_dossier(pg_temp.u(2)) -> 'user' ->> 'about_kids_in_school'), '0');
select 'all ok' as result;

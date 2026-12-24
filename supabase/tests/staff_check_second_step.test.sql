-- Tests for 20261225210420_staff_check_second_step.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/staff_check_second_step.test.sql; dropdb scratch
-- It makes small stand-ins, runs the migration twice, then the tests. Made-up people only. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema auth;
create schema private;
create schema app_private;
create type auth.factor_status as enum ('unverified', 'verified');
create table auth.mfa_factors (user_id uuid not null, status auth.factor_status not null);
create table public.admin_users (user_id uuid not null unique, role text not null, active boolean not null default true);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
grant usage on schema private, app_private to authenticated;
create table public.fee_discount_uses (id uuid, state text); -- the row type fee_discount_admin_resolve declares

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- 1 no factor, 2 unverified factor, 3 verified factor, 4 not active, 5 other role, 6 not staff
insert into public.admin_users values (pg_temp.u(1), 'owner', true), (pg_temp.u(2), 'support', true), (pg_temp.u(3), 'owner', true),
  (pg_temp.u(4), 'owner', false), (pg_temp.u(5), 'viewer', true);
insert into auth.mfa_factors values (pg_temp.u(2), 'unverified'), (pg_temp.u(3), 'verified'), (pg_temp.u(3), 'unverified'), (pg_temp.u(6), 'verified');

begin; \i supabase/migrations/20261225210420_staff_check_second_step.sql
commit;
begin; \i supabase/migrations/20261225210420_staff_check_second_step.sql
commit;

select pg_temp.check('the file leaves no claims behind', coalesce(current_setting('request.jwt.claims', true), '') = '');
-- Both checks for this person: current_user_is_admin | is_moodeng_admin.
create function pg_temp.ask(p_claims jsonb) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', coalesce(p_claims::text, ''), true);
  set local role authenticated;
  v := private.current_user_is_admin() || '|' || app_private.is_moodeng_admin();
  reset role;
  return v;
end $$;
create function pg_temp.who(n int, p_aal text) returns text language sql as $$
  select pg_temp.ask(jsonb_strip_nulls(jsonb_build_object('sub', pg_temp.u(n), 'aal', p_aal))) $$;

select pg_temp.check('no second step set up, first step: yes', v = 'true|true', v) from pg_temp.who(1, 'aal1') v;
select pg_temp.check('no second step set up, no level in the token: yes', v = 'true|true', v) from pg_temp.who(1, null) v;
select pg_temp.check('second step never finished: yes', v = 'true|true', v) from pg_temp.who(2, 'aal1') v;
select pg_temp.check('second step set up, not passed: no', v = 'false|false', v) from pg_temp.who(3, 'aal1') v;
select pg_temp.check('second step set up, no level in the token: no', v = 'false|false', v) from pg_temp.who(3, null) v;
select pg_temp.check('second step passed: yes', v = 'true|true', v) from pg_temp.who(3, 'aal2') v;
select pg_temp.check('not active: no', v = 'false|false', v) from pg_temp.who(4, 'aal2') v;
select pg_temp.check('other role: as before', v = 'true|false', v) from pg_temp.who(5, 'aal1') v;
select pg_temp.check('not staff: no', v = 'false|false', v) from pg_temp.who(6, 'aal2') v;
select pg_temp.check('signed out: no', v = 'false|false', v) from pg_temp.ask(null) v;

-- The two owner-only functions, asked with input they turn down: getting that far means the owner check let them in.
create function pg_temp.owner_only(n int, p_aal text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', pg_temp.u(n), 'aal', p_aal))::text, true);
  begin v := public.fee_discount_admin_set_reserve('nope') ->> 'error';
  exception when insufficient_privilege then v := 'no'; end;
  begin v := v || '|' || (public.fee_discount_admin_resolve(pg_temp.u(9), 'x') ->> 'error');
  exception when insufficient_privilege then v := v || '|no'; end;
  return v;
end $$;
select pg_temp.check('owner without a second step: in', v = 'bad_address|note_required', v) from pg_temp.owner_only(1, 'aal1') v;
select pg_temp.check('owner, second step not passed: no', v = 'no|no', v) from pg_temp.owner_only(3, 'aal1') v;
select pg_temp.check('owner, second step passed: in', v = 'bad_address|note_required', v) from pg_temp.owner_only(3, 'aal2') v;
select pg_temp.check('staff who is not the owner: no', v = 'no|no', v) from pg_temp.owner_only(2, 'aal1') v;
select pg_temp.check('owner no longer active: no', v = 'no|no', v) from pg_temp.owner_only(4, 'aal2') v;

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

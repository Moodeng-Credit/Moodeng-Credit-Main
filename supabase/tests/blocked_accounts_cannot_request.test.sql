-- Tests for 20261225210430_blocked_accounts_cannot_request.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/blocked_accounts_cannot_request.test.sql; dropdb scratch
-- It makes small stand-ins, runs the migration twice, then the tests. Made-up people only. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
grant usage on schema public to anon, authenticated, service_role;
create schema private;
create type public.account_status as enum ('active', 'blocked', 'banned');
create table public.users (id uuid primary key, loan_requests_blocked boolean, account_status public.account_status);
create table public.loans (id serial, borrower_user_id uuid);
grant select on public.users to authenticated, service_role;
grant insert on public.loans to authenticated, service_role;
grant usage on sequence public.loans_id_seq to authenticated, service_role;

begin; \i supabase/migrations/20261225210430_blocked_accounts_cannot_request.sql
commit;
begin; \i supabase/migrations/20261225210430_blocked_accounts_cannot_request.sql
commit;
create trigger trg_enforce_loan_requests_blocked before insert on public.loans
  for each row execute function private.enforce_loan_requests_blocked();

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users values (pg_temp.u(1), false, 'active'), (pg_temp.u(2), false, 'blocked'), (pg_temp.u(3), false, 'banned'),
  (pg_temp.u(4), true, 'active'), (pg_temp.u(5), null, 'active'), (pg_temp.u(6), null, 'blocked'), (pg_temp.u(7), false, null);
-- 'ok', or the code and the first word of the refusal.
create function pg_temp.send(p_role text, n int) returns text language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  insert into public.loans (borrower_user_id) values (pg_temp.u(n));
  reset role;
  return 'ok';
exception when others then
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;

select pg_temp.check('active: goes through', v = 'ok', v) from pg_temp.send('authenticated', 1) v;
select pg_temp.check('blocked: refused', v = 'P0001 loan_requests_blocked', v) from pg_temp.send('authenticated', 2) v;
select pg_temp.check('banned: refused', v = 'P0001 loan_requests_blocked', v) from pg_temp.send('authenticated', 3) v;
select pg_temp.check('active with requests blocked: refused as before', v = 'P0001 loan_requests_blocked', v) from pg_temp.send('authenticated', 4) v;
select pg_temp.check('active, mark empty: goes through', v = 'ok', v) from pg_temp.send('authenticated', 5) v;
select pg_temp.check('blocked, mark empty: refused', v = 'P0001 loan_requests_blocked', v) from pg_temp.send('authenticated', 6) v;
select pg_temp.check('no status: goes through', v = 'ok', v) from pg_temp.send('authenticated', 7) v;
select pg_temp.check('the server may still make one', v = 'ok', v) from pg_temp.send('service_role', 2) v;

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

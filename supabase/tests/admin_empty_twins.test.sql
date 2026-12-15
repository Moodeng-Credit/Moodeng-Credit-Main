-- Behaviour test for 20261215190000_admin_empty_twins.sql, on a throwaway database:
--   1. this file (stand-ins)   2. the migration   3. this file with -v run_tests=1. Everyone here is made up.
\set ON_ERROR_STOP 1
\if :{?run_tests}
begin;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.found() returns text language sql as $$
  select coalesce(string_agg(right(empty_id::text, 2) || '>' || right(main_id::text, 2), ',' order by empty_id), '') from public.admin_empty_twins() $$;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
insert into public.users (id, username, display_name, loan_access_status) values
  (pg_temp.u(1), 'real', 'Test  Person', 'approved'), (pg_temp.u(2), 'second', 'test person', 'none');
select pg_temp.ck('not linked: same name alone is not enough', pg_temp.found(), '');
insert into public.links values (pg_temp.u(2), pg_temp.u(1));
select pg_temp.ck('empty one found, real one is the main', pg_temp.found(), '02>01');
update public.users set user_role = 'lender' where id = pg_temp.u(2);
select pg_temp.ck('a tap on lender is not data', pg_temp.found(), '02>01');
insert into public.pre_screenings values (pg_temp.u(2), 'open');
select pg_temp.ck('unfinished questions are not data', pg_temp.found(), '02>01');
savepoint s;
update public.pre_screenings set status = 'graded';            select pg_temp.ck('graded questions stay', pg_temp.found(), ''); rollback to s;
insert into public.loans values (pg_temp.u(2), null, null);    select pg_temp.ck('a request stays', pg_temp.found(), ''); rollback to s;
insert into public.loans values (null, pg_temp.u(2), now());   select pg_temp.ck('a real lender stays', pg_temp.found(), ''); rollback to s;
insert into public.income_documents values (pg_temp.u(2));     select pg_temp.ck('a paper stays', pg_temp.found(), ''); rollback to s;
insert into public.borrower_statements values (pg_temp.u(2), 1); select pg_temp.ck('a statement stays', pg_temp.found(), ''); rollback to s;
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(2); select pg_temp.ck('a decision stays', pg_temp.found(), ''); rollback to s;
update public.users set account_status = 'blocked' where id = pg_temp.u(2);      select pg_temp.ck('a blocked one stays', pg_temp.found(), ''); rollback to s;
update public.users set is_didit = 'ACTIVE' where id = pg_temp.u(2);             select pg_temp.ck('an ID check stays', pg_temp.found(), ''); rollback to s;
update public.users set video_call_scheduled_at = now() where id = pg_temp.u(2); select pg_temp.ck('a booked call stays', pg_temp.found(), ''); rollback to s;
update public.users set loan_access_status = 'none' where id = pg_temp.u(1);     select pg_temp.ck('two empty ones: neither is hidden', pg_temp.found(), ''); rollback to s;
update public.users set display_name = 'Test';                                   select pg_temp.ck('a first name is not a match', pg_temp.found(), ''); rollback to s;
insert into public.users (id, username, facebook_name, loan_access_status) values (pg_temp.u(3), 'old', 'Test Person', 'rejected');
insert into public.links values (pg_temp.u(2), pg_temp.u(3));
select pg_temp.ck('the approved account is the main one', pg_temp.found(), '02>01');
set local app.admin = 'no';
do $$ begin perform public.admin_empty_twins(); raise exception 'should be refused'; exception when insufficient_privilege then raise notice 'ok admins only'; end $$;
select pg_temp.ck('signed-out people cannot call it', has_function_privilege('anon', 'public.admin_empty_twins()', 'execute')::text, 'false');
rollback;
\echo all passed
\else
create schema if not exists app_private;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create table public.users (id uuid primary key, username text, email text, display_name text, facebook_name text, created_at timestamptz default now(),
  loan_access_status text, account_status text default 'active', blocked_for_good_at timestamptz, is_didit text default 'INACTIVE', is_world_id text default 'INACTIVE',
  didit_submitted_at timestamptz, video_call_scheduled_at timestamptz, user_role text);
create table public.loans (borrower_user_id uuid, lender_user_id uuid, funded_at timestamptz);
create table public.pre_screenings (user_id uuid, status text);
create table public.income_documents (user_id uuid);
create table public.borrower_statements (user_id uuid, files_count int);
create table public.links (a uuid, b uuid);
create function public.linked_accounts(p uuid) returns jsonb language sql stable as $$ select jsonb_agg(jsonb_build_object('user_id', b)) from public.links where a = p $$;
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select coalesce(current_setting('app.admin', true), '') <> 'no' $$;
\endif

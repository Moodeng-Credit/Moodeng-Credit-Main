-- Behaviour tests for 20261213180000_borrower_scorecards, on ONE throwaway LOCAL database: this file's stand-ins
-- (the \else block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Run one statement as a signed-in person (null = anonymous visitor). Returns 'ok', or the error's SQLSTATE.
create or replace function pg_temp.try(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text := 'ok';
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql;
  exception when others then
    r := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;
-- Count rows as a signed-in person (null = anonymous visitor); -1 = not allowed to read at all.
create or replace function pg_temp.seen(p_as uuid) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    select count(*) into n from public.borrower_scorecards;
  exception when insufficient_privilege then
    n := -1;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return n;
end $$;

-- u(1), u(2): borrowers. u(8): signed in, not an admin. u(9): an admin.
insert into public.users (id) values (pg_temp.u(1)), (pg_temp.u(2)), (pg_temp.u(8)), (pg_temp.u(9)) on conflict do nothing;
insert into public.admin_users (user_id) values (pg_temp.u(9)) on conflict do nothing;

-- The table and its checks
select pg_temp.check('table exists', to_regclass('public.borrower_scorecards') is not null);
select pg_temp.check('11 number columns, all smallint and nullable',
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'borrower_scorecards' and data_type = 'smallint' and is_nullable = 'YES'
      and column_name in ('gambling','job','ambition','income_proof','adds_up','answers','call','identity','accounts','fraud','repays')) = 11);
select pg_temp.check('seen and rules_version are required',
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'borrower_scorecards' and is_nullable = 'NO'
      and column_name in ('seen','rules_version','weak_musts','computed_at')) = 4);
select pg_temp.check('RLS is on', (select relrowsecurity from pg_class where oid = 'public.borrower_scorecards'::regclass));
select pg_temp.check('one policy', (select count(*) from pg_policies where tablename = 'borrower_scorecards') = 1);
select pg_temp.check('the policy is for signed-in people only',
  (select roles = '{authenticated}'::name[] from pg_policies where tablename = 'borrower_scorecards'));
select pg_temp.check('anon has no grant at all',
  not has_table_privilege('anon', 'public.borrower_scorecards', 'select')
  and not has_table_privilege('anon', 'public.borrower_scorecards', 'insert')
  and not has_table_privilege('anon', 'public.borrower_scorecards', 'update')
  and not has_table_privilege('anon', 'public.borrower_scorecards', 'delete'));
select pg_temp.check('stamp function is not security definer',
  not (select prosecdef from pg_proc where oid = 'public.borrower_scorecards_stamp()'::regprocedure));
select pg_temp.check('stamp function does not touch app_private',
  (select prosrc from pg_proc where oid = 'public.borrower_scorecards_stamp()'::regprocedure) not ilike '%app_private%');

-- "call" works unquoted, including in an upsert (the way PostgREST writes it)
insert into public.borrower_scorecards (user_id, call, seen, rules_version) values (pg_temp.u(2), 50, 1, 1)
  on conflict (user_id) do update set call = excluded.call;
insert into public.borrower_scorecards (user_id, call, seen, rules_version) values (pg_temp.u(2), 75, 1, 1)
  on conflict (user_id) do update set call = excluded.call;
select pg_temp.check('call column works unquoted', (select call from public.borrower_scorecards where user_id = pg_temp.u(2)) = 75);
delete from public.borrower_scorecards;

-- Number range
select pg_temp.check('101 is rejected',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, gambling, seen, rules_version) values (%L, 101, 1, 1)', pg_temp.u(1))) = '23514');
select pg_temp.check('-1 is rejected',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, repays, seen, rules_version) values (%L, -1, 1, 1)', pg_temp.u(1))) = '23514');
select pg_temp.check('call 101 is rejected',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, call, seen, rules_version) values (%L, 101, 1, 1)', pg_temp.u(1))) = '23514');
select pg_temp.check('an odd verdict is rejected',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, verdict, seen, rules_version) values (%L, %L, 0, 1)', pg_temp.u(1), 'maybe')) = '23514');
select pg_temp.check('0 and 100 are allowed',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, gambling, repays, seen, rules_version) values (%L, 0, 100, 2, 1)', pg_temp.u(1))) = 'ok');
select pg_temp.check('nothing left from the range checks but the allowed row', (select count(*) from public.borrower_scorecards) = 1);
delete from public.borrower_scorecards;

-- An admin can upsert and read; the stamp always wins over what the browser sends
select pg_temp.check('admin inserts',
  pg_temp.try(pg_temp.u(9), format(
    'insert into public.borrower_scorecards (user_id, gambling, job, call, seen, verdict, weak_musts, rules_version, computed_at, computed_by)
     values (%L, 0, 60, 75, 3, %L, %L, 1, %L, %L)
     on conflict (user_id) do update set gambling = excluded.gambling, job = excluded.job, call = excluded.call, seen = excluded.seen,
       verdict = excluded.verdict, weak_musts = excluded.weak_musts, rules_version = excluded.rules_version,
       computed_at = excluded.computed_at, computed_by = excluded.computed_by',
    pg_temp.u(1), 'careful', '{Gambling}', '2020-01-01T00:00:00Z', pg_temp.u(2))) = 'ok');
select pg_temp.check('insert: computed_at stamped now, not the old time sent',
  (select computed_at > now() - interval '1 minute' from public.borrower_scorecards where user_id = pg_temp.u(1)));
select pg_temp.check('insert: computed_by is the admin, not the id sent',
  (select computed_by = pg_temp.u(9) from public.borrower_scorecards where user_id = pg_temp.u(1)));
update public.borrower_scorecards set computed_at = '2020-01-01T00:00:00Z' where user_id = pg_temp.u(1);
select pg_temp.check('stamp also runs for an owner update (computed_at moved to now)',
  (select computed_at > now() - interval '1 minute' from public.borrower_scorecards where user_id = pg_temp.u(1)));
select pg_temp.check('admin upserts again (same person)',
  pg_temp.try(pg_temp.u(9), format(
    'insert into public.borrower_scorecards (user_id, gambling, seen, rules_version) values (%L, 100, 1, 1)
     on conflict (user_id) do update set gambling = excluded.gambling, seen = excluded.seen', pg_temp.u(1))) = 'ok');
select pg_temp.check('still one row, number updated',
  (select count(*) = 1 and max(gambling) = 100 from public.borrower_scorecards));
select pg_temp.check('update: computed_by is the admin',
  (select computed_by = pg_temp.u(9) from public.borrower_scorecards where user_id = pg_temp.u(1)));
select pg_temp.check('admin reads the row', pg_temp.seen(pg_temp.u(9)) = 1);
select pg_temp.check('admin saves a row with nothing seen',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, seen, rules_version) values (%L, 0, 1)', pg_temp.u(2))) = 'ok');
select pg_temp.check('weak_musts defaults to empty', (select weak_musts = '{}' from public.borrower_scorecards where user_id = pg_temp.u(2)));

-- Nobody else reads or writes
select pg_temp.check('anon cannot read', pg_temp.seen(null) = -1);
select pg_temp.check('anon cannot insert',
  pg_temp.try(null, format('insert into public.borrower_scorecards (user_id, seen, rules_version) values (%L, 0, 1)', pg_temp.u(8))) = '42501');
select pg_temp.check('anon cannot update',
  pg_temp.try(null, 'update public.borrower_scorecards set gambling = 1') = '42501');
select pg_temp.check('anon cannot delete',
  pg_temp.try(null, 'delete from public.borrower_scorecards') = '42501');
select pg_temp.check('non-admin sees no rows', pg_temp.seen(pg_temp.u(8)) = 0);
select pg_temp.check('non-admin cannot insert',
  pg_temp.try(pg_temp.u(8), format('insert into public.borrower_scorecards (user_id, seen, rules_version) values (%L, 0, 1)', pg_temp.u(8))) = '42501');
select pg_temp.try(pg_temp.u(8), 'update public.borrower_scorecards set gambling = 1');
select pg_temp.try(pg_temp.u(8), 'delete from public.borrower_scorecards');
select pg_temp.check('non-admin update and delete change nothing',
  (select count(*) = 2 and bool_and(gambling is distinct from 1) from public.borrower_scorecards));

-- Deleting the person deletes their numbers
delete from public.users where id = pg_temp.u(2);
select pg_temp.check('row goes with the person', (select count(*) from public.borrower_scorecards where user_id = pg_temp.u(2)) = 0);

select name, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, users / admin_users,
-- and the admin check.
create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema app_private to anon, authenticated, service_role;
create table public.users (id uuid primary key);
create table public.admin_users (user_id uuid primary key, active boolean not null default true);
revoke all on public.admin_users from anon, authenticated;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated;
\endif

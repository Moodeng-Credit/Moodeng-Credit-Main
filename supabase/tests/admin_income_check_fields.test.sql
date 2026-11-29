-- Behaviour tests for migration 20261130130000_admin_income_check_fields.sql (the admin "Income check" page).
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb ictest
--   psql -d ictest -f supabase/tests/admin_income_check_fields.test.sql                       -- part 1 creates stubs
--   psql -d ictest -f supabase/migrations/20261130130000_admin_income_check_fields.sql
--   psql -d ictest -f supabase/migrations/20261130130000_admin_income_check_fields.sql        -- again: safe twice
--   psql -d ictest -v run_tests=1 -f supabase/tests/admin_income_check_fields.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ps(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.raises(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm);
    return;
  end;
  insert into results values (p_name, false, 'no error');
end $$;

insert into public.users (id, username, display_name, loan_access_status) values
  (pg_temp.u(1), 'test_one', 'Test One', 'pending'),
  (pg_temp.u(2), null, null, 'approved'),
  (pg_temp.u(9), 'team_admin', 'Team', 'approved');
insert into public.test_admins values (pg_temp.u(9));
insert into public.pre_screenings (id, user_id, intake_flow, intake, draft_intake, intake_result, sent_at, team_decision, team_decided_by, team_decided_at, files_removed_at, grade) values
  (pg_temp.ps(1), pg_temp.u(1), true, '{"work":"job","band":"b10"}', '{}', '{"outcome":"held","group":"g2","tier":"b10"}', now() - interval '1 hour', null, null, null, null,
   '{"summary":"Story fits together.","flags":["Name differs"],"income":{"read":{"holder_name":"T. One"}}}'),
  (pg_temp.ps(2), pg_temp.u(1), true, null, '{"work":"sell"}', '{"outcome":"result","group":"g3","tier":"b15"}', now() - interval '3 days', 'good', 'Admin A', now() - interval '2 days', now() - interval '1 day',
   '{"flags":"not a list"}'),
  (pg_temp.ps(3), pg_temp.u(2), true, '{"work":"student"}', '{}', '{"outcome":"not_yet"}', now() - interval '2 hours', null, null, null, null, null),
  -- not an income-questions row: never shown
  (pg_temp.ps(4), pg_temp.u(2), false, null, '{}', null, now(), null, null, null, null, null),
  -- income questions but not finished yet: not in the per-user list
  (pg_temp.ps(5), pg_temp.u(2), true, null, '{"work":"job"}', null, null, null, null, null, null, null);

-- not an admin
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.raises('people: not an admin → refused', format('select * from public.admin_income_check_people(array[%L]::uuid[])', pg_temp.ps(1)), 'Admins only');
select pg_temp.raises('for user: not an admin → refused', format('select * from public.admin_income_checks_for_user(%L)', pg_temp.u(1)), 'Admins only');
select pg_temp.as_user(null);
select pg_temp.raises('people: signed out → refused', format('select * from public.admin_income_check_people(array[%L]::uuid[])', pg_temp.ps(1)), 'Admins only');
select pg_temp.check('grants: anon cannot run either function',
  not has_function_privilege('anon', 'public.admin_income_check_people(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.admin_income_checks_for_user(uuid)', 'execute'));
select pg_temp.check('grants: signed-in users can call (the admin check inside decides)',
  has_function_privilege('authenticated', 'public.admin_income_check_people(uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.admin_income_checks_for_user(uuid)', 'execute'));
select pg_temp.check('security definer with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p where p.proname in ('admin_income_check_people', 'admin_income_checks_for_user')),
  (select string_agg(p.proname || ':' || p.prosecdef || ':' || coalesce(array_to_string(p.proconfig, ','), ''), ' ') from pg_proc p
   where p.proname in ('admin_income_check_people', 'admin_income_checks_for_user')));

-- admin
select pg_temp.as_user(pg_temp.u(9));
select pg_temp.check('people: handle, work, grade words for a held row',
  (select username = 'test_one' and display_name = 'Test One' and loan_access_status = 'pending' and work = 'job'
      and ai_summary = 'Story fits together.' and ai_flags = '["Name differs"]'::jsonb and proof_holder = 'T. One'
      and files_removed_at is null and team_decided_by is null
   from public.admin_income_check_people(array[pg_temp.ps(1)])));
select pg_temp.check('people: work falls back to the draft; decided by / at and removed files come through; a non-list flags is []',
  (select work = 'sell' and team_decided_by = 'Admin A' and team_decided_at is not null and files_removed_at is not null
      and ai_flags = '[]'::jsonb and ai_summary is null and proof_holder is null
   from public.admin_income_check_people(array[pg_temp.ps(2)])));
select pg_temp.check('people: no account handle → nulls, row still there',
  (select username is null and display_name is null and work = 'student' from public.admin_income_check_people(array[pg_temp.ps(3)])));
select pg_temp.check('people: rows without the income questions are left out; unknown ids ignored',
  (select count(*) = 2 from public.admin_income_check_people(array[pg_temp.ps(1), pg_temp.ps(3), pg_temp.ps(4), pg_temp.ps(99)])));
select pg_temp.check('people: empty or null list → no rows',
  (select count(*) = 0 from public.admin_income_check_people(array[]::uuid[]))
  and (select count(*) = 0 from public.admin_income_check_people(null)));
select pg_temp.raises('people: more than 200 ids → refused',
  'select * from public.admin_income_check_people((select array_agg(gen_random_uuid()) from generate_series(1, 201)))', 'too_many_ids');
select pg_temp.check('for user: finished income checks only, newest first',
  (select string_agg(outcome || ':' || coalesce("group", '-') || ':' || team_status, ',' order by ord)
   from (select *, row_number() over () ord from public.admin_income_checks_for_user(pg_temp.u(1))) x) = 'held:g2:pending,result:g3:good',
  (select string_agg(outcome, ',') from public.admin_income_checks_for_user(pg_temp.u(1))));
select pg_temp.check('for user: a person with only an unfinished / non-intake row → only the finished not-yet one',
  (select count(*) = 1 and min(outcome) = 'not_yet' from public.admin_income_checks_for_user(pg_temp.u(2))));
insert into public.pre_screenings (user_id, intake_flow, intake_result, sent_at)
  select pg_temp.u(9), true, '{"outcome":"result"}', now() - g * interval '1 minute' from generate_series(1, 7) g;
select pg_temp.check('for user: at most 5', (select count(*) = 5 from public.admin_income_checks_for_user(pg_temp.u(9))));
select pg_temp.check('read only: nothing changed on the rows',
  (select count(*) = 0 from public.pre_screenings where id = pg_temp.ps(1) and (team_decision is not null or intake_result->>'outcome' <> 'held')));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins for the Supabase pieces this migration reads (same shape as supabase/tests/income_intake.test.sql,
-- plus the users / pre_screenings columns the page shows).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists private;
grant usage on schema public, private to anon, authenticated;
create table public.users (
  id uuid primary key, username text, display_name text, loan_access_status text default 'none',
  created_at timestamptz not null default now());
create table public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid references public.users(id), name text, status text not null default 'open',
  grade jsonb, team_decision text, team_decided_by text, team_decided_at timestamptz, team_reason text, files_removed_at timestamptz,
  income_files jsonb, sent_at timestamptz, created_at timestamptz not null default now(), auto_check jsonb,
  intake jsonb, draft_intake jsonb not null default '{}'::jsonb, intake_reads jsonb, intake_result jsonb, intake_at timestamptz,
  intake_flow boolean not null default false);
revoke all on public.users, public.pre_screenings from anon, authenticated;
create table public.test_admins (user_id uuid primary key);
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.test_admins a where a.user_id = auth.uid()) $$;
grant execute on function private.current_user_is_admin() to authenticated;
\endif

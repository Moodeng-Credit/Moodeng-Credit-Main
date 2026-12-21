-- Behaviour tests for migration 20261215120000_loan_sick_answers.sql, parts 1 to 4: who can save, who can read,
-- and 20261216120000_loan_what_happened.sql ("What happened?").
-- Run against a THROWAWAY Postgres database only (never production):
--   psql -d t -f supabase/tests/loan_sick_answers.test.sql                 (stand-ins)
--   psql -d t -f <20261215120000 up to "-- ── 5.">
--   psql -d t -f supabase/migrations/20261216120000_loan_what_happened.sql
--   psql -d t -v run_tests=1 -f supabase/tests/loan_sick_answers.test.sql
-- Expected final line: "N/N passed". Made-up data.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean);
create or replace function pg_temp.try(p_user text, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), false);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v;
    reset role;
    return coalesce(v, 'null');
  exception when others then
    reset role;
    return 'ERR ' || sqlerrm;
  end;
end $$;
\set u1 '00000000-0000-0000-0000-000000000001'
\set u2 '00000000-0000-0000-0000-000000000002'
\set boss '00000000-0000-0000-0000-000000000009'
begin;
insert into results values
 ('someone else cannot save', pg_temp.try(:'u2', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','me','better','none','family')$q$) like 'ERR Not your request%'),
 ('signed out cannot save', pg_temp.try(null, $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','me','better','none','family')$q$) like 'ERR Sign in first%'),
 ('anon cannot call', pg_temp.try(null, $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','me','better','none','family')$q$, 'anon') like 'ERR permission denied%'),
 ('a sent loan cannot get answers', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000002','me','better','none','family')$q$) like 'ERR Not your request%'),
 ('unknown answer refused', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','dog','better','none','family')$q$) like 'ERR%check constraint%'),
 ('a missing answer refused', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','me','better')$q$) like 'ERR%loan_sick_answers_complete%'),
 ('owner saves', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','parent','hospital','over_10k','no_one')$q$) = 'true'),
 ('a second save is quiet', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000001','nobody')$q$) = 'true');
insert into results values
 ('the first answers stand', (select who from public.loan_sick_answers where loan_id = '11111111-0000-0000-0000-000000000001') = 'parent'),
 ('the team line is asked for once', (select count(*) from public.followups) = 1),
 ('the borrower cannot read the table', pg_temp.try(:'u1', 'select count(*) from public.loan_sick_answers') like 'ERR permission denied%'),
 ('anon cannot read the table', pg_temp.try(null, 'select count(*) from public.loan_sick_answers', 'anon') like 'ERR permission denied%'),
 ('a borrower cannot use the admin read', pg_temp.try(:'u1', $q$select public.admin_loan_sick_answers('11111111-0000-0000-0000-000000000001')$q$) like 'ERR Admins only%'),
 ('a borrower cannot use the AI read', pg_temp.try(:'u1', $q$select app_private.loan_sick_facts('11111111-0000-0000-0000-000000000001')$q$) like 'ERR permission denied%'),
 ('the admin reads them', (pg_temp.try(:'boss', $q$select public.admin_loan_sick_answers('11111111-0000-0000-0000-000000000001')$q$)::jsonb #>> '{answers,more_costs}') = 'over_10k'),
 ('no answers: the admin still gets the reason', (pg_temp.try(:'boss', $q$select public.admin_loan_sick_answers('11111111-0000-0000-0000-000000000002')$q$)::jsonb) = '{"reason":"Groceries","answers":null}'),
 ('AI facts in plain words', (app_private.open_loan_request_facts(:'u1') #>> '{sick_person,more_costs_to_come}') = 'over 10,000 pesos'),
 ('no open request: null', app_private.open_loan_request_facts(:'u2') is null),
 ('switch on', pg_temp.try(:'u1', 'select public.sick_questions_on()') = 'true');
insert into results values
 ('what happened: saved alone', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000003', p_what_happened => 'death')$q$) = 'true');
insert into results values
 ('what happened: in the admin read', (pg_temp.try(:'boss', $q$select public.admin_loan_sick_answers('11111111-0000-0000-0000-000000000003')$q$)::jsonb #>> '{answers,what_happened}') = 'death'),
 ('what happened: not sick facts', app_private.loan_sick_facts('11111111-0000-0000-0000-000000000003') is null),
 ('what happened: in plain words', app_private.loan_what_happened('11111111-0000-0000-0000-000000000003') = 'a death in the family'),
 ('what happened: unknown refused', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000004', p_what_happened => 'party')$q$) like 'ERR%check constraint%'),
 ('what happened: not sick + sick answers refused', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000004', 'me', 'better', 'none', 'family', 'bill')$q$) like 'ERR%loan_sick_answers_complete%'),
 ('what happened: sick needs the sick answers', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000004', p_what_happened => 'sick')$q$) like 'ERR%loan_sick_answers_complete%'),
 ('nothing at all refused', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000004')$q$) like 'ERR%loan_sick_answers_complete%'),
 ('what happened: sick + the four', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000004', 'child', 'treated', 'under_2k', 'family', 'sick')$q$) = 'true'),
 ('the old call (no what happened) still works', pg_temp.try(:'u1', $q$select public.save_loan_sick_answers(p_loan_id => '11111111-0000-0000-0000-000000000005', p_who => 'me', p_severity => 'better', p_more_costs => 'none', p_payer => 'family')$q$) = 'true'),
 ('anon cannot call the new one', pg_temp.try(null, $q$select public.save_loan_sick_answers('11111111-0000-0000-0000-000000000004', p_what_happened => 'bill')$q$, 'anon') like 'ERR permission denied%'),
 ('the old 5-argument function is gone', not exists (select 1 from pg_proc where proname = 'save_loan_sick_answers' and pronargs = 5));
update public.telegram_bot_settings set value = 'off' where key = 'sick_questions';
insert into results values ('switch off', pg_temp.try(:'u1', 'select public.sick_questions_on()') = 'false');
select name as failed from results where ok is not true;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
rollback;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema auth; create schema app_private; create schema private;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key);
create type public.loan_status as enum ('Requested', 'Lent');
create table public.loans (id uuid primary key, borrower_user_id uuid, loan_status public.loan_status, loan_amount numeric, reason text, created_at timestamptz default now(), due_date timestamptz);
create table public.telegram_bot_settings (key text primary key, value text);
create function private.current_user_is_admin() returns boolean language sql stable as $$ select auth.uid() = '00000000-0000-0000-0000-000000000009' $$;
insert into public.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
insert into public.loans values
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Requested', 20, 'Medicine for my mother', now(), now() + interval '30 days'),
  ('11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Lent', 15, 'Groceries', now() - interval '60 days', now() - interval '30 days'),
  ('11111111-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'Requested', 20, 'Emergency', now() - interval '1 day', now() + interval '30 days'),
  ('11111111-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', 'Requested', 20, 'Urgent', now() - interval '2 days', now() + interval '30 days'),
  ('11111111-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001', 'Requested', 20, 'Medicine', now() - interval '3 days', now() + interval '30 days');
-- Stand-ins for vault and pg_net: the call is counted, nothing is sent.
create schema vault; create schema net;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://example.test'), ('SUPABASE_SECRET_KEY', 'made-up');
create table public.followups (body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into public.followups values (body) returning 1::bigint $$;
\endif

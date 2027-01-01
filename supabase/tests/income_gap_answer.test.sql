-- Tests for 20270103190000_income_gap_answer on ONE throwaway local database: stand-ins, the migration twice, the checks, then the way back. Made-up people only.
-- Run from the repo root: createdb x && psql -X -v ON_ERROR_STOP=1 -d x -f supabase/tests/income_gap_answer.test.sql
\set ON_ERROR_STOP 1
set client_min_messages = warning;
set timezone = 'UTC';
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema private;
grant usage on schema auth, public, private to anon, authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'sub', '')::uuid $$;
create table public.admin_users (user_id uuid primary key, active boolean not null default true, created_at timestamptz not null default now());
create table public.users (id uuid primary key, created_at timestamptz not null default now());
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, intake_at timestamptz, created_at timestamptz not null);
create table public.intake_interviews (pre_screening_id uuid primary key references public.pre_screenings (id), state jsonb);
create table public.intake_interview_steps (id bigint generated always as identity primary key, pre_screening_id uuid, fact text, parsed jsonb, created_at timestamptz not null);
create function private.current_user_is_admin() returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
create function private.loan_checkin_for_team(p_user uuid) returns jsonb language sql stable as $$ select '{"from": "sign_up"}'::jsonb $$;
create function public.admin_user_dossier(p_user_id uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object('user', (select jsonb_build_object('id', u.id) || jsonb_build_object('loan_checkin', private.loan_checkin_for_team(u.id)) || jsonb_build_object('last', 1)
    from public.users u where u.id = p_user_id));
end $$;
create table before_it as select pg_get_functiondef('public.admin_user_dossier'::regproc) as def;

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users (id) select pg_temp.u(n) from generate_series(1, 9) n;
insert into public.admin_users (user_id) values (pg_temp.u(9));
-- One pre-screening with its interview: who, which day of January, the answer, its status, and the day it was tapped in the interview.
create function pg_temp.put(n int, d int, v text, st text default 'said', tapped int default null) returns void language plpgsql as $$
declare i uuid;
begin
  insert into public.pre_screenings (user_id, intake_at, created_at) values (pg_temp.u(n), make_date(2027, 1, d), make_date(2027, 1, d)) returning id into i;
  insert into public.intake_interviews values (i, jsonb_build_object('facts', jsonb_build_object('gap', jsonb_build_object('value', v, 'status', st)), 'story', '{"saidMonthly": 9000}'::jsonb));
  if tapped is not null then
    insert into public.intake_interview_steps (pre_screening_id, fact, parsed, created_at)
    values (i, 'gap', '"sales"', make_date(2027, 1, 30)), (i, 'gap', to_jsonb(v), make_date(2027, 1, tapped)), (i, 'payday', to_jsonb(v), make_date(2027, 1, 31));
  end if;
end $$;
select pg_temp.put(1, 2, 'proof_right', 'said', 4), pg_temp.put(2, 2, 'cash'), pg_temp.put(3, 2, null, null), pg_temp.put(4, 2, 'something new'),
       pg_temp.put(5, 2, 'cash', 'open'), pg_temp.put(6, 2, 'other_account'), pg_temp.put(7, 2, 'sales');
-- Six began again after that, without an interview: the old answer is not about the new amount.
insert into public.pre_screenings (user_id, created_at) values (pg_temp.u(6), '2027-01-09');

\i supabase/migrations/20270103190000_income_gap_answer.sql
\i supabase/migrations/20270103190000_income_gap_answer.sql

create function pg_temp.page(as_n int, n int) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', case when as_n is null then '' else jsonb_build_object('sub', pg_temp.u(as_n))::text end, false);
  execute 'set role ' || case when as_n is null then 'anon' else 'authenticated' end;
  begin r := coalesce(public.admin_user_dossier(pg_temp.u(n)) -> 'user' ->> 'income_gap', 'none'); exception when others then r := 'ERR ' || sqlstate; end;
  reset role;
  return r;
end $$;
create function pg_temp.is(what text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', what, got, want; end if; end $$;
select pg_temp.is('tapped in the interview, with that day', pg_temp.page(9, 1), '{"v": "proof_right", "at": "2027-01-04T00:00:00+00:00"}');
select pg_temp.is('came from the income cards: the day they were sent', pg_temp.page(9, 2), '{"v": "cash", "at": "2027-01-02T00:00:00+00:00"}');
select pg_temp.is('sales', pg_temp.page(9, 7)::jsonb ->> 'v', 'sales');
select pg_temp.is('never asked', pg_temp.page(9, 3), 'none');
select pg_temp.is('an answer we do not know', pg_temp.page(9, 4), 'none');
select pg_temp.is('not said', pg_temp.page(9, 5), 'none');
select pg_temp.is('a newer pre-screening', pg_temp.page(9, 6), 'none');
select pg_temp.is('no interview', pg_temp.page(9, 8), 'none');
select pg_temp.is('not on the team', pg_temp.page(1, 1), 'ERR 42501');
do $$ declare r text := 'open'; begin
  set local role authenticated;
  begin perform private.income_gap_for_team(pg_temp.u(1)); exception when insufficient_privilege then r := 'closed'; end;
  reset role; perform pg_temp.is('the helper itself', r, 'closed'); end $$;
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(9))::text, false);
select pg_temp.is('nothing else of the interview', (public.admin_user_dossier(pg_temp.u(1)) #>> '{user}')::jsonb::text,
  '{"id": "00000000-0000-4000-8000-000000000001", "last": 1, "income_gap": {"v": "proof_right", "at": "2027-01-04T00:00:00+00:00"}, "loan_checkin": {"from": "sign_up"}}');
select pg_temp.is('the key once, after two runs', (select ((length(d) - length(replace(d, 'income_gap_for_team', ''))) / length('income_gap_for_team'))::text
  from pg_get_functiondef('public.admin_user_dossier'::regproc) d), '1');

-- The way back, as the head of the migration says it.
do $b$ declare v text := pg_get_functiondef('public.admin_user_dossier'::regproc); begin
  execute replace(v, ', ''income_gap'', private.income_gap_for_team(u.id)', ''); end $b$;
drop function private.income_gap_for_team(uuid);
select pg_temp.is('the way back', pg_get_functiondef('public.admin_user_dossier'::regproc), (select def from before_it));
-- Another text on live: it stops, and the function stays as it was.
create or replace function public.admin_user_dossier(p_user_id uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
\set ON_ERROR_STOP 0
\i supabase/migrations/20270103190000_income_gap_answer.sql
\set ON_ERROR_STOP 1
select pg_temp.is('another text on live', position('income_gap' in pg_get_functiondef('public.admin_user_dossier'::regproc))::text, '0');
select 'all ok' as result;

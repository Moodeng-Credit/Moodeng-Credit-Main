-- Checks for 20261231130000_statement_step_quiet_days (run by statement_step_quiet_days.sh). Made-up statements only.
\if :{?stand_ins}
alter table public.borrower_statements add column if not exists id uuid default gen_random_uuid(), add column if not exists files_count int default 1, add column if not exists alternative text,
  add column if not exists that_is_all boolean default false, add column if not exists income_in_php int, add column if not exists bet_total_php int, add column if not exists bet_names text[];
create table if not exists public.borrower_statement_drafts (statement_id uuid);
create function app_private.statement_setting_int(text, integer, integer, integer) returns integer language sql stable as $$ select $2 $$;
create function app_private.statement_intake_person(public.borrower_statements) returns void language sql as $$ select $$;
\endif
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000c01'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.day(p date) returns void language sql as $$ select set_config('t.today', p::text, false) $$;

-- the sign-up's statement step
select pg_temp.is_((select count(*) || ' ' || count(*) filter (where app_private.history_quiet_until(shown::date, today::date)::text = until) from public.reader where shown <> 'good'), '25986 25986', 'the reader and the database end the step''s month on the same day, for every day of a year');
select pg_temp.is_((select count(*) || ' ' || count(*) filter (where app_private.history_until(t - k, t) is distinct from app_private.history_until_before(t - k, t)) from (select date '2026-01-01' + i as t from generate_series(0, 1100) i) d, generate_series(-5, 95) k), '111201 0', 'the loan form''s month ends on the day it did: three years, every newest day up to 95 days back');
select pg_temp.ok(app_private.history_until(null, '2027-01-05') is not distinct from app_private.history_until_before(null, '2027-01-05') and app_private.history_until('2027-01-05', null) is not distinct from app_private.history_until_before('2027-01-05', null), 'also with a day missing');
select pg_temp.is_((select until from public.reader where shown = 'good'), app_private.history_ask_good_days()::text, 'and keep an ask good for as many days');
create function pg_temp.step(p_today date, p_to date, p_days int, p_all boolean default false, p_mime text default 'image/png') returns text language plpgsql as $$
declare v uuid; begin
  perform pg_temp.day(p_today); delete from public.borrower_statements;
  insert into public.borrower_statements (user_id, status, days_covered, date_from, date_to, files, submitted_at, that_is_all) values (pg_temp.u(), 'open', p_days, p_to - 29, p_to, jsonb_build_array(jsonb_build_object('mime', p_mime, 'from', p_to - 29, 'to', p_to)), null, p_all) returning id into v;
  return public.statement_submit(v) ->> 'status'; exception when others then return sqlerrm; end $$;
select pg_temp.is_(concat_ws(', ', pg_temp.step('2026-12-31', '2026-12-23', 30), pg_temp.step('2027-01-05', '2026-12-23', 30), pg_temp.step('2027-01-08', '2026-12-22', 30), pg_temp.step('2027-01-09', '2026-12-22', 30), pg_temp.step('2027-01-20', '2026-12-23', 30)),
  'complete, complete, complete, not_enough, not_enough', 'a quiet account finishes: up to 14 days, and 3 more for what was asked');
select pg_temp.is_(concat_ws(', ', pg_temp.step('2026-12-31', '2026-12-23', 27), pg_temp.step('2026-12-31', '2026-12-31', 30), pg_temp.step('2026-12-31', '2026-12-25', 28), pg_temp.step('2026-12-31', '2026-12-23', 27, true)), 'not_enough, complete, complete, partial', 'too few days, today, the last week, "that is all I have": as before');
select pg_temp.is_(concat_ws(', ', pg_temp.step('2026-12-31', '2026-11-30', 30), pg_temp.step('2026-12-31', '2026-12-10', 30), pg_temp.step('2026-12-31', '2026-11-30', 30, false, 'application/pdf'), pg_temp.step('2027-01-05', '2026-11-30', 30, false, 'application/pdf')),
  'not_enough, not_enough, complete, not_enough', 'all of last month: a PDF is enough, screenshots are not (2026-12-23), as before; nor is a list that stops three weeks ago');
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.history_quiet_until(date, date)', 'execute') and not has_function_privilege('authenticated', 'app_private.history_until(date, date)', 'execute'), 'only the server');
\endif

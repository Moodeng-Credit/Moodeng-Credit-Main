-- W1 (review of #2412): the tiers' "last four days" full step, app_private.loan_full_from_at from
-- 20261215100000_last_four_days_auto_raise.sql (in the repo, not on live). Run by move_due_date.sh on its test database:
--   setup=1   stand-ins for that file's switch, FORCED ON (every loan on the rule, 4 days), then its loan_full_from_at as
--             written there is loaded by the script, and phase=before checks it reads the moved date (the bug);
--   phase=after, once 20261220210000 ran again: it reads the date before the borrower's own moves.
-- A made-up tier-4 loan: funded 17 Dec 2026, due 16 Jan 2027 (Manila), moved +7 by the borrower (23 Jan).
\set ON_ERROR_STOP 1
\if :{?setup}
create or replace function app_private.last4_days() returns integer language sql stable set search_path = '' as $$ select 4 $$;
create or replace function app_private.loan_on_last4(l public.loans) returns boolean language sql stable set search_path = '' as $$ select true $$;
\else
create temp table l4 (name text, ok boolean, detail text);
create or replace function pg_temp.loan(p_due timestamptz, p_days int) returns public.loans language sql as $$
  select jsonb_populate_record(null::public.loans, jsonb_build_object('id', gen_random_uuid(), 'funded_at', '2026-12-17 02:00:00+00',
    'created_at', '2026-12-17 01:00:00+00', 'due_date', p_due, 'due_timezone', 'Asia/Manila', 'due_moved_days', p_days)) $$;
create or replace function pg_temp.full_from(p_due timestamptz, p_days int) returns timestamptz language sql as $$
  select app_private.loan_full_from_at(pg_temp.loan(p_due, p_days)) $$;
\if :{?before}
insert into l4 select 'the file as written reads the moved date: full step from 19 Jan (Manila)',
  pg_temp.full_from('2027-01-23 15:59:59+00', 7) = '2027-01-19 00:00:00+08', pg_temp.full_from('2027-01-23 15:59:59+00', 7)::text;
\else
insert into l4 select 'after 20261220210000: from 12 Jan (Manila), as if never moved (the bots say 12 Jan too: fullRaiseFromAt)',
  pg_temp.full_from('2027-01-23 15:59:59+00', 7) = '2027-01-12 00:00:00+08'
  and pg_temp.full_from('2027-01-23 15:59:59+00', 7) = pg_temp.full_from('2027-01-16 15:59:59+00', 0)
  and pg_temp.full_from('2027-01-23 15:59:59+00', 7) = '2027-01-11 16:00:00+00', pg_temp.full_from('2027-01-23 15:59:59+00', 7)::text;
insert into l4 select 'after: the 2nd half stays 1 Jan (the step counts from the later of the two)',
  app_private.loan_reward_from_at(pg_temp.loan('2027-01-23 15:59:59+00', 7)) = '2027-01-01 00:00:00+08', null;
insert into l4 select 'after: nothing moved = the same as the file as written (16 Jan due: 12 Jan)',
  pg_temp.full_from('2027-01-16 15:59:59+00', 0) = '2027-01-12 00:00:00+08', null;
insert into l4 select 'after: the body is the file''s with only the due date read changed; not callable from the app',
  pg_get_functiondef('app_private.loan_full_from_at(public.loans)'::regprocedure) like '%app_private.loan_reward_due_date(l) at time zone ''UTC''%'
  and pg_get_functiondef('app_private.loan_full_from_at(public.loans)'::regprocedure) not like '%(l.due_date at time zone%'
  and not has_function_privilege('authenticated', 'app_private.loan_full_from_at(public.loans)', 'execute'), null;
\endif
select 'FAIL last four days: ' || name || coalesce(' [' || detail || ']', '') from l4 where not ok;
select 'last four days (' || :'phase' || '): ' || count(*) filter (where ok) || '/' || count(*) from l4;
\endif

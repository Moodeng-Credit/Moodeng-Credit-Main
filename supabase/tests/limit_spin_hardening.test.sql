-- Behaviour tests for migration 20261128190100_limit_spin_hardening.sql.
--
-- Run against a THROWAWAY Postgres database only (never production). This file creates minimal
-- stand-ins for the Supabase pieces the migration needs (auth.uid(), roles anon / authenticated /
-- service_role, users, loans, limit_boost_spins, limit_spin_bonus_bank, admin_audit_logs,
-- app_private.limit_ceiling, app_private.loan_reward_from_at, private.current_user_is_admin), then you apply
-- the migration yourself:
--
--   createdb spintest
--   psql -d spintest -f supabase/tests/limit_spin_hardening.test.sql                 -- part 1 creates stubs
--   psql -d spintest -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d spintest -v run_tests=1 -f supabase/tests/limit_spin_hardening.test.sql
--
-- Expected final line: "105/105 passed".
-- All people here are made up (u1..u47). The unlock clock is passed in (unlock_limit_spins_at) and set to
-- noon Manila today, so the results don't depend on the hour you run this. One my_limit_notice case needs a
-- loan from 2026-11-27 to be "in the last 30 days"; after 2026-12-26 it reports itself as skipped (and
-- still counts as passed).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Noon in Manila today: inside the window.
create temp table clock as
  select (((now() at time zone 'Asia/Manila')::date)::timestamp + time '12:00') at time zone 'Asia/Manila' as noon;
grant select on clock to authenticated, anon;

insert into public.users (id, cs, credit_progression_paused, loan_access_status, created_at) values
  (pg_temp.u(1), 15, false, 'approved', '2026-11-20+07'),   -- plain: applies
  (pg_temp.u(2), 15, false, 'approved', '2026-11-20+07'),   -- not due yet
  (pg_temp.u(3), 15, true,  'approved', '2026-11-20+07'),   -- growth paused
  (pg_temp.u(4), 15, false, 'rejected', '2026-11-20+07'),   -- not approved
  (pg_temp.u(5), 15, false, 'approved', '2026-11-20+07'),   -- loan refunded
  (pg_temp.u(6), 30, false, 'approved', '2026-11-20+07'),   -- ceiling lowered below the limit
  (pg_temp.u(7), 33, false, 'approved', '2026-11-20+07'),   -- ceiling raised to 60
  (pg_temp.u(8), 31, false, 'approved', '2026-11-20+07'),   -- two waiting spins
  (pg_temp.u(9), 15, false, 'approved', '2026-11-20+07'),   -- Shark bonus
  (pg_temp.u(10), 15, false, 'approved', '2026-11-20+07'),  -- outside the window
  (pg_temp.u(11), 15, false, 'approved', '2026-11-20+07'),  -- notice: low income, old loan
  (pg_temp.u(12), 15, false, 'approved', '2026-11-20+07'),  -- notice: low income, spin-ladder loan
  (pg_temp.u(13), 25, false, 'approved', '2026-11-20+07'),  -- limit saved at funding
  (pg_temp.u(14), null, false, 'approved', '2026-11-20+07'); -- limit saved at funding, no limit yet
insert into public.test_ceilings (user_id, ceiling) values
  (pg_temp.u(1), 35), (pg_temp.u(2), 35), (pg_temp.u(3), 35), (pg_temp.u(4), 35), (pg_temp.u(5), 35), (pg_temp.u(6), 25),
  (pg_temp.u(7), 60), (pg_temp.u(8), 35), (pg_temp.u(9), 35), (pg_temp.u(10), 35), (pg_temp.u(11), 35), (pg_temp.u(12), 35);
insert into public.loans (id, borrower_user_id, loan_amount, refunded_at) values
  (pg_temp.l(1), pg_temp.u(1), 15, null), (pg_temp.l(2), pg_temp.u(2), 15, null), (pg_temp.l(3), pg_temp.u(3), 15, null),
  (pg_temp.l(4), pg_temp.u(4), 15, null), (pg_temp.l(5), pg_temp.u(5), 15, now()), (pg_temp.l(6), pg_temp.u(6), 30, null),
  (pg_temp.l(7), pg_temp.u(7), 33, null), (pg_temp.l(8), pg_temp.u(8), 31, null), (pg_temp.l(88), pg_temp.u(8), 31, null),
  (pg_temp.l(9), pg_temp.u(9), 15, null), (pg_temp.l(10), pg_temp.u(10), 15, null);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited)
select v.user_id, v.loan_id, v.drawn, v.bonus, v.from_limit, v.to_limit, (select noon from clock) + v.off, null, true
from (values
  (pg_temp.u(1), pg_temp.l(1), 3, 0, 15, 18, interval '-1 hour'),
  (pg_temp.u(2), pg_temp.l(2), 3, 0, 15, 18, interval '1 hour'),
  (pg_temp.u(3), pg_temp.l(3), 3, 0, 15, 18, interval '-1 hour'),
  (pg_temp.u(4), pg_temp.l(4), 3, 0, 15, 18, interval '-1 hour'),
  (pg_temp.u(5), pg_temp.l(5), 3, 0, 15, 18, interval '-1 hour'),
  (pg_temp.u(6), pg_temp.l(6), 3, 0, 30, 33, interval '-1 hour'),
  (pg_temp.u(7), pg_temp.l(7), 5, 0, 33, 35, interval '-1 hour'),
  (pg_temp.u(8), pg_temp.l(8), 3, 0, 31, 34, interval '-3 hours'),
  (pg_temp.u(8), pg_temp.l(88), 5, 0, 31, 35, interval '-2 hours'),
  (pg_temp.u(9), pg_temp.l(9), 2, 1, 15, 18, interval '-1 hour')
) as v(user_id, loan_id, drawn, bonus, from_limit, to_limit, off);

-- 1-6: the hours a spin may open (Manila)
insert into results select 'window: 07:59:59 is closed', not app_private.limit_spin_window_open('2026-12-10 07:59:59+08'), null;
insert into results select 'window: 08:00:00 is open', app_private.limit_spin_window_open('2026-12-10 08:00:00+08'), null;
insert into results select 'window: 21:00:00 is open', app_private.limit_spin_window_open('2026-12-10 21:00:00+08'), null;
insert into results select 'window: the 21:00 run, a few ms late, is open', app_private.limit_spin_window_open('2026-12-10 21:00:00.250+08'), null;
insert into results select 'window: 21:01:00 is closed', not app_private.limit_spin_window_open('2026-12-10 21:01:00+08'), null;
insert into results select 'window: judged in Manila whatever zone the time is given in', app_private.limit_spin_window_open('2026-12-10 03:00:00+00'), null;

-- 7-8: outside the window nothing opens, even when due
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited)
  values (pg_temp.u(10), pg_temp.l(10), 3, 0, 15, 18, (select noon from clock) - interval '1 day', null, true);
create temp table run0 as select app_private.unlock_limit_spins_at((select noon from clock) - interval '14 hours') as done; -- 22:00 the night before
insert into results select 'outside the window: returns 0', (select done from run0) = 0, (select done::text from run0);
insert into results select 'outside the window: the spin still waits',
  (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(10)) and (select cs = 15 from public.users where id = pg_temp.u(10)), null;
delete from public.limit_boost_spins where loan_id = pg_temp.l(10);

-- 9-12: the countdown card before anything opens
set role authenticated;
select pg_temp.as_user(pg_temp.u(2));
insert into results select 'countdown: a waiting spin shows when it opens',
  (my_next_limit_spin()->>'unlocks_at')::timestamptz = (select noon from clock) + interval '1 hour', my_next_limit_spin()::text;
select pg_temp.as_user(pg_temp.u(3));
insert into results select 'countdown: hidden while growth is paused', my_next_limit_spin() is null, my_next_limit_spin()::text;
select pg_temp.as_user(pg_temp.u(4));
insert into results select 'countdown: hidden when not approved', my_next_limit_spin() is null, my_next_limit_spin()::text;
select pg_temp.as_user(pg_temp.u(5));
insert into results select 'countdown: hidden when the loan was refunded', my_next_limit_spin() is null, my_next_limit_spin()::text;
reset role;

-- 13: one run at noon
create temp table run1 as select app_private.unlock_limit_spins_at((select noon from clock)) as done;
insert into results select 'noon run: handles 6 spins (1 plain, 1 refunded, 1 lowered, 1 raised, 1 bonus, and only ONE of the two stacked)',
  (select done from run1) = 6, (select done::text from run1);

-- 14-16: applies when due
insert into results select 'due spin: limit 15 -> 18', (select cs from public.users where id = pg_temp.u(1)) = 18, null;
insert into results select 'due spin: row says 15 -> 18 and is not yet seen',
  (select applied_at is not null and from_limit = 15 and to_limit = 18 and seen_at is null from public.limit_boost_spins where loan_id = pg_temp.l(1)), null;
set role authenticated;
select pg_temp.as_user(pg_temp.u(1));
insert into results select 'due spin: the wheel has something to show, and the countdown is gone',
  (my_unseen_limit_spin()->>'to_limit')::numeric = 18 and my_next_limit_spin() is null, my_unseen_limit_spin()::text;
reset role;

-- 17: not due yet
insert into results select 'not due yet: untouched',
  (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(2)) and (select cs = 15 from public.users where id = pg_temp.u(2)), null;

-- 18-19: paused and not approved keep waiting
insert into results select 'growth paused: the spin keeps waiting, limit unchanged',
  (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(3)) and (select cs = 15 from public.users where id = pg_temp.u(3)), null;
insert into results select 'not approved: the spin keeps waiting, limit unchanged',
  (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(4)) and (select cs = 15 from public.users where id = pg_temp.u(4)), null;

-- 20-21: refunded loan is closed with no raise and no wheel
insert into results select 'refunded loan: limit unchanged', (select cs from public.users where id = pg_temp.u(5)) = 15, null;
insert into results select 'refunded loan: spin closed as 15 -> 15 and marked seen',
  (select applied_at is not null and from_limit = 15 and to_limit = 15 and seen_at is not null from public.limit_boost_spins where loan_id = pg_temp.l(5)), null;

-- 22: ceiling now below the limit
insert into results select 'ceiling lowered below the limit: no raise, closed and marked seen',
  (select cs = 30 from public.users where id = pg_temp.u(6))
  and (select applied_at is not null and to_limit = 30 and seen_at is not null from public.limit_boost_spins where loan_id = pg_temp.l(6)), null;

-- 23: ceiling raised since the spin was earned
insert into results select 'ceiling raised to 60: adds what was drawn (33 + 5 = 38), not a $10 step',
  (select cs = 38 from public.users where id = pg_temp.u(7))
  and (select from_limit = 33 and to_limit = 38 from public.limit_boost_spins where loan_id = pg_temp.l(7)), null;

-- 24-26: two waiting spins for one borrower never open in the same run
insert into results select 'two spins: the first opens 31 -> 34',
  (select applied_at is not null and from_limit = 31 and to_limit = 34 from public.limit_boost_spins where loan_id = pg_temp.l(8))
  and (select cs = 34 from public.users where id = pg_temp.u(8)), null;
insert into results select 'two spins: the second stays waiting',
  (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(88)), null;
set role authenticated;
select pg_temp.as_user(pg_temp.u(8));
insert into results select 'two spins: the countdown shows when the second will really open (72h after the first)',
  (my_next_limit_spin()->>'unlocks_at')::timestamptz = (select noon from clock) + interval '72 hours', my_next_limit_spin()::text;
reset role;

-- 27: Shark bonus
insert into results select 'Shark bonus: +2 drawn +1 bonus = 15 -> 18', (select cs from public.users where id = pg_temp.u(9)) = 18, null;

-- 28-29: never twice
create temp table run2 as select app_private.unlock_limit_spins_at((select noon from clock)) as done;
insert into results select 'second run at the same time: nothing left to do', (select done from run2) = 0, (select done::text from run2);
insert into results select 'second run: no limit moved',
  (select array_agg(cs order by id) from public.users where id in (pg_temp.u(1), pg_temp.u(7), pg_temp.u(8), pg_temp.u(9))) = array[18, 38, 34, 18], null;

-- 30-31: unpaused / approved again -> the waiting spins open on the next run
update public.users set credit_progression_paused = false where id = pg_temp.u(3);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(4);
create temp table run3 as select app_private.unlock_limit_spins_at((select noon from clock)) as done;
insert into results select 'unpaused: the waiting spin opens', (select cs from public.users where id = pg_temp.u(3)) = 18, null;
insert into results select 'approved again: the waiting spin opens', (select cs from public.users where id = pg_temp.u(4)) = 18, null;

-- 32: later that day the not-yet-due spin opens
create temp table run4 as select app_private.unlock_limit_spins_at((select noon from clock) + interval '1 hour') as done;
insert into results select 'later run: the 13:00 spin opens at 13:00',
  (select done from run4) = 1 and (select cs from public.users where id = pg_temp.u(2)) = 18, (select done::text from run4);

-- 33-35: the stacked second spin opens 72 hours after the first, not a minute sooner
create temp table run5 as select app_private.unlock_limit_spins_at((select noon from clock) + interval '71 hours 50 minutes') as done;
insert into results select 'second stacked spin: still waiting at 71h50m',
  (select done from run5) = 0 and (select cs from public.users where id = pg_temp.u(8)) = 34, (select done::text from run5);
create temp table run6 as select app_private.unlock_limit_spins_at((select noon from clock) + interval '72 hours') as done;
insert into results select 'second stacked spin: opens at 72h, builds on the first and stops at the ceiling (34 -> 35)',
  (select done from run6) = 1 and (select cs from public.users where id = pg_temp.u(8)) = 35
  and (select from_limit = 34 and to_limit = 35 from public.limit_boost_spins where loan_id = pg_temp.l(88)), (select done::text from run6);
set role authenticated;
select pg_temp.as_user(pg_temp.u(8));
insert into results select 'second stacked spin: no countdown left afterwards', my_next_limit_spin() is null, my_next_limit_spin()::text;
reset role;

-- 36: the plain wrapper has the same signature the cron job calls
create temp table run7 as select app_private.unlock_limit_spins() as done;
insert into results select 'unlock_limit_spins() still exists with no arguments and returns a count', (select done from run7) >= 0, null;

-- 37-44: loans.limit_when_requested is set by the insert trigger, and only by it
grant select, insert, update on public.loans to authenticated;
set role authenticated;   -- a borrower asking for a loan: the trigger runs inside their own insert
select pg_temp.as_user(pg_temp.u(13));
insert into public.loans (id, borrower_user_id, loan_amount, limit_when_requested) values (pg_temp.l(13), pg_temp.u(13), 25, 5);
insert into results select 'limit at request: a borrower can insert a loan request (the trigger does not block it)',
  (select count(*) = 1 from public.loans where id = pg_temp.l(13)), null;
insert into results select 'limit at request: saved from their limit (25); the value the client sent (5) is dropped',
  (select limit_when_requested = 25 from public.loans where id = pg_temp.l(13)), (select limit_when_requested::text from public.loans where id = pg_temp.l(13));
update public.loans set limit_when_requested = 1, loan_amount = 25 where id = pg_temp.l(13);
insert into results select 'limit at request: a client update cannot change it',
  (select limit_when_requested = 25 from public.loans where id = pg_temp.l(13)), null;
reset role;
update public.users set cs = 35 where id = pg_temp.u(13);                    -- a raise between request and funding
update public.loans set funded_at = now() where id = pg_temp.l(13);          -- funded (any path: it is one UPDATE)
insert into results select 'limit at request: funding later does not change it (a raise before funding is not counted)',
  (select limit_when_requested = 25 from public.loans where id = pg_temp.l(13)), (select limit_when_requested::text from public.loans where id = pg_temp.l(13));
update public.loans set repayment_status = 'Paid', repaid_at = now(), limit_when_requested = 99 where id = pg_temp.l(13);
insert into results select 'limit at request: never changes afterwards (a later update, a hand value)',
  (select limit_when_requested = 25 from public.loans where id = pg_temp.l(13)), (select limit_when_requested::text from public.loans where id = pg_temp.l(13));
insert into public.loans (id, borrower_user_id, loan_amount, funded_at) values (pg_temp.l(14), pg_temp.u(14), 15, now());
insert into results select 'limit at request: a borrower with no limit yet counts as 15',
  (select limit_when_requested = 15 from public.loans where id = pg_temp.l(14)), (select limit_when_requested::text from public.loans where id = pg_temp.l(14));
insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(140), null, 15);
insert into results select 'limit at request: a loan with no borrower counts as 15',
  (select limit_when_requested = 15 from public.loans where id = pg_temp.l(140)), null;
update public.loans set funded_at = null where id = pg_temp.l(14);
update public.loans set funded_at = now() where id = pg_temp.l(14);
insert into results select 'limit at request: funding undone and done again keeps the limit at request',
  (select limit_when_requested = 15 from public.loans where id = pg_temp.l(14)), null;

-- 45-46: "your limit stays" for a low-income borrower
-- u11: loan funded BEFORE the spin ladder (2026-11-27 Bangkok), repaid in its first half -> the card shows.
-- u12: loan funded ON the spin ladder, repaid on day 1 -> pay-anytime applies, no card.
insert into public.loans (id, borrower_user_id, loan_amount, credit_limit_at_repayment, repayment_status, funded_at, repaid_at, due_date) values
  (pg_temp.l(11), pg_temp.u(11), 15, 15, 'Paid', '2026-11-27 12:00+07', '2026-11-28 12:00+07', '2026-12-27 00:00+08'),
  (pg_temp.l(12), pg_temp.u(12), 15, 15, 'Paid',
     greatest(now() - interval '2 days', timestamptz '2026-11-28 00:00+07'),
     greatest(now() - interval '2 days', timestamptz '2026-11-28 00:00+07') + interval '1 hour', now() + interval '28 days');
set role authenticated;
select pg_temp.as_user(pg_temp.u(11));
insert into results select 'limit notice: low income, loan from before the spin ladder repaid early -> "your limit stays" shows',
  case when now() > timestamptz '2026-12-26 00:00+07' then true else (my_limit_notice()->>'show')::boolean end,
  case when now() > timestamptz '2026-12-26 00:00+07' then 'skipped: the test loan is older than 30 days' else my_limit_notice()::text end;
select pg_temp.as_user(pg_temp.u(12));
insert into results select 'limit notice: low income, spin-ladder loan repaid on day 1 -> no card',
  not (my_limit_notice()->>'show')::boolean, my_limit_notice()::text;
reset role;

-- 47-56: the repay page's "It unlocks …" (my_spin_opens_if_paid): 72h after funding, and never less than 72h
-- after their latest other spin's unlocks_at. Fixed dates, so the answers don't depend on today.
insert into public.users (id, cs, credit_progression_paused, loan_access_status, created_at) values
  (pg_temp.u(15), 15, false, 'approved', '2026-11-20+07'),  -- no earlier spin
  (pg_temp.u(16), 18, false, 'approved', '2026-11-20+07'),  -- earlier spin opens late: pushes this one back
  (pg_temp.u(17), 18, false, 'approved', '2026-11-20+07'),  -- earlier spin long ago
  (pg_temp.u(18), 15, false, 'approved', '2026-11-20+07'),  -- loan not funded
  (pg_temp.u(19), 15, false, 'approved', '2026-11-20+07'),  -- a row already saved for this same loan
  (pg_temp.u(20), 18, false, 'approved', '2026-11-20+07');  -- earlier spin with no loan_id still counts
insert into public.loans (id, borrower_user_id, loan_amount, funded_at) values
  (pg_temp.l(15), pg_temp.u(15), 15, '2026-12-01 10:00+08'),
  (pg_temp.l(16), pg_temp.u(16), 18, '2026-12-01 10:00+08'), (pg_temp.l(161), pg_temp.u(16), 15, '2026-11-30 10:00+08'),
  (pg_temp.l(17), pg_temp.u(17), 18, '2026-12-01 10:00+08'), (pg_temp.l(171), pg_temp.u(17), 15, '2026-10-20 10:00+08'),
  (pg_temp.l(18), pg_temp.u(18), 15, null),
  (pg_temp.l(19), pg_temp.u(19), 15, '2026-12-01 10:00+08'),
  (pg_temp.l(20), pg_temp.u(20), 18, '2026-12-01 10:00+08');
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited) values
  (pg_temp.u(16), pg_temp.l(161), 3, 0, 15, 18, '2026-12-03 10:00+08', null, true),
  (pg_temp.u(17), pg_temp.l(171), 3, 0, 15, 18, '2026-10-23 10:00+08', '2026-10-23 10:00+08', true),
  (pg_temp.u(19), pg_temp.l(19), 3, 0, 15, 18, '2026-12-20 10:00+08', null, true),
  (pg_temp.u(20), null, 3, 0, 15, 18, '2026-12-03 10:00+08', '2026-12-03 10:00+08', true);
set role authenticated;
select pg_temp.as_user(pg_temp.u(15));
insert into results select 'opens if paid: no earlier spin -> 72h after funding',
  my_spin_opens_if_paid(pg_temp.l(15)) = timestamptz '2026-12-04 10:00+08', my_spin_opens_if_paid(pg_temp.l(15))::text;
insert into results select 'opens if paid: someone else''s loan -> null',
  my_spin_opens_if_paid(pg_temp.l(16)) is null, my_spin_opens_if_paid(pg_temp.l(16))::text;
insert into results select 'opens if paid: a loan that does not exist -> null',
  my_spin_opens_if_paid(pg_temp.l(999)) is null, my_spin_opens_if_paid(pg_temp.l(999))::text;
select pg_temp.as_user(pg_temp.u(16));
insert into results select 'opens if paid: earlier spin opening later -> 72h after that spin, not after funding',
  my_spin_opens_if_paid(pg_temp.l(16)) = timestamptz '2026-12-06 10:00+08', my_spin_opens_if_paid(pg_temp.l(16))::text;
select pg_temp.as_user(pg_temp.u(17));
insert into results select 'opens if paid: earlier spin long ago -> 72h after funding',
  my_spin_opens_if_paid(pg_temp.l(17)) = timestamptz '2026-12-04 10:00+08', my_spin_opens_if_paid(pg_temp.l(17))::text;
select pg_temp.as_user(pg_temp.u(18));
insert into results select 'opens if paid: unfunded loan -> null',
  my_spin_opens_if_paid(pg_temp.l(18)) is null, my_spin_opens_if_paid(pg_temp.l(18))::text;
select pg_temp.as_user(pg_temp.u(19));
insert into results select 'opens if paid: a spin already saved for this same loan is ignored',
  my_spin_opens_if_paid(pg_temp.l(19)) = timestamptz '2026-12-04 10:00+08', my_spin_opens_if_paid(pg_temp.l(19))::text;
select pg_temp.as_user(pg_temp.u(20));
insert into results select 'opens if paid: an earlier spin with no loan still counts (as on the server)',
  my_spin_opens_if_paid(pg_temp.l(20)) = timestamptz '2026-12-06 10:00+08', my_spin_opens_if_paid(pg_temp.l(20))::text;
select pg_temp.as_user(null);
insert into results select 'opens if paid: signed out -> null',
  my_spin_opens_if_paid(pg_temp.l(15)) is null, my_spin_opens_if_paid(pg_temp.l(15))::text;
reset role;
set role anon;
insert into results select 'opens if paid: anon cannot call it',
  not has_function_privilege('anon', 'public.my_spin_opens_if_paid(uuid)', 'execute'), null;
reset role;

-- 57+: apply_loan_progression, the one atomic growth step (edge function, service role)
create or replace function pg_temp.apply(p_loan uuid, p_kind text, p_cs numeric, p_ceiling numeric, p_step numeric, p_drawn numeric, p_wait boolean default false)
returns jsonb language sql as $$ select public.apply_loan_progression(p_loan, p_kind, p_cs, p_ceiling, p_step, p_drawn, p_wait) $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.marks(n int) returns bigint language sql as $$ select count(*) from public.loan_progressions where loan_id = pg_temp.l(n) $$;
create or replace function pg_temp.spins(n int) returns bigint language sql as $$ select count(*) from public.limit_boost_spins where loan_id = pg_temp.l(n) $$;
insert into public.users (id, cs, credit_progression_paused, loan_access_status, created_at)
select pg_temp.u(n), c, false, 'approved', '2026-11-20+07'
from (values (30, 15), (31, 15), (32, 15), (33, 15), (34, 15), (35, 35), (36, 15), (37, 33), (38, 74), (39, 15),
             (40, 15), (41, 15), (42, 15), (43, 15), (44, 15), (45, 15), (46, 15)) v(n, c);
-- Loans are inserted while the limit is what it is now, so limit_when_requested = that limit.
insert into public.loans (id, borrower_user_id, loan_amount, funded_at, refunded_at)
select pg_temp.l(n), pg_temp.u(case when n = 371 then 37 else n end), 15, f, r
from (values
  (30, now() - interval '40 days', null::timestamptz),   -- step
  (31, now() - interval '40 days', null),                -- changed
  (32, now() - interval '10 days', null),                -- spin opens now
  (33, now() - interval '1 hour', null),                 -- spin waits
  (34, now() - interval '10 days', null),                -- spin + bank
  (35, now() - interval '10 days', null),                -- at the ceiling
  (36, now() - interval '10 days', now()),               -- refunded
  (37, now() - interval '10 days', null),                -- fractional ceiling (spin)
  (371, now() - interval '40 days', null),               -- fractional ceiling (step)
  (38, now() - interval '10 days', null),                -- error inside
  (39, now() - interval '10 days', null)                 -- force wait
) v(n, f, r);

-- D1: a step happens once per loan, however many times the follow-up runs
create temp table s1 as select pg_temp.apply(pg_temp.l(30), 'step', 15, 60, 25, null) as r;
create temp table s2 as select pg_temp.apply(pg_temp.l(30), 'step', 25, 60, 35, null) as r;
create temp table s3 as select pg_temp.apply(pg_temp.l(30), 'step', 25, 60, 35, null) as r;
insert into results select 'step: limit_when_requested is 15 on the loan', (select limit_when_requested = 15 from public.loans where id = pg_temp.l(30)), null;
insert into results select 'step: first call applies 15 -> 25 and records it',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 25 from s1) and pg_temp.cs(30) = 25
  and (select kind = 'step' and from_limit = 15 and to_limit = 25 from public.loan_progressions where loan_id = pg_temp.l(30)), (select r::text from s1);
insert into results select 'step: second and third calls say already (15 -> 25), limit stays 25 (D1)',
  (select r->>'status' = 'already' and (r->>'to_limit')::numeric = 25 and r->>'kind' = 'step' from s2)
  and (select r->>'status' = 'already' from s3) and pg_temp.cs(30) = 25 and pg_temp.marks(30) = 1, (select r::text from s3);

-- changed: nothing written
create temp table c1 as select pg_temp.apply(pg_temp.l(31), 'step', 20, 60, 30, null) as r;
insert into results select 'changed: expected 20 but it is 15 -> changed, no marker, limit unchanged',
  (select r->>'status' = 'changed' and (r->>'cs')::numeric = 15 from c1) and pg_temp.marks(31) = 0 and pg_temp.cs(31) = 15, (select r::text from c1);

-- spin opening now
create temp table p1 as select pg_temp.apply(pg_temp.l(32), 'spin', 15, 35, null, 3) as r;
insert into results select 'spin now: applied, row applied, marker, limit 18 — all three together',
  (select r->>'status' = 'applied' and (r->>'spin')::boolean from p1) and pg_temp.cs(32) = 18 and pg_temp.marks(32) = 1
  and (select applied_at is not null and from_limit = 15 and to_limit = 18 and drawn = 3 and not waited from public.limit_boost_spins where loan_id = pg_temp.l(32)),
  (select r::text from p1);

-- spin waiting
create temp table p2 as select pg_temp.apply(pg_temp.l(33), 'spin', 15, 35, null, 3) as r;
insert into results select 'spin waits: row pending until 72h after funding, marker saved, limit unchanged',
  (select r->>'status' = 'waiting' from p2) and pg_temp.cs(33) = 15 and pg_temp.marks(33) = 1
  and (select applied_at is null and waited and to_limit = 18
         and unlocks_at = (select funded_at + interval '72 hours' from public.loans where id = pg_temp.l(33))
       from public.limit_boost_spins where loan_id = pg_temp.l(33)), (select r::text from p2);

-- spin with the Shark bonus banked
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(34));
create temp table b1 as select pg_temp.apply(pg_temp.l(34), 'spin', 15, 35, null, 3) as r;
insert into results select 'bank: +3 drawn +1 bonus = 15 -> 19, bonus on the row, bank used up',
  pg_temp.cs(34) = 19 and (select bonus = 1 from public.limit_boost_spins where loan_id = pg_temp.l(34))
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(34)), (select r::text from b1);
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(34));   -- banked again for a later spin
create temp table b2 as select pg_temp.apply(pg_temp.l(34), 'spin', 19, 35, null, 3) as r;
insert into results select 'bank: second call is already; the new bank row is not touched, limit stays 19',
  (select r->>'status' = 'already' and (r->>'to_limit')::numeric = 19 from b2) and pg_temp.cs(34) = 19
  and exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(34)) and pg_temp.spins(34) = 1, (select r::text from b2);

-- none at the ceiling
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(35));
create temp table n1 as select pg_temp.apply(pg_temp.l(35), 'spin', 35, 35, null, 3) as r;
insert into results select 'at the ceiling: none, marker none, no spin row, bank kept',
  (select r->>'status' = 'none' from n1) and (select kind = 'none' from public.loan_progressions where loan_id = pg_temp.l(35))
  and pg_temp.spins(35) = 0 and pg_temp.cs(35) = 35 and exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(35)), (select r::text from n1);

-- already, after the unlock job closed a waiting spin with no raise: the spin row's numbers win
update public.limit_boost_spins set applied_at = now(), from_limit = 15, to_limit = 15, seen_at = now() where loan_id = pg_temp.l(33);
create temp table p3 as select pg_temp.apply(pg_temp.l(33), 'spin', 15, 35, null, 3) as r;
insert into results select 'already after a $0 close: reports 15 -> 15 (from the spin row), not the 15 -> 18 it was saved with',
  (select r->>'status' = 'already' and (r->>'to_limit')::numeric = 15 from p3) and pg_temp.cs(33) = 15, (select r::text from p3);

-- refunded
create temp table f1 as select pg_temp.apply(pg_temp.l(36), 'spin', 15, 35, null, 3) as r;
insert into results select 'refunded loan: skip, nothing written',
  (select r->>'status' = 'skip' from f1) and pg_temp.marks(36) = 0 and pg_temp.spins(36) = 0 and pg_temp.cs(36) = 15, (select r::text from f1);

-- D8: fractional ceiling
create temp table x1 as select pg_temp.apply(pg_temp.l(37), 'spin', 33, 35.9, null, 5) as r;
insert into results select 'ceiling 35.9 is 35: spin 33 + 5 stops at 35 (a whole number)',
  pg_temp.cs(37) = 35 and (select to_limit = 35 from public.limit_boost_spins where loan_id = pg_temp.l(37)), (select r::text from x1);
update public.users set cs = 25 where id = pg_temp.u(37);
create temp table x2 as select pg_temp.apply(pg_temp.l(371), 'step', 25, 35.9, 35.5, null) as r;
insert into results select 'ceiling 35.9 is 35: a step to 35.5 lands on 35', pg_temp.cs(37) = 35, (select r::text from x2);

-- D2: an error inside leaves nothing behind (the limit write fails after the row, marker and bank)
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(38));
create or replace function pg_temp.boom() returns trigger language plpgsql as $$
begin if new.cs = 78 then raise exception 'test: limit write fails'; end if; return new; end $$;
create trigger test_boom before update on public.users for each row execute function pg_temp.boom();
create temp table e1 (failed boolean);
do $$ begin
  perform public.apply_loan_progression(pg_temp.l(38), 'spin', 74, 140, null, 3, false);
  insert into e1 values (false);
exception when others then insert into e1 values (true);
end $$;
drop trigger test_boom on public.users;
insert into results select 'error inside: the call fails and leaves no marker, no spin row, the bank and the limit as they were (D2)',
  (select failed from e1) and pg_temp.marks(38) = 0 and pg_temp.spins(38) = 0 and pg_temp.cs(38) = 74
  and exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(38)), null;
create temp table e2 as select pg_temp.apply(pg_temp.l(38), 'spin', 74, 140, null, 3) as r;
insert into results select 'error inside: a retry then works once (74 + 3 + 1 = 78)',
  (select r->>'status' = 'applied' from e2) and pg_temp.cs(38) = 78 and pg_temp.spins(38) = 1, (select r::text from e2);

-- force wait (not approved right now)
create temp table w1 as select pg_temp.apply(pg_temp.l(39), 'spin', 15, 35, null, 3, true) as r;
insert into results select 'force wait: saved pending even though 72h have passed, limit unchanged',
  (select r->>'status' = 'waiting' from w1) and pg_temp.cs(39) = 15
  and (select applied_at is null and unlocks_at < now() from public.limit_boost_spins where loan_id = pg_temp.l(39)), (select r::text from w1);

-- bad input is refused, not guessed
create temp table v1 (failed boolean);
do $$ begin
  perform public.apply_loan_progression(pg_temp.l(31), 'step', 15, 60, null, null, false);
  insert into v1 values (false);
exception when others then insert into v1 values (true);
end $$;
insert into results select 'a step without its target is an error, nothing written', (select failed from v1) and pg_temp.marks(31) = 0, null;

-- who may call it
insert into results select 'apply_loan_progression: service role only (not authenticated, not anon)',
  has_function_privilege('service_role', 'public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean)', 'execute'), null;
insert into results select 'loan_progressions: no access for anon or authenticated',
  not has_table_privilege('authenticated', 'public.loan_progressions', 'select')
  and not has_table_privilege('anon', 'public.loan_progressions', 'select'), null;

-- D5: one spacing rule. next_spin_open_at, my_spin_opens_if_paid, the saved unlocks_at, my_next_limit_spin and
-- the unlock job agree. Times sit on Manila daytime so the unlock window is open at each check.
--   a (u40): no earlier spin                              -> funded + 72h      = noon + 48h
--   b (u41): an earlier spin still waiting (noon + 30h)   -> that + 72h        = noon + 102h
--   c (u42): an earlier spin raised the limit at noon-22h -> that + 72h        = noon + 50h
--   d (u43): an earlier spin closed with no raise         -> not counted       = noon + 48h
insert into public.loans (id, borrower_user_id, loan_amount, funded_at) values
  (pg_temp.l(40), pg_temp.u(40), 15, (select noon from clock) - interval '24 hours'),
  (pg_temp.l(41), pg_temp.u(41), 15, (select noon from clock) - interval '24 hours'),
  (pg_temp.l(410), pg_temp.u(41), 15, (select noon from clock) - interval '42 hours'),
  (pg_temp.l(42), pg_temp.u(42), 15, (select noon from clock) - interval '60 hours'),
  (pg_temp.l(420), pg_temp.u(42), 15, (select noon from clock) - interval '5 days'),
  (pg_temp.l(43), pg_temp.u(43), 15, (select noon from clock) - interval '24 hours'),
  (pg_temp.l(430), pg_temp.u(43), 15, (select noon from clock) - interval '5 days');
insert into public.test_ceilings (user_id, ceiling) values (pg_temp.u(40), 35), (pg_temp.u(41), 35), (pg_temp.u(42), 35), (pg_temp.u(43), 35);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited) values
  (pg_temp.u(41), pg_temp.l(410), 3, 0, 15, 18, (select noon from clock) + interval '30 hours', null, true),
  (pg_temp.u(42), pg_temp.l(420), 3, 0, 12, 15, (select noon from clock) - interval '22 hours', (select noon from clock) - interval '22 hours', true),
  (pg_temp.u(43), pg_temp.l(430), 3, 0, 15, 15, (select noon from clock) - interval '22 hours', (select noon from clock) - interval '22 hours', true);
create temp table expect_at (n int, at timestamptz);
insert into expect_at select 40, noon + interval '48 hours' from clock union all select 41, noon + interval '102 hours' from clock
  union all select 42, noon + interval '50 hours' from clock union all select 43, noon + interval '48 hours' from clock;
grant select on expect_at to authenticated;
insert into results select 'spacing ' || e.n || ': next_spin_open_at is the expected time',
  app_private.next_spin_open_at(pg_temp.u(e.n), l.funded_at, l.id) = e.at, app_private.next_spin_open_at(pg_temp.u(e.n), l.funded_at, l.id)::text
  from expect_at e join public.loans l on l.id = pg_temp.l(e.n);
set role authenticated;
select pg_temp.as_user(pg_temp.u(40));
insert into results select 'spacing 40: my_spin_opens_if_paid agrees', my_spin_opens_if_paid(pg_temp.l(40)) = (select at from expect_at where n = 40), null;
select pg_temp.as_user(pg_temp.u(41));
insert into results select 'spacing 41: my_spin_opens_if_paid agrees', my_spin_opens_if_paid(pg_temp.l(41)) = (select at from expect_at where n = 41), null;
select pg_temp.as_user(pg_temp.u(42));
insert into results select 'spacing 42: my_spin_opens_if_paid agrees', my_spin_opens_if_paid(pg_temp.l(42)) = (select at from expect_at where n = 42), null;
select pg_temp.as_user(pg_temp.u(43));
insert into results select 'spacing 43: my_spin_opens_if_paid agrees', my_spin_opens_if_paid(pg_temp.l(43)) = (select at from expect_at where n = 43), null;
reset role;
create temp table sp as select n, pg_temp.apply(pg_temp.l(n), 'spin', pg_temp.cs(n), 35, null, 3) as r from expect_at;
insert into results select 'spacing ' || e.n || ': the saved spin waits until exactly that time',
  (select r->>'status' = 'waiting' from sp where sp.n = e.n)
  and (select unlocks_at = e.at and applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(e.n)), null
  from expect_at e;
-- the earlier waiting spin of b opens on its own time first
create temp table u41 as select app_private.unlock_limit_spins_at((select noon from clock) + interval '30 hours') as done;
insert into results select 'spacing 41: the earlier waiting spin opens at noon + 30h, ours does not',
  (select applied_at is not null from public.limit_boost_spins where loan_id = pg_temp.l(410))
  and (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(41)), null;
set role authenticated;
select pg_temp.as_user(pg_temp.u(40));
insert into results select 'spacing 40: the countdown agrees', (my_next_limit_spin()->>'unlocks_at')::timestamptz = (select at from expect_at where n = 40), my_next_limit_spin()::text;
select pg_temp.as_user(pg_temp.u(41));
insert into results select 'spacing 41: the countdown agrees', (my_next_limit_spin()->>'unlocks_at')::timestamptz = (select at from expect_at where n = 41), my_next_limit_spin()::text;
select pg_temp.as_user(pg_temp.u(42));
insert into results select 'spacing 42: the countdown agrees', (my_next_limit_spin()->>'unlocks_at')::timestamptz = (select at from expect_at where n = 42), my_next_limit_spin()::text;
select pg_temp.as_user(pg_temp.u(43));
insert into results select 'spacing 43: the countdown agrees', (my_next_limit_spin()->>'unlocks_at')::timestamptz = (select at from expect_at where n = 43), my_next_limit_spin()::text;
reset role;
-- the unlock job, in time order: not one minute before, and at the time itself
create or replace function pg_temp.unlock_check(p_n int[], p_at timestamptz) returns void language plpgsql as $$
begin
  perform app_private.unlock_limit_spins_at(p_at - interval '1 minute');
  insert into results select 'spacing ' || n || ': the unlock job leaves it waiting one minute before',
    (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(n)), null from unnest(p_n) n;
  perform app_private.unlock_limit_spins_at(p_at);
  insert into results select 'spacing ' || n || ': the unlock job opens it at that time',
    (select applied_at = p_at from public.limit_boost_spins where loan_id = pg_temp.l(n)), null from unnest(p_n) n;
end $$;
select pg_temp.unlock_check(array[40, 43], (select at from expect_at where n = 40));
select pg_temp.unlock_check(array[42], (select at from expect_at where n = 42));
select pg_temp.unlock_check(array[41], (select at from expect_at where n = 41));

-- D6: asked at 15, an earlier spin opened (18) before funding, then repaid: still judged as a $15-limit loan
insert into public.users (id, cs, credit_progression_paused, loan_access_status, created_at) values (pg_temp.u(47), 15, false, 'approved', '2026-11-20+07');
insert into public.test_ceilings (user_id, ceiling) values (pg_temp.u(47), 35);
insert into public.loans (id, borrower_user_id, loan_amount, funded_at) values (pg_temp.l(470), pg_temp.u(47), 15, (select noon from clock) - interval '20 days');
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited) values
  (pg_temp.u(47), pg_temp.l(470), 3, 0, 15, 18, (select noon from clock) - interval '10 days', null, true);
insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(47), pg_temp.u(47), 15);   -- asked at 15
create temp table d6 as select app_private.unlock_limit_spins_at((select noon from clock)) as done;     -- the spin opens: 18
update public.loans set funded_at = (select noon from clock) - interval '5 days' where id = pg_temp.l(47);  -- funded
update public.loans set repayment_status = 'Paid', repaid_at = now() where id = pg_temp.l(47);            -- repaid
insert into results select 'request at 15, spin opened before funding (18): limit_when_requested stays 15',
  pg_temp.cs(47) = 18 and (select limit_when_requested = 15 from public.loans where id = pg_temp.l(47)), null;
create temp table d6b as select pg_temp.apply(pg_temp.l(47), 'spin', 18, 35, null, 3) as r;
insert into results select 'request at 15: the loan earns its spin, 18 -> 21 (D6)',
  (select r->>'status' in ('applied', 'waiting') and (r->>'to_limit')::numeric = 21 from d6b), (select r::text from d6b);

-- admin: pause / unpause growth
insert into public.test_admins (user_id) values (pg_temp.u(45));
update public.users set credit_progression_paused = true where id = pg_temp.u(46);
set role authenticated;
select pg_temp.as_user(pg_temp.u(44));   -- not an admin
create temp table a1 (failed boolean);
grant all on a1 to authenticated;
do $$ begin
  perform public.admin_set_progression_paused(pg_temp.u(46), false, 'try');
  insert into a1 values (false);
exception when insufficient_privilege then insert into a1 values (true);
end $$;
reset role;
create temp table a1_state as select credit_progression_paused as paused from public.users where id = pg_temp.u(46);
set role authenticated;
select pg_temp.as_user(pg_temp.u(45));   -- an admin
create temp table a2 as select public.admin_set_progression_paused(pg_temp.u(46), false, ' refund sorted ') as r;
reset role;
insert into results select 'admin_set_progression_paused: refused for a non-admin', (select failed from a1)
  and (select paused from a1_state) is true, null;
insert into results select 'admin_set_progression_paused: an admin unpauses, and it is audit-logged',
  (select credit_progression_paused from public.users where id = pg_temp.u(46)) is false
  and exists (select 1 from public.admin_audit_logs where target_user_id = pg_temp.u(46) and actor_user_id = pg_temp.u(45)
              and action = 'credit_progression_paused_set' and metadata->>'paused' = 'false' and metadata->>'note' = 'refund sorted'),
  (select r::text from a2);
insert into results select 'admin_set_progression_paused: not callable by anon',
  not has_function_privilege('anon', 'public.admin_set_progression_paused(uuid, boolean, text)', 'execute'), null;

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins for the Supabase pieces the migration depends on.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema public to anon, authenticated;
create table public.users (
  id uuid primary key, cs integer, credit_progression_paused boolean, loan_access_status text,
  created_at timestamptz not null default now());
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid references public.users(id), loan_amount numeric,
  credit_limit_at_repayment numeric, repayment_status text, funded_at timestamptz, repaid_at timestamptz,
  due_date timestamptz, refunded_at timestamptz);
create table public.limit_boost_spins (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  loan_id uuid references public.loans(id) on delete set null, drawn numeric not null, from_limit numeric not null,
  to_limit numeric not null, created_at timestamptz not null default now(), seen_at timestamptz,
  unlocks_at timestamptz not null default now(), applied_at timestamptz default now(), waited boolean not null default false,
  bonus numeric not null default 0);
create unique index limit_boost_spins_loan_uniq on public.limit_boost_spins (loan_id) where loan_id is not null;
create table public.admin_audit_logs (
  actor_user_id uuid, action text, target_table text, target_user_id uuid, metadata jsonb, created_at timestamptz default now());
create table public.limit_spin_bonus_bank (
  user_id uuid primary key references public.users(id) on delete cascade, banked_at timestamptz not null default now());
-- The real private.current_user_is_admin reads the admin role; here it is one table.
create schema if not exists private;
create table public.test_admins (user_id uuid primary key);
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.test_admins a where a.user_id = auth.uid()) $$;
grant usage on schema private to authenticated;
grant execute on function private.current_user_is_admin() to authenticated;
-- The real app_private.limit_ceiling reads income answers, proof and team overrides; here it is one table.
create table public.test_ceilings (user_id uuid primary key, ceiling numeric);
create or replace function app_private.limit_ceiling(p_user uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('ceiling', (select c.ceiling from public.test_ceilings c where c.user_id = p_user), 'source', 'test') $$;
-- The real one returns the start of the loan's second half; here: halfway between funding and the due date.
create or replace function app_private.loan_reward_from_at(l public.loans) returns timestamptz language sql stable as $$
  select l.funded_at + (l.due_date - l.funded_at) / 2 $$;
-- A function this migration leaves alone but the tests call, as it is live.
create or replace function public.my_unseen_limit_spin() returns jsonb language sql stable security definer set search_path to '' as $$
  select to_jsonb(s) - 'user_id' from public.limit_boost_spins s
  where s.user_id = auth.uid() and s.applied_at is not null and s.seen_at is null and s.applied_at > now() - interval '14 days'
  order by s.applied_at desc limit 1 $$;
grant execute on function public.my_unseen_limit_spin() to authenticated;
\endif

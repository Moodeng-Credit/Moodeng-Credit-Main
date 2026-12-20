-- Tests for 20261220220000_credit_record.sql (the shared credit record). Run on a throwaway local Postgres
-- with supabase/tests/credit_record.sh:
--   1. this file (stand-ins, the \else block)
--   2. 20261220220000_credit_record.sql TWICE (it must be safe to re-run)
--   3. this file with -v run_tests=1. Expected last line "N/N passed".
-- Everyone here is made up.
--
-- What it proves:
--   A. off (the default): nothing shows, nothing can be shared, every code answers nothing.
--   B. the counts, from the one strict rule: on time, late, not paid, open, overdue; test, refunded and
--      unfunded loans left out; days are calendar days in the loan's own time zone.
--   C. a visitor with no account gets ONLY the allowed fields, and nothing for a turned-off or unknown code.
--   D. sharing: consent, one live link, a new code after turning off, the two switches, who cannot share.
--   E. nobody reads or writes the table directly, and nobody can touch another person's link.
--   F. test mode.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('credit_record', p_value) on conflict (key) do update set value = excluded.value $$;
-- The fixed "now" the counts are checked at: 20 December 2026, noon in Manila.
create or replace function pg_temp.t0() returns timestamptz language sql immutable as $$ select timestamptz '2026-12-20 12:00+08' $$;

-- A person. p_kyc: 'Approved' = a passed ID check with this name; null = no ID check on file.
create or replace function pg_temp.person(n int, p_first text, p_last text, p_test boolean default false, p_kyc text default 'Approved',
  p_didit text default 'ACTIVE') returns void language plpgsql as $$
begin
  insert into public.users (id, username, display_name, facebook_name, email, is_test, is_didit)
  values (pg_temp.u(n), 'handle' || n, 'Nick' || n, 'Fb ' || n, 'person' || n || '@example.com', p_test, p_didit);
  if p_kyc is not null then
    insert into public.kyc_identities (user_id, session_status, session_created_at, full_name, first_name, last_name)
    values (pg_temp.u(n), p_kyc, now() - interval '100 days', p_first || ' ' || p_last, p_first, p_last);
  end if;
end $$;
-- A funded loan due on p_due (end of that day in p_zone), paid at p_paid (null = not paid).
create or replace function pg_temp.loan(n int, p_due date, p_paid timestamptz default null, p_zone text default 'Asia/Manila',
  p_test boolean default false, p_refunded boolean default false, p_status text default 'Lent') returns void language sql as $$
  insert into public.loans (borrower_user_id, lender_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
    reason, due_date, due_timezone, is_test, refunded_at, funded_at, repaid_at, updated_at)
  values (pg_temp.u(n), pg_temp.u(900), p_status, case when p_paid is null then 'Unpaid' else 'Paid' end, 37, 40.7,
    case when p_paid is null then 0 else 40.7 end, 'rent money for the landlord', p_due::timestamp at time zone 'UTC', p_zone, p_test,
    case when p_refunded then now() end, (p_due - 15)::timestamp at time zone 'Asia/Manila', p_paid, coalesce(p_paid, now())) $$;

-- Call the functions the way the app does: as a visitor (anon) or as a signed-in person (authenticated).
create or replace function pg_temp.by_code(p_code text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', '', false);
  set role anon;
  r := public.credit_record_by_code(p_code);
  reset role;
  return r;
end $$;
create or replace function pg_temp.by_code_signed_in(n int, p_code text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  set role authenticated;
  r := public.credit_record_by_code(p_code);
  reset role;
  return r;
end $$;
create or replace function pg_temp.mine(n int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  set role authenticated;
  r := public.my_credit_record();
  reset role;
  return r;
end $$;
create or replace function pg_temp.share_on(n int, p_full boolean default false, p_show_job boolean default false, p_job text default null,
  p_version text default '2026-12-20') returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  set role authenticated;
  r := public.credit_record_share_on(p_full, p_show_job, p_job, p_version);
  reset role;
  return r;
end $$;
create or replace function pg_temp.share_set(n int, p_full boolean, p_show_job boolean, p_job text default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  set role authenticated;
  r := public.credit_record_share_set(p_full, p_show_job, p_job);
  reset role;
  return r;
end $$;
create or replace function pg_temp.share_off(n int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  set role authenticated;
  r := public.credit_record_share_off();
  reset role;
  return r;
end $$;
-- True when p_sql, run as p_role (signed in as person n, or nobody), is refused for lack of rights.
create or replace function pg_temp.denied(p_role text, p_sql text, n int default null) returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false);
  execute 'set role ' || quote_ident(p_role);
  begin
    execute p_sql;
  exception when insufficient_privilege then
    reset role;
    return true;
  end;
  reset role;
  return false;
end $$;
create or replace function pg_temp.keys(p jsonb) returns text language sql as $$
  select coalesce(string_agg(k, ',' order by k), '') from jsonb_object_keys(p) k $$;
create or replace function pg_temp.numbers(n int) returns jsonb language sql as $$
  select app_private.credit_record_numbers(pg_temp.u(n), pg_temp.t0()) $$;

-- ════ The people ════════════════════════════════════════════════════════════════════════════════════════
insert into public.users (id, username, is_didit) values (pg_temp.u(900), 'lender900', 'ACTIVE');

-- 1. The sample on the page: six repaid (five on time, one 4 days late), one open, plus loans that must not count.
select pg_temp.person(1, 'Kristine', 'Dela Cruz');
select pg_temp.loan(1, '2026-09-30', '2026-09-30 10:00+08');
select pg_temp.loan(1, '2026-10-15', '2026-10-15 18:00+08');
select pg_temp.loan(1, '2026-10-30', '2026-10-30 23:30+08');           -- half an hour before the end of the due day
select pg_temp.loan(1, '2026-11-15', '2026-11-19 09:00+08');           -- 4 days after the date
select pg_temp.loan(1, '2026-11-30', '2026-11-28 08:00+08');           -- two days early
select pg_temp.loan(1, '2026-12-15', '2026-12-15 12:00+08');
select pg_temp.loan(1, (now() + interval '10 days')::date);            -- open, not due yet
select pg_temp.loan(1, '2026-08-15', '2026-08-25 12:00+08', 'Asia/Manila', true);          -- a test loan, paid late
select pg_temp.loan(1, '2026-08-20', '2026-08-30 12:00+08', 'Asia/Manila', false, true);   -- refunded
select pg_temp.loan(1, '2026-08-25', null, 'Asia/Manila', false, false, 'Requested');      -- asked for, never funded

-- 2. The edges of the strict rule.
select pg_temp.person(2, 'Edge', 'Case');
select pg_temp.loan(2, '2026-11-15', '2026-11-15 23:59:59+08');        -- the last second of the due day: on time
select pg_temp.loan(2, '2026-11-15', '2026-11-16 00:40+08');           -- 40 minutes after: late, 1 day
select pg_temp.loan(2, '2026-11-15', '2026-11-16 23:00+08');           -- inside the old 48-hour grace: still late, 1 day
select pg_temp.loan(2, '2026-11-15', '2026-11-18 01:00+08');           -- inside the old 3-day label: still late, 3 days
select pg_temp.loan(2, '2026-10-01', '2026-11-10 12:00+08');           -- paid after 40 days: late with the real number

-- 3. Overdue now, at the fixed moment (20 Dec): 5 days, exactly 30 days, 31 days (= not paid).
select pg_temp.person(3, 'Owen', 'Overdue');
select pg_temp.loan(3, '2026-10-10', '2026-10-10 09:00+08');
select pg_temp.loan(3, '2026-12-15');
select pg_temp.loan(3, '2026-11-20');
select pg_temp.loan(3, '2026-11-19');
select pg_temp.loan(3, '2026-12-20');                                  -- due today: still open
select pg_temp.loan(3, '2026-12-19');                                  -- due yesterday: 1 day past

-- 4. Before the first repayment.
select pg_temp.person(4, 'Nina', 'New');
select pg_temp.loan(4, (now() + interval '10 days')::date);

-- 5. A test account.
select pg_temp.person(5, 'Tess', 'Tester', true);
select pg_temp.loan(5, '2026-11-15', '2026-11-15 09:00+08');

-- 6. Repaid, but no ID check on file. 7. An ID check that was not approved. 8. ID check switched off later.
select pg_temp.person(6, 'Noel', 'Noid', false, null);
select pg_temp.loan(6, '2026-11-15', '2026-11-15 09:00+08');
select pg_temp.person(7, 'Dee', 'Declined', false, 'Declined');
select pg_temp.loan(7, '2026-11-15', '2026-11-15 09:00+08');
select pg_temp.person(8, 'Ina', 'Inactive', false, 'Approved', 'INACTIVE');
select pg_temp.loan(8, '2026-11-15', '2026-11-15 09:00+08');

-- 9. A loan on Los Angeles time: paid 15 Nov 23:30 there (16 Nov in Manila) is on time.
select pg_temp.person(9, 'Zoe', 'Zone');
select pg_temp.loan(9, '2026-11-15', '2026-11-15 23:30-08', 'America/Los_Angeles');
select pg_temp.loan(9, '2026-11-15', '2026-11-16 00:30-08', 'America/Los_Angeles');

-- 10. A two-payment loan: the first part was paid 3 days after its date, the last part on time.
select pg_temp.person(10, 'Tina', 'Twoparts');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, reason,
  due_date, due_timezone, funded_at, repaid_at, repayment_schedule, repayment_schedule_late_at)
values (pg_temp.u(10), 'Lent', 'Paid', 30, 33, 33, 'two parts', timestamp '2026-11-15' at time zone 'UTC', 'Asia/Manila',
  '2026-10-15 09:00+08', '2026-11-15 10:00+08',
  '[{"due": "2026-11-01", "amount": 16.5}, {"due": "2026-11-15", "amount": 16.5}]'::jsonb, '2026-11-04 10:00+08');

-- 11. An ALL CAPS name on the ID, with a second given name. 12. Someone else with a record (for "not yours").
select pg_temp.person(11, 'MARIA  KRISTINE', 'DELOS SANTOS');
select pg_temp.loan(11, '2026-11-15', '2026-11-15 09:00+08');
select pg_temp.person(12, 'Bea', 'Other');
select pg_temp.loan(12, '2026-11-15', '2026-11-15 09:00+08');
-- 13. Blocked for good after sharing.
select pg_temp.person(13, 'Blake', 'Blocked');
select pg_temp.loan(13, '2026-11-15', '2026-11-15 09:00+08');

-- ════ A. off (the default) ══════════════════════════════════════════════════════════════════════════════
select pg_temp.check('A the switch exists and is off', (select value = 'off' from public.telegram_bot_settings where key = 'credit_record'));
select pg_temp.check('A off: "My record" is not shown', pg_temp.mine(1) = '{"on": false}'::jsonb, pg_temp.mine(1)::text);
select pg_temp.check('A off: sharing is refused and nothing is written',
  pg_temp.share_on(1) = '{"ok": false, "reason": "off"}'::jsonb and (select count(*) = 0 from public.credit_record_shares));
select pg_temp.check('A off: any code answers nothing', pg_temp.by_code('7KQ2-M4XD') is null and pg_temp.by_code(null) is null and pg_temp.by_code('') is null);
select pg_temp.sw('garbage');
select pg_temp.check('A anything unexpected in the switch = off', pg_temp.mine(1) = '{"on": false}'::jsonb and pg_temp.share_on(1)->>'reason' = 'off');

-- ════ B. the counts ═════════════════════════════════════════════════════════════════════════════════════
create temp table n1 as select pg_temp.numbers(1) as j;
select pg_temp.check('B sample: 6 repaid, 5 on time, 1 late, 0 not paid, 1 open, 0 overdue',
  (select j @> '{"loans_repaid": 6, "on_time": 5, "late": 1, "not_paid": 0, "open_now": 1, "overdue_now": 0}'::jsonb from n1), (select j::text from n1));
select pg_temp.check('B sample: the late one says 4 days', (select j->'late_days' = '[4]'::jsonb and j->'overdue_days' = '[]'::jsonb from n1), (select j::text from n1));
select pg_temp.check('B sample: one stamp per repaid loan, oldest first, newest last, with the day it was paid',
  (select j->'stamps' = '[{"kind": "on_time", "day": "2026-09-30"}, {"kind": "on_time", "day": "2026-10-15"}, {"kind": "on_time", "day": "2026-10-30"},
     {"kind": "late", "day": "2026-11-19", "days_late": 4}, {"kind": "on_time", "day": "2026-11-28"}, {"kind": "on_time", "day": "2026-12-15"}]'::jsonb from n1),
  (select (j->'stamps')::text from n1));
select pg_temp.check('B sample: building since the month of the first funded loan that counts (not the test or refunded one)',
  (select j->>'building_since' = '2026-09' from n1), (select j::text from n1));
select pg_temp.check('B a test loan, a refunded loan and an unfunded request are left out',
  (select count(*) = 7 from app_private.credit_record_loans(pg_temp.u(1), pg_temp.t0())),
  (select count(*)::text from app_private.credit_record_loans(pg_temp.u(1), pg_temp.t0())));
select pg_temp.check('B the helper agrees with app_private.is_loan_repaid_on_time for every repaid loan',
  (select count(*) filter (where app_private.is_loan_repaid_on_time(l)) = 5 and count(*) filter (where app_private.is_loan_fully_repaid(l)) = 6
     from public.loans l where l.borrower_user_id = pg_temp.u(1) and l.loan_status = 'Lent'));

create temp table n2 as select pg_temp.numbers(2) as j;
select pg_temp.check('B strict rule: the last second of the due day is on time; 40 minutes later is late',
  (select j @> '{"loans_repaid": 5, "on_time": 1, "late": 4}'::jsonb from n2), (select j::text from n2));
select pg_temp.check('B days late are calendar days after the date, never 0 (00:40 next day = 1; inside the old grace = 1; 3 days; 40 days)',
  (select j->'late_days' = '[40, 1, 1, 3]'::jsonb from n2), (select (j->'late_days')::text from n2));

create temp table n3 as select pg_temp.numbers(3) as j;
select pg_temp.check('B overdue now: 1 to 30 days past the date is "overdue"; more than 30 is "not paid"; due today is still open',
  (select j @> '{"loans_repaid": 1, "on_time": 1, "late": 0, "open_now": 1, "overdue_now": 3, "not_paid": 1}'::jsonb from n3), (select j::text from n3));
select pg_temp.check('B overdue days: most days first (30, 5, 1)', (select j->'overdue_days' = '[30, 5, 1]'::jsonb from n3), (select j::text from n3));
select pg_temp.check('B an overdue loan is not a stamp', (select jsonb_array_length(j->'stamps') = 1 from n3));
-- One day later the 30-day loan becomes "not paid".
select pg_temp.check('B the day after: 30 days becomes 31 = not paid',
  (select j @> '{"overdue_now": 3, "not_paid": 2, "open_now": 0}'::jsonb from (select app_private.credit_record_numbers(pg_temp.u(3), pg_temp.t0() + interval '1 day') j) x));
-- Paid after it counted as "not paid": it becomes late with the real number of days.
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = '2026-12-21 10:00+08'
 where borrower_user_id = pg_temp.u(3) and due_date = timestamp '2026-11-19' at time zone 'UTC';
select pg_temp.check('B paid after 32 days: no longer "not paid", now late with 32 days',
  (select j @> '{"not_paid": 1, "late": 1, "loans_repaid": 2}'::jsonb and j->'late_days' = '[32]'::jsonb
     from (select app_private.credit_record_numbers(pg_temp.u(3), pg_temp.t0() + interval '1 day') j) x));

select pg_temp.check('B nothing repaid yet: zeros, no stamps, one open',
  pg_temp.numbers(4) @> '{"loans_repaid": 0, "on_time": 0, "late": 0, "not_paid": 0, "open_now": 1, "overdue_now": 0, "stamps": [], "late_days": []}'::jsonb,
  pg_temp.numbers(4)::text);
select pg_temp.check('B no loans at all: zeros and no month',
  pg_temp.numbers(900) @> '{"loans_repaid": 0, "open_now": 0, "stamps": []}'::jsonb and pg_temp.numbers(900)->'building_since' = 'null'::jsonb,
  pg_temp.numbers(900)::text);
select pg_temp.check('B the loan''s own time zone decides: 23:30 in Los Angeles on the due day is on time, 00:30 the next day is late by 1',
  pg_temp.numbers(9) @> '{"loans_repaid": 2, "on_time": 1, "late": 1, "late_days": [1]}'::jsonb, pg_temp.numbers(9)::text);
select pg_temp.check('B the stamp day is the day in the loan''s zone (15 Nov and 16 Nov in Los Angeles)',
  pg_temp.numbers(9)->'stamps' = '[{"kind": "on_time", "day": "2026-11-15"}, {"kind": "late", "day": "2026-11-16", "days_late": 1}]'::jsonb,
  (pg_temp.numbers(9)->'stamps')::text);
select pg_temp.check('B two payments: a first part paid 3 days after its date makes the loan late by 3, even with the last part on time',
  pg_temp.numbers(10) @> '{"loans_repaid": 1, "on_time": 0, "late": 1, "late_days": [3]}'::jsonb, pg_temp.numbers(10)::text);

-- ════ C + D. sharing, and what a visitor gets ═══════════════════════════════════════════════════════════
select pg_temp.sw('on');
create temp table m1 as select pg_temp.mine(1) as j;
select pg_temp.check('D on: "My record" carries the numbers, her names, and that she can share',
  (select j @> '{"on": true, "can_share": true, "id_verified": true, "payslip_checked": false, "first_name": "Kristine",
       "name_short": "Kristine D.", "name_full": "Kristine Dela Cruz", "consent_version": "2026-12-20"}'::jsonb
     and j->'why_not' = 'null'::jsonb and j->'share' = 'null'::jsonb and (j->'record'->>'loans_repaid')::int = 6 from m1), (select j::text from m1));
select pg_temp.check('D "My record" has no id, username or amount in it',
  (select j::text !~ '00000000-0000|handle1|Nick1|person1@|40\.7|rent money' from m1), (select j::text from m1));

select pg_temp.check('D before the first repayment: cannot share, and the reason says so',
  pg_temp.mine(4) @> '{"on": true, "can_share": false, "why_not": "no_repayment"}'::jsonb
  and pg_temp.share_on(4) = '{"ok": false, "reason": "no_repayment"}'::jsonb, pg_temp.mine(4)::text);
select pg_temp.check('D no passed ID check (none, declined, or switched off later): cannot share',
  pg_temp.mine(6) @> '{"can_share": false, "why_not": "no_id", "id_verified": false}'::jsonb and pg_temp.mine(6)->'name_short' = 'null'::jsonb
  and pg_temp.share_on(6)->>'reason' = 'no_id' and pg_temp.share_on(7)->>'reason' = 'no_id' and pg_temp.share_on(8)->>'reason' = 'no_id',
  pg_temp.mine(6)::text);
select pg_temp.check('D consent: an older wording of the screen is refused', pg_temp.share_on(1, false, false, null, '2026-01-01')
  = '{"ok": false, "reason": "old_version", "version": "2026-12-20"}'::jsonb and pg_temp.share_on(1, false, false, null, null)->>'reason' = 'old_version');
select pg_temp.check('D a job that is not on the list is refused; "show my job" with no job is refused',
  pg_temp.share_on(1, false, true, 'Acme Outsourcing Inc')->>'reason' = 'job' and pg_temp.share_on(1, false, true, null)->>'reason' = 'job'
  and pg_temp.share_on(1, false, false, 'ceo')->>'reason' = 'job');
select pg_temp.check('D nothing was written by a refused try', (select count(*) = 0 from public.credit_record_shares));

create temp table s1 as select pg_temp.share_on(1) as r;
select pg_temp.check('D sharing on: a link with a code like XXXX-XXXX, both switches off',
  (select r->>'ok' = 'true' and r->'share'->>'code' ~ '^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$'
     and r->'share' @> '{"show_full_name": false, "show_job": false, "job": null}'::jsonb from s1), (select r::text from s1));
select pg_temp.check('D the row keeps when she agreed and which wording she read',
  (select count(*) = 1 and bool_and(consent_at is not null and consent_version = '2026-12-20' and turned_off_at is null and user_id = pg_temp.u(1))
     from public.credit_record_shares));
select pg_temp.check('D sharing on twice gives the same link, not a second one',
  pg_temp.share_on(1)->'share'->>'code' = (select r->'share'->>'code' from s1) and (select count(*) = 1 from public.credit_record_shares));
select pg_temp.check('D "My record" now carries the link', pg_temp.mine(1)->'share'->>'code' = (select r->'share'->>'code' from s1));

-- What a visitor with no account gets.
create temp table v1 as select pg_temp.by_code((select r->'share'->>'code' from s1)) as j;
select pg_temp.check('C a visitor gets the page', (select j is not null from v1));
select pg_temp.check('C ONLY the allowed fields come back',
  (select pg_temp.keys(j) = 'as_of,building_since,code,first_name,id_verified,job,late,late_days,loans_repaid,name,not_paid,on_time,open_now,overdue_days,overdue_now,payslip_checked,shared_on,stamps' from v1),
  (select pg_temp.keys(j) from v1));
select pg_temp.check('C a stamp carries only kind, day and days late',
  (select bool_and(pg_temp.keys(e) in ('day,kind', 'day,days_late,kind')) from v1, jsonb_array_elements(j->'stamps') e));
select pg_temp.check('C the values: first name + last initial, ID verified, no job, the counts',
  (select j @> '{"name": "Kristine D.", "first_name": "Kristine", "id_verified": true, "payslip_checked": false, "job": null,
       "loans_repaid": 6, "on_time": 5, "late": 1, "not_paid": 0, "open_now": 1, "overdue_now": 0, "late_days": [4], "building_since": "2026-09"}'::jsonb from v1),
  (select j::text from v1));
select pg_temp.check('C the code comes back as XXXX-XXXX and the two dates are days',
  (select j->>'code' = (select r->'share'->>'code' from s1) and j->>'shared_on' ~ '^\d{4}-\d{2}-\d{2}$' and j->>'as_of' ~ '^\d{4}-\d{2}-\d{2}$' from v1));
select pg_temp.check('C no user id, username, display name, email, amount, reason, lender or last name anywhere in the answer',
  (select j::text !~* '00000000-0000|handle|Nick1|Fb 1|@example|40\.7|37|rent|landlord|lender|Dela|Cruz' from v1), (select j::text from v1));
select pg_temp.check('C the code works typed without the dash, in small letters, or with spaces',
  pg_temp.by_code(lower(replace((select r->'share'->>'code' from s1), '-', ''))) = (select j from v1)
  and pg_temp.by_code(' ' || replace((select r->'share'->>'code' from s1), '-', ' ') || ' ') = (select j from v1));
select pg_temp.check('C a signed-in visitor (someone else) gets the same page and nothing more',
  pg_temp.by_code_signed_in(12, (select r->'share'->>'code' from s1)) = (select j from v1));
select pg_temp.check('C an unknown code, a wrong shape and odd input answer nothing',
  pg_temp.by_code('ZZZZ-ZZZZ') is null and pg_temp.by_code('7KQ2') is null and pg_temp.by_code('7KQ2-M4XD-7KQ2') is null
  and pg_temp.by_code('0O1I-0O1I') is null and pg_temp.by_code(''' or 1=1 --') is null and pg_temp.by_code('%') is null
  and pg_temp.by_code(pg_temp.u(1)::text) is null and pg_temp.by_code('handle1') is null);

-- The two switches.
create temp table s2 as select pg_temp.share_set(1, true, true, 'va') as r;
select pg_temp.check('D both switches on: full name and the job show', (select r->>'ok' = 'true' from s2)
  and pg_temp.by_code((select r->'share'->>'code' from s1)) @> '{"name": "Kristine Dela Cruz", "first_name": "Kristine", "job": "Virtual assistant"}'::jsonb,
  pg_temp.by_code((select r->'share'->>'code' from s1))::text);
select pg_temp.check('D the code did not change when a switch changed', (select r->'share'->>'code' from s2) = (select r->'share'->>'code' from s1));
select pg_temp.check('D job off again: the job is gone from the page, the pick is kept for her',
  pg_temp.share_set(1, false, false, null)->'share' @> '{"show_job": false, "job": "va", "show_full_name": false}'::jsonb
  and pg_temp.by_code((select r->'share'->>'code' from s1)) @> '{"name": "Kristine D.", "job": null}'::jsonb);
select pg_temp.check('D a job off the list is refused on a live link and changes nothing',
  pg_temp.share_set(1, false, true, 'My Employer Name')->>'reason' = 'job'
  and (select job = 'va' and not show_job from public.credit_record_shares where user_id = pg_temp.u(1) and turned_off_at is null));
select pg_temp.check('D every job on the list has its words',
  (select bool_and(app_private.credit_record_job_label(k) is not null) from unnest(array['va', 'call_center', 'bpo', 'freelancer', 'employee']) k)
  and app_private.credit_record_job_label('other') is null);

-- A late payment after sharing: the page shows it. The link stays on while a loan is overdue.
select pg_temp.loan(1, '2026-12-01', '2026-12-03 09:00+08');
select pg_temp.loan(1, (now() - interval '5 days')::date);
select pg_temp.check('C late is never hidden: a new late payment and an overdue loan show on the live link',
  pg_temp.by_code((select r->'share'->>'code' from s1)) @> '{"loans_repaid": 7, "on_time": 5, "late": 2, "overdue_now": 1, "late_days": [4, 2]}'::jsonb
  and jsonb_array_length(pg_temp.by_code((select r->'share'->>'code' from s1))->'overdue_days') = 1,
  pg_temp.by_code((select r->'share'->>'code' from s1))::text);

-- A name in capitals on the ID.
create temp table s11 as select pg_temp.share_on(11, true) as r;
select pg_temp.check('C a name in capitals on the ID is shown in normal case, spaces tidied',
  pg_temp.by_code((select r->'share'->>'code' from s11)) @> '{"name": "Maria Kristine Delos Santos", "first_name": "Maria Kristine"}'::jsonb
  and pg_temp.mine(11)->>'name_short' = 'Maria Kristine D.', pg_temp.by_code((select r->'share'->>'code' from s11))::text);

-- ════ E. nobody else, and nothing directly ══════════════════════════════════════════════════════════════
create temp table s12 as select pg_temp.share_on(12) as r;
select pg_temp.check('E two people, two different codes', (select r->'share'->>'code' from s12) <> (select r->'share'->>'code' from s1));
select pg_temp.check('E someone else''s "My record" never carries my link or my numbers',
  pg_temp.mine(12)->'share'->>'code' = (select r->'share'->>'code' from s12) and pg_temp.mine(12)->>'name_short' = 'Bea O.'
  and (pg_temp.mine(12)->'record'->>'loans_repaid')::int = 1);
select pg_temp.check('E a visitor cannot read, add to, change or empty the table',
  pg_temp.denied('anon', 'select * from public.credit_record_shares')
  and pg_temp.denied('anon', 'insert into public.credit_record_shares (user_id, code, consent_version) values (''00000000-0000-0000-0000-000000000004'', ''AAAAAAAA'', ''x'')')
  and pg_temp.denied('anon', 'update public.credit_record_shares set turned_off_at = now()')
  and pg_temp.denied('anon', 'delete from public.credit_record_shares'));
select pg_temp.check('E a signed-in person cannot read, add to, change or empty the table either',
  pg_temp.denied('authenticated', 'select * from public.credit_record_shares', 12)
  and pg_temp.denied('authenticated', 'insert into public.credit_record_shares (user_id, code, consent_version) values (''00000000-0000-0000-0000-000000000012'', ''AAAAAAAA'', ''x'')', 12)
  and pg_temp.denied('authenticated', 'update public.credit_record_shares set show_full_name = true', 12)
  and pg_temp.denied('authenticated', 'delete from public.credit_record_shares', 12));
select pg_temp.check('E a visitor cannot call "My record" or the sharing functions',
  pg_temp.denied('anon', 'select public.my_credit_record()')
  and pg_temp.denied('anon', 'select public.credit_record_share_on(true, false, null, ''2026-12-20'')')
  and pg_temp.denied('anon', 'select public.credit_record_share_set(true, false, null)')
  and pg_temp.denied('anon', 'select public.credit_record_share_off()'));
select pg_temp.check('E the helpers behind them cannot be called from outside (not even signed in)',
  pg_temp.denied('authenticated', 'select app_private.credit_record_numbers(''00000000-0000-0000-0000-000000000001'')', 12)
  and pg_temp.denied('authenticated', 'select * from app_private.credit_record_loans(''00000000-0000-0000-0000-000000000001'')', 12)
  and pg_temp.denied('anon', 'select * from app_private.credit_record_person(''00000000-0000-0000-0000-000000000001'')')
  and not has_function_privilege('authenticated', 'app_private.credit_record_numbers(uuid, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'app_private.credit_record_person(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.credit_record_new_code()', 'execute'));
select pg_temp.check('E rights: visitors may call only the page function',
  has_function_privilege('anon', 'public.credit_record_by_code(text)', 'execute')
  and has_function_privilege('authenticated', 'public.credit_record_by_code(text)', 'execute')
  and not has_function_privilege('anon', 'public.my_credit_record()', 'execute')
  and has_function_privilege('authenticated', 'public.my_credit_record()', 'execute')
  and not has_table_privilege('anon', 'public.credit_record_shares', 'select')
  and not has_table_privilege('authenticated', 'public.credit_record_shares', 'select, insert, update, delete')
  and (select relrowsecurity from pg_class where oid = 'public.credit_record_shares'::regclass)
  and (select count(*) = 0 from pg_policies where schemaname = 'public' and tablename = 'credit_record_shares'));

-- Someone else turning "their" link off, or changing switches, never touches mine.
create temp table e1 as select pg_temp.share_off(12) as r;
select pg_temp.check('E another person turning their link off leaves mine on',
  pg_temp.by_code((select r->'share'->>'code' from s1)) is not null and pg_temp.by_code((select r->'share'->>'code' from s12)) is null);
select pg_temp.check('E with no live link, changing switches makes nothing', pg_temp.share_set(12, true, false, null) = '{"ok": false, "reason": "no_link"}'::jsonb
  and (select count(*) = 1 from public.credit_record_shares where user_id = pg_temp.u(12)));

-- Turning off, and sharing again.
create temp table off1 as select pg_temp.share_off(1) as r;
select pg_temp.check('C a turned-off link answers nothing, exactly like an unknown code',
  pg_temp.by_code((select r->'share'->>'code' from s1)) is null
  and pg_temp.by_code((select r->'share'->>'code' from s1)) is not distinct from pg_temp.by_code('ZZZZ-ZZZZ')
  and pg_temp.by_code_signed_in(1, (select r->'share'->>'code' from s1)) is null);
select pg_temp.check('D turned off: the row stays with the time, and "My record" has no link', (select r = '{"ok": true}'::jsonb from off1)
  and (select turned_off_at is not null from public.credit_record_shares where user_id = pg_temp.u(1)) and pg_temp.mine(1)->'share' = 'null'::jsonb);
select pg_temp.check('D turning off twice is fine', pg_temp.share_off(1) = '{"ok": true}'::jsonb);
create temp table s3 as select pg_temp.share_on(1, false, true, 'call_center') as r;
select pg_temp.check('D sharing again gives a NEW code; the old link stays dead',
  (select r->>'ok' = 'true' and r->'share'->>'code' <> (select r->'share'->>'code' from s1) from s3)
  and pg_temp.by_code((select r->'share'->>'code' from s1)) is null
  and pg_temp.by_code((select r->'share'->>'code' from s3)) @> '{"job": "Call center agent", "name": "Kristine D."}'::jsonb);
select pg_temp.check('D at most one live link per person', (select count(*) filter (where turned_off_at is null) = 1 and count(*) = 2
  from public.credit_record_shares where user_id = pg_temp.u(1)));

-- The switch going off takes every page down; back on, live links work again.
select pg_temp.sw('off');
select pg_temp.check('A switch off with live links: every page is gone, she can still turn hers off',
  pg_temp.by_code((select r->'share'->>'code' from s3)) is null and pg_temp.by_code((select r->'share'->>'code' from s11)) is null
  and pg_temp.share_set(1, true, false, null)->>'reason' = 'off' and pg_temp.share_off(11) = '{"ok": true}'::jsonb);
select pg_temp.sw('on');
select pg_temp.check('A switch on again: a live link works, the one she turned off meanwhile does not',
  pg_temp.by_code((select r->'share'->>'code' from s3)) is not null and pg_temp.by_code((select r->'share'->>'code' from s11)) is null);

-- An ID check that no longer stands, and a person blocked for good: the page is gone.
create temp table s13 as select pg_temp.share_on(13) as r;
select pg_temp.check('C (set-up) the link works before the block', pg_temp.by_code((select r->'share'->>'code' from s13)) is not null);
update public.users set blocked_for_good_at = now() where id = pg_temp.u(13);
select pg_temp.check('C blocked for good: the page answers nothing', pg_temp.by_code((select r->'share'->>'code' from s13)) is null);
update public.users set blocked_for_good_at = null, is_didit = 'INACTIVE' where id = pg_temp.u(13);
select pg_temp.check('C ID check no longer active: the page answers nothing', pg_temp.by_code((select r->'share'->>'code' from s13)) is null);

-- Too many links in a day.
do $$ begin
  for i in 1..12 loop
    perform pg_temp.share_off(1);
    perform pg_temp.share_on(1);
  end loop;
end $$;
select pg_temp.check('D no more than 10 new links a day', (select count(*) = 10 from public.credit_record_shares where user_id = pg_temp.u(1))
  and pg_temp.share_on(1) = '{"ok": false, "reason": "too_many"}'::jsonb,
  (select count(*)::text from public.credit_record_shares where user_id = pg_temp.u(1)));
select pg_temp.check('D every code made is 8 of the allowed letters and numbers, all different',
  (select bool_and(code ~ '^[2-9A-HJ-NP-Z]{8}$') and count(distinct code) = count(*) from public.credit_record_shares));

-- ════ F. test mode ══════════════════════════════════════════════════════════════════════════════════════
update public.credit_record_shares set created_at = now() - interval '2 days' where user_id = pg_temp.u(1);
create temp table f0 as select pg_temp.share_on(1) as r;
select pg_temp.sw('test');
select pg_temp.check('F test: a normal account sees nothing, cannot share, and its live link is gone',
  pg_temp.mine(1) = '{"on": false}'::jsonb and pg_temp.share_on(1)->>'reason' = 'off' and (select r->>'ok' = 'true' from f0)
  and pg_temp.by_code((select r->'share'->>'code' from f0)) is null);
create temp table f1 as select pg_temp.share_on(5) as r;
select pg_temp.check('F test: a test account sees its record, can share, and its link works',
  pg_temp.mine(5)->>'on' = 'true' and (select r->>'ok' = 'true' from f1) and pg_temp.by_code((select r->'share'->>'code' from f1))->>'name' = 'Tess T.');
select pg_temp.sw('"on"');
select pg_temp.check('F a quoted value in the setting still reads as on', pg_temp.mine(1)->>'on' = 'true');

-- Deleting the account takes the links with it.
delete from public.kyc_identities where user_id = pg_temp.u(5);
delete from public.loans where borrower_user_id = pg_temp.u(5);
delete from public.users where id = pg_temp.u(5);
select pg_temp.check('D a deleted account leaves no link behind',
  (select count(*) = 0 from public.credit_record_shares where user_id = pg_temp.u(5)) and pg_temp.by_code((select r->'share'->>'code' from f1)) is null);

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Stand-ins for the live objects the migration reads (minimal, made up). Like the live database, visitors and
-- signed-in people get NO usage on app_private: the public functions must work as security definer.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (
  id uuid primary key, username text, display_name text, facebook_name text, email text,
  is_test boolean not null default false, is_didit text, is_world_id text, blocked_for_good_at timestamptz,
  created_at timestamptz not null default now());
create table public.kyc_identities (
  session_id uuid primary key default gen_random_uuid(), user_id uuid references public.users (id) on delete set null,
  session_status text, session_created_at timestamptz, fetched_at timestamptz not null default now(),
  full_name text, first_name text, last_name text);
create table public.telegram_bot_settings (key text primary key, value text, description text, updated_at timestamptz not null default now());
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid, lender_user_id uuid, loan_status text, repayment_status text,
  loan_amount numeric, total_repayment_amount numeric, repaid_amount numeric, reason text, due_date timestamptz, due_timezone text,
  is_test boolean not null default false, refunded_at timestamptz, funded_at timestamptz, repaid_at timestamptz,
  repayment_schedule jsonb, repayment_schedule_late_at timestamptz, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
-- Wider than live on purpose (every loan readable, no row rules): the record must stay safe even so.
grant select on public.loans to anon, authenticated;

-- The loan rules, copied from the live definitions (pg_get_functiondef on 2026-12-20).
create or replace function app_private.is_usable_timezone(p_zone text) returns boolean language plpgsql stable set search_path to '' as $$
begin
  if p_zone is null
     or p_zone ~* '^(utc|gmt|etc/|zulu|universal|uct|posix|right/|factory|localtime|systemv/)'
     or p_zone !~ '^[A-Za-z]+/[A-Za-z0-9_+\-/]+$' then
    return false;
  end if;
  perform now() at time zone p_zone;
  return true;
exception when others then
  return false;
end $$;
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql stable set search_path to '' as $$
  select (p_day + 1)::timestamp
    at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end) $$;
create or replace function app_private.loan_next_part_due_at(p_loan public.loans, p_repaid numeric) returns timestamptz
language plpgsql stable set search_path to '' as $$
declare part jsonb; cumulative numeric := 0;
begin
  if p_loan.repayment_schedule is null or jsonb_typeof(p_loan.repayment_schedule) <> 'array' then return null; end if;
  for part in select value from jsonb_array_elements(p_loan.repayment_schedule) loop
    cumulative := cumulative + coalesce((part ->> 'amount')::numeric, 0);
    if coalesce(p_repaid, 0) + 0.005 < cumulative then
      return app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone);
    end if;
  end loop;
  return null;
exception when others then return null;
end $$;
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable set search_path to '' as $$
  select coalesce(app_private.loan_next_part_due_at(p_loan, p_loan.repaid_amount),
    app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone)) $$;
create or replace function app_private.is_loan_fully_repaid(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select p_loan.repayment_status::text = 'Paid'
    and p_loan.refunded_at is null
    and not coalesce(p_loan.is_test, false)
    and case
          when coalesce(p_loan.total_repayment_amount, 0) > 0 then coalesce(p_loan.repaid_amount, 0) >= p_loan.total_repayment_amount
          else coalesce(p_loan.repaid_amount, 0) > 0
        end $$;
create or replace function app_private.is_loan_repaid_on_time(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select app_private.is_loan_fully_repaid(p_loan)
    and p_loan.repayment_schedule_late_at is null
    and coalesce(p_loan.repaid_at, p_loan.updated_at) < app_private.loan_past_due_at(p_loan) $$;
\endif

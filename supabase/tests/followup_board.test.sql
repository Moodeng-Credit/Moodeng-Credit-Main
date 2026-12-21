-- Checks for migration 20261220030000_followup_board.sql (the /follow-up page). Throwaway database only.
--
--   createdb followup
--   psql -d followup -f supabase/tests/followup_board.test.sql                          -- stand-ins
--   psql -d followup -f supabase/migrations/20261220030000_followup_board.sql
--   psql -d followup -f supabase/migrations/20261220030000_followup_board.sql           -- again
--   psql -d followup -v run_tests=1 -f supabase/tests/followup_board.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, 6391700000xx numbers).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.person(n int, p_name text, p_wa text default null, p_test boolean default false,
  p_market text default null) returns void language sql as $$
  insert into public.users (id, username, display_name, facebook_name, whatsapp_number, whatsapp_verified_at, email, wallet_address, is_test, market)
  values (pg_temp.u(n), 'user' || n, p_name, p_name, p_wa, case when p_wa is not null then now() end,
    'user' || n || '@example.com', '0xabc' || n, p_test, p_market) $$;
-- A funded loan whose deadline is p_in from now, funded p_funded_ago ago.
create or replace function pg_temp.loan(n int, p_in interval, p_total numeric default 16.5, p_repaid numeric default 0,
  p_status text default 'Unpaid', p_test boolean default false, p_funded_ago interval default interval '20 days',
  p_market text default null) returns uuid language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
    due_date, due_timezone, is_test, funded_at, market)
  values (pg_temp.u(n), 'Lent', p_status, 15, p_total, p_repaid, now() + p_in, 'Asia/Manila', p_test, now() - p_funded_ago, p_market)
  returning id $$;
-- A loan repaid at p_repaid_at with deadline p_due.
create or replace function pg_temp.paid(n int, p_due timestamptz, p_repaid_at timestamptz) returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
    due_date, due_timezone, funded_at, repaid_at)
  values (pg_temp.u(n), 'Lent', 'Paid', 15, 16.5, 16.5, p_due, 'Asia/Manila', p_due - interval '30 days', p_repaid_at) $$;
create or replace function pg_temp.names(p jsonb) returns text language sql as $$
  select coalesce(string_agg(e->>'full_name', ',' order by e->>'full_name'), '') from jsonb_array_elements(p) e $$;
create or replace function pg_temp.board(n int) returns jsonb language sql as $$
  select app_private.followup_board_for(pg_temp.u(n)) $$;

-- The helper (1), someone with no row (2), an admin (90).
select pg_temp.person(1, 'Helper Hana', '639170000001');
select pg_temp.person(2, 'Nobody Special', '639170000002');
select pg_temp.person(90, 'Team Admin');
insert into public.admins (user_id) values (pg_temp.u(90));
select pg_temp.check('the migration adds no helper rows', (select count(*) = 0 from app_private.followup_helpers));
insert into app_private.followup_helpers (user_id, since, note)
values (pg_temp.u(1), (date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month') at time zone 'Asia/Manila', 'test');

-- Borrowers.
select pg_temp.person(11, 'Ana Late', '+63 917 000 0011');        select pg_temp.loan(11, - interval '3 days');
select pg_temp.person(12, 'Ben Later', null);                     select pg_temp.loan(12, - interval '8 days', 22, 5, 'Partial');
select pg_temp.person(13, 'Cora Soon', '639170000013');           select pg_temp.loan(13, interval '2 days');
select pg_temp.person(14, 'Dan Far', '639170000014');             select pg_temp.loan(14, interval '15 days');
select pg_temp.person(15, 'Eva Paid', '639170000015');            select pg_temp.loan(15, - interval '2 days', 16.5, 16.5, 'Paid');
select pg_temp.person(16, 'Fe Testloan', '639170000016');         select pg_temp.loan(16, - interval '2 days', 16.5, 0, 'Unpaid', true);
select pg_temp.person(17, 'Gil Testuser', '639170000017', true);  select pg_temp.loan(17, - interval '2 days');
select pg_temp.person(18, 'Ida Indonesia', '628170000018', false, 'ID'); select pg_temp.loan(18, - interval '2 days', 16.5, 0, 'Unpaid', false, interval '20 days', 'ID');
select pg_temp.person(19, 'Jo New', '639170000019');              select pg_temp.loan(19, interval '28 days', 16.5, 0, 'Unpaid', false, interval '1 day');
select pg_temp.person(20, 'Kit Cashed', '639170000020');          select pg_temp.loan(20, interval '28 days', 16.5, 0, 'Unpaid', false, interval '2 days');
insert into public.withdrawals (borrower_user_id, amount, created_at) values (pg_temp.u(20), 15, now() - interval '1 day');
select pg_temp.person(21, 'Lia Oldcash', '639170000021');         select pg_temp.loan(21, interval '25 days', 16.5, 0, 'Unpaid', false, interval '3 days');
insert into public.withdrawals (borrower_user_id, amount, created_at) values (pg_temp.u(21), 15, now() - interval '10 days');
select pg_temp.person(22, 'Max Soonnew', '639170000022');         select pg_temp.loan(22, interval '5 days', 16.5, 0, 'Unpaid', false, interval '3 days');
select pg_temp.person(23, 'Ned Refunded', '639170000023');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, due_timezone, funded_at, refunded_at)
values (pg_temp.u(23), 'Lent', 'Unpaid', 15, 16.5, 0, now() - interval '5 days', 'Asia/Manila', now() - interval '35 days', now());
-- The helper's own loans (late and new): never on her board.
select pg_temp.loan(1, - interval '4 days');
select pg_temp.loan(1, interval '28 days', 16.5, 0, 'Unpaid', false, interval '1 day');

-- Repaid loans for "done": this month 2 on time + 1 late; last month 1 on time + 2 late; older ones not counted.
create temp table m as select (date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila') as this_start;
grant select on m to authenticated, anon;
select pg_temp.person(31, 'Paid One', '639170000031');
select pg_temp.paid(31, (select this_start from m) + interval '3 days', (select this_start from m) + interval '1 hour');
select pg_temp.paid(31, (select this_start from m) + interval '3 days', (select this_start from m) + interval '2 hours');
-- Paid off 20 days early: never on her lists, so not counted.
select pg_temp.paid(31, (select this_start from m) + interval '20 days', (select this_start from m) + interval '4 hours');
select pg_temp.paid(31, (select this_start from m) - interval '2 days', (select this_start from m) + interval '3 hours');
select pg_temp.paid(31, (select this_start from m) - interval '10 days', (select this_start from m) - interval '15 days');
select pg_temp.paid(31, (select this_start from m) - interval '20 days', (select this_start from m) - interval '5 days');
select pg_temp.paid(31, (select this_start from m) - interval '20 days', (select this_start from m) - interval '4 days');
select pg_temp.paid(31, (select this_start from m) - interval '50 days', (select this_start from m) - interval '45 days');
-- Repaid by the helper herself: not counted.
select pg_temp.paid(1, (select this_start from m) + interval '10 days', (select this_start from m) + interval '1 hour');

create temp table b as select pg_temp.board(1) as j;
grant select on b to authenticated, anon;

select pg_temp.check('overdue: the late borrowers only',
  (select pg_temp.names(j->'overdue') = 'Ana Late,Ben Later' from b), (select (j->'overdue')::text from b));
select pg_temp.check('overdue: most days late first',
  (select j->'overdue'->0->>'full_name' = 'Ben Later' and (j->'overdue'->0->>'days_late')::int >= 7 from b), (select (j->'overdue')::text from b));
select pg_temp.check('overdue: owed is what is left (22 - 5 = 17)',
  (select (e->>'owed')::numeric = 17 from b, jsonb_array_elements(j->'overdue') e where e->>'full_name' = 'Ben Later'));
select pg_temp.check('WhatsApp comes back as digits only, null when missing',
  (select bool_and(case e->>'full_name' when 'Ana Late' then e->>'whatsapp' = '639170000011' else e->'whatsapp' = 'null'::jsonb end)
   from b, jsonb_array_elements(j->'overdue') e));
select pg_temp.check('due soon: next 10 days only, soonest first',
  (select pg_temp.names(j->'due_soon') = 'Cora Soon,Max Soonnew' and j->'due_soon'->0->>'full_name' = 'Cora Soon' from b),
  (select (j->'due_soon')::text from b));
select pg_temp.check('new: funded in the last 14 days and not cashed out (a cash-out before the funding does not count)',
  (select pg_temp.names(j->'new_funded') = 'Jo New,Lia Oldcash,Max Soonnew' and j->'new_funded'->0->>'full_name' = 'Jo New' from b),
  (select (j->'new_funded')::text from b));
select pg_temp.check('new: amount, funded_date, days_left',
  (select (e->>'amount')::numeric = 15 and e->>'funded_date' ~ '^\d{4}-\d{2}-\d{2}$' and (e->>'days_left')::int between 26 and 29
   from b, jsonb_array_elements(j->'new_funded') e where e->>'full_name' = 'Jo New'));
select pg_temp.check('own loans are never on her board',
  (select not exists (select 1 from jsonb_array_elements((j->'overdue') || (j->'due_soon') || (j->'new_funded')) e where e->>'full_name' = 'Helper Hana') from b));
select pg_temp.check('a Paid, test, test-user, Indonesia or refunded loan is in none of the lists',
  (select not exists (select 1 from jsonb_array_elements((j->'overdue') || (j->'due_soon') || (j->'new_funded')) e
    where e->>'full_name' in ('Eva Paid', 'Fe Testloan', 'Gil Testuser', 'Ida Indonesia', 'Ned Refunded', 'Kit Cashed', 'Dan Far')) from b));
select pg_temp.check('only allowed fields (no email, wallet, ids)',
  (select bool_and((select bool_and(k in ('key', 'first_name', 'full_name', 'username', 'facebook_name', 'facebook_url', 'whatsapp',
      'whatsapp_verified', 'due_date', 'days_late', 'days_left', 'funded_date', 'amount', 'owed', 'total_left', 'loans',
      'phone', 'last_contact_at', 'last_channel', 'last_result', 'last_promise_date', 'last_contact_id', 'contacts',
      'tries', 'contacted_today', 'loans_repaid', 'loans_repaid_late', 'borrowed_date', 'borrowed_amount', 'paid_so_far',
      'extensions', 'my_last_note', 'my_last_note_at', 'wrong_number', 'team_note')) from jsonb_object_keys(e) k))
   from b, jsonb_array_elements((j->'overdue') || (j->'due_soon') || (j->'new_funded')) e));
select pg_temp.check('the row key is not the user id',
  (select bool_and(e->>'key' ~ '^[0-9a-f]{32}$' and e->>'key' <> pg_temp.u(11)::text and position('0000-0000' in e->>'key') = 0)
   from b, jsonb_array_elements((j->'overdue') || (j->'due_soon') || (j->'new_funded')) e));
select pg_temp.check('done: this month 2 on time, 1 late',
  (select j->'done'->'this_month' @> '{"on_time": 2, "late": 1}'::jsonb from b), (select (j->'done')::text from b));
select pg_temp.check('done: last month 1 on time, 2 late (older ones and her own not counted)',
  (select j->'done'->'last_month' @> '{"on_time": 1, "late": 2}'::jsonb from b), (select (j->'done')::text from b));

-- Rows close by themselves.
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now()
 where borrower_user_id = pg_temp.u(11);
select pg_temp.check('a late borrower who repays leaves overdue',
  pg_temp.names(pg_temp.board(1)->'overdue') = 'Ben Later', (pg_temp.board(1)->'overdue')::text);
select pg_temp.check('and counts as a late repay this month',
  pg_temp.board(1)->'done'->'this_month' @> '{"on_time": 2, "late": 2}'::jsonb, (pg_temp.board(1)->'done')::text);
insert into public.withdrawals (borrower_user_id, amount, created_at) values (pg_temp.u(19), 15, now());
select pg_temp.check('a new borrower who cashes out leaves new',
  pg_temp.names(pg_temp.board(1)->'new_funded') = 'Lia Oldcash,Max Soonnew', (pg_temp.board(1)->'new_funded')::text);
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now()
 where borrower_user_id = pg_temp.u(22);
select pg_temp.check('a new borrower who repays leaves new and due soon',
  pg_temp.names(pg_temp.board(1)->'new_funded') = 'Lia Oldcash' and pg_temp.names(pg_temp.board(1)->'due_soon') = 'Cora Soon');

-- Max (due in 5 days) repaid on time just now: this month is 3 on time, 2 late.
select pg_temp.check('an early repay counts on time',
  pg_temp.board(1)->'done'->'this_month' @> '{"on_time": 3, "late": 2}'::jsonb, (pg_temp.board(1)->'done')::text);
-- An admin with no row: since = start of last month.
select pg_temp.check('admin with no row: done covers this month and last month',
  pg_temp.board(90)->'done'->'last_month' @> '{"on_time": 1, "late": 2}'::jsonb, (pg_temp.board(90)->'done')::text);
-- A later "since" cuts what counts.
update app_private.followup_helpers set since = (select this_start from m) + interval '90 minutes' where user_id = pg_temp.u(1);
select pg_temp.check('done counts only from her start',
  pg_temp.board(1)->'done' @> '{"this_month": {"on_time": 2, "late": 2}, "last_month": {"on_time": 0, "late": 0}}'::jsonb,
  (pg_temp.board(1)->'done')::text);
select pg_temp.check('null caller gets empty lists', jsonb_array_length(app_private.followup_board_for(null)->'overdue') = 0);

-- The signed-in wrapper.
select pg_temp.as_user(null);
select pg_temp.check('signed out: not allowed', public.my_followup_board() = '{"allowed": false}'::jsonb);
select pg_temp.as_user(2);
select pg_temp.check('no row, not admin: not allowed, nothing else', public.my_followup_board() = '{"allowed": false}'::jsonb);
select pg_temp.as_user(1);
select pg_temp.check('helper: allowed, with the lists',
  (public.my_followup_board()->>'allowed')::boolean and pg_temp.names(public.my_followup_board()->'overdue') = 'Ben Later');
select pg_temp.as_user(90);
select pg_temp.check('admin without a row: allowed (the helper is just another borrower to an admin)',
  (public.my_followup_board()->>'allowed')::boolean and pg_temp.names(public.my_followup_board()->'overdue') = 'Ben Later,Helper Hana',
  (public.my_followup_board()->'overdue')::text);
delete from app_private.followup_helpers where user_id = pg_temp.u(1);
select pg_temp.as_user(1);
select pg_temp.check('row removed: not allowed again', public.my_followup_board() = '{"allowed": false}'::jsonb);

-- Who may call what.
select pg_temp.check('grants: private function and table closed; anon cannot call the wrapper',
  not has_function_privilege('authenticated', 'app_private.followup_board_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.followup_board_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_followup_board()', 'execute')
  and has_function_privilege('authenticated', 'public.my_followup_board()', 'execute')
  and not has_table_privilege('authenticated', 'app_private.followup_helpers', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_helpers', 'insert'));

-- A two-part loan ($84 in two parts, $10 paid): the first part's rest ($30) is what is due, $74 is left in all.
select pg_temp.person(24, 'Ola Twopart', '639170000024');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at, repayment_schedule)
values (pg_temp.u(24), 'Lent', 'Partial', 80, 84, 10, now() + interval '3 days', 'Asia/Manila', now() - interval '20 days',
  jsonb_build_array(jsonb_build_object('due', (now() + interval '3 days')::date, 'amount', 40),
                    jsonb_build_object('due', (now() + interval '30 days')::date, 'amount', 44)));
select pg_temp.check('two-part loan: owed is the part due, total_left is the whole balance',
  (select (e->>'owed')::numeric = 30 and (e->>'total_left')::numeric = 74
     from jsonb_array_elements(pg_temp.board(1)->'due_soon') e where e->>'full_name' = 'Ola Twopart'),
  (select e::text from jsonb_array_elements(pg_temp.board(1)->'due_soon') e where e->>'full_name' = 'Ola Twopart'));
select pg_temp.check('single-payment loan: owed equals total_left',
  (select (e->>'owed')::numeric = (e->>'total_left')::numeric
     from jsonb_array_elements(pg_temp.board(1)->'due_soon') e where e->>'full_name' = 'Cora Soon'));

-- Second-check cases.
select pg_temp.check('two-part loan with part 1 still ahead sits in due soon with that part''s day',
  (select (e->>'days_left')::int between 2 and 4 from jsonb_array_elements(pg_temp.board(1)->'due_soon') e where e->>'full_name' = 'Ola Twopart'));
select pg_temp.check('a confirmed number is marked confirmed',
  (select (e->>'whatsapp_verified')::boolean from jsonb_array_elements(pg_temp.board(1)->'due_soon') e where e->>'full_name' = 'Cora Soon'));
update public.users set whatsapp_verified_at = null where id = pg_temp.u(13);
select pg_temp.check('a number nobody confirmed is marked not confirmed',
  (select not (e->>'whatsapp_verified')::boolean and e->>'whatsapp' = '639170000013'
     from jsonb_array_elements(pg_temp.board(1)->'due_soon') e where e->>'full_name' = 'Cora Soon'));
-- New: someone who paid part of it back is no longer "not cashed out yet".
update public.loans set repaid_amount = 5, repayment_status = 'Partial' where borrower_user_id = pg_temp.u(21);
select pg_temp.check('a new borrower who paid something back leaves new',
  pg_temp.names(pg_temp.board(1)->'new_funded') = '', (pg_temp.board(1)->'new_funded')::text);
-- Done: a due day moved after it had passed counts as late, even when repaid before the new day.
create temp table d0 as select pg_temp.board(1)->'done'->'this_month' as j;
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at, repaid_at)
values (pg_temp.u(900), pg_temp.u(31), 'Lent', 'Paid', 15, 16.5, 16.5, now() + interval '5 days', 'Asia/Manila',
  now() - interval '40 days', now());
insert into public.loan_extensions (loan_id, previous_due_date, new_due_date, created_at)
values (pg_temp.u(900), now() - interval '6 days', now() + interval '5 days', now() - interval '2 days');
select pg_temp.check('extended after going overdue, then repaid: late',
  ((pg_temp.board(1)->'done'->'this_month'->>'late')::int = (select (j->>'late')::int + 1 from d0)
   and (pg_temp.board(1)->'done'->'this_month'->>'on_time')::int = (select (j->>'on_time')::int from d0))
  or (now() at time zone 'Asia/Manila')::date = date_trunc('month', now() at time zone 'Asia/Manila')::date,
  (pg_temp.board(1)->'done')::text);


-- ===== Contacts, results, attribution and pay. Fresh people; every earlier loan becomes a test loan so the
-- month-wide on-time share only sees the loans below.
update public.loans set is_test = true;
create or replace function pg_temp.raises(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'none'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.key(n int) returns text language sql immutable as $$ select md5(pg_temp.u(n)::text || 'followup') $$;
create or replace function pg_temp.contact(h int, n int, p_list text, p_at timestamptz, p_channel text default 'call') returns bigint
language sql as $$
  insert into app_private.followup_contacts (helper_user_id, borrower_user_id, channel, list, created_at)
  values (pg_temp.u(h), pg_temp.u(n), p_channel, p_list, p_at) returning id $$;
-- A loan with a set due day (timestamptz), funded 30 days before it, repaid at p_repaid_at (null = not repaid).
create or replace function pg_temp.loan_at(n int, p_due timestamptz, p_repaid_at timestamptz, p_total numeric default 16.5) returns void
language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
    due_date, due_timezone, funded_at, repaid_at)
  values (pg_temp.u(n), 'Lent', case when p_repaid_at is null then 'Unpaid' else 'Paid' end, 15, p_total,
    case when p_repaid_at is null then 0 else p_total end, p_due, 'Asia/Manila', p_due - interval '30 days', p_repaid_at) $$;
create or replace function pg_temp.row_of(p_board jsonb, p_name text) returns jsonb language sql as $$
  select e from jsonb_array_elements((p_board->'overdue') || (p_board->'due_soon') || (p_board->'new_funded')) e
  where e->>'full_name' = p_name limit 1 $$;

create temp table t as select
  (date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila') as m0,
  ((date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month') at time zone 'Asia/Manila') as l0;
grant select on t to authenticated, anon;

-- Helper 101 (pay on), helper 102 (all settings 0), borrowers 111+.
select pg_temp.person(101, 'Hana Two', '639170000101');
select pg_temp.person(102, 'Other Helper', '639170000102');
insert into app_private.followup_helpers (user_id, since) values (pg_temp.u(101), (select l0 from t)), (pg_temp.u(102), (select l0 from t));
select pg_temp.person(111, 'Ann Overdue', '639170000111');  select pg_temp.loan(111, - interval '3 days');
select pg_temp.person(112, 'Bea Soon', '639170000112');     select pg_temp.loan(112, interval '4 days');
select pg_temp.person(113, 'Cal Tried', '639170000113');    select pg_temp.loan(113, - interval '6 days');
select pg_temp.person(114, 'Dee Newonly', '639170000114');  select pg_temp.loan(114, interval '28 days', 16.5, 0, 'Unpaid', false, interval '1 day');
select pg_temp.loan(101, - interval '2 days');  -- her own late loan

-- Who may call.
select pg_temp.check('grants: anon cannot call the new functions; authenticated can; contacts table closed',
  not has_function_privilege('anon', 'public.log_followup_contact(text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.save_followup_result(bigint, text, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_followup_board(text)', 'execute')
  and has_function_privilege('authenticated', 'public.log_followup_contact(text, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.save_followup_result(bigint, text, date, text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_credited(uuid, uuid, timestamptz, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_pay_month(uuid, timestamptz, timestamptz, integer)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_open_loans(uuid)', 'execute')
  and not has_table_privilege('authenticated', 'app_private.followup_contacts', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_contacts', 'insert'));
select pg_temp.as_user(2);
select pg_temp.check('a non-helper cannot log a contact (42501)',
  pg_temp.raises(format('select public.log_followup_contact(%L, ''call'', ''overdue'')', pg_temp.key(111))) = '42501');
select pg_temp.as_user(null);
select pg_temp.check('signed out cannot log (42501)',
  pg_temp.raises(format('select public.log_followup_contact(%L, ''call'', ''overdue'')', pg_temp.key(111))) = '42501');

select pg_temp.as_user(101);
select pg_temp.check('a made-up key is refused (P0002)',
  pg_temp.raises('select public.log_followup_contact(''0123456789abcdef0123456789abcdef'', ''call'', ''overdue'')') = 'P0002');
select pg_temp.check('her own key is refused (P0002)',
  pg_temp.raises(format('select public.log_followup_contact(%L, ''call'', ''overdue'')', pg_temp.key(101))) = 'P0002');
select pg_temp.check('a bad channel or list is refused',
  pg_temp.raises(format('select public.log_followup_contact(%L, ''sms'', ''overdue'')', pg_temp.key(111))) = '22023'
  and pg_temp.raises(format('select public.log_followup_contact(%L, ''call'', ''later'')', pg_temp.key(111))) = '22023');

create temp table ids (name text, id bigint);
grant all on ids to authenticated, anon;
insert into ids select 'a1', (public.log_followup_contact(pg_temp.key(111), 'whatsapp', 'overdue')->>'id')::bigint;
insert into ids select 'a2', (public.log_followup_contact(pg_temp.key(111), 'whatsapp', 'overdue')->>'id')::bigint;
insert into ids select 'a3', (public.log_followup_contact(pg_temp.key(111), 'call', 'overdue')->>'id')::bigint;
select pg_temp.check('log returns only an id',
  (select array_agg(k) = array['id'] from jsonb_object_keys(public.log_followup_contact(pg_temp.key(111), 'call', 'overdue')) k));
select pg_temp.check('same channel within 30 minutes = the same contact; another channel = a new one',
  (select id from ids where name = 'a1') = (select id from ids where name = 'a2')
  and (select id from ids where name = 'a3') <> (select id from ids where name = 'a1'));
update app_private.followup_contacts set created_at = now() - interval '31 minutes' where id = (select id from ids where name = 'a1');
insert into ids select 'a4', (public.log_followup_contact(pg_temp.key(111), 'whatsapp', 'overdue')->>'id')::bigint;
select pg_temp.check('after 30 minutes the same channel is a new contact',
  (select id from ids where name = 'a4') <> (select id from ids where name = 'a1'));
select pg_temp.check('a logged contact keeps what the person still owed then',
  (select left_then from app_private.followup_contacts where id = (select id from ids where name = 'a1')) = 16.5);
insert into ids select 'd1', (public.log_followup_contact(pg_temp.key(114), 'call', 'overdue')->>'id')::bigint;
select pg_temp.check('a claimed list the person is not on is stored as the list they are on (New only → new)',
  (select list from app_private.followup_contacts where id = (select id from ids where name = 'd1')) = 'new');
-- Someone on New and on Due soon at once: tapped from the New tab, the contact still counts as soon.
-- (Their loan becomes a test loan right after, so nothing below sees this person.)
select pg_temp.person(115, 'Eli Soonnew', '639170000115');  select pg_temp.loan(115, interval '5 days', 16.5, 0, 'Unpaid', false, interval '3 days');
insert into ids select 'd2', (public.log_followup_contact(pg_temp.key(115), 'call', 'new')->>'id')::bigint;
select pg_temp.check('someone on New and Due soon is stored as soon, whichever tab was tapped',
  (select list from app_private.followup_contacts where id = (select id from ids where name = 'd2')) = 'soon');
delete from app_private.followup_contacts where id = (select id from ids where name = 'd2');
update public.loans set is_test = true where borrower_user_id = pg_temp.u(115);

-- Results.
create temp table sv as select public.save_followup_result((select id from ids where name = 'a4'), 'no_answer', null, '  rang twice  ') as r;
select pg_temp.check('she saves a result on her contact',
  (select r = '{"ok": true}'::jsonb from sv)
  and (select note = 'rang twice' and result = 'no_answer' and result_at is not null from app_private.followup_contacts
       where id = (select id from ids where name = 'a4')));
select pg_temp.check('a bad result and a too long note are refused',
  pg_temp.raises(format('select public.save_followup_result(%s, ''maybe'')', (select id from ids where name = 'a4'))) = '22023'
  and pg_temp.raises(format('select public.save_followup_result(%s, ''talked'', null, %L)', (select id from ids where name = 'a4'), repeat('x', 501))) = '22023');
select pg_temp.check('promise day: yesterday and 61 days ahead are refused',
  pg_temp.raises(format('select public.save_followup_result(%s, ''will_pay'', %L)', (select id from ids where name = 'a4'),
    (now() at time zone 'Asia/Manila')::date - 1)) = '22023'
  and pg_temp.raises(format('select public.save_followup_result(%s, ''will_pay'', %L)', (select id from ids where name = 'a4'),
    (now() at time zone 'Asia/Manila')::date + 61)) = '22023');
select public.save_followup_result((select id from ids where name = 'a4'), 'will_pay', (now() at time zone 'Asia/Manila')::date + 3, '');
select pg_temp.check('will_pay keeps the promise day; an empty note is null',
  (select promise_date = (now() at time zone 'Asia/Manila')::date + 3 and note is null from app_private.followup_contacts
   where id = (select id from ids where name = 'a4')));
select public.save_followup_result((select id from ids where name = 'a3'), 'talked', (now() at time zone 'Asia/Manila')::date + 3);
select pg_temp.check('a promise day is dropped for any other result',
  (select promise_date is null and result = 'talked' from app_private.followup_contacts where id = (select id from ids where name = 'a3')));
select pg_temp.as_user(102);
select pg_temp.check('another helper cannot save her contact (P0002)',
  pg_temp.raises(format('select public.save_followup_result(%s, ''talked'')', (select id from ids where name = 'a4'))) = 'P0002');
select pg_temp.as_user(2);
select pg_temp.check('a non-helper cannot save (42501)',
  pg_temp.raises(format('select public.save_followup_result(%s, ''talked'')', (select id from ids where name = 'a4'))) = '42501');
select pg_temp.as_user(101);
update app_private.followup_contacts set created_at = now() - interval '8 days' where id = (select id from ids where name = 'a1');
select pg_temp.check('not after 7 days',
  pg_temp.raises(format('select public.save_followup_result(%s, ''talked'')', (select id from ids where name = 'a1'))) = '22023');

-- Another helper's contact with Ann, made after hers: never shown to her.
select pg_temp.as_user(102);
insert into ids select 'o1', (public.log_followup_contact(pg_temp.key(111), 'facebook', 'overdue')->>'id')::bigint;
update app_private.followup_contacts set created_at = now() + interval '1 minute' where id = (select id from ids where name = 'o1');
select pg_temp.as_user(101);
select pg_temp.check('the row shows HER last contact, not another helper''s',
  (select (r->>'last_contact_id')::bigint = (select id from ids where name = 'a4') and r->>'last_channel' = 'whatsapp'
     and r->>'last_result' = 'will_pay' and r->>'last_promise_date' = ((now() at time zone 'Asia/Manila')::date + 3)::text
     and (r->>'contacts')::int = 3 and r->>'phone' = '639170000111' and r->>'whatsapp' = r->>'phone' and r->>'last_contact_at' is not null
   from (select pg_temp.row_of(pg_temp.board(101), 'Ann Overdue') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Ann Overdue')::text);
select pg_temp.check('and the other helper sees only hers',
  (select (r->>'last_contact_id')::bigint = (select id from ids where name = 'o1') and (r->>'contacts')::int = 1
   from (select pg_temp.row_of(pg_temp.board(102), 'Ann Overdue') as r) x));
select pg_temp.check('a person she never contacted has empty contact fields',
  (select r->'last_contact_at' = 'null'::jsonb and (r->>'contacts')::int = 0 and (r->>'tries')::int = 0
     and not (r->>'contacted_today')::boolean
   from (select pg_temp.row_of(pg_temp.board(101), 'Bea Soon') as r) x));

-- Tries (Manila days) and contacted today.
select pg_temp.contact(101, 112, 'soon', now(), 'call');
select pg_temp.contact(101, 112, 'soon', now(), 'whatsapp');
select pg_temp.contact(101, 113, 'overdue', now() - interval '1 day');
select pg_temp.contact(101, 113, 'overdue', now() - interval '2 days');
select pg_temp.contact(102, 113, 'overdue', now() - interval '3 days');
select pg_temp.contact(102, 113, 'overdue', now());
select pg_temp.check('two contacts on one day = 1 try, contacted today',
  (select (r->>'tries')::int = 1 and (r->>'contacted_today')::boolean and (r->>'contacts')::int = 2
   from (select pg_temp.row_of(pg_temp.board(101), 'Bea Soon') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Bea Soon')::text);
select pg_temp.check('contacts on two days = 2 tries; yesterday is not today; the other helper''s do not count',
  (select (r->>'tries')::int = 2 and not (r->>'contacted_today')::boolean
   from (select pg_temp.row_of(pg_temp.board(101), 'Cal Tried') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Cal Tried')::text);
select pg_temp.check('rows still carry only allowed fields after contacts (no email, wallet, ids)',
  (select bool_and((select bool_and(k in ('key', 'first_name', 'full_name', 'username', 'facebook_name', 'facebook_url', 'whatsapp',
      'whatsapp_verified', 'due_date', 'days_late', 'days_left', 'funded_date', 'amount', 'owed', 'total_left', 'loans',
      'phone', 'last_contact_at', 'last_channel', 'last_result', 'last_promise_date', 'last_contact_id', 'contacts',
      'tries', 'contacted_today', 'loans_repaid', 'loans_repaid_late', 'borrowed_date', 'borrowed_amount', 'paid_so_far',
      'extensions', 'my_last_note', 'my_last_note_at', 'wrong_number', 'team_note')) from jsonb_object_keys(e) k))
     and bool_and(position(pg_temp.u(111)::text in e::text) = 0 and position('@example.com' in e::text) = 0 and position('0xabc' in e::text) = 0)
   from jsonb_array_elements((pg_temp.board(101)->'overdue') || (pg_temp.board(101)->'due_soon') || (pg_temp.board(101)->'new_funded')) e));

-- Attribution rule.
create temp table rp as select now() - interval '1 day' as at;
grant select on rp to authenticated, anon;
select pg_temp.person(121, 'Attr Before');   select pg_temp.contact(101, 121, 'overdue', (select at from rp) - interval '2 days');
select pg_temp.person(122, 'Attr After');    select pg_temp.contact(101, 122, 'overdue', (select at from rp) + interval '1 hour');
select pg_temp.person(123, 'Attr Old');      select pg_temp.contact(101, 123, 'soon', (select at from rp) - interval '11 days');
select pg_temp.person(124, 'Attr Prefund');  select pg_temp.contact(101, 124, 'overdue', (select at from rp) - interval '6 days');
select pg_temp.person(125, 'Attr Newlist');  select pg_temp.contact(101, 125, 'new', (select at from rp) - interval '2 days');
select pg_temp.person(126, 'Attr Otherhelper'); select pg_temp.contact(102, 126, 'overdue', (select at from rp) - interval '2 days');
select pg_temp.check('attribution: contact before the repay, within 10 days, after funding, from overdue/soon = hers',
  app_private.followup_credited(pg_temp.u(101), pg_temp.u(121), (select at from rp), (select at from rp) - interval '30 days')
  and app_private.followup_credited(pg_temp.u(101), pg_temp.u(123), (select at from rp), (select at from rp) - interval '30 days') is false
  and app_private.followup_credited(pg_temp.u(101), pg_temp.u(122), (select at from rp), (select at from rp) - interval '30 days') is false
  and app_private.followup_credited(pg_temp.u(101), pg_temp.u(124), (select at from rp), (select at from rp) - interval '5 days') is false
  and app_private.followup_credited(pg_temp.u(101), pg_temp.u(125), (select at from rp), (select at from rp) - interval '30 days') is false
  and app_private.followup_credited(pg_temp.u(101), pg_temp.u(126), (select at from rp), (select at from rp) - interval '30 days') is false);
select pg_temp.check('attribution: 9 days 23 hours before still counts',
  (select app_private.followup_credited(pg_temp.u(101), pg_temp.u(123), (select at from rp) - interval '1 day' - interval '1 hour', (select at from rp) - interval '30 days')));

-- The now-relative loans above could fall in last month on Manila days 1-6: keep them out of the pay math.
update public.loans set is_test = true where borrower_user_id in (pg_temp.u(111), pg_temp.u(112), pg_temp.u(113), pg_temp.u(114));
-- Pay: helper 101 = $40 fixed, $0.75 per loan, $15 bonus at 95%, 10% backlog, cap $100. All in LAST month (fixed dates).
update app_private.followup_helpers set fixed_usd = 40, per_loan_usd = 0.75, on_time_bonus_usd = 15, on_time_bonus_pct = 95,
  backlog_pct = 10, cap_usd = 100 where user_id = pg_temp.u(101);
-- Due day = Manila day 6 of last month (deadline = end of it); on time = repaid a day before; late = a day after.
create temp table dd as select (select l0 from t) + interval '5 days 12 hours' as due,
  app_private.loan_day_end((((select l0 from t) + interval '5 days 12 hours') at time zone 'UTC')::date, 'Asia/Manila') as deadline;
grant select on dd to authenticated, anon;
do $$ begin
  for i in 1..18 loop  -- on time, credited (contact a day before the repay, from Due soon)
    perform pg_temp.person(200 + i, 'Pay Ontime ' || i, '6391700002' || lpad(i::text, 2, '0'));
    perform pg_temp.loan_at(200 + i, (select due from dd), (select deadline from dd) - interval '1 day');
    perform pg_temp.contact(101, 200 + i, 'soon', (select deadline from dd) - interval '2 days');
  end loop;
end $$;
select pg_temp.person(231, 'Pay Nocontact');  select pg_temp.loan_at(231, (select due from dd), (select deadline from dd) - interval '1 day');
select pg_temp.person(232, 'Pay Late');       select pg_temp.loan_at(232, (select due from dd), (select deadline from dd) + interval '1 day');
select pg_temp.contact(101, 232, 'overdue', (select deadline from dd) + interval '2 hours');
-- Already overdue when she started (due 10 days before her start), $50, repaid last month after her contact.
select pg_temp.person(233, 'Pay Backlog');    select pg_temp.loan_at(233, (select l0 from t) - interval '10 days', (select l0 from t) + interval '3 days', 50);
select pg_temp.contact(101, 233, 'overdue', (select l0 from t) + interval '2 days');
-- Already overdue at her start but repaid with no contact of hers: not hers.
select pg_temp.person(234, 'Pay Backlog Nocontact'); select pg_temp.loan_at(234, (select l0 from t) - interval '10 days', (select l0 from t) + interval '4 days', 80);

select pg_temp.check('done last month: 19 on time / 3 late in all; hers 18 / 2',
  pg_temp.board(101)->'done'->'last_month' = '{"on_time": 19, "late": 3, "contacted_on_time": 18, "contacted_late": 2}'::jsonb,
  (pg_temp.board(101)->'done')::text);
select pg_temp.check('pay, bonus on track (19 of 20 = 95.0%), cap not reached: 40 + 20 x 0.75 + 15 + 10% of 50 = 75.00',
  (select p->>'fixed' = '40.00' and (p->>'loans')::int = 20 and (p->>'per_loan_total')::numeric = 15
     and (p->>'on_time_pct')::numeric = 95.0 and (p->'bonus_on_track')::boolean and (p->>'bonus')::numeric = 15
     and (p->>'backlog_recovered')::numeric = 50 and (p->>'backlog_total')::numeric = 5 and (p->>'backlog_pct')::numeric = 10
     and (p->>'total')::numeric = 75 and (p->>'payable')::numeric = 75 and (p->>'cap')::numeric = 100
     and (p->>'per_loan_rate')::numeric = 0.75 and (p->>'bonus_rate')::numeric = 15 and (p->>'on_time_target')::numeric = 95
   from (select pg_temp.board(101)->'pay'->'last_month' as p) x),
  (pg_temp.board(101)->'pay')::text);
select pg_temp.check('pay.loans = contacted_on_time + contacted_late (both months)',
  (select (b->'pay'->'last_month'->>'loans')::int = (b->'done'->'last_month'->>'contacted_on_time')::int + (b->'done'->'last_month'->>'contacted_late')::int
      and (b->'pay'->'this_month'->>'loans')::int = (b->'done'->'this_month'->>'contacted_on_time')::int + (b->'done'->'this_month'->>'contacted_late')::int
   from (select pg_temp.board(101) as b) x));
select pg_temp.check('pay is on for her; this month pays the full fixed part',
  (pg_temp.board(101)->'pay'->>'enabled')::boolean and (pg_temp.board(101)->'pay'->'this_month'->>'fixed')::numeric = 40);
-- An unpaid loan that fell due last month: 19 of 21 = 90.5%, bonus missed.
select pg_temp.person(235, 'Pay Unpaid');     select pg_temp.loan_at(235, (select due from dd), null);
select pg_temp.check('bonus missed at 90.5%: 40 + 15 + 0 + 5 = 60.00',
  (select (p->>'on_time_pct')::numeric = 90.5 and not (p->'bonus_on_track')::boolean and (p->>'bonus')::numeric = 0
     and (p->>'total')::numeric = 60 and (p->>'payable')::numeric = 60
   from (select pg_temp.board(101)->'pay'->'last_month' as p) x),
  (pg_temp.board(101)->'pay'->'last_month')::text);
-- A big old overdue loan ($600) she recovered: 40 + 21 x 0.75 + 0 + 10% of 650 = 120.75, capped at 100.
select pg_temp.person(236, 'Pay Bigbacklog'); select pg_temp.loan_at(236, (select l0 from t) - interval '5 days', (select l0 from t) + interval '8 days', 600);
select pg_temp.contact(101, 236, 'overdue', (select l0 from t) + interval '7 days');
select pg_temp.check('the cap bites: total 120.75, payable 100.00',
  (select (p->>'backlog_recovered')::numeric = 650 and (p->>'backlog_total')::numeric = 65 and (p->>'per_loan_total')::numeric = 15.75
     and (p->>'total')::numeric = 120.75 and (p->>'payable')::numeric = 100
   from (select pg_temp.board(101)->'pay'->'last_month' as p) x),
  (pg_temp.board(101)->'pay'->'last_month')::text);
-- Old overdue loan of $100 with only $5 still owed when she first called: 10% of $5, not of $100.
select pg_temp.person(237, 'Pay Almostpaid'); select pg_temp.loan_at(237, (select l0 from t) - interval '6 days', (select l0 from t) + interval '9 days', 100);
select pg_temp.contact(101, 237, 'overdue', (select l0 from t) + interval '8 days');
update app_private.followup_contacts set left_then = 5 where borrower_user_id = pg_temp.u(237);
select pg_temp.check('old overdue pay counts only what was still owed at her first contact (5 of 100)',
  (pg_temp.board(101)->'pay'->'last_month'->>'backlog_recovered')::numeric = 655,
  (pg_temp.board(101)->'pay'->'last_month')::text);
update public.loans set is_test = true where borrower_user_id = pg_temp.u(237);
-- A loan that missed its due day last month and was then moved into this month: still a miss of last month.
create temp table pct0 as select (pg_temp.board(101)->'pay'->'last_month'->>'on_time_pct')::numeric as v;
select pg_temp.person(238, 'Pay Movedlate');  select pg_temp.loan_at(238, now() + interval '5 days', null);
insert into public.loan_extensions (loan_id, previous_due_date, new_due_date, created_at)
  select id, (select due from dd), now() + interval '5 days', (select deadline from dd) + interval '1 day'
  from public.loans where borrower_user_id = pg_temp.u(238);
select pg_temp.check('a due day moved after it passed stays a miss in its own month (19 of 22 = 86.4%)',
  (pg_temp.board(101)->'pay'->'last_month'->>'on_time_pct')::numeric = 86.4 and (select v from pct0) = 90.5,
  (pg_temp.board(101)->'pay'->'last_month')::text);
update public.loans set is_test = true where borrower_user_id = pg_temp.u(238);
select pg_temp.check('the bonus is counted for a finished month only',
  (pg_temp.board(101)->'pay'->'last_month'->'bonus_counted')::boolean
  and not (pg_temp.board(101)->'pay'->'this_month'->'bonus_counted')::boolean
  and (pg_temp.board(101)->'pay'->'this_month'->>'bonus')::numeric = 0,
  (pg_temp.board(101)->'pay')::text);
update public.loans set is_test = false where borrower_user_id in (pg_temp.u(111), pg_temp.u(112), pg_temp.u(113), pg_temp.u(114));
select pg_temp.check('the log shows "repaid after" for a contact followed by a full repay within 10 days',
  (select bool_or(e->>'name' = 'Pay Late' and (e->>'repaid_after')::boolean)
      and bool_or(e->>'name' = 'Ann Overdue' and not (e->>'repaid_after')::boolean)
   from jsonb_array_elements(pg_temp.board(101)->'log') e),
  (pg_temp.board(101)->'log')::text);
select pg_temp.check('the log: her own contacts only, at most 30, newest first, names and no ids of people',
  (select jsonb_array_length(l) = 30
      and not exists (select 1 from jsonb_array_elements(l) e where (e->>'id')::bigint = (select id from ids where name = 'o1'))
      and (select bool_and(k in ('id', 'name', 'channel', 'list', 'result', 'promise_date', 'note', 'created_at', 'repaid_after'))
           from jsonb_array_elements(l) e, jsonb_object_keys(e) k)
      and position('@example.com' in l::text) = 0 and position('0000-0000' in l::text) = 0
      and (l->0->>'created_at')::timestamptz >= (l->29->>'created_at')::timestamptz
   from (select pg_temp.board(101)->'log' as l) x));
update app_private.followup_helpers set since = (select m0 from t) + interval '1 hour' where user_id = pg_temp.u(101);
select pg_temp.check('a month that ended before her start: no fixed part, no loans; this month still full',
  (pg_temp.board(101)->'pay'->'last_month'->>'fixed')::numeric = 0
  and (pg_temp.board(101)->'pay'->'last_month'->>'backlog_total')::numeric = 0
  and (pg_temp.board(101)->'pay'->'this_month'->>'fixed')::numeric = 40,
  (pg_temp.board(101)->'pay')::text);
select pg_temp.check('all settings 0: pay is off',
  not (pg_temp.board(102)->'pay'->>'enabled')::boolean);
select pg_temp.check('admin without a row: pay off and zeros',
  not (pg_temp.board(90)->'pay'->>'enabled')::boolean and (pg_temp.board(90)->'pay'->'this_month'->>'payable')::numeric = 0
  and pg_temp.board(90)->'pay'->'this_month'->'on_time_pct' = 'null'::jsonb);

-- Admin view of a helper.
select pg_temp.as_user(90);
select pg_temp.check('admin_followup_board works for an admin (by @username and by id)',
  (select (b->>'allowed')::boolean and b->>'viewing' = 'user101'
      and (pg_temp.row_of(b, 'Ann Overdue')->>'last_contact_id')::bigint = (select id from ids where name = 'a4')
   from (select public.admin_followup_board('@User101') as b) x)
  and (public.admin_followup_board(pg_temp.u(101)::text)->>'viewing') = 'user101');
select pg_temp.check('admin_followup_board: someone with no helper row or nobody is refused (P0002)',
  pg_temp.raises('select public.admin_followup_board(''@user2'')') = 'P0002'
  and pg_temp.raises('select public.admin_followup_board(''@nobody_here'')') = 'P0002');
select pg_temp.as_user(101);
select pg_temp.check('admin_followup_board is refused for a helper (42501)',
  pg_temp.raises('select public.admin_followup_board(''@user102'')') = '42501');
select pg_temp.as_user(2);
select pg_temp.check('admin_followup_board is refused for anyone else (42501)',
  pg_temp.raises('select public.admin_followup_board(''@user101'')') = '42501');
select pg_temp.as_user(90);
select pg_temp.check('an admin may log from her own page (no helper row)',
  pg_temp.raises(format('select public.log_followup_contact(%L, ''call'', ''overdue'')', pg_temp.key(111))) = 'none');

-- ===== The short summary on each card. Fresh people.
select pg_temp.as_user(101);
-- Sue: open loan overdue ($25 lent, $5 paid, due day moved once); before it 3 repaid loans (1 late), plus a
-- repaid test loan and a repaid refunded loan that never count.
select pg_temp.person(301, 'Sue Summary', '639170000301');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at)
values (pg_temp.u(301), 'Lent', 'Partial', 25, 27.5, 5, now() - interval '3 days', 'Asia/Manila', now() - interval '33 days');
insert into public.loan_extensions (loan_id, previous_due_date, new_due_date, created_at)
  select id, now() - interval '10 days', now() - interval '3 days', now() - interval '12 days'
  from public.loans where borrower_user_id = pg_temp.u(301) and repayment_status = 'Partial';
select pg_temp.paid(301, now() - interval '100 days', now() - interval '101 days');
select pg_temp.paid(301, now() - interval '70 days', now() - interval '71 days');
select pg_temp.paid(301, now() - interval '40 days', now() - interval '38 days');  -- late
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at, repaid_at, is_test)
values (pg_temp.u(301), 'Lent', 'Paid', 15, 16.5, 16.5, now() - interval '50 days', 'Asia/Manila', now() - interval '80 days', now() - interval '45 days', true);
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at, repaid_at, refunded_at)
values (pg_temp.u(301), 'Lent', 'Paid', 15, 16.5, 16.5, now() - interval '60 days', 'Asia/Manila', now() - interval '90 days', now() - interval '55 days', now() - interval '54 days');
-- A moved due day on a repaid loan is not counted on the open one.
insert into public.loan_extensions (loan_id, previous_due_date, new_due_date, created_at)
  select id, now() - interval '72 days', now() - interval '70 days', now() - interval '73 days'
  from public.loans where borrower_user_id = pg_temp.u(301) and due_date < now() - interval '69 days' and due_date > now() - interval '71 days';
-- Notes: hers (older, newest, then a later contact with no note), and another helper's even newer one.
create temp table sn as select
  pg_temp.contact(101, 301, 'overdue', now() - interval '2 days') as c1,
  pg_temp.contact(101, 301, 'overdue', now() - interval '1 day') as c2,
  pg_temp.contact(101, 301, 'overdue', now() - interval '1 hour') as c3,
  pg_temp.contact(102, 301, 'overdue', now()) as c4;
grant select on sn to authenticated, anon;
update app_private.followup_contacts set note = 'Older note' where id = (select c1 from sn);
update app_private.followup_contacts set note = 'Pay day is Friday' where id = (select c2 from sn);
update app_private.followup_contacts set note = '   ' where id = (select c3 from sn);
update app_private.followup_contacts set note = 'Other helper note' where id = (select c4 from sn);
-- Fay: a first loan, due soon, nothing paid, never contacted.
select pg_temp.person(302, 'Fay Firstloan', '639170000302');  select pg_temp.loan(302, interval '3 days');
-- Tom: two overdue loans; the one with the earliest deadline ($10, funded 30 days ago) sets the row.
select pg_temp.person(303, 'Tom Twoloans', '639170000303');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at)
values (pg_temp.u(303), 'Lent', 'Partial', 20, 22, 3, now() - interval '2 days', 'Asia/Manila', now() - interval '10 days'),
       (pg_temp.u(303), 'Lent', 'Partial', 10, 11, 2, now() - interval '5 days', 'Asia/Manila', now() - interval '30 days');

select pg_temp.check('summary: repaid loans before, test and refunded ones and the open loan not counted (3, 1 late)',
  (select (r->>'loans_repaid')::int = 3 and (r->>'loans_repaid_late')::int = 1
   from (select pg_temp.row_of(pg_temp.board(101), 'Sue Summary') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Sue Summary')::text);
select pg_temp.check('summary: borrowed day and amount, paid so far, due day moved once (open loan only)',
  (select r->>'borrowed_date' = ((now() - interval '33 days') at time zone 'Asia/Manila')::date::text
      and (r->>'borrowed_amount')::numeric = 25 and (r->>'paid_so_far')::numeric = 5 and (r->>'extensions')::int = 1
   from (select pg_temp.row_of(pg_temp.board(101), 'Sue Summary') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Sue Summary')::text);
select pg_temp.check('summary: her newest non-empty note, with its time',
  (select r->>'my_last_note' = 'Pay day is Friday'
      and (r->>'my_last_note_at')::timestamptz = (select created_at from app_private.followup_contacts where id = (select c2 from sn))
   from (select pg_temp.row_of(pg_temp.board(101), 'Sue Summary') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Sue Summary')::text);
select pg_temp.check('summary: never another helper''s note',
  (select r->>'my_last_note' = 'Other helper note' from (select pg_temp.row_of(pg_temp.board(102), 'Sue Summary') as r) x)
  and position('Other helper note' in pg_temp.board(101)::text) = 0
  and (select r->'my_last_note' = 'null'::jsonb from (select pg_temp.row_of(pg_temp.board(90), 'Sue Summary') as r) x));
select pg_temp.check('summary: a first loan has zeros and no note',
  (select (r->>'loans_repaid')::int = 0 and (r->>'loans_repaid_late')::int = 0 and (r->>'paid_so_far')::numeric = 0
      and (r->>'extensions')::int = 0 and r->'my_last_note' = 'null'::jsonb and r->'my_last_note_at' = 'null'::jsonb
      and (r->>'borrowed_amount')::numeric = 15 and r->>'borrowed_date' ~ '^\d{4}-\d{2}-\d{2}$'
   from (select pg_temp.row_of(pg_temp.board(101), 'Fay Firstloan') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Fay Firstloan')::text);
select pg_temp.check('summary: several open loans → the earliest deadline sets borrowed; paid so far adds them up',
  (select (r->>'borrowed_amount')::numeric = 10 and r->>'borrowed_date' = ((now() - interval '30 days') at time zone 'Asia/Manila')::date::text
      and (r->>'paid_so_far')::numeric = 5 and (r->>'loans')::int = 2
   from (select pg_temp.row_of(pg_temp.board(101), 'Tom Twoloans') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Tom Twoloans')::text);
select pg_temp.check('summary rows still carry only allowed fields (no email, wallet, ids)',
  (select bool_and((select bool_and(k in ('key', 'first_name', 'full_name', 'username', 'facebook_name', 'facebook_url', 'whatsapp',
      'whatsapp_verified', 'due_date', 'days_late', 'days_left', 'funded_date', 'amount', 'owed', 'total_left', 'loans',
      'phone', 'last_contact_at', 'last_channel', 'last_result', 'last_promise_date', 'last_contact_id', 'contacts',
      'tries', 'contacted_today', 'loans_repaid', 'loans_repaid_late', 'borrowed_date', 'borrowed_amount', 'paid_so_far',
      'extensions', 'my_last_note', 'my_last_note_at', 'wrong_number', 'team_note')) from jsonb_object_keys(e) k))
     and bool_and(position(pg_temp.u(301)::text in e::text) = 0 and position('@example.com' in e::text) = 0 and position('0xabc' in e::text) = 0)
   from jsonb_array_elements((pg_temp.board(101)->'overdue') || (pg_temp.board(101)->'due_soon') || (pg_temp.board(101)->'new_funded')) e));
select pg_temp.check('the late rule lives in one function, closed to signed-in users',
  not has_function_privilege('authenticated', 'app_private.followup_repaid_late(public.loans)', 'execute')
  and not has_function_privilege('anon', 'app_private.followup_repaid_late(public.loans)', 'execute'));

-- Wrong number stays in force: Wes confirmed his number 40 days ago; helper 101 found it wrong 2 days ago, then
-- logged another contact (no result) an hour ago. Her LATEST result is empty again, the mark must not wear off.
select pg_temp.person(304, 'Wes Wrongnumber', '639170000304');  select pg_temp.loan(304, - interval '4 days');
update public.users set whatsapp_verified_at = now() - interval '40 days' where id = pg_temp.u(304);
create temp table wn as select pg_temp.contact(101, 304, 'overdue', now() - interval '2 days') as c;
update app_private.followup_contacts set result = 'wrong_number', result_at = now() - interval '2 days'
  where id = (select c from wn);
select pg_temp.contact(101, 304, 'overdue', now() - interval '1 hour', 'logged');
select pg_temp.check('wrong number: still marked after her later contact (latest result is empty again)',
  (select (r->>'wrong_number')::boolean and r->'last_result' = 'null'::jsonb and (r->>'whatsapp_verified')::boolean
   from (select pg_temp.row_of(pg_temp.board(101), 'Wes Wrongnumber') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Wes Wrongnumber')::text);
select pg_temp.check('wrong number: every helper and the admin see the mark, others are not marked',
  (select (r->>'wrong_number')::boolean from (select pg_temp.row_of(pg_temp.board(102), 'Wes Wrongnumber') as r) x)
  and (select (r->>'wrong_number')::boolean from (select pg_temp.row_of(pg_temp.board(90), 'Wes Wrongnumber') as r) x)
  and (select not (r->>'wrong_number')::boolean from (select pg_temp.row_of(pg_temp.board(101), 'Sue Summary') as r) x)
  and (select not (r->>'wrong_number')::boolean from (select pg_temp.row_of(pg_temp.board(101), 'Fay Firstloan') as r) x));
update public.users set whatsapp_verified_at = now() where id = pg_temp.u(304);
select pg_temp.check('wrong number: cleared once the person confirms a number again',
  (select not (r->>'wrong_number')::boolean from (select pg_temp.row_of(pg_temp.board(101), 'Wes Wrongnumber') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Wes Wrongnumber')::text);
-- "Before": Ovi has an open loan funded 20 days ago, one loan repaid 40 days ago, and one repaid 2 days ago
-- (two loans at once). Only the first was repaid before the open loan.
select pg_temp.person(305, 'Ovi Overlap', '639170000305');  select pg_temp.loan(305, interval '3 days');
select pg_temp.paid(305, now() - interval '41 days', now() - interval '40 days');
select pg_temp.paid(305, now() - interval '1 day', now() - interval '2 days');
select pg_temp.check('summary: a loan repaid after the open loan was funded is not "before" (1, late)',
  (select (r->>'loans_repaid')::int = 1 and (r->>'loans_repaid_late')::int = 1
   from (select pg_temp.row_of(pg_temp.board(101), 'Ovi Overlap') as r) x),
  pg_temp.row_of(pg_temp.board(101), 'Ovi Overlap')::text);

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Stand-ins for the live objects the migration reads (minimal, made up).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
grant usage on schema auth, app_private to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (
  id uuid primary key, username text, display_name text, facebook_name text, facebook_profile_url text, facebook_contact text,
  whatsapp_number text, whatsapp_verified_at timestamptz, email text, wallet_address text, is_test boolean not null default false, market text,
  created_at timestamptz not null default now());
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, repayment_status text,
  loan_amount numeric, total_repayment_amount numeric, repaid_amount numeric, due_date timestamptz, due_timezone text,
  is_test boolean not null default false, refunded_at timestamptz, funded_at timestamptz, repaid_at timestamptz,
  repayment_schedule jsonb, repayment_schedule_late_at timestamptz, market text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create table public.withdrawals (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid not null, amount numeric not null,
  created_at timestamptz default now());
create table public.admins (user_id uuid primary key);
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid()) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated, anon;
create table public.loan_extensions (
  id uuid primary key default gen_random_uuid(), loan_id uuid not null, previous_due_date timestamptz not null,
  new_due_date timestamptz not null, days_extended integer not null default 0, created_at timestamptz not null default now());
-- The deadline functions, copied from the live definitions (20261116120000, 20261117090000 simplified).
create or replace function app_private.is_usable_timezone(p_zone text) returns boolean language sql stable as $$
  select p_zone is not null and p_zone !~* '^(utc|gmt|etc/)' and p_zone ~ '^[A-Za-z]+/[A-Za-z0-9_+\-/]+$' $$;
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql stable as $$
  select (p_day + 1)::timestamp
    at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end) $$;
create or replace function app_private.loan_next_part_due_at(p_loan public.loans, p_repaid numeric) returns timestamptz
language plpgsql stable as $$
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
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable as $$
  select coalesce(app_private.loan_next_part_due_at(p_loan, p_loan.repaid_amount),
    app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone)) $$;
\endif

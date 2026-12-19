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
      'whatsapp_verified', 'due_date', 'days_late', 'days_left', 'funded_date', 'amount', 'owed', 'total_left', 'loans')) from jsonb_object_keys(e) k))
   from b, jsonb_array_elements((j->'overdue') || (j->'due_soon') || (j->'new_funded')) e));
select pg_temp.check('the row key is not the user id',
  (select bool_and(e->>'key' ~ '^[0-9a-f]{32}$' and e->>'key' <> pg_temp.u(11)::text and position('0000-0000' in e->>'key') = 0)
   from b, jsonb_array_elements((j->'overdue') || (j->'due_soon') || (j->'new_funded')) e));
select pg_temp.check('done: this month 2 on time, 1 late',
  (select j->'done'->'this_month' = '{"on_time": 2, "late": 1}'::jsonb from b), (select (j->'done')::text from b));
select pg_temp.check('done: last month 1 on time, 2 late (older ones and her own not counted)',
  (select j->'done'->'last_month' = '{"on_time": 1, "late": 2}'::jsonb from b), (select (j->'done')::text from b));

-- Rows close by themselves.
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now()
 where borrower_user_id = pg_temp.u(11);
select pg_temp.check('a late borrower who repays leaves overdue',
  pg_temp.names(pg_temp.board(1)->'overdue') = 'Ben Later', (pg_temp.board(1)->'overdue')::text);
select pg_temp.check('and counts as a late repay this month',
  pg_temp.board(1)->'done'->'this_month' = '{"on_time": 2, "late": 2}'::jsonb, (pg_temp.board(1)->'done')::text);
insert into public.withdrawals (borrower_user_id, amount, created_at) values (pg_temp.u(19), 15, now());
select pg_temp.check('a new borrower who cashes out leaves new',
  pg_temp.names(pg_temp.board(1)->'new_funded') = 'Lia Oldcash,Max Soonnew', (pg_temp.board(1)->'new_funded')::text);
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now()
 where borrower_user_id = pg_temp.u(22);
select pg_temp.check('a new borrower who repays leaves new and due soon',
  pg_temp.names(pg_temp.board(1)->'new_funded') = 'Lia Oldcash' and pg_temp.names(pg_temp.board(1)->'due_soon') = 'Cora Soon');

-- Max (due in 5 days) repaid on time just now: this month is 3 on time, 2 late.
select pg_temp.check('an early repay counts on time',
  pg_temp.board(1)->'done'->'this_month' = '{"on_time": 3, "late": 2}'::jsonb, (pg_temp.board(1)->'done')::text);
-- An admin with no row: since = start of last month.
select pg_temp.check('admin with no row: done covers this month and last month',
  pg_temp.board(90)->'done'->'last_month' = '{"on_time": 1, "late": 2}'::jsonb, (pg_temp.board(90)->'done')::text);
-- A later "since" cuts what counts.
update app_private.followup_helpers set since = (select this_start from m) + interval '90 minutes' where user_id = pg_temp.u(1);
select pg_temp.check('done counts only from her start',
  pg_temp.board(1)->'done' = '{"this_month": {"on_time": 2, "late": 2}, "last_month": {"on_time": 0, "late": 0}}'::jsonb,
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

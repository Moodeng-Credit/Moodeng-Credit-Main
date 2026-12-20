-- Checks for migration 20261220220000_followup_call_today.sql (the follow-up helper on the "Call today" list).
-- Throwaway database only.
--
--   createdb fct
--   psql -d fct -f supabase/tests/followup_board.test.sql                          -- stand-ins (no run_tests)
--   psql -d fct -f supabase/migrations/20261220030000_followup_board.sql
--   psql -d fct -f supabase/migrations/20261220150000_followup_contract.sql
--   psql -d fct -v stand_ins=1 -f supabase/tests/followup_call_today.test.sql      -- call_outcomes + the old rule
--   psql -d fct -f supabase/migrations/20261220220000_followup_call_today.sql
--   psql -d fct -f supabase/migrations/20261220220000_followup_call_today.sql      -- again
--   psql -d fct -v run_tests=1 -f supabase/tests/followup_call_today.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up.

\if :{?stand_ins}
-- What 20261220200000_call_queue.sql gives this migration: the table (same columns and checks) and the admins-only rule.
create table if not exists public.call_outcomes (
  id bigint generated always as identity primary key,
  loan_id uuid references public.loans (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  called_by uuid,
  outcome text not null check (outcome in ('reached', 'no_answer', 'wrong_number', 'number_right')),
  promised_on date,
  phone text,
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default now(),
  check ((outcome = 'reached') = (promised_on is not null)),
  check (outcome = 'number_right' or loan_id is not null),
  check ((outcome in ('wrong_number', 'number_right')) = (phone is not null))
);
create or replace function app_private.call_page_allowed()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return auth.uid() is not null and (app_private.is_moodeng_admin());
exception when others then
  return false;
end;
$$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.person(n int, p_name text) returns void language sql as $$
  insert into public.users (id, username, display_name, facebook_name, whatsapp_number, whatsapp_verified_at, email, wallet_address)
  values (pg_temp.u(n), 'user' || n, p_name, p_name, '6391700000' || lpad(n::text, 2, '0'), now(), 'user' || n || '@example.com', '0xabc' || n) $$;
create or replace function pg_temp.contacts(p_helper int, p_borrower int) returns bigint language sql as $$
  select count(*) from app_private.followup_contacts c
  where c.helper_user_id = pg_temp.u(p_helper) and c.borrower_user_id = pg_temp.u(p_borrower) $$;

-- The helper (1), someone with no row (2), an admin (90); late borrowers 11 and 12, one due far ahead (13, on no list),
-- one already paid (14).
select pg_temp.person(1, 'Helper Hana');
select pg_temp.person(2, 'Nobody Special');
select pg_temp.person(90, 'Team Admin');
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id, since, note, fixed_usd, per_loan_usd, on_time_bonus_usd, on_time_bonus_pct, backlog_pct, cap_usd)
values (pg_temp.u(1), now() - interval '5 days', 'test', 40, 0.75, 15, 95, 10, 100);
select pg_temp.person(11, 'Ana Late');
select pg_temp.person(12, 'Ben Late');
select pg_temp.person(13, 'Cora Far');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at)
values (pg_temp.u(11), 'Lent', 'Unpaid', 15, 16.5, 0, now() - interval '4 days', 'Asia/Manila', now() - interval '30 days'),
       (pg_temp.u(12), 'Lent', 'Partial', 20, 22, 2, now() - interval '6 days', 'Asia/Manila', now() - interval '30 days'),
       (pg_temp.u(13), 'Lent', 'Unpaid', 15, 16.5, 0, now() + interval '20 days', 'Asia/Manila', now() - interval '30 days');
create temp table l as select borrower_user_id uid, id from public.loans;

-- 1. Who may use the page.
select pg_temp.as_user(90);
select pg_temp.check('an admin may use the call page, as before', app_private.call_page_allowed());
select pg_temp.as_user(2);
select pg_temp.check('someone who is not a helper may not', not app_private.call_page_allowed());
select pg_temp.as_user(null);
select pg_temp.check('signed out: no', not app_private.call_page_allowed());
select pg_temp.as_user(1);
select pg_temp.check('the helper may, while there is no contract text at all', app_private.call_page_allowed());

insert into app_private.followup_contract_versions (title, body, company_signer)
values ('Work and confidentiality agreement', E'# Part A\n\nThis agreement is with @{{username}}.\n\n' || repeat('Filler so the text is long enough. ', 8),
        'Test Signer, CEO, Test Company LLC');
select pg_temp.check('a contract waiting for her signature: the helper may NOT use the call page', not app_private.call_page_allowed());
select pg_temp.as_user(90);
select pg_temp.check('the admin still may', app_private.call_page_allowed());
select pg_temp.as_user(1);
select public.sign_followup_contract(1, (public.my_followup_board()->'contract'->>'sha256'), 'Hana Helper');
select pg_temp.check('after signing she may', app_private.call_page_allowed());
select pg_temp.check('app users cannot call the rule or the trigger function directly',
  not has_function_privilege('authenticated', 'app_private.call_page_allowed()', 'execute')
  and not has_function_privilege('anon', 'app_private.call_page_allowed()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_call_copy()', 'execute'));

-- 2. Her taps become her contacts.
insert into public.call_outcomes (loan_id, user_id, called_by, outcome)
select id, uid, pg_temp.u(1), 'no_answer' from l where uid = pg_temp.u(11);
select pg_temp.check('no answer: one contact of hers, a call, on Overdue, with the result and what was owed',
  (select count(*) = 1 and bool_and(c.channel = 'call' and c.list = 'overdue' and c.result = 'no_answer' and c.left_then = 16.5
     and c.result_at is not null and c.promise_date is null and c.note is null)
   from app_private.followup_contacts c where c.helper_user_id = pg_temp.u(1) and c.borrower_user_id = pg_temp.u(11)));

insert into public.call_outcomes (loan_id, user_id, called_by, outcome, promised_on, note)
select id, uid, pg_temp.u(1), 'reached', (now() at time zone 'Asia/Manila')::date + 2, '  pays Friday  ' from l where uid = pg_temp.u(12);
select pg_temp.check('reached: will pay, the promised day and the note; what was owed is what is left (20)',
  (select count(*) = 1 and bool_and(c.result = 'will_pay' and c.promise_date = (now() at time zone 'Asia/Manila')::date + 2
     and c.note = 'pays Friday' and c.left_then = 20 and c.list = 'overdue')
   from app_private.followup_contacts c where c.helper_user_id = pg_temp.u(1) and c.borrower_user_id = pg_temp.u(12)));

-- A call she logged from her own tab a moment ago, no result yet: the tap fills it in, no second row.
delete from app_private.followup_contacts where borrower_user_id = pg_temp.u(11);
select public.log_followup_contact(md5(pg_temp.u(11)::text || 'followup'), 'call', 'overdue');
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, phone)
select id, uid, pg_temp.u(1), 'wrong_number', '+639170000011' from l where uid = pg_temp.u(11);
select pg_temp.check('a call logged from her tab in the last 30 minutes takes the result: still one row',
  (select count(*) = 1 and bool_and(c.result = 'wrong_number' and c.result_at is not null)
   from app_private.followup_contacts c where c.helper_user_id = pg_temp.u(1) and c.borrower_user_id = pg_temp.u(11)));
insert into public.call_outcomes (loan_id, user_id, called_by, outcome)
select id, uid, pg_temp.u(1), 'no_answer' from l where uid = pg_temp.u(11);
select pg_temp.check('the next tap is a new row (the earlier one has its result)', pg_temp.contacts(1, 11) = 2);

-- 3. What copies nothing.
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, phone)
values (null, pg_temp.u(11), pg_temp.u(1), 'number_right', '+639170000011');
select pg_temp.check('"number is right" is not a contact', pg_temp.contacts(1, 11) = 2);
insert into public.call_outcomes (loan_id, user_id, called_by, outcome)
select id, uid, pg_temp.u(90), 'no_answer' from l where uid = pg_temp.u(12);
select pg_temp.check('an admin''s tap is saved and copies nothing',
  (select count(*) = 1 from public.call_outcomes where called_by = pg_temp.u(90))
  and (select count(*) = 0 from app_private.followup_contacts where helper_user_id = pg_temp.u(90)));
insert into public.call_outcomes (loan_id, user_id, called_by, outcome)
select id, uid, null, 'no_answer' from l where uid = pg_temp.u(12);
select pg_temp.check('a tap with no caller copies nothing', pg_temp.contacts(1, 12) = 1);
insert into public.call_outcomes (loan_id, user_id, called_by, outcome)
select id, uid, pg_temp.u(1), 'no_answer' from l where uid = pg_temp.u(13);
select pg_temp.check('someone who is on none of her lists: the tap is saved, no contact',
  (select count(*) = 1 from public.call_outcomes where user_id = pg_temp.u(13)) and pg_temp.contacts(1, 13) = 0);

-- 4. Her pay and her page see it like any other call.
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now() + interval '1 minute'
 where borrower_user_id = pg_temp.u(12);
select pg_temp.check('a loan repaid after her call-page tap is credited to her',
  app_private.followup_credited(pg_temp.u(1), pg_temp.u(12), now() + interval '1 minute', now() - interval '30 days'));
select pg_temp.check('her board shows the call in her log',
  (select position('pays Friday' in b::text) > 0 from (select public.my_followup_board() as b) x));

-- 5. A failed copy never blocks the tap.
alter table app_private.followup_contacts add constraint tmp_block check (note is distinct from 'block me') not valid;
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, promised_on, note)
select id, uid, pg_temp.u(1), 'reached', (now() at time zone 'Asia/Manila')::date + 1, 'block me' from l where uid = pg_temp.u(11);
select pg_temp.check('the copy failed, the tap is saved all the same',
  (select count(*) = 1 from public.call_outcomes where note = 'block me')
  and (select count(*) = 0 from app_private.followup_contacts where note = 'block me'));
alter table app_private.followup_contacts drop constraint tmp_block;

-- 6. Running the file twice left one trigger.
select pg_temp.check('exactly one copy trigger on call_outcomes',
  (select count(*) = 1 from pg_trigger t where t.tgrelid = 'public.call_outcomes'::regclass and not t.tgisinternal));

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\endif

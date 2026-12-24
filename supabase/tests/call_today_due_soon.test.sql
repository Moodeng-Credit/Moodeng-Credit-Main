-- Tests for 20261225180000_call_today_due_soon.sql (new borrowers due in the next 7 days on the team's "Call today").
-- Run with supabase/tests/call_today_due_soon.sh. Expected last line "N/N passed". Made-up people and numbers only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
create or replace function pg_temp.names() returns text language sql as $$
  select coalesce(string_agg((r->>'kind') || ':' || (r->>'username'), ',' order by n), '')
    from jsonb_array_elements(public.call_queue_list()->'rows') with ordinality x(r, n) $$;
create or replace function pg_temp.row_of(n int) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.call_queue_list()->'rows') r where r->>'user_id' = pg_temp.u(n)::text $$;
create or replace function pg_temp.refused(p_loan uuid, p_outcome text, p_code text) returns boolean language plpgsql as $$
begin perform public.call_queue_mark(p_loan, p_outcome, null, null); return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.loan(n int, p_user int, p_due int) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, funded_at, created_at)
  values (pg_temp.l(n), pg_temp.u(p_user), 'Lent', 'Unpaid', 20, 20 + n % 10, 0, pg_temp.d(p_due), now() - interval '20 days', now() - interval '20 days') $$;

-- Only these people: every stand-in loan is closed, except Ben's (5 days late and silent).
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '60 days' where id <> pg_temp.l(5);
update public.loans set loan_amount = 30, funded_at = now() - interval '20 days', created_at = now() - interval '20 days';
insert into public.telegram_bot_settings (key, value) values ('call_queue', 'on'), ('reminder_answers', 'on'), ('loans_due_chat_id', '-100')
  on conflict (key) do update set value = excluded.value;
insert into public.users (id, username, display_name, market, whatsapp_number, is_test, created_at)
select pg_temp.u(n), nm, initcap(nm) || ' Sample', mk, '63917000' || lpad(n::text, 4, '0'), test, joined::timestamptz
from (values (60, 'helper', null, false, '2026-12-01'), (61, 'today', 'PH', false, '2026-12-01'), (62, 'seven', null, false, '2026-11-01 00:00+08'),
  (63, 'eight', 'PH', false, '2026-12-01'), (64, 'older', 'PH', false, '2026-10-31 23:59+08'), (65, 'yesterday', 'PH', false, '2026-12-01'),
  (66, 'indo', 'ID', false, '2026-12-01'), (67, 'tester', 'PH', true, '2026-12-01'), (68, 'parts', 'PH', false, '2026-12-01'),
  (69, 'closed', 'PH', false, '2026-12-01'), (70, 'both', 'PH', false, '2026-12-01')) v(n, nm, mk, test, joined);
insert into public.users (id, username, market, created_at) values ('56c16e1c-0000-0000-0000-000000000000', 'team', 'PH', '2026-12-01');
insert into app_private.followup_helpers (user_id, since, note) values (pg_temp.u(60), now() - interval '5 days', 'test');
select pg_temp.loan(61, 61, 0), pg_temp.loan(62, 62, 7), pg_temp.loan(63, 63, 8), pg_temp.loan(64, 64, 2), pg_temp.loan(65, 65, -1),
  pg_temp.loan(66, 66, 2), pg_temp.loan(67, 67, 2), pg_temp.loan(69, 69, 2), pg_temp.loan(71, 70, 6), pg_temp.loan(72, 70, 3);
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, funded_at)
  values (pg_temp.l(80), '56c16e1c-0000-0000-0000-000000000000', 'Lent', 'Unpaid', 20, 0, pg_temp.d(2), now() - interval '9 days');
-- Closed by us; and two payments, the first one paid, the second in 4 days (the loan's own last day is far away).
update public.loans set refunded_at = now() where id = pg_temp.l(69);
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, funded_at, repayment_schedule)
  values (pg_temp.l(68), pg_temp.u(68), 'Lent', 'Partial', 90, 30, pg_temp.d(40), now() - interval '20 days',
    jsonb_build_array(jsonb_build_object('due', (pg_temp.today() - 5)::text, 'amount', 30), jsonb_build_object('due', (pg_temp.today() + 4)::text, 'amount', 30),
                      jsonb_build_object('due', (pg_temp.today() + 40)::text, 'amount', 30)));

-- ── Who is on it ──
select pg_temp.as_user(7);
select pg_temp.check('today to 7 days ahead, soonest first, then late and silent', pg_temp.names() = 'due:today,due:both,due:parts,due:seven,silent:ben', pg_temp.names());
select pg_temp.check('not on it: 8 days ahead, older borrower, late, Indonesia, test account, our team, a loan we closed',
  pg_temp.names() !~ 'eight|older|yesterday|indo|tester|team|closed', pg_temp.names());
select pg_temp.check('one row a person: the loan due first', pg_temp.row_of(70)->>'loan_id' = pg_temp.l(72)::text);
select pg_temp.check('the row: 0 days late, days left, number, not tried', (select (r->>'days_late')::int = 0 and (r->>'days_left')::int = 7
  and r->>'due_on' = (pg_temp.today() + 7)::text and r->>'phone' = '+639170000062' and (r->>'tried')::int = 0 and r->>'name' = 'Seven S.' from pg_temp.row_of(62) r), pg_temp.row_of(62)::text);
select pg_temp.check('in parts: the next part''s day', pg_temp.row_of(68)->>'due_on' = (pg_temp.today() + 4)::text, pg_temp.row_of(68)::text);

-- ── What must not change ──
select pg_temp.check('the shared list, the count, the 3 pm post and the helper''s functions are the same as before',
  (select bool_and(p.prosrc = b.d) and count(*) = 5 from public.base_defs b join pg_proc p on p.proname = b.f));
select pg_temp.check('count and 3 pm post: Ben only', public.call_queue_count() = 1
  and public.call_queue_nudge((pg_temp.today() + time '17:30') at time zone 'Asia/Manila', true) = 1);
select pg_temp.as_user(60);
select pg_temp.check('the helper does not get the team''s rows', (select count(*) from jsonb_array_elements(public.call_queue_list()->'rows') r where r->>'kind' = 'due') = 0, pg_temp.names());
select pg_temp.check('the helper cannot tap a row only the team has', pg_temp.refused(pg_temp.l(62), 'no_answer', 'P0002'));
select pg_temp.as_user(61);
select pg_temp.check('a borrower sees nothing', public.call_queue_list() = '{"allowed": false, "on": false, "rows": []}'::jsonb);
select pg_temp.check('a borrower cannot tap', pg_temp.refused(pg_temp.l(61), 'no_answer', '42501'));
select pg_temp.check('nobody can call the new function directly', not has_function_privilege('authenticated', 'private.call_queue_due_rows()', 'execute')
  and not has_function_privilege('anon', 'private.call_queue_due_rows()', 'execute'));

-- ── Taps ──
select pg_temp.as_user(7);
select pg_temp.check('a loan 8 days ahead cannot be tapped', pg_temp.refused(pg_temp.l(63), 'no_answer', 'P0002'));
select public.call_queue_mark(pg_temp.l(61), 'no_answer') as r \gset
select pg_temp.check('no answer: saved, off for today', :'r' = 'saved' and pg_temp.row_of(61) is null
  and exists (select 1 from public.call_outcomes o where o.loan_id = pg_temp.l(61) and o.outcome = 'no_answer'));
update public.call_outcomes set created_at = created_at - interval '1 day' where loan_id = pg_temp.l(61);
select pg_temp.check('no answer yesterday: back, tried once', (pg_temp.row_of(61)->>'tried')::int = 1, pg_temp.row_of(61)::text);
select public.call_queue_mark(pg_temp.l(62), 'reached', pg_temp.today() + 5, 'after payday') as r \gset
select pg_temp.check('reached: off until the promised day', :'r' = 'saved' and pg_temp.row_of(62) is null);
update public.call_outcomes set promised_on = pg_temp.today() where loan_id = pg_temp.l(62);
select pg_temp.check('on the promised day: still off', pg_temp.row_of(62) is null);
update public.call_outcomes set promised_on = pg_temp.today() - 1 where loan_id = pg_temp.l(62);
select pg_temp.check('the promised day passed: back, on top as "promised"', pg_temp.names() like 'promised:seven,due:today,%'
  and pg_temp.row_of(62)->>'promised_on' = (pg_temp.today() - 1)::text, pg_temp.names());
select public.call_queue_mark(pg_temp.l(68), 'wrong_number') as r \gset
select pg_temp.check('wrong number: the row stays without the number', :'r' = 'saved' and pg_temp.row_of(68)->>'phone' is null and (pg_temp.row_of(68)->>'phone_wrong')::boolean);
update public.loans set repayment_status = 'Paid', repaid_at = now() where id = pg_temp.l(72);
select pg_temp.check('paid: their next loan takes its place', pg_temp.row_of(70)->>'loan_id' = pg_temp.l(71)::text);
update public.telegram_bot_settings set value = 'off' where key = 'call_queue';
select pg_temp.check('switch off: nobody', public.call_queue_list() = '{"allowed": true, "on": false, "rows": []}'::jsonb);

select 'FAILED: ' || name || coalesce(' -> ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

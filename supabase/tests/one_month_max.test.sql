-- Tests for 20261228043000_one_month_max.sql. Made-up people only. Run with supabase/tests/one_month_max.sh.
\set ON_ERROR_STOP 1
\o /dev/null
drop trigger if exists trg_enforce_new_loan_terms on public.loans;
create trigger trg_enforce_new_loan_terms before insert on public.loans for each row execute function app_private.enforce_new_loan_terms();
create temp table results (n serial, name text, ok boolean, detail text);
grant all on results to authenticated;
grant all on sequence results_n_seq to authenticated;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ok(p text, b boolean, d text default null) returns void language sql as $$ insert into results (name, ok, detail) values (p, coalesce(b, false), d) $$;
create or replace function pg_temp.raises(p text, q text, e text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then insert into results (name, ok, detail) values (p, position(e in sqlerrm) > 0, sqlerrm); return; end;
  insert into results (name, ok, detail) values (p, false, 'no error');
end $$;
create or replace function pg_temp.me(n int) returns void language sql as $$
  select set_config('test.uid', pg_temp.u(n)::text, false), set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date $$;
-- As the website sends it: UTC midnight of the chosen day.
create or replace function pg_temp.ask(n int, d date) returns text language sql as $$
  select format('insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date) values (%L, auth.uid(), 15, %s, %L, %L::date::timestamp at time zone ''UTC'')',
    pg_temp.u(n), 16.5 + coalesce((public.my_loan_deal() ->> 'extra')::numeric, 0), repeat('Groceries and rent. ', 3), d) $$;
create or replace function pg_temp.send(p text, n int, d date) returns void language plpgsql as $$
begin
  begin execute pg_temp.ask(n, d); exception when others then insert into results (name, ok, detail) values (p, false, sqlerrm); return; end;
  insert into results (name, ok) values (p, true);
end $$;
create or replace function pg_temp.edit(n int, d date) returns text language sql as $$
  select format('select public.edit_loan_request(%L, 15, %L, %L, false)', pg_temp.u(n), d, repeat('Groceries and rent. ', 3)) $$;

-- The payday stand-ins take this away; the trigger reads their own row as the borrower, as on live.
grant select on public.users to authenticated;
grant select, insert on public.loans to authenticated;
update public.telegram_bot_settings set value = 'on' where key = 'payday_due';

-- 1. The day the form suggests, for every payday 1..31 on every day of a year, plus twice a month.
insert into public.users (id, market, loan_access_status, payday_days) select pg_temp.u(1000 + p), 'PH', 'approved', array[p]::smallint[] from generate_series(1, 31) p
  on conflict (id) do update set payday_days = excluded.payday_days, market = 'PH';
create temp table grid as
  select t::date today, p, app_private.payday_due_at(pg_temp.u(1000 + p), (t::date::timestamp + interval '12 hours') at time zone 'Asia/Manila') due
  from generate_series(date '2026-12-13', date '2027-12-13', interval '1 day') t, generate_series(1, 31) p;
create temp table days_after_payday as
  select p, (least(m::date + (p - 1), (m + interval '1 month - 1 day')::date) + 1) d
  from generate_series(date '2026-11-01', date '2028-03-01', interval '1 month') m, generate_series(1, 31) p;
select pg_temp.ok('a year x every payday: the latest day after payday 7..31 days out, else the first one after, at most 37',
  bool_and(g.due is not distinct from coalesce(
    (select max(d) from days_after_payday a where a.p = g.p and a.d between g.today + 7 and g.today + 31),
    (select min(d) from days_after_payday a where a.p = g.p and a.d > g.today + 31)) and g.due - g.today between 7 and 37),
  (select string_agg(format('%s@%s->%s', p, today, due), ', ') from (select * from grid where due is null or due - today not between 7 and 37 limit 5) x)) from grid g;
insert into public.users (id, market, loan_access_status, payday_days) values (pg_temp.u(1), 'PH', 'approved', '{5,20}') on conflict (id) do update set payday_days = '{5,20}', market = 'PH';
select pg_temp.ok('5th and 20th, asked Dec 28: Jan 21 (was Feb 6)', app_private.payday_due_at(pg_temp.u(1), '2026-12-28 00:15+08') = '2027-01-21');

-- 2. Sending, as the borrower. 1 = paid twice a month, 2 = no payday on file, 3 = once a month with the next day after
--    payday 5 days away, 4 = Indonesia is left out here (its own rules), 5 = a signed deal ($1 extra).
insert into public.users (id, market, loan_access_status, payday_days) values
  (pg_temp.u(2), 'PH', 'approved', null),
  (pg_temp.u(3), 'PH', 'approved', array[extract(day from pg_temp.today() + 4)]::smallint[]),
  (pg_temp.u(5), 'PH', 'approved', null)
  on conflict (id) do update set payday_days = excluded.payday_days, market = 'PH';
insert into public.kyc_identities (user_id, full_name, session_status) values (pg_temp.u(5), 'Sample Five', 'Approved');
insert into public.loan_deals (user_id, extra, example_amount) values (pg_temp.u(5), 1, 15);

select pg_temp.me(2);
set role authenticated;
select pg_temp.send('31 days: goes in', 201, pg_temp.today() + 31);
select pg_temp.send('7 days: goes in', 202, pg_temp.today() + 7);
select pg_temp.raises('33 days: refused', pg_temp.ask(203, pg_temp.today() + 33), 'pick a repayment date 7 to 31 days away');
select pg_temp.raises('40 days: refused', pg_temp.ask(203, pg_temp.today() + 40), 'pick a repayment date 7 to 31 days away');
select pg_temp.raises('5 days: refused', pg_temp.ask(203, pg_temp.today() + 5), 'pick a repayment date 7 to 31 days away');
select pg_temp.raises('edit to 40 days: refused', pg_temp.edit(201, pg_temp.today() + 40), 'Pick a repayment date 7 to 31 days from today.');
select pg_temp.ok('edit to 24 days: saved', (public.edit_loan_request(pg_temp.u(201), 15, pg_temp.today() + 24, repeat('Groceries and rent. ', 3), false) ->> 'due_date')::timestamptz = (pg_temp.today() + 24)::timestamp at time zone 'UTC');
reset role;

select pg_temp.me(1);
set role authenticated;
select pg_temp.raises('twice a month: 40 days refused too', pg_temp.ask(101, pg_temp.today() + 40), '7 to 31 days away');
select pg_temp.send('twice a month: the suggested day goes in', 101, (public.my_payday_due() ->> 'due')::date);
reset role;

select pg_temp.me(3);
set role authenticated;
select pg_temp.ok('once a month, 5 days away: the next one, past 31 days', (public.my_payday_due() ->> 'days')::int between 32 and 37, public.my_payday_due()::text);
select pg_temp.send('that day goes in', 301, (public.my_payday_due() ->> 'due')::date);
select pg_temp.raises('2 days later does not', pg_temp.ask(302, (public.my_payday_due() ->> 'due')::date + 2), '7 to 31 days away');
select pg_temp.ok('edit to that day: saved', public.edit_loan_request(pg_temp.u(301), 15, (public.my_payday_due() ->> 'due')::date, repeat('Groceries and rent. ', 3), false) is not null);
select pg_temp.raises('edit past it: refused', pg_temp.edit(301, (public.my_payday_due() ->> 'due')::date + 2), '7 to 31 days from today');
reset role;

select pg_temp.me(5);
set role authenticated;
select public.sign_loan_deal('Sample Five', 'en');
select pg_temp.raises('a signed deal: 40 days refused', pg_temp.ask(501, pg_temp.today() + 40), 'pick a repayment date 7 to 31 days away');
select pg_temp.send('a signed deal: 31 days goes in', 501, pg_temp.today() + 31);
reset role;

-- 3. The switch off: no payday date, so 31 days flat.
update public.telegram_bot_settings set value = 'off' where key = 'payday_due';
select pg_temp.me(3);
set role authenticated;
select pg_temp.raises('switch off: 36 days refused', pg_temp.ask(303, pg_temp.today() + 36), '7 to 31 days away');
reset role;

\o
select format('NOT OK %s  %s', name, detail) from results where not ok order by n;
select format('%s/%s passed', count(*) filter (where ok), count(*)) from results;

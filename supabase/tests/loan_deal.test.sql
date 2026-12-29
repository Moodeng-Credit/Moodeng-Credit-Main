-- Tests for 20261225235000_loan_deal.sql. Made-up people only. Run with supabase/tests/loan_deal.sh.
\set ON_ERROR_STOP 1
\o /dev/null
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
create or replace function pg_temp.me(n int) returns void language sql as $$ select set_config('test.uid', case when n = 0 then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.ask(n int, amount numeric, total numeric, days int default 30, sched text default null) returns text language sql as $$
  select format('insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, repayment_schedule) values (%L, auth.uid(), %s, %s, %L, now() + interval ''%s days'', %L)',
    pg_temp.u(n), amount, total, repeat('Groceries and rent. ', 3), days, sched) $$;
create or replace function pg_temp.send(n int, amount numeric, total numeric) returns void language plpgsql as $$ begin execute pg_temp.ask(n, amount, total); end $$;
create or replace function pg_temp.carries(n int) returns boolean language sql as $$ select exists (select 1 from public.loan_deal_loans where loan_id = pg_temp.u(n)) $$;
create or replace function pg_temp.edit(n int, amount numeric) returns numeric language sql as $$
  select (public.edit_loan_request(pg_temp.u(n), amount, (now() + interval '20 days')::date, repeat('Groceries and rent. ', 3), false) ->> 'total_repayment_amount')::numeric $$;

-- 1 has a deal for one loan, 2 has none, 3 has a deal for two loans, 9 admin
insert into public.users (id, display_name, username, market, loan_access_status) select pg_temp.u(n), 'Sample ' || n, 'sample' || n, 'PH', 'approved' from generate_series(1, 9) n;
insert into public.admin_users values (pg_temp.u(9), true, 'owner');
insert into public.kyc_identities (user_id, full_name, session_status) values (pg_temp.u(1), 'Ana Maria Test Cruz', 'Approved');
insert into public.loan_deals (user_id, extra, example_amount) values (pg_temp.u(1), 1, 15);
insert into public.loan_deals (user_id, extra, example_amount, loans) values (pg_temp.u(3), 1, 15, 2);
select pg_temp.raises('one active deal a person', format('insert into public.loan_deals (user_id, extra, example_amount) values (%L, 1, 15)', pg_temp.u(1)), 'loan_deals_one_active');

-- Before signing
select pg_temp.me(1);
set role authenticated;
select pg_temp.ok('they see the extra and the contract', public.my_loan_deal() ->> 'extra' = '1' and public.my_loan_deal() -> 'contract' ->> 'en' like 'My next loan%a $15 loan pays back $17.50%My old loans are fully paid%'
  and public.my_loan_deal() -> 'contract' ->> 'fil' like 'Ang susunod na loan ko%$17.50 ang babayaran sa $15 na loan%', public.my_loan_deal()::text);
select pg_temp.ok('no word is left unfilled', public.my_loan_deal()::text !~ '[{][a-z]+[}]');
select pg_temp.ok('nothing about an old loan plan', public.my_old_loan_plan() is null and not public.my_old_loan_unsigned());
select pg_temp.raises('no request before signing', pg_temp.ask(101, 15, 17.5), 'sign your agreement first');
select pg_temp.raises('not at the usual total either', pg_temp.ask(101, 15, 16.5), 'sign your agreement first');
select pg_temp.ok('one word is not a name', public.sign_loan_deal('Ana', 'en') = '{"ok":false,"reason":"name"}');
select pg_temp.ok('another name than on the ID', public.sign_loan_deal('Other Person', 'en') = '{"ok":false,"reason":"name"}');
select pg_temp.raises('they can''t sign for themselves in the table', $q$ update public.loan_deals set signed_at = now() $q$, 'permission denied');
select pg_temp.ok('they can''t read the table', (select count(*) = 0 from public.loan_deals));
select pg_temp.ok('signed: the extra, nothing left to sign', public.sign_loan_deal('  ana   cruz ', 'fil') = '{"ok":true,"deal":{"extra":1}}');
select pg_temp.ok('a second tap changes nothing', public.sign_loan_deal('Ana Test', 'en') = '{"ok":true,"deal":{"extra":1}}');
reset role;
select pg_temp.ok('saved: the name, the ID name, the exact words', (select signed_name = 'ana cruz' and id_name = 'Ana Maria Test Cruz' and lang = 'fil'
  and body = app_private.loan_deal_text('fil', 1, 1, 15) from public.loan_deals where user_id = pg_temp.u(1)));

-- The request
set role authenticated;
select pg_temp.raises('without the extra: told the right total, no old loan', pg_temp.ask(101, 15, 16.5), '$1.00 you agreed to ($17.50 back)');
select pg_temp.raises('not more than the extra', pg_temp.ask(101, 15, 18.5), '($17.50 back)');
select pg_temp.raises('a date too far: the same words', pg_temp.ask(101, 15, 17.5, 60), '$1.00 you agreed to');
select pg_temp.send(101, 15, 17.5);
reset role;
select pg_temp.ok('sent: it carries the extra', pg_temp.carries(101) and not exists (select 1 from public.old_loan_plan_loans));
set role authenticated;
select pg_temp.ok('used up: nothing more to add', public.my_loan_deal() is null and public.my_old_loan_extra() = 0);
select pg_temp.ok('the form for this very request still knows it', public.my_loan_deal(pg_temp.u(101)) = '{"extra":1}');
select pg_temp.ok('edited to $10: $12 back', pg_temp.edit(101, 10) = 12);
reset role;
select pg_temp.ok('and still carries it', pg_temp.carries(101));

-- Deleted, or run out after 7 days: the extra waits for the next request
set role authenticated;
delete from public.loans where id = pg_temp.u(101);
select pg_temp.send(102, 15, 17.5);
reset role;
update public.loans set created_at = now() - interval '8 days' where id = pg_temp.u(102);
set role authenticated;
select pg_temp.raises('the one that ran out does not use it up', pg_temp.ask(103, 15, 16.5), '($17.50 back)');
select pg_temp.send(103, 15, 17.5);
reset role;

-- Funded and repaid: the next loan is a normal one
update public.loans set loan_status = 'Lent', funded_at = now() where id = pg_temp.u(103);
update public.loans set total_repayment_amount = 18.5 where id = pg_temp.u(103);
select pg_temp.ok('a funded loan keeps it whatever is added later', pg_temp.carries(103));
update public.loans set repayment_status = 'Paid', repaid_amount = 18.5, repaid_at = now() where id = pg_temp.u(103);
set role authenticated;
select pg_temp.raises('the next loan has no extra', pg_temp.ask(104, 15, 17.5), 'with 10% on top ($16.50 back)');
select pg_temp.send(104, 15, 16.5);
reset role;
select pg_temp.ok('and carries nothing', not pg_temp.carries(104));

-- Two loans
select pg_temp.me(3);
set role authenticated;
select pg_temp.ok('the words say two', public.my_loan_deal() -> 'contract' ->> 'en' like '%my next 2 loans%After those 2 loans%' and public.my_loan_deal() -> 'contract' ->> 'fil' like '%susunod na 2 loan%');
select public.sign_loan_deal('Sample Three', 'en');
select pg_temp.send(301, 15, 17.5);
select pg_temp.send(302, 15, 17.5);
select pg_temp.raises('the third is normal', pg_temp.ask(303, 15, 17.5), '($16.50 back)');
delete from public.loans where id = pg_temp.u(302);
do $$ begin execute pg_temp.ask(305, 100, 107.5, 30, '[{"due":"2027-01-10","amount":53.75},{"due":"2027-01-25","amount":53.75}]'); end $$;
reset role;
select pg_temp.ok('2 parts: no extra', not pg_temp.carries(305));

-- Everybody else, cancelled, and people with an old loan plan
select pg_temp.me(2);
set role authenticated;
select pg_temp.ok('no deal: nothing', public.my_loan_deal() is null);
select pg_temp.raises('no deal: nothing to sign', $q$ select public.sign_loan_deal('Sample Two', 'en') $q$, 'no longer there');
select pg_temp.raises('no deal: the old message', pg_temp.ask(201, 15, 17.5), 'with 10% on top ($16.50 back)');
select pg_temp.send(201, 15, 16.5);
reset role;
insert into public.loan_deals (user_id, extra, example_amount, status) values (pg_temp.u(2), 1, 15, 'cancelled');
set role authenticated;
select pg_temp.ok('cancelled: nothing', public.my_loan_deal() is null and pg_temp.edit(201, 10) = 11);
reset role;
select pg_temp.me(9);
set role authenticated;
select pg_temp.ok('the team sees the deals', (select count(*) = 3 from public.loan_deals));
reset role;
select pg_temp.me(0);
set role authenticated;
select pg_temp.raises('signed out: nothing to sign', $q$ select public.sign_loan_deal('Sample Two', 'en') $q$, 'Sign in first');
reset role;
\o
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

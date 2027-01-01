-- Tests for 20261231233000_no_due_on_holidays.sql. Made-up people only. Run with supabase/tests/no_due_on_holidays.sh.
\set ON_ERROR_STOP 1
\o /dev/null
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
create or replace function pg_temp.due(n int, d date) returns date language sql as $$
  select app_private.payday_due_at(pg_temp.u(n), (d::timestamp + interval '12 hours') at time zone 'Asia/Manila') $$;
create or replace function pg_temp.ask(n int, d date) returns text language sql as $$
  select format('insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date) values (%L, auth.uid(), 15, 16.5, %L, %L::date::timestamp at time zone ''UTC'')',
    pg_temp.u(n), repeat('Groceries and rent. ', 3), d) $$;
create or replace function pg_temp.goes(p text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then insert into results (name, ok, detail) values (p, false, sqlerrm); return; end;
  insert into results (name, ok) values (p, true);
end $$;
grant select on public.users to authenticated;
grant select, insert, update on public.loans to authenticated;
update public.telegram_bot_settings set value = 'on' where key = 'payday_due';

-- 1. The list.
select pg_temp.ok('Easter', app_private.easter_sunday(2027) = '2027-03-28' and app_private.easter_sunday(2028) = '2028-04-16' and app_private.easter_sunday(2030) = '2030-04-21');
select pg_temp.ok('2027 as proclaimed (plus Easter Sunday)', (select array_agg(day order by day) from app_private.bank_holidays where country = 'PHL' and day between '2027-01-01' and '2027-12-31') =
  array['2027-01-01','2027-02-06','2027-03-25','2027-03-26','2027-03-27','2027-03-28','2027-04-09','2027-05-01','2027-06-12','2027-08-21','2027-08-30','2027-11-01','2027-11-02','2027-11-30','2027-12-08','2027-12-24','2027-12-25','2027-12-30','2027-12-31']::date[]);
insert into app_private.bank_holidays values ('THA', '2027-04-13', 'Songkran');
insert into public.users (id, market, loan_access_status, payday_days) values
  (pg_temp.u(1), 'PH', 'approved', '{15,30}'), (pg_temp.u(2), 'PH', 'approved', null), (pg_temp.u(3), 'PH', 'approved', '{23}'),
  (pg_temp.u(4), 'ID', 'approved', '{15,30}'), (pg_temp.u(5), 'PH', 'approved', '{15,30}'), (pg_temp.u(6), 'PH', 'approved', '{20}')
  on conflict (id) do update set payday_days = excluded.payday_days, market = excluded.market;
insert into public.users (id, market, loan_access_status, payday_days) select pg_temp.u(100 + p), 'PH', 'approved', array[p]::smallint[] from generate_series(1, 31) p
  on conflict (id) do update set payday_days = excluded.payday_days, market = 'PH';
delete from public.kyc_identities;
insert into public.kyc_identities (user_id, session_status, date_of_birth, issuing_state) values
  (pg_temp.u(1), 'Approved', '1995-01-02', 'PHL'), (pg_temp.u(1), 'Expired', null, null), (pg_temp.u(5), 'Approved', '1990-07-07', 'THA'), (pg_temp.u(6), 'Approved', '1991-08-08', 'ESP');
select pg_temp.ok('a Philippine ID: the holiday with its name, then their birthday', (select jsonb_agg(to_jsonb(n)) from app_private.no_due_days(pg_temp.u(1), '2026-12-31', '2027-01-05') n) =
  '[{"day":"2026-12-31","why":"holiday","name":"New Year''s Eve"},{"day":"2027-01-01","why":"holiday","name":"New Year''s Day"},{"day":"2027-01-02","why":"birthday","name":null}]');
select pg_temp.ok('a Thai ID: the Thai list, not the Philippine one', (select array_agg(day) from app_private.no_due_days(pg_temp.u(5), '2027-04-01', '2027-04-30')) = array['2027-04-13']::date[]);
select pg_temp.ok('a country without a list, or no ID: the Philippine one', (select count(*) from app_private.no_due_days(pg_temp.u(6), '2027-04-09', '2027-04-09')) = 1 and (select count(*) from app_private.no_due_days(pg_temp.u(2), '2027-04-09', '2027-04-09')) = 1);
select pg_temp.ok('Indonesia keeps its own rules', not exists (select 1 from app_private.no_due_days(pg_temp.u(4), '2027-01-01', '2027-12-31')));

-- 2. The filled-in day (same cases in src/test/paydayDates.test.ts).
select pg_temp.ok('2 days after payday', pg_temp.due(6, '2026-12-13') = '2026-12-22', pg_temp.due(6, '2026-12-13')::text);
select pg_temp.ok('Dec 30 + 2 = New Year, then their birthday: Jan 3', pg_temp.due(1, '2026-12-13') = '2027-01-03', pg_temp.due(1, '2026-12-13')::text);
select pg_temp.ok('Holy Week: the Monday after', pg_temp.due(3, '2027-02-26') = '2027-03-29', pg_temp.due(3, '2027-02-26')::text);
select pg_temp.ok('a year x every payday: free, and at most 5 days later than payday + 2', bool_and(not exists (select 1 from app_private.no_due_days(pg_temp.u(101), x.due, x.due)) and x.due - x.today between 7 and 43), string_agg(format('%s@%s', p, today), ',') filter (where x.due - x.today not between 7 and 43))
from (select t::date today, p, (select pg_temp.due(100 + p, t::date)) due from generate_series(date '2026-12-31', date '2027-12-31', interval '3 day') t, generate_series(1, 31) p) x
where x.due is not null;
select pg_temp.ok('2 parts: the first one moves too', app_private.payday_split_first(pg_temp.u(1), '2026-12-17', '2027-01-17') = '2027-01-03', app_private.payday_split_first(pg_temp.u(1), '2026-12-17', '2027-01-17')::text);

-- 3. The door. A holiday 12 days out, a birthday 15 days out.
insert into app_private.bank_holidays values ('PHL', pg_temp.today() + 12, 'Test Day') on conflict do nothing;
insert into public.kyc_identities (user_id, session_status, date_of_birth, issuing_state) values (pg_temp.u(2), 'Approved', (pg_temp.today() + 15 - interval '30 years')::date, 'PHL');
create temp table free as select min(d::date) d from generate_series(pg_temp.today() + 16, pg_temp.today() + 26, interval '1 day') d where not exists (select 1 from app_private.no_due_days(pg_temp.u(2), d::date, d::date));
grant select on free to authenticated;
select pg_temp.me(2);
set role authenticated;
select pg_temp.raises('a holiday: refused, says why', pg_temp.ask(901, pg_temp.today() + 12), 'is a holiday, so');
select pg_temp.raises('their birthday: refused, says why', pg_temp.ask(901, pg_temp.today() + 15), 'is your birthday, so');
select pg_temp.goes('a free day goes in', pg_temp.ask(901, (select d from free)));
select pg_temp.ok('the website gets the days', (public.my_payday_due() -> 'no_days') @> jsonb_build_array(jsonb_build_object('day', pg_temp.today() + 12, 'why', 'holiday', 'name', 'Test Day'), jsonb_build_object('day', pg_temp.today() + 15, 'why', 'birthday')), public.my_payday_due()::text);
select pg_temp.raises('an edit onto the holiday: refused', format('select public.edit_loan_request(%L, 15, %L, %L, false)', pg_temp.u(901), pg_temp.today() + 12, repeat('Groceries and rent. ', 3)), 'is a holiday, so');
reset role;
-- The team, the server, and requests already on file.
select set_config('test.uid', '', false), set_config('request.jwt.claim.sub', '', false);
select pg_temp.goes('the team can set any day', format('update public.loans set due_date = %L::date::timestamp at time zone ''UTC'' where id = %L', pg_temp.today() + 12, pg_temp.u(901)));
select pg_temp.me(2);
select pg_temp.goes('an edit that keeps a day already on file goes in', format('select public.edit_loan_request(%L, 14, %L, %L, false)', pg_temp.u(901), pg_temp.today() + 12, repeat('Groceries and rent. ', 3)));

\o
select format('NOT OK %s  %s', name, detail) from results where not ok order by n;
select format('%s/%s passed', count(*) filter (where ok), count(*)) from results;

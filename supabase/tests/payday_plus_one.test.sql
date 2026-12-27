-- Behaviour tests for migrations 20261213190000_payday_plus_one.sql (due dates on payday + 1) and
-- 20261213210000_payday_split_server.sql (2 parts only when both land the day after a payday).
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb paydaytest
--   psql -d paydaytest -f supabase/tests/payday_plus_one.test.sql                         -- part 1 creates stand-ins
--   psql -d paydaytest -f supabase/migrations/20261202120000_payday_due.sql               -- the switch + payday_due_on
--   psql -d paydaytest -f supabase/migrations/20261213190000_payday_plus_one.sql
--   psql -d paydaytest -f supabase/migrations/20261213190000_payday_plus_one.sql          -- again: safe twice
--   psql -d paydaytest -f supabase/migrations/20261213210000_payday_split_server.sql
--   psql -d paydaytest -f supabase/migrations/20261213210000_payday_split_server.sql      -- again: safe twice
--   psql -d paydaytest -v run_tests=1 -f supabase/tests/payday_plus_one.test.sql
--
-- Since 20261228043000 the limit is 31 days, not 40: that rule has its own tests, one_month_max.test.sql.
-- Expected final line: "N/N passed". The dated cases are the same as src/test/paydayDates.test.ts.
-- Everyone here is made up (numbered ids, no names).

\if :{?run_tests}
\set ON_ERROR_STOP 1
\o /dev/null
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.raises(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm);
    return;
  end;
  insert into results values (p_name, false, 'no error');
end $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n = 0 then '' else pg_temp.u(n)::text end, false) $$;
-- Noon in Manila on that day.
create or replace function pg_temp.at(d date) returns timestamptz language sql immutable as $$
  select (d::timestamp + interval '12 hours') at time zone 'Asia/Manila' $$;
create or replace function pg_temp.due(n int, d date) returns date language sql as $$
  select app_private.payday_due_at(pg_temp.u(n), pg_temp.at(d)) $$;

update public.telegram_bot_settings set value = 'on' where key = 'payday_due';
-- 1 paid the 20th, 2 the 18th, 3 the 15th + last day, 4 the last day, 5 the 29th, 6 Indonesia,
-- 7 "it changes" but said 15th/30th at pre-screening, 8 only the pre-screening, 9 only the old 1st-5th range.
insert into public.users (id, market, payday_days) values
  (pg_temp.u(1), 'PH', '{20}'), (pg_temp.u(2), 'PH', '{18}'), (pg_temp.u(3), 'PH', '{15,31}'), (pg_temp.u(4), 'PH', '{31}'),
  (pg_temp.u(5), 'PH', '{29}'), (pg_temp.u(6), 'ID', '{20}'), (pg_temp.u(7), 'PH', '{}'), (pg_temp.u(8), 'PH', null)
  on conflict (id) do update set market = excluded.market, payday_days = excluded.payday_days;
insert into public.users (id, market, payday_type, payday_start, payday_end) values (pg_temp.u(9), 'PH', 'mid-month', 1, 5)
  on conflict (id) do update set payday_type = 'mid-month', payday_start = 1, payday_end = 5, payday_days = null;
insert into public.pre_screenings (user_id, intake) values (pg_temp.u(7), '{"payday": "d1530"}'), (pg_temp.u(8), '{"payday": "d1530"}');

-- 1. The case that started it: paid on the 20th, asked Dec 13 -> Jan 21.
select pg_temp.check('20th, Dec 13: due Jan 21', pg_temp.due(1, '2026-12-13') = '2027-01-21', pg_temp.due(1, '2026-12-13')::text);
select pg_temp.check('20th, Dec 1: due Dec 21 (Jan 21 is 51 days out)', pg_temp.due(1, '2026-12-01') = '2026-12-21', pg_temp.due(1, '2026-12-01')::text);
select pg_temp.check('18th, Dec 13: Jan 19 (Dec 19 is only 6 days out)', pg_temp.due(2, '2026-12-13') = '2027-01-19', pg_temp.due(2, '2026-12-13')::text);
select pg_temp.check('15th + last day, Dec 13: Jan 16', pg_temp.due(3, '2026-12-13') = '2027-01-16', pg_temp.due(3, '2026-12-13')::text);
select pg_temp.check('last day, Dec 13: Jan 1', pg_temp.due(4, '2026-12-13') = '2027-01-01', pg_temp.due(4, '2026-12-13')::text);
select pg_temp.check('last day, Jan 25: Mar 1 (Feb 28 payday)', pg_temp.due(4, '2027-01-25') = '2027-03-01', pg_temp.due(4, '2027-01-25')::text);
select pg_temp.check('29th in a leap year: Mar 1 (Feb 29 payday)', pg_temp.due(5, '2028-01-25') = '2028-03-01', pg_temp.due(5, '2028-01-25')::text);
select pg_temp.check('Indonesia: no payday date', pg_temp.due(6, '2026-12-13') is null);
select pg_temp.check('"it changes" wins over the pre-screening answer: no date', pg_temp.due(7, '2026-12-13') is null);
select pg_temp.check('pre-screening 15th/30th only: Jan 16', pg_temp.due(8, '2026-12-13') = '2027-01-16', pg_temp.due(8, '2026-12-13')::text);
select pg_temp.check('old 1st-5th range only: no longer a payday', pg_temp.due(9, '2026-12-13') is null);

-- 2. A year of days x every payday 1..31 (people 1001..1031): always 7..40 days out, the day after a payday,
--    and the next payday + 1 after it is past day 40 (it is the latest).
insert into public.users (id, market, payday_days) select pg_temp.u(1000 + p), 'PH', array[p]::smallint[] from generate_series(1, 31) p
  on conflict (id) do update set payday_days = excluded.payday_days, market = 'PH';
create temp table grid as
  select today, p, due,
         (least(nm + (p - 1), (nm + interval '1 month - 1 day')::date) + 1) as next_due
  from (
    select t::date as today, p, app_private.payday_due_at(pg_temp.u(1000 + p), pg_temp.at(t::date)) as due
    from generate_series(date '2026-12-13', date '2027-12-13', interval '1 day') t, generate_series(1, 31) p
  ) g
  cross join lateral (select (date_trunc('month', g.due - 1) + interval '1 month')::date as nm) m;
select pg_temp.check('grid: 7..40 days out, the day after a payday, the latest one',
  bool_and(due is not null
           and due - today between 7 and 40
           and (extract(day from due - 1)::int = p
                or (extract(day from due - 1)::int < p and (due - 1) = (date_trunc('month', due - 1) + interval '1 month - 1 day')::date))
           and next_due - today > 40),
  (select string_agg(format('%s@%s->%s', p, today, due), ', ') from (select * from grid
     where due is null or due - today not between 7 and 40 or next_due - today <= 40 limit 5) x))
from grid;

-- 2b. The first of 2 parts (same cases as splitFirstDueDay in src/test/paydayDates.test.ts).
select pg_temp.check('2 parts, 20th: Dec 21 then Jan 21', app_private.payday_split_first(pg_temp.u(1), '2026-12-13', '2027-01-21') = '2026-12-21');
select pg_temp.check('2 parts, 15th + last day: Jan 1 then Jan 16', app_private.payday_split_first(pg_temp.u(3), '2026-12-13', '2027-01-16') = '2027-01-01');
select pg_temp.check('2 parts, 18th: no payday + 1 fits between, so none (no 2 parts)', app_private.payday_split_first(pg_temp.u(2), '2026-12-13', '2027-01-19') is null);
select pg_temp.check('2 parts, 20th asked Dec 16: Dec 21 is under a week away, none (was Jan 3)', app_private.payday_split_first(pg_temp.u(1), '2026-12-16', '2027-01-21') is null);
select pg_temp.check('2 parts, old 1st-5th range only (no payday on file): halfway', app_private.payday_split_first(pg_temp.u(9), '2026-12-16', '2027-01-21') = '2027-01-03');
select pg_temp.check('2 parts, "it changes": halfway', app_private.payday_split_first(pg_temp.u(7), '2026-12-13', '2027-01-13') = '2026-12-29');
select pg_temp.check('2 parts, Indonesia: halfway', app_private.payday_split_first(pg_temp.u(6), '2026-12-13', '2027-01-21') = '2027-01-02');

-- 3. Switch off: nothing.
update public.telegram_bot_settings set value = 'off' where key = 'payday_due';
select pg_temp.check('switch off: no payday date', pg_temp.due(1, '2026-12-13') is null);
select pg_temp.check('switch off: 2 parts halfway', app_private.payday_split_first(pg_temp.u(1), '2026-12-13', '2027-01-21') = '2027-01-02');
select pg_temp.check('switch off: 18th halfway too', app_private.payday_split_first(pg_temp.u(2), '2026-12-13', '2027-01-19') = '2027-01-01');
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.check('switch off: my_payday_due says off', public.my_payday_due() = '{"on": false}'::jsonb, public.my_payday_due()::text);
reset role;
update public.telegram_bot_settings set value = 'on' where key = 'payday_due';

-- 4. my_payday_due + set_my_payday, as the borrower.
select pg_temp.as_user(8);
set role authenticated;
select pg_temp.check('pre-screening only: paydays [15, 31], counts as answered (not asked again)',
  (select s->'paydays' = '[15, 31]'::jsonb and (s->>'exact')::boolean = true and (s->>'on')::boolean from (select public.my_payday_due() s) x),
  public.my_payday_due()::text);
select pg_temp.as_user(9);
select pg_temp.check('old 1st-5th range only: not answered (the request asks first)',
  (select s->'paydays' = '[]'::jsonb and (s->>'exact')::boolean = false from (select public.my_payday_due() s) x), public.my_payday_due()::text);
select pg_temp.as_user(8);
select pg_temp.check('set_my_payday [31, 15] saves {15,31} in order', public.set_my_payday(array[31, 15]) = '{"paydays": [15, 31]}'::jsonb);
select pg_temp.check('now exact', (public.my_payday_due()->>'exact')::boolean and public.my_payday_due()->'paydays' = '[15, 31]'::jsonb, public.my_payday_due()::text);
select pg_temp.check('set_my_payday [20] saves {20}', public.set_my_payday(array[20]) = '{"paydays": [20]}'::jsonb);
select pg_temp.check('the due day follows it (a separate statement: my_payday_due is stable)',
  extract(day from (public.my_payday_due()->>'due')::date - 1) = 20
  and (public.my_payday_due()->>'days')::int between 7 and 40, public.my_payday_due()::text);
select pg_temp.raises('3 days refused', $$select public.set_my_payday(array[1, 15, 30])$$, 'pick 1 or 2 days');
select pg_temp.raises('day 0 refused', $$select public.set_my_payday(array[0])$$, 'pick 1 or 2 days');
select pg_temp.raises('day 32 refused', $$select public.set_my_payday(array[32])$$, 'pick 1 or 2 days');
select pg_temp.check('"My pay day changes" saves {}', public.set_my_payday('{}') = '{"paydays": []}'::jsonb);
select pg_temp.check('then exact, no paydays, no due day',
  (public.my_payday_due()->>'exact')::boolean and public.my_payday_due()->'paydays' = '[]'::jsonb and public.my_payday_due()->>'due' is null);
select pg_temp.check('null = {} too', public.set_my_payday(null) = '{"paydays": []}'::jsonb);
select pg_temp.raises('borrowers cannot call the private functions', $$select app_private.payday_days(auth.uid())$$, 'permission denied');
reset role;
select pg_temp.check('only their own row changed', (select payday_days from public.users where id = pg_temp.u(1)) = '{20}'
  and (select payday_days from public.users where id = pg_temp.u(8)) = '{}' and (select payday_days_at is not null from public.users where id = pg_temp.u(8)));
select pg_temp.as_user(0);
set role anon;
select pg_temp.raises('signed out: refused', $$select public.set_my_payday(array[20])$$, 'permission denied');
reset role;
set role authenticated;
select pg_temp.raises('signed in role, no user: refused', $$select public.set_my_payday(array[20])$$, 'sign in first');
reset role;
select pg_temp.raises('the column rule holds direct writes too', $$update public.users set payday_days = '{1,2,3}' where id = pg_temp.u(1)$$, 'users_payday_days_check');
select pg_temp.raises('no day 0 in the column', $$update public.users set payday_days = '{0}' where id = pg_temp.u(1)$$, 'users_payday_days_check');

-- 5. public.edit_loan_request, as the borrower, today (Manila). 21: payday 2 days from now (the day after is too soon,
--    the next one is past a week before a 35-day last part) -> 2 parts refused. 22: payday 12 days from now -> first
--    part the day after it. 23: "it changes" -> halfway.
create or replace function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date $$;
insert into public.users (id, market, payday_days) values
  (pg_temp.u(21), 'PH', array[extract(day from pg_temp.today() + 2)]::smallint[]),
  (pg_temp.u(22), 'PH', array[extract(day from pg_temp.today() + 12)]::smallint[]),
  (pg_temp.u(23), 'PH', '{}')
  on conflict (id) do update set market = excluded.market, payday_days = excluded.payday_days;
insert into public.loans (id, borrower_user_id, loan_status, loan_amount, market)
  select pg_temp.u(100 + n), pg_temp.u(n), 'Requested', 100, 'PH' from generate_series(21, 23) n
  on conflict (id) do nothing;
create or replace function pg_temp.edit(n int, p_split boolean) returns jsonb language sql as $$
  select public.edit_loan_request(pg_temp.u(100 + n), 100, pg_temp.today() + 35, repeat('school fees for my daughter ', 3), p_split) $$;
grant execute on all functions in schema pg_temp to authenticated;
select pg_temp.as_user(21);
set role authenticated;
select pg_temp.raises('edit, payday too soon and none before the last part: 2 parts refused', $$select pg_temp.edit(21, true)$$, 'Pay all at once');
select pg_temp.check('edit, same borrower, all at once: saved', (pg_temp.edit(21, false))->'repayment_schedule' = 'null'::jsonb);
select pg_temp.as_user(22);
select pg_temp.check('edit, payday 12 days away: first part the day after it',
  (pg_temp.edit(22, true))->'repayment_schedule'->0->>'due' = to_char(pg_temp.today() + 13, 'YYYY-MM-DD'),
  (pg_temp.edit(22, true))::text);
select pg_temp.as_user(23);
select pg_temp.check('edit, "it changes": first part halfway',
  (pg_temp.edit(23, true))->'repayment_schedule'->0->>'due' = to_char(pg_temp.today() + 18, 'YYYY-MM-DD'),
  (pg_temp.edit(23, true))::text);
reset role;
select pg_temp.check('the refused edit left the loan as it was', (select repayment_schedule is null from public.loans where id = pg_temp.u(121)));

\o
select name, ok, detail from results where not ok;
select format('%s/%s passed', count(*) filter (where ok), count(*)) from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists app_private;
create schema if not exists auth;
grant usage on schema public, auth, app_private to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table if not exists public.users (id uuid primary key);
alter table public.users add column if not exists market text;
alter table public.users add column if not exists payday_type text;
alter table public.users add column if not exists payday_start smallint;
alter table public.users add column if not exists payday_end smallint;
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz not null default now(), intake jsonb);
create table if not exists public.telegram_bot_settings (key text primary key, value text);
create table if not exists public.loans (id uuid primary key); -- edit_loan_request declares a loans row
do $$ begin
  if not exists (select 1 from pg_type where typname = 'loan_status') then
    create type public.loan_status as enum ('Requested', 'Funded');
  end if;
end $$;
alter table public.loans add column if not exists borrower_user_id uuid;
alter table public.loans add column if not exists lender_user_id uuid;
alter table public.loans add column if not exists loan_status public.loan_status;
alter table public.loans add column if not exists funded_at timestamptz;
alter table public.loans add column if not exists on_hold_reason text;
alter table public.loans add column if not exists market text;
alter table public.loans add column if not exists loan_amount numeric;
alter table public.loans add column if not exists total_repayment_amount numeric;
alter table public.loans add column if not exists due_date timestamptz;
alter table public.loans add column if not exists reason text;
alter table public.loans add column if not exists repayment_schedule jsonb;
create table if not exists public.loan_fee_discounts (loan_id uuid, amount numeric, state text);
revoke all on public.pre_screenings, public.telegram_bot_settings, public.users from anon, authenticated;
\endif

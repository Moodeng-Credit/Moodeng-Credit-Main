-- Who can read a loan's fee discount: migration 20261201140000_fee_discount_private_columns.sql (privacy fix,
-- 2026-11-30). The discount used to be two columns on public.loans, which anyone who can read a loan row can read.
--
-- Run against a THROWAWAY Postgres database only (never production), after fee_discount.test.sql's stand-ins:
--
--   createdb feetest2
--   psql -d feetest2 -f supabase/tests/fee_discount.test.sql                       -- the stand-ins
--   psql -d feetest2 -f supabase/tests/fee_discount_private.test.sql               -- loans that already carry a discount
--   psql -d feetest2 -f supabase/migrations/20261130090000_fee_discount.sql
--   psql -d feetest2 -f supabase/migrations/20261201140000_fee_discount_private_columns.sql
--   psql -d feetest2 -f supabase/migrations/20261201140000_fee_discount_private_columns.sql
--   psql -d feetest2 -v run_tests=1 -f supabase/tests/fee_discount_private.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;

create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.setting(k text, v text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (k, v) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.try_as(p uuid, q text) returns boolean language plpgsql as $$
declare ok boolean;
begin
  perform pg_temp.as_user(p);
  set local role authenticated;
  begin execute q; ok := true; exception when others then ok := false; end;
  reset role;
  return ok;
end $$;
-- What public.my_loan_fee_discounts() returns for this person, as text (signed in as them).
create or replace function pg_temp.mine(p uuid) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p);
  set local role authenticated;
  select coalesce(string_agg(loan_id::text || '=' || coalesce(state, '-') || '/' || coalesce(trim_scale(amount)::text, '-'), ',' order by loan_id), '')
    into v from public.my_loan_fee_discounts();
  reset role;
  return v;
end $$;

-- 1. The columns are gone from loans, and what they held was copied (the \else part seeded three loans).
insert into results select 'Z1 loans has no fee discount columns any more',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loans'
                 and column_name in ('fee_discount_amount', 'fee_discount_state')), null;
insert into results select 'Z2 existing values were copied to the team-only table, nothing else',
  (select count(*) = 2 from public.loan_fee_discounts)
  and (select amount = 1 and state = 'attached' and user_id = pg_temp.u(81) from public.loan_fee_discounts where loan_id = pg_temp.u(981))
  and (select amount = 0.5 and state = 'top_up_pending' and user_id = pg_temp.u(82) from public.loan_fee_discounts where loan_id = pg_temp.u(982))
  and not exists (select 1 from public.loan_fee_discounts where loan_id = pg_temp.u(983)),
  (select string_agg(loan_id::text || '=' || coalesce(state, '-') || '/' || coalesce(amount::text, '-'), ',') from public.loan_fee_discounts);

-- 2. Nobody but the server reads or writes the table.
insert into results select 'Z3 the table: row level security on, no policy, no grant to anon / authenticated',
  (select relrowsecurity from pg_class where oid = 'public.loan_fee_discounts'::regclass)
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'loan_fee_discounts')
  and not has_table_privilege('authenticated', 'public.loan_fee_discounts', 'select')
  and not has_table_privilege('anon', 'public.loan_fee_discounts', 'select')
  and not has_table_privilege('authenticated', 'public.loan_fee_discounts', 'insert')
  and not has_table_privilege('authenticated', 'public.loan_fee_discounts', 'update')
  and not has_table_privilege('authenticated', 'public.loan_fee_discounts', 'delete')
  and not has_function_privilege('authenticated', 'public.fee_discount_loan_set(uuid, uuid, text, boolean, numeric)', 'execute'), null;
insert into results select 'Z4 a signed-in borrower cannot select it (even their own row)',
  not pg_temp.try_as(pg_temp.u(81), 'select * from public.loan_fee_discounts'), null;
insert into results select 'Z5 a loan row read by anyone carries no discount at all',
  (select not (to_jsonb(l) ?| array['fee_discount_amount', 'fee_discount_state']) from public.loans l where l.id = pg_temp.u(981)), null;

-- 3. The borrower's own view, and the lender's.
update public.loans set loan_status = 'Lent', lender_user_id = pg_temp.u(84), lender_wallet = '0x00000000000000000000000000000000000000aa',
       funded_at = now() - interval '9 days' where id = pg_temp.u(981);
insert into results select 'Z6 my_loan_fee_discounts: the borrower sees their loan''s discount',
  pg_temp.mine(pg_temp.u(81)) = pg_temp.u(981)::text || '=attached/1', pg_temp.mine(pg_temp.u(81));
insert into results select 'Z7 ...the lender who funded it too',
  pg_temp.mine(pg_temp.u(84)) = pg_temp.u(981)::text || '=attached/1', pg_temp.mine(pg_temp.u(84));
insert into results select 'Z8 ...anyone else sees nothing, and signed out nothing',
  pg_temp.mine(pg_temp.u(83)) = '' and pg_temp.mine(null) = '', null;
insert into results select 'Z9 anon cannot call it; signed-in users can',
  not has_function_privilege('anon', 'public.my_loan_fee_discounts()', 'execute')
  and has_function_privilege('authenticated', 'public.my_loan_fee_discounts()', 'execute'), null;

-- 4. The #1799 lesson: a borrower's own request still binds their hold (the trigger writes a table they can't).
select pg_temp.setting('fee_discount', 'on');
select pg_temp.setting('fee_discount_reserve_wallet', '0x00000000000000000000000000000000000000ee');
insert into public.users (id, cs, is_didit) values (pg_temp.u(85), 20, 'ACTIVE') on conflict (id) do nothing;
insert into public.fee_discount_credits (user_id, earned_loan_id, amount, expires_at) values (pg_temp.u(85), gen_random_uuid(), 1, now() + interval '60 days');
insert into public.loans (borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, due_date, repaid_at)
values (pg_temp.u(85), pg_temp.u(84), 20, 28, 28, 'Lent', 'Paid', now() - interval '40 days', now() - interval '45 days');
create temp table z_hold as select public.fee_discount_hold(pg_temp.u(85), 20, 22, false, 20000000, 50000000) h;
insert into results select 'Z10 (a hold to bind)', (select (h ->> 'ok')::boolean from z_hold), (select h::text from z_hold);
-- (each insert is its own statement: a check in the same statement could be read before the insert ran)
create temp table z11 as select pg_temp.try_as(pg_temp.u(85), format('insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, due_date) values (%L, %L, 20, 22, now() + interval ''30 days'')',
                                       pg_temp.u(985), pg_temp.u(85))) ok;
insert into results select 'Z11 the borrower''s own insert works and carries the discount (in the team-only table)',
  (select ok from z11)
  and (select state = 'attached' and amount = 1 from public.loan_fee_discounts where loan_id = pg_temp.u(985))
  and pg_temp.mine(pg_temp.u(85)) = pg_temp.u(985)::text || '=attached/1', pg_temp.mine(pg_temp.u(85));
-- a row left behind under an id (a deleted loan's) never rides onto a new request
delete from public.loans where id = pg_temp.u(982);
create temp table z12 as select pg_temp.try_as(pg_temp.u(82), format('insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, due_date) values (%L, %L, 20, 22, now() + interval ''30 days'')',
                                       pg_temp.u(982), pg_temp.u(82))) ok;
insert into results select 'Z12 a discount row left by a deleted loan is not given to a new loan with that id',
  (select ok from z12)
  and not exists (select 1 from public.loan_fee_discounts where loan_id = pg_temp.u(982)), null;

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Loans that already carry a discount in the old columns, before 20261130200000 moves them (made-up people).
alter table public.loans add column if not exists fee_discount_amount numeric;
alter table public.loans add column if not exists fee_discount_state text;
insert into public.users (id, cs, is_didit) values
  ('00000000-0000-0000-0000-000000000081', 20, 'ACTIVE'), ('00000000-0000-0000-0000-000000000082', 20, 'ACTIVE'),
  ('00000000-0000-0000-0000-000000000083', 20, 'ACTIVE'), ('00000000-0000-0000-0000-000000000084', 20, 'ACTIVE')
on conflict (id) do nothing;
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, due_date, fee_discount_amount, fee_discount_state) values
  ('00000000-0000-0000-0000-000000000981', '00000000-0000-0000-0000-000000000081', 20, 22, now() + interval '30 days', 1, 'attached'),
  ('00000000-0000-0000-0000-000000000982', '00000000-0000-0000-0000-000000000082', 20, 22, now() + interval '30 days', 0.5, 'top_up_pending'),
  ('00000000-0000-0000-0000-000000000983', '00000000-0000-0000-0000-000000000083', 20, 22, now() + interval '30 days', null, null);
\endif

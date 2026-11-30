-- Behaviour tests for migration 20261130090000_fee_discount.sql (fee discount with a reserve top-up).
--
-- Run against a THROWAWAY Postgres database only (never production). The \else part creates minimal stand-ins
-- for the Supabase pieces the migration needs (roles, auth.uid(), users, loans with row level security and the
-- real money-column lock, telegram_bot_settings, used_payment_hashes, admin_users). Then apply the migration
-- (twice, to show it is safe to re-run) and run the tests:
--
--   createdb feetest
--   psql -d feetest -f supabase/tests/fee_discount.test.sql                        -- creates the stand-ins
--   psql -d feetest -f supabase/migrations/20261130090000_fee_discount.sql
--   psql -d feetest -f supabase/migrations/20261130090000_fee_discount.sql
--   psql -d feetest -f supabase/migrations/20261130200000_fee_discount_private_columns.sql
--   psql -d feetest -f supabase/migrations/20261130200000_fee_discount_private_columns.sql
--   psql -d feetest -v run_tests=1 -f supabase/tests/fee_discount.test.sql
--
-- Since 20261130200000 a loan's discount is in public.loan_fee_discounts (team only), not on public.loans: the
-- checks read it with pg_temp.fd_state(loan) / pg_temp.fd_amount(loan). Who can read it: fee_discount_private.test.sql.
--
-- Expected final line: "N/N passed". Everyone here is made up (u1..u30). Time is moved by shifting stored
-- timestamps into the past, so nothing depends on the clock. pg_temp.pay() does what
-- public.record_loan_payment's repay branch does to the loans row (the same UPDATE), as the server.
--
-- What a single-session database cannot show: two transactions racing. "Never twice" is therefore also held by
-- unique indexes (one use per loan, one live use per credit, one live attempt per loan), which are tested here.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;

create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.setting(k text, v text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (k, v)
  on conflict (key) do update set value = excluded.value $$;
-- A funded loan (server side). due_in: days until due (negative = overdue).
create or replace function pg_temp.lent(p uuid, amount numeric, total numeric, due_in numeric default 20, lender text default '0x00000000000000000000000000000000000000aa')
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.loans (borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, loan_status, lender_wallet, due_date, funded_at)
  values (p, pg_temp.u(40), amount, total, 'Lent', lender, now() + make_interval(secs => (due_in * 86400)::int), now() - interval '10 days')
  returning id into v;
  return v;
end $$;
-- The repay branch of public.record_loan_payment: the same UPDATE.
create or replace function pg_temp.pay(p_loan uuid, p_paid numeric) returns public.loans language plpgsql as $$
declare v public.loans; v_new numeric; v_full boolean;
begin
  select * into v from public.loans where id = p_loan for update;
  v_new := least(coalesce(v.repaid_amount, 0) + p_paid, v.total_repayment_amount);
  v_full := v_new >= v.total_repayment_amount - 0.005;
  update public.loans
     set repaid_amount = case when v_full then total_repayment_amount else v_new end,
         repayment_status = (case when v_full then 'Paid' else 'Partial' end)::public.repayment_status,
         repaid_at = case when v_full then now() else repaid_at end
   where id = p_loan returning * into v;
  return v;
end $$;
-- Fund a request (what record_loan_payment 'fund' does).
create or replace function pg_temp.fund(p_loan uuid, lender text default '0x00000000000000000000000000000000000000aa') returns void language sql as $$
  update public.loans set loan_status = 'Lent', lender_user_id = pg_temp.u(40), lender_wallet = lender, funded_at = now() - interval '9 days' where id = p_loan $$;
-- The borrower's own insert, as the app does it (role authenticated).
create or replace function pg_temp.request(p uuid, amount numeric, total numeric, sched jsonb default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  perform pg_temp.as_user(p);
  set local role authenticated;
  insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, due_date, repayment_schedule)
  values (v, p, amount, total, now() + interval '30 days', sched);
  reset role;
  return v;
end $$;
-- A credit as if earned n days ago.
create or replace function pg_temp.credit(p uuid, days_ago numeric default 0) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.fee_discount_credits (user_id, earned_loan_id, amount, earned_at, expires_at)
  values (p, gen_random_uuid(), 1, now() - make_interval(secs => (days_ago * 86400)::int),
          now() - make_interval(secs => (days_ago * 86400)::int) + interval '60 days')
  returning id into v;
  return v;
end $$;
-- Fees already paid: one fully repaid old loan with this fee.
create or replace function pg_temp.paid_fee(p uuid, fee numeric) returns void language sql as $$
  insert into public.loans (borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, due_date, repaid_at)
  values (p, pg_temp.u(40), 20, 20 + fee, 20 + fee, 'Lent', 'Paid', now() - interval '40 days', now() - interval '45 days') $$;
create or replace function pg_temp.hold(p uuid, amount numeric default 20, total numeric default 22, split boolean default false,
                                        allowance bigint default 20000000, balance bigint default 50000000) returns jsonb language sql as $$
  select public.fee_discount_hold(p, amount, total, split, allowance, balance) $$;

-- Run a statement and say whether it worked (as the server, or as a signed-in borrower).
create or replace function pg_temp.try(q text) returns boolean language plpgsql as $$
begin execute q; return true; exception when others then return false; end $$;
create or replace function pg_temp.try_as(p uuid, q text) returns boolean language plpgsql as $$
declare ok boolean;
begin
  perform pg_temp.as_user(p);
  set local role authenticated;
  begin execute q; ok := true; exception when others then ok := false; end;
  reset role;
  return ok;
end $$;
-- A loan's discount (public.loan_fee_discounts; it used to be the loans columns fee_discount_state / _amount).
create or replace function pg_temp.fd_state(p uuid) returns text language sql stable as $$
  select d.state from public.loan_fee_discounts d where d.loan_id = p $$;
create or replace function pg_temp.fd_amount(p uuid) returns numeric language sql stable as $$
  select d.amount from public.loan_fee_discounts d where d.loan_id = p $$;
-- The server writing it directly (what "update public.loans set fee_discount_… " did in these checks).
create or replace function pg_temp.fd_put(p uuid, st text, amt numeric) returns void language sql as $$
  insert into public.loan_fee_discounts (loan_id, amount, state) values (p, amt, st)
  on conflict (loan_id) do update set amount = excluded.amount, state = excluded.state $$;

-- A discounted $20 → $22 loan for user n, funded (9 days ago) by an ordinary lender. paid = what the borrower pays now.
create or replace function pg_temp.discounted(n int, paid numeric default null, lender text default '0x00000000000000000000000000000000000000aa') returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.credit(pg_temp.u(n)); perform pg_temp.paid_fee(pg_temp.u(n), 8); perform pg_temp.hold(pg_temp.u(n));
  v := pg_temp.request(pg_temp.u(n), 20, 22);
  perform pg_temp.fund(v, lender);
  if paid is not null then perform pg_temp.pay(v, paid); end if;
  return v;
end $$;
-- "Today" as the app sees a due day: the UTC date equals today's date in Manila.
create or replace function pg_temp.manila_day(days int default 0) returns timestamptz language sql stable as $$
  select (((now() at time zone 'Asia/Manila')::date + days)::timestamp) at time zone 'UTC' $$;

insert into public.users (id, market, cs, is_didit) select pg_temp.u(n), null, 20, 'ACTIVE' from generate_series(1, 90) n;
update public.users set market = 'ID' where id = pg_temp.u(9);
insert into public.admin_users (user_id, role, active) values (pg_temp.u(38), 'owner', true), (pg_temp.u(39), 'support', true);
select pg_temp.setting('fee_discount_reserve_wallet', '0x00000000000000000000000000000000000000ee');
select pg_temp.setting('fee_discount_spender_wallet', '0x00000000000000000000000000000000000000cc');

-- ════ A. Switch off: nothing changes ═════════════════════════════════════════════════════════════════════
insert into results select 'A1 default switch is off', public.fee_discount_setting('fee_discount') = 'off', null;
create temp table a as select pg_temp.lent(pg_temp.u(1), 20, 22) id;
create temp table a_paid as select * from pg_temp.pay((select id from a), 22);
insert into results select 'A2 off: early full repay earns nothing',
  not exists (select 1 from public.fee_discount_credits), null;
insert into results select 'A3 off: loan closes as before',
  (select repayment_status::text = 'Paid' and repaid_amount = 22 and pg_temp.fd_state(id) is null and pg_temp.fd_amount(id) is null from a_paid), null;
create temp table a2 as select pg_temp.lent(pg_temp.u(1), 20, 22) id;
insert into results select 'A4 off: $21 of $22 stays Partial with $21 recorded',
  (select repayment_status::text = 'Partial' and repaid_amount = 21 and repaid_at is null from pg_temp.pay((select id from a2), 21)), null;
insert into results select 'A5 off: hold says off', pg_temp.hold(pg_temp.u(1)) = '{"ok": false, "reason": "off"}'::jsonb, null;
select pg_temp.as_user(pg_temp.u(1));
set role authenticated;
insert into results select 'A6 off: my_fee_discount says not enabled',
  public.my_fee_discount() = '{"enabled": false, "available": false}'::jsonb, public.my_fee_discount()::text;
reset role;
create temp table a_req as select pg_temp.request(pg_temp.u(1), 20, 22) id;
insert into results select 'A7 off: a request is inserted with no discount',
  (select pg_temp.fd_amount(id) is null and pg_temp.fd_state(id) is null and loan_status::text = 'Requested' from public.loans where id = (select id from a_req)), null;
insert into results select 'A8 off: no ledger rows at all',
  not exists (select 1 from public.fee_discount_events) and not exists (select 1 from public.fee_discount_uses), null;
-- A credit that exists from before the switch went off is not offered while it is off.
create temp table a_c as select pg_temp.credit(pg_temp.u(2)) id;
insert into results select 'A9 off: an existing credit is not offered', pg_temp.hold(pg_temp.u(2)) ->> 'reason' = 'off', null;
-- (clean up in an order that also works if the switch wrongly let something through: the count then tells)
delete from public.fee_discount_uses;
delete from public.fee_discount_credits;

-- ════ B. Test mode: only listed people ════════════════════════════════════════════════════════════════════
select pg_temp.setting('fee_discount', 'test');
select pg_temp.setting('fee_discount_test_user_ids', pg_temp.u(3)::text || ', ' || pg_temp.u(4)::text);
create temp table b as select pg_temp.lent(pg_temp.u(3), 20, 22) listed, pg_temp.lent(pg_temp.u(5), 20, 22) unlisted;
select pg_temp.pay((select listed from b), 22);
select pg_temp.pay((select unlisted from b), 22);
insert into results select 'B1 test: listed person earns', exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(3)), null;
insert into results select 'B2 test: unlisted person does not', not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(5)), null;
insert into results select 'B3 test: enabled_for follows the list (spaces ignored)',
  public.fee_discount_enabled_for(pg_temp.u(4)) and not public.fee_discount_enabled_for(pg_temp.u(5)) and not public.fee_discount_enabled_for(null), null;
select pg_temp.setting('fee_discount', 'banana');
insert into results select 'B4 unreadable switch value = off', not public.fee_discount_enabled_for(pg_temp.u(3)), null;

-- ════ C. Earning ══════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.setting('fee_discount', 'on');
insert into results select 'C1 earned: $1, expires 60 days after',
  (select amount = 1 and expires_at - earned_at = interval '60 days' from public.fee_discount_credits where user_id = pg_temp.u(3)), null;
insert into results select 'C2 ledger has the earned row',
  exists (select 1 from public.fee_discount_events where kind = 'earned' and user_id = pg_temp.u(3) and amount = 1), null;
-- second early repay within 30 days: no second credit
create temp table c as select pg_temp.lent(pg_temp.u(3), 20, 22) id;
select pg_temp.pay((select id from c), 22);
insert into results select 'C3 one per rolling 30 days', (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(3)), null;
update public.fee_discount_credits set earned_at = now() - interval '31 days', expires_at = now() + interval '29 days' where user_id = pg_temp.u(3);
create temp table c2 as select pg_temp.lent(pg_temp.u(3), 20, 22) id;
select pg_temp.pay((select id from c2), 22);
insert into results select 'C4 31 days later: a new one', (select count(*) = 2 from public.fee_discount_credits where user_id = pg_temp.u(3)), null;
-- late / on the due moment: nothing
create temp table c3 as select pg_temp.lent(pg_temp.u(6), 20, 22, -1) id;
select pg_temp.pay((select id from c3), 22);
insert into results select 'C5 repaid after the due date: nothing', not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(6)), null;
-- partial payment: nothing
create temp table c4 as select pg_temp.lent(pg_temp.u(7), 20, 22) id;
select pg_temp.pay((select id from c4), 10);
insert into results select 'C6 part payment: nothing', not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(7)), null;
select pg_temp.pay((select id from c4), 12);
insert into results select 'C7 then the rest, still early: earned', (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(7)), null;
-- Indonesia: never
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, market, due_date, funded_at)
values (pg_temp.u(900), pg_temp.u(9), 20, 22, 'Lent', 'ID', now() + interval '10 days', now() - interval '10 days');
select pg_temp.pay(pg_temp.u(900), 22);
insert into results select 'C8 Indonesia loan: nothing', not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(9)), null;
-- refunded loan closed by an admin: nothing
create temp table c5 as select pg_temp.lent(pg_temp.u(8), 20, 22) id;
update public.loans set refunded_at = now(), repayment_status = 'Paid', repaid_amount = 22 where id = (select id from c5);
insert into results select 'C9 refunded loan: nothing', not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(8)), null;
-- an already Paid loan touched again: nothing new
update public.loans set repaid_at = now() where id = (select id from c2);
insert into results select 'C10 touching a Paid loan again earns nothing', (select count(*) = 2 from public.fee_discount_credits where user_id = pg_temp.u(3)), null;

-- ════ D. my_fee_discount (as the borrower) ════════════════════════════════════════════════════════════════
select pg_temp.as_user(pg_temp.u(7));
set role authenticated;
create temp table d as select public.my_fee_discount() r;
reset role;
insert into results select 'D1 available, $1, with the loan that earned it',
  (select (r ->> 'available')::boolean and (r ->> 'amount')::numeric = 1 and r ->> 'earned_loan_id' = (select id::text from c4)
          and (r ->> 'expires_at')::timestamptz > now() + interval '59 days' from d), (select r::text from d);
select pg_temp.as_user(pg_temp.u(10));
set role authenticated;
insert into results select 'D2 someone with none: enabled, not available',
  (public.my_fee_discount() ->> 'enabled')::boolean and not (public.my_fee_discount() ->> 'available')::boolean, null;
reset role;

-- ════ E. Holding: who gets one ════════════════════════════════════════════════════════════════════════════
-- u11: credit, $2 of fees paid → lifetime room = 1
select pg_temp.credit(pg_temp.u(11)); select pg_temp.paid_fee(pg_temp.u(11), 2);
create temp table e1 as select pg_temp.hold(pg_temp.u(11)) r;
insert into results select 'E1 hold ok: $1 for 30 minutes',
  (select (r ->> 'ok')::boolean and (r ->> 'amount')::numeric = 1 and (r ->> 'expires_at')::timestamptz between now() + interval '29 minutes' and now() + interval '31 minutes' from e1), (select r::text from e1);
insert into results select 'E2 asking again refreshes the same hold',
  (pg_temp.hold(pg_temp.u(11)) ->> 'hold_id') = (select r ->> 'hold_id' from e1)
  and (select count(*) = 1 from public.fee_discount_uses where user_id = pg_temp.u(11)), null;
insert into results select 'E3 $10 loan, $1 fee: discount would be more than half the fee',
  pg_temp.hold(pg_temp.u(11), 10, 11) ->> 'reason' = 'fee_too_small', null;
insert into results select 'E4 ...and that refusal drops the older hold',
  (select state = 'void' from public.fee_discount_uses where user_id = pg_temp.u(11)), null;
insert into results select 'E5 two-payment loan: no', pg_temp.hold(pg_temp.u(11), 80, 88, true) ->> 'reason' = 'two_payments', null;
insert into results select 'E6 $80 single payment: yes', (pg_temp.hold(pg_temp.u(11), 80, 88) ->> 'ok')::boolean, null;
-- no fees paid yet → lifetime
select pg_temp.credit(pg_temp.u(12));
insert into results select 'E7 no fees paid yet: no (never free money)', pg_temp.hold(pg_temp.u(12)) ->> 'reason' = 'lifetime', null;
select pg_temp.paid_fee(pg_temp.u(12), 1.5);
insert into results select 'E8 $1.50 of fees paid: half is $0.75, still no', pg_temp.hold(pg_temp.u(12)) ->> 'reason' = 'lifetime', null;
select pg_temp.paid_fee(pg_temp.u(12), 0.5);
insert into results select 'E9 $2 of fees paid: yes', (pg_temp.hold(pg_temp.u(12)) ->> 'ok')::boolean, null;
-- fees on a loan whose interest was handed back, a refunded loan, an Indonesia loan don't count
select pg_temp.credit(pg_temp.u(13));
insert into public.loans (borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, due_date, interest_returned_at, refunded_at, market, is_test) values
  (pg_temp.u(13), pg_temp.u(40), 20, 22, 22, 'Lent', 'Paid', now() - interval '40 days', now(), null, null, false),
  (pg_temp.u(13), pg_temp.u(40), 20, 22, 22, 'Lent', 'Paid', now() - interval '40 days', null, now(), null, false),
  (pg_temp.u(13), pg_temp.u(40), 20, 22, 22, 'Lent', 'Paid', now() - interval '40 days', null, null, 'ID', false),
  (pg_temp.u(13), pg_temp.u(40), 20, 22, 22, 'Lent', 'Paid', now() - interval '40 days', null, null, null, true),
  (pg_temp.u(13), null, 20, 22, 22, 'Lent', 'Paid', now() - interval '40 days', null, null, null, false),
  (pg_temp.u(13), pg_temp.u(40), 20, 22, 10, 'Lent', 'Partial', now() + interval '40 days', null, null, null, false);
insert into results select 'E10 returned interest, refunds, Indonesia, test, lender-less and unpaid loans are not "fees paid"',
  pg_temp.hold(pg_temp.u(13)) ->> 'reason' = 'lifetime', null;
-- overdue
select pg_temp.credit(pg_temp.u(14)); select pg_temp.paid_fee(pg_temp.u(14), 4);
create temp table e_over as select pg_temp.lent(pg_temp.u(14), 20, 22, -2) id;
insert into results select 'E11 an overdue loan: no', pg_temp.hold(pg_temp.u(14)) ->> 'reason' = 'overdue', null;
select pg_temp.pay((select id from e_over), 22);
insert into results select 'E12 overdue loan repaid: yes', (pg_temp.hold(pg_temp.u(14)) ->> 'ok')::boolean, null;
-- expired credit
select pg_temp.credit(pg_temp.u(15), 61); select pg_temp.paid_fee(pg_temp.u(15), 4);
insert into results select 'E13 credit older than 60 days: none', pg_temp.hold(pg_temp.u(15)) ->> 'reason' = 'none', null;
insert into results select 'E14 ...and the ledger says expired',
  exists (select 1 from public.fee_discount_events where kind = 'expired' and user_id = pg_temp.u(15)), null;
select pg_temp.credit(pg_temp.u(15), 59.9);
insert into results select 'E15 credit 59.9 days old: still good', (pg_temp.hold(pg_temp.u(15)) ->> 'ok')::boolean, null;
-- Indonesia borrower
select pg_temp.credit(pg_temp.u(9)); select pg_temp.paid_fee(pg_temp.u(9), 4);
insert into results select 'E16 Indonesia borrower: no', pg_temp.hold(pg_temp.u(9)) ->> 'reason' = 'market', null;
-- reserve
select pg_temp.credit(pg_temp.u(16)); select pg_temp.paid_fee(pg_temp.u(16), 4);
insert into results select 'E17 nothing approved: no', pg_temp.hold(pg_temp.u(16), 20, 22, false, 0, 50000000) ->> 'reason' = 'reserve', null;
insert into results select 'E18 approved but the wallet is empty: no', pg_temp.hold(pg_temp.u(16), 20, 22, false, 50000000, 999999) ->> 'reason' = 'reserve', null;
select pg_temp.setting('fee_discount_reserve_wallet', '');
insert into results select 'E19 no reserve wallet set: no', pg_temp.hold(pg_temp.u(16)) ->> 'reason' = 'no_reserve', null;
select pg_temp.setting('fee_discount_reserve_wallet', '0x00000000000000000000000000000000000000ee');
select pg_temp.setting('fee_discount_max_top_up', '0.5');
insert into results select 'E20 discount above the max per top-up: no', pg_temp.hold(pg_temp.u(16)) ->> 'reason' = 'over_max', null;
select pg_temp.setting('fee_discount_max_top_up', '2');
update public.fee_discount_uses set state = 'void' where state = 'held';

-- ════ F. Two people, one dollar left ══════════════════════════════════════════════════════════════════════
select pg_temp.credit(pg_temp.u(17)); select pg_temp.paid_fee(pg_temp.u(17), 4);
select pg_temp.credit(pg_temp.u(18)); select pg_temp.paid_fee(pg_temp.u(18), 4);
create temp table f1 as select pg_temp.hold(pg_temp.u(17), 20, 22, false, 1000000, 50000000) r;
create temp table f2 as select pg_temp.hold(pg_temp.u(18), 20, 22, false, 1000000, 50000000) r;
insert into results select 'F1 first gets the last dollar', (select (r ->> 'ok')::boolean from f1), null;
insert into results select 'F2 second is told no', (select r ->> 'reason' = 'reserve' from f2), (select r::text from f2);
insert into results select 'F3 committed = $1', public.fee_discount_committed() = 1, public.fee_discount_committed()::text;
update public.fee_discount_uses set hold_expires_at = now() - interval '1 minute' where user_id = pg_temp.u(17) and state = 'held';
insert into results select 'F4 after the first hold lapses, the second gets it',
  (pg_temp.hold(pg_temp.u(18), 20, 22, false, 1000000, 50000000) ->> 'ok')::boolean, null;
insert into results select 'F5 the lapsed hold is void and its credit is free again',
  (select state = 'void' from public.fee_discount_uses where user_id = pg_temp.u(17))
  and (public.fee_discount_available_credit(pg_temp.u(17))).id is not null, null;
-- a discount attached to an open loan still counts against the reserve
create temp table f_req as select pg_temp.request(pg_temp.u(18), 20, 22) id;
insert into results select 'F6 attached to a request: still $1 committed, first person still refused',
  public.fee_discount_committed() = 1 and pg_temp.hold(pg_temp.u(17), 20, 22, false, 1000000, 50000000) ->> 'reason' = 'reserve', null;
insert into results select 'F7 a second use on the same credit is refused by the index',
  not pg_temp.try($q$insert into public.fee_discount_uses (credit_id, user_id, amount, state)
     select credit_id, user_id, 1, 'attached' from public.fee_discount_uses where state = 'attached' limit 1$q$), null;

-- ════ G. The request insert, as the borrower ══════════════════════════════════════════════════════════════
insert into results select 'G0 authenticated has no access to app_private, the tables, or the server functions',
  not has_schema_privilege('authenticated', 'app_private', 'usage')
  and not has_table_privilege('authenticated', 'public.fee_discount_uses', 'select')
  and not has_table_privilege('authenticated', 'public.fee_discount_credits', 'select')
  and not has_table_privilege('authenticated', 'public.fee_discount_events', 'insert')
  and not has_table_privilege('authenticated', 'public.fee_discount_top_up_attempts', 'insert')
  and not has_function_privilege('authenticated', 'public.fee_discount_hold(uuid, numeric, numeric, boolean, bigint, bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.fee_discount_claim_top_up(uuid, bigint, bigint, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.fee_discount_attempt_result(uuid, text, text, text, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.fee_discount_setting(text)', 'execute')
  and not has_function_privilege('anon', 'public.my_fee_discount()', 'execute')
  and has_function_privilege('authenticated', 'public.my_fee_discount()', 'execute'), null;
insert into results select 'G1 with a hold: the request carries the discount',
  (select pg_temp.fd_amount(id) = 1 and pg_temp.fd_state(id) = 'attached' and total_repayment_amount = 22 from public.loans where id = (select id from f_req)), null;
insert into results select 'G2 the use is attached to that loan, and the ledger says so',
  (select state = 'attached' and hold_expires_at is null from public.fee_discount_uses where loan_id = (select id from f_req))
  and exists (select 1 from public.fee_discount_events where kind = 'attached' and loan_id = (select id from f_req)), null;
-- without a hold, and trying to set the discount by hand
select pg_temp.as_user(pg_temp.u(19));
set role authenticated;
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, due_date)
values (pg_temp.u(901), pg_temp.u(19), 20, 22, now() + interval '30 days');
reset role;
insert into results select 'G3 no hold: inserted with no discount, and a hand-set discount is refused',
  pg_temp.fd_amount(pg_temp.u(901)) is null and pg_temp.fd_state(pg_temp.u(901)) is null
  and not pg_temp.try_as(pg_temp.u(19), format('insert into public.loan_fee_discounts (loan_id, amount, state) values (%L, 5, %L)', pg_temp.u(901), 'attached')), null;
select pg_temp.as_user(pg_temp.u(19));
set role authenticated;
update public.loans set loan_reason = 'x' where id = pg_temp.u(901);
reset role;
insert into results select 'G4 a borrower update cannot set the discount (the rest of the update goes through)',
  pg_temp.fd_amount(pg_temp.u(901)) is null and pg_temp.fd_state(pg_temp.u(901)) is null
  and (select loan_reason = 'x' from public.loans where id = pg_temp.u(901))
  and not pg_temp.try_as(pg_temp.u(19), format('update public.loan_fee_discounts set amount = 1, state = %L where loan_id = %L', 'attached', pg_temp.u(901))), null;
insert into results select 'G5 a borrower cannot write repaid_amount at all (money lock raises)',
  not pg_temp.try_as(pg_temp.u(19), format('update public.loans set repaid_amount = 21 where id = %L', pg_temp.u(901))), null;
-- a hold that doesn't fit the request is not bound: two payments, small fee
select pg_temp.credit(pg_temp.u(20)); select pg_temp.paid_fee(pg_temp.u(20), 8);
select pg_temp.hold(pg_temp.u(20), 80, 88);
create temp table g_split as select pg_temp.request(pg_temp.u(20), 80, 88, '[{"due":"2026-12-15","amount":44},{"due":"2026-12-30","amount":44}]'::jsonb) id;
insert into results select 'G6 two-payment request: not attached, the hold just stays a hold',
  (select pg_temp.fd_state(id) is null from public.loans where id = (select id from g_split))
  and (select state = 'held' from public.fee_discount_uses where user_id = pg_temp.u(20)), null;
create temp table g_small as select pg_temp.request(pg_temp.u(20), 10, 11) id;
insert into results select 'G7 $1-fee request: not attached',
  (select pg_temp.fd_state(id) is null from public.loans where id = (select id from g_small)), null;
-- an internal error is swallowed: the request is inserted untouched
alter table public.fee_discount_events add constraint boom check (kind <> 'attached') not valid;
create temp table g_err as select pg_temp.request(pg_temp.u(20), 20, 22) id;
alter table public.fee_discount_events drop constraint boom;
insert into results select 'G8 internal error: request still inserted, with no discount',
  (select loan_status::text = 'Requested' and pg_temp.fd_amount(id) is null and pg_temp.fd_state(id) is null and total_repayment_amount = 22
     from public.loans where id = (select id from g_err)), null;
insert into results select 'G9 ...and the hold is left as it was (nothing half-written)',
  (select state = 'held' and loan_id is null from public.fee_discount_uses where user_id = pg_temp.u(20)), null;
create temp table g_ok as select pg_temp.request(pg_temp.u(20), 20, 22) id;
insert into results select 'G10 next request binds it', (select pg_temp.fd_state(id) = 'attached' from public.loans where id = (select id from g_ok)), null;
-- Indonesia loan row never binds, even with a hold row forced in
select pg_temp.credit(pg_temp.u(21));
insert into public.fee_discount_uses (credit_id, user_id, amount, state, hold_expires_at)
select id, user_id, 1, 'held', now() + interval '10 minutes' from public.fee_discount_credits where user_id = pg_temp.u(21);
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, market, due_date)
values (pg_temp.u(902), pg_temp.u(21), 20, 22, 'ID', now() + interval '30 days');
insert into results select 'G11 Indonesia loan row: never attached', (select pg_temp.fd_state(id) is null from public.loans where id = pg_temp.u(902)), null;

-- ════ H. Repaying a discounted loan ═══════════════════════════════════════════════════════════════════════
-- u18's request f_req ($20 → $22, −$1) gets funded by an ordinary lender.
select pg_temp.fund((select id from f_req));
create temp table h_part as select * from pg_temp.pay((select id from f_req), 10);
insert into results select 'H1 $10 of $22: Partial, nothing else changes',
  (select repayment_status::text = 'Partial' and repaid_amount = 10 and pg_temp.fd_state(id) = 'attached' from h_part), null;
create temp table h_paid as select * from pg_temp.pay((select id from f_req), 11);
insert into results select 'H2 $21 paid in all: the loan is Paid in full ($22 recorded), now',
  (select repayment_status::text = 'Paid' and repaid_amount = 22 and total_repayment_amount = 22 and repaid_at is not null
          and credit_limit_at_repayment = 20 and pg_temp.fd_state(id) = 'top_up_pending' and pg_temp.fd_amount(id) = 1 from h_paid),
  (select to_jsonb(h_paid)::text from h_paid);
insert into results select 'H3 the use: borrower paid $21, $1 owed by the reserve to the lender wallet',
  (select state = 'top_up_pending' and borrower_paid = 21 and top_up_amount = 1 and destination = '0x00000000000000000000000000000000000000aa'
          and reserve_wallet = '0x00000000000000000000000000000000000000ee' from public.fee_discount_uses where loan_id = (select id from f_req)), null;
insert into results select 'H4 ledger: used + top_up_pending',
  (select count(*) = 2 from public.fee_discount_events where loan_id = (select id from f_req) and kind in ('used', 'top_up_pending')), null;
insert into results select 'H5 no overdue for them, and the credit is spent',
  not public.fee_discount_has_overdue(pg_temp.u(18)) and (public.fee_discount_available_credit(pg_temp.u(18))).id is null, null;
-- THE guard: a loan WITHOUT a discount is never closed by a part payment, switch on
create temp table h_plain as select pg_temp.lent(pg_temp.u(22), 20, 22) id;
insert into results select 'H6 switch on, no discount: $21 of $22 stays Partial',
  (select repayment_status::text = 'Partial' and repaid_amount = 21 and repaid_at is null and pg_temp.fd_state(id) is null from pg_temp.pay((select id from h_plain), 21)), null;
-- a loan whose column says attached but with no use row behind it: the table is the authority
create temp table h_fake as select pg_temp.lent(pg_temp.u(22), 20, 22) id;
select pg_temp.fd_put((select id from h_fake), 'attached', 1);
insert into results select 'H7 column says attached but no use row: stays Partial',
  (select repayment_status::text = 'Partial' and repaid_amount = 21 from pg_temp.pay((select id from h_fake), 21)), null;
-- pays more than needed but less than the total: only the gap is topped up
select pg_temp.credit(pg_temp.u(23)); select pg_temp.paid_fee(pg_temp.u(23), 8); select pg_temp.hold(pg_temp.u(23));
create temp table h_gap as select pg_temp.request(pg_temp.u(23), 20, 22) id;
select pg_temp.fund((select id from h_gap));
select pg_temp.pay((select id from h_gap), 21.5);
insert into results select 'H8 paid $21.50: Paid, top-up is the $0.50 gap',
  (select state = 'top_up_pending' and top_up_amount = 0.5 and borrower_paid = 21.5 from public.fee_discount_uses where loan_id = (select id from h_gap)), null;
-- pays the full total anyway: released, credit back
select pg_temp.credit(pg_temp.u(24)); select pg_temp.paid_fee(pg_temp.u(24), 8); select pg_temp.hold(pg_temp.u(24));
create temp table h_full as select pg_temp.request(pg_temp.u(24), 20, 22) id;
select pg_temp.fund((select id from h_full));
create temp table h_full_paid as select * from pg_temp.pay((select id from h_full), 22);
insert into results select 'H9 paid the full $22: released, no top-up',
  (select repayment_status::text = 'Paid' and pg_temp.fd_state(id) = 'released' from h_full_paid)
  and (select state = 'released' and top_up_amount = 0 from public.fee_discount_uses where loan_id = (select id from h_full)), null;
insert into results select 'H10 ...and the credit is theirs again, unused',
  (public.fee_discount_available_credit(pg_temp.u(24))).id is not null
  and (pg_temp.hold(pg_temp.u(24)) ->> 'ok')::boolean, null;
-- lender wallet IS the reserve: absorbed
select pg_temp.credit(pg_temp.u(25)); select pg_temp.paid_fee(pg_temp.u(25), 8); select pg_temp.hold(pg_temp.u(25));
create temp table h_abs as select pg_temp.request(pg_temp.u(25), 20, 22) id;
select pg_temp.fund((select id from h_abs), '0x00000000000000000000000000000000000000EE');
create temp table h_abs_paid as select * from pg_temp.pay((select id from h_abs), 21);
insert into results select 'H11 lender wallet is the reserve: Paid, absorbed, nothing to send',
  (select repayment_status::text = 'Paid' and repaid_amount = 22 and pg_temp.fd_state(id) = 'absorbed' from h_abs_paid)
  and (select state = 'absorbed' and top_up_amount = 1 and settled_at is not null from public.fee_discount_uses where loan_id = (select id from h_abs))
  and exists (select 1 from public.fee_discount_events where kind = 'absorbed' and loan_id = (select id from h_abs)), null;
insert into results select 'H12 an absorbed loan cannot be claimed for a top-up',
  public.fee_discount_claim_top_up((select id from h_abs), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'not_pending', null;
-- switch goes off after attaching: the attached discount is still honoured
select pg_temp.credit(pg_temp.u(26)); select pg_temp.paid_fee(pg_temp.u(26), 8); select pg_temp.hold(pg_temp.u(26));
create temp table h_off as select pg_temp.request(pg_temp.u(26), 20, 22) id;
select pg_temp.fund((select id from h_off));
select pg_temp.setting('fee_discount', 'off');
create temp table h_off_paid as select * from pg_temp.pay((select id from h_off), 21);
insert into results select 'H13 switched off after attaching: still closes at $21 (they were shown that fee)',
  (select repayment_status::text = 'Paid' and pg_temp.fd_state(id) = 'top_up_pending' from h_off_paid), null;
insert into results select 'H14 ...but nothing new is earned while off',
  not exists (select 1 from public.fee_discount_credits where earned_loan_id = (select id from h_off)), null;
select pg_temp.setting('fee_discount', 'on');
-- a late payment on a discounted loan still closes at total − discount (and earns nothing)
select pg_temp.credit(pg_temp.u(27)); select pg_temp.paid_fee(pg_temp.u(27), 8); select pg_temp.hold(pg_temp.u(27));
create temp table h_late as select pg_temp.request(pg_temp.u(27), 20, 22) id;
select pg_temp.fund((select id from h_late));
update public.loans set due_date = now() - interval '3 days' where id = (select id from h_late);
select pg_temp.pay((select id from h_late), 21);
insert into results select 'H15 paid late: still closes at $21, earns nothing',
  (select repayment_status::text = 'Paid' and pg_temp.fd_state(id) = 'top_up_pending' from public.loans where id = (select id from h_late))
  and not exists (select 1 from public.fee_discount_credits where earned_loan_id = (select id from h_late)), null;
-- an internal error at repayment (the ledger insert fails): the borrower must not be stranded
select pg_temp.credit(pg_temp.u(28)); select pg_temp.paid_fee(pg_temp.u(28), 8); select pg_temp.hold(pg_temp.u(28));
create temp table h_err as select pg_temp.request(pg_temp.u(28), 20, 22) id;
select pg_temp.fund((select id from h_err));
alter table public.fee_discount_events add constraint boom check (kind <> 'used') not valid;
-- (the discount state is read as it was right after this payment: it lives in its own table now, not on the row)
create temp table h_err_part as select *, pg_temp.fd_state(id) fd_state_then from pg_temp.pay((select id from h_err), 10);
create temp table h_err_paid as select * from pg_temp.pay((select id from h_err), 11);
insert into results select 'H16 internal error on a part payment: recorded exactly as written ($10, Partial)',
  (select repayment_status::text = 'Partial' and repaid_amount = 10 and fd_state_then = 'attached' from h_err_part), null;
insert into results select 'H16a internal error when their side is paid: the loan STILL closes in full ($22, Paid, repaid_at), top-up pending',
  (select repayment_status::text = 'Paid' and repaid_amount = 22 and repaid_at is not null and credit_limit_at_repayment = 20
          and pg_temp.fd_state(id) = 'top_up_pending' and pg_temp.fd_amount(id) = 1 from h_err_paid), (select to_jsonb(h_err_paid)::text from h_err_paid);
insert into results select 'H16b one error row says so; nothing half-written (the use is still attached)',
  (select count(*) = 1 from public.fee_discount_errors where loan_id = (select id from h_err) and place = 'repayment'
      and (detail ->> 'closed_for_borrower')::boolean and (detail ->> 'borrower_paid')::numeric = 21 and (detail ->> 'top_up')::numeric = 1)
  and (select state = 'attached' from public.fee_discount_uses where loan_id = (select id from h_err)), null;
insert into results select 'H16c the borrower is not overdue and the loan is not open',
  not public.fee_discount_has_overdue(pg_temp.u(28))
  and not exists (select 1 from public.loans where id = (select id from h_err) and repayment_status::text <> 'Paid'), null;
select public.fee_discount_sweep();
insert into results select 'H16d the housekeeping sweep does not "release" it',
  (select state = 'attached' from public.fee_discount_uses where loan_id = (select id from h_err)), null;
alter table public.fee_discount_events drop constraint boom;
create temp table h_rep as select public.fee_discount_repair() r;
insert into results select 'H16e repair: the use becomes top_up_pending ($1 to the lender wallet) and the normal sender can claim it',
  (select (r ->> 'finished')::int = 1 from h_rep)
  and (select state = 'top_up_pending' and top_up_amount = 1 and borrower_paid = 21 and destination = '0x00000000000000000000000000000000000000aa'
         from public.fee_discount_uses where loan_id = (select id from h_err))
  and exists (select 1 from public.fee_discount_events where kind = 'repaired' and loan_id = (select id from h_err)), (select r::text from h_rep);
insert into results select 'H16f repair again: nothing more to do',
  public.fee_discount_repair() = '{"closed": 0, "finished": 0, "orphans": 0}'::jsonb, null;
-- stuck another way: their side is paid but the loan was left Partial (e.g. the trigger was off)
create temp table h_stuck as select pg_temp.discounted(41) id;
alter table public.loans disable trigger aa_fee_discount_on_repayment;
update public.loans set repaid_amount = 21, repayment_status = 'Partial' where id = (select id from h_stuck);
alter table public.loans enable trigger aa_fee_discount_on_repayment;
update public.loans set due_date = now() - interval '3 days' where id = (select id from h_stuck);
insert into results select 'H16g (before repair) such a loan would read as overdue',
  public.fee_discount_has_overdue(pg_temp.u(41)), null;
-- A stand-in for the triggers that listen for the close with AFTER UPDATE OF repayment_status (loan state
-- events, risk, the pace engine's trg_pace_repaid): they only fire when the statement names the column.
create temp table t_paid_seen (loan_id uuid);
create or replace function pg_temp.t_paid_seen_fn() returns trigger language plpgsql as $$
begin insert into t_paid_seen values (new.id); return null; end $$;
create trigger t_paid_seen after update of repayment_status on public.loans for each row
  when (new.repayment_status::text = 'Paid' and old.repayment_status::text is distinct from 'Paid')
  execute function pg_temp.t_paid_seen_fn();
create temp table h_rep2 as select public.fee_discount_repair() r;
insert into results select 'H16h repair closes it the normal way: Paid in full, top-up pending, no longer overdue',
  (select (r ->> 'closed')::int = 1 from h_rep2)
  and (select repayment_status::text = 'Paid' and repaid_amount = 22 and pg_temp.fd_state(id) = 'top_up_pending' from public.loans where id = (select id from h_stuck))
  and (select state = 'top_up_pending' and top_up_amount = 1 from public.fee_discount_uses where loan_id = (select id from h_stuck))
  and not public.fee_discount_has_overdue(pg_temp.u(41)), (select r::text from h_rep2);
insert into results select 'H16i a repair close is seen by AFTER UPDATE OF repayment_status triggers (pace, loan state events)',
  (select count(*) = 1 from t_paid_seen where loan_id = (select id from h_stuck)), (select count(*)::text from t_paid_seen);
drop trigger t_paid_seen on public.loans;
-- a loan that says top_up_pending with no discount row behind it: logged once for a person
create temp table h_orphan as select pg_temp.lent(pg_temp.u(42), 20, 22) id;
select pg_temp.fd_put((select id from h_orphan), 'top_up_pending', 1);
insert into results select 'H16i an orphan is logged once, not sent',
  (public.fee_discount_repair() ->> 'orphans')::int = 1 and (public.fee_discount_repair() ->> 'orphans')::int = 0
  and public.fee_discount_claim_top_up((select id from h_orphan), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'no_discount', null;
-- refunded loan: discount not applied
select pg_temp.credit(pg_temp.u(29)); select pg_temp.paid_fee(pg_temp.u(29), 8); select pg_temp.hold(pg_temp.u(29));
create temp table h_ref as select pg_temp.request(pg_temp.u(29), 20, 22) id;
select pg_temp.fund((select id from h_ref));
update public.loans set refunded_at = now() where id = (select id from h_ref);
insert into results select 'H17 refunded loan: a $21 payment does not close it',
  (select repayment_status::text = 'Partial' from pg_temp.pay((select id from h_ref), 21)), null;
-- a discounted loan paid early can itself earn the next credit (30 days after the last)
insert into results select 'H18 discounted loan repaid early earns (first credit was 0 days ago → not yet for u18)',
  (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(18)), null;
insert into results select 'H19 u23 had a credit earned today: the discounted loan earns no second one within 30 days',
  (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(23)), null;

-- ════ I. The top-up claim ═════════════════════════════════════════════════════════════════════════════════
-- f_req: u18, $1 pending to 0x…aa.
insert into results select 'I1 wrong spender is refused',
  public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000dd') ->> 'error' = 'spender_mismatch', null;
insert into results select 'I2 first refusal asks for one alert; the next does not',
  (public.fee_discount_claim_top_up((select id from h_late), 0, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'alert')::boolean
  and not (public.fee_discount_claim_top_up((select id from h_late), 0, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'alert')::boolean, null;
insert into results select 'I3 allowance too low', public.fee_discount_claim_top_up((select id from f_req), 999999, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'allowance_low', null;
insert into results select 'I4 balance too low', public.fee_discount_claim_top_up((select id from f_req), 20000000, 999999, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'balance_low', null;
insert into results select 'I5 refused claims leave it pending with the reason, no attempt row',
  (select state = 'top_up_pending' and last_error = 'balance_low' from public.fee_discount_uses where loan_id = (select id from f_req))
  and not exists (select 1 from public.fee_discount_top_up_attempts), null;
select pg_temp.setting('fee_discount_max_top_up', '0.75');
insert into results select 'I6 above the max per top-up', public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'over_max', null;
insert into results select 'I7 ...while a $0.50 top-up fits under it',
  public.fee_discount_claim_top_up((select id from h_gap), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') -> 'claim' ->> 'amount_micros' = '500000', null;
select pg_temp.setting('fee_discount_max_top_up', '2');
create temp table i_claim as select public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000CC') r;
insert into results select 'I8 claim ok: from the reserve, to the lender wallet, exactly $1',
  (select r -> 'claim' ->> 'from' = '0x00000000000000000000000000000000000000ee' and r -> 'claim' ->> 'to' = '0x00000000000000000000000000000000000000aa'
          and r -> 'claim' ->> 'amount_micros' = '1000000' and (r -> 'claim' ->> 'attempt_no')::int = 1 from i_claim), (select r::text from i_claim);
insert into results select 'I9 claiming again: in flight (or not pending), no second attempt',
  public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' in ('in_flight', 'not_pending')
  and (select count(*) = 1 from public.fee_discount_top_up_attempts where loan_id = (select id from f_req)), null;
insert into results select 'I10 a second live attempt row is refused by the index itself',
  not pg_temp.try(format($q$insert into public.fee_discount_top_up_attempts (use_id, loan_id, attempt_no, amount, from_wallet, to_wallet)
     select use_id, loan_id, 2, 1, from_wallet, to_wallet from public.fee_discount_top_up_attempts where loan_id = %L$q$, (select id from f_req))), null;
insert into results select 'I11 cannot be marked confirmed without a saved hash',
  public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'confirmed', null, 'prepared', null) ->> 'error' = 'no_hash', null;
create temp table i_sign as select
  public.fee_discount_attempt_signed((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), '0x' || repeat('AB', 32), 7, '0xraw') first_save;
create temp table i_sign2 as select
  public.fee_discount_attempt_signed((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), '0x' || repeat('cd', 32), 8, '0xraw2') second_save;
insert into results select 'I12 the signed hash is saved once',
  (select first_save from i_sign) and not (select second_save from i_sign2)
  and (select tx_hash = '0x' || repeat('ab', 32) and nonce = 7 and outcome = 'broadcast' from public.fee_discount_top_up_attempts where loan_id = (select id from f_req)), null;
-- reverted → pending again → a second attempt is allowed
-- a revert also needs the proof before a second transfer is allowed
create temp table rproof as select jsonb_build_object('receipt_reverted', true, 'blocks_since_signed', 25,
  'scan1_at', now() + interval '1 second', 'scan2_at', now() + interval '32 seconds', 'scan1_unexplained', 0, 'scan2_unexplained', 0) p;
create temp table i_rev0 as select
  public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'reverted', 'mined, failed', 'broadcast', '0x' || repeat('ab', 32)) no_proof,
  public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'reverted', 'mined, failed', 'broadcast', '0x' || repeat('ab', 32), (select p from rproof)) too_soon;
update public.fee_discount_top_up_attempts set signed_at = now() - interval '11 minutes' where id = (select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim);
create temp table i_rev1 as select
  public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'reverted', 'x', 'broadcast', '0x' || repeat('ab', 32), (select p - 'receipt_reverted' from rproof)) no_receipt,
  public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'reverted', 'x', 'broadcast', '0x' || repeat('ab', 32), (select p || '{"blocks_since_signed": 3}' from rproof)) few_blocks,
  public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'reverted', 'x', 'broadcast', '0x' || repeat('ab', 32), (select p || '{"scan1_unexplained": 1}' from rproof)) stray;
insert into results select 'I12b a revert is refused without the proof, under 10 minutes after signing, or with a piece missing; no second claim meanwhile',
  (select no_proof ->> 'error' = 'proof_required' and too_soon ->> 'error' = 'proof_required' from i_rev0)
  and (select no_receipt ->> 'error' = 'proof_required' and few_blocks ->> 'error' = 'proof_required' and stray ->> 'error' = 'proof_required' from i_rev1)
  and (select outcome = 'broadcast' from public.fee_discount_top_up_attempts where id = (select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim))
  and public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' in ('in_flight', 'not_pending'), null;
select public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim), 'reverted', 'mined, failed', 'broadcast', '0x' || repeat('ab', 32), (select p from rproof));
insert into results select 'I13 reverted: pending again, the borrower''s loan still Paid',
  (select state = 'top_up_pending' and last_error = 'mined, failed' from public.fee_discount_uses where loan_id = (select id from f_req))
  and (select repayment_status::text = 'Paid' and pg_temp.fd_state(id) = 'top_up_pending' from public.loans where id = (select id from f_req)), null;
create temp table i_claim2 as select public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') r;
insert into results select 'I14 second attempt after a proven failure', (select (r -> 'claim' ->> 'attempt_no')::int = 2 from i_claim2), (select r::text from i_claim2);
select public.fee_discount_attempt_signed((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim2), '0x' || repeat('11', 32), 9, '0xraw');
create temp table i_done as select public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim2), 'confirmed', null, 'broadcast', '0x' || repeat('11', 32)) r;
insert into results select 'I15 confirmed: sent, with the tx hash, on the loan too',
  (select state = 'sent' and tx_hash = '0x' || repeat('11', 32) and settled_at is not null from public.fee_discount_uses where loan_id = (select id from f_req))
  and (select pg_temp.fd_state(id) = 'sent' and repaid_amount = 22 from public.loans where id = (select id from f_req)), null;
insert into results select 'I16 the top-up tx hash is spent, so it cannot be handed in as a repayment',
  exists (select 1 from public.used_payment_hashes where hash = '0x' || repeat('11', 32) and loan_id = (select id from f_req)), null;
insert into results select 'I17 ledger: top_up_sent with the hash',
  exists (select 1 from public.fee_discount_events where kind = 'top_up_sent' and tx_hash = '0x' || repeat('11', 32) and amount = 1), null;
insert into results select 'I18 a sent loan can never be claimed or re-opened',
  public.fee_discount_claim_top_up((select id from f_req), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'not_pending'
  and public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim2), 'dead', null, 'broadcast', '0x' || repeat('11', 32)) ->> 'error' = 'settled'
  and (public.fee_discount_attempt_result((select (r -> 'claim' ->> 'attempt_id')::uuid from i_claim2), 'confirmed') ->> 'already')::boolean, null;
-- daily cap: used today = $1 (sent) + $0.50 (h_gap, prepared). Cap 2 → a further $1 does not fit.
insert into results select 'I19 used today counts sent and in-flight', public.fee_discount_used_today() = 1.5, public.fee_discount_used_today()::text;
select pg_temp.setting('fee_discount_daily_cap', '2');
insert into results select 'I20 daily cap reached: refused, stays pending',
  public.fee_discount_claim_top_up((select id from h_off), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'daily_cap'
  and (select state = 'top_up_pending' from public.fee_discount_uses where loan_id = (select id from h_off)), null;
update public.fee_discount_top_up_attempts set created_at = now() - interval '25 hours';
insert into results select 'I21 a day later it goes',
  public.fee_discount_claim_top_up((select id from h_off), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ? 'claim', null;
select pg_temp.setting('fee_discount_daily_cap', '20');
-- dead attempt (never landed) → pending → claimable (a hashless attempt only once it is 15 minutes old)
update public.fee_discount_top_up_attempts set created_at = now() - interval '16 minutes'
 where loan_id = (select id from h_off) and outcome = 'prepared';
select public.fee_discount_attempt_result((select id from public.fee_discount_top_up_attempts where loan_id = (select id from h_off)), 'dead', 'not sent', 'prepared', null);
insert into results select 'I22 dead attempt: pending again and no longer counted today',
  (select state = 'top_up_pending' from public.fee_discount_uses where loan_id = (select id from h_off))
  and public.fee_discount_used_today() = 0, public.fee_discount_used_today()::text;
insert into results select 'I23 attached (not yet repaid) loan cannot be claimed',
  public.fee_discount_claim_top_up((select id from g_ok), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'not_pending'
  and public.fee_discount_claim_top_up(gen_random_uuid(), 1, 1, 'x') ->> 'error' = 'no_discount', null;
-- reserve changed to the lender wallet after the loan closed: claim turns it into absorbed
select pg_temp.setting('fee_discount_reserve_wallet', '0x00000000000000000000000000000000000000aa');
create temp table i_abs as select public.fee_discount_claim_top_up((select id from h_off), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') r;
insert into results select 'I24 lender wallet is (now) the reserve: absorbed at claim time, nothing sent',
  (select (r ->> 'absorbed')::boolean from i_abs)
  and (select pg_temp.fd_state(id) = 'absorbed' from public.loans where id = (select id from h_off))
  and not exists (select 1 from public.fee_discount_top_up_attempts where loan_id = (select id from h_off) and outcome <> 'dead'), null;
select pg_temp.setting('fee_discount_reserve_wallet', '0x00000000000000000000000000000000000000ee');
insert into results select 'I25 mark_alerted: true once, then false',
  public.fee_discount_mark_alerted((select id from h_gap), 'x') and not public.fee_discount_mark_alerted((select id from h_gap), 'y'), null;
insert into results select 'I26 top_up_state shows the live attempt',
  (select public.fee_discount_top_up_state((select id from h_gap)) -> 'attempt' ->> 'outcome' = 'prepared'
      and public.fee_discount_top_up_state((select id from h_gap)) ->> 'state' = 'claimed'), null;

-- ════ J. Lifetime cap after use, expiry, sweep ════════════════════════════════════════════════════════════
-- u18: fees paid 4 (old) + 2 (f_req) = 6, reserve gave 1 → net 5, half 2.5, minus given 1 → room 1.5
insert into results select 'J1 lifetime room counts what the reserve already gave', public.fee_discount_lifetime_room(pg_temp.u(18)) = 1.5, public.fee_discount_lifetime_room(pg_temp.u(18))::text;
-- u30: $2 fees paid, one discount used on a $2-fee loan → F = 4, D = 1 → (4−1)/2 − 1 = 0.5 → no second one yet
select pg_temp.credit(pg_temp.u(30)); select pg_temp.paid_fee(pg_temp.u(30), 2); select pg_temp.hold(pg_temp.u(30));
create temp table j as select pg_temp.request(pg_temp.u(30), 20, 22) id;
select pg_temp.fund((select id from j)); select pg_temp.pay((select id from j), 21);
select pg_temp.credit(pg_temp.u(30));
insert into results select 'J2 second discount refused until they have paid more fees', pg_temp.hold(pg_temp.u(30)) ->> 'reason' = 'lifetime', null;
select pg_temp.paid_fee(pg_temp.u(30), 1);
insert into results select 'J3 one more dollar of fees paid: allowed', (pg_temp.hold(pg_temp.u(30)) ->> 'ok')::boolean, null;
-- request deleted → sweep voids it and the credit comes back
delete from public.loans where id = (select id from g_ok);
select pg_temp.as_user(pg_temp.u(20));
set role authenticated;
insert into results select 'J3b deleted request: the borrower has their discount back at once (before any tidy-up)',
  (public.my_fee_discount() ->> 'available')::boolean, public.my_fee_discount()::text;
reset role;
select public.fee_discount_sweep();
insert into results select 'J4 deleted request: use void, credit free again',
  (select state = 'void' from public.fee_discount_uses where loan_id = (select id from g_ok))
  and (public.fee_discount_available_credit(pg_temp.u(20))).id is not null, null;
-- an attached discount outlives the credit's 60 days
create temp table j_exp as select pg_temp.discounted(43) id;
update public.fee_discount_credits set expires_at = now() - interval '1 day' where user_id = pg_temp.u(43);
select public.fee_discount_sweep();
insert into results select 'J5 attached discount outlives the 60 days (no expiry logged, still closes at $21)',
  not exists (select 1 from public.fee_discount_events where kind = 'expired' and user_id = pg_temp.u(43))
  and (select repayment_status::text = 'Paid' from pg_temp.pay((select id from j_exp), 21)), null;
-- a request never funded for 8 days
select pg_temp.credit(pg_temp.u(31)); select pg_temp.paid_fee(pg_temp.u(31), 8); select pg_temp.hold(pg_temp.u(31));
create temp table j_old as select pg_temp.request(pg_temp.u(31), 20, 22) id;
update public.loans set created_at = now() - interval '9 days' where id = (select id from j_old);
select public.fee_discount_sweep();
insert into results select 'J6 request unfunded for 8+ days: void, and the loan no longer shows it',
  (select pg_temp.fd_amount(id) is null and pg_temp.fd_state(id) = 'void' from public.loans where id = (select id from j_old)), null;
-- closed by hand while the trigger could not see it (H16 style): sweep releases
select pg_temp.credit(pg_temp.u(32)); select pg_temp.paid_fee(pg_temp.u(32), 8); select pg_temp.hold(pg_temp.u(32));
create temp table j_hand as select pg_temp.request(pg_temp.u(32), 20, 22) id;
select pg_temp.fund((select id from j_hand));
alter table public.loans disable trigger aa_fee_discount_on_repayment;
update public.loans set repayment_status = 'Paid', repaid_amount = 22 where id = (select id from j_hand);
alter table public.loans enable trigger aa_fee_discount_on_repayment;
select public.fee_discount_sweep();
insert into results select 'J7 Paid without the trigger seeing it: released by the sweep',
  (select state = 'released' from public.fee_discount_uses where loan_id = (select id from j_hand)), null;
insert into results select 'J8 committed never goes negative and matches the open promises',
  public.fee_discount_committed() = (select coalesce(sum(case when state in ('top_up_pending', 'claimed') then top_up_amount else amount end), 0)
     from public.fee_discount_uses where state in ('attached', 'top_up_pending', 'claimed') or (state = 'held' and hold_expires_at > now())), null;

-- ════ K. Admin ════════════════════════════════════════════════════════════════════════════════════════════
insert into results select 'K1 a borrower cannot read the admin overview',
  not pg_temp.try_as(pg_temp.u(1), 'select public.fee_discount_admin_overview()'), null;
select pg_temp.as_user(pg_temp.u(39));
set role authenticated;
create temp table k as select public.fee_discount_admin_overview() r;
reset role;
insert into results select 'K2 an admin sees wallets, caps, used today and the pending list',
  (select r ->> 'reserve_wallet' = '0x00000000000000000000000000000000000000ee' and r ->> 'spender_wallet' = '0x00000000000000000000000000000000000000cc'
          and (r ->> 'daily_cap')::numeric = 20 and (r ->> 'max_top_up')::numeric = 2 and r ->> 'mode' = 'on'
          and jsonb_array_length(r -> 'pending') >= 2 and jsonb_array_length(r -> 'recent') > 0 from k), (select r::text from k);
insert into results select 'K3 support cannot set the reserve wallet',
  not pg_temp.try_as(pg_temp.u(39), $q$select public.fee_discount_admin_set_reserve('0x00000000000000000000000000000000000000bb')$q$), null;
select pg_temp.as_user(pg_temp.u(38));
set role authenticated;
create temp table k2 as select public.fee_discount_admin_set_reserve('0x00000000000000000000000000000000000000BB') ok, public.fee_discount_admin_set_reserve('nope') bad;
reset role;
insert into results select 'K4 the owner can (lower-cased); a bad address is refused',
  (select ok ->> 'reserve_wallet' = '0x00000000000000000000000000000000000000bb' and bad ->> 'error' = 'bad_address' from k2)
  and public.fee_discount_setting('fee_discount_reserve_wallet') = '0x00000000000000000000000000000000000000bb', null;
insert into results select 'K5 row level security is on for all four tables',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.fee_discount_credits'::regclass, 'public.fee_discount_uses'::regclass,
     'public.fee_discount_top_up_attempts'::regclass, 'public.fee_discount_events'::regclass)), null;
insert into results select 'K6 every ledger kind the spec names has been written',
  (select count(distinct kind) = 7 from public.fee_discount_events
    where kind in ('earned', 'attached', 'used', 'expired', 'absorbed', 'top_up_sent', 'top_up_pending')), null;
insert into results select 'K7 loan totals never changed: every discounted loan still has its full total',
  not exists (select 1 from public.loans l join public.fee_discount_uses u on u.loan_id = l.id where l.total_repayment_amount <> 22), null;

-- ════ K2. Referral interest refunds never hand back the reserve's dollar ════════════════════════════════════
-- f_req: u18 paid $21 of $22, the reserve sent $1. The referral refund would hand back the whole $2 fee.
insert into public.interest_refunds (user_id, loan_id, interest_usd, amount_usd) values (pg_temp.u(18), (select id from f_req), 2, 2);
insert into results select 'K8 interest refund on a discounted loan: $1 (what they paid), not $2',
  (select interest_usd = 1 and amount_usd = 1 from public.interest_refunds where loan_id = (select id from f_req)), null;
insert into public.interest_refunds (user_id, loan_id, interest_usd, amount_usd) values (pg_temp.u(22), (select id from h_plain), 2, 2);
insert into results select 'K9 interest refund on a loan without a discount: untouched',
  (select interest_usd = 2 and amount_usd = 2 from public.interest_refunds where loan_id = (select id from h_plain)), null;
insert into public.interest_refunds (user_id, loan_id, interest_usd, amount_usd) values (pg_temp.u(24), (select id from h_full), 2, 2);
insert into results select 'K10 interest refund on a loan they paid in full themselves (released): untouched',
  (select interest_usd = 2 and amount_usd = 2 from public.interest_refunds where loan_id = (select id from h_full)), null;
insert into results select 'K11 a fee that was refunded for a referral no longer counts as "fees paid" (u18: 4 old + 0 → room 0.5)',
  public.fee_discount_lifetime_room(pg_temp.u(18)) = 0.5, public.fee_discount_lifetime_room(pg_temp.u(18))::text;

-- ════ L. Messenger repay-reminder list (private.messenger_reminder_candidates) ════════════════════════════
update public.users set messenger_psid = 'psid-' || id::text, messenger_verified_at = now(), username = 'user' || right(id::text, 2)
 where id in (pg_temp.u(33), pg_temp.u(34), pg_temp.u(35));
-- u33: plain $22 loan due today, $5 paid. u34: two-payment loan. u35: discounted loan due today.
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, due_date, repayment_schedule) values
  (pg_temp.u(933), pg_temp.u(33), 20, 22, 5, 'Lent', 'Partial', now(), null),
  (pg_temp.u(934), pg_temp.u(34), 80, 88, 0, 'Lent', 'Unpaid', now() + interval '15 days',
   jsonb_build_array(jsonb_build_object('due', to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD'), 'amount', 44),
                     jsonb_build_object('due', to_char((now() at time zone 'Asia/Manila')::date + 15, 'YYYY-MM-DD'), 'amount', 44)));
insert into results select 'L1 no discounts in the list: the same rows as today''s function',
  (select count(*) = 2 from private.messenger_reminder_candidates() where loan_id in (pg_temp.u(933), pg_temp.u(934)))
  and not exists (select * from private.messenger_reminder_candidates() where loan_id in (pg_temp.u(933), pg_temp.u(934))
                  except select * from private.messenger_reminder_candidates_before())
  and not exists (select * from private.messenger_reminder_candidates_before() where loan_id in (pg_temp.u(933), pg_temp.u(934))
                  except select * from private.messenger_reminder_candidates()), null;
insert into results select 'L2 plain loan: $17; two-payment loan: its first part $44',
  (select amount_text = '$17' from private.messenger_reminder_candidates() where loan_id = pg_temp.u(933))
  and (select amount_text = '$44' from private.messenger_reminder_candidates() where loan_id = pg_temp.u(934)), null;
select pg_temp.credit(pg_temp.u(35)); select pg_temp.paid_fee(pg_temp.u(35), 8); select pg_temp.hold(pg_temp.u(35));
create temp table l as select pg_temp.request(pg_temp.u(35), 20, 22) id;
select pg_temp.fund((select id from l));
update public.loans set due_date = now() where id = (select id from l);
insert into results select 'L3 discounted loan: the template says $21 (today''s function would say $22)',
  (select amount_text = '$21' from private.messenger_reminder_candidates() where loan_id = (select id from l))
  and (select amount_text = '$22' from private.messenger_reminder_candidates_before() where loan_id = (select id from l)), null;
select pg_temp.pay((select id from l), 6);
insert into results select 'L4 ...and $15 after a $6 part payment',
  (select amount_text = '$15' from private.messenger_reminder_candidates() where loan_id = (select id from l)), null;

-- ════ M. Once a top-up has a tx hash, the loan never gets a second transfer on a guess ════════════════════
create temp table m1 as select pg_temp.discounted(44, 21) id;
create temp table m1c as select public.fee_discount_claim_top_up((select id from m1), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') -> 'claim' ->> 'attempt_id' a;
create temp table m1s as select public.fee_discount_attempt_signed((select a::uuid from m1c), '0x' || repeat('e1', 32), 31, '0xraw', 1000) ok;
insert into results select 'M1 signed: the hash is spent in used_payment_hashes at once (before any confirmation), block and time recorded',
  (select ok from m1s)
  and exists (select 1 from public.used_payment_hashes where hash = '0x' || repeat('e1', 32) and loan_id = (select id from m1))
  and (select outcome = 'broadcast' and signed_block = 1000 and signed_at is not null from public.fee_discount_top_up_attempts where id = (select a::uuid from m1c)), null;
insert into results select 'M2 no result without saying what was seen (compare-and-set)',
  public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x') ->> 'error' = 'moved'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'prepared', null) ->> 'error' = 'moved'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'reverted', 'x', 'broadcast', '0x' || repeat('ff', 32)) ->> 'error' = 'moved', null;
insert into results select 'M3 dead WITH a hash and no proof: refused',
  public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'never broadcast; no transfer found on Base', 'broadcast', '0x' || repeat('e1', 32)) ->> 'error' = 'proof_required'
  and (select outcome = 'broadcast' from public.fee_discount_top_up_attempts where id = (select a::uuid from m1c))
  and public.fee_discount_claim_top_up((select id from m1), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' in ('in_flight', 'not_pending')
  and (select count(*) = 1 from public.fee_discount_top_up_attempts where loan_id = (select id from m1)), null;
-- a complete proof, but the attempt was signed a moment ago
create temp table proof as select jsonb_build_object('nonce_used_by', '0x' || repeat('d9', 32), 'blocks_since_signed', 25,
  'scan1_at', now() + interval '1 second', 'scan2_at', now() + interval '32 seconds', 'scan1_unexplained', 0, 'scan2_unexplained', 0) p;
insert into results select 'M4 full proof but signed under 10 minutes ago: refused',
  public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p from proof)) ->> 'error' = 'proof_required', null;
update public.fee_discount_top_up_attempts set signed_at = now() - interval '11 minutes' where id = (select a::uuid from m1c);
insert into results select 'M5 each missing piece of the proof is refused',
  public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p - 'nonce_used_by' from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p || jsonb_build_object('nonce_used_by', '0x' || repeat('e1', 32)) from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p || '{"blocks_since_signed": 19}' from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p || '{"scan2_unexplained": 1}' from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p - 'scan2_at' from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p || jsonb_build_object('scan2_at', now() + interval '20 seconds') from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p || jsonb_build_object('scan1_at', now() - interval '1 hour') from proof)) ->> 'error' = 'proof_required'
  and public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'x', 'broadcast', '0x' || repeat('e1', 32), (select p || '{"scan1_at": "not a time"}' from proof)) ->> 'error' = 'proof_required'
  and (select outcome = 'broadcast' from public.fee_discount_top_up_attempts where id = (select a::uuid from m1c)), null;
create temp table m1d as select public.fee_discount_attempt_result((select a::uuid from m1c), 'dead', 'nonce used by a drip', 'broadcast', '0x' || repeat('e1', 32), (select p from proof)) r;
insert into results select 'M6 the whole proof, 10+ minutes after signing: dead, proof kept, pending again',
  (select (r ->> 'ok')::boolean from m1d)
  and (select outcome = 'dead' and proof ->> 'nonce_used_by' = '0x' || repeat('d9', 32) from public.fee_discount_top_up_attempts where id = (select a::uuid from m1c))
  and (select state = 'top_up_pending' from public.fee_discount_uses where loan_id = (select id from m1)), (select r::text from m1d);
insert into results select 'M7 a late "confirmed" for the dead attempt is refused; its hash stays spent',
  public.fee_discount_attempt_result((select a::uuid from m1c), 'confirmed', null, 'broadcast', '0x' || repeat('e1', 32)) ->> 'error' = 'settled'
  and exists (select 1 from public.used_payment_hashes where hash = '0x' || repeat('e1', 32)), null;
-- "explained" = on file for ANOTHER loan. This loan's own dead attempt never explains a transfer.
create temp table m2 as select pg_temp.discounted(45, 21) id;
insert into results select 'M8 this loan''s own (dead) hash does not explain a transfer; for another loan it does',
  not public.fee_discount_hash_explained('0x' || repeat('E1', 32), (select id from m1))
  and public.fee_discount_hash_explained('0x' || repeat('e1', 32), (select id from m2))
  and not public.fee_discount_hash_explained('0x' || repeat('77', 32), (select id from m2)), null;
-- a hash that is already spent as someone's repayment cannot become a top-up hash
insert into public.used_payment_hashes (hash, loan_id) values ('0x' || repeat('c7', 32), (select id from m2));
create temp table m2c as select public.fee_discount_claim_top_up((select id from m2), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') -> 'claim' ->> 'attempt_id' a;
insert into results select 'M9 a hash already used for a repayment, or on file for another top-up, is refused as this attempt''s hash',
  not public.fee_discount_attempt_signed((select a::uuid from m2c), '0x' || repeat('c7', 32), 40, '0xraw', 1)
  and not public.fee_discount_attempt_signed((select a::uuid from m2c), '0x' || repeat('e1', 32), 40, '0xraw', 1)
  and (select outcome = 'prepared' and tx_hash is null from public.fee_discount_top_up_attempts where id = (select a::uuid from m2c)), null;
-- hashless: dead needs only the compare-and-set and a minimum age, and loses the race against a save
insert into results select 'M10a (review fix) a fresh hashless attempt cannot be marked dead: too_soon, it stays prepared, and no second top-up can be claimed',
  public.fee_discount_attempt_result((select a::uuid from m2c), 'dead', 'never broadcast', 'prepared', null) ->> 'error' = 'too_soon'
  and (select outcome = 'prepared' from public.fee_discount_top_up_attempts where id = (select a::uuid from m2c))
  and not (public.fee_discount_claim_top_up((select id from m2), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ? 'claim'), null;
update public.fee_discount_top_up_attempts set created_at = now() - interval '14 minutes' where id = (select a::uuid from m2c);
insert into results select 'M10b (review fix) 14 minutes old: still too_soon',
  public.fee_discount_attempt_result((select a::uuid from m2c), 'dead', 'never broadcast', 'prepared', null) ->> 'error' = 'too_soon', null;
update public.fee_discount_top_up_attempts set created_at = now() - interval '16 minutes' where id = (select a::uuid from m2c);
insert into results select 'M10 hashless attempt: "dead" with the wrong picture is refused, with the right one accepted (16 minutes old)',
  public.fee_discount_attempt_result((select a::uuid from m2c), 'dead', 'x', 'broadcast', null) ->> 'error' = 'moved'
  and (public.fee_discount_attempt_result((select a::uuid from m2c), 'dead', 'never broadcast', 'prepared', null) ->> 'ok')::boolean, null;
create temp table m2c2 as select public.fee_discount_claim_top_up((select id from m2), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') -> 'claim' ->> 'attempt_id' a;
select public.fee_discount_attempt_signed((select a::uuid from m2c2), '0x' || repeat('e2', 32), 41, '0xraw', 1);
insert into results select 'M11 race: the hash was saved first, so the stale "dead (never broadcast)" does nothing',
  public.fee_discount_attempt_result((select a::uuid from m2c2), 'dead', 'never broadcast', 'prepared', null) ->> 'error' = 'moved'
  and (select outcome = 'broadcast' from public.fee_discount_top_up_attempts where id = (select a::uuid from m2c2)), null;
insert into results select 'M12 race the other way: once dead, the hash can no longer be saved (so nothing is broadcast)',
  not public.fee_discount_attempt_signed((select a::uuid from m2c), '0x' || repeat('e3', 32), 42, '0xraw', 1), null;
-- needs a person
create temp table m3 as select public.fee_discount_needs_person((select id from m2), 'receipt missing, nonce used, cannot tell') a, public.fee_discount_needs_person((select id from m2), 'again') b;
insert into results select 'M13 needs a person: flagged once, shown with its note, and no new claim while flagged',
  (select a and not b from m3)
  and (select public.fee_discount_top_up_state((select id from m2)) ->> 'needs_person' = 'true')
  and (select count(*) = 1 from public.fee_discount_events where kind = 'needs_person' and loan_id = (select id from m2)), null;
create temp table m4 as select pg_temp.discounted(46, 21) id;
select public.fee_discount_needs_person((select id from m4), 'looked odd');
insert into results select 'M14 a flagged loan cannot be claimed',
  public.fee_discount_claim_top_up((select id from m4), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'needs_person', null;
insert into results select 'M15 "Mark resolved by hand": not for support, not without a note, not with another loan''s hash',
  not pg_temp.try_as(pg_temp.u(39), format('select public.fee_discount_admin_resolve(%L, %L)', (select id from m4), 'paid the lender myself'))
  and not pg_temp.try_as(pg_temp.u(1), format('select public.fee_discount_admin_resolve(%L, %L)', (select id from m4), 'paid the lender myself')), null;
grant select on m4, m2 to authenticated;
select pg_temp.as_user(pg_temp.u(38));
set role authenticated;
create temp table m5 as select
  public.fee_discount_admin_resolve((select id from m4), ' ') no_note,
  public.fee_discount_admin_resolve((select id from m4), 'it is that tx', '0x' || repeat('e1', 32)) other_loans_hash,
  public.fee_discount_admin_resolve((select id from m4), 'I sent the dollar to the lender by hand', '0x' || repeat('b5', 32)) ok,
  public.fee_discount_admin_resolve((select id from m2), 'checked on Basescan: e2 landed', '0x' || repeat('E2', 32)) ok2;
reset role;
insert into results select 'M16 the owner resolves: sent, note kept, hash spent, open attempt closed (confirmed if it is that hash), never claimable again',
  (select no_note ->> 'error' = 'note_required' and other_loans_hash ->> 'error' = 'hash_belongs_to_another_loan' and (ok ->> 'ok')::boolean and (ok2 ->> 'ok')::boolean from m5)
  and (select state = 'sent' and resolved_note like 'I sent%' and needs_person_at is null and tx_hash = '0x' || repeat('b5', 32) from public.fee_discount_uses where loan_id = (select id from m4))
  and (select pg_temp.fd_state(id) = 'sent' from public.loans where id = (select id from m4))
  and exists (select 1 from public.used_payment_hashes where hash = '0x' || repeat('b5', 32))
  and (select outcome = 'confirmed' from public.fee_discount_top_up_attempts where id = (select a::uuid from m2c2))
  and public.fee_discount_claim_top_up((select id from m2), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') ->> 'error' = 'not_pending'
  and (select count(*) = 2 from public.fee_discount_events where kind = 'resolved_by_hand'), (select to_jsonb(m5)::text from m5);
-- the lender wallet changed after the repayment
create temp table m6 as select pg_temp.discounted(47, 21) id;
update public.loans set lender_wallet = '0x00000000000000000000000000000000000000f1' where id = (select id from m6);
create temp table m6c as select public.fee_discount_claim_top_up((select id from m6), 20000000, 20000000, '0x00000000000000000000000000000000000000cc') r;
insert into results select 'M17 lender wallet changed since the repayment: not sent, needs a person, the stored destination is kept',
  (select r ->> 'error' = 'destination_changed' and (r ->> 'alert')::boolean from m6c)
  and (select needs_person_at is not null and destination = '0x00000000000000000000000000000000000000aa' and state = 'top_up_pending'
         from public.fee_discount_uses where loan_id = (select id from m6))
  and not exists (select 1 from public.fee_discount_top_up_attempts where loan_id = (select id from m6)), (select r::text from m6c);

-- ════ N. Earning and "overdue" follow the app's own rules ══════════════════════════════════════════════════
-- E1 the due day itself (in Manila) is on time
create temp table n1 as select pg_temp.lent(pg_temp.u(50), 20, 22) id;
update public.loans set due_date = pg_temp.manila_day() where id = (select id from n1);
select pg_temp.pay((select id from n1), 22);
insert into results select 'N1 (E1) repaid on the due day, Manila time: earns (the old "before due_date" rule would not)',
  (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(50)), null;
-- the reviewer's exact case: due_date = today 00:00 UTC, repaid at 05:00 UTC (13:00 in Manila, the due day)
create temp table n1x as select pg_temp.lent(pg_temp.u(73), 20, 22) id;
update public.loans set due_date = date_trunc('day', now()) where id = (select id from n1x);
update public.loans set repaid_amount = 22, repayment_status = 'Paid', repaid_at = date_trunc('day', now()) + interval '5 hours' where id = (select id from n1x);
insert into results select 'N1b (E1) due 00:00 UTC, repaid 05:00 UTC the same day: after due_date, yet on time in Manila → earns',
  (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(73))
  and (select repaid_at > due_date from public.loans where id = (select id from n1x)), null;
create temp table n1b as select pg_temp.lent(pg_temp.u(51), 20, 22) id;
update public.loans set due_date = pg_temp.manila_day(-1) where id = (select id from n1b);
select pg_temp.pay((select id from n1b), 22);
insert into results select 'N2 repaid the day after the due day: nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(51)), null;
-- E2 a part of a payment plan was late
create temp table n2 as select pg_temp.lent(pg_temp.u(52), 80, 88) id;
update public.loans set repayment_schedule = '[{"due":"2026-11-01","amount":44},{"due":"2099-12-20","amount":44}]'::jsonb,
  repayment_schedule_late_at = now() - interval '3 days' where id = (select id from n2);
select pg_temp.pay((select id from n2), 88);
insert into results select 'N3 (E2) two-payment loan with a late first part, closed before the last date: nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(52)), null;
-- E3 closed by the team with nothing repaid
create temp table n3 as select pg_temp.lent(pg_temp.u(53), 20, 22) id;
update public.loans set repayment_status = 'Paid' where id = (select id from n3);
insert into results select 'N4 (E3) marked Paid by hand with nothing repaid: nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(53)), null;
-- test loan
create temp table n3t as select pg_temp.lent(pg_temp.u(54), 20, 22) id;
update public.loans set is_test = true where id = (select id from n3t);
select pg_temp.pay((select id from n3t), 22);
insert into results select 'N5 test loan: nothing', not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(54)), null;
-- E4 extended after going overdue (a hand edit of due_date, and the team's extension table)
create temp table n4 as select pg_temp.lent(pg_temp.u(55), 20, 22, -5) id;
update public.loans set due_date = now() + interval '10 days' where id = (select id from n4);
select pg_temp.pay((select id from n4), 22);
insert into results select 'N6 (E4) due date pushed out after it was overdue, then repaid: nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(55))
  and exists (select 1 from public.fee_discount_no_earn where loan_id = (select id from n4)), null;
create temp table n4b as select pg_temp.lent(pg_temp.u(56), 20, 22) id;
insert into public.loan_extensions (loan_id, previous_due_date, new_due_date) values ((select id from n4b), now() - interval '6 days', now() + interval '20 days');
select pg_temp.pay((select id from n4b), 22);
insert into results select 'N7 an extension row made after the old due day ended: nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(56)), null;
create temp table n4c as select pg_temp.lent(pg_temp.u(57), 20, 22, 5) id;
update public.loans set due_date = now() + interval '15 days' where id = (select id from n4c);
insert into public.loan_extensions (loan_id, previous_due_date, new_due_date) values ((select id from n4c), now() + interval '5 days', now() + interval '15 days');
select pg_temp.pay((select id from n4c), 22);
insert into results select 'N8 extended while still on time: earns',
  (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(57)), null;
-- E5 repaid too soon after funding
create temp table n5 as select pg_temp.lent(pg_temp.u(58), 5, 5.5) id;
update public.loans set funded_at = now() - interval '6 days 23 hours' where id = (select id from n5);
select pg_temp.pay((select id from n5), 5.5);
insert into results select 'N9 (E5) repaid under 7 days after funding: nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(58)), null;
create temp table n5b as select pg_temp.lent(pg_temp.u(59), 20, 22) id;
update public.loans set funded_at = now() - interval '7 days 1 hour' where id = (select id from n5b);
select pg_temp.pay((select id from n5b), 22);
insert into results select 'N10 repaid 7 days and an hour after funding: earns',
  (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(59)), null;
select pg_temp.setting('fee_discount_min_days_funded', '14');
create temp table n5c as select pg_temp.lent(pg_temp.u(60), 20, 22) id;
select pg_temp.pay((select id from n5c), 22);
insert into results select 'N11 the 7 is a setting: at 14 days a 10-day-old loan earns nothing',
  not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(60)), null;
select pg_temp.setting('fee_discount_min_days_funded', '7');
-- a discounted loan the borrower closed at $21 counts as repaid by them
create temp table n6 as select pg_temp.discounted(61) id;
update public.fee_discount_credits set earned_at = now() - interval '31 days' where user_id = pg_temp.u(61);
select pg_temp.pay((select id from n6), 21);
insert into results select 'N12 a discounted loan closed on time at $21 (30+ days after the last one) earns the next',
  (select count(*) = 2 from public.fee_discount_credits where user_id = pg_temp.u(61)), null;
-- L2 overdue = the app's rule
create temp table n7 as select pg_temp.lent(pg_temp.u(62), 20, 22) id;
select pg_temp.credit(pg_temp.u(62)); select pg_temp.paid_fee(pg_temp.u(62), 8);
update public.loans set due_date = pg_temp.manila_day() where id = (select id from n7);
insert into results select 'N13 (L2) on the due day itself they are not overdue and can still get a discount',
  not public.fee_discount_has_overdue(pg_temp.u(62)) and (pg_temp.hold(pg_temp.u(62)) ->> 'ok')::boolean, null;
update public.loans set due_date = pg_temp.manila_day(-1) where id = (select id from n7);
insert into results select 'N14 the day after: overdue, no discount',
  public.fee_discount_has_overdue(pg_temp.u(62)) and pg_temp.hold(pg_temp.u(62)) ->> 'reason' = 'overdue', null;

-- ════ P. A payment plan added to a discounted loan gives the discount back ═════════════════════════════════
select pg_temp.credit(pg_temp.u(63)); select pg_temp.paid_fee(pg_temp.u(63), 20); select pg_temp.hold(pg_temp.u(63), 80, 88);
create temp table p1 as select pg_temp.request(pg_temp.u(63), 80, 88) id;
insert into results select 'P0 the $80 request has the discount', (select pg_temp.fd_state(id) = 'attached' from public.loans where id = (select id from p1)), null;
grant select on p1 to authenticated;
select pg_temp.as_user(pg_temp.u(63));
set role authenticated;
update public.loans set repayment_schedule = '[{"due":"2099-12-15","amount":44},{"due":"2099-12-30","amount":44}]'::jsonb where id = (select id from p1);
reset role;
insert into results select 'P1 the borrower adds a 2-part plan: the discount is released, the credit is theirs again',
  (select pg_temp.fd_state(id) = 'released' and jsonb_array_length(repayment_schedule) = 2 from public.loans where id = (select id from p1))
  and (select state = 'released' from public.fee_discount_uses where loan_id = (select id from p1))
  and (public.fee_discount_available_credit(pg_temp.u(63))).id is not null, null;
select pg_temp.fund((select id from p1));
select pg_temp.pay((select id from p1), 44);
insert into results select 'P2 ...and the loan needs its full $88: $44 + $43 leaves $1',
  (select repayment_status::text = 'Partial' and repaid_amount = 87 from pg_temp.pay((select id from p1), 43)), null;
insert into results select 'P3 the last dollar closes it with no top-up',
  (select repayment_status::text = 'Paid' and pg_temp.fd_state(id) = 'released' from pg_temp.pay((select id from p1), 1))
  and not exists (select 1 from public.fee_discount_uses where loan_id = (select id from p1) and state in ('top_up_pending', 'absorbed')), null;
-- the team sets a plan by hand on a funded discounted loan
create temp table p2 as select pg_temp.discounted(64) id;
update public.loans set repayment_schedule = '[{"due":"2099-12-15","amount":11},{"due":"2099-12-30","amount":11}]'::jsonb where id = (select id from p2);
insert into results select 'P4 a hand-set plan does the same; $21 no longer closes the loan',
  (select pg_temp.fd_state(id) = 'released' from public.loans where id = (select id from p2))
  and (select repayment_status::text = 'Partial' from pg_temp.pay((select id from p2), 21)), null;
-- a borrower cannot use the "released" door for anything else
insert into results select 'P5 a borrower cannot put it back by hand',
  not pg_temp.try_as(pg_temp.u(63), format('update public.loan_fee_discounts set state = %L, amount = 2 where loan_id = %L', 'attached', (select id from p1)))
  and pg_temp.fd_state((select id from p1)) = 'released', null;

-- ════ Q. Fees from a lender tied to the borrower are not "fees paid" ════════════════════════════════════════
create or replace function pg_temp.fee_from(p uuid, lender uuid, fee numeric, lw text default null, bw text default null, code uuid default null) returns void language sql as $$
  insert into public.loans (borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, due_date, repaid_at, lender_wallet, borrower_wallet, referral_code_id)
  values (p, lender, 20, 20 + fee, 20 + fee, 'Lent', 'Paid', now() - interval '40 days', now() - interval '45 days', lw, bw, code) $$;
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(40), 4);
insert into results select 'Q1 an ordinary lender: $4 of fees → room $2', public.fee_discount_lifetime_room(pg_temp.u(65)) = 2, public.fee_discount_lifetime_room(pg_temp.u(65))::text;
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(65), 10);
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(66), 10);
insert into public.test_links (a, b) values (pg_temp.u(66), pg_temp.u(65));
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(67), 10);
insert into public.friend_referrals (referrer_user_id, referred_user_id) values (pg_temp.u(67), pg_temp.u(65));
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(68), 10);
insert into public.friend_referrals (referrer_user_id, referred_user_id) values (pg_temp.u(65), pg_temp.u(68));
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(69), 10, '0x00000000000000000000000000000000000000B1', '0x00000000000000000000000000000000000000b1');
insert into public.referral_codes (id, owner_user_id) values (pg_temp.u(970), pg_temp.u(70));
select pg_temp.fee_from(pg_temp.u(65), pg_temp.u(70), 10, null, null, pg_temp.u(970));
insert into results select 'Q2 own account, a linked account, their inviter, their invitee, the same wallet, the code owner: none of those fees count',
  public.fee_discount_lifetime_room(pg_temp.u(65)) = 2, public.fee_discount_lifetime_room(pg_temp.u(65))::text;
insert into results select 'Q3 related users = self + linked + inviter + invitees',
  (select public.fee_discount_related_users(pg_temp.u(65)) @> array[pg_temp.u(65), pg_temp.u(66), pg_temp.u(67), pg_temp.u(68)]
      and cardinality(public.fee_discount_related_users(pg_temp.u(65))) = 4), null;
insert into public.test_links (a, b) values (pg_temp.u(71), null);
select pg_temp.fee_from(pg_temp.u(71), pg_temp.u(40), 10); select pg_temp.credit(pg_temp.u(71));
insert into results select 'Q4 the links cannot be read: no room, no discount (the stricter way)',
  public.fee_discount_lifetime_room(pg_temp.u(71)) = 0 and pg_temp.hold(pg_temp.u(71)) ->> 'reason' = 'lifetime', null;

-- ════ R. A hold cannot be renewed forever ══════════════════════════════════════════════════════════════════
select pg_temp.credit(pg_temp.u(72)); select pg_temp.paid_fee(pg_temp.u(72), 8);
create temp table r1 as select pg_temp.hold(pg_temp.u(72)) r;
create temp table r2 as select pg_temp.hold(pg_temp.u(72)) r;
insert into results select 'R1 asking again does not move the end time',
  (select r1.r ->> 'expires_at' = r2.r ->> 'expires_at' and r1.r ->> 'hold_id' = r2.r ->> 'hold_id' from r1, r2)
  and (select hold_grants = 1 from public.fee_discount_credits where user_id = pg_temp.u(72)), null;
update public.fee_discount_uses set hold_expires_at = now() + interval '1 minute' where user_id = pg_temp.u(72) and state = 'held';
create temp table r3 as select pg_temp.hold(pg_temp.u(72)) r;
update public.fee_discount_uses set hold_expires_at = now() + interval '1 minute' where user_id = pg_temp.u(72) and state = 'held';
create temp table r4 as select pg_temp.hold(pg_temp.u(72)) r;
insert into results select 'R2 under 10 minutes left: renewed, twice at most',
  (select (r ->> 'expires_at')::timestamptz > now() + interval '29 minutes' from r3)
  and (select (r ->> 'expires_at')::timestamptz > now() + interval '29 minutes' from r4)
  and (select hold_grants = 3 and hold_cooloff_until > now() + interval '89 minutes' from public.fee_discount_credits where user_id = pg_temp.u(72)), null;
update public.fee_discount_uses set hold_expires_at = now() + interval '1 minute' where user_id = pg_temp.u(72) and state = 'held';
create temp table r5 as select pg_temp.hold(pg_temp.u(72)) r;
insert into results select 'R3 a third renewal is refused: the hold runs out as it stands (still valid for its last minute)',
  (select (r ->> 'ok')::boolean and (r ->> 'expires_at')::timestamptz < now() + interval '2 minutes' from r5), (select r::text from r5);
update public.fee_discount_uses set hold_expires_at = now() - interval '1 second' where user_id = pg_temp.u(72) and state = 'held';
insert into results select 'R4 after it runs out: cool-off, no new hold on that credit',
  pg_temp.hold(pg_temp.u(72)) ->> 'reason' = 'cooloff' and public.fee_discount_committed() = (select public.fee_discount_committed()), null;
update public.fee_discount_credits set hold_cooloff_until = now() - interval '1 second' where user_id = pg_temp.u(72);
create temp table r6 as select pg_temp.hold(pg_temp.u(72)) r;
insert into results select 'R5 an hour later: a fresh run',
  (select (r ->> 'ok')::boolean from r6) and (select hold_grants = 1 from public.fee_discount_credits where user_id = pg_temp.u(72)), null;
-- only the borrower's own insert binds their hold
select pg_temp.as_user(pg_temp.u(1));
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, due_date) values (pg_temp.u(972), pg_temp.u(72), 20, 22, now() + interval '30 days');
insert into results select 'R6 a loan inserted for them by someone else does not take their hold',
  (select pg_temp.fd_state(id) is null from public.loans where id = pg_temp.u(972))
  and (select state = 'held' from public.fee_discount_uses where user_id = pg_temp.u(72) and state = 'held'), null;

-- ════ S. One nonce authority for the server wallet; the hourly job's list ══════════════════════════════════
insert into results select 'S1 the turn: one holder at a time; the same holder may keep it; it runs out by itself',
  public.gas_wallet_take_turn('drip-1', 20) and not public.gas_wallet_take_turn('topup-1', 20) and public.gas_wallet_take_turn('drip-1', 20), null;
select public.gas_wallet_end_turn('topup-1');
insert into results select 'S2 only the holder can end it', not public.gas_wallet_take_turn('topup-1', 20), null;
select public.gas_wallet_end_turn('drip-1');
insert into results select 'S3 after it ends the next one gets it', public.gas_wallet_take_turn('topup-1', 20), null;
update public.gas_wallet_turn set expires_at = now() - interval '1 second';
insert into results select 'S4 a crashed holder''s turn expires', public.gas_wallet_take_turn('drip-2', 20), null;
select public.gas_wallet_end_turn('drip-2');
select public.gas_wallet_log_nonce(31, '0x' || repeat('D9', 32), 'gas_drip', 'u1');
select public.gas_wallet_log_nonce(31, '0x' || repeat('e1', 32), 'fee_discount', 'loan');
select public.gas_wallet_log_nonce(31, '0x' || repeat('e1', 32), 'fee_discount', 'loan');
insert into results select 'S5 the nonce log names the OTHER transaction that used a nonce',
  public.gas_wallet_nonce_users(31, '0x' || repeat('E1', 32)) = array['0x' || repeat('d9', 32)]
  and public.gas_wallet_nonce_users(32, '0x' || repeat('e1', 32)) = '{}'
  and not has_function_privilege('authenticated', 'public.gas_wallet_take_turn(text, integer)', 'execute')
  and not has_table_privilege('authenticated', 'public.gas_wallet_nonce_log', 'select'), null;
create temp table s_work as select public.fee_discount_tick_work() w;
create temp table s_work2 as select public.fee_discount_tick_work() w;
insert into results select 'S6 the hourly list: pending top-ups (flagged ones marked), error rows handed out once',
  (select jsonb_array_length(w -> 'pending') >= 3 and jsonb_array_length(w -> 'errors') >= 2
      and exists (select 1 from jsonb_array_elements(w -> 'pending') x where (x ->> 'needs_person')::boolean) from s_work)
  and (select jsonb_array_length(w -> 'errors') = 0 from s_work2), (select (w -> 'errors')::text from s_work);
update public.fee_discount_uses set used_at = now() - interval '11 minutes' where loan_id = (select id from m6);
insert into results select 'S7 lenders to tell: a pending top-up older than 10 minutes, and ones that landed; told once',
  (select exists (select 1 from jsonb_array_elements(public.fee_discount_tick_work() -> 'lender_due') x where x ->> 'loan_id' = (select id::text from m6)))
  and (select exists (select 1 from jsonb_array_elements(public.fee_discount_tick_work() -> 'lender_due') x where x ->> 'loan_id' = (select id::text from m4) and x ->> 'state' = 'sent'))
  and not (select exists (select 1 from jsonb_array_elements(public.fee_discount_tick_work() -> 'lender_due') x where x ->> 'loan_id' = (select id::text from m1))), null;
select public.fee_discount_stamp((select id from m6), 'lender_notified');
update public.loans set vault_address = '0x00000000000000000000000000000000000000a1' where id = (select id from m4);
insert into results select 'S8 after the stamp it is not listed again; a discounted vault loan is listed until its vault is closed',
  not (select exists (select 1 from jsonb_array_elements(public.fee_discount_tick_work() -> 'lender_due') x where x ->> 'loan_id' = (select id::text from m6)))
  and (select jsonb_array_length(public.fee_discount_tick_work() -> 'vault_open') = 1), null;
select public.fee_discount_stamp((select id from m4), 'vault_closed');
insert into results select 'S9 vault closed: no more prompt', (select jsonb_array_length(public.fee_discount_tick_work() -> 'vault_open') = 0), null;

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins for the Supabase pieces the migration depends on.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Like Supabase: new tables and functions in public are open to anon / authenticated unless revoked.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
-- app_private exists and borrowers have NO usage on it (the #1799 outage: a borrower-run trigger read it).
create schema if not exists app_private;
create schema if not exists private;
grant usage on schema private to authenticated;

create type public.loan_status as enum ('Requested', 'Lent', 'Cancelled');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.users (id uuid primary key, market text, cs integer, is_world_id text, is_didit text,
  display_name text, facebook_name text, username text, messenger_psid text, messenger_verified_at timestamptz);
create table public.messenger_contacts (contact_id text primary key, last_seen_at timestamptz);
create table public.admin_users (user_id uuid primary key, role text not null default 'admin', active boolean not null default true);
create or replace function private.current_user_is_admin() returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid()) $$;
create table public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz not null default now());
alter table public.telegram_bot_settings enable row level security;
create table public.loans (
  id uuid primary key default gen_random_uuid(), tracking_id text, borrower_user_id uuid, lender_user_id uuid,
  is_test boolean not null default false, updated_at timestamptz not null default now(), referral_code_id uuid,
  lender_wallet text, borrower_wallet text, loan_amount numeric, total_repayment_amount numeric, repaid_amount numeric default 0,
  loan_status public.loan_status not null default 'Requested', repayment_status public.repayment_status default 'Unpaid',
  due_date timestamptz, due_timezone text, funded_at timestamptz, repaid_at timestamptz, created_at timestamptz not null default now(),
  refunded_at timestamptz, interest_returned_at timestamptz, interest_return_hash text, hash text[], market text,
  repayment_schedule jsonb, repayment_schedule_late_at timestamptz, credit_limit_at_repayment integer, vault_address text,
  loan_reason text);
alter table public.loans enable row level security;
create policy loans_own_insert on public.loans for insert to authenticated with check (borrower_user_id = auth.uid());
create policy loans_own_select on public.loans for select to authenticated using (borrower_user_id = auth.uid());
create policy loans_own_update on public.loans for update to authenticated using (borrower_user_id = auth.uid());
create table public.interest_refunds (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, friend_referral_id uuid unique, loan_id uuid unique,
  interest_usd numeric(10, 2) not null, amount_usd numeric(10, 2) not null, status text not null default 'pending',
  constraint interest_refunds_amount_positive check (amount_usd > 0 and amount_usd <= interest_usd));
create table public.loan_extensions (
  id uuid primary key default gen_random_uuid(), loan_id uuid not null, previous_due_date timestamptz not null,
  new_due_date timestamptz not null, created_at timestamptz not null default now());
create table public.friend_referrals (id uuid primary key default gen_random_uuid(), referrer_user_id uuid not null, referred_user_id uuid not null unique);
create table public.referral_codes (id uuid primary key default gen_random_uuid(), owner_user_id uuid);
-- Stand-in for public.linked_accounts (20261120170000): same return shape, links come from a test table.
create table public.test_links (a uuid, b uuid);
create or replace function public.linked_accounts(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from public.test_links where a = p_user and b is null) then raise exception 'links unreadable'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', case when a = p_user then b else a end, 'via', array['device']))
                     from public.test_links where p_user in (a, b) and b is not null), '[]'::jsonb);
end $$;
revoke all on function public.linked_accounts(uuid) from public, anon, authenticated;

-- The app's own due-date rules, same bodies as on staging
-- (20260925090000, 20261116120000, 20261117090000, 20261031120000).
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
  select (p_day + 1)::timestamp at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end);
$$;
create or replace function app_private.loan_next_part_due_at(p_loan public.loans, p_repaid numeric) returns timestamptz language plpgsql stable set search_path to '' as $$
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
exception when others then
  return null;
end $$;
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable set search_path to '' as $$
  select coalesce(app_private.loan_next_part_due_at(p_loan, p_loan.repaid_amount),
    app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone));
$$;
create or replace function app_private.is_loan_fully_repaid(p_loan public.loans) returns boolean language sql stable set search_path = '' as $$
  select p_loan.repayment_status::text = 'Paid'
    and p_loan.refunded_at is null
    and not coalesce(p_loan.is_test, false)
    and case when coalesce(p_loan.total_repayment_amount, 0) > 0
             then coalesce(p_loan.repaid_amount, 0) >= p_loan.total_repayment_amount
             else coalesce(p_loan.repaid_amount, 0) > 0 end;
$$;
create or replace function app_private.is_loan_repaid_on_time(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select app_private.is_loan_fully_repaid(p_loan)
    and p_loan.repayment_schedule_late_at is null
    and coalesce(p_loan.repaid_at, p_loan.updated_at) < app_private.loan_past_due_at(p_loan);
$$;
create or replace function app_private.has_overdue_loan(p_user_id uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.loans as l
    where l.borrower_user_id = p_user_id and l.loan_status = 'Lent'
      and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
      and l.refunded_at is null
      and now() >= app_private.loan_past_due_at(l));
$$;
revoke all on function app_private.has_overdue_loan(uuid) from public;

create table public.used_payment_hashes (hash text primary key, loan_id uuid not null, created_at timestamptz default now());
alter table public.used_payment_hashes enable row level security;

-- The real money-column lock (20260710000000_lock_down_loan_money_columns.sql), same body.
create or replace function public.enforce_loan_money_columns_service_role_only() returns trigger as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.loan_status is distinct from old.loan_status or new.repayment_status is distinct from old.repayment_status
     or new.repaid_amount is distinct from old.repaid_amount or new.funded_at is distinct from old.funded_at
     or new.repaid_at is distinct from old.repaid_at or new.hash is distinct from old.hash
     or new.lender_user_id is distinct from old.lender_user_id or new.lender_wallet is distinct from old.lender_wallet
     or new.interest_returned_at is distinct from old.interest_returned_at or new.interest_return_hash is distinct from old.interest_return_hash
     or new.total_repayment_amount is distinct from old.total_repayment_amount or new.due_date is distinct from old.due_date
     or new.loan_amount is distinct from old.loan_amount or new.borrower_wallet is distinct from old.borrower_wallet
  then
    raise exception 'loans: payment/status/terms columns can only be written by a verified server-side confirmation';
  end if;
  return new;
end $$ language plpgsql security invoker set search_path = public;
create trigger trg_enforce_loan_money_columns before update on public.loans
  for each row execute function public.enforce_loan_money_columns_service_role_only();

-- The Messenger reminder list exactly as it is on staging today (20261122120000), under another name, so the
-- tests can compare it row for row with the version in this migration.
create or replace function private.messenger_reminder_candidates_before()
returns table (
   loan_id uuid, user_id uuid, due_on date, kind text, contact_id text,
   first_name text, facebook_name text, username text, amount_text text, due_text text
)
language sql stable security definer set search_path = ''
as $$
   with open_loans as (
      select l.id, l.borrower_user_id, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz,
             coalesce(l.repaid_amount, 0) repaid, l.total_repayment_amount total, l.due_date, l.repayment_schedule
        from public.loans l
       where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial')
         and l.total_repayment_amount > coalesce(l.repaid_amount, 0)
   ),
   due as (
      -- single-payment loans
      select o.id, o.borrower_user_id, o.tz, (o.due_date at time zone o.tz)::date due_on, o.total - o.repaid owed
        from open_loans o
       where o.repayment_schedule is null or jsonb_typeof(o.repayment_schedule) <> 'array' or jsonb_array_length(o.repayment_schedule) = 0
      union all
      -- two-payment loans: the first part not yet covered by what they repaid
      (select distinct on (o.id) o.id, o.borrower_user_id, o.tz, (p.part ->> 'due')::date, p.cum - o.repaid
        from open_loans o
        cross join lateral (
           select s.part, sum((s.part ->> 'amount')::numeric) over (order by s.n) cum
             from jsonb_array_elements(o.repayment_schedule) with ordinality s (part, n)
        ) p
       where jsonb_typeof(o.repayment_schedule) = 'array' and p.cum > o.repaid
       order by o.id, (p.part ->> 'due')::date)
   ),
   kinds as (
      select d.*, case ((d.due_on - (now() at time zone d.tz)::date))
                     when 2 then 'due_2d' when 0 then 'due_today' when -1 then 'overdue_1' end kind
        from due d
   )
   select k.id, u.id, k.due_on, k.kind, u.messenger_psid,
          split_part(trim(coalesce(nullif(trim(u.display_name), ''), nullif(trim(u.facebook_name), ''), u.username, 'there')), ' ', 1),
          u.facebook_name, u.username,
          '$' || rtrim(rtrim(round(k.owed, 2)::text, '0'), '.'),
          to_char(k.due_on, 'Dy FMDD Mon')
     from kinds k
     join public.users u on u.id = k.borrower_user_id
    where k.kind is not null
      and u.messenger_psid is not null and u.messenger_verified_at is not null
      -- Outside Messenger's 24h window (no message to the Page in the last 23h): Meta refuses the plain
      -- reminder, so the template goes. Inside it, loan-due-notifications' own message still arrives.
      and not exists (
             select 1 from public.messenger_contacts mc
              where mc.contact_id = u.messenger_psid and mc.last_seen_at > now() - interval '23 hours');
$$;
\endif

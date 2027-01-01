-- Behaviour tests for 20270103040000_zoo_gift.sql, on ONE throwaway local database. Never against production.
-- The REAL repay_streak, settings readers and flood guard stand under it. Order (M = supabase/migrations):
--   1. this file (no variables)                                                     the stand-ins for what is older
--   2. M/20261130150500_pandesal_economy_ledger.sql, only the functions pe_setting pe_on pe_int
--   3. M/20261130170500_flood_guard.sql, only the table flood_guard_counters and the function flood_guard_take
--   4. M/20261118121000_voucher_halfway_rule.sql, only the function repay_streak
--   5. M/20270103040000_zoo_gift.sql                                                once and twice
--   6. this file with -v run_tests=1                                                expected final line: "N/N passed"
-- Everyone here is made up.
\set ON_ERROR_STOP 1

\if :{?run_tests}
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
-- payments one after the other: 't' on time, 'L' late
create sequence if not exists public.test_day;
create or replace function pg_temp.pay(n int, p_run text) returns void language plpgsql as $$
declare c text; d timestamptz; begin
  foreach c in array string_to_array(p_run, null) loop
    d := timestamptz '2026-01-01' + nextval('public.test_day') * interval '1 hour';
    insert into public.loans (borrower_user_id, repayment_status, repaid_at, due_at, total_repayment_amount, repaid_amount)
    values (pg_temp.u(n), 'Paid', d, case c when 't' then d + interval '1 day' else d - interval '1 day' end, 10, 10);
  end loop;
end $$;
-- she opens the app
create or replace function pg_temp.look(n int) returns jsonb language plpgsql as $$
begin
  delete from app_private.flood_guard_counters;
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  return public.my_zoo_gift();
end $$;
-- pays one at a time and opens the app after each
create or replace function pg_temp.live(n int, p_run text) returns jsonb language plpgsql as $$
declare c text; r jsonb; begin
  foreach c in array string_to_array(p_run, null) loop perform pg_temp.pay(n, c); r := pg_temp.look(n); end loop;
  return r;
end $$;
create or replace function pg_temp.gifts(n int) returns int language sql as $$ select count(*)::int from public.zoo_gifts where user_id = pg_temp.u(n) $$;
create or replace function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when insufficient_privilege then return true; end $$;

insert into public.users (id) select pg_temp.u(n) from generate_series(1, 20) n;
insert into public.users (id, market) values (pg_temp.u(21), 'ID');
select pg_temp.sw('pandesal_spend', 'on');

-- ── the switch ──
select pg_temp.check('the migration leaves it off, 5 payments, $5', (select string_agg(value, ',' order by key) from public.telegram_bot_settings
  where key in ('zoo_gift', 'zoo_gift_every', 'zoo_gift_usd')) = 'off,5,5');
select pg_temp.check('off: nothing for anyone, nothing written', pg_temp.live(1, 'ttttt') = '{"ok": false, "on": false, "reason": "off"}'
  and public.zoo_gift_seen()->>'reason' = 'off' and not exists (select 1 from public.zoo_gifts));
select pg_temp.sw('zoo_gift', 'test'), pg_temp.sw('zoo_gift_test_user_ids', ' ' || pg_temp.u(1) || ', ');
select pg_temp.check('test: only the listed person', (pg_temp.look(1)->>'on')::boolean and not (pg_temp.look(2)->>'on')::boolean);
select pg_temp.sw('zoo_gift', 'on');
select pg_temp.check('never Indonesia', not (pg_temp.look(21)->>'on')::boolean);
select pg_temp.sw('pandesal_spend', 'off');
select pg_temp.check('nor without Pandesal to spend', not (pg_temp.look(2)->>'on')::boolean);
select pg_temp.sw('pandesal_spend', 'on');

-- ── the way to it ──
select pg_temp.check('nobody paid yet: 0, five to go, no gift', pg_temp.look(2) = '{"ok": true, "on": true, "every": 5, "current": 0, "to_go": 5, "gifts": 0, "newest": null}', pg_temp.look(2)::text);
select pg_temp.check('3 of 5', pg_temp.live(2, 'ttt') = '{"ok": true, "on": true, "every": 5, "current": 3, "to_go": 2, "gifts": 0, "newest": null}', pg_temp.look(2)::text);
insert into public.dress_names (user_id, name) values (pg_temp.u(2), 'Bituin');
select pg_temp.check('the fifth: one gift, in her name, not seen', pg_temp.live(2, 'tt') = '{"ok": true, "on": true, "every": 5, "current": 5, "to_go": 5, "gifts": 1,
  "newest": {"step": 1, "status": "owed", "seen": false, "usd": 5, "name": "Bituin"}}', pg_temp.look(2)::text);
update public.dress_names set name = 'Luna' where user_id = pg_temp.u(2);
select pg_temp.check('the name of that moment stays; asked again: no second gift', pg_temp.look(2)->'newest'->>'name' = 'Bituin' and pg_temp.gifts(2) = 1);
select public.zoo_gift_seen();
select pg_temp.check('seen', (pg_temp.look(2)->'newest'->>'seen')::boolean);

-- ── how many ──
select pg_temp.live(3, 'ttttttt');
select pg_temp.check('7 = 1 gift, three to go', pg_temp.gifts(3) = 1 and (pg_temp.look(3)->>'to_go')::int = 3);
select pg_temp.live(4, 'tttttttttt');
select pg_temp.check('10 = 2 gifts, the second for 10', pg_temp.gifts(4) = 2 and (select streak_at from public.zoo_gifts where user_id = pg_temp.u(4) and step = 2) = 10);
select pg_temp.live(5, 'tttttLttttt');
select pg_temp.check('5, broken, 5 again = 2 gifts', pg_temp.gifts(5) = 2 and (select streak_at from public.zoo_gifts where user_id = pg_temp.u(5) and step = 2) = 5);
select pg_temp.live(5, 'ttttt');
select pg_temp.check('and the new run goes on to 10 = 3', pg_temp.gifts(5) = 3);
select pg_temp.live(6, 'ttttLtttt');
select pg_temp.check('4, broken, 4 = none, one to go', pg_temp.gifts(6) = 0 and (pg_temp.look(6)->>'to_go')::int = 1);
select pg_temp.live(7, 'tttttttttLttttLttttt');
select pg_temp.check('9, broken, 4, broken, 5 = 2', pg_temp.gifts(7) = 2);
select pg_temp.pay(8, 'tttttttttttt');
select pg_temp.check('12 already when it is switched on: one a call, 2 in all', (pg_temp.look(8)->>'gifts')::int = 1 and (pg_temp.look(8)->>'gifts')::int = 2 and (pg_temp.look(8)->>'gifts')::int = 2);

-- ── the same payments never twice ──
select pg_temp.live(9, 'tttttt');
insert into public.loans (borrower_user_id, repayment_status, due_at, total_repayment_amount, repaid_amount) values (pg_temp.u(9), 'Unpaid', now() - interval '1 day', 10, 0);
select pg_temp.check('an open late loan reads 0: no gift, the run is not called over', (pg_temp.look(9)->>'current')::int = 0 and not (select run_over from public.zoo_gifts where user_id = pg_temp.u(9)));
update public.loans set due_at = now() + interval '9 days' where borrower_user_id = pg_temp.u(9) and repayment_status = 'Unpaid';
select pg_temp.check('its day is moved, the same 6 are back: still one', (pg_temp.look(9)->>'current')::int = 6 and pg_temp.gifts(9) = 1);
select pg_temp.live(10, 'ttttt');
update public.loans set refunded_at = now() where id = (select id from public.loans where borrower_user_id = pg_temp.u(10) order by repaid_at desc limit 1);
select pg_temp.check('a loan taken out of the count: 4, no new run', (pg_temp.look(10)->>'current')::int = 4 and not (select run_over from public.zoo_gifts where user_id = pg_temp.u(10)));
select pg_temp.live(10, 't');
select pg_temp.check('and 5 again is the same run: still one', pg_temp.gifts(10) = 1);
select pg_temp.live(11, 'ttttt'), pg_temp.pay(11, 'Lttttt');
select pg_temp.check('a whole new run she never opened the app in: not seen, too few and never too many', (pg_temp.look(11)->>'gifts')::int = 1);
select pg_temp.live(11, 'ttttt');
select pg_temp.check('at its tenth the next one comes', pg_temp.gifts(11) = 2);

-- ── the settings ──
select pg_temp.sw('zoo_gift_every', '3'), pg_temp.sw('zoo_gift_usd', '7');
select pg_temp.live(12, 'ttt');
select pg_temp.check('3 payments, $7', pg_temp.gifts(12) = 1 and (pg_temp.look(12)->'newest'->>'usd')::int = 7);
select pg_temp.check('a gift of before keeps its amount', (pg_temp.look(2)->'newest'->>'usd')::int = 5);
select pg_temp.sw('zoo_gift_every', 'x'), pg_temp.sw('zoo_gift_usd', '');
select pg_temp.check('unreadable settings are 5 and $5', (pg_temp.look(13)->>'every')::int = 5 and (pg_temp.live(13, 'ttttt')->'newest'->>'usd')::int = 5);

-- ── too often ──
select pg_temp.look(14);
select count(public.my_zoo_gift()) from generate_series(1, 29);
select pg_temp.check('31 in one minute: wait', public.my_zoo_gift() = '{"ok": false, "on": true, "reason": "too_fast"}');

-- ── who may ──
set role authenticated;
select set_config('request.jwt.claim.sub', pg_temp.u(2)::text, false);
select pg_temp.refused('select * from public.zoo_gifts') as r1, pg_temp.refused('insert into public.zoo_gifts (user_id, step, streak_at, usd) values (pg_temp.u(2), 9, 5, 5)') as r2,
  pg_temp.refused('update public.zoo_gifts set status = ''owed''') as r3, pg_temp.refused('delete from public.zoo_gifts') as r4,
  pg_temp.refused('select public.admin_zoo_gifts()') as r5, pg_temp.refused('select public.admin_zoo_gift_sent(gen_random_uuid())') as r6,
  pg_temp.refused('select app_private.zoo_gift_at(pg_temp.u(2))') as r7, public.my_zoo_gift()->>'ok' as r8 \gset
set role anon;
select pg_temp.refused('select public.my_zoo_gift()') as r9, pg_temp.refused('select public.zoo_gift_seen()') as r10, pg_temp.refused('select public.admin_zoo_gifts()') as r11,
  pg_temp.refused('select * from public.zoo_gifts') as r12 \gset
reset role;
select pg_temp.check('a borrower cannot read, add, change or delete a gift', :'r1' and :'r2' and :'r3' and :'r4');
select pg_temp.check('nor call the admin functions, nor ask for somebody', :'r5' and :'r6' and :'r7');
select pg_temp.check('her own read works', :'r8' = 'true');
select pg_temp.check('not signed in: nothing', :'r9' and :'r10' and :'r11' and :'r12');

-- ── the team's list ──
insert into public.test_admins values (pg_temp.u(20));
select set_config('request.jwt.claim.sub', pg_temp.u(20)::text, false);
select pg_temp.check('owed, the oldest on top', (select bool_and(i->>'status' = 'owed') and count(*) = (select count(*) from public.zoo_gifts)
  and array_agg((i->>'earned_at')::timestamptz order by n) = array_agg((i->>'earned_at')::timestamptz order by (i->>'earned_at')::timestamptz)
  from jsonb_array_elements(public.admin_zoo_gifts()) with ordinality r(i, n)));
select id as gift from public.zoo_gifts where user_id = pg_temp.u(2) \gset
select public.admin_zoo_gift_sent(:'gift') as s1 \gset
select public.admin_zoo_gift_sent(:'gift') as s2 \gset
select pg_temp.check('marked as sent, by whom; a second press changes nothing', :'s1' = '{"ok": true, "already": false}' and :'s2' = '{"ok": true, "already": true}'
  and (select status = 'sent' and sent_at is not null and sent_by = pg_temp.u(20) from public.zoo_gifts where id = :'gift'));
select pg_temp.check('no such gift', public.admin_zoo_gift_sent(gen_random_uuid())->>'reason' = 'not_found');
select pg_temp.check('the sent one is last', public.admin_zoo_gifts()->-1->>'id' = :'gift' and public.admin_zoo_gifts()->0->>'status' = 'owed');
select pg_temp.check('she reads that it was sent', pg_temp.look(2)->'newest'->>'status' = 'sent');
select pg_temp.sw('zoo_gift', 'off');
select pg_temp.check('switched off again: nothing for her, the list stays', pg_temp.look(2)->>'reason' = 'off' and pg_temp.gifts(2) = 1);

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' :: ' || coalesce(detail, '') end from results order by id;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema app_private;
create schema private;
create schema auth;
grant usage on schema auth, app_private, private to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, market text default 'PH');
create table public.telegram_bot_settings (key text primary key, value text);
create table public.dress_names (user_id uuid primary key, name text);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, repayment_status text, repaid_at timestamptz, updated_at timestamptz default now(),
  due_at timestamptz, refunded_at timestamptz, is_test boolean, total_repayment_amount numeric, repaid_amount numeric);
create table public.test_admins (id uuid);
create table app_private.voucher_blocked_users (user_id uuid);
create function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql stable as $$ select l.due_at $$;
create function app_private.loan_counts_for_vouchers(l public.loans) returns boolean language sql stable as $$ select true $$;
create function app_private.has_overdue_loan(p_user_id uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.loans l where l.borrower_user_id = p_user_id and l.repayment_status <> 'Paid' and l.due_at < now()) $$;
create function private.current_user_is_admin() returns boolean language sql stable security definer as $$ select exists (select 1 from public.test_admins a where a.id = auth.uid()) $$;
\endif

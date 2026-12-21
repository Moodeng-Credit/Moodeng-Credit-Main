-- The last four days: the full raise lands by itself (migration 20261215100000_last_four_days_auto_raise.sql),
-- on a database with the whole schema (every table and function real) and that migration applied (once, or twice).
--
-- Run against a THROWAWAY database only (never production):
--   psql -d chaintest -v run_tests=1 -f supabase/tests/last_four_days.chain.test.sql
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, example.test addresses).
-- Dates: F = 10:00 Manila on the later of 2026-12-10 and two days ago; the switch is F - 1 day. A 30-day loan
-- funded at F is due on F + 30 days: its 2nd half starts on day 15 (00:00), its last four days on day 26 (00:00).
--
--   A  the switch: missing / junk = off, and with it off a repayment in the 2nd half is the step, CLAIMED, as before
--   B  switch on, a loan funded BEFORE it: the 2nd half, claimed, as before
--   C  switch on, a loan funded from it: the edge at 00:00 four days before the due day; the step LANDS
--   D  tiers 4 and 5 on the rule, tiers 2 and 3 NOT on it (as before), the ceiling, the month, grace, late, under 7 days, a short loan, tier 1, a legacy joiner
--   E  cannot land (overdue elsewhere): it waits to be claimed and they are told so
--   F  the same loan again: "already"; the month is charged once
--   G  the Pandesal spin after a repayment (app_private.daily_early_loan, app_private.daily_spin_at)
--   H  what the app is told about an open loan (public.my_limit_growth)
--   I  a paced borrower can use a raise that landed
--   J  no raise without income proof (20261214130000): proof missing = it waits and asks for the proof, never lands
-- A to I run with raise_needs_proof OFF (the made-up borrowers have no papers); J turns it on.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create temp table seen (k text, v jsonb);
grant all on seen to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, false),
         set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('9c000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('9d000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.waiting(p int) returns numeric language sql as $$ select app_private.pending_claims(pg_temp.u(p)) $$;
create or replace function pg_temp.marker(n int) returns text language sql as $$ select kind from public.loan_progressions where loan_id = pg_temp.l(n) $$;
-- messages queued for borrower p: 'landed' = the plain limit-up, 'claim' = "your +$X is waiting"
create or replace function pg_temp.told(p int, p_what text) returns bigint language sql as $$
  select count(*) from net.sent s where s.body->>'action' = 'limit_up' and s.body->>'userId' = pg_temp.u(p)::text
    and (coalesce((s.body->>'claim')::boolean, false) = (p_what = 'claim')) $$;

-- F: 10:00 Manila on the later of 2026-12-10 and two days ago.
create temp table t0 as
  select (greatest(date '2026-12-10', (now() at time zone 'Asia/Manila')::date - 2)::timestamp + interval '10 hours') at time zone 'Asia/Manila' as f;
grant all on t0 to authenticated, anon, service_role;
-- day k of a loan funded at F, at hh:mi Manila (day 0 = the funding day)
create or replace function pg_temp.at(k int, p_time text default '12:00') returns timestamptz language sql as $$
  select (((f at time zone 'Asia/Manila')::date + k)::timestamp + p_time::time) at time zone 'Asia/Manila' from t0 $$;
create or replace function pg_temp.day(k int) returns date language sql as $$ select (f at time zone 'Asia/Manila')::date + k from t0 $$;

-- A made-up borrower n: approved, verified, joined 2026-11-10, limit p_cs, in tier p_group (a team row).
create or replace function pg_temp.person(n int, p_cs numeric, p_group text default null, p_joined timestamptz default '2026-11-10+08')
returns void language plpgsql as $$
begin
  insert into auth.users (id, email, created_at) values (pg_temp.u(n), 'last4-' || n || '@example.test', p_joined) on conflict (id) do nothing;
  insert into public.users (id, email, username) values (pg_temp.u(n), 'last4-' || n || '@example.test', 'test_last4_' || n) on conflict (id) do nothing;
  update public.users set created_at = p_joined, loan_access_status = 'approved', is_didit = 'ACTIVE', cs = p_cs,
    monthly_income = '15_25k', income_type = 'full-time'
  where id = pg_temp.u(n);
  if p_group is not null then
    insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id)
    values (pg_temp.u(n), coalesce((select g.top_usd from app_private.ladder_groups() g where g.id = p_group), 15), p_group)
    on conflict (user_id) do update set ceiling_usd = excluded.ceiling_usd, group_id = excluded.group_id;
  end if;
  update public.users set cs = p_cs where id = pg_temp.u(n);
  -- setting the starting limit is itself a "limit went up" message: not part of what is tested
  delete from net.sent s where s.body->>'userId' = pg_temp.u(n)::text;
end $$;
-- Loan n of borrower p at their full limit, funded at p_funded, due on day p_due (Manila), fully repaid at
-- p_repaid (null = still open).
create or replace function pg_temp.loan(n int, p int, p_funded timestamptz, p_due date, p_repaid timestamptz, p_amount numeric default null)
returns void language plpgsql as $$
declare v_cs numeric := coalesce(p_amount, (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p)));
begin
  alter table public.loans disable trigger user;
  insert into public.loans (id, tracking_id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, loan_status, funded_at, created_at)
  values (pg_temp.l(n), 'LOAN-last4-' || n, pg_temp.u(p), pg_temp.u(1), v_cs, round(v_cs * 1.1, 2), 'x', p_due::timestamp at time zone 'UTC', 'USDC', 'Lent',
          p_funded, p_funded - interval '1 hour');
  update public.loans set limit_when_requested = (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p)) where id = pg_temp.l(n);
  if p_repaid is not null then
    update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = p_repaid,
      credit_limit_at_repayment = (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p))
    where id = pg_temp.l(n);
  end if;
  alter table public.loans enable trigger user;
end $$;
-- The growth step for loan n as the edge function calls it, one minute after its repayment. p_roll 0.999 = a
-- spin that wins nothing.
create or replace function pg_temp.grow(n int, p_kind text default 'full', p_roll numeric default 0.999) returns jsonb language sql as $$
  select app_private.apply_loan_progression_roll_at(l.id, p_kind, u.cs, case when p_kind = 'step' then u.cs + 10 end,
    case when p_kind = 'spin' then 3 end, l.repaid_at + interval '1 minute', p_roll)
  from public.loans l join public.users u on u.id = l.borrower_user_id where l.id = pg_temp.l(n) $$;

-- the lender; the gate open before every loan here; claims on
select pg_temp.person(1, 15);
select app_private.ladder_mark_functions_deployed(timestamptz '2026-11-20 00:00+08');
select app_private.backfill_window_progressions();
insert into public.telegram_bot_settings (key, value) values ('limit_claims', 'on') on conflict (key) do update set value = excluded.value;
insert into public.telegram_bot_settings (key, value) values ('raise_needs_proof', 'off') on conflict (key) do update set value = excluded.value;
delete from public.telegram_bot_settings where key = 'last_four_days_from';

-- ════ A. the switch ═══════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('A1: no setting = off (infinity)', app_private.last4_from() = 'infinity'::timestamptz);
insert into public.telegram_bot_settings (key, value) values ('last_four_days_from', 'soon');
insert into seen select 'A junk', to_jsonb(app_private.last4_from()::text);
update public.telegram_bot_settings set value = '2026-13-45T99:00:00Z' where key = 'last_four_days_from';
insert into seen select 'A bad', to_jsonb(app_private.last4_from()::text);
update public.telegram_bot_settings set value = '' where key = 'last_four_days_from';
insert into seen select 'A empty', to_jsonb(app_private.last4_from()::text);
select pg_temp.check('A2: empty, junk or an impossible date = off, never an error',
  (select count(*) = 3 and bool_and(v = '"infinity"'::jsonb) from seen where k like 'A %'), (select jsonb_agg(v)::text from seen where k like 'A %'));
delete from public.telegram_bot_settings where key = 'last_four_days_from';
select pg_temp.check('A3: the days default to 4', app_private.last4_days() = 4);

-- off: a tier-4 loan funded at F, repaid on day 20 (its 2nd half, six days before the last four)
select pg_temp.person(10, 15, 'g4');
select pg_temp.loan(10, 10, (select f from t0), pg_temp.day(30), pg_temp.at(20));
select pg_temp.check('A4: off: the step counts from the 2nd half (the date the growth step used before)',
  (select app_private.loan_full_from_at(l) = app_private.loan_reward_from_at(l) and not app_private.loan_on_last4(l)
   from public.loans l where l.id = pg_temp.l(10)));
insert into seen select 'A off', pg_temp.grow(10);
select pg_temp.check('A5: off: repaid in the 2nd half = the step, waiting to be CLAIMED, no "auto", limit unchanged',
  (select v->>'status' = 'applied' and v->>'kind' = 'full' and (v->>'to_limit')::numeric = 25 and (v->>'claim')::boolean and not (v ? 'auto')
   from seen where k = 'A off')
  and pg_temp.cs(10) = 15 and pg_temp.waiting(10) = 10 and pg_temp.told(10, 'claim') = 1 and pg_temp.told(10, 'landed') = 0,
  (select v::text from seen where k = 'A off'));
select pg_temp.check('A6: off: that repayment earns no extra Pandesal spin',
  app_private.daily_early_loan(pg_temp.u(10), pg_temp.at(20, '13:00')) is null);

-- ════ B. switch on (F - 1 day); a loan funded before it ═══════════════════════════════════════════════════
insert into public.telegram_bot_settings (key, value) select 'last_four_days_from', to_char((f - interval '1 day') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from t0;
select pg_temp.check('B0: the switch reads back', app_private.last4_from() = (select f - interval '1 day' from t0));
select pg_temp.person(11, 15, 'g4');
select pg_temp.loan(11, 11, (select f - interval '36 hours' from t0), pg_temp.day(29), pg_temp.at(20));
select pg_temp.check('B1: funded before the switch (and after the tier switch): not on the rule',
  (select not app_private.loan_on_last4(l) and l.funded_at >= app_private.ladder5_from() from public.loans l where l.id = pg_temp.l(11)));
insert into seen select 'B old', pg_temp.grow(11);
select pg_temp.check('B2: its 2nd-half repayment is the step, claimed, as before',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 25 and (v->>'claim')::boolean and not (v ? 'auto') from seen where k = 'B old')
  and pg_temp.cs(11) = 15 and pg_temp.waiting(11) = 10,
  (select v::text from seen where k = 'B old'));

-- ════ C. a loan funded from the switch: the edge ══════════════════════════════════════════════════════════
select pg_temp.person(20, 15, 'g4');
select pg_temp.loan(20, 20, (select f from t0), pg_temp.day(30), pg_temp.at(25, '23:59'));
select pg_temp.check('C1: the step counts from 00:00 Manila four days before the due day (day 26), later than the 2nd half',
  (select app_private.loan_on_last4(l) and app_private.loan_full_from_at(l) = pg_temp.at(26, '00:00')
     and app_private.loan_reward_from_at(l) = pg_temp.at(15, '00:00')
   from public.loans l where l.id = pg_temp.l(20)),
  (select app_private.loan_full_from_at(l)::text || ' / ' || app_private.loan_reward_from_at(l)::text from public.loans l where l.id = pg_temp.l(20)));
insert into seen select 'C before', pg_temp.grow(20);
select pg_temp.check('C2: one minute before it (day 25, 23:59): the early spin, not the step (this roll wins nothing)',
  (select v->>'status' = 'none' and v->>'reason' = 'spin_lost' and (v->>'spin')::boolean and v->>'kind' = 'early' from seen where k = 'C before')
  and pg_temp.cs(20) = 15 and pg_temp.waiting(20) = 0 and pg_temp.marker(20) = 'spin',
  (select v::text from seen where k = 'C before'));
select pg_temp.check('C3: and the +$1 floor still follows a lost spin',
  (app_private.repay_plus_one_at(pg_temp.l(20), pg_temp.at(26, '00:05'))->>'status') = 'applied');

select pg_temp.person(21, 15, 'g4');
select pg_temp.loan(21, 21, (select f from t0), pg_temp.day(30), pg_temp.at(26, '00:00'));
insert into seen select 'C at', pg_temp.grow(21);
select pg_temp.check('C4: at 00:00 on day 26: the step LANDS (auto, nothing to claim), the limit is $25',
  (select v->>'status' = 'applied' and v->>'kind' = 'full' and (v->>'from_limit')::numeric = 15 and (v->>'to_limit')::numeric = 25
     and (v->>'auto')::boolean and not (v->>'claim')::boolean and not (v->>'spin')::boolean from seen where k = 'C at')
  and pg_temp.cs(21) = 25 and pg_temp.waiting(21) = 0 and pg_temp.marker(21) = 'step',
  (select v::text from seen where k = 'C at'));
select pg_temp.check('C5: it is recorded as a claimed raise (source step, this loan, claimed in full at that moment)',
  (select count(*) = 1 and bool_and(c.source = 'step' and c.amount = 10 and c.claimed_amount = 10 and c.claimed_at is not null
     and c.from_limit = 15 and c.to_limit = 25 and c.ref = pg_temp.l(21))
   from public.limit_claims c where c.user_id = pg_temp.u(21)));
select pg_temp.check('C6: they are told the limit went up (15 -> 25), and never "tap to claim"',
  pg_temp.told(21, 'landed') = 1 and pg_temp.told(21, 'claim') = 0
  and (select (s.body->>'from')::numeric = 15 and (s.body->>'to')::numeric = 25 from net.sent s
       where s.body->>'userId' = pg_temp.u(21)::text and s.body->>'action' = 'limit_up'),
  (select jsonb_agg(s.body)::text from net.sent s where s.body->>'userId' = pg_temp.u(21)::text));

select pg_temp.check('C6b: the every-3rd on-time count still moves on (the answer carries it, as a claimed step does)',
  (select (v->'sure'->>'count')::int = 1 from seen where k = 'C at'), (select (v->'sure')::text from seen where k = 'C at'));

select pg_temp.person(22, 15, 'g4');
select pg_temp.loan(22, 22, (select f from t0), pg_temp.day(30), pg_temp.at(30, '23:30'));
insert into seen select 'C due', pg_temp.grow(22);
select pg_temp.check('C7: late in the evening of the due day: on time, it lands',
  (select (v->>'auto')::boolean and (v->>'to_limit')::numeric = 25 from seen where k = 'C due') and pg_temp.cs(22) = 25,
  (select v::text from seen where k = 'C due'));

-- ════ D. tiers, caps and the cases that do not change ═════════════════════════════════════════════════════
select pg_temp.person(30, 10, 'g2');
select pg_temp.loan(30, 30, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'D g2', pg_temp.grow(30);
select pg_temp.check('D1: tier 2 is NOT on the rule: +$2 is earned and CLAIMED as before ($10 stays, $2 waits), not automatic',
  (select v->>'kind' = 'full' and (v->>'to_limit')::numeric = 12 and (v->>'claim')::boolean and not (v ? 'auto') from seen where k = 'D g2')
  and pg_temp.cs(30) = 10 and pg_temp.waiting(30) = 2
  and (select not app_private.loan_on_last4(l) and app_private.loan_full_from_at(l) = app_private.loan_reward_from_at(l) from public.loans l where l.id = pg_temp.l(30)),
  (select v::text from seen where k = 'D g2'));
select pg_temp.person(31, 15, 'g3');
select pg_temp.loan(31, 31, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'D g3', pg_temp.grow(31);
select pg_temp.check('D2: tier 3 is NOT on the rule: +$5 is earned and CLAIMED as before, not automatic',
  (select v->>'kind' = 'full' and (v->>'to_limit')::numeric = 20 and (v->>'claim')::boolean and not (v ? 'auto') from seen where k = 'D g3')
  and pg_temp.cs(31) = 15 and pg_temp.waiting(31) = 5,
  (select v::text from seen where k = 'D g3'));
-- tier 3, repaid on day 20: the 2nd half, before the last four days
select pg_temp.person(43, 15, 'g3');
select pg_temp.loan(43, 43, (select f from t0), pg_temp.day(30), pg_temp.at(20));
insert into seen select 'D g3 half', pg_temp.grow(43);
select pg_temp.check('D2b: tier 3 repaying in the 2nd half (day 20) still earns the full step, as before',
  (select v->>'kind' = 'full' and (v->>'to_limit')::numeric = 20 and (v->>'claim')::boolean from seen where k = 'D g3 half') and pg_temp.waiting(43) = 5,
  (select v::text from seen where k = 'D g3 half'));
select pg_temp.check('D2c: and that loan earns no extra Pandesal spin from this rule',
  app_private.daily_early_loan(pg_temp.u(43), pg_temp.at(20, '13:00')) is null);
-- tier 4, the same day 20: on the rule, so only the spin
select pg_temp.person(44, 15, 'g4');
select pg_temp.loan(44, 44, (select f from t0), pg_temp.day(30), pg_temp.at(20));
insert into seen select 'D g4 half', pg_temp.grow(44);
select pg_temp.check('D2d: tier 4 repaying on that same day 20 is before its last four days: the spin, not the step',
  (select v->>'kind' is distinct from 'full' and not coalesce((v->>'auto')::boolean, false) from seen where k = 'D g4 half') and pg_temp.cs(44) = 15,
  (select v::text from seen where k = 'D g4 half'));
select pg_temp.person(32, 15, 'g5');
select pg_temp.loan(32, 32, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'D g5', pg_temp.grow(32);
select pg_temp.check('D3: tier 5: +$10 lands ($15 -> $25)',
  (select (v->>'auto')::boolean and (v->>'to_limit')::numeric = 25 from seen where k = 'D g5') and pg_temp.cs(32) = 25,
  (select v::text from seen where k = 'D g5'));

select pg_temp.person(33, 58, 'g4');
select pg_temp.loan(33, 33, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'D top', pg_temp.grow(33);
select pg_temp.check('D4: two dollars under the top: only $2 lands ($58 -> $60), never past the top',
  (select (v->>'auto')::boolean and (v->>'to_limit')::numeric = 60 from seen where k = 'D top') and pg_temp.cs(33) = 60 and pg_temp.waiting(33) = 0,
  (select v::text from seen where k = 'D top'));

select pg_temp.person(34, 20, 'g4');
insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (pg_temp.u(34), 'admin', 10, gen_random_uuid(), pg_temp.at(20));
select pg_temp.loan(34, 34, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'D month', pg_temp.grow(34);
select pg_temp.check('D5: the month already used up: nothing (reason budget), the limit stays',
  (select v->>'status' = 'none' and v->>'reason' = 'budget' from seen where k = 'D month') and pg_temp.cs(34) = 20 and pg_temp.waiting(34) = 0,
  (select v::text from seen where k = 'D month'));

select pg_temp.person(35, 15, 'g4');
select pg_temp.loan(35, 35, (select f from t0), pg_temp.day(30), pg_temp.at(31, '10:00'));
insert into seen select 'D grace', pg_temp.grow(35);
select pg_temp.check('D6: ten hours late (grace): half the step, CLAIMED as before, not automatic',
  (select v->>'kind' = 'grace' and (v->>'to_limit')::numeric = 20 and (v->>'claim')::boolean and not (v ? 'auto') from seen where k = 'D grace')
  and pg_temp.cs(35) = 15 and pg_temp.waiting(35) = 5,
  (select v::text from seen where k = 'D grace'));

select pg_temp.person(36, 15, 'g4');
select pg_temp.loan(36, 36, (select f from t0), pg_temp.day(30), pg_temp.at(34));
insert into seen select 'D late', pg_temp.grow(36);
select pg_temp.check('D7: four days late: nothing', (select v->>'status' = 'none' and v->>'reason' = 'late' from seen where k = 'D late') and pg_temp.cs(36) = 15);

select pg_temp.person(37, 15, 'g4');
select pg_temp.loan(37, 37, (select f from t0), pg_temp.day(30), pg_temp.at(3));
insert into seen select 'D quick', pg_temp.grow(37);
select pg_temp.check('D8: repaid on day 3: nothing (under 7 days)', (select v->>'status' = 'none' and v->>'reason' = 'too_early' from seen where k = 'D quick'));

-- a 10-day loan: 2nd half from day 5, last four days from day 6, the 7-day floor at day 7 10:00
select pg_temp.person(38, 15, 'g4');
select pg_temp.loan(38, 38, (select f from t0), pg_temp.day(10), pg_temp.at(6, '15:00'));
select pg_temp.check('D9: a 10-day loan: the step counts from day 6 (four days before), after its 2nd half (day 5)',
  (select app_private.loan_full_from_at(l) = pg_temp.at(6, '00:00') and app_private.loan_reward_from_at(l) = pg_temp.at(5, '00:00')
   from public.loans l where l.id = pg_temp.l(38)));
insert into seen select 'D short6', pg_temp.grow(38);
select pg_temp.check('D10: but repaid on day 6 it is still under 7 days: nothing',
  (select v->>'status' = 'none' and v->>'reason' = 'too_early' from seen where k = 'D short6'), (select v::text from seen where k = 'D short6'));
select pg_temp.person(39, 15, 'g4');
select pg_temp.loan(39, 39, (select f from t0), pg_temp.day(10), pg_temp.at(8));
insert into seen select 'D short8', pg_temp.grow(39);
select pg_temp.check('D11: repaid on day 8: it lands', (select (v->>'auto')::boolean from seen where k = 'D short8') and pg_temp.cs(39) = 25,
  (select v::text from seen where k = 'D short8'));
-- a 6-day loan: four days before the due day is day 2, before its 2nd half (day 3): the 2nd half stays the floor
select pg_temp.person(40, 15, 'g4');
select pg_temp.loan(40, 40, (select f from t0), pg_temp.day(6), null);
select pg_temp.check('D12: a 6-day loan: never sooner than the 2nd half (day 3, not day 2)',
  (select app_private.loan_full_from_at(l) = app_private.loan_reward_from_at(l) and app_private.loan_full_from_at(l) >= pg_temp.at(3, '00:00')
   from public.loans l where l.id = pg_temp.l(40)),
  (select app_private.loan_full_from_at(l)::text from public.loans l where l.id = pg_temp.l(40)));

select pg_temp.person(41, 15, 'g1');
select pg_temp.loan(41, 41, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'D g1', pg_temp.grow(41);
select pg_temp.check('D13: tier 1 never grows', (select v->>'status' = 'none' and v->>'reason' = 'tier1' from seen where k = 'D g1') and pg_temp.cs(41) = 15);

-- a legacy joiner (before 2026-09-01): the plain step, from the 2nd half, claimed; the rule is not theirs
select pg_temp.person(42, 20, null, '2026-08-01+08');
select pg_temp.loan(42, 42, (select f from t0), pg_temp.day(30), pg_temp.at(20));
insert into seen select 'D legacy', pg_temp.grow(42, 'step');
select pg_temp.check('D14: a legacy joiner repaying on day 20 (2nd half, before the last four days) still gets their step, not automatic',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric > 20 and not (v ? 'auto') from seen where k = 'D legacy'),
  (select v::text from seen where k = 'D legacy'));

-- ════ E. it cannot land: overdue elsewhere ═════════════════════════════════════════════════════════════════
select pg_temp.person(50, 15, 'g4');
select pg_temp.loan(51, 50, (select f - interval '2 hours' from t0), pg_temp.day(12), null, 5);       -- a small loan, still open, overdue by day 27
select pg_temp.loan(50, 50, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'E overdue', pg_temp.grow(50);
select pg_temp.check('E1: another loan is overdue: the step is earned but WAITS (claim, not auto); the limit stays',
  (select v->>'status' = 'applied' and (v->>'claim')::boolean and not (v->>'auto')::boolean and (v->>'to_limit')::numeric = 25 from seen where k = 'E overdue')
  and pg_temp.cs(50) = 15 and pg_temp.waiting(50) = 10,
  (select v::text from seen where k = 'E overdue'));
select pg_temp.check('E2: and they are told it is waiting, not that it landed', pg_temp.told(50, 'claim') = 1 and pg_temp.told(50, 'landed') = 0);

-- ════ F. again = already; the month is charged once ═══════════════════════════════════════════════════════
select pg_temp.check('F1: the same loan again: "already", the limit is not raised twice',
  pg_temp.grow(21)->>'status' = 'already' and pg_temp.cs(21) = 25
  and (select count(*) = 1 from public.limit_claims c where c.user_id = pg_temp.u(21)));
select pg_temp.check('F2: the 30-day number is charged once for it ($10 of tier 4''s $10)',
  app_private.spin_budget_used(pg_temp.u(21), pg_temp.at(26, '01:00'), null, true) = 10,
  app_private.spin_budget_used(pg_temp.u(21), pg_temp.at(26, '01:00'), null, true)::text);
select pg_temp.check('F3: so the +$1 does not follow a step that landed',
  (app_private.repay_plus_one_at(pg_temp.l(21), pg_temp.at(26, '00:10'))->>'status') = 'none');

-- ════ G. the Pandesal spin after a repayment ══════════════════════════════════════════════════════════════
insert into public.telegram_bot_settings (key, value) values ('pandesal_spend', 'on') on conflict (key) do update set value = excluded.value;
select pg_temp.check('G1: the step that landed (day 26): that loan earns the extra Pandesal spin',
  app_private.daily_early_loan(pg_temp.u(21), pg_temp.at(26, '08:00')) = pg_temp.l(21),
  app_private.daily_early_loan(pg_temp.u(21), pg_temp.at(26, '08:00'))::text);
select pg_temp.check('G2: the month used up: it earns the Pandesal spin too',
  app_private.daily_early_loan(pg_temp.u(34), pg_temp.at(27, '13:00')) = pg_temp.l(34));
select pg_temp.check('G3: an early repayment that got the limit wheel: no Pandesal spin on top',
  app_private.daily_early_loan(pg_temp.u(20), pg_temp.at(26, '08:00')) is null);
select pg_temp.check('G4: a loan funded before the switch: none',
  app_private.daily_early_loan(pg_temp.u(11), pg_temp.at(20, '13:00')) is null);
select pg_temp.check('G5: paid late: none', app_private.daily_early_loan(pg_temp.u(36), pg_temp.at(34, '13:00')) is null);
select pg_temp.check('G6: under 7 days keeps its own spin, as before',
  app_private.daily_early_loan(pg_temp.u(37), pg_temp.at(3, '13:00')) = pg_temp.l(37),
  coalesce(app_private.daily_early_loan(pg_temp.u(37), pg_temp.at(3, '13:00'))::text, 'null'));
select pg_temp.check('G7: three days after the repayment the spin is gone',
  app_private.daily_early_loan(pg_temp.u(21), pg_temp.at(29, '08:00')) is null);

select pg_temp.check('G8: a legacy joiner (not on the tiers) gets no extra spin from this rule',
  app_private.daily_early_loan(pg_temp.u(42), pg_temp.at(20, '13:00')) is null);
-- the real spin, twice on the day of the repayment: the day's own spin, then the extra one for that loan
insert into seen select 'G spin1', app_private.daily_spin_at(pg_temp.u(21), pg_temp.at(26, '08:00'), 0.5);
insert into seen select 'G spin2', app_private.daily_spin_at(pg_temp.u(21), pg_temp.at(26, '08:01'), 0.5);
select pg_temp.check('G9: spinning that day writes the extra spin for that loan (kind early), once',
  (select count(*) = 1 from public.daily_spins d where d.user_id = pg_temp.u(21) and d.kind = 'early' and d.loan_id = pg_temp.l(21)),
  (select jsonb_agg(v)::text from seen where k like 'G spin%'));
select pg_temp.check('G10: and after it the loan earns no further spin',
  app_private.daily_early_loan(pg_temp.u(21), pg_temp.at(26, '08:05')) is null);

-- ════ H. what the app is told about an open loan ══════════════════════════════════════════════════════════
select pg_temp.person(60, 15, 'g4');
select pg_temp.loan(60, 60, (select f from t0), pg_temp.day(30), null);
select pg_temp.as_user(pg_temp.u(60));
set role authenticated;
insert into seen select 'H new', public.my_limit_growth(pg_temp.l(60));
reset role;
select pg_temp.check('H1: an open loan on the rule: full_from is day 26 00:00 Manila, the step is $10, and it is automatic',
  (select (v->'open_loan'->>'full_from')::timestamptz = pg_temp.at(26, '00:00') and (v->'open_loan'->>'full_amount')::numeric = 10
     and (v->'open_loan'->>'full_auto')::boolean and v->'open_loan'->>'phase' = 'early' from seen where k = 'H new'),
  (select (v->'open_loan')::text from seen where k = 'H new'));
select pg_temp.person(61, 15, 'g4');
select pg_temp.loan(61, 61, (select f - interval '36 hours' from t0), pg_temp.day(29), null);
select pg_temp.as_user(pg_temp.u(61));
set role authenticated;
insert into seen select 'H old', public.my_limit_growth(pg_temp.l(61));
reset role;
select pg_temp.as_user(null);
select pg_temp.check('H2: an open loan funded before the switch: the 2nd half (or day 7), not automatic',
  (select (v->'open_loan'->>'full_from')::timestamptz = app_private.early_rule_counts_from(l, false) and not (v->'open_loan'->>'full_auto')::boolean
   from seen, public.loans l where k = 'H old' and l.id = pg_temp.l(61)),
  (select (v->'open_loan')::text from seen where k = 'H old'));

-- ════ I. a paced borrower can use a raise that landed ═════════════════════════════════════════════════════
select pg_temp.check('I1: the landed raise counts as claimed after that repayment (what the pace engine adds)',
  (select coalesce(sum(coalesce(c.claimed_amount, c.amount)), 0) = 10 from public.limit_claims c, public.loans l
   where l.id = pg_temp.l(21) and c.user_id = pg_temp.u(21) and c.claimed_at is not null and c.claimed_at > l.repaid_at));

-- ════ J. no raise without income proof ════════════════════════════════════════════════════════════════════
update public.telegram_bot_settings set value = 'on' where key = 'raise_needs_proof';
select pg_temp.person(70, 15, 'g4');
select pg_temp.check('J0: the proof rule is on and this borrower has shown nothing', app_private.raise_proof_state(pg_temp.u(70)) = 'send',
  app_private.raise_proof_state(pg_temp.u(70)));
select pg_temp.loan(70, 70, (select f from t0), pg_temp.day(30), pg_temp.at(27));
insert into seen select 'J grow', pg_temp.grow(70);
select pg_temp.check('J1: proof missing, repaid in the last four days: the step is earned but does NOT land, it waits',
  (select v->>'status' = 'applied' and v->>'kind' = 'full' and (v->>'to_limit')::numeric = 25 and (v->>'claim')::boolean
     and not coalesce((v->>'auto')::boolean, false) from seen where k = 'J grow')
  and pg_temp.cs(70) = 15 and pg_temp.waiting(70) = 10,
  (select v::text from seen where k = 'J grow') || ' cs ' || pg_temp.cs(70) || ' waiting ' || pg_temp.waiting(70));
select pg_temp.check('J2: one waiting claim for that loan, one "your raise is waiting" message, no "your limit is now"',
  (select count(*) = 1 and bool_and(c.claimed_at is null) from public.limit_claims c where c.user_id = pg_temp.u(70) and c.ref = pg_temp.l(70))
  and pg_temp.told(70, 'claim') = 1 and pg_temp.told(70, 'landed') = 0,
  'claim msgs ' || pg_temp.told(70, 'claim') || ' landed msgs ' || pg_temp.told(70, 'landed'));
insert into seen select 'J claim', app_private.claim_limit_increase_at(pg_temp.u(70),
  (select c.id from public.limit_claims c where c.user_id = pg_temp.u(70) and c.ref = pg_temp.l(70)), pg_temp.at(27, '12:30'));
select pg_temp.check('J3: claiming it is refused for the proof, nothing lost',
  (select (v->>'claimed')::numeric = 0 and v->>'reason' = 'proof' and (v->>'remaining')::numeric = 10 from seen where k = 'J claim')
  and pg_temp.cs(70) = 15 and pg_temp.waiting(70) = 10,
  (select v::text from seen where k = 'J claim'));
select pg_temp.check('J4: the Pandesal spin after the repayment does not wait for the proof',
  app_private.daily_early_loan(pg_temp.u(70), pg_temp.at(27, '13:00')) = pg_temp.l(70),
  coalesce(app_private.daily_early_loan(pg_temp.u(70), pg_temp.at(27, '13:00'))::text, 'null'));
select pg_temp.person(71, 15, 'g4');
select pg_temp.loan(71, 71, (select f from t0), pg_temp.day(30), null);
select pg_temp.as_user(pg_temp.u(71));
set role authenticated;
insert into seen select 'J open', public.my_limit_growth(pg_temp.l(71));
reset role;
select pg_temp.check('J5: an open loan on the rule, proof missing: the same date and step, but NOT said to be automatic',
  (select (v->'open_loan'->>'full_from')::timestamptz = pg_temp.at(26, '00:00') and (v->'open_loan'->>'full_amount')::numeric = 10
     and not (v->'open_loan'->>'full_auto')::boolean from seen where k = 'J open'),
  (select (v->'open_loan')::text from seen where k = 'J open'));
-- the proof rule off stands in for "the proof is in" (state ok)
update public.telegram_bot_settings set value = 'off' where key = 'raise_needs_proof';
insert into seen select 'J open ok', public.my_limit_growth(pg_temp.l(71));
select pg_temp.as_user(null);
select pg_temp.check('J6: proof ok: the open loan is said to be automatic again',
  (select (v->'open_loan'->>'full_auto')::boolean from seen where k = 'J open ok'),
  (select (v->'open_loan')::text from seen where k = 'J open ok'));
insert into seen select 'J claim ok', app_private.claim_limit_increase_at(pg_temp.u(70),
  (select c.id from public.limit_claims c where c.user_id = pg_temp.u(70) and c.ref = pg_temp.l(70)), pg_temp.at(28));
select pg_temp.check('J7: proof ok: the waiting raise is claimed in full ($15 -> $25), once',
  (select (v->>'claimed')::numeric = 10 from seen where k = 'J claim ok') and pg_temp.cs(70) = 25 and pg_temp.waiting(70) = 0,
  (select v::text from seen where k = 'J claim ok') || ' cs ' || pg_temp.cs(70));

-- ════ the answer ══════════════════════════════════════════════════════════════════════════════════════════
select name, ok, detail from results where not ok;
select (count(*) filter (where ok))::text || '/' || count(*)::text || ' passed' from results;
\endif

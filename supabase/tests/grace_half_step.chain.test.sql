-- Late within 48 hours = half step (migration 20261201180000_grace_half_step.sql), on the FULL chain: every
-- staging migration in order, then this file's migration (once, or twice).
--
-- Run against a THROWAWAY database only (never production), one with the whole migration chain applied:
--   psql -d chaintest -v run_tests=1 -f supabase/tests/grace_half_step.chain.test.sql
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, example.test addresses).
-- Dates: every loan is due on day D or later, D = the later of 2026-12-24 and three days from today, so the
-- loans are always funded after the tier switch (ladder5_from) and repaid "in the last 30 days".
--
--   A  gate CLOSED: the growth step writes nothing, the notice is staging's, income_refresh_state is unchanged
--   B  on time = the full step, unchanged (tiers 2 and 4)
--   C  grace in each tier: tier 2 two graces -> +$1 once; tier 3 $2 + half saved, then the half pays; tier 4
--      and 5 +$5; a tier-4 step cut by the cap -> $1 + half saved
--   D  the 48-hour edge: 47 h 59 late = grace, 49 h late = nothing
--   E  halves never pass the 30-day number or the cap; tier 1 never grows
--   F  a grace repayment is not on time: no sure-path count, no spin, not on time for streaks / Pandesal
--   G  Indonesia and legacy joiners: unchanged (their step, late or not; no grace record)
--   H  two-payment loans
--   I  the borrower's notice
--   J  fresh income after any late repayment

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
  select ('9a000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('9b000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
-- day D (see the top) and the end of a due day (Manila)
create temp table t0 as select greatest(date '2026-12-24', current_date + 3) as d;
create or replace function pg_temp.d(k int default 0) returns date language sql as $$ select d + k from t0 $$;
create or replace function pg_temp.dend(p date) returns timestamptz language sql as $$ select app_private.loan_day_end(p, 'Asia/Manila') $$;
-- A made-up borrower n: approved, verified, joined p_joined, limit p_cs; p_group: a team row naming the tier
-- (with its cap as the team number), or null (no team row).
create or replace function pg_temp.person(n int, p_cs numeric, p_group text, p_cap numeric default null, p_joined timestamptz default '2026-11-10+08', p_market text default null)
returns void language plpgsql as $$
begin
  insert into auth.users (id, email, created_at) values (pg_temp.u(n), 'grace' || n || '@example.test', p_joined) on conflict (id) do nothing;
  insert into public.users (id, email, username) values (pg_temp.u(n), 'grace' || n || '@example.test', 'test_grace_' || n) on conflict (id) do nothing;
  update public.users set created_at = p_joined, loan_access_status = 'approved', is_didit = 'ACTIVE', cs = p_cs, monthly_income = '10_14k',
    income_type = 'full-time', market = p_market, market_set_at = case when p_market is null then null else p_joined end
  where id = pg_temp.u(n);
  if p_group is not null then
    insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id)
    values (pg_temp.u(n), coalesce(p_cap, (select g.top_usd from app_private.ladder_groups() g where g.id = p_group), 15), p_group)
    on conflict (user_id) do update set ceiling_usd = excluded.ceiling_usd, group_id = excluded.group_id;
  end if;
  -- (approval puts a tier's start amount on the limit; the limit this test wants goes back on after it)
  update public.users set cs = p_cs where id = pg_temp.u(n);
end $$;
-- Loan n of borrower p at their full limit, due on day p_due, funded 14 days before the end of that day,
-- fully repaid at (end of the due day + p_off). Negative p_off = before the end of the due day (on time).
create or replace function pg_temp.loan(n int, p int, p_due date, p_off interval) returns void language plpgsql as $$
declare v_cs numeric := (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p));
begin
  alter table public.loans disable trigger trg_enforce_id_first_loan_small;
  insert into public.loans (id, tracking_id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, loan_status, funded_at, market)
  values (pg_temp.l(n), 'LOAN-grace-' || n, pg_temp.u(p), pg_temp.u(1), v_cs, round(v_cs * 1.1, 2), 'x', p_due::timestamp at time zone 'UTC', 'USDC', 'Lent',
          pg_temp.dend(p_due) - interval '14 days', (select market from public.users where id = pg_temp.u(p)));
  alter table public.loans enable trigger trg_enforce_id_first_loan_small;
  update public.loans set limit_when_requested = v_cs where id = pg_temp.l(n);
  update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = pg_temp.dend(p_due) + p_off,
    credit_limit_at_repayment = v_cs
  where id = pg_temp.l(n);
end $$;
-- The growth step for loan n (tier rule: 'full'), at its repayment time + 1 minute, with a losing roll.
create or replace function pg_temp.grow(n int, p_kind text default 'full', p_step_to numeric default null) returns jsonb language sql as $$
  select app_private.apply_loan_progression_roll_at(l.id, p_kind, u.cs, p_step_to, null, l.repaid_at + interval '1 minute', 0.999)
  from public.loans l join public.users u on u.id = l.borrower_user_id where l.id = pg_temp.l(n) $$;
create or replace function pg_temp.halves(p int) returns int language sql as $$
  select coalesce((select halves from public.limit_half_steps where user_id = pg_temp.u(p)), 0) $$;
create or replace function pg_temp.waiting(p int) returns numeric language sql as $$ select app_private.pending_claims(pg_temp.u(p)) $$;
create or replace function pg_temp.gs(n int) returns jsonb language sql as $$
  select to_jsonb(g) - 'loan_id' - 'user_id' - 'created_at' from public.loan_grace_steps g where g.loan_id = pg_temp.l(n) $$;

-- the lender
select pg_temp.person(1, 15, null);

-- ════ A. the gate CLOSED (nothing of this release is in force) ═══════════════════════════════════════════
select pg_temp.check('A0: the gate is closed after the migrations', not app_private.ladder_live());
select pg_temp.check('A1: the migration noted when the grace rules started (ladder_deploy_state.grace_rules_from)',
  (select grace_rules_from is not null from public.ladder_deploy_state));
select pg_temp.person(10, 15, null);
select pg_temp.loan(10, 10, pg_temp.d(), interval '10 hours');      -- late, in grace
select pg_temp.loan(11, 10, pg_temp.d(14), interval '3 days');      -- late, past grace
insert into seen select 'A grow', pg_temp.grow(10, 'step', 25);
select pg_temp.check('A2: closed gate: the growth step answers not_deployed and writes nothing (no marker, no grace row, no half)',
  (select v = '{"status": "skip", "reason": "not_deployed"}'::jsonb from seen where k = 'A grow')
  and not exists (select 1 from public.loan_progressions where user_id = pg_temp.u(10))
  and not exists (select 1 from public.loan_grace_steps) and not exists (select 1 from public.limit_half_steps),
  (select v::text from seen where k = 'A grow'));
select pg_temp.as_user(pg_temp.u(10));
insert into seen select 'A refresh', public.income_refresh_state();
insert into seen select 'A notice', public.my_limit_notice();
insert into seen select 'A notice staging', app_private.my_limit_notice_staging();
select pg_temp.as_user(null);
select pg_temp.check('A3: closed gate: income_refresh_state answers exactly as before for a late payer (switch off: days 0, not stale, no "late" key)',
  (select v = '{"days": 0, "stale": false, "proof_at": null}'::jsonb from seen where k = 'A refresh'),
  (select v::text from seen where k = 'A refresh'));
select pg_temp.check('A4: closed gate: my_limit_notice is staging''s body (no "late" / "grace" keys)',
  (select v from seen where k = 'A notice') = (select v from seen where k = 'A notice staging')
  and not ((select v from seen where k = 'A notice') ? 'grace') and not ((select v from seen where k = 'A notice') ? 'late'),
  (select v::text from seen where k = 'A notice'));
update public.telegram_bot_settings set value = '60' where key = 'income_refresh_days';
insert into public.telegram_bot_settings (key, value) select 'income_refresh_days', '60' where not exists (select 1 from public.telegram_bot_settings where key = 'income_refresh_days');
select pg_temp.as_user(pg_temp.u(10));
insert into seen select 'A refresh 60', public.income_refresh_state();
select pg_temp.as_user(null);
select pg_temp.check('A5: closed gate, freshness switch on, no proof: still exactly the old answer (not stale, no "late")',
  (select v = '{"days": 60, "stale": false, "proof_at": null}'::jsonb from seen where k = 'A refresh 60'),
  (select v::text from seen where k = 'A refresh 60'));
delete from public.telegram_bot_settings where key = 'income_refresh_days';

-- ════ the gate opens ═══════════════════════════════════════════════════════════════════════════════════════
select app_private.ladder_mark_functions_deployed(now() - interval '1 minute');
select app_private.backfill_window_progressions();
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';

-- ════ B. on time = the full step, unchanged ════════════════════════════════════════════════════════════════
select pg_temp.person(20, 15, 'g2');
select pg_temp.loan(20, 20, pg_temp.d(), interval '-2 hours');
insert into seen select 'B t2', pg_temp.grow(20);
select pg_temp.person(21, 30, 'g4');
select pg_temp.loan(21, 21, pg_temp.d(), interval '-1 minute');
insert into seen select 'B t4', pg_temp.grow(21);
select pg_temp.check('B1: tier 2 on time: +$1 earned (a claim), no grace record, no half saved',
  (select v->>'status' = 'applied' and v->>'kind' = 'full' and (v->>'to_limit')::numeric - (v->>'from_limit')::numeric = 1 and not v ? 'grace' from seen where k = 'B t2')
  and pg_temp.waiting(20) = 1 and pg_temp.cs(20) = 15 and pg_temp.gs(20) is null and pg_temp.halves(20) = 0,
  (select v::text from seen where k = 'B t2'));
select pg_temp.check('B2: tier 4 paid one minute before the end of the due day (Manila) is on time: +$10',
  (select v->>'status' = 'applied' and v->>'kind' = 'full' and (v->>'to_limit')::numeric = 40 from seen where k = 'B t4')
  and pg_temp.waiting(21) = 10 and pg_temp.gs(21) is null,
  (select v::text from seen where k = 'B t4'));

-- ════ C. grace in each tier ════════════════════════════════════════════════════════════════════════════════
-- tier 2 (step +$1): two graces -> +$1 once
select pg_temp.person(30, 15, 'g2');
select pg_temp.loan(30, 30, pg_temp.d(), interval '10 hours');
insert into seen select 'C t2 a', pg_temp.grow(30);
select pg_temp.check('C1: tier 2, first grace: half of +$1 = $0 now, the half is saved (nothing to claim yet)',
  (select v->>'status' = 'none' and v->>'reason' = 'grace_half_saved' and v->>'kind' = 'grace'
          and v->'grace' = '{"would_step": 1, "paid": 0, "half_saved": true}'::jsonb from seen where k = 'C t2 a')
  and pg_temp.halves(30) = 1 and pg_temp.waiting(30) = 0 and pg_temp.cs(30) = 15
  and (select kind from public.loan_progressions where loan_id = pg_temp.l(30)) = 'none',
  (select v::text from seen where k = 'C t2 a'));
select pg_temp.loan(31, 30, pg_temp.d(14), interval '30 hours');
insert into seen select 'C t2 b', pg_temp.grow(31);
select pg_temp.check('C2: tier 2, second grace: the two halves make +$1, earned as a claim; the saved half is used up',
  (select v->>'status' = 'applied' and v->>'kind' = 'grace' and (v->>'to_limit')::numeric = 16 and (v->>'claim')::boolean
          and v->'grace' = '{"would_step": 1, "paid": 1, "half_saved": false}'::jsonb from seen where k = 'C t2 b')
  and pg_temp.halves(30) = 0 and pg_temp.waiting(30) = 1 and pg_temp.cs(30) = 15
  and (select source = 'step' and amount = 1 and claimed_at is null from public.limit_claims where user_id = pg_temp.u(30))
  and (select kind = 'step' and to_limit - from_limit = 1 from public.loan_progressions where loan_id = pg_temp.l(31)),
  (select v::text from seen where k = 'C t2 b'));
select pg_temp.check('C3: the same loan again: "already", nothing new (no second raise, the half stays as it is)',
  pg_temp.grow(31)->>'status' = 'already' and pg_temp.grow(30)->>'status' = 'already'
  and pg_temp.halves(30) = 0 and pg_temp.waiting(30) = 1);
-- tier 3 (step up to +$5, $5 a month)
select pg_temp.person(32, 15, 'g3');
select pg_temp.loan(32, 32, pg_temp.d(), interval '1 hour');
insert into seen select 'C t3 a', pg_temp.grow(32);
select pg_temp.loan(33, 32, pg_temp.d(10), interval '20 hours');
insert into seen select 'C t3 b', pg_temp.grow(33);
select pg_temp.check('C4: tier 3 grace: half of $5 = $2 now (rounded down), the half dollar is saved',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric - (v->>'from_limit')::numeric = 2
          and v->'grace' = '{"would_step": 5, "paid": 2, "half_saved": true}'::jsonb from seen where k = 'C t3 a'),
  (select v::text from seen where k = 'C t3 a'));
select pg_temp.check('C5: tier 3, a second grace inside the same 30 days: on time would get only $3 (the month has $3 left), half = $1.50 + the saved half = $2 now, nothing saved; the month used $4 of $5',
  (select v->>'status' = 'applied' and (v->>'from_limit')::numeric = 17 and (v->>'to_limit')::numeric = 19
          and v->'grace' = '{"would_step": 3, "paid": 2, "half_saved": false}'::jsonb from seen where k = 'C t3 b')
  and pg_temp.halves(32) = 0 and pg_temp.waiting(32) = 4
  and app_private.spin_budget_used(pg_temp.u(32), (select repaid_at from public.loans where id = pg_temp.l(33)) + interval '2 minutes', null, true) = 4,
  (select v::text from seen where k = 'C t3 b'));
-- tiers 4 and 5 (step up to +$10): $5, nothing saved
select pg_temp.person(34, 15, 'g4');
select pg_temp.loan(34, 34, pg_temp.d(), interval '47 hours');
insert into seen select 'C t4', pg_temp.grow(34);
select pg_temp.person(35, 20, 'g5');
select pg_temp.loan(35, 35, pg_temp.d(), interval '5 minutes');
insert into seen select 'C t5', pg_temp.grow(35);
select pg_temp.check('C6: tier 4 grace (47 h late): +$5, no half left over',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 20 and v->'grace' = '{"would_step": 10, "paid": 5, "half_saved": false}'::jsonb from seen where k = 'C t4')
  and pg_temp.halves(34) = 0 and pg_temp.waiting(34) = 5,
  (select v::text from seen where k = 'C t4'));
select pg_temp.check('C7: tier 5 grace (5 minutes late): +$5',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 25 and v->'grace' = '{"would_step": 10, "paid": 5, "half_saved": false}'::jsonb from seen where k = 'C t5')
  and pg_temp.waiting(35) = 5,
  (select v::text from seen where k = 'C t5'));
-- tier 4 near its cap: on time would get $3 (60 - 57) -> $1 now + a half saved
select pg_temp.person(36, 57, 'g4');
select pg_temp.loan(36, 36, pg_temp.d(), interval '2 hours');
insert into seen select 'C t4 cap', pg_temp.grow(36);
select pg_temp.check('C8: tier 4 three dollars under the cap: half of $3 = $1 now and a half saved',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 58 and v->'grace' = '{"would_step": 3, "paid": 1, "half_saved": true}'::jsonb from seen where k = 'C t4 cap')
  and pg_temp.halves(36) = 1,
  (select v::text from seen where k = 'C t4 cap'));

-- ════ D. the 48-hour edge ══════════════════════════════════════════════════════════════════════════════════
select pg_temp.person(40, 15, 'g4');
select pg_temp.loan(40, 40, pg_temp.d(), interval '47 hours 59 minutes');
select pg_temp.person(41, 15, 'g4');
select pg_temp.loan(41, 41, pg_temp.d(), interval '49 hours');
select pg_temp.person(42, 15, 'g4');
select pg_temp.loan(42, 42, pg_temp.d(), interval '48 hours');
insert into seen select 'D 47h59', pg_temp.grow(40);
insert into seen select 'D 49h', pg_temp.grow(41);
insert into seen select 'D 48h', pg_temp.grow(42);
select pg_temp.check('D1: 47 h 59 min after the end of the due day: grace, +$5',
  (select v->>'kind' = 'grace' and (v->'grace'->>'paid')::numeric = 5 from seen where k = 'D 47h59'),
  (select v::text from seen where k = 'D 47h59'));
select pg_temp.check('D2: 49 h late: nothing, as before (none / late), no grace record, no half, nothing to claim',
  (select v = '{"status": "none", "reason": "late"}'::jsonb from seen where k = 'D 49h')
  and pg_temp.gs(41) is null and pg_temp.halves(41) = 0 and pg_temp.waiting(41) = 0
  and (select kind from public.loan_progressions where loan_id = pg_temp.l(41)) = 'none',
  (select v::text from seen where k = 'D 49h'));
select pg_temp.check('D3: exactly 48 h late is past the grace (the window is "less than 48 hours", like on time is "before the end of the day")',
  (select v->>'reason' = 'late' from seen where k = 'D 48h'),
  (select v::text from seen where k = 'D 48h'));
select pg_temp.check('D4: the helper itself: on time is never grace; grace is never on time',
  (select not app_private.is_loan_repaid_in_grace(l) and app_private.is_loan_repaid_on_time(l) from public.loans l where id = pg_temp.l(20))
  and (select app_private.is_loan_repaid_in_grace(l) and not app_private.is_loan_repaid_on_time(l) from public.loans l where id = pg_temp.l(40))
  and (select not app_private.is_loan_repaid_in_grace(l) from public.loans l where id = pg_temp.l(41))
  and app_private.late_grace_hours() = 48);

-- ════ E. halves never pass the 30-day number or the cap; tier 1 never grows ════════════════════════════════
-- tier 5 with $9 of its $10 month already used (a team step)
select pg_temp.person(50, 30, 'g5');
insert into public.limit_budget_extras (user_id, kind, amount, created_at) values (pg_temp.u(50), 'admin', 9, pg_temp.dend(pg_temp.d()) - interval '5 days');
select pg_temp.loan(50, 50, pg_temp.d(), interval '3 hours');
insert into seen select 'E m1', pg_temp.grow(50);
select pg_temp.loan(51, 50, pg_temp.d(3), interval '3 hours');
insert into seen select 'E m2', pg_temp.grow(51);
select pg_temp.loan(52, 50, pg_temp.d(6), interval '3 hours');
insert into seen select 'E m3', pg_temp.grow(52);
select pg_temp.check('E1: $1 left in the month: on time would get $1, so grace gives $0 and saves a half',
  (select v->>'reason' = 'grace_half_saved' and v->'grace' = '{"would_step": 1, "paid": 0, "half_saved": true}'::jsonb from seen where k = 'E m1'),
  (select v::text from seen where k = 'E m1'));
select pg_temp.check('E2: the next grace with $1 still left: the two halves make $1, the month is now exactly used ($10 of $10)',
  (select v->>'status' = 'applied' and v->'grace' = '{"would_step": 1, "paid": 1, "half_saved": false}'::jsonb from seen where k = 'E m2')
  and app_private.spin_budget_used(pg_temp.u(50), (select repaid_at from public.loans where id = pg_temp.l(51)) + interval '2 minutes', null, true) = 10,
  (select v::text from seen where k = 'E m2'));
select pg_temp.check('E3: the month used up: a third grace gives nothing and saves NO half (none / budget, no grace record)',
  (select v->>'status' = 'none' and v->>'reason' = 'budget' and v->>'kind' = 'grace' from seen where k = 'E m3')
  and pg_temp.gs(52) is null and pg_temp.halves(50) = 0 and pg_temp.waiting(50) = 1,
  (select v::text from seen where k = 'E m3'));
-- tier 2 at its cap ($25), with a half saved already
select pg_temp.person(53, 25, 'g2');
insert into public.limit_half_steps (user_id, halves) values (pg_temp.u(53), 1);
select pg_temp.loan(53, 53, pg_temp.d(), interval '3 hours');
insert into seen select 'E cap', pg_temp.grow(53);
select pg_temp.check('E4: at the cap: nothing, the saved half stays a half (never paid past the cap, never two halves saved)',
  (select v->>'status' = 'none' and v->>'reason' = 'ceiling' from seen where k = 'E cap')
  and pg_temp.halves(53) = 1 and pg_temp.waiting(53) = 0 and pg_temp.cs(53) = 25,
  (select v::text from seen where k = 'E cap'));
select pg_temp.check('E5: a saved half is 0 or 1, never more (the table refuses 2)',
  (select count(*) = 0 from public.limit_half_steps where halves not in (0, 1)));
-- tier 1
select pg_temp.person(54, 15, 'g1', 15);
select pg_temp.loan(54, 54, pg_temp.d(), interval '3 hours');
insert into seen select 'E t1', pg_temp.grow(54);
select pg_temp.check('E6: tier 1 repaid in grace: nothing (tier1), no grace record, no half',
  (select v = '{"status": "none", "reason": "tier1"}'::jsonb from seen where k = 'E t1')
  and pg_temp.gs(54) is null and pg_temp.halves(54) = 0 and pg_temp.waiting(54) = 0,
  (select v::text from seen where k = 'E t1'));

-- ════ F. a grace repayment is not on time ══════════════════════════════════════════════════════════════════
select pg_temp.check('F1: the sure path never counts a grace repayment (no "repaid" event, no count), on-time ones are counted',
  not exists (select 1 from public.limit_sure_events where kind = 'repaid' and ref in (pg_temp.l(30), pg_temp.l(31), pg_temp.l(32), pg_temp.l(34), pg_temp.l(35), pg_temp.l(40)))
  and coalesce((select repaid_count from public.limit_sure_state where user_id = pg_temp.u(30)), 0) = 0
  and exists (select 1 from public.limit_sure_events where kind = 'repaid' and ref = pg_temp.l(20))
  and (select not (v ? 'sure') from seen where k = 'C t2 b'));
select pg_temp.check('F2: no spin for a grace repayment (no Limit Spin row), and is_loan_repaid_on_time (streaks, Pandesal on-time rewards) says false',
  not exists (select 1 from public.limit_boost_spins where loan_id in (pg_temp.l(30), pg_temp.l(31), pg_temp.l(32), pg_temp.l(33), pg_temp.l(34), pg_temp.l(35)))
  and (select bool_and(not coalesce(app_private.is_loan_repaid_on_time(l), false)) from public.loans l
       where l.id in (pg_temp.l(30), pg_temp.l(31), pg_temp.l(32), pg_temp.l(34), pg_temp.l(35), pg_temp.l(40))));
select pg_temp.check('F3: a counted repayment needs on time: loan_repay_counts is false for a grace loan, true for the on-time one',
  (select not app_private.loan_repay_counts(l, 15) from public.loans l where id = pg_temp.l(30))
  and (select app_private.loan_repay_counts(l, 15) from public.loans l where id = pg_temp.l(20)));
-- not approved: the grace step waits like a full one (a hold), nothing written on the loan
select pg_temp.person(55, 15, 'g3');
select pg_temp.loan(55, 55, pg_temp.d(), interval '3 hours');
-- (after the loan: a funded loan marks its borrower approved)
update public.users set loan_access_status = 'none' where id = pg_temp.u(55);
insert into seen select 'F hold', pg_temp.grow(55);
select pg_temp.check('F4: a borrower who is not approved right now: the grace step is held (not_approved), nothing written, no half',
  (select v->>'status' = 'not_approved' from seen where k = 'F hold')
  and not exists (select 1 from public.loan_progressions where loan_id = pg_temp.l(55)) and pg_temp.gs(55) is null and pg_temp.halves(55) = 0
  and exists (select 1 from public.loan_growth_holds where loan_id = pg_temp.l(55) and reason = 'not_approved'),
  (select v::text from seen where k = 'F hold'));

-- ════ G. Indonesia and legacy joiners: unchanged ════════════════════════════════════════════════════════════
select pg_temp.person(60, 40, null, null, '2026-07-01+08');                       -- legacy joiner
select pg_temp.loan(60, 60, pg_temp.d(), interval '10 hours');
insert into seen select 'G legacy', pg_temp.grow(60, 'step', 50);
select pg_temp.person(61, 15, null, null, '2026-11-12+08', 'ID');                  -- Indonesia, on the track from the start
select pg_temp.loan(61, 61, pg_temp.d(), interval '10 hours');
insert into seen select 'G id', pg_temp.grow(61, 'step', 25);
select pg_temp.check('G1: a legacy joiner paid late in "grace": their step as before (+$10, late does not block it), no grace record, no half',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 50 and not v ? 'grace' and coalesce(v->>'kind', '') <> 'grace' from seen where k = 'G legacy')
  and pg_temp.gs(60) is null and pg_temp.halves(60) = 0,
  (select v::text from seen where k = 'G legacy'));
select pg_temp.check('G2: an Indonesian borrower paid late in "grace": their step as before (+$10), no grace record, no half',
  app_private.is_id_exempt(pg_temp.u(61))
  and (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 25 and not v ? 'grace' from seen where k = 'G id')
  and pg_temp.gs(61) is null and pg_temp.halves(61) = 0,
  (select v::text from seen where k = 'G id'));

-- ════ H. two-payment loans (the existing rule: the loan counts when its last part is paid) ═════════════════
-- built as rows only (the helper is what the growth step asks)
create or replace function pg_temp.split(p_first_late interval, p_last_off interval) returns public.loans language sql as $$
  select jsonb_populate_record(null::public.loans, jsonb_build_object(
    'repayment_status', 'Paid', 'total_repayment_amount', 22, 'repaid_amount', 22, 'due_timezone', 'Asia/Manila',
    'due_date', (pg_temp.d(14))::timestamp at time zone 'UTC',
    'repayment_schedule', jsonb_build_array(jsonb_build_object('due', pg_temp.d(), 'amount', 11), jsonb_build_object('due', pg_temp.d(14), 'amount', 11)),
    'repayment_schedule_late_at', case when p_first_late is null then null else pg_temp.dend(pg_temp.d()) + p_first_late end,
    'repaid_at', pg_temp.dend(pg_temp.d(14)) + p_last_off)) $$;
select pg_temp.check('H1: both parts on time: on time, not grace',
  app_private.is_loan_repaid_on_time(pg_temp.split(null, interval '-1 hour')) and not app_private.is_loan_repaid_in_grace(pg_temp.split(null, interval '-1 hour')));
select pg_temp.check('H2: first part 20 h late, last part on time: grace',
  not app_private.is_loan_repaid_on_time(pg_temp.split(interval '20 hours', interval '-1 hour')) and app_private.is_loan_repaid_in_grace(pg_temp.split(interval '20 hours', interval '-1 hour')));
select pg_temp.check('H3: first part 5 days late, last part on time: late (not grace)',
  not app_private.is_loan_repaid_in_grace(pg_temp.split(interval '5 days', interval '-1 hour')));
select pg_temp.check('H4: first part on time, last part 30 h late: grace; 50 h late: not',
  app_private.is_loan_repaid_in_grace(pg_temp.split(null, interval '30 hours')) and not app_private.is_loan_repaid_in_grace(pg_temp.split(null, interval '50 hours')));
select pg_temp.check('H5: first part 20 h late AND last part 50 h late: not grace',
  not app_private.is_loan_repaid_in_grace(pg_temp.split(interval '20 hours', interval '50 hours')));

-- ════ I. the borrower's notice ════════════════════════════════════════════════════════════════════════════
select pg_temp.as_user(pg_temp.u(34));
insert into seen select 'I grace', public.my_limit_notice();
select pg_temp.as_user(pg_temp.u(41));
insert into seen select 'I late', public.my_limit_notice();
select pg_temp.as_user(pg_temp.u(30));
insert into seen select 'I grace half', public.my_limit_notice();
select pg_temp.as_user(pg_temp.u(20));
insert into seen select 'I on time', public.my_limit_notice();
select pg_temp.as_user(null);
select pg_temp.check('I1: grace: "grace": true with its time, and NOT "late" (the late card would say "did not grow")',
  (select (v->>'grace')::boolean and v->>'grace_since' is not null and v->'late' = 'false'::jsonb from seen where k = 'I grace'),
  (select v::text from seen where k = 'I grace'));
select pg_temp.check('I2: 49 h late: "late": true as before, no "grace" key (exactly the five keys it had)',
  (select (v->>'late')::boolean and (select array_agg(x order by x) from jsonb_object_keys(v) x) = array['late', 'late_since', 'limit', 'show', 'since'] from seen where k = 'I late'),
  (select v::text from seen where k = 'I late'));
select pg_temp.check('I3: tier 2 whose second grace paid the +$1: "grace": true (its latest repayment)',
  (select (v->>'grace')::boolean and v->'late' = 'false'::jsonb from seen where k = 'I grace half'),
  (select v::text from seen where k = 'I grace half'));
select pg_temp.check('I4: on time: neither, no "grace" key (and "late" stays a boolean: the website reads the gate from it)',
  (select not v ? 'grace' and v->'late' = 'false'::jsonb from seen where k = 'I on time'),
  (select v::text from seen where k = 'I on time'));
select pg_temp.as_user(null);
select pg_temp.check('I5: signed out: exactly {"show": false, "late": false} as before',
  public.my_limit_notice() = '{"show": false, "late": false}'::jsonb, public.my_limit_notice()::text);

-- ════ J. fresh income after any late repayment ═════════════════════════════════════════════════════════════
select pg_temp.as_user(pg_temp.u(34));
insert into seen select 'J grace', public.income_refresh_state();
select pg_temp.as_user(pg_temp.u(41));
insert into seen select 'J late', public.income_refresh_state();
select pg_temp.as_user(pg_temp.u(20));
insert into seen select 'J on time', public.income_refresh_state();
select pg_temp.as_user(null);
select pg_temp.check('J1: repaid in grace: the next request asks for fresh income (stale, late), with the freshness switch OFF and no proof ever sent',
  (select v = '{"days": 0, "stale": true, "proof_at": null, "late": true}'::jsonb from seen where k = 'J grace'),
  (select v::text from seen where k = 'J grace'));
select pg_temp.check('J2: repaid 49 h late: asked too',
  (select (v->>'stale')::boolean and (v->>'late')::boolean from seen where k = 'J late'),
  (select v::text from seen where k = 'J late'));
select pg_temp.check('J3: on time: not asked (the answer as before)',
  (select v = '{"days": 0, "stale": false, "proof_at": null}'::jsonb from seen where k = 'J on time'),
  (select v::text from seen where k = 'J on time'));
-- they send income information after the late repayment: the ask goes (sent back = asked again)
insert into public.income_documents (user_id, status, verdict, decision, created_at)
values (pg_temp.u(41), 'done', 'resend', null, (select repaid_at from public.loans where id = pg_temp.l(41)) + interval '1 hour');
select pg_temp.as_user(pg_temp.u(41));
insert into seen select 'J resend', public.income_refresh_state();
select pg_temp.as_user(null);
insert into public.income_documents (user_id, status, verdict, decision, created_at)
values (pg_temp.u(41), 'done', null, null, (select repaid_at from public.loans where id = pg_temp.l(41)) + interval '2 hours');
select pg_temp.as_user(pg_temp.u(41));
insert into seen select 'J sent', public.income_refresh_state();
select pg_temp.as_user(null);
select pg_temp.check('J4: a send that was sent back does not count (still asked); a newer send being read clears the ask',
  (select (v->>'stale')::boolean from seen where k = 'J resend')
  and (select not (v->>'stale')::boolean and not v ? 'late' from seen where k = 'J sent'),
  (select jsonb_agg(v)::text from seen where k in ('J resend', 'J sent')));
-- a proof sent BEFORE the late repayment does not count
insert into public.income_documents (user_id, status, verdict, decision, created_at)
values (pg_temp.u(34), 'done', 'looks_good', 'approved', (select repaid_at from public.loans where id = pg_temp.l(34)) - interval '3 days');
select pg_temp.as_user(pg_temp.u(34));
insert into seen select 'J older proof', public.income_refresh_state();
select pg_temp.as_user(null);
select pg_temp.check('J5: an approved proof from before the late repayment does not answer it (still asked)',
  (select (v->>'stale')::boolean and (v->>'late')::boolean and v->>'proof_at' is not null from seen where k = 'J older proof'),
  (select v::text from seen where k = 'J older proof'));
-- a late repayment from before the rule started (before grace_rules_from) does not ask
update public.loans set funded_at = g - interval '20 days', due_date = g - interval '5 days', repaid_at = g - interval '1 day'
from (select grace_rules_from as g from public.ladder_deploy_state) s where id = pg_temp.l(11);
update public.loans set repaid_at = pg_temp.dend(pg_temp.d()) - interval '1 hour' where id = pg_temp.l(10);
select pg_temp.as_user(pg_temp.u(10));
insert into seen select 'J before', public.income_refresh_state();
select pg_temp.as_user(null);
select pg_temp.check('J6: a late repayment from before the rule started does not ask (one on time, one 4 days late before the rule)',
  (select not app_private.is_loan_repaid_on_time(l) from public.loans l where id = pg_temp.l(11)) and
  (select v = '{"days": 0, "stale": false, "proof_at": null}'::jsonb from seen where k = 'J before'),
  (select v::text from seen where k = 'J before'));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- No stand-ins: this file runs on a database with the whole migration chain (see the top).
select 1;
\endif

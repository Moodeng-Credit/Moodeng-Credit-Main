-- Early repay = play to grow for every loan repaid from the cutover (migration 20261202080000_early_rule_all.sql),
-- on the FULL chain: every staging migration in order, then that migration (once, or twice).
--
-- Run against a THROWAWAY database only (never production), one with the whole migration chain applied:
--   psql -d chaintest -v run_tests=1 -f supabase/tests/early_rule_all.chain.test.sql
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, example.test addresses).
-- Fixed dates: the gate is opened as of 2026-11-20 and the cutover is set to 2026-12-01 12:00 Manila in this file,
-- so every result is the same whatever day it runs (the growth step takes the clock as an argument).
--
--   A  the migration set the switch (an ISO time, not moved by a second run) and the helpers read junk safely
--   B  the step rule, a loan funded BEFORE 2026-11-27 (the old 48-hour rule):
--        repaid before the cutover keeps its step; repaid after it on day 6 = nothing (no claim, nothing written);
--        held into its 2nd half after the cutover = the step, as before
--   C  a 12-day loan funded before 2026-11-27: its 2nd half starts before day 7, so day 7 is the floor
--   D  the first spin ladder (low income, funded 2026-11-28 .. ladder5_from): under 7 days after the cutover =
--      nothing; from day 7 = the spin, as before
--   E  rollback: the switch cleared = the old 48-hour rule again
--   F  the notice: a repayment too early from the cutover shows "stays" (show: true); the pace engine calls it early
--   G  what the quest on offer adds (my_pace_bump): never past the stored limit or the month; null with no quest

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
  select ('9e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('9f000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.waiting(p int) returns numeric language sql as $$ select app_private.pending_claims(pg_temp.u(p)) $$;
create or replace function pg_temp.claims(p int) returns bigint language sql as $$ select count(*) from public.limit_claims where user_id = pg_temp.u(p) $$;
create or replace function pg_temp.marker(n int) returns text language sql as $$ select kind from public.loan_progressions where loan_id = pg_temp.l(n) $$;
-- A made-up borrower n: approved, verified, joined 2026-11-10, limit p_cs; p_income '10_14k' = the first spin
-- ladder's low income (old_rule 'spin'), '15_25k' = the step rule. p_group: a team row naming the tier.
create or replace function pg_temp.person(n int, p_cs numeric, p_income text, p_group text default null)
returns void language plpgsql as $$
begin
  insert into auth.users (id, email, created_at) values (pg_temp.u(n), 'early' || n || '@example.test', '2026-11-10+08') on conflict (id) do nothing;
  insert into public.users (id, email, username) values (pg_temp.u(n), 'early' || n || '@example.test', 'test_early_' || n) on conflict (id) do nothing;
  update public.users set created_at = '2026-11-10+08', loan_access_status = 'approved', is_didit = 'ACTIVE', cs = p_cs,
    monthly_income = p_income, income_type = 'full-time'
  where id = pg_temp.u(n);
  if p_group is not null then
    insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id)
    values (pg_temp.u(n), (select g.top_usd from app_private.ladder_groups() g where g.id = p_group), p_group)
    on conflict (user_id) do update set ceiling_usd = excluded.ceiling_usd, group_id = excluded.group_id;
  end if;
  update public.users set cs = p_cs where id = pg_temp.u(n);
end $$;
-- Loan n of borrower p for p_amount (default: their full limit), funded at p_funded, due on day p_due (Manila),
-- fully repaid at p_repaid (null = still open).
create or replace function pg_temp.loan(n int, p int, p_funded timestamptz, p_due date, p_repaid timestamptz, p_amount numeric default null)
returns void language plpgsql as $$
declare v_cs numeric := coalesce(p_amount, (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p)));
begin
  alter table public.loans disable trigger trg_enforce_id_first_loan_small;
  insert into public.loans (id, tracking_id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, loan_status, funded_at, created_at)
  values (pg_temp.l(n), 'LOAN-early-' || n, pg_temp.u(p), pg_temp.u(1), v_cs, round(v_cs * 1.1, 2), 'x', p_due::timestamp at time zone 'UTC', 'USDC', 'Lent',
          p_funded, p_funded - interval '1 hour');
  alter table public.loans enable trigger trg_enforce_id_first_loan_small;
  update public.loans set limit_when_requested = (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p)) where id = pg_temp.l(n);
  if p_repaid is not null then
    update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = p_repaid,
      credit_limit_at_repayment = (select app_private.effective_limit(cs) from public.users where id = pg_temp.u(p))
    where id = pg_temp.l(n);
  end if;
end $$;
-- The growth step for loan n as the edge function calls it (step rule: 'step' to cs + 10; spin: drawn 3), at its
-- repayment time + 1 minute.
create or replace function pg_temp.grow(n int, p_kind text) returns jsonb language sql as $$
  select app_private.apply_loan_progression_roll_at(l.id, p_kind, u.cs, case when p_kind = 'step' then u.cs + 10 end,
    case when p_kind = 'spin' then 3 end, l.repaid_at + interval '1 minute', 0.999)
  from public.loans l join public.users u on u.id = l.borrower_user_id where l.id = pg_temp.l(n) $$;

-- ════ A. the switch ═══════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('A1: the migration set early_rule_all_from to an ISO time (when it ran), and early_rule_all_from() reads it',
  (select value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' from public.telegram_bot_settings where key = 'early_rule_all_from')
  and app_private.early_rule_all_from() between now() - interval '1 day' and now(),
  (select value from public.telegram_bot_settings where key = 'early_rule_all_from'));
select pg_temp.check('A2: the Messenger switch exists (on) and the notification type is there',
  (select value = 'on' from public.telegram_bot_settings where key = 'early_repay_play_msg')
  and exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'loan_notification_type' and e.enumlabel = 'early_repay_play'));
update public.telegram_bot_settings set value = '' where key = 'early_rule_all_from';
insert into seen select 'A empty', to_jsonb(app_private.early_rule_all_from()::text);
update public.telegram_bot_settings set value = 'soon' where key = 'early_rule_all_from';
insert into seen select 'A junk', to_jsonb(app_private.early_rule_all_from()::text);
update public.telegram_bot_settings set value = '2026-13-45T99:00:00Z' where key = 'early_rule_all_from';
insert into seen select 'A bad date', to_jsonb(app_private.early_rule_all_from()::text);
select pg_temp.check('A3: empty, junk or an impossible date = infinity (off), never an error',
  (select count(*) = 3 and bool_and(v = '"infinity"'::jsonb) from seen where k in ('A empty', 'A junk', 'A bad date')),
  (select jsonb_agg(v)::text from seen where k like 'A %'));
-- this file's fixed cutover: 2026-12-01 12:00 Manila (04:00 UTC)
update public.telegram_bot_settings set value = '2026-12-01T04:00:00Z' where key = 'early_rule_all_from';
select pg_temp.check('A4: the cutover reads back', app_private.early_rule_all_from() = timestamptz '2026-12-01 12:00+08');

-- the lender, the gate open (as of 2026-11-20, so these loans are all after it), claims on
select pg_temp.person(1, 15, '15_25k');
select app_private.ladder_mark_functions_deployed(timestamptz '2026-11-20 00:00+08');
select app_private.backfill_window_progressions();
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
insert into public.telegram_bot_settings (key, value) select 'limit_claims', 'on' where not exists (select 1 from public.telegram_bot_settings where key = 'limit_claims');

-- ════ B. the step rule, funded before 2026-11-27 ═══════════════════════════════════════════════════════
-- 14 days: funded 2026-11-25 17:05 Manila, due 2026-12-09 (2nd half from 2026-12-02 00:00 Manila)
select pg_temp.person(10, 15, '15_25k');
select pg_temp.check('B0: the borrower is on the step rule (old_rule step) and the loan is before ladder5_from',
  app_private.limit_ceiling(pg_temp.u(10))->>'old_rule' = 'step' and timestamptz '2026-11-25 17:05+08' < app_private.ladder5_from());
select pg_temp.loan(10, 10, '2026-11-25 17:05+08', '2026-12-09', '2026-12-01 11:19+08');      -- day 6, BEFORE the cutover
insert into seen select 'B before', pg_temp.grow(10, 'step');
select pg_temp.check('B1: repaid on day 6 BEFORE the cutover: keeps the old rule (48 hours) -> the step (cut to the tier''s month), earned as a claim',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric > 15 and (v->>'claim')::boolean from seen where k = 'B before')
  and pg_temp.waiting(10) > 0 and pg_temp.marker(10) = 'step',
  (select v::text from seen where k = 'B before'));
select pg_temp.check('B2: the same loan again: "already", nothing new',
  pg_temp.grow(10, 'step')->>'status' = 'already' and pg_temp.claims(10) = 1);

select pg_temp.person(11, 15, '15_25k');
select pg_temp.loan(11, 11, '2026-11-25 17:05+08', '2026-12-09', '2026-12-01 14:00+08');      -- day 6, AFTER the cutover
insert into seen select 'B after', pg_temp.grow(11, 'step');
select pg_temp.check('B3: repaid on day 6 AFTER the cutover: nothing (too_early; counts from day 7, which is later than its 2nd half), no claim, nothing written',
  (select v->>'status' = 'none' and v->>'reason' = 'too_early' and (v->>'counts_from')::timestamptz = timestamptz '2026-12-02 17:05+08' from seen where k = 'B after')
  and pg_temp.waiting(11) = 0 and pg_temp.claims(11) = 0 and pg_temp.marker(11) is null and pg_temp.cs(11) = 15,
  (select v::text from seen where k = 'B after'));
-- the same loan with no cutover row ever written would have stepped: the old rule, shown for contrast
select pg_temp.check('B4: and under the old rule that loan counted from 48 hours (what happened on 2026-12-01)',
  (select l.repaid_at >= l.funded_at + interval '48 hours' from public.loans l where l.id = pg_temp.l(11)));

select pg_temp.person(12, 15, '15_25k');
select pg_temp.loan(12, 12, '2026-11-25 17:05+08', '2026-12-09', '2026-12-03 10:00+08');      -- day 8, its 2nd half, on time
insert into seen select 'B held', pg_temp.grow(12, 'step');
select pg_temp.check('B5: held into its 2nd half (day 8) after the cutover, on time: the step, as before',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric > 15 and (v->>'claim')::boolean from seen where k = 'B held')
  and pg_temp.waiting(12) > 0,
  (select v::text from seen where k = 'B held'));

-- ════ C. a 12-day loan funded before 2026-11-27 ═════════════════════════════════════════════════════════
-- funded 2026-11-25 17:05 Manila, due 2026-12-07: 2nd half from 2026-12-01 00:00 Manila, day 7 = 2026-12-02 17:05
select pg_temp.person(20, 15, '15_25k');
select pg_temp.loan(20, 20, '2026-11-25 17:05+08', '2026-12-07', '2026-12-02 12:00+08');
insert into seen select 'C day6', pg_temp.grow(20, 'step');
select pg_temp.check('C1: in its 2nd half but under 7 days after funding: nothing (counts from day 7)',
  (select v->>'status' = 'none' and v->>'reason' = 'too_early' and (v->>'counts_from')::timestamptz = timestamptz '2026-12-02 17:05+08' from seen where k = 'C day6')
  and pg_temp.claims(20) = 0 and pg_temp.marker(20) is null,
  (select v::text from seen where k = 'C day6'));
select pg_temp.person(21, 15, '15_25k');
select pg_temp.loan(21, 21, '2026-11-25 17:05+08', '2026-12-07', '2026-12-02 18:00+08');
insert into seen select 'C day7', pg_temp.grow(21, 'step');
select pg_temp.check('C2: the same loan repaid just after day 7: the step',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric > 15 from seen where k = 'C day7'),
  (select v::text from seen where k = 'C day7'));

-- ════ D. the first spin ladder (low income, funded 2026-11-28 .. ladder5_from) ═════════════════════════
select pg_temp.person(30, 15, '10_14k');
select pg_temp.check('D0: the borrower is on the first spin ladder (old_rule spin)', app_private.limit_ceiling(pg_temp.u(30))->>'old_rule' = 'spin');
select pg_temp.loan(30, 30, '2026-11-29 10:00+08', '2026-12-29', '2026-12-02 10:00+08');      -- day 3, after the cutover
insert into seen select 'D day3', pg_temp.grow(30, 'spin');
select pg_temp.check('D1: first spin ladder, day 3 after the cutover: no spin (too_early, counts from day 7), nothing written',
  (select v->>'status' = 'none' and v->>'reason' = 'too_early' and (v->>'counts_from')::timestamptz = timestamptz '2026-12-06 10:00+08' from seen where k = 'D day3')
  and pg_temp.claims(30) = 0 and pg_temp.marker(30) is null
  and not exists (select 1 from public.limit_boost_spins where loan_id = pg_temp.l(30)),
  (select v::text from seen where k = 'D day3'));
select pg_temp.person(31, 15, '10_14k');
select pg_temp.loan(31, 31, '2026-11-29 10:00+08', '2026-12-29', '2026-12-06 11:00+08');      -- day 7
insert into seen select 'D day7', pg_temp.grow(31, 'spin');
select pg_temp.check('D2: first spin ladder, day 7: the spin, as before',
  (select v->>'status' in ('applied', 'waiting') and (v->>'spin')::boolean and (v->>'to_limit')::numeric > 15 from seen where k = 'D day7')
  and exists (select 1 from public.limit_boost_spins where loan_id = pg_temp.l(31)),
  (select v::text from seen where k = 'D day7'));
select pg_temp.person(32, 15, '10_14k');
select pg_temp.loan(32, 32, '2026-11-29 10:00+08', '2026-12-29', '2026-12-01 10:00+08');      -- day 2, BEFORE the cutover
insert into seen select 'D before', pg_temp.grow(32, 'spin');
select pg_temp.check('D3: first spin ladder, repaid before the cutover: keeps its spin (pay any time)',
  (select v->>'status' in ('applied', 'waiting') and (v->>'spin')::boolean from seen where k = 'D before'),
  (select v::text from seen where k = 'D before'));

-- ════ E. rollback: the switch cleared ═════════════════════════════════════════════════════════════════════
update public.telegram_bot_settings set value = '' where key = 'early_rule_all_from';
select pg_temp.person(40, 15, '15_25k');
select pg_temp.loan(40, 40, '2026-11-25 17:05+08', '2026-12-09', '2026-12-01 14:00+08');
insert into seen select 'E off', pg_temp.grow(40, 'step');
select pg_temp.check('E1: switch cleared: a day-6 repayment of a loan funded before 2026-11-27 steps again (the old 48-hour rule)',
  (select v->>'status' = 'applied' and (v->>'to_limit')::numeric > 15 from seen where k = 'E off'),
  (select v::text from seen where k = 'E off'));
select pg_temp.person(41, 15, '10_14k');
select pg_temp.loan(41, 41, '2026-11-29 10:00+08', '2026-12-29', '2026-12-02 10:00+08');
select pg_temp.check('E2: switch cleared: the first spin ladder pays any time again',
  pg_temp.grow(41, 'spin')->>'status' in ('applied', 'waiting'));
update public.telegram_bot_settings set value = '2026-12-01T04:00:00Z' where key = 'early_rule_all_from';

-- ════ F. the notice and the pace engine ═════════════════════════════════════════════════════════════════
-- borrower 11 (B3) repaid too early after the cutover; "the last 30 days" is read against now(), so the loan is
-- moved to repay one hour ago, funded 6 days before (same shape as B3).
update public.loans set funded_at = now() - interval '6 days', due_date = (now() + interval '8 days')::date::timestamp at time zone 'UTC',
  repaid_at = now() - interval '1 hour' where id = pg_temp.l(11);
update public.telegram_bot_settings set value = to_char((now() - interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') where key = 'early_rule_all_from';
select pg_temp.as_user(pg_temp.u(11));
insert into seen select 'F notice', public.my_limit_notice();
select pg_temp.as_user(null);
select pg_temp.check('F1: my_limit_notice: a full-limit loan repaid too early from the cutover = show (limit stays), same keys as before',
  (select (v->>'show')::boolean and (v->>'limit')::numeric = 15 and v ? 'since' and v ? 'late' and v ? 'late_since' and not v ? 'grace' from seen where k = 'F notice'),
  (select v::text from seen where k = 'F notice'));
-- the same loan repaid before the cutover (cutover moved after it): a 6-day repayment of a loan funded before
-- 2026-11-27 was "not too early" under the old rule -> no notice. (funded_at stays before 2026-11-27 for this.)
update public.loans set funded_at = timestamptz '2026-11-25 17:05+08' where id = pg_temp.l(11);
update public.telegram_bot_settings set value = '' where key = 'early_rule_all_from';
select pg_temp.as_user(pg_temp.u(11));
insert into seen select 'F notice off', public.my_limit_notice();
select pg_temp.as_user(null);
select pg_temp.check('F2: switch cleared: the old rule (48 hours after a funding before 2026-11-27) = no "stays" notice',
  (select not (v->>'show')::boolean from seen where k = 'F notice off'),
  (select v::text from seen where k = 'F notice off'));
update public.telegram_bot_settings set value = '2026-12-01T04:00:00Z' where key = 'early_rule_all_from';
select pg_temp.check('F3: the pace engine calls B3''s repayment early (before the 2nd half), whatever the funding date',
  (select l.repaid_at < app_private.loan_reward_from_at(l) from public.loans l where l.id = pg_temp.l(11)));

-- ════ G. what the quest on offer adds ══════════════════════════════════════════════════════════════════════
update public.pace_settings set mode = 'test', test_users = array[pg_temp.u(50), pg_temp.u(51)]::uuid[];
-- borrower 50: limit $20, last loan $15 repaid early one hour ago, asked again 30 minutes later (level 1)
select pg_temp.person(50, 20, '15_25k');
select pg_temp.loan(50, 50, now() - interval '3 days', (now() + interval '11 days')::date, now() - interval '1 hour', 15);
select pg_temp.loan(51, 50, now() - interval '30 minutes', (now() + interval '14 days')::date, null, 15);
update public.loans set loan_status = 'Requested', funded_at = null, created_at = now() - interval '30 minutes' where id = pg_temp.l(51);
select pg_temp.as_user(pg_temp.u(50));
insert into seen select 'G pace', public.my_pace();
insert into seen select 'G bump', public.my_pace_bump();
select pg_temp.as_user(null);
select pg_temp.check('G1: level 1 with a quest on offer: my_pace_bump = +$2 (the level 1 bump; room $20 - $15, the month has $5)',
  (select v->'quest' is not null from seen where k = 'G pace') and (select v = '{"bump": 2}'::jsonb from seen where k = 'G bump'),
  (select jsonb_agg(v)::text from seen where k in ('G pace', 'G bump')));
-- borrower 51: a FULL-limit loan repaid early: the paced limit is already the stored limit -> the bump is 0
select pg_temp.person(51, 15, '15_25k');
select pg_temp.loan(52, 51, now() - interval '3 days', (now() + interval '11 days')::date, now() - interval '1 hour');
select pg_temp.loan(53, 51, now() - interval '30 minutes', (now() + interval '14 days')::date, null);
update public.loans set loan_status = 'Requested', funded_at = null, created_at = now() - interval '30 minutes' where id = pg_temp.l(53);
select pg_temp.as_user(pg_temp.u(51));
insert into seen select 'G full', public.my_pace_bump();
select pg_temp.as_user(pg_temp.u(10));
insert into seen select 'G none', coalesce(public.my_pace_bump(), 'null'::jsonb);
select pg_temp.as_user(null);
select pg_temp.check('G2: a full-limit loan repaid early: the quest adds $0 (never past the stored limit), said as {"bump": 0}',
  (select v = '{"bump": 0}'::jsonb from seen where k = 'G full'), (select v::text from seen where k = 'G full'));
select pg_temp.check('G3: no quest (the engine is off for them): null',
  (select v = 'null'::jsonb from seen where k = 'G none'), (select v::text from seen where k = 'G none'));
select pg_temp.check('G4: looking wrote nothing (no pace state for either borrower)',
  not exists (select 1 from public.pace_state where user_id in (pg_temp.u(50), pg_temp.u(51))));
select pg_temp.check('G5: signed out: null', public.my_pace_bump() is null);

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- No stand-ins: this file runs on a database with the whole migration chain (see the top).
select 1;
\endif

-- Behaviour tests for migration 20261129100000_ladder_five_groups.sql (on top of
-- 20261128190100_limit_spin_hardening.sql).
--
-- Run against a THROWAWAY Postgres database only (never production). This file creates stand-ins for the
-- Supabase pieces the two migrations need, shaped like the live database BEFORE they are applied, then you
-- apply the migrations yourself (twice, to prove that is safe):
--
--   createdb ladder5test
--   psql -d ladder5test -f supabase/tests/ladder5.test.sql                              -- part 1 creates stubs
--   psql -d ladder5test -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d ladder5test -f supabase/migrations/20261128190100_limit_spin_hardening.sql  -- again, BEFORE the ladder
--   psql -d ladder5test -f supabase/migrations/20261129100000_ladder_five_groups.sql
--   psql -d ladder5test -f supabase/migrations/20261129100000_ladder_five_groups.sql    -- again
--   (the hardening file refuses to run once the ladder is applied: that is its guard, not a failure)
--   psql -d ladder5test -v run_tests=1 -f supabase/tests/ladder5.test.sql
--
-- Expected final line: "N/N passed". All people here are made up (numbered). The growth step and the unlock
-- job take the clock as an argument, so most results do not depend on the day you run this. The few that
-- use real documents or "the last 30 days" say "(skipped: ...)" once their fixed dates are too old (documents:
-- after 2027-02-27; the two November loans: after 2026-12-26) and still count as passed.
--
-- Section E is the test set of branch income-evidence-rule (ceiling_ai_evidence.test.sql) moved to the five
-- bands.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
-- This suite's loans are dated after the day it runs, so with 20261202080000_early_rule_all.sql applied every
-- repayment here would fall after its cutover. The rules tested here are the ones BEFORE that cutover: it is
-- switched off for this run (early_rule_all.chain.test.sql tests the cutover). No row = nothing to do.
update public.telegram_bot_settings set value = '' where key = 'early_rule_all_from';

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A made-up person: what they said at sign-up, and when they joined.
create or replace function pg_temp.person(n int, p_income text, p_type text default 'full-time', p_joined timestamptz default '2026-11-10+07')
returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at) values (pg_temp.u(n), 15, p_income, p_type, p_joined) $$;
-- The same with a limit and an access status.
create or replace function pg_temp.mk(n int, p_income text, p_cs int default 15, p_status text default 'approved', p_joined timestamptz default '2026-11-10+07')
returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), p_cs, p_income, 'full-time', p_joined, p_status, false) $$;
-- A loan numbered n for person p, funded at p_funded.
create or replace function pg_temp.loan(n int, p int, p_funded timestamptz, p_amount numeric default 15) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at) values (pg_temp.l(n), pg_temp.u(p), p_amount, 'Lent', p_funded) $$;
create or replace function pg_temp.c(n int) returns jsonb language sql as $$ select app_private.limit_ceiling(pg_temp.u(n)) $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.marks(n int) returns bigint language sql as $$ select count(*) from public.loan_progressions where loan_id = pg_temp.l(n) $$;
create or replace function pg_temp.mark(n int) returns text language sql as $$ select kind from public.loan_progressions where loan_id = pg_temp.l(n) $$;
create or replace function pg_temp.spins(n int) returns bigint language sql as $$ select count(*) from public.limit_boost_spins where loan_id = pg_temp.l(n) $$;
create or replace function pg_temp.banked(n int) returns boolean language sql as $$ select exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(n)) $$;
-- A COUNTED repayment for borrower p, repaid at p_at: a loan at their full limit, funded 10 days before, due
-- 20 days after, fully paid on time (what the notch bar and the bank need before they give anything: S1).
create or replace function pg_temp.counted(n int, p int, p_at timestamptz) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_at, repayment_status)
  select pg_temp.l(n), u.id, app_private.effective_limit(u.cs), 'Lent', p_at - interval '10 days', p_at + interval '20 days', p_at, 'Paid'
  from public.users u where u.id = pg_temp.u(p) $$;
-- The tier saved for loan n when it was asked for (the team-only table), or null.
create or replace function pg_temp.rt(n int) returns integer language sql as $$ select tier from public.loan_request_tiers where loan_id = pg_temp.l(n) $$;
-- M1: does an answer a borrower can read carry a tier? Any key with "tier" or "group" in it, a key "name",
-- or one of the tier ids / team names as a value.
create or replace function pg_temp.leaks(v jsonb) returns boolean language sql immutable as $$
  select coalesce(v::text ~* '"[^"]*(tier|group)[^"]*"\s*:' or v::text ~ '"name"\s*:' or v::text ~ '"(g[1-5]|NO LOAN|STARTER|CORE|GROWTH|PRIME)"', false) $$;
-- The growth step with the clock passed in.
-- The database reads the loan itself (Paid, repaid_at, second half or not), so the helper first marks the
-- loan repaid at p_now, with a due date that puts p_now before the second half for 'early' and inside it
-- (and on time) for everything else (the stand-in loan_reward_from_at is halfway between funding and the
-- due date). On the tier rule the database draws the spin itself from a roll; here p_drawn picks the roll:
-- none = 0.999 (a lost spin), 1 = 0 (the tier's first prize), 2 or more = 0.29 (the second prize of tiers
-- 3 to 5: +2 / +5 / +5; in tier 2 that roll loses).
create or replace function pg_temp.ap(p_loan int, p_kind text, p_cs numeric, p_step numeric, p_drawn numeric, p_now timestamptz)
returns jsonb language plpgsql as $$
begin
  update public.loans set repayment_status = 'Paid', repaid_at = p_now,
    due_date = coalesce(due_date, case when p_kind = 'early' then funded_at + 2 * (p_now - funded_at) + interval '10 days' else p_now end)
  where id = pg_temp.l(p_loan) and repayment_status is distinct from 'Paid';
  return app_private.apply_loan_progression_roll_at(pg_temp.l(p_loan), p_kind, p_cs, p_step, p_drawn, p_now,
    case when p_drawn is null then 0.999 when p_drawn <= 1 then 0 else 0.29 end);
end $$;
-- A made-up borrower in a tier, WITH the proof that tier needs: 1 = said under 10k; 2 = said 10-14k (no
-- proof needed); 3 / 4 = said 20-25k and a clean payslip of 18,000 / 22,000; 5 = an approved document 30,000.
create or replace function pg_temp.tier(n int, p_tier int, p_cs int default 15, p_status text default 'approved') returns void language plpgsql as $$
begin
  perform pg_temp.mk(n, case p_tier when 1 then 'under_10k' when 2 then '10_14k' else '20_25k' end, p_cs, p_status);
  if p_tier in (3, 4) then
    insert into public.pre_screenings (user_id, grade, graded_at, verdict)
    values (pg_temp.u(n), jsonb_build_object('income', jsonb_build_object('score', 9, 'read', jsonb_build_object('doc_type', 'payslip',
      'currency', 'PHP', 'readable', true, 'problem', null, 'warnings', '[]'::jsonb, 'net_pay', case p_tier when 3 then 18000 else 22000 end))),
      now() - interval '2 days', 'good');
  elsif p_tier = 5 then
    insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at)
    values (pg_temp.u(n), 'payslip', 'approved', 'done', 'green', 'looks_good', 90, '[]'::jsonb,
      jsonb_build_object('net_pay', 30000, 'months_covered', 1, 'monthly_in', 30000), jsonb_build_object('currency', 'PHP'), now() - interval '3 days');
  end if;
end $$;
-- A tier-rule repayment with every knob: held p_held after funding, on a loan of p_term, with this roll.
create or replace function pg_temp.tr(p_loan int, p_held interval, p_roll numeric, p_term interval default '30 days') returns jsonb language plpgsql as $$
declare
  v_now timestamptz;
  v_cs numeric;
begin
  update public.loans set repayment_status = 'Paid', repaid_at = funded_at + p_held, due_date = coalesce(due_date, funded_at + p_term)
  where id = pg_temp.l(p_loan) and repayment_status is distinct from 'Paid';
  select l.repaid_at, coalesce(u.cs, 15) into v_now, v_cs from public.loans l join public.users u on u.id = l.borrower_user_id where l.id = pg_temp.l(p_loan);
  return app_private.apply_loan_progression_roll_at(pg_temp.l(p_loan), 'early', v_cs, null, null, v_now, p_roll);
end $$;
-- The new edge functions "took over" long before any loan in this file was repaid (section S tests the window).
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
-- Spec 6p (raises are claimed) starts OFF: the ladder migration itself writes the switch (S3). Sections A to
-- U check the rules with it OFF (a raise goes straight onto the limit, as the "off" path promises); section
-- W switches it on and checks the claims.
insert into results select 'S3: the ladder migration itself wrote the claims switch, OFF (one row, value off; running the file again did not add or change it), and it reads off',
  coalesce((select count(*) = 1 and bool_and(value = 'off') from public.telegram_bot_settings where key = 'limit_claims') and not app_private.limit_claims_on(), false),
  (select string_agg(value, ',') from public.telegram_bot_settings where key = 'limit_claims');
-- One line per check.
create or replace function pg_temp.expect(p_name text, n int, p_ceiling numeric, p_source text) returns void language sql as $$
  insert into results select p_name, (c->>'ceiling')::numeric = p_ceiling and c->>'source' = p_source, c::text from (select pg_temp.c(n) c) x $$;
create or replace function pg_temp.expect_group(p_name text, n int, p_group text, p_ceiling numeric, p_start numeric, p_source text) returns void language sql as $$
  insert into results select p_name,
    c->>'group' = p_group and (c->>'ceiling')::numeric = p_ceiling and (c->>'start')::numeric is not distinct from p_start and c->>'source' = p_source, c::text
  from (select pg_temp.c(n) c) x $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

-- ════ A. the tiers, the dates, the floor ═════════════════════════════════════════════════════════════════
select pg_temp.check('tiers: the five rows are exactly the owner''s table (2026-11-30)',
  (select jsonb_agg(to_jsonb(g) order by g.pos) from app_private.ladder_groups() g) = '[
    {"id":"g1","pos":1,"name":"NO LOAN","min_php":0,"start_usd":null,"top_usd":null,"mode":"none","budget_usd":null,"step_usd":null,"early_max":null},
    {"id":"g2","pos":2,"name":"STARTER","min_php":10000,"start_usd":10,"top_usd":25,"mode":"budget","budget_usd":3,"step_usd":1,"early_max":1},
    {"id":"g3","pos":3,"name":"CORE","min_php":14000,"start_usd":15,"top_usd":35,"mode":"budget","budget_usd":5,"step_usd":5,"early_max":2},
    {"id":"g4","pos":4,"name":"GROWTH","min_php":20000,"start_usd":15,"top_usd":60,"mode":"budget","budget_usd":10,"step_usd":10,"early_max":5},
    {"id":"g5","pos":5,"name":"PRIME","min_php":25000,"start_usd":15,"top_usd":80,"mode":"budget","budget_usd":10,"step_usd":10,"early_max":5}]'::jsonb,
  (select jsonb_agg(to_jsonb(g) order by g.pos)::text from app_private.ladder_groups() g));
-- The edges: tier 2 starts AT 10,000; tiers 3 to 5 start just OVER 14,000 / 20,000 / 25,000.
select pg_temp.check('tier for pesos: ' || v.php || ' -> ' || v.g, app_private.ladder_group_for_php(v.php) = v.g, app_private.ladder_group_for_php(v.php))
from (values (0, 'g1'), (9999, 'g1'), (9999.99, 'g1'), (10000, 'g2'), (13999, 'g2'), (14000, 'g2'), (14000.01, 'g3'), (14001, 'g3'), (14999, 'g3'),
             (15000, 'g3'), (19999, 'g3'), (20000, 'g3'), (20001, 'g4'), (24999, 'g4'), (25000, 'g4'), (25001, 'g5'), (145000, 'g5'), (-5, 'g1')) v(php, g);
select pg_temp.check('tier for pesos: nothing -> g1', app_private.ladder_group_for_php(null) = 'g1');
-- A team number stands for the lowest tier whose cap holds it (tier 1 has no cap, so never tier 1).
select pg_temp.check('tier for a team number: ' || v.c || ' -> ' || v.g, app_private.ladder_group_for_ceiling(v.c) = v.g, app_private.ladder_group_for_ceiling(v.c))
from (values (10, 'g2'), (25, 'g2'), (25.9, 'g2'), (26, 'g3'), (30, 'g3'), (35, 'g3'), (35.9, 'g3'), (36, 'g4'), (45, 'g4'), (46, 'g4'),
             (60, 'g4'), (61, 'g5'), (80, 'g5'), (140, 'g5')) v(c, g);
select pg_temp.check('a limit as the rules read it: ' || coalesce(v.cs::text, 'none') || ' -> ' || v.want,
  app_private.effective_limit(v.cs) = v.want, app_private.effective_limit(v.cs)::text)
from (values (null::numeric, 15), (0, 15), (-5, 15), (5, 10), (9.99, 10), (10, 10), (12, 12), (15, 15), (20, 20), (135, 135), (140, 135), (1000000, 135)) v(cs, want);
select pg_temp.check('the switch date is 2026-12-08 00:00 Bangkok', app_private.ladder5_from() = timestamptz '2026-12-07 17:00:00+00');
select pg_temp.check('the legacy cut-off is 2026-09-01 00:00 Bangkok', app_private.ladder_legacy_before() = timestamptz '2026-08-31 17:00:00+00');
select pg_temp.check('lock_timeout is back to its default after the migrations', current_setting('lock_timeout') in ('0', '0ms'), current_setting('lock_timeout'));

-- ════ B. limit_ceiling: the sign-up answer, old and new ══════════════════════════════════════════════════
select pg_temp.person(1001, 'under_10k');
select pg_temp.person(1002, '10_15k');
select pg_temp.person(1003, 'under_200');
select pg_temp.person(1004, '15_20k');
select pg_temp.person(1005, '20_25k');
select pg_temp.person(1006, '25k_plus');
select pg_temp.person(1007, '200_400');
select pg_temp.person(1008, '400_700');
select pg_temp.person(1009, '700_plus');
select pg_temp.person(1010, null, null);
select pg_temp.person(1011, '400_700', 'none');
select pg_temp.person(1012, 'under_10k', 'none');
select pg_temp.person(1013, null, 'none');
select pg_temp.person(1014, '15_20k', 'none');
select pg_temp.person(1015, 'something_else');
select pg_temp.person(1017, '10_14k');
select pg_temp.person(1018, '14_20k');
-- No proof: nobody is above tier 2 (cap 25, start 10), whatever they said. Saying under 10k is tier 1.
select pg_temp.expect_group('said under_10k: tier 1, no start, frozen at the limit they have (15)', 1001, 'g1', 15, null, 'sign_up');
select pg_temp.check('tier 1 carries frozen, its number and its admin name',
  (pg_temp.c(1001)->>'frozen')::boolean and (pg_temp.c(1001)->>'tier')::int = 1 and pg_temp.c(1001)->>'name' = 'NO LOAN', pg_temp.c(1001)::text);
select pg_temp.expect_group('said 10_15k (old band): tier 2, cap 25, start 10', 1002, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('said 10_14k: tier 2, cap 25, start 10', 1017, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('old answer under_200: tier 2, cap 25', 1003, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('said 15_20k with no proof: tier 2 (no proof, never above tier 2)', 1004, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('said 14_20k with no proof: tier 2', 1018, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('said 20_25k with no proof: tier 2', 1005, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('said 25k_plus with no proof: tier 2', 1006, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('old answer 200_400 with no proof: tier 2', 1007, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('old answer 400_700 with no proof: tier 2', 1008, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('old answer 700_plus with no proof: tier 2', 1009, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('never answered: tier 2', 1010, 'g2', 25, 10, 'sign_up');
select pg_temp.check('tier 2 carries its number and admin name; nothing frozen',
  (pg_temp.c(1002)->>'tier')::int = 2 and pg_temp.c(1002)->>'name' = 'STARTER' and not (pg_temp.c(1002) ? 'frozen'), pg_temp.c(1002)::text);
select pg_temp.check('never answered reads answered = false; an answer reads true',
  (pg_temp.c(1010)->>'answered')::boolean = false and (pg_temp.c(1002)->>'answered')::boolean, pg_temp.c(1010)::text);
select pg_temp.expect_group('income type none with an old higher answer: tier 2', 1011, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('income type none with under_10k: stays tier 1', 1012, 'g1', 15, null, 'sign_up');
select pg_temp.expect_group('income type none, never answered: tier 2', 1013, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('income type none with 15_20k: tier 2', 1014, 'g2', 25, 10, 'sign_up');
select pg_temp.expect_group('an answer nobody knows: tier 2 with no proof', 1015, 'g2', 25, 10, 'sign_up');
select pg_temp.check('old_rule: a low answer, joined from October -> spin; a g4 answer -> step',
  pg_temp.c(1003)->>'old_rule' = 'spin' and pg_temp.c(1002)->>'old_rule' = 'spin' and pg_temp.c(1001)->>'old_rule' = 'spin'
  and pg_temp.c(1005)->>'old_rule' = 'step' and pg_temp.c(1010)->>'old_rule' = 'step' and pg_temp.c(1004)->>'old_rule' = 'step',
  pg_temp.c(1003)::text);
select pg_temp.person(1016, 'under_200', 'full-time', '2026-09-15+07');
select pg_temp.check('old_rule: a low answer, joined in September (Track A) -> step; still g2',
  pg_temp.c(1016)->>'old_rule' = 'step' and pg_temp.c(1016)->>'group' = 'g2', pg_temp.c(1016)::text);
select pg_temp.check('someone who does not exist: the default answer, no error',
  (pg_temp.c(999999)->>'ceiling')::numeric = 25 and pg_temp.c(999999)->>'group' = 'g2', pg_temp.c(999999)::text);
select pg_temp.check('a plain sign-up answer carries no leftover keys',
  (select array_agg(k order by k) from jsonb_object_keys(pg_temp.c(1002)) k) = array['answered', 'ceiling', 'group', 'name', 'old_rule', 'source', 'start', 'tier'],
  pg_temp.c(1002)::text);

-- ════ C. limit_ceiling: a team-approved document, every band ═════════════════════════════════════════════
create or replace function pg_temp.upload(n int, p_net numeric, p_months numeric default 1, p_decision text default null,
  p_doc text default 'payslip', p_risk text default 'green', p_verdict text default 'looks_good', p_score numeric default 85,
  p_flags jsonb default '[]'::jsonb, p_currency text default 'PHP', p_status text default 'done', p_ago interval default '3 days')
returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at)
  values (pg_temp.u(n), p_doc, p_decision, p_status, p_risk, p_verdict, p_score, p_flags,
    jsonb_build_object('net_pay', p_net, 'months_covered', p_months, 'monthly_in', p_net / p_months),
    jsonb_build_object('currency', p_currency), now() - p_ago) $$;
do $$
declare
  r record;
  n int := 1100;
begin
  for r in select * from (values (9999, 'g1', 15, null::int), (10000, 'g2', 25, 10), (14000, 'g2', 25, 10), (14001, 'g3', 35, 15),
                                 (20000, 'g3', 35, 15), (20001, 'g4', 60, 15), (25000, 'g4', 60, 15), (25001, 'g5', 80, 15),
                                 (90000, 'g5', 80, 15)) v(php, g, top, start)
  loop
    n := n + 1;
    perform pg_temp.person(n, '200_400');
    perform pg_temp.upload(n, r.php, 1, 'approved');
    perform pg_temp.expect_group('approved document showing ' || r.php || ' a month: ' || r.g || ', cap ' || r.top, n, r.g, r.top, r.start, 'income_proof');
  end loop;
end $$;
select pg_temp.check('an approved document carries the figure and the date it counts until',
  (pg_temp.c(1104)->>'monthly_php')::numeric = 14001 and (pg_temp.c(1104)->>'proof_until')::date = (now() - interval '3 days')::date + 90, pg_temp.c(1104)::text);
select pg_temp.check('an approved document can LOWER the group (said 200_400 = g4, shows 9,999 = g1): the team has checked it',
  pg_temp.c(1101)->>'group' = 'g1', pg_temp.c(1101)::text);
select pg_temp.person(1120, 'under_200');
select pg_temp.upload(1120, 30000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '100 days');
select pg_temp.expect_group('an approved document from 100 days ago no longer counts', 1120, 'g2', 25, 10, 'sign_up');
select pg_temp.person(1121, 'under_200');
select pg_temp.upload(1121, 30000, 1, 'declined');
select pg_temp.expect_group('a declined document never counts', 1121, 'g2', 25, 10, 'sign_up');
select pg_temp.person(1122, 'under_200');
select pg_temp.upload(1122, 30000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '10 days');
select pg_temp.upload(1122, 12000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '2 days');
select pg_temp.expect_group('two approved documents: the latest one counts (12,000 -> tier 2)', 1122, 'g2', 25, 10, 'income_proof');

-- ════ D. limit_ceiling: the team's number ════════════════════════════════════════════════════════════════
-- (rows written directly here; the admin function has its own checks further down)
select pg_temp.person(1201, '700_plus');
select pg_temp.person(1202, '700_plus');
select pg_temp.person(1203, 'under_10k');
select pg_temp.person(1204, 'under_200');
select pg_temp.person(1205, 'under_200');
select pg_temp.person(1206, 'under_200');
select pg_temp.person(1207, '700_plus');
select pg_temp.person(1208, '700_plus');
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values
  (pg_temp.u(1201), 30, null), (pg_temp.u(1202), 30, 'g1'), (pg_temp.u(1203), 50, 'g2'), (pg_temp.u(1204), 80, null),
  (pg_temp.u(1205), 35.9, null), (pg_temp.u(1206), 140, null), (pg_temp.u(1207), 45, null), (pg_temp.u(1208), 20, 'g4');
select pg_temp.upload(1201, 30000, 1, 'approved');
select pg_temp.expect_group('team number 30, no group named: the ceiling is 30, the group stays the one their income gives (approved document 30,000: g5)', 1201, 'g5', 30, 15, 'team');
select pg_temp.expect_group('team number 30 with tier 1 named: tier 1, ceiling 30 (and no growth: see section L)', 1202, 'g1', 30, null, 'team');
select pg_temp.expect_group('team number 50 with tier 2 named (they said under 10k): tier 2, up to 50', 1203, 'g2', 50, 10, 'team');
select pg_temp.expect_group('team number 80, no tier named: ceiling 80, still their own tier 2', 1204, 'g2', 80, 10, 'team');
select pg_temp.expect_group('an older team number 35.9 reads as 35 whole dollars: tier 2', 1205, 'g2', 35, 10, 'team');
select pg_temp.expect_group('an older team number 140 stays valid: ceiling 140, still their own tier 2', 1206, 'g2', 140, 10, 'team');
select pg_temp.expect_group('team number 45, no tier named, no proof: ceiling 45, tier 2 (said 700_plus is not proof)', 1207, 'g2', 45, 10, 'team');
select pg_temp.expect_group('team number 20 with group g4: +$10 steps, up to 20', 1208, 'g4', 20, 15, 'team');

-- ════ E. limit_ceiling: AI-read evidence (the tests of branch income-evidence-rule, moved to the five tiers) ══
-- A pre-screening income read. p_days = length of the pay period (null = no dates at all).
create or replace function pg_temp.slip(p_net numeric, p_days int default null, p_end_ago int default 5,
  p_currency text default 'PHP', p_doc text default 'payslip')
returns jsonb language sql as $$
  select jsonb_build_object('doc_type', p_doc, 'currency', p_currency, 'readable', true, 'problem', null,
      'warnings', '[]'::jsonb, 'net_pay', p_net)
    || case when p_days is null then '{}'::jsonb else jsonb_build_object(
         'period_end', (current_date - p_end_ago)::text,
         'period_start', (current_date - p_end_ago - p_days + 1)::text) end $$;
-- A graded pre-screening for person n.
create or replace function pg_temp.screening(n int, p_read jsonb, p_score numeric default 9, p_verdict text default 'good',
  p_graded_ago interval default '2 days', p_team text default null, p_rejected boolean default false)
returns void language sql as $$
  insert into public.pre_screenings (user_id, grade, graded_at, verdict, team_decision, team_rejected_at)
  values (pg_temp.u(n), jsonb_build_object('income', jsonb_build_object('score', p_score, 'read', p_read)),
    now() - p_graded_ago, p_verdict, p_team, case when p_rejected then now() end) $$;

-- 1. A team number wins over everything.
select pg_temp.person(1, '700_plus');
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(1), 30);
select pg_temp.screening(1, pg_temp.slip(15000));
select pg_temp.expect('team number wins over an AI-read payslip', 1, 30, 'team');

-- 2. A team-approved document wins over AI-read evidence.
select pg_temp.person(2, '700_plus');
select pg_temp.upload(2, 30000, 1, 'approved');
select pg_temp.screening(2, pg_temp.slip(15000));
select pg_temp.expect('approved document (30,000: g5, top 80) wins over an AI-read payslip', 2, 80, 'income_proof');

-- 3. Pre-screening payslip of 15,000 with no dates: counted as it is -> $60.
select pg_temp.person(3, '700_plus');
select pg_temp.screening(3, pg_temp.slip(15000));
select pg_temp.expect('said tier 4, pre-screening payslip 15,000 (no dates): tier 3 (cap 35), the lower of said and shown', 3, 35, 'ai_evidence');
insert into results select 'the AI-read ceiling carries the figure, the kind, the sign-up base and no review flag',
  (c->>'monthly_php')::numeric = 15000 and c->>'evidence' = 'pre_screening' and (c->>'base_ceiling')::numeric = 25
    and not (c ? 'review_for') and c ? 'proof_until', c::text from (select pg_temp.c(3) c) x;

-- 4/5. 9,000 with no dates is under the line: ignored, the sign-up answer stands (and is never doubled).
select pg_temp.person(4, '700_plus');
select pg_temp.screening(4, pg_temp.slip(9000));
select pg_temp.expect('9,000 with no dates (under 10,000) never lowers: the no-proof tier 2 stays', 4, 25, 'sign_up');
select pg_temp.person(5, '200_400');
select pg_temp.screening(5, pg_temp.slip(9000));
select pg_temp.expect('9,000 with no dates never lowers (said 200_400): tier 2 stays', 5, 25, 'sign_up');
insert into results select 'an ignored payslip leaves the sign-up answer flags as they were',
  (c->>'answered')::boolean and not (c ? 'monthly_php'), c::text from (select pg_temp.c(5) c) x;

-- 6. A 15-day payslip of 7,000 is half a month: 14,000 -> $60.
select pg_temp.person(6, '700_plus');
select pg_temp.screening(6, pg_temp.slip(7000, 15));
select pg_temp.expect('half-month payslip 7,000 over 15 days counts as 14,000: tier 2 (exactly on its upper edge)', 6, 25, 'ai_evidence');
insert into results select 'half-month figure is doubled exactly once', (c->>'monthly_php')::numeric = 14000, c::text from (select pg_temp.c(6) c) x;

-- 7. 30,000 a month: still $60, flagged for the team to confirm $140.
select pg_temp.person(7, '700_plus');
select pg_temp.screening(7, pg_temp.slip(30000, 30));
select pg_temp.expect('30,000 a month on an AI read gives tier 4 (cap 60), not tier 5', 7, 60, 'ai_evidence');
insert into results select '30,000 a month is flagged review_for g5', c->>'review_for' = 'g5' and c->>'group' = 'g4', c::text from (select pg_temp.c(7) c) x;

-- 8. Not pesos: ignored.
select pg_temp.person(8, '700_plus');
select pg_temp.screening(8, pg_temp.slip(30000, 30, 5, 'USD'));
select pg_temp.expect('a payslip in dollars is ignored', 8, 25, 'sign_up');

-- 9. Income score 8: not good enough (9 or 10 only).
select pg_temp.person(9, '700_plus');
select pg_temp.screening(9, pg_temp.slip(30000, 30), 8);
select pg_temp.expect('income score 8 is ignored', 9, 25, 'sign_up');
select pg_temp.person(10, '700_plus');
select pg_temp.screening(10, pg_temp.slip(30000, 30), 10);
select pg_temp.expect('income score 10 counts', 10, 60, 'ai_evidence');

-- 11-13. A problem, a warning, or unreadable: ignored.
select pg_temp.person(11, '700_plus');
select pg_temp.screening(11, pg_temp.slip(30000, 30) || '{"problem": "looks generated"}'::jsonb);
select pg_temp.expect('a payslip with a problem is ignored', 11, 25, 'sign_up');
select pg_temp.person(12, '700_plus');
select pg_temp.screening(12, pg_temp.slip(30000, 30) || '{"warnings": ["looks edited"]}'::jsonb);
select pg_temp.expect('a payslip with a warning is ignored', 12, 25, 'sign_up');
select pg_temp.person(13, '700_plus');
select pg_temp.screening(13, pg_temp.slip(30000, 30) || '{"readable": false}'::jsonb);
select pg_temp.expect('an unreadable payslip is ignored', 13, 25, 'sign_up');

-- 14-16. Not a payslip: bank statement / GCash history / remittance stay for the team.
select pg_temp.person(14, '700_plus');
select pg_temp.screening(14, pg_temp.slip(30000, 30, 5, 'PHP', 'bank_statement') || '{"monthly_in": 30000}'::jsonb);
select pg_temp.expect('a pre-screening bank statement is ignored', 14, 25, 'sign_up');
select pg_temp.person(15, '700_plus');
select pg_temp.upload(15, 30000, 1, null, 'gcash_history');
select pg_temp.expect('an uploaded GCash history is ignored even when green', 15, 25, 'sign_up');
select pg_temp.person(16, '700_plus');
select pg_temp.upload(16, 30000, 1, null, 'bank_statement');
select pg_temp.expect('an uploaded bank statement is ignored even when green', 16, 25, 'sign_up');

-- 17. A declined document never counts.
select pg_temp.person(17, '700_plus');
select pg_temp.upload(17, 30000, 1, 'declined');
select pg_temp.expect('a declined payslip is ignored', 17, 25, 'sign_up');

-- 18/19. Older than 90 days: ignored (pre-screening by its period end, upload by its date).
select pg_temp.person(18, '700_plus');
select pg_temp.screening(18, pg_temp.slip(30000, 30, 120));
select pg_temp.expect('a payslip that ended 120 days ago is ignored', 18, 25, 'sign_up');
select pg_temp.person(19, '700_plus');
select pg_temp.upload(19, 30000, 1, null, 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '100 days');
select pg_temp.expect('an upload from 100 days ago is ignored', 19, 25, 'sign_up');
select pg_temp.person(20, '700_plus');
select pg_temp.screening(20, pg_temp.slip(30000, 30, 80));
select pg_temp.expect('a payslip that ended 80 days ago still counts', 20, 60, 'ai_evidence');

-- 21. Evidence can never lower a ceiling.
select pg_temp.person(21, '700_plus');
select pg_temp.screening(21, pg_temp.slip(5000, 30));
select pg_temp.expect('a 5,000 payslip does not push them below the no-proof tier 2', 21, 25, 'sign_up');
select pg_temp.person(22, '700_plus');
select pg_temp.upload(22, 4000, 0.5);
select pg_temp.expect('a small uploaded payslip does not push them below the no-proof tier 2', 22, 25, 'sign_up');

-- 23-27. Malformed reads: ignored, no error.
select pg_temp.person(23, '700_plus');
select pg_temp.screening(23, '"not an object"'::jsonb);
select pg_temp.expect('a read that is a plain string is ignored', 23, 25, 'sign_up');
select pg_temp.person(24, '700_plus');
select pg_temp.screening(24, 'null'::jsonb);
select pg_temp.expect('a null read is ignored', 24, 25, 'sign_up');
select pg_temp.person(25, '700_plus');
select pg_temp.screening(25, '[1, 2, 3]'::jsonb);
select pg_temp.expect('a read that is a list is ignored', 25, 25, 'sign_up');
select pg_temp.person(26, '700_plus');
select pg_temp.screening(26, pg_temp.slip(30000, 30) || '{"net_pay": "a lot", "period_end": "soon"}'::jsonb);
select pg_temp.expect('a net pay that is not a number is ignored', 26, 25, 'sign_up');
select pg_temp.person(27, '700_plus');
insert into public.pre_screenings (user_id, grade, graded_at, verdict)
  values (pg_temp.u(27), '{"income": {"score": "high", "read": {"doc_type": "payslip"}}}'::jsonb, now(), 'good');
select pg_temp.expect('a score that is not a number is ignored', 27, 25, 'sign_up');
-- The same read saved as a JSON string still parses.
select pg_temp.person(28, '700_plus');
select pg_temp.screening(28, to_jsonb(pg_temp.slip(15000)::text));
select pg_temp.expect('a read saved as a JSON string is still understood', 28, 35, 'ai_evidence');

-- 29. No pre-screening and no documents: unchanged.
select pg_temp.person(29, '700_plus');
select pg_temp.expect('no evidence: tier 2 (cap 25)', 29, 25, 'sign_up');
select pg_temp.person(30, null, null);
select pg_temp.expect('no evidence, never answered: tier 2 (cap 25)', 30, 25, 'sign_up');
insert into results select 'never answered still reads answered = false', (c->>'answered')::boolean = false, c::text from (select pg_temp.c(30) c) x;
select pg_temp.person(31, '700_plus', 'none');
select pg_temp.expect('income type none without evidence: tier 2 (cap 25)', 31, 25, 'sign_up');

-- 32-36. Uploaded payslips with a clean AI check that nobody decided yet.
select pg_temp.person(32, '700_plus');
select pg_temp.upload(32, 8750, 0.5);
select pg_temp.expect('said tier 4, a clean undecided uploaded payslip (17,500 a month): tier 3 (cap 35)', 32, 35, 'ai_evidence');
insert into results select 'the uploaded payslip is named as the evidence',
  c->>'evidence' = 'document' and (c->>'monthly_php')::numeric = 17500, c::text from (select pg_temp.c(32) c) x;
select pg_temp.person(33, '700_plus');
select pg_temp.upload(33, 30000, 1, null, 'payslip', 'green', 'looks_good', 85, '["one flag"]'::jsonb);
select pg_temp.expect('an uploaded payslip with a flag is ignored', 33, 25, 'sign_up');
select pg_temp.person(34, '700_plus');
select pg_temp.upload(34, 30000, 1, null, 'payslip', 'green', 'looks_good', 80);
select pg_temp.expect('an uploaded payslip scored 80 is ignored', 34, 25, 'sign_up');
select pg_temp.person(35, '700_plus');
select pg_temp.upload(35, 30000, 1, null, 'payslip', 'orange', 'needs_review', 90);
select pg_temp.expect('an orange uploaded payslip is ignored', 35, 25, 'sign_up');
select pg_temp.person(36, '700_plus');
select pg_temp.upload(36, 30000, 1, null, 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'processing');
select pg_temp.expect('an upload still being read is ignored', 36, 25, 'sign_up');

-- 37/38. Several items: the lowest figure is the one that counts.
select pg_temp.person(37, '700_plus');
select pg_temp.screening(37, pg_temp.slip(25000, 30));
select pg_temp.upload(37, 9500);
select pg_temp.expect('25,000 and 9,500 disagree: the lower one counts (under 10,000), so they stay on the no-proof tier 2', 37, 25, 'sign_up');
select pg_temp.person(38, '700_plus');
select pg_temp.screening(38, pg_temp.slip(30000, 30));
select pg_temp.upload(38, 14000);
select pg_temp.expect('30,000 and 14,000: the lower figure decides (tier 2)', 38, 25, 'ai_evidence');
insert into results select 'the lower figure means no review flag',
  (c->>'monthly_php')::numeric = 14000 and not (c ? 'review_for'), c::text from (select pg_temp.c(38) c) x;

-- 39. Only the LATEST pre-screening counts.
select pg_temp.person(39, '700_plus');
select pg_temp.screening(39, pg_temp.slip(20000, 30), 9, 'good', interval '10 days');
select pg_temp.screening(39, pg_temp.slip(20000, 30), 4, 'weak', interval '1 day');
select pg_temp.expect('an older good pre-screening does not count once a newer one is weak', 39, 25, 'sign_up');

-- 40-42. The pre-screening as a whole must be good and not turned down by the team.
select pg_temp.person(40, '700_plus');
select pg_temp.screening(40, pg_temp.slip(20000, 30), 9, 'ok');
select pg_temp.expect('pre-screening verdict "ok" is not enough', 40, 25, 'sign_up');
select pg_temp.person(41, '700_plus');
select pg_temp.screening(41, pg_temp.slip(20000, 30), 9, 'good', interval '2 days', 'not_fit');
select pg_temp.expect('team said not a fit: payslip ignored', 41, 25, 'sign_up');
select pg_temp.person(42, '700_plus');
select pg_temp.screening(42, pg_temp.slip(20000, 30), 9, 'good', interval '2 days', null, true);
select pg_temp.expect('team rejected the pre-screening: payslip ignored', 42, 25, 'sign_up');

-- 43-46. Pay-period handling.
select pg_temp.person(43, '700_plus');
select pg_temp.screening(43, pg_temp.slip(60000, 61));
insert into results select 'a 61-day payslip of 60,000 is scaled to one month (29,508)',
  (c->>'monthly_php')::numeric = 29508 and (c->>'ceiling')::numeric = 60 and c->>'review_for' = 'g5', c::text from (select pg_temp.c(43) c) x;
select pg_temp.person(44, '700_plus');
select pg_temp.screening(44, pg_temp.slip(7000, 10));
select pg_temp.expect('a 10-day payslip of 7,000 is NOT doubled', 44, 25, 'sign_up');
select pg_temp.person(45, '700_plus');
select pg_temp.screening(45, pg_temp.slip(7000, 7));
select pg_temp.expect('a weekly payslip of 7,000 is NOT multiplied', 45, 25, 'sign_up');
select pg_temp.person(46, '700_plus');
select pg_temp.screening(46, pg_temp.slip(7500, 13));
select pg_temp.expect('a 13-day payslip of 7,500 counts as 15,000: tier 3', 46, 35, 'ai_evidence');
select pg_temp.person(47, '700_plus');
select pg_temp.screening(47, pg_temp.slip(7499, 16));
select pg_temp.expect('a 16-day payslip of 7,499 counts as 14,998: tier 3 (over 14,000)', 47, 35, 'ai_evidence');
insert into results select 'exactly 25,000 belongs to tier 4; 25,001 to tier 5 (review)',
  (app_private.prescreen_payslip_monthly_php(pg_temp.slip(25000, 30)) = 25000)
  and (app_private.prescreen_payslip_monthly_php(pg_temp.slip(25001, 30)) = 25001)
  and app_private.ladder_group_for_php(25001) = 'g5' and app_private.ladder_group_for_php(25000) = 'g4', '';
-- The lower of said and shown: a payslip above what they said never lifts them past their own answer.
select pg_temp.person(51, '10_14k');
select pg_temp.screening(51, pg_temp.slip(30000, 30));
select pg_temp.expect('said tier 2, payslip shows 30,000: stays tier 2 (unproven words never raise, proof never raises past the words)', 51, 25, 'ai_evidence');
select pg_temp.person(52, 'under_10k');
select pg_temp.screening(52, pg_temp.slip(22000, 30));
insert into results select 'said under 10,000, payslip shows 22,000: still tier 1 (the lower of said and shown) until a person approves a document',
  c->>'group' = 'g1' and (c->>'frozen')::boolean and (c->>'ceiling')::numeric = 15, c::text from (select pg_temp.c(52) c) x;
select pg_temp.person(53, '20_25k');
select pg_temp.screening(53, pg_temp.slip(22000, 30));
select pg_temp.expect('said 20_25k, payslip 22,000: tier 4 (cap 60)', 53, 60, 'ai_evidence');
select pg_temp.person(54, '14_20k');
select pg_temp.screening(54, pg_temp.slip(22000, 30));
select pg_temp.expect('said 14_20k, payslip 22,000: tier 3 (cap 35), what they said', 54, 35, 'ai_evidence');

-- 48. A period that ends after the grading day is dated on the grading day.
select pg_temp.person(48, '700_plus');
select pg_temp.screening(48, pg_temp.slip(15000, 30, -10));
insert into results select 'a period ending in the future is dated the day it was graded',
  (c->>'proof_until')::date = ((now() - interval '2 days')::date + 90), c::text from (select pg_temp.c(48) c) x;

-- 49. safe_num never raises.
insert into results select 'safe_num reads numbers and returns null for anything else',
  app_private.safe_num('12.5') = 12.5 and app_private.safe_num(' 9 ') = 9 and app_private.safe_num('nine') is null
  and app_private.safe_num('') is null and app_private.safe_num(null) is null, '';
insert into results select 'S8: safe_num does not take NaN or Infinity for a number (they would compare above everything); large and small real numbers still read',
  app_private.safe_num('NaN') is null and app_private.safe_num('nan') is null and app_private.safe_num('Infinity') is null and app_private.safe_num('-Infinity') is null
  and app_private.safe_num(' inf ') is null and app_private.safe_num('1e12') = 1000000000000 and app_private.safe_num('-5') = -5 and app_private.safe_num('1e-3') = 0.001, '';
insert into results select 'S8: one whole number out of a settings row: junk or absurdly large = the default, below the floor = the floor, a fraction is cut down',
  app_private.rule_int('NaN', 7, 7, 60) = 7 and app_private.rule_int('Infinity', 7, 7, 60) = 7 and app_private.rule_int('1e12', 7, 7, 60) = 7
  and app_private.rule_int('[1]', 7, 7, 60) = 7 and app_private.rule_int(null, 7, 7, 60) = 7 and app_private.rule_int('-5', 7, 7, 60) = 7
  and app_private.rule_int('7.9', 7, 7, 60) = 7 and app_private.rule_int('10', 7, 7, 60) = 10 and app_private.rule_int('60', 7, 7, 60) = 60
  and app_private.rule_int('61', 7, 7, 60) = 7 and app_private.rule_int('-Infinity', 5, 3, 100) = 5 and app_private.rule_int('1e30', 1, 0, 1) = 1, '';

-- What the borrower's own app is told.
grant select on results to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(7));
insert into results select 'borrower view of an AI-read ceiling: a plain 60, no figure, no review flag, no evidence kind, no tier, no name',
  (v->>'ceiling')::numeric = 60 and v->>'source' = 'sign_up' and (v->>'answered')::boolean and v->>'mode' = 'budget' and not (v ? 'group')
    and not (v ? 'tier') and not (v ? 'name') and (v->>'has_proof')::boolean
    and not (v ? 'monthly_php') and not (v ? 'review_for') and not (v ? 'evidence') and not (v ? 'base_ceiling'),
  v::text from (select public.my_limit_ceiling() v) x;
insert into results select 'borrower lifted by a payslip is told until when it counts',
  v ? 'proof_until', v::text from (select public.my_limit_ceiling() v) x;
reset role;
-- Sign-up alone already gives 60: the payslip changes nothing for them, so no "counts until" date.
select pg_temp.person(50, '400_700');
select pg_temp.screening(50, pg_temp.slip(15000, 30));
select pg_temp.expect('said tier 4, a 15,000 payslip shows tier 3: the lower counts (cap 35)', 50, 35, 'ai_evidence');
set role authenticated;
select pg_temp.as_user(pg_temp.u(50));
insert into results select 'borrower whose payslip carries their tier is told until when it counts',
  (v->>'ceiling')::numeric = 35 and v ? 'proof_until', v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(51));
insert into results select 'borrower whose payslip changes nothing (tier 2 either way) gets no "counts until" date, but has_proof is true',
  (v->>'ceiling')::numeric = 25 and not (v ? 'proof_until') and (v->>'has_proof')::boolean, v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(1));
insert into results select 'borrower view of a team ceiling: the number, the team as source, their own rule only',
  v = jsonb_build_object('ceiling', 30, 'source', 'team', 'answered', true, 'mode', 'budget', 'prior', 'step', 'has_proof', true, 'income_ask', false,
        'budget', 5, 'budget_left', 5, 'step', 5, 'prizes', '[1, 2]'::jsonb, 'early_days', 7, 'notches', 0, 'notches_for', 5, 'sure_needs_repay', true), v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(4));
insert into results select 'borrower view of a sign-up ceiling: their own rule only',
  v = jsonb_build_object('ceiling', 25, 'source', 'sign_up', 'answered', true, 'mode', 'budget', 'prior', 'step', 'has_proof', true, 'income_ask', false,
        'budget', 3, 'budget_left', 3, 'step', 1, 'prizes', '[1]'::jsonb, 'early_days', 7, 'notches', 0, 'notches_for', 5, 'sure_needs_repay', true), v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(2));
insert into results select 'borrower view of approved proof: the ceiling and the date, never the peso figure',
  (v->>'ceiling')::numeric = 80 and v->>'source' = 'income_proof' and v ? 'proof_until' and not (v ? 'monthly_php') and v->>'mode' = 'budget', v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(null);
insert into results select 'signed out: no ceiling', public.my_limit_ceiling() is null, '';
-- A borrower cannot read the evidence helper directly.
select pg_temp.as_user(pg_temp.u(7));
do $$
begin
  perform app_private.limit_ai_evidence(pg_temp.u(7));
  insert into results values ('a borrower cannot call the evidence reader directly', false, 'no error');
exception when insufficient_privilege then
  insert into results values ('a borrower cannot call the evidence reader directly', true, '');
end $$;
-- The admin list refuses a borrower.
do $$
begin
  perform public.admin_ceiling_review_list();
  insert into results values ('the review list refuses a borrower', false, 'no error');
exception when insufficient_privilege then
  insert into results values ('the review list refuses a borrower', true, '');
end $$;
reset role;

-- The admin "confirm with one tap" list.
select pg_temp.person(60, 'under_200', 'full-time', '2026-08-15+07');   -- joined before 2026-09-01: left alone
select pg_temp.screening(60, pg_temp.slip(40000, 30));
select pg_temp.person(61, '700_plus');                                  -- approved 15,000 document, newer 30,000 payslip
select pg_temp.upload(61, 15000, 1, 'approved');
select pg_temp.screening(61, pg_temp.slip(30000, 30));
select pg_temp.person(62, '700_plus');                                  -- 30,000, one loan fully repaid
select pg_temp.screening(62, pg_temp.slip(30000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount)
  values (pg_temp.u(62), now() - interval '20 days', 'Paid', 16.5, 16.5);
select pg_temp.person(63, '700_plus');                                  -- 30,000, only a refunded loan
select pg_temp.screening(63, pg_temp.slip(30000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount, refunded_at)
  values (pg_temp.u(63), now() - interval '20 days', 'Paid', 16.5, 16.5, now() - interval '19 days');
select pg_temp.person(64, '700_plus');                                  -- 30,000, loan still open (part paid)
select pg_temp.screening(64, pg_temp.slip(30000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount)
  values (pg_temp.u(64), now() - interval '5 days', 'Partial', 8, 16.5);
select pg_temp.person(65, '700_plus');                                  -- 145,000: far outside the normal range
select pg_temp.screening(65, pg_temp.slip(145000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount)
  values (pg_temp.u(65), now() - interval '20 days', 'Paid', 16.5, 16.5);
select pg_temp.person(66, 'under_200', 'full-time', '2026-09-01T00:00:00+07');  -- joined exactly on the cut-off day: listed
select pg_temp.screening(66, pg_temp.slip(30000, 30));
insert into public.test_admins values (pg_temp.u(99));
set role authenticated;
select pg_temp.as_user(pg_temp.u(99));
create temp table review as select r from jsonb_array_elements(public.admin_ceiling_review_list()) r;
reset role;
insert into results select 'review list: AI-read g4 waiting for g5 is listed',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(7)::text and (r->>'suggested_ceiling')::numeric = 80 and r->>'suggested_group' = 'g5'
    and (r->>'ceiling')::numeric = 60 and r->>'source' = 'ai_evidence' and r->>'evidence' = 'pre_screening'
    and r ? 'evidence_date' and r ? 'limit'), (select jsonb_agg(r)::text from review);
insert into results select 'review list: a team number below what the payslip shows is listed',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(1)::text and (r->>'suggested_ceiling')::numeric = 35 and r->>'suggested_group' = 'g3'
    and (r->>'ceiling')::numeric = 30 and r->>'source' = 'team'), '';
insert into results select 'review list: an approved tier 3 (15,000) with a 30,000 payslip is listed for tier 5',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(61)::text and (r->>'suggested_ceiling')::numeric = 80 and (r->>'ceiling')::numeric = 35
    and r->>'source' = 'income_proof'), '';
insert into results select 'review list: someone already in (or above) the group their payslip shows is NOT listed',
  not exists (select 1 from review where r->>'user_id' in (pg_temp.u(3)::text, pg_temp.u(6)::text, pg_temp.u(50)::text)), '';
insert into results select 'review list: ignored evidence is NOT listed',
  not exists (select 1 from review where r->>'user_id' in (pg_temp.u(4)::text, pg_temp.u(8)::text, pg_temp.u(9)::text, pg_temp.u(37)::text)), '';
insert into results select 'review list: already g5 on approved proof is NOT listed',
  not exists (select 1 from review where r->>'user_id' = pg_temp.u(2)::text), '';
insert into results select 'review list: a member who joined before 2026-09-01 is left alone',
  not exists (select 1 from review where r->>'user_id' = pg_temp.u(60)::text), '';
insert into results select 'an early member (joined before 2026-09-01) keeps the old rules: an AI-read payslip does not count for them',
  (c->>'ceiling')::numeric = 35 and c->>'source' = 'sign_up' and c->'group' = 'null'::jsonb, c::text from (select pg_temp.c(60) c) x;
insert into results select 'review list: joined exactly on 2026-09-01 is listed (only earlier members are skipped)',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(66)::text), '';
insert into results select 'review list: 30,000 with no repaid loan is returned as not ready',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(7)::text and (r->>'ready')::boolean = false and (r->>'repaid_loans')::int = 0), '';
insert into results select 'review list: 30,000 with one repaid loan is ready',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(62)::text and (r->>'ready')::boolean and (r->>'repaid_loans')::int = 1), '';
insert into results select 'review list: a refunded loan does not count as repaid',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(63)::text and (r->>'ready')::boolean = false and (r->>'repaid_loans')::int = 0), '';
insert into results select 'review list: a part-paid loan does not count as repaid',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(64)::text and (r->>'ready')::boolean = false), '';
insert into results select 'review list: a move below g5 needs no repaid loan (ready)',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(1)::text and (r->>'ready')::boolean), '';
insert into results select 'review list: 145,000 a month is marked needs_human_look',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(65)::text and (r->>'needs_human_look')::boolean), '';
insert into results select 'review list: 30,000 a month is not marked needs_human_look',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(62)::text and (r->>'needs_human_look')::boolean = false), '';
insert into results select 'the ceiling rule itself does not wait for a repaid loan (review_for g5 with none repaid)',
  c->>'review_for' = 'g5' and (c->>'ceiling')::numeric = 60, c::text from (select pg_temp.c(7) c) x;
insert into results select '145,000 a month still gives g4 (top 60) by the rule, flagged for review',
  (c->>'ceiling')::numeric = 60 and c->>'group' = 'g4' and c->>'review_for' = 'g5', c::text from (select pg_temp.c(65) c) x;
insert into results select 'review list: ready rows first, then highest income first',
  (select array_agg(r->>'user_id' order by n) from (select r, row_number() over () n from review) o)
  = (select array_agg(r->>'user_id' order by (r->>'ready')::boolean desc, (r->>'monthly_php')::numeric desc, r->>'user_id') from review),
  (select jsonb_agg(jsonb_build_object('u', right(r->>'user_id', 2), 'ready', r->'ready', 'php', r->'monthly_php'))::text from review);


-- ════ F. legacy joiners (before 2026-09-01): exactly the old function's answer, plus "group": null ═══════
-- public.old_limit_ceiling is the function as it is live today (a copy nothing replaces).
select pg_temp.person(2001, 'under_200', 'full-time', '2026-08-15+07');
select pg_temp.person(2002, null, null, '2026-08-15+07');
select pg_temp.person(2003, '700_plus', 'none', '2026-08-15+07');
select pg_temp.person(2004, '400_700', 'full-time', '2026-08-15+07');
select pg_temp.person(2005, 'under_10k', 'full-time', '2026-08-15+07');   -- a new answer: the old function reads it as "anything else"
select pg_temp.person(2006, 'under_200', 'full-time', '2026-08-15+07');   -- approved 30,000
select pg_temp.person(2007, '400_700', 'full-time', '2026-08-15+07');     -- approved 15,000
select pg_temp.person(2008, '400_700', 'full-time', '2026-08-15+07');     -- approved 9,000
select pg_temp.person(2009, 'under_200', 'full-time', '2026-08-15+07');   -- team 30
select pg_temp.person(2010, 'under_200', 'full-time', '2026-08-15+07');   -- team 35.9 (kept as written)
select pg_temp.person(2011, 'under_200', 'full-time', '2026-08-15+07');   -- AI-read payslip: ignored for them
select pg_temp.person(2012, '400_700', 'full-time', '2026-08-15+07');     -- funded loan and a high limit: no floor logic
select pg_temp.person(2013, 'under_200', 'full-time', '2026-08-31 23:59:59+07');  -- one second before the cut-off
select pg_temp.person(2014, 'under_200', 'full-time', '2026-09-01 00:00:00+07');  -- exactly on the cut-off: NOT legacy
select pg_temp.upload(2006, 30000, 1, 'approved');
select pg_temp.upload(2007, 15000, 1, 'approved');
select pg_temp.upload(2008, 9000, 1, 'approved');
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(2009), 30, 'g1'), (pg_temp.u(2010), 35.9, null);
select pg_temp.screening(2011, pg_temp.slip(30000, 30));
update public.users set cs = 100 where id = pg_temp.u(2012);
select pg_temp.loan(2012, 2012, '2026-10-01 10:00+08', 100);
select pg_temp.check('legacy joiner ' || n || ': the old answer, byte for byte, plus "group": null',
  (pg_temp.c(n))::text = (public.old_limit_ceiling(pg_temp.u(n)) || jsonb_build_object('group', null))::text
  and (pg_temp.c(n) - 'group')::text = public.old_limit_ceiling(pg_temp.u(n))::text
  and pg_temp.c(n)->'group' = 'null'::jsonb,
  pg_temp.c(n)::text || ' vs ' || public.old_limit_ceiling(pg_temp.u(n))::text)
from generate_series(2001, 2013) n;
select pg_temp.check('legacy joiners: the numbers are the old ones (35 / 60 / 35 / 60 / 60 / 140 / 60 / 35 / 30 / 35.9 / 35 / 60 / 35)',
  (select array_agg((pg_temp.c(n)->>'ceiling')::numeric order by n) from generate_series(2001, 2013) n)
  = array[35, 60, 35, 60, 60, 140, 60, 35, 30, 35.9, 35, 60, 35]::numeric[],
  (select array_agg((pg_temp.c(n)->>'ceiling') order by n)::text from generate_series(2001, 2013) n));
select pg_temp.check('legacy joiner: the answer has no key the old one did not have, except group',
  not exists (select 1 from generate_series(2001, 2013) n, jsonb_object_keys(pg_temp.c(n)) k
              where k not in ('ceiling', 'source', 'answered', 'monthly_php', 'proof_until', 'group')));
select pg_temp.check('joined exactly on the cut-off (2026-09-01 00:00 Bangkok): not legacy, gets a group',
  pg_temp.c(2014)->>'group' = 'g2', pg_temp.c(2014)::text);
select pg_temp.check('limit_ceiling_legacy alone is the old function too',
  not exists (select 1 from generate_series(2001, 2014) n
              where app_private.limit_ceiling_legacy(pg_temp.u(n))::text is distinct from public.old_limit_ceiling(pg_temp.u(n))::text));

-- ════ G. nobody's top goes down (borrowers with a loan funded before the switch) ═════════════════════════
-- An approved document with a fixed date. These rows are inside "the last 90 days" until 2027-02-27; after
-- that the checks that need them report themselves as skipped.
create or replace function pg_temp.doc_at(n int, p_php numeric, p_created timestamptz) returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at)
  values (pg_temp.u(n), 'payslip', 'approved', 'done', 'green', 'looks_good', 90, '[]'::jsonb,
    jsonb_build_object('net_pay', p_php, 'months_covered', 1, 'monthly_in', p_php), jsonb_build_object('currency', 'PHP'), p_created) $$;
create temp table time_ok as select current_date <= date '2027-02-27' as docs;
grant select on time_ok to authenticated;
create or replace function pg_temp.check_docs(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results select p_name || case when (select docs from time_ok) then '' else ' (skipped: the test documents are older than 90 days)' end,
    case when (select docs from time_ok) then coalesce(p_ok, false) else true end, p_detail $$;

select pg_temp.mk(2101, 'under_200', 50);                       -- g2 (35), old rules 35, but their limit is already 50
select pg_temp.loan(2101, 2101, '2026-11-20 10:00+08', 50);
select pg_temp.check('funded before the switch, limit 50 above the tier 2 cap: ceiling 50, still tier 2, marked grandfathered',
  (pg_temp.c(2101)->>'ceiling')::numeric = 50 and pg_temp.c(2101)->>'group' = 'g2' and (pg_temp.c(2101)->>'grandfathered')::boolean
  and (pg_temp.c(2101)->>'group_top')::numeric = 25, pg_temp.c(2101)::text);
select pg_temp.mk(2102, 'under_200', 50);                       -- the same person with no loan before the switch
select pg_temp.loan(2102, 2102, '2026-12-08 00:00:00+07', 50);
select pg_temp.check('first loan funded exactly at the switch: not grandfathered (ceiling is the tier 2 cap 25; the limit itself is never cut)',
  (pg_temp.c(2102)->>'ceiling')::numeric = 25 and not (pg_temp.c(2102) ? 'grandfathered') and pg_temp.cs(2102) = 50, pg_temp.c(2102)::text);
select pg_temp.mk(2103, 'under_200', 50);
select pg_temp.loan(2103, 2103, '2026-12-07 23:59:59+07', 50);
select pg_temp.check('a loan funded one second before the switch: grandfathered',
  (pg_temp.c(2103)->>'ceiling')::numeric = 50 and (pg_temp.c(2103)->>'grandfathered')::boolean, pg_temp.c(2103)::text);

select pg_temp.mk(2104, null, 25);                              -- never answered (old rules 60); document from before the switch shows 13,000
select pg_temp.doc_at(2104, 13000, '2026-11-29 10:00+08');
select pg_temp.loan(2104, 2104, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('document 13,000 from before the switch + a loan from before (limit 25): the tier 2 cap 25, the old top 60 is NOT kept',
  pg_temp.c(2104)->>'group' = 'g2' and (pg_temp.c(2104)->>'ceiling')::numeric = 25 and not (pg_temp.c(2104) ? 'grandfathered')
  and pg_temp.c(2104)->>'old_rule' = 'step', pg_temp.c(2104)::text);
select pg_temp.mk(2105, null, 15);                              -- the same document, never had a loan: the new top applies
select pg_temp.doc_at(2105, 13000, '2026-11-29 10:00+08');
select pg_temp.check_docs('the same document with NO funded loan: the tier 2 cap 25 (this borrower''s ceiling was 60 under the old rules)',
  pg_temp.c(2105)->>'group' = 'g2' and (pg_temp.c(2105)->>'ceiling')::numeric = 25 and not (pg_temp.c(2105) ? 'grandfathered'), pg_temp.c(2105)::text);

select pg_temp.mk(2106, null, 25);                              -- never answered (60); a document AFTER the switch shows 30,000
select pg_temp.doc_at(2106, 30000, '2026-12-09 10:00+08');
select pg_temp.loan(2106, 2106, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('a document approved AFTER the switch showing 30,000: g5 top 80, never the retired 140',
  pg_temp.c(2106)->>'group' = 'g5' and (pg_temp.c(2106)->>'ceiling')::numeric = 80 and not (pg_temp.c(2106) ? 'grandfathered')
  and app_private.limit_ceiling_prior(pg_temp.u(2106)) = 60, pg_temp.c(2106)::text);
select pg_temp.mk(2107, null, 25);                              -- never answered (60); a document after the switch shows 8,000
select pg_temp.doc_at(2107, 8000, '2026-12-09 10:00+08');
select pg_temp.loan(2107, 2107, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('a document approved after the switch showing 8,000, limit 25: tier 1, frozen at the 25 they have',
  pg_temp.c(2107)->>'group' = 'g1' and (pg_temp.c(2107)->>'ceiling')::numeric = 25 and (pg_temp.c(2107)->>'frozen')::boolean and not (pg_temp.c(2107) ? 'grandfathered')
  and app_private.limit_ceiling_prior(pg_temp.u(2107)) = 35, pg_temp.c(2107)::text);
select pg_temp.mk(2108, null, 25);                              -- before the switch 30,000 (old rules 140), cs 25
select pg_temp.doc_at(2108, 30000, '2026-11-29 10:00+08');
select pg_temp.loan(2108, 2108, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('a document from BEFORE the switch showing 30,000 + a loan from before: the g5 top 80, the retired 140 is NOT kept',
  pg_temp.c(2108)->>'group' = 'g5' and (pg_temp.c(2108)->>'ceiling')::numeric = 80 and not (pg_temp.c(2108) ? 'grandfathered'), pg_temp.c(2108)::text);

select pg_temp.mk(2109, 'under_10k', 20);                       -- the new lowest answer, with a loan from before
select pg_temp.loan(2109, 2109, '2026-11-25 10:00+08', 20);
select pg_temp.check('said under_10k + a loan from before, limit 20: tier 1, frozen at 20 (existing borrowers keep the limit they have, no growth)',
  pg_temp.c(2109)->>'group' = 'g1' and (pg_temp.c(2109)->>'ceiling')::numeric = 20 and (pg_temp.c(2109)->>'frozen')::boolean and pg_temp.cs(2109) = 20, pg_temp.c(2109)::text);
select pg_temp.mk(2110, '15_20k', 20);                          -- g3 (45); the old rules gave 60
select pg_temp.loan(2110, 2110, '2026-11-25 10:00+08', 20);
select pg_temp.check('said 15_20k, no proof + a loan from before, limit 20: the tier 2 cap 25 (the old top 60 is NOT kept)',
  pg_temp.c(2110)->>'group' = 'g2' and (pg_temp.c(2110)->>'ceiling')::numeric = 25 and not (pg_temp.c(2110) ? 'grandfathered'), pg_temp.c(2110)::text);
-- frozen = the limit they have, and only a REAL loan from before the switch counts
select pg_temp.mk(2120, 'under_10k', 30); select pg_temp.loan(2120, 2120, '2026-11-25 10:00+08', 30);
select pg_temp.check('tier 1 with limit 30 and a loan from before: ceiling 30 = their limit (frozen)',
  (pg_temp.c(2120)->>'ceiling')::numeric = 30 and (pg_temp.c(2120)->>'frozen')::boolean, pg_temp.c(2120)::text);
select pg_temp.mk(2121, 'under_10k', 30); select pg_temp.loan(2121, 2121, '2026-11-25 10:00+08', 30);
update public.loans set refunded_at = '2026-11-26 10:00+08' where id = pg_temp.l(2121);
select pg_temp.mk(2122, 'under_10k', 30); select pg_temp.loan(2122, 2122, '2026-11-25 10:00+08', 30);
update public.loans set is_test = true where id = pg_temp.l(2122);
select pg_temp.check('tier 1 is frozen at the limit they have whatever their loans were (refunded, test): 30, and the limit is never cut',
  (pg_temp.c(2121)->>'ceiling')::numeric = 30 and (pg_temp.c(2121)->>'frozen')::boolean
  and (pg_temp.c(2122)->>'ceiling')::numeric = 30 and pg_temp.cs(2121) = 30, pg_temp.c(2121)::text || pg_temp.c(2122)::text);
-- the grandfather check (tiers 2 to 5) only counts a REAL loan from before the switch
select pg_temp.mk(2123, 'under_200', 30); select pg_temp.loan(2123, 2123, '2026-11-25 10:00+08', 30);
update public.loans set refunded_at = '2026-11-26 10:00+08' where id = pg_temp.l(2123);
select pg_temp.mk(2124, 'under_200', 30); select pg_temp.loan(2124, 2124, '2026-11-25 10:00+08', 30);
update public.loans set is_test = true where id = pg_temp.l(2124);
select pg_temp.check('the grandfather check ignores a refunded loan and a test loan: ceiling is the tier 2 cap 25, not marked (the limit stays 30)',
  (pg_temp.c(2123)->>'ceiling')::numeric = 25 and not (pg_temp.c(2123) ? 'grandfathered')
  and (pg_temp.c(2124)->>'ceiling')::numeric = 25 and not (pg_temp.c(2124) ? 'grandfathered') and pg_temp.cs(2123) = 30, pg_temp.c(2123)::text || pg_temp.c(2124)::text);
select pg_temp.mk(2111, '15_20k', 20);                          -- the same answer, no loan yet
select pg_temp.check('said 15_20k, no proof, no loan yet: the tier 2 cap 25', (pg_temp.c(2111)->>'ceiling')::numeric = 25 and not (pg_temp.c(2111) ? 'grandfathered'), pg_temp.c(2111)::text);
select pg_temp.mk(2112, '200_400', 40);                         -- team number below their limit: taken as it is
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(2112), 25);
select pg_temp.loan(2112, 2112, '2026-11-25 10:00+08', 40);
select pg_temp.check('a team number is taken as it is, even below the limit and with a loan from before (the limit itself stays 40)',
  (pg_temp.c(2112)->>'ceiling')::numeric = 25 and not (pg_temp.c(2112) ? 'grandfathered') and pg_temp.cs(2112) = 40, pg_temp.c(2112)::text);
select pg_temp.mk(2113, '200_400', 20);                         -- nothing to protect: ceiling 60 either way
select pg_temp.loan(2113, 2113, '2026-11-25 10:00+08', 20);
select pg_temp.check('limit below the tier cap (20 under 25): not marked grandfathered',
  (pg_temp.c(2113)->>'ceiling')::numeric = 25 and not (pg_temp.c(2113) ? 'grandfathered'), pg_temp.c(2113)::text);
select pg_temp.check('limit_ceiling never lowers users.cs (it only reads)',
  pg_temp.cs(2101) = 50 and pg_temp.cs(2102) = 50 and pg_temp.cs(2112) = 40);

-- ════ H. what the borrower's own app sees ════════════════════════════════════════════════════════════════
create temp table views (n int, v jsonb);
grant all on views to authenticated;
set role authenticated;
do $$
declare n int;
begin
  foreach n in array array[1001, 1002, 1003, 1004, 1005, 1010, 1104, 1108, 1201, 1202, 1203, 2001, 2006, 2101, 2104, 3, 7] loop
    perform set_config('request.jwt.claim.sub', ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0')), false);
    insert into views values (n, public.my_limit_ceiling());
  end loop;
end $$;
reset role;
select pg_temp.check('my_limit_ceiling: only the keys a borrower may see, for every kind of borrower',
  not exists (select 1 from views, jsonb_object_keys(v) k
              where k not in ('ceiling', 'mode', 'prior', 'source', 'answered', 'proof_until', 'budget', 'budget_left', 'step', 'prizes',
                                'early_days', 'notches', 'notches_for', 'has_proof', 'income_ask', 'sure_needs_repay')),
  (select jsonb_agg(v)::text from views));
select pg_temp.check('my_limit_ceiling: never the peso figure, the tier, its name, the start, the review, the evidence or the floor',
  not exists (select 1 from views where v ?| array['monthly_php', 'group', 'tier', 'name', 'frozen', 'tier1_pass', 'start', 'review_for', 'evidence', 'base_ceiling', 'old_rule',
                                                   'grandfathered', 'group_top', 'team_ceiling']),
  (select jsonb_agg(v)::text from views));
select pg_temp.check('my_limit_ceiling: nothing in it names a group or a peso amount',
  not exists (select 1 from views where v::text ~ 'g[1-5]|000|php|STARTER|CORE|GROWTH|PRIME|NO LOAN|tier'), (select jsonb_agg(v)::text from views));
select pg_temp.check('my_limit_ceiling tier 1: the limit they have as the ceiling, nothing grows, no growth keys, nothing that says why',
  (select v from views where n = 1001) = jsonb_build_object('ceiling', 15, 'mode', 'step', 'prior', 'spin', 'source', 'sign_up', 'answered', true, 'has_proof', false, 'income_ask', false),
  (select v::text from views where n = 1001));
select pg_temp.check('my_limit_ceiling tier 2: ceiling 25, at most 3 a month, step 1, the wheel shows +1 only, 7 days, the notch bar',
  (select v from views where n = 1002) = jsonb_build_object('ceiling', 25, 'mode', 'budget', 'prior', 'spin', 'source', 'sign_up', 'answered', true,
    'has_proof', false, 'income_ask', false, 'budget', 3, 'budget_left', 3, 'step', 1, 'prizes', '[1]'::jsonb, 'early_days', 7, 'notches', 0, 'notches_for', 5,
    'sure_needs_repay', true),
  (select v::text from views where n = 1002));
select pg_temp.check('my_limit_ceiling said 15_20k with no proof: the same tier 2 rule (words alone change nothing)',
  (select v - 'prior' from views where n = 1004) = (select v - 'prior' from views where n = 1002), (select v::text from views where n = 1004));
select pg_temp.check('my_limit_ceiling never answered: answered false (the app asks the income question)',
  (select (v->>'answered')::boolean = false and (v->>'ceiling')::numeric = 25 and v->>'mode' = 'budget' from views where n = 1010),
  (select v::text from views where n = 1010));
select pg_temp.check('my_limit_ceiling approved document tier 3 (14,001): 35, 5 a month, step 5, prizes +1 +2',
  (select (v->>'ceiling')::numeric = 35 and (v->>'budget')::numeric = 5 and (v->>'step')::numeric = 5 and v->'prizes' = '[1, 2]'::jsonb from views where n = 1104),
  (select v::text from views where n = 1104));
select pg_temp.check('my_limit_ceiling approved document tier 5: ceiling 80, 10 a month, step 10, prizes +3 +5, the date, no figure',
  (select v - 'proof_until' from views where n = 1108) = jsonb_build_object('ceiling', 80, 'mode', 'budget', 'prior', 'step', 'source', 'income_proof', 'answered', true,
    'has_proof', true, 'income_ask', false, 'budget', 10, 'budget_left', 10, 'step', 10, 'prizes', '[3, 5]'::jsonb, 'early_days', 7, 'notches', 0, 'notches_for', 5,
    'sure_needs_repay', true)
  and (select v ? 'proof_until' from views where n = 1108), (select v::text from views where n = 1108));
select pg_temp.check('my_limit_ceiling legacy joiner: step mode, the old ceiling, no tier keys',
  (select v from views where n = 2001) = jsonb_build_object('ceiling', 35, 'mode', 'step', 'prior', 'step', 'source', 'sign_up', 'answered', true, 'has_proof', false, 'income_ask', false)
  and (select (v->>'ceiling')::numeric = 140 and v->>'mode' = 'step' and not (v ? 'monthly_php') and (v->>'has_proof')::boolean from views where n = 2006),
  (select v::text from views where n = 2001));
select pg_temp.check('my_limit_ceiling grandfathered: just the ceiling they keep (50), nothing that says why',
  (select (v->>'ceiling')::numeric = 50 and v->>'mode' = 'budget' from views where n = 2101), (select v::text from views where n = 2101));
select pg_temp.check('my_limit_ceiling AI-read payslip: shows as a sign-up answer, answered, with its date',
  (select v->>'source' = 'sign_up' and (v->>'answered')::boolean and v ? 'proof_until' and (v->>'ceiling')::numeric = 35 and (v->>'has_proof')::boolean from views where n = 3),
  (select v::text from views where n = 3));
select pg_temp.check('my_limit_ceiling: anon cannot call it; signed out gets nothing',
  not has_function_privilege('anon', 'public.my_limit_ceiling()', 'execute') and has_function_privilege('authenticated', 'public.my_limit_ceiling()', 'execute'));
-- budget_left follows the spin rows: one waiting (+1), one opened 29 days ago (+1), one opened 31 days ago (not counted).
select pg_temp.mk(2201, '10_15k', 18);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind) values
  (pg_temp.u(2201), null, 1, 0, 18, 19, now() + interval '2 days', null, true, 'early'),
  (pg_temp.u(2201), null, 1, 0, 17, 18, now() - interval '29 days', now() - interval '29 days', false, 'early'),
  (pg_temp.u(2201), null, 2, 0, 15, 17, now() - interval '31 days', now() - interval '31 days', false, 'early');
set role authenticated;
select pg_temp.as_user(pg_temp.u(2201));
insert into results select 'my_limit_ceiling: budget_left = 3 - 1 waiting - 1 opened 29 days ago (31 days ago is free again) = 1',
  (public.my_limit_ceiling()->>'budget_left')::numeric = 1, public.my_limit_ceiling()::text;
reset role;
-- has_proof and the income_ask switch (integration open question 1).
select pg_temp.mk(2210, '700_plus');                                   -- nothing shown
select pg_temp.mk(2211, '700_plus'); select pg_temp.screening(2211, pg_temp.slip(9000));       -- a clean payslip that changes nothing
select pg_temp.mk(2212, '700_plus'); select pg_temp.upload(2212, 30000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '100 days');
select pg_temp.mk(2213, '700_plus'); select pg_temp.upload(2213, 30000, 1, null, 'gcash_history');  -- not evidence
select pg_temp.mk(2214, '700_plus'); select pg_temp.screening(2214, pg_temp.slip(18000));
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(2214), 30);  -- a team row does not hide the evidence
create temp table proofs (n int, v jsonb);
grant all on proofs to authenticated;
set role authenticated;
do $$
declare n int;
begin
  foreach n in array array[2210, 2211, 2212, 2213, 2214] loop
    perform set_config('request.jwt.claim.sub', ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0')), false);
    insert into proofs values (n, public.my_limit_ceiling());
  end loop;
end $$;
reset role;
select pg_temp.check('has_proof: false with nothing shown; true for an AI-read payslip even when it changes nothing and reads as sign_up; false for an expired document and for a GCash history; true under a team row',
  (select array_agg((v->>'has_proof')::boolean order by n) from proofs) = array[false, true, false, false, true]
  and (select v->>'source' = 'sign_up' from proofs where n = 2211) and (select v->>'source' = 'team' from proofs where n = 2214),
  (select jsonb_agg(v)::text from proofs));
select pg_temp.check('has_proof leaks nothing: a true / false only, and the answer still has no amount, tier or evidence kind',
  not exists (select 1 from proofs where jsonb_typeof(v->'has_proof') <> 'boolean' or v ?| array['monthly_php', 'evidence', 'group', 'tier', 'name']));
select pg_temp.check('income_ask: off when the switch row is missing', (select bool_and((v->>'income_ask')::boolean = false) from proofs));
insert into public.telegram_bot_settings (key, value) values ('income_ask', 'on');
set role authenticated;
select pg_temp.as_user(pg_temp.u(2210));
insert into results select 'income_ask: on when telegram_bot_settings income_ask = on', (public.my_limit_ceiling()->>'income_ask')::boolean, public.my_limit_ceiling()::text;
reset role;
update public.telegram_bot_settings set value = 'off' where key = 'income_ask';
set role authenticated;
insert into results select 'income_ask: off again when the switch says off (anything but "on" is off)', (public.my_limit_ceiling()->>'income_ask')::boolean = false, public.my_limit_ceiling()::text;
reset role;
delete from public.telegram_bot_settings where key = 'income_ask';

-- ════ I. the income answer can only move down from the app (the trigger runs as the borrower) ════════════
grant select, update on public.users to authenticated;
create temp table guard_cases (n int, was text, try text, want text);
insert into guard_cases values
  (2301, null, '20_25k', '20_25k'),            -- first answer: free
  (2302, null, 'under_10k', 'under_10k'),
  (2303, '20_25k', '15_20k', '15_20k'),        -- down
  (2304, '15_20k', '10_15k', '10_15k'),
  (2305, '10_15k', 'under_10k', 'under_10k'),
  (2306, '15_20k', '20_25k', '15_20k'),        -- up: quietly kept
  (2307, '10_15k', '15_20k', '10_15k'),
  (2308, 'under_10k', '10_15k', 'under_10k'),
  (2309, 'under_10k', '25k_plus', 'under_10k'),
  (2310, 'under_10k', 'under_200', 'under_10k'),
  (2311, 'under_200', '200_400', 'under_200'), -- the old rule still holds
  (2312, 'under_200', '10_15k', '10_15k'),     -- same group: allowed
  (2313, '10_15k', 'under_200', 'under_200'),
  (2314, 'under_200', 'under_10k', 'under_10k'),
  (2315, '200_400', '25k_plus', '25k_plus'),   -- both read as g4: allowed
  (2316, '25k_plus', '20_25k', '20_25k'),
  (2317, '700_plus', 'under_200', 'under_200'),
  (2318, 'under_200', null, 'under_200'),      -- clearing a low answer would read as g4: kept
  (2319, '15_20k', null, '15_20k'),
  (2320, '200_400', null, null),               -- clearing a g4 answer changes nothing: allowed
  (2321, 'under_200', 'made_up', 'under_200'),
  (2322, '20_25k', '14_20k', '14_20k'),        -- the new bands: down is free
  (2323, '14_20k', '10_14k', '10_14k'),
  (2324, '10_14k', '14_20k', '10_14k'),        -- up: quietly kept
  (2325, '10_14k', '10_15k', '10_15k'),        -- old and new name of the same tier
  (2326, '14_20k', '15_20k', '15_20k'),
  (2327, 'under_10k', '10_14k', 'under_10k');
insert into public.users (id, cs, monthly_income, income_type, created_at) select pg_temp.u(n), 15, was, 'full-time', '2026-11-10+07' from guard_cases;
grant select on guard_cases to authenticated;
set role authenticated;
update public.users u set monthly_income = g.try from guard_cases g where u.id = pg_temp.u(g.n);
reset role;
select pg_temp.check('guard ' || g.n || ': ' || coalesce(g.was, 'no answer') || ' -> ' || coalesce(g.try, 'cleared') || ' ends as ' || coalesce(g.want, 'no answer'),
  (select u.monthly_income is not distinct from g.want from public.users u where u.id = pg_temp.u(g.n)),
  (select u.monthly_income from public.users u where u.id = pg_temp.u(g.n)))
from guard_cases g;
select pg_temp.check('guard: the borrower''s own update went through without any access to app_private (no 42501)',
  not has_schema_privilege('authenticated', 'app_private', 'usage')
  and (select count(*) from public.users u join guard_cases g on u.id = pg_temp.u(g.n) where u.monthly_income is not distinct from g.want) = (select count(*) from guard_cases));
select pg_temp.check('guard: a blocked answer never raises the group',
  not exists (select 1 from guard_cases g where g.was is not null
              and (pg_temp.c(g.n)->>'group') > (case g.was when 'under_10k' then 'g1' when 'under_200' then 'g2' when '10_15k' then 'g2' when '15_20k' then 'g3' else 'g4' end)));
insert into public.users (id, cs, monthly_income, income_type, created_at) values (pg_temp.u(2330), 15, '200_400', 'none', '2026-11-10+07');
set role authenticated;
update public.users set income_type = 'full-time', created_at = '2026-08-01+07', monthly_income = 'under_10k' where id = pg_temp.u(2330);
reset role;
select pg_temp.check('guard: "no income" cannot be undone and the join date cannot be moved from the app; moving the answer down still saves',
  (select income_type = 'none' and created_at = timestamptz '2026-11-10+07' and monthly_income = 'under_10k' from public.users where id = pg_temp.u(2330)));
update public.users set monthly_income = '25k_plus', income_type = 'full-time' where id = pg_temp.u(2308);
select pg_temp.check('guard: the server (not the app) can still set any answer', (select monthly_income = '25k_plus' from public.users where id = pg_temp.u(2308)));
revoke update on public.users from authenticated;

-- ════ J. admin: set a borrower's ladder ══════════════════════════════════════════════════════════════════
insert into public.test_admins values (pg_temp.u(99)) on conflict do nothing;
select pg_temp.mk(2401, '200_400');
select pg_temp.mk(2402, '200_400');
create temp table adm (name text, failed boolean, state text);
grant all on adm to authenticated;
create or replace function pg_temp.try_set(p_name text, n int, p_ceiling numeric, p_group text default null) returns void language plpgsql as $$
begin
  perform public.admin_set_limit_ceiling(pg_temp.u(n), p_ceiling, 'test', p_group);
  insert into adm values (p_name, false, null);
exception when others then
  insert into adm values (p_name, true, sqlstate);
end $$;
set role authenticated;
select pg_temp.as_user(pg_temp.u(2401));   -- not an admin
select pg_temp.try_set('not admin', 2401, 30);
select pg_temp.as_user(pg_temp.u(99));     -- an admin
select pg_temp.try_set('9', 2401, 9);
select pg_temp.try_set('81', 2401, 81);
select pg_temp.try_set('140', 2401, 140);
select pg_temp.try_set('35.5', 2401, 35.5);
select pg_temp.try_set('bad group', 2401, 30, 'g9');
select pg_temp.try_set('10', 2401, 10);
reset role;
select pg_temp.check('admin_set_limit_ceiling: refused for a non-admin', (select failed and state = '42501' from adm where name = 'not admin'));
select pg_temp.check('admin_set_limit_ceiling: ' || name || ' is refused (whole dollars, 10 to 80, a real group)', failed and state = '22023', state)
from adm where name in ('9', '81', '140', '35.5', 'bad group');
select pg_temp.check('admin_set_limit_ceiling: 10 is accepted; with no tier named the borrower keeps their own tier (2: no proof)',
  (select not failed from adm where name = '10') and pg_temp.c(2401)->>'group' = 'g2' and (pg_temp.c(2401)->>'ceiling')::numeric = 10, pg_temp.c(2401)::text);
set role authenticated;
create temp table adm2 as select public.admin_set_limit_ceiling(pg_temp.u(2401), 80, ' proof seen ', 'g3') as r;
create temp table adm3 as select public.admin_set_limit_ceiling(p_user => pg_temp.u(2402), p_ceiling => 30, p_note => 'three named arguments') as r;
reset role;
select pg_temp.check('admin_set_limit_ceiling: 80 with group g3 is saved, shown back, and audit-logged',
  (select (r->>'ceiling')::numeric = 80 and r->>'group' = 'g3' and r->>'team_group' = 'g3' and (r->>'team_ceiling')::numeric = 80 and r->>'team_note' = 'proof seen' from adm2)
  and exists (select 1 from public.admin_audit_logs where target_user_id = pg_temp.u(2401) and action = 'limit_ceiling_set'
              and metadata->>'group' = 'g3' and (metadata->>'ceiling')::numeric = 80 and actor_user_id = pg_temp.u(99)), (select r::text from adm2));
select pg_temp.check('admin_set_limit_ceiling: a call with three arguments (the admin page today) still works; the tier stays their own (2)',
  (select r->>'group' = 'g2' and r->'team_group' = 'null'::jsonb from adm3), (select r::text from adm3));
set role authenticated;
create temp table adm4 as select public.admin_set_limit_ceiling(pg_temp.u(2401), null) as r;
reset role;
select pg_temp.check('admin_set_limit_ceiling: null clears the team number (back to the sign-up answer)',
  (select r->>'source' = 'sign_up' and r->>'group' = 'g2' from adm4) and not exists (select 1 from public.borrower_limit_ceilings where user_id = pg_temp.u(2401)));
select pg_temp.check('admin_set_limit_ceiling: exactly one version exists (the 3-argument one is gone)',
  (select count(*) = 1 and max(pronargs) = 4 from pg_proc where proname = 'admin_set_limit_ceiling'));
select pg_temp.check('admin functions: authenticated may call them (they check for an admin inside), anon may not',
  has_function_privilege('authenticated', 'public.admin_set_limit_ceiling(uuid, numeric, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_set_limit_ceiling(uuid, numeric, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_limit_ceiling(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_limit_ceiling(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_ceiling_review_list()', 'execute')
  and not has_function_privilege('anon', 'public.admin_held_spins()', 'execute'));
create temp table cons (name text, failed boolean);
do $$ begin
  begin insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(2401), 9); insert into cons values ('9', false);
  exception when check_violation then insert into cons values ('9', true); end;
  begin insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(2401), 10); insert into cons values ('10', false);
  exception when check_violation then insert into cons values ('10', true); end;
  begin update public.borrower_limit_ceilings set group_id = 'g7' where user_id = pg_temp.u(2401); insert into cons values ('g7', false);
  exception when check_violation then insert into cons values ('g7', true); end;
end $$;
select pg_temp.check('the table itself: 9 is refused, 10 is accepted, a made-up group is refused; the old ">= 15" check is gone',
  (select failed from cons where name = '9') and (select not failed from cons where name = '10') and (select failed from cons where name = 'g7')
  and not exists (select 1 from pg_constraint c where c.conrelid = 'public.borrower_limit_ceilings'::regclass and pg_get_constraintdef(c.oid) ~ '>= \(?15'));
delete from public.borrower_limit_ceilings where user_id = pg_temp.u(2401);

-- ════ K. the start amount: $10 for tier 2 (a tier 1 pass included), the default $15 for tiers 3 to 5 ═══════
select pg_temp.mk(2501, '10_14k', 15);
select pg_temp.mk(2502, '10_14k', null);
select pg_temp.mk(2503, '10_14k', 20);
select pg_temp.mk(2504, '20_25k', 15); select pg_temp.screening(2504, pg_temp.slip(18000));    -- tier 3 on a payslip
select pg_temp.mk(2505, '10_14k', 15);
select pg_temp.loan(2505, 2505, '2026-12-09 10:00+08');
select pg_temp.mk(2506, '10_14k', 15, 'approved', '2026-08-15+07');
select pg_temp.mk(2507, '10_14k', 15);
insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(2507), pg_temp.u(2507), 15);   -- asked, never funded
select pg_temp.mk(2508, 'under_10k', 15);                                                       -- tier 1, no pass
select pg_temp.mk(2509, 'under_10k', 15); insert into public.tier1_passes (user_id, note) values (pg_temp.u(2509), 'test');
select pg_temp.mk(2510, '20_25k', 15); select pg_temp.upload(2510, 30000, 1, 'approved');      -- tier 5
create temp table starts as select n, app_private.apply_group_start(pg_temp.u(n)) as changed from generate_series(2501, 2510) n;
select pg_temp.check('apply_group_start: tier 2, never funded, limit 15 -> 10', (select changed from starts where n = 2501) and pg_temp.cs(2501) = 10);
select pg_temp.check('apply_group_start: tier 2, never funded, no limit saved -> 10', (select changed from starts where n = 2502) and pg_temp.cs(2502) = 10);
select pg_temp.check('apply_group_start: a limit that is not the default (20) is left alone', (select not changed from starts where n = 2503) and pg_temp.cs(2503) = 20);
select pg_temp.check('apply_group_start: tier 3 starts at the default 15 (left alone)', (select not changed from starts where n = 2504) and pg_temp.cs(2504) = 15 and pg_temp.c(2504)->>'group' = 'g3');
select pg_temp.check('apply_group_start: tier 5 starts at the default 15 (left alone)', (select not changed from starts where n = 2510) and pg_temp.cs(2510) = 15 and pg_temp.c(2510)->>'group' = 'g5');
select pg_temp.check('apply_group_start: someone who has had a funded loan is left alone', (select not changed from starts where n = 2505) and pg_temp.cs(2505) = 15);
select pg_temp.check('apply_group_start: a legacy joiner is left alone', (select not changed from starts where n = 2506) and pg_temp.cs(2506) = 15);
select pg_temp.check('apply_group_start: a request that was never funded does not count as a loan', (select changed from starts where n = 2507) and pg_temp.cs(2507) = 10);
select pg_temp.check('apply_group_start: tier 1 without a pass is left alone (no loan tier: nothing is set)', (select not changed from starts where n = 2508) and pg_temp.cs(2508) = 15);
select pg_temp.check('apply_group_start: a tier 1 pass is treated as tier 2 -> 10', (select changed from starts where n = 2509) and pg_temp.cs(2509) = 10);
select pg_temp.check('apply_group_start: running it again changes nothing', not app_private.apply_group_start(pg_temp.u(2501)) and pg_temp.cs(2501) = 10);
-- The tier 1 pass itself.
select pg_temp.check('tier 1 pass: treated as tier 2 (cap 25, start 10), tagged tier1_pass, not frozen',
  pg_temp.c(2509)->>'group' = 'g2' and (pg_temp.c(2509)->>'ceiling')::numeric = 25 and (pg_temp.c(2509)->>'tier1_pass')::boolean and not (pg_temp.c(2509) ? 'frozen'), pg_temp.c(2509)::text);
select pg_temp.check('tier 1 without a pass: tier 1, frozen, no tag', pg_temp.c(2508)->>'group' = 'g1' and not (pg_temp.c(2508) ? 'tier1_pass'), pg_temp.c(2508)::text);
select pg_temp.mk(2511, '700_plus', 15); select pg_temp.upload(2511, 8000, 1, 'approved');      -- an existing borrower, approved proof under 10,000
select pg_temp.mk(2512, 'under_10k', 15);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(2512), 30, 'g1');
insert into public.tier1_passes (user_id, note) values (pg_temp.u(2512), 'test');
select pg_temp.check('a tier the TEAM named tier 1 stays tier 1 even with a pass row (the team''s word wins)', pg_temp.c(2512)->>'group' = 'g1', pg_temp.c(2512)::text);
create temp table pass_try (name text, failed boolean, state text, r jsonb);
grant all on pass_try to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(2501));
do $$ begin perform public.admin_set_tier1_pass(pg_temp.u(2511), true, 'x'); insert into pass_try values ('not admin', false, null, null);
exception when others then insert into pass_try values ('not admin', true, sqlstate, null); end $$;
select pg_temp.as_user(pg_temp.u(99));
do $$ begin perform public.admin_set_tier1_pass(pg_temp.u(2511), true, '  '); insert into pass_try values ('no note', false, null, null);
exception when others then insert into pass_try values ('no note', true, sqlstate, null); end $$;
insert into pass_try select 'pass', false, null, public.admin_set_tier1_pass(pg_temp.u(2511), true, 'payslip, bill and GCash seen; no flags');
reset role;
select pg_temp.check('admin_set_tier1_pass: refused for a non-admin (42501) and without a note (22023)',
  (select failed and state = '42501' from pass_try where name = 'not admin') and (select failed and state = '22023' from pass_try where name = 'no note'));
select pg_temp.check('admin_set_tier1_pass: an existing tier 1 borrower becomes tier 2 with the tag, the start is applied (never funded: 15 -> 10), audit-logged',
  (select r->>'group' = 'g2' and (r->>'tier1_pass')::boolean and r->'tier1_pass_row'->>'source' = 'admin' from pass_try where name = 'pass')
  and pg_temp.cs(2511) = 10
  and exists (select 1 from public.admin_audit_logs where target_user_id = pg_temp.u(2511) and action = 'tier1_pass_set' and (metadata->>'pass')::boolean),
  (select r::text from pass_try where name = 'pass'));
set role authenticated;
insert into pass_try select 'unpass', false, null, public.admin_set_tier1_pass(pg_temp.u(2511), false, 'taken back');
reset role;
select pg_temp.check('admin_set_tier1_pass(false): back to tier 1, frozen at the limit they have; the limit itself is not touched',
  (select r->>'group' = 'g1' and (r->>'frozen')::boolean and (r->>'ceiling')::numeric = 10 from pass_try where name = 'unpass') and pg_temp.cs(2511) = 10,
  (select r::text from pass_try where name = 'unpass'));
select pg_temp.check('tier 1 pass: anon cannot call it; the table is closed to borrowers',
  not has_function_privilege('anon', 'public.admin_set_tier1_pass(uuid, boolean, text)', 'execute')
  and not has_table_privilege('authenticated', 'public.tier1_passes', 'select') and not has_table_privilege('anon', 'public.tier1_passes', 'select'));
select pg_temp.check('apply_group_start: someone who does not exist -> false', not app_private.apply_group_start(pg_temp.u(999998)));

-- ════ L. the growth step: apply_loan_progression (clock passed in) ═══════════════════════════════════════
-- Fixed times. F = a loan funded after the switch; D8 = eight days later (past the 7-day floor: an early
-- repayment gets its spin, and a won one opens at once); H2 = two hours after funding (nothing is earned).
create temp table t as select
  timestamptz '2026-12-10 10:00:00+08' as f,
  timestamptz '2026-12-10 12:00:00+08' as h2,
  timestamptz '2026-12-18 10:00:00+08' as d8,
  timestamptz '2026-12-01 10:00:00+08' as before_switch;
grant select on t to authenticated;

-- L1. tier 2, an early repayment (8 days after funding): one spin, +1 or nothing; the caller's draw is ignored
select pg_temp.tier(3001, 2); select pg_temp.loan(3001, 3001, (select f from t));
select pg_temp.tier(3002, 2); select pg_temp.loan(3002, 3002, (select f from t));
select pg_temp.tier(3003, 2); select pg_temp.loan(3003, 3003, (select f from t));
create temp table l1 as select n, pg_temp.ap(n, 'early', 15, null, d, (select d8 from t)) as r from (values (3001, 1), (3002, 2), (3003, null)) v(n, d);
select pg_temp.check('tier 2 early, a winning roll: 15 -> 16, a spin row of kind early, marker spin',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 16 and r->>'kind' = 'early' from l1 where n = 3001) and pg_temp.cs(3001) = 16
  and (select kind = 'early' and drawn = 1 and bonus = 0 and from_limit = 15 and to_limit = 16 and applied_at = (select d8 from t) from public.limit_boost_spins where loan_id = pg_temp.l(3001))
  and pg_temp.mark(3001) = 'spin', (select r::text from l1 where n = 3001));
select pg_temp.check('tier 2 early, a roll that would be +2 in tier 3: tier 2 has no +2, the spin loses (limit 15)',
  (select r->>'status' = 'none' and r->>'reason' = 'spin_lost' from l1 where n = 3002) and pg_temp.cs(3002) = 15, (select r::text from l1 where n = 3002));
select pg_temp.check('a lost spin: "Try again next time" is a spin row with nothing on it (drawn 0, already open, not yet seen), marker spin, one notch',
  (select r->>'status' = 'none' and r->>'reason' = 'spin_lost' and (r->>'spin')::boolean and (r->'notch'->>'notches')::int = 1 and (r->'notch'->>'need')::int = 5 from l1 where n = 3003)
  and (select kind = 'early' and drawn = 0 and from_limit = 15 and to_limit = 15 and applied_at = (select d8 from t) and seen_at is null from public.limit_boost_spins where loan_id = pg_temp.l(3003))
  and pg_temp.mark(3003) = 'spin' and pg_temp.cs(3003) = 15
  and (select notches = 1 from public.limit_sure_state where user_id = pg_temp.u(3003)), (select r::text from l1 where n = 3003));
select pg_temp.check('the spin prize by roll, every tier: tier 2 wins +1 under 0.20; tier 3 +1 under 0.20, +2 under 0.30; tier 4 +3 under 0.25, +5 under 0.35; tier 5 +3 under 0.28, +5 under 0.40',
  (select array_agg(app_private.spin_prize(g, r) order by g, r) from (values ('g2', 0), ('g2', 0.1999), ('g2', 0.20), ('g2', 0.999),
     ('g3', 0), ('g3', 0.1999), ('g3', 0.20), ('g3', 0.2999), ('g3', 0.30),
     ('g4', 0), ('g4', 0.2499), ('g4', 0.25), ('g4', 0.3499), ('g4', 0.35),
     ('g5', 0), ('g5', 0.2799), ('g5', 0.28), ('g5', 0.3999), ('g5', 0.40)) v(g, r))
  = array[1, 1, 0, 0,   1, 1, 2, 2, 0,   3, 3, 5, 5, 0,   3, 3, 5, 5, 0]::numeric[]);
select pg_temp.check('the spin prize: tier 1 never wins; an unknown tier never wins; a bad roll never wins',
  app_private.spin_prize('g1', 0) = 0 and app_private.spin_prize('g9', 0) = 0 and app_private.spin_prize(null, 0) = 0
  and app_private.spin_prize('g2', null) = 0 and app_private.spin_prize('g2', 1) = 0 and app_private.spin_prize('g2', -0.1) = 0);

-- L2. tier 2, held into its second half and paid on time: +1, guaranteed, no spin; at most 3 in 30 days
select pg_temp.tier(3011, 2, 10); select pg_temp.loan(3011, 3011, (select f from t), 10);
create temp table l2a as select pg_temp.ap(3011, 'full', 10, null, null, (select d8 from t)) as r;
select pg_temp.check('tier 2 second half, on time: +1 now (10 -> 11), marker step, kind full, NO spin row, whatever the roll (here a losing one)',
  (select r->>'status' = 'applied' and r->>'kind' = 'full' and not (r->>'spin')::boolean and (r->>'from_limit')::numeric = 10 and (r->>'to_limit')::numeric = 11 from l2a)
  and pg_temp.cs(3011) = 11 and pg_temp.mark(3011) = 'step' and pg_temp.spins(3011) = 0, (select r::text from l2a));
select pg_temp.tier(3012, 2);
select pg_temp.loan(30120 + i, 3012, (select f from t) + (i || ' days')::interval, 14 + i) from generate_series(1, 4) i;
create temp table l2b as select i, pg_temp.ap(30120 + i, 'full', 14 + i, null, null, (select d8 from t) + (i || ' days')::interval) as r from generate_series(1, 4) i order by i;
select pg_temp.check('tier 2: four held loans inside one month: +1, +1, +1 (15 -> 18), the fourth adds nothing (none / budget, marker none)',
  (select array_agg(r->>'status' order by i) from l2b) = array['applied', 'applied', 'applied', 'none'] and pg_temp.cs(3012) = 18
  and (select r->>'reason' = 'budget' from l2b where i = 4) and pg_temp.mark(30124) = 'none', (select jsonb_agg(r order by i)::text from l2b));

-- L3. tier 3: the step is up to +5 (what is left of the month's 5); spins give +1 or +2
select pg_temp.tier(3021, 3); select pg_temp.loan(3021, 3021, (select f from t));
create temp table l3 as select pg_temp.ap(3021, 'full', 15, null, null, (select d8 from t)) as r;
select pg_temp.check('tier 3 second half, nothing used yet: the whole +5: 15 -> 20, marker step',
  pg_temp.cs(3021) = 20 and pg_temp.mark(3021) = 'step' and pg_temp.spins(3021) = 0, (select r::text from l3));
select pg_temp.tier(3022, 3); select pg_temp.loan(3022, 3022, (select f from t)); select pg_temp.loan(30221, 3022, (select f from t) + interval '5 days', 17);
create temp table l3a as select pg_temp.ap(3022, 'early', 15, null, 2, (select d8 from t)) as r;
create temp table l3b as select pg_temp.ap(30221, 'full', 17, null, null, (select d8 from t) + interval '10 days') as r;
select pg_temp.check('tier 3 early, the second prize: +2 (15 -> 17)', (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 17 from l3a)
  and (select drawn = 2 from public.limit_boost_spins where loan_id = pg_temp.l(3022)), (select r::text from l3a));
select pg_temp.check('tier 3 second half after an early +2 the same month: the remaining +3 (17 -> 20), 5 in total',
  pg_temp.cs(3022) = 20 and (select from_limit = 17 and to_limit = 20 from public.loan_progressions where loan_id = pg_temp.l(30221)), (select r::text from l3b));
select pg_temp.tier(3023, 3); select pg_temp.loan(3023, 3023, (select f from t));
create temp table l3c as select pg_temp.ap(3023, 'early', 15, null, 1, (select d8 from t)) as r;
select pg_temp.check('tier 3 early, the first prize: +1 (15 -> 16)', pg_temp.cs(3023) = 16, (select r::text from l3c));

-- L4. tiers 4 and 5: the step is up to +10; spins give +3 or +5; never more than 10 in 30 days
select pg_temp.tier(3031, 4); select pg_temp.loan(3031, 3031, (select f from t));
select pg_temp.tier(3032, 5); select pg_temp.loan(3032, 3032, (select f from t));
select pg_temp.tier(3033, 4); select pg_temp.loan(3033, 3033, (select f from t)); select pg_temp.loan(30331, 3033, (select f from t) + interval '5 days', 18);
select pg_temp.loan(30332, 3033, (select f from t) + interval '6 days', 25);
select pg_temp.tier(3034, 5); select pg_temp.loan(3034, 3034, (select f from t));
create temp table l4 as select n, pg_temp.ap(n, k, c, null, d, (select d8 from t) + w) as r
  from (values (3031, 'full', 15, null::int, interval '0'), (3032, 'full', 15, null, interval '0'), (3033, 'early', 15, 1, interval '0'),
               (3034, 'early', 15, 2, interval '0')) v(n, k, c, d, w);
select pg_temp.check('tier 4 second half: +10 (15 -> 25)', pg_temp.cs(3031) = 25 and pg_temp.mark(3031) = 'step', (select r::text from l4 where n = 3031));
select pg_temp.check('tier 5 second half: +10 (15 -> 25)', pg_temp.cs(3032) = 25, (select r::text from l4 where n = 3032));
select pg_temp.check('tier 4 early, the first prize: +3 (15 -> 18)', pg_temp.cs(3033) = 18, (select r::text from l4 where n = 3033));
select pg_temp.check('tier 5 early, the second prize: +5 (15 -> 20)', pg_temp.cs(3034) = 20, (select r::text from l4 where n = 3034));
create temp table l4b as select pg_temp.ap(30331, 'full', 18, null, null, (select d8 from t) + interval '8 days') as r;
create temp table l4c as select pg_temp.ap(30332, 'early', 25, null, 1, (select d8 from t) + interval '9 days') as r;
select pg_temp.check('tier 4: after a +3 spin the held loan adds what is left of the month, +7 (18 -> 25); a further early repayment that month gets NO spin (none / budget, no spin row, no notch)',
  pg_temp.cs(3033) = 25 and (select r->>'status' = 'none' and r->>'reason' = 'budget' from l4c) and pg_temp.spins(30332) = 0 and pg_temp.mark(30332) = 'none'
  and not exists (select 1 from public.limit_sure_state where user_id = pg_temp.u(3033) and notches > 0), (select r::text from l4b) || (select r::text from l4c));

-- L5. the 7-day rule, at its edges (a 30-day loan: the second half starts on day 15)
select pg_temp.tier(3041, 3);
select pg_temp.loan(30410 + i, 3041, (select f from t) + (i || ' hours')::interval) from generate_series(1, 6) i;
create temp table l5 (name text, r jsonb);
insert into l5 select 'one second under 7 days', pg_temp.tr(30411, interval '7 days' - interval '1 second', 0);
insert into l5 select 'two hours', pg_temp.tr(30412, interval '2 hours', 0);
insert into l5 select 'exactly 7 days', pg_temp.tr(30413, interval '7 days', 0.999);
select pg_temp.check('repaid one second under 7 days after funding: nothing (none / too_early), marker none, no spin row, no notch, and the answer says from when it would have counted',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early' and (r->>'counts_from')::timestamptz = (select f from t) + interval '1 hour' + interval '7 days' from l5 where name = 'one second under 7 days')
  and pg_temp.mark(30411) = 'none' and pg_temp.spins(30411) = 0, (select r::text from l5 where name = 'one second under 7 days'));
select pg_temp.check('repaid two hours after funding: nothing, even on a winning roll', (select r->>'reason' = 'too_early' from l5 where name = 'two hours') and pg_temp.cs(3041) = 15);
select pg_temp.check('repaid exactly 7 days after funding: the spin (here a lost one: a spin row and a notch)',
  (select r->>'reason' = 'spin_lost' from l5 where name = 'exactly 7 days') and pg_temp.spins(30413) = 1, (select r::text from l5 where name = 'exactly 7 days'));
insert into l5 select 'one second before the second half', pg_temp.tr(30414, interval '15 days' - interval '1 second', 0);
select pg_temp.check('repaid one second before the second half: still a spin (kind early, +1), not the step',
  (select r->>'kind' = 'early' and (r->>'spin')::boolean and (r->>'to_limit')::numeric = 16 from l5 where name = 'one second before the second half'),
  (select r::text from l5 where name = 'one second before the second half'));
insert into l5 select 'exactly at the second half', pg_temp.tr(30415, interval '15 days', 0.999);
select pg_temp.check('repaid exactly at the start of the second half: the step (kind full), no spin; the caller sent "early" and a losing roll, the database decided',
  (select r->>'kind' = 'full' and r->>'status' = 'applied' and not (r->>'spin')::boolean from l5 where name = 'exactly at the second half') and pg_temp.spins(30415) = 0,
  (select r::text from l5 where name = 'exactly at the second half'));
-- a short loan: the second half starts on day 4, but the 7-day floor comes first
insert into l5 select 'short loan, second half, day 5', pg_temp.tr(30416, interval '5 days', 0, interval '8 days');
select pg_temp.check('an 8-day loan repaid on day 5 (in its second half, on time): still under 7 days, nothing',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early' from l5 where name = 'short loan, second half, day 5'), (select r::text from l5 where name = 'short loan, second half, day 5'));

-- L6. the month is a rolling 30 days, by when a raise was opened
select pg_temp.tier(3051, 2, 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(3051), null, 3, 0, 17, 20, timestamptz '2026-12-13 10:00+08', timestamptz '2026-12-13 10:00+08', false, 'early');
select pg_temp.loan(30511, 3051, timestamptz '2027-01-04 10:00+08', 20); select pg_temp.loan(30512, 3051, timestamptz '2027-01-04 10:00+08', 20);
select pg_temp.loan(30513, 3051, timestamptz '2027-01-04 10:00+08', 20);
create temp table l6a as select pg_temp.ap(30511, 'early', 20, null, 1, timestamptz '2026-12-13 10:00+08' + interval '30 days' - interval '1 second') as r;
create temp table l6b as select pg_temp.ap(30512, 'early', 20, null, 1, timestamptz '2026-12-13 10:00+08' + interval '30 days') as r;
select pg_temp.check('one second before 30 days after a +3: the month is still used up (nothing)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l6a), (select r::text from l6a));
select pg_temp.check('exactly 30 days after the +3: STILL used up (the window is closed on both ends)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l6b) and pg_temp.cs(3051) = 20, (select r::text from l6b));
create temp table l6c as select pg_temp.ap(30513, 'early', 20, null, 1, timestamptz '2026-12-13 10:00+08' + interval '30 days' + interval '1 second') as r;
select pg_temp.check('30 days and one second after the +3: the month is free again (+1, 20 -> 21)',
  (select r->>'status' = 'applied' from l6c) and pg_temp.cs(3051) = 21, (select r::text from l6c));
select pg_temp.check('spin_budget_used: exactly 30 days still counts, one second more does not (a step, tier 3''s +5)',
  app_private.spin_budget_used(pg_temp.u(3021), (select d8 from t) + interval '30 days', null, true) = 5
  and app_private.spin_budget_used(pg_temp.u(3021), (select d8 from t) + interval '30 days' + interval '1 second', null, true) = 0);

-- L7. late: a loan held into its second half but paid after its due day earns nothing
select pg_temp.tier(3061, 4); select pg_temp.loan(3061, 3061, (select f from t)); select pg_temp.loan(30611, 3061, (select f from t));
create temp table l7 (name text, r jsonb);
-- (3 days after the due day: past the 48-hour grace of 20261201180000, which pays half a step inside it)
insert into l7 select 'late', pg_temp.tr(3061, interval '33 days', 0);
select pg_temp.check('tier 4, repaid 3 days after the due day: nothing (none / late), marker none, no spin',
  (select r->>'status' = 'none' and r->>'reason' = 'late' from l7 where name = 'late') and pg_temp.cs(3061) = 15 and pg_temp.mark(3061) = 'none' and pg_temp.spins(3061) = 0,
  (select r::text from l7 where name = 'late'));
insert into l7 select 'due day', pg_temp.tr(30611, interval '30 days' + interval '5 hours', 0);
select pg_temp.check('repaid ON the due day (before it ends, Manila): on time, the step (15 -> 25)',
  (select r->>'kind' = 'full' and r->>'status' = 'applied' from l7 where name = 'due day') and pg_temp.cs(3061) = 25, (select r::text from l7 where name = 'due day'));

-- L8. a saved +$1 in the bank is NOT put on a tier-rule spin or step (it lands on its own, section V)
select pg_temp.tier(3071, 3); select pg_temp.loan(3071, 3071, (select f from t)); select pg_temp.loan(30711, 3071, (select f from t) + interval '1 day', 16);
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3071));
create temp table l8a as select pg_temp.ap(3071, 'early', 15, null, 1, (select d8 from t)) as r;
create temp table l8b as select pg_temp.ap(30711, 'full', 16, null, null, (select d8 from t) + interval '12 days') as r;
select pg_temp.check('tier 3 with a saved +$1: the spin gives its +1 only (bonus 0), the step its +4 only; the saved one is still in the bank',
  pg_temp.cs(3071) = 20 and (select drawn = 1 and bonus = 0 from public.limit_boost_spins where loan_id = pg_temp.l(3071)) and pg_temp.banked(3071),
  (select r::text from l8a) || (select r::text from l8b));

-- L9. the room under the cap; tier 1 never grows
select pg_temp.tier(3081, 2, 24); select pg_temp.loan(3081, 3081, (select f from t), 24);
select pg_temp.tier(3082, 2, 25); select pg_temp.loan(3082, 3082, (select f from t), 25); select pg_temp.loan(30821, 3082, (select f from t), 25);
select pg_temp.tier(3083, 3, 33); select pg_temp.loan(3083, 3083, (select f from t), 33);
select pg_temp.tier(3084, 4, 55); select pg_temp.loan(3084, 3084, (select f from t), 55);
select pg_temp.tier(3085, 5, 75); select pg_temp.loan(3085, 3085, (select f from t), 75);
select pg_temp.tier(3086, 3, 34); select pg_temp.loan(3086, 3086, (select f from t), 34);
select pg_temp.tier(3087, 1, 15); select pg_temp.loan(3087, 3087, (select f from t)); select pg_temp.loan(30871, 3087, (select f from t));
select pg_temp.tier(3088, 1, 25); select pg_temp.loan(3088, 3088, (select f from t), 25);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(3088), 40, 'g1');
create temp table l9 as select n, pg_temp.ap(n, k, c, null, d, (select d8 from t)) as r
  from (values (3081, 'full', 24, null::int), (3082, 'full', 25, null), (30821, 'early', 25, 1), (3083, 'full', 33, null), (3084, 'full', 55, null),
               (3085, 'full', 75, null), (3086, 'early', 34, 2), (3087, 'full', 15, null), (30871, 'early', 15, 1), (3088, 'full', 25, null)) v(n, k, c, d);
select pg_temp.check('tier 2 at 24: +1 to the cap 25', pg_temp.cs(3081) = 25, (select r::text from l9 where n = 3081));
select pg_temp.check('tier 2 at the cap (25): nothing (none / ceiling), marker none; and an early repayment there gets no spin row',
  (select r->>'status' = 'none' and r->>'reason' = 'ceiling' from l9 where n = 3082) and pg_temp.cs(3082) = 25 and pg_temp.mark(3082) = 'none'
  and (select r->>'status' = 'none' and r->>'reason' = 'ceiling' from l9 where n = 30821) and pg_temp.spins(30821) = 0, (select r::text from l9 where n = 3082));
select pg_temp.check('tier 3 at 33, second half: +2, stops at the cap 35', pg_temp.cs(3083) = 35, (select r::text from l9 where n = 3083));
select pg_temp.check('tier 4 at 55: stops at the cap 60', pg_temp.cs(3084) = 60, (select r::text from l9 where n = 3084));
select pg_temp.check('tier 5 at 75: stops at the cap 80', pg_temp.cs(3085) = 80, (select r::text from l9 where n = 3085));
select pg_temp.check('tier 3 at 34, a +2 spin: only $1 of room (34 -> 35)', pg_temp.cs(3086) = 35 and (select drawn = 1 from public.limit_boost_spins where loan_id = pg_temp.l(3086)), (select r::text from l9 where n = 3086));
select pg_temp.check('tier 1 (no pass): a held loan and an early one both earn nothing (none / tier1), marker none, no spin, no notch',
  (select r->>'status' = 'none' and r->>'reason' = 'tier1' from l9 where n = 3087) and (select r->>'reason' = 'tier1' from l9 where n = 30871)
  and pg_temp.cs(3087) = 15 and pg_temp.mark(3087) = 'none' and pg_temp.spins(30871) = 0
  and not exists (select 1 from public.limit_sure_state where user_id = pg_temp.u(3087)), (select r::text from l9 where n = 3087));
select pg_temp.check('tier 1 named by the team with a number above their limit (40): still no growth (25 stays 25)',
  (select r->>'reason' = 'tier1' from l9 where n = 3088) and pg_temp.cs(3088) = 25, (select r::text from l9 where n = 3088));

-- L10. the kind must fit the database's own rule; otherwise nothing is written ('changed', reason 'rule')
select pg_temp.tier(3091, 2); select pg_temp.loan(3091, 3091, (select f from t));
select pg_temp.mk(3092, '20_25k', 15, 'approved', '2026-08-15+07'); select pg_temp.loan(3092, 3092, (select f from t));   -- a legacy joiner: the step rule
create temp table l10 as select n, k, pg_temp.ap(n, k, 15, s, d, (select d8 from t)) as r
  from (values (3091, 'step', 25, null), (3091, 'spin', null, 3), (3092, 'early', null, 1), (3092, 'full', null, null), (3092, 'spin', null, 3)) v(n, k, s, d);
select pg_temp.check('a ' || k || ' asked for a ' || case n when 3091 then 'tier-rule (tier 2)' else 'step-rule (legacy)' end || ' borrower''s loan: refused as changed / rule, nothing written',
  r->>'status' = 'changed' and r->>'reason' = 'rule' and r->>'rule' = case n when 3091 then 'tier' else 'step' end
  and pg_temp.marks(n) = 0 and pg_temp.spins(n) = 0 and pg_temp.cs(n) = 15, r::text) from l10;

-- L11. a loan funded BEFORE the switch keeps the rules it was funded under
select pg_temp.mk(3101, 'under_200'); select pg_temp.loan(3101, 3101, (select before_switch from t));   -- first spin ladder
select pg_temp.loan(31011, 3101, (select f from t), 18);
create temp table l11a as select pg_temp.ap(3101, 'early', 15, null, 1, timestamptz '2026-12-06 10:00+08') as r;
create temp table l11b as select pg_temp.ap(3101, 'spin', 15, null, 3, timestamptz '2026-12-06 10:00+08') as r;
select pg_temp.check('loan funded 2026-12-01 by a first-spin-ladder borrower: the budget kinds are refused (rule = spin)',
  (select r->>'status' = 'changed' and r->>'rule' = 'spin' from l11a), (select r::text from l11a));
select pg_temp.check('the same loan with the old odds (+3): 15 -> 18, not cut to the month''s budget rules',
  (select r->>'status' = 'applied' from l11b) and pg_temp.cs(3101) = 18 and (select kind = 'spin' and drawn = 3 from public.limit_boost_spins where loan_id = pg_temp.l(3101)),
  (select r::text from l11b));
create temp table l11c as select pg_temp.ap(31011, 'full', 18, null, null, (select d8 from t)) as r;
select pg_temp.check('their next loan, funded after the switch (tier 2): that old +3 used the whole month of 3, the held loan adds nothing (18 stays 18)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l11c) and pg_temp.cs(3101) = 18, (select r::text from l11c));
select pg_temp.mk(3102, 'under_200'); select pg_temp.loan(3102, 3102, (select before_switch from t));
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3102));
create temp table l11d as select pg_temp.ap(3102, 'spin', 15, null, 9, timestamptz '2026-12-06 10:00+08') as r;
select pg_temp.check('old odds: a draw above +5 is cut to +5, and the Shark bonus is on top as before (15 -> 21)',
  pg_temp.cs(3102) = 21 and (select drawn = 5 and bonus = 1 from public.limit_boost_spins where loan_id = pg_temp.l(3102)), (select r::text from l11d));
select pg_temp.mk(3103, '20_25k'); select pg_temp.loan(3103, 3103, (select before_switch from t));
create temp table l11e as select pg_temp.ap(3103, 'spin', 15, null, 3, timestamptz '2026-12-06 10:00+08') as r;
select pg_temp.check('loan funded before the switch by a +$10 borrower: a spin is refused (rule = step)',
  (select r->>'status' = 'changed' and r->>'rule' = 'step' from l11e), (select r::text from l11e));
select pg_temp.mk(3104, 'under_200'); select pg_temp.loan(3104, 3104, timestamptz '2026-11-27 12:00+07');
create temp table l11f as select pg_temp.ap(3104, 'spin', 15, null, 3, timestamptz '2026-12-15 10:00+08') as r;
create temp table l11g as select pg_temp.ap(3104, 'step', 15, 25, null, timestamptz '2026-12-15 10:00+08') as r;
select pg_temp.check('loan funded 2026-11-27 (rule = step) by a tier 2 borrower, repaid AFTER the switch: the +$10 step is cut to tier 2''s +$1 per event (15 -> 16)',
  (select r->>'rule' = 'step' from l11f) and pg_temp.cs(3104) = 16 and pg_temp.mark(3104) = 'step', (select r::text from l11g));
select pg_temp.mk(3105, 'under_200', 15, 'approved', '2026-09-15+07');   -- joined in September: Track A, not legacy
select pg_temp.loan(3105, 3105, (select before_switch from t)); select pg_temp.loan(31051, 3105, (select f from t));
create temp table l11h as select pg_temp.ap(3105, 'spin', 15, null, 3, timestamptz '2026-12-20 10:00+08') as r;
create temp table l11i as select pg_temp.ap(31051, 'early', 15, null, 1, timestamptz '2026-12-20 10:00+08') as r;
select pg_temp.check('September joiner (Track A) with a low answer: a loan from before the switch is a step loan, as today',
  (select r->>'status' = 'changed' and r->>'rule' = 'step' from l11h), (select r::text from l11h));
select pg_temp.check('September joiner with a low answer: a loan funded after the switch goes by the tier (a spin, +1)',
  (select r->>'status' = 'applied' from l11i) and pg_temp.cs(3105) = 16, (select r::text from l11i));

-- L12. paused / not approved / changed are decided by the database, under the lock
select pg_temp.mk(3111, '10_15k'); select pg_temp.loan(3111, 3111, (select f from t));
update public.users set credit_progression_paused = true where id = pg_temp.u(3111);
create temp table l12a as select pg_temp.ap(3111, 'early', 15, null, 1, (select d8 from t)) as r;
select pg_temp.check('growth paused: status paused, nothing written (no marker, no spin row, limit 15)',
  (select r->>'status' = 'paused' from l12a) and pg_temp.marks(3111) = 0 and pg_temp.spins(3111) = 0 and pg_temp.cs(3111) = 15, (select r::text from l12a));
update public.users set credit_progression_paused = false where id = pg_temp.u(3111);
create temp table l12b as select pg_temp.ap(3111, 'early', 15, null, 1, (select d8 from t)) as r;
select pg_temp.check('unpaused and run again: it grows now (15 -> 16), once', (select r->>'status' = 'applied' from l12b) and pg_temp.cs(3111) = 16 and pg_temp.marks(3111) = 1);
update public.users set credit_progression_paused = true where id = pg_temp.u(3111);
create temp table l12c as select pg_temp.ap(3111, 'early', 16, null, 2, (select d8 from t)) as r;
select pg_temp.check('a loan that already grew, run again while growth is paused: answers "already" (15 -> 16), not "paused"',
  (select r->>'status' = 'already' and (r->>'from_limit')::numeric = 15 and (r->>'to_limit')::numeric = 16 from l12c) and pg_temp.cs(3111) = 16, (select r::text from l12c));
select pg_temp.check('loan_progression_done: null before, the saved numbers after',
  public.loan_progression_done(pg_temp.l(3092)) is null
  and (select d->>'status' = 'already' and (d->>'to_limit')::numeric = 16 and (d->>'spin')::boolean from (select public.loan_progression_done(pg_temp.l(3111)) d) x)
  and (select d->>'kind' = 'step' and not (d->>'spin')::boolean from (select public.loan_progression_done(pg_temp.l(3083)) d) x)
  and (select d->>'kind' = 'none' from (select public.loan_progression_done(pg_temp.l(3082)) d) x));
select pg_temp.tier(3112, 4, 15, 'rejected'); select pg_temp.loan(3112, 3112, (select f from t));
create temp table l12d as select pg_temp.ap(3112, 'full', 15, null, null, (select d8 from t)) as r;
select pg_temp.check('not approved, a held loan (the step): status not_approved, nothing written',
  (select r->>'status' = 'not_approved' and r->>'access' = 'rejected' from l12d) and pg_temp.marks(3112) = 0 and pg_temp.cs(3112) = 15, (select r::text from l12d));
select pg_temp.mk(3113, '10_15k', 15, 'rejected'); select pg_temp.loan(3113, 3113, (select f from t));
create temp table l12e as select pg_temp.ap(3113, 'early', 15, null, 1, (select d8 from t)) as r;
select pg_temp.check('not approved, an early repayment (the spin): not drawn at all: status not_approved, a hold recorded, no spin row, no marker, no notch',
  (select r->>'status' = 'not_approved' from l12e) and pg_temp.cs(3113) = 15 and pg_temp.spins(3113) = 0 and pg_temp.marks(3113) = 0
  and exists (select 1 from public.loan_growth_holds where loan_id = pg_temp.l(3113) and reason = 'not_approved' and resolved_at is null), (select r::text from l12e));
update public.users set loan_access_status = 'approved' where id = pg_temp.u(3113);
create temp table l12e2 as select pg_temp.ap(3113, 'early', 15, null, 1, (select d8 from t)) as r;
select pg_temp.check('approved again and re-run: the spin is drawn now (15 -> 16), once, and the hold is closed',
  (select r->>'status' = 'applied' from l12e2) and pg_temp.cs(3113) = 16 and pg_temp.marks(3113) = 1
  and exists (select 1 from public.loan_growth_holds where loan_id = pg_temp.l(3113) and resolved_at is not null), (select r::text from l12e2));
select pg_temp.mk(3114, '10_15k'); select pg_temp.loan(3114, 3114, (select f from t));
create temp table l12f as select pg_temp.ap(3114, 'early', 20, null, 1, (select d8 from t)) as r;
select pg_temp.check('the limit is not what the caller thought (20 vs 15): changed, nothing written',
  (select r->>'status' = 'changed' and (r->>'cs')::numeric = 15 and not (r ? 'reason') from l12f) and pg_temp.marks(3114) = 0, (select r::text from l12f));
-- the ceiling is the database's own: there is no ceiling argument to get wrong
select pg_temp.mk(3115, '200_400', 35); select pg_temp.loan(3115, 3115, (select f from t), 35);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(3115), 40, 'g4');
create temp table l12g as select pg_temp.ap(3115, 'full', 35, null, null, (select d8 from t)) as r;
select pg_temp.check('the ceiling is read inside the function: tier 4''s +10 stops at the team''s 40', pg_temp.cs(3115) = 40, (select r::text from l12g));
select pg_temp.check('apply_loan_progression takes no ceiling: 5 arguments, service role only; the 7-argument version is gone',
  (select count(*) = 1 and max(pronargs) = 5 from pg_proc where proname = 'apply_loan_progression')
  and has_function_privilege('service_role', 'public.apply_loan_progression(uuid, text, numeric, numeric, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'public.apply_loan_progression(uuid, text, numeric, numeric, numeric)', 'execute')
  and not has_function_privilege('anon', 'public.apply_loan_progression(uuid, text, numeric, numeric, numeric)', 'execute')
  and has_function_privilege('service_role', 'public.loan_progression_done(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.loan_progression_done(uuid)', 'execute'));

-- L13. skips and bad input
select pg_temp.mk(3121, '20_25k');
insert into public.loans (id, borrower_user_id, loan_amount, loan_status) values (pg_temp.l(3121), pg_temp.u(3121), 15, 'Lent');   -- no funding time
select pg_temp.loan(31211, 3121, (select f from t)); update public.loans set refunded_at = now() where id = pg_temp.l(31211);
select pg_temp.loan(31212, 3121, (select before_switch from t));   -- funded before the switch: the step rule
create temp table l13 as select n, pg_temp.ap(n, 'step', 15, 25, null, (select d8 from t)) as r from (values (3121), (31211), (999999)) v(n);
select pg_temp.check('a loan with no funding time: skip, nothing written', (select r->>'status' = 'skip' and r->>'reason' = 'no_funding_time' from l13 where n = 3121) and pg_temp.marks(3121) = 0);
select pg_temp.check('a refunded loan: skip, nothing written', (select r->>'status' = 'skip' from l13 where n = 31211) and pg_temp.marks(31211) = 0);
select pg_temp.check('a loan that does not exist: skip', (select r->>'status' = 'skip' from l13 where n = 999999));
create temp table bad (name text, failed boolean);
do $$
declare r record;
begin
  for r in select * from (values ('a step of more than $20', 'step', 15, 36, null::numeric), ('a step of more than $10 for a borrower who is not legacy', 'step', 15, 26, null),
                                 ('a step without its target', 'step', 15, null, null),
                                 ('a first-rules spin without a draw', 'spin', 15, null, null), ('a first-rules draw of zero', 'spin', 15, null, 0),
                                 ('a kind nobody knows', 'boost', 15, 25, 1)) v(name, kind, cs, step, drawn)
  loop
    begin
      update public.loans set repayment_status = 'Paid', repaid_at = timestamptz '2026-12-14 10:00+08', due_date = timestamptz '2026-12-14 10:00+08' where id = pg_temp.l(31212);
      perform app_private.apply_loan_progression_at(pg_temp.l(31212), r.kind, r.cs, r.step, r.drawn, timestamptz '2026-12-14 10:00+08');
      insert into bad values (r.name, false);
    exception when others then insert into bad values (r.name, true);
    end;
  end loop;
end $$;
select pg_temp.check('bad input is an error, not a guess: ' || name, failed and pg_temp.marks(31212) = 0 and pg_temp.cs(3121) = 15) from bad;

-- L14. the floor and the default, inside the function
select pg_temp.mk(3131, '10_15k', null); select pg_temp.loan(3131, 3131, (select f from t));
create temp table l14a as select pg_temp.ap(3131, 'early', 15, null, 1, (select d8 from t)) as r;
select pg_temp.check('no limit saved: counted as 15 (15 -> 16)', pg_temp.cs(3131) = 16 and (select from_limit = 15 from public.limit_boost_spins where loan_id = pg_temp.l(3131)), (select r::text from l14a));
select pg_temp.mk(3132, '10_14k', 5); select pg_temp.loan(3132, 3132, (select f from t), 10);
create temp table l14b as select pg_temp.ap(3132, 'early', 5, null, 1, (select d8 from t)) as r;
select pg_temp.check('a limit under 10 reads as 10 (10 -> 11), like the app',
  pg_temp.cs(3132) = 11 and (select from_limit = 10 from public.limit_boost_spins where loan_id = pg_temp.l(3132)), (select r::text from l14b));
select pg_temp.check('limit at request: saved as 10 for a $10 borrower, 15 for none, never under 10',
  (select limit_when_requested = 10 from public.loans where id = pg_temp.l(3011))
  and (select limit_when_requested = 15 from public.loans where id = pg_temp.l(3131))
  and (select limit_when_requested = 10 from public.loans where id = pg_temp.l(3132)));

-- L15. all or nothing: an error after the rows are written leaves nothing behind
select pg_temp.mk(3141, '10_15k'); select pg_temp.loan(3141, 3141, (select f from t));
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3141));
create or replace function pg_temp.boom() returns trigger language plpgsql as $$
begin if new.id = pg_temp.u(3141) and new.cs = 16 then raise exception 'test: limit write fails'; end if; return new; end $$;
create trigger test_boom before update on public.users for each row execute function pg_temp.boom();
create temp table l15 (failed boolean);
do $$ begin
  perform pg_temp.ap(3141, 'early', 15, null, 1, timestamptz '2026-12-18 10:00+08');
  insert into l15 values (false);
exception when others then insert into l15 values (true);
end $$;
drop trigger test_boom on public.users;
select pg_temp.check('an error inside: no marker, no spin row, the saved bonus and the limit as they were',
  (select failed from l15) and pg_temp.marks(3141) = 0 and pg_temp.spins(3141) = 0 and pg_temp.cs(3141) = 15 and pg_temp.banked(3141));
create temp table l15b as select pg_temp.ap(3141, 'early', 15, null, 1, (select d8 from t)) as r;
create temp table l15c as select pg_temp.ap(3141, 'early', 16, null, 2, (select d8 from t)) as r;
select pg_temp.check('then a retry works once (15 -> 16), and a further call is "already"',
  pg_temp.cs(3141) = 16 and (select r->>'status' = 'already' from l15c) and pg_temp.spins(3141) = 1 and pg_temp.marks(3141) = 1, (select r::text from l15c));

-- L16. a tier that changes between loans: each loan goes by the tier at its own repayment
select pg_temp.tier(3151, 2); select pg_temp.loan(3151, 3151, (select f from t)); select pg_temp.loan(31511, 3151, (select f from t) + interval '6 days', 16);
create temp table l16a as select pg_temp.ap(3151, 'early', 15, null, 1, (select d8 from t)) as r;
update public.users set monthly_income = '20_25k' where id = pg_temp.u(3151);
select pg_temp.screening(3151, pg_temp.slip(22000));                                    -- now tier 4, with proof
create temp table l16c as select pg_temp.ap(31511, 'full', 16, null, null, (select d8 from t) + interval '20 days') as r;
select pg_temp.check('tier 2 then tier 4: the second loan takes tier 4''s step, less the +1 already used this month (16 -> 25)',
  pg_temp.c(3151)->>'group' = 'g4' and pg_temp.cs(3151) = 25 and pg_temp.mark(31511) = 'step', (select r::text from l16c));
select pg_temp.tier(3152, 4); select pg_temp.loan(3152, 3152, (select f from t)); select pg_temp.loan(31521, 3152, (select f from t) + interval '6 days', 25);
create temp table l16d as select pg_temp.ap(3152, 'full', 15, null, null, (select d8 from t)) as r;
update public.users set monthly_income = 'under_10k' where id = pg_temp.u(3152);        -- now says under 10,000: tier 1
create temp table l16e as select pg_temp.ap(31521, 'full', 25, null, null, (select d8 from t) + interval '20 days') as r;
select pg_temp.check('tier 4 (15 -> 25) then tier 1: the limit stays 25 (never cut), nothing more is earned',
  (select r->>'status' = 'none' and r->>'reason' = 'tier1' from l16e) and pg_temp.cs(3152) = 25, (select r::text from l16e));

-- ════ M. opening waiting spins: the month is checked again, stuck spins are flagged once ═════════════════
create temp table tu as select timestamptz '2026-12-20 10:00:00+08' as u1;
create or replace function pg_temp.wait_row(n int, p int, p_drawn numeric, p_bonus numeric, p_from numeric, p_at timestamptz, p_kind text) returns void language sql as $$
  insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(p), pg_temp.l(n), p_drawn, p_bonus, p_from, p_from + p_drawn + p_bonus, p_at, null, true, p_kind) $$;
-- u4001 (tier 3: 5 a month, largest prize +2): two waiting rows (+2 and +3); an old +1 bonus sits on the first one
select pg_temp.tier(4001, 3); select pg_temp.loan(40011, 4001, (select f from t)); select pg_temp.loan(40012, 4001, (select f from t));
select pg_temp.wait_row(40011, 4001, 2, 0, 15, (select u1 from tu), 'early');
select pg_temp.wait_row(40012, 4001, 3, 0, 15, (select u1 from tu) + interval '72 hours', 'early');
update public.limit_boost_spins set bonus = 1 where loan_id = pg_temp.l(40011);       -- what chomp_level_reward does
-- u4002: +5 opened 29 days before; a row saved meanwhile must not open on top of it
select pg_temp.mk(4002, '10_15k', 20); select pg_temp.loan(4002, 4002, (select f from t), 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(4002), null, 5, 0, 15, 20, (select u1 from tu) - interval '29 days', (select u1 from tu) - interval '29 days', false, 'full');
select pg_temp.wait_row(4002, 4002, 2, 0, 20, (select u1 from tu), 'early');
-- u4003: a tier-rule row whose borrower has since become tier 1 (says under 10,000): nothing is added
select pg_temp.mk(4003, 'under_10k', 20); select pg_temp.loan(4003, 4003, (select f from t), 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(4003), null, 5, 0, 15, 20, (select u1 from tu) - interval '20 days', (select u1 from tu) - interval '20 days', false, 'full');
select pg_temp.wait_row(4003, 4003, 2, 0, 20, (select u1 from tu), 'early');
-- u4004: a first-rules spin (kind null) of a g2 borrower who already had +5 this month: opened by its own rules
select pg_temp.mk(4004, 'under_200', 20); select pg_temp.loan(4004, 4004, (select before_switch from t), 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(4004), null, 5, 0, 15, 20, (select u1 from tu) - interval '20 days', (select u1 from tu) - interval '20 days', false, 'full');
select pg_temp.wait_row(4004, 4004, 3, 1, 20, (select u1 from tu), null);
-- u4005 paused, u4006 not approved: stuck
select pg_temp.mk(4005, '10_15k'); select pg_temp.loan(4005, 4005, (select f from t));
update public.users set credit_progression_paused = true where id = pg_temp.u(4005);
select pg_temp.wait_row(4005, 4005, 1, 0, 15, (select u1 from tu), 'early');
select pg_temp.mk(4006, '10_15k', 15, 'rejected'); select pg_temp.loan(4006, 4006, (select f from t));
select pg_temp.wait_row(4006, 4006, 1, 0, 15, (select u1 from tu), 'early');
-- u4007: no limit saved; u4008: g1 at 10; u4009: refunded loan
select pg_temp.mk(4007, 'under_200', null); select pg_temp.loan(4007, 4007, (select before_switch from t));
select pg_temp.wait_row(4007, 4007, 3, 0, 15, (select u1 from tu), 'spin');
select pg_temp.mk(4008, '10_14k', 10); select pg_temp.loan(4008, 4008, (select f from t), 10);
select pg_temp.wait_row(4008, 4008, 1, 0, 10, (select u1 from tu), 'early');
select pg_temp.mk(4009, '10_15k'); select pg_temp.loan(4009, 4009, (select f from t)); update public.loans set refunded_at = now() where id = pg_temp.l(4009);
select pg_temp.wait_row(4009, 4009, 1, 0, 15, (select u1 from tu), 'early');
-- u4010: a third stuck spin (not approved)
select pg_temp.mk(4010, '10_15k', 15, 'rejected'); select pg_temp.loan(4010, 4010, (select f from t));
select pg_temp.wait_row(4010, 4010, 1, 0, 15, (select u1 from tu), 'early');
delete from public.test_http;
create temp table m1 as select app_private.unlock_limit_spins_at((select u1 from tu)) as done;
select pg_temp.check('unlock: a won +2 spin with an old +1 bonus on it opens as +2, the tier''s largest prize (15 -> 17)',
  pg_temp.cs(4001) = 17 and (select from_limit = 15 and to_limit = 17 and applied_at = (select u1 from tu) from public.limit_boost_spins where loan_id = pg_temp.l(40011)));
select pg_temp.check('unlock: their second spin is not due yet and waits', (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(40012)));
select pg_temp.check('unlock: the month was used up 29 days ago: the waiting spin is closed with no raise (20 stays 20), no wheel',
  pg_temp.cs(4002) = 20 and (select applied_at is not null and to_limit = 20 and from_limit = 20 and seen_at is not null from public.limit_boost_spins where loan_id = pg_temp.l(4002)));
select pg_temp.check('unlock: borrower now tier 1: the waiting spin is closed with no raise (20 stays 20)', pg_temp.cs(4003) = 20
  and (select applied_at is not null and to_limit = from_limit from public.limit_boost_spins where loan_id = pg_temp.l(4003)));
select pg_temp.check('unlock: a first-rules spin (+3 and Shark +1) of a g2 borrower who had +5 twenty days ago is NOT opened on top of it: it stays waiting, untouched, unmarked',
  pg_temp.cs(4004) = 20 and (select applied_at is null and held_since is null and drawn = 3 and bonus = 1 from public.limit_boost_spins where loan_id = pg_temp.l(4004)));
select pg_temp.check('unlock: no limit saved counts as 15, and a first-rules +3 opening after the switch for a tier 2 borrower is cut to +1 (15 -> 16); tier 2 from 10 -> 11', pg_temp.cs(4007) = 16 and pg_temp.cs(4008) = 11);
select pg_temp.check('unlock: a refunded loan''s spin is closed with no raise', pg_temp.cs(4009) = 15
  and (select applied_at is not null and to_limit = from_limit from public.limit_boost_spins where loan_id = pg_temp.l(4009)));
select pg_temp.check('unlock: paused / not approved stay waiting, and are marked with when and why',
  pg_temp.cs(4005) = 15 and pg_temp.cs(4006) = 15
  and (select applied_at is null and held_since = (select u1 from tu) and held_reason = 'paused' from public.limit_boost_spins where loan_id = pg_temp.l(4005))
  and (select applied_at is null and held_since = (select u1 from tu) and held_reason = 'not_approved' from public.limit_boost_spins where loan_id = pg_temp.l(4006)));
select pg_temp.check('unlock: the team is told in ONE message about every stuck spin (the three here)',
  (select count(*) = 1 from public.test_http where body->>'action' = 'spin_held')
  and (select url = 'http://test/functions/v1/admin-messenger' and jsonb_array_length(body->'items') = 3
         and body->'items' @> jsonb_build_array(jsonb_build_object('userId', pg_temp.u(4005), 'loanId', pg_temp.l(4005), 'reason', 'paused'))
         and body->'items' @> jsonb_build_array(jsonb_build_object('userId', pg_temp.u(4006), 'reason', 'not_approved'))
         and body->'items' @> jsonb_build_array(jsonb_build_object('userId', pg_temp.u(4010), 'reason', 'not_approved'))
       from public.test_http where body->>'action' = 'spin_held')
  and (select held_alert_tried_at = (select u1 from tu) and held_alerted_at is null from public.limit_boost_spins where loan_id = pg_temp.l(4005)),
  (select jsonb_agg(body)::text from public.test_http where body->>'action' = 'spin_held'));
create temp table m2 (done integer);
insert into m2 select app_private.unlock_limit_spins_at((select u1 from tu) + interval '10 minutes');
select pg_temp.check('unlock: an alert that is not confirmed is NOT sent again within the hour',
  (select count(*) = 1 from public.test_http where body->>'action' = 'spin_held'));
insert into m2 select app_private.unlock_limit_spins_at((select u1 from tu) + interval '61 minutes');
select pg_temp.check('unlock: an hour later the unconfirmed alert is tried again (one message, the same three spins)',
  (select count(*) = 2 from public.test_http where body->>'action' = 'spin_held')
  and (select jsonb_array_length(body->'items') = 3 from public.test_http where body->>'action' = 'spin_held' order by id desc limit 1));
-- admin-messenger confirms two of the three (Discord accepted the message)
create temp table m2c as select public.mark_spins_alerted(array(select id from public.limit_boost_spins where loan_id in (pg_temp.l(4005), pg_temp.l(4006)))) as n;
insert into m2 select app_private.unlock_limit_spins_at((select u1 from tu) + interval '1 day');
select pg_temp.check('unlock: confirmed spins are never alerted again; the unconfirmed one is; the first mark is kept',
  (select n = 2 from m2c) and (select count(*) = 3 from public.test_http where body->>'action' = 'spin_held')
  and (select jsonb_array_length(body->'items') = 1 and body->'items'->0->>'userId' = pg_temp.u(4010)::text from public.test_http where body->>'action' = 'spin_held' order by id desc limit 1)
  and (select held_since = (select u1 from tu) and held_alerted_at is not null from public.limit_boost_spins where loan_id = pg_temp.l(4005)));
set role authenticated;
select pg_temp.as_user(pg_temp.u(99));
create temp table held as select public.admin_held_spins() as r;
select pg_temp.as_user(pg_temp.u(4005));
create temp table held_no (failed boolean);
grant all on held_no to authenticated;
do $$ begin perform public.admin_held_spins(); insert into held_no values (false);
exception when insufficient_privilege then insert into held_no values (true); end $$;
reset role;
select pg_temp.check('admin_held_spins: lists the two stuck spins with the reason; refuses a borrower',
  (select (select count(*) from jsonb_array_elements(r) e where e->>'user_id' in (pg_temp.u(4005)::text, pg_temp.u(4006)::text)) = 2 and r @> jsonb_build_array(jsonb_build_object('user_id', pg_temp.u(4005), 'reason', 'paused'))
     and r @> jsonb_build_array(jsonb_build_object('user_id', pg_temp.u(4006), 'reason', 'not_approved')) from held)
  and (select failed from held_no), (select r::text from held));
update public.users set credit_progression_paused = false where id = pg_temp.u(4005);
create temp table m3 as select app_private.unlock_limit_spins_at((select u1 from tu) + interval '2 days') as done;
select pg_temp.check('unpaused: the stuck spin opens (15 -> 16) and its mark is cleared',
  pg_temp.cs(4005) = 16 and (select applied_at is not null and held_since is null and held_reason is null from public.limit_boost_spins where loan_id = pg_temp.l(4005)));
create temp table m4 as select app_private.unlock_limit_spins_at((select u1 from tu) + interval '72 hours') as done;
select pg_temp.check('unlock: the second spin, 72 hours later: +2 of its +3 (17 -> 19), the tier''s largest prize. Never more than $5 in the month',
  pg_temp.cs(4001) = 19 and (select from_limit = 17 and to_limit = 19 from public.limit_boost_spins where loan_id = pg_temp.l(40012)));
select pg_temp.check('unlock: outside 08:00-21:00 Manila nothing opens', app_private.unlock_limit_spins_at(timestamptz '2026-12-25 23:00:00+08') = 0);
select pg_temp.check('unlock: the cron entry point is unchanged (no arguments, returns a count)', app_private.unlock_limit_spins() >= 0);

-- ════ N. "your limit stays" ═════════════════════════════════════════════════════════════════════════════
-- Loans a few days old relative to today (the card only looks 30 days back). recent = a loan funded on the
-- five-group rules; this needs today to be after the switch, so before 2026-12-10 these loans are dated in
-- the near future instead (the function only compares them with each other and with "30 days ago").
create temp table tn as select greatest(now() - interval '2 days', app_private.ladder5_from() + interval '1 hour') as f5;
create or replace function pg_temp.paid_loan(n int, p int, p_funded timestamptz, p_paid_after interval, p_amount numeric) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, credit_limit_at_repayment, repayment_status, funded_at, repaid_at, due_date)
  values (pg_temp.l(n), pg_temp.u(p), p_amount, 'Lent', p_amount, 'Paid', p_funded, p_funded + p_paid_after, p_funded + interval '30 days') $$;
select pg_temp.mk(5001, '10_15k'); select pg_temp.paid_loan(5001, 5001, (select f5 from tn), interval '1 hour', 15);          -- budget, new loan, day 1
select pg_temp.mk(5002, '20_25k'); select pg_temp.paid_loan(5002, 5002, (select f5 from tn), interval '1 hour', 15);          -- step, new loan, day 1
select pg_temp.mk(5003, '20_25k'); select pg_temp.paid_loan(5003, 5003, (select f5 from tn), interval '20 days', 15);         -- step, second half
select pg_temp.mk(5004, 'under_200'); select pg_temp.paid_loan(5004, 5004, timestamptz '2026-11-30 10:00+08', interval '1 hour', 15);   -- first spin ladder loan
select pg_temp.mk(5005, 'under_200'); select pg_temp.paid_loan(5005, 5005, timestamptz '2026-11-27 12:00+07', interval '1 day', 15);    -- before the first spin ladder
select pg_temp.mk(5006, 'under_200', 15, 'approved', '2026-09-15+07'); select pg_temp.paid_loan(5006, 5006, timestamptz '2026-11-30 10:00+08', interval '1 hour', 15);  -- Track A
select pg_temp.mk(5007, '20_25k'); select pg_temp.paid_loan(5007, 5007, (select f5 from tn), interval '1 hour', 15);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(5007), 15.9, 'g4');             -- an older fractional team number
select pg_temp.mk(5008, 'under_10k', 10); select pg_temp.paid_loan(5008, 5008, (select f5 from tn), interval '1 hour', 10);   -- g1 at $10
select pg_temp.mk(5009, '20_25k', null); select pg_temp.paid_loan(5009, 5009, (select f5 from tn), interval '1 hour', 15);    -- no limit saved
select pg_temp.mk(5010, '10_14k'); select pg_temp.paid_loan(5010, 5010, (select f5 from tn), interval '8 days', 15);          -- tier rule, day 8: it got a spin
select pg_temp.mk(5011, '10_14k'); select pg_temp.paid_loan(5011, 5011, (select f5 from tn), interval '7 days' - interval '1 minute', 15);
create temp table notices (n int, v jsonb);
grant all on notices to authenticated;
set role authenticated;
do $$
declare n int;
begin
  for n in 5001..5011 loop
    perform set_config('request.jwt.claim.sub', ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0')), false);
    insert into notices values (n, public.my_limit_notice());
  end loop;
end $$;
reset role;
create temp table old_ok as select now() <= timestamptz '2026-12-26 00:00+07' as fresh;
select pg_temp.check('limit notice: tier-rule borrower, new loan repaid on day 1 (under 7 days: it earned nothing) -> the card shows',
  (select (v->>'show')::boolean from notices where n = 5001), (select v::text from notices where n = 5001));
select pg_temp.check('limit notice: tier-rule borrower, repaid on day 8 (it got a spin) -> no card; one minute under 7 days -> the card shows',
  (select not (v->>'show')::boolean from notices where n = 5010) and (select (v->>'show')::boolean from notices where n = 5011), (select v::text from notices where n = 5010));
select pg_temp.check('limit notice: another tier-rule borrower, new loan repaid on day 1 -> the card shows',
  (select (v->>'show')::boolean and (v->>'limit')::numeric = 15 from notices where n = 5002), (select v::text from notices where n = 5002));
select pg_temp.check('limit notice: tier-rule borrower, repaid in the second half -> no card',
  (select not (v->>'show')::boolean from notices where n = 5003), (select v::text from notices where n = 5003));
select pg_temp.check('limit notice: first-spin-ladder loan (2026-11-30) repaid on day 1 -> no card' || case when (select fresh from old_ok) then '' else ' (skipped: older than 30 days)' end,
  not (select fresh from old_ok) or (select not (v->>'show')::boolean from notices where n = 5004), (select v::text from notices where n = 5004));
select pg_temp.check('limit notice: low answer, loan from before the first spin ladder repaid early -> the card shows' || case when (select fresh from old_ok) then '' else ' (skipped: older than 30 days)' end,
  not (select fresh from old_ok) or (select (v->>'show')::boolean from notices where n = 5005), (select v::text from notices where n = 5005));
select pg_temp.check('limit notice: September joiner (Track A), low answer, 2026-11-30 loan repaid on day 1 -> the card shows (step rule then)' || case when (select fresh from old_ok) then '' else ' (skipped: older than 30 days)' end,
  not (select fresh from old_ok) or (select (v->>'show')::boolean from notices where n = 5006), (select v::text from notices where n = 5006));
select pg_temp.check('limit notice: team number 15.9 is 15 whole dollars: at the ceiling already, no card',
  (select not (v->>'show')::boolean from notices where n = 5007), (select v::text from notices where n = 5007));
select pg_temp.check('limit notice: tier 1 at $10 reads its limit as 10 (and has no card: nothing could have grown)',
  (select not (v->>'show')::boolean and (v->>'limit')::numeric = 10 from notices where n = 5008), (select v::text from notices where n = 5008));
select pg_temp.check('limit notice: no limit saved reads as 15',
  (select (v->>'limit')::numeric = 15 and (v->>'show')::boolean from notices where n = 5009), (select v::text from notices where n = 5009));
set role authenticated;
select pg_temp.as_user(null);
insert into results select 'limit notice: signed out -> show false (and late false)', public.my_limit_notice() = jsonb_build_object('show', false, 'late', false), public.my_limit_notice()::text;
reset role;
-- S5: the new notice "paid late, so the limit did not grow this time". Loans dated relative to today (the
-- notice looks 30 days back): funded 45 days ago for 30 days, repaid 5 days ago = 10 days late.
select pg_temp.tier(5021, 3); select pg_temp.paid_loan(5021, 5021, now() - interval '45 days', interval '40 days', 15);            -- tier 3, late
select pg_temp.tier(5022, 3); select pg_temp.paid_loan(5022, 5022, now() - interval '45 days', interval '20 days', 15);            -- tier 3, on time
select pg_temp.mk(5023, '10_14k', 15, 'approved', '2026-08-15+07'); select pg_temp.paid_loan(5023, 5023, now() - interval '45 days', interval '40 days', 15);  -- legacy joiner, late
select pg_temp.tier(5024, 1); select pg_temp.paid_loan(5024, 5024, now() - interval '45 days', interval '40 days', 15);            -- tier 1, late
select pg_temp.tier(5025, 3, 20); select pg_temp.paid_loan(5025, 5025, now() - interval '45 days', interval '40 days', 15);        -- late, but the limit has grown since (15 -> 20)
select pg_temp.tier(5026, 3, 35); select pg_temp.paid_loan(5026, 5026, now() - interval '45 days', interval '40 days', 35);        -- late, at the ceiling already
select pg_temp.tier(5027, 3); select pg_temp.paid_loan(5027, 5027, now() - interval '45 days', interval '40 days', 10);            -- late, but a loan smaller than the limit
update public.loans set credit_limit_at_repayment = 15 where id = pg_temp.l(5027);
select pg_temp.tier(5028, 3); select pg_temp.paid_loan(5028, 5028, now() - interval '90 days', interval '50 days', 15);            -- late, but repaid 40 days ago
select pg_temp.tier(5029, 3); select pg_temp.paid_loan(5029, 5029, now() - interval '45 days', interval '40 days', 15);
update public.loans set refunded_at = now() where id = pg_temp.l(5029);                                                            -- late, refunded
-- D1: Indonesia (users.market = 'ID'), joined October 2026, the same late full-limit loan: no "paid late" notice
select pg_temp.mk(5030, null, 15, 'approved', '2026-10-15+07'); update public.users set market = 'ID' where id = pg_temp.u(5030);
select pg_temp.paid_loan(5030, 5030, now() - interval '45 days', interval '40 days', 15);
set role authenticated;
do $$
declare n int;
begin
  for n in 5021..5030 loop
    perform set_config('request.jwt.claim.sub', ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0')), false);
    insert into notices values (n, public.my_limit_notice());
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
reset role;
select pg_temp.check('S5 notice: a full-limit loan repaid 10 days late in the last 30 days, limit not grown since and below the ceiling -> "late": true with when it was repaid; the old card ("show") is NOT switched on by it; exactly these five keys',
  (select (v->>'late')::boolean and not (v->>'show')::boolean and (v->>'limit')::numeric = 15 and v->>'since' is null
          and (v->>'late_since')::timestamptz = (select repaid_at from public.loans where id = pg_temp.l(5021))
          and (select array_agg(k order by k) from jsonb_object_keys(v) k) = array['late', 'late_since', 'limit', 'show', 'since'] from notices where n = 5021),
  (select v::text from notices where n = 5021));
select pg_temp.check('S5 notice: not for a loan paid on time, a legacy joiner (late does not block them), tier 1, a limit that has grown since, a limit at its ceiling, a loan smaller than the limit, a repayment over 30 days ago, a refunded loan',
  (select count(*) = 8 and bool_and(not (v->>'late')::boolean and v->>'late_since' is null) from notices where n between 5022 and 5029),
  (select string_agg(n || ': ' || v::text, ' | ' order by n) from notices where n between 5022 and 5029 and (v->>'late')::boolean));
select pg_temp.check('D1 notice: an INDONESIAN borrower who joined in October 2026 and repaid a full-limit loan 10 days late is NOT told "paid late" (late false, no late_since): lateness does not block their step',
  (select not (v->>'late')::boolean and v->>'late_since' is null and not (v->>'show')::boolean and (v->>'limit')::numeric = 15 from notices where n = 5030)
  and (select (app_private.limit_ceiling(pg_temp.u(5030))->>'ceiling')::numeric > 15),
  (select v::text from notices where n = 5030));
select pg_temp.check('S5 notice: the answer carries no tier (and every earlier answer has the two new keys)',
  not exists (select 1 from notices where pg_temp.leaks(v)) and not exists (select 1 from notices where not (v ? 'late')));

-- ════ O. "your limit went up": a rise from $10 is announced ══════════════════════════════════════════════
select pg_temp.mk(6001, 'under_10k', 10);
select pg_temp.mk(6002, 'under_10k', null);
select pg_temp.mk(6003, 'under_10k', 15);
select pg_temp.mk(6004, 'under_10k', 10, 'rejected');
select pg_temp.mk(6005, 'under_10k', 5);
delete from public.test_http;
update public.users set cs = 11 where id = pg_temp.u(6001);
update public.users set cs = 16 where id = pg_temp.u(6002);
update public.users set cs = 10 where id = pg_temp.u(6003);
update public.users set cs = 12 where id = pg_temp.u(6004);
update public.users set cs = 10 where id = pg_temp.u(6005);
select pg_temp.check('limit up: 10 -> 11 is announced, from 10',
  (select count(*) = 1 from public.test_http where body->>'action' = 'limit_up' and body->>'userId' = pg_temp.u(6001)::text and (body->>'from')::numeric = 10 and (body->>'to')::numeric = 11),
  (select jsonb_agg(body)::text from public.test_http));
select pg_temp.check('limit up: none saved -> 16 is announced, from 15',
  (select count(*) = 1 from public.test_http where body->>'userId' = pg_temp.u(6002)::text and (body->>'from')::numeric = 15 and (body->>'to')::numeric = 16));
select pg_temp.check('limit up: 15 -> 10 (the g1 start), a rise for someone not approved, and 5 -> 10 (still the floor) announce nothing',
  not exists (select 1 from public.test_http where body->>'userId' in (pg_temp.u(6003)::text, pg_temp.u(6004)::text, pg_temp.u(6005)::text)));
select pg_temp.check('limit up: the trigger''s condition holds the same floor (10)',
  (select pg_get_triggerdef(t.oid) ~* 'GREATEST\(COALESCE\(old\.cs, 15\), 10\)' from pg_trigger t where t.tgname = 'zz_notify_limit_up'),
  (select pg_get_triggerdef(t.oid) from pg_trigger t where t.tgname = 'zz_notify_limit_up'));

-- ════ P. asking for a loan with a $10 limit (the borrower's own insert) ══════════════════════════════════
select pg_temp.mk(7001, 'under_10k', 10);
select pg_temp.mk(7002, 'under_10k', null);
select pg_temp.mk(7003, 'under_10k', 0);
select pg_temp.mk(7004, 'under_10k', 7);
select pg_temp.mk(7005, '20_25k', 25);
grant select, insert on public.loans to authenticated;
create temp table asks (name text, failed boolean, msg text);
grant all on asks to authenticated;
create or replace function pg_temp.ask(p_name text, p int, p_amount numeric) returns void language plpgsql as $$
begin
  insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(p), p_amount);
  insert into asks values (p_name, false, null);
exception when others then
  insert into asks values (p_name, true, sqlerrm);
end $$;
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select pg_temp.ask('10 asks 15', 7001, 15);
select pg_temp.ask('10 asks 10.01', 7001, 10.01);
select pg_temp.ask('10 asks 10', 7001, 10);
select pg_temp.ask('none asks 16', 7002, 16);
select pg_temp.ask('none asks 15', 7002, 15);
select pg_temp.ask('zero asks 15', 7003, 15);
select pg_temp.ask('7 asks 11', 7004, 11);
select pg_temp.ask('7 asks 10', 7004, 10);
select pg_temp.ask('25 asks 26', 7005, 26);
select pg_temp.ask('25 asks 25', 7005, 25);
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.check('loan request: a $10 limit cannot ask for $15 or $10.01',
  (select failed and msg ~ 'exceeds available credit' from asks where name = '10 asks 15') and (select failed from asks where name = '10 asks 10.01'),
  (select msg from asks where name = '10 asks 15'));
select pg_temp.check('loan request: a $10 limit can ask for $10 (and the borrower''s insert runs the limit-at-request trigger without error)',
  (select not failed from asks where name = '10 asks 10')
  and (select limit_when_requested = 10 from public.loans where borrower_user_id = pg_temp.u(7001)), (select msg from asks where name = '10 asks 10'));
select pg_temp.check('loan request: no limit saved (or zero) still means $15: 16 refused, 15 accepted',
  (select failed from asks where name = 'none asks 16') and (select not failed from asks where name = 'none asks 15') and (select not failed from asks where name = 'zero asks 15'),
  (select string_agg(name || ':' || failed, ' ') from asks));
select pg_temp.check('loan request: a limit under 10 reads as 10: 11 refused, 10 accepted',
  (select failed from asks where name = '7 asks 11') and (select not failed from asks where name = '7 asks 10'));
select pg_temp.check('loan request: higher limits are unchanged (25: 26 refused, 25 accepted)',
  (select failed from asks where name = '25 asks 26') and (select not failed from asks where name = '25 asks 25'));
revoke insert on public.loans from authenticated;

-- ════ Q. lender reporting: which funded loans link to a credit facility ══════════════════════════════════
insert into public.credit_facilities (lender_user_id, start_date) values (pg_temp.u(99), date '2026-09-17');
select pg_temp.mk(8001, 'under_10k', 10);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, lender_user_id, market, is_test) values
  (pg_temp.l(8001), pg_temp.u(8001), 10, 'Lent', '2026-12-10 10:00+08', pg_temp.u(99), null, false),
  (pg_temp.l(8002), pg_temp.u(8001), 9.99, 'Lent', '2026-12-10 10:00+08', pg_temp.u(99), null, false),
  (pg_temp.l(8003), pg_temp.u(8001), 5, 'Lent', '2026-12-10 10:00+08', pg_temp.u(99), 'ID', false),
  (pg_temp.l(8004), pg_temp.u(8001), 15, 'Lent', '2026-12-10 10:00+08', pg_temp.u(99), null, false),
  (pg_temp.l(8005), pg_temp.u(8001), 15, 'Lent', '2026-12-10 10:00+08', pg_temp.u(99), null, true);
select pg_temp.check('credit facility: a $10 loan links now; $9.99 is still skipped as a test; Indonesia $5 and $15 as before; a test loan never',
  (select array_agg(loan_id order by loan_id) from public.credit_facility_loans) = array[pg_temp.l(8001), pg_temp.l(8003), pg_temp.l(8004)],
  (select count(*)::text from public.credit_facility_loans));

-- ════ R. the hardening rules, again, on the final functions ══════════════════════════════════════════════
select pg_temp.check('window: 07:59:59 closed, 08:00 open, the 21:00 run open, 21:01 closed (Manila)',
  not app_private.limit_spin_window_open('2026-12-10 07:59:59+08') and app_private.limit_spin_window_open('2026-12-10 08:00:00+08')
  and app_private.limit_spin_window_open('2026-12-10 21:00:00.250+08') and not app_private.limit_spin_window_open('2026-12-10 21:01:00+08'));
-- spacing: saved unlock time = next_spin_open_at = my_spin_opens_if_paid, for a budget spin too
select pg_temp.mk(9001, '10_15k', 18); select pg_temp.loan(9001, 9001, timestamptz '2026-12-08 10:00+08', 18);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(9001), null, 1, 0, 17, 18, timestamptz '2026-12-14 09:00+08', timestamptz '2026-12-14 09:00+08', true, 'early');
create temp table r1 as select pg_temp.ap(9001, 'early', 18, null, 1, timestamptz '2026-12-15 12:00+08') as r;
set role authenticated;
select pg_temp.as_user(pg_temp.u(9001));
create temp table r1b as select public.my_spin_opens_if_paid(pg_temp.l(9001)) as at, public.my_next_limit_spin() as nxt;
reset role;
select pg_temp.check('spacing: a won tier spin earned 27 hours after their last raise waits until 72 hours after it; the repay page and the countdown agree',
  (select r->>'status' = 'waiting' and (r->>'unlocks_at')::timestamptz = timestamptz '2026-12-17 09:00+08' from r1)
  and (select at = timestamptz '2026-12-17 09:00+08' and (nxt->>'unlocks_at')::timestamptz = timestamptz '2026-12-17 09:00+08' from r1b), (select r::text from r1));
create temp table r2 (step text, cs numeric);
select app_private.unlock_limit_spins_at(timestamptz '2026-12-17 08:59+08');
insert into r2 select 'before', pg_temp.cs(9001);
select app_private.unlock_limit_spins_at(timestamptz '2026-12-17 09:00+08');
insert into r2 select 'at', pg_temp.cs(9001);
select pg_temp.check('spacing: the unlock job leaves it one minute before (18) and opens it at that time (19)',
  (select cs = 18 from r2 where step = 'before') and (select cs = 19 from r2 where step = 'at')
  and (select applied_at = timestamptz '2026-12-17 09:00+08' from public.limit_boost_spins where loan_id = pg_temp.l(9001)), (select string_agg(step || ':' || cs, ' ') from r2));
-- once per loan, for every kind
select pg_temp.check('once per loan: no loan has more than one marker or more than one spin row',
  not exists (select 1 from public.loan_progressions group by loan_id having count(*) > 1)
  and not exists (select 1 from public.limit_boost_spins where loan_id is not null group by loan_id having count(*) > 1));
create temp table snap as select id, cs from public.users;
create temp table again as
  select p.loan_id, app_private.apply_loan_progression_at(p.loan_id, 'full', 15, null, null, timestamptz '2027-06-01 10:00+08') as r from public.loan_progressions p;
select pg_temp.check('once per loan: calling every loan that has its marker again (' || (select count(*) from again) || ' loans) answers "already" and changes no limit',
  (select bool_and(r->>'status' = 'already') from again)
  and not exists (select 1 from public.users u join snap s on s.id = u.id where u.cs is distinct from s.cs));
update public.loans set limit_when_requested = 99 where id = pg_temp.l(3011);
select pg_temp.check('limit at request: an update to 99 is dropped', (select limit_when_requested = 10 from public.loans where id = pg_temp.l(3011)));
-- ════ S. fix round 2026-11-29: the reviewer's scenarios, as regressions ═════════════════════════════════
-- S1. tier 2: a +$10 step earned on a loan funded before the switch, written after it, is cut to tier 2's +$1 per event.
select pg_temp.mk(59001, 'under_200');
select pg_temp.loan(590011, 59001, '2026-11-20 10:00+07');
create temp table s1a as select pg_temp.ap(590011, 'step', 15, 25, null, '2026-12-10 12:00+07') as r;
select pg_temp.loan(590012, 59001, '2026-12-10 13:00+07', 20);
create temp table s1b as select pg_temp.ap(590012, 'full', 16, null, null, '2026-12-26 12:00+07') as r;
select pg_temp.check('S1: an old +$10 step written after the switch for a tier 2 borrower is cut to +$1 (15 -> 16); the held loan 16 days later adds its own +1 (17): 2 of the month''s 3 used',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 16 from s1a) and (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 17 from s1b)
  and pg_temp.cs(59001) = 17 and app_private.spin_budget_used(pg_temp.u(59001), '2026-12-26 13:00+07', null, true) = 2,
  (select r::text from s1a) || (select r::text from s1b));

-- S2. g2: five first-rules spins (+5 and a Shark +1 each) queued before the switch open after it.
select pg_temp.mk(59002, 'under_200');
select pg_temp.loan(590021, 59002, '2026-12-05 09:00+07'); select pg_temp.loan(590022, 59002, '2026-12-05 12:00+07');
select pg_temp.loan(590023, 59002, '2026-12-06 09:00+07'); select pg_temp.loan(590024, 59002, '2026-12-07 09:00+07');
select pg_temp.loan(590025, 59002, '2026-12-07 12:00+07');
create temp table s2 as select n, pg_temp.ap(n, 'spin', 15, null, 5, at) as r from (values
  (590021, timestamptz '2026-12-05 10:00+07'), (590022, '2026-12-05 13:00+07'), (590023, '2026-12-06 10:00+07'),
  (590024, '2026-12-07 10:00+07'), (590025, '2026-12-07 13:00+07')) v(n, at) order by n;
update public.limit_boost_spins set bonus = 1 where user_id = pg_temp.u(59002) and applied_at is null;
create temp table s2u (at timestamptz, done integer, cs numeric);
create temp table s2c (c jsonb);
do $$ declare d timestamptz; begin
  foreach d in array array[timestamptz '2026-12-08 12:00+08', '2026-12-11 12:00+08', '2026-12-14 12:00+08', '2026-12-17 12:00+08', '2026-12-20 12:00+08',
                           '2027-01-07 12:00+08', '2027-01-07 13:00+08', '2027-01-10 13:00+08', '2027-01-20 13:00+08'] loop
    insert into s2u select d, app_private.unlock_limit_spins_at(d), pg_temp.cs(59002);
    if d = timestamptz '2026-12-20 12:00+08' then
      insert into s2c select app_private.next_limit_spin_at(pg_temp.u(59002), d);
    end if;
  end loop;
end $$;
select pg_temp.check('S2: queued first-rules spins (+5 and a saved +1 each) open after the switch cut to tier 2''s +$1 per event, 72 hours apart: 16, 17, 18; then the month''s 3 is used and the others wait, they are not closed',
  (select bool_and(r->>'status' = 'waiting') from s2)
  and (select array_agg(cs order by at) from s2u where at <= '2026-12-20 12:00+08') = array[16, 17, 18, 18, 18]::numeric[]
  and (select from_limit = 15 and to_limit = 16 and applied_at = '2026-12-08 12:00+08' from public.limit_boost_spins where loan_id = pg_temp.l(590021))
  and not exists (select 1 from public.limit_boost_spins where user_id = pg_temp.u(59002) and applied_at is not null and to_limit = from_limit),
  (select string_agg(cs::text, ',' order by at) from s2u));
select pg_temp.check('S2: exactly 30 days after the first one the fourth still waits; an hour later it opens (+1, 19); the fifth 72 hours after that (20); never more than $3 in 30 days',
  (select cs = 18 from s2u where at = '2027-01-07 12:00+08') and (select cs = 19 from s2u where at = '2027-01-07 13:00+08')
  and (select cs = 20 from s2u where at = '2027-01-10 13:00+08') and (select cs = 20 from s2u where at = '2027-01-20 13:00+08')
  and not exists (select 1 from public.limit_boost_spins a where a.user_id = pg_temp.u(59002) and a.applied_at is not null
                  and (select sum(b.to_limit - b.from_limit) from public.limit_boost_spins b where b.user_id = a.user_id and b.applied_at is not null
                       and b.applied_at >= a.applied_at and b.applied_at <= a.applied_at + interval '30 days') > 3),
  (select string_agg(cs::text, ',' order by at) from s2u));
select pg_temp.check('S2: the countdown card of a spin waiting for the month would have shown when the month next has room (30 days after the first raise in it), not a time already passed',
  (select (c->>'unlocks_at')::timestamptz = timestamptz '2026-12-08 12:00+08' + interval '30 days' + interval '1 second' from s2c), (select c::text from s2c));
select pg_temp.check('S2: a waiting first-rules spin held by the budget is not marked stuck and raises no alert',
  not exists (select 1 from public.limit_boost_spins where user_id = pg_temp.u(59002) and held_since is not null));

-- S3. g1 at its top with a loan from before the switch: frozen at 25, no growth to the old 35.
select pg_temp.mk(59003, 'under_10k', 25);
select pg_temp.loan(590031, 59003, '2026-11-15 10:00+07', 15);
select pg_temp.loan(590032, 59003, '2026-12-10 10:00+07', 25);
create temp table s3 as select pg_temp.ap(590032, 'full', 25, null, null, '2026-12-26 12:00+07') as r;
select pg_temp.check('S3: g1 at 25 with a loan from before the switch: ceiling 25, a second-half repayment adds nothing',
  (pg_temp.c(59003)->>'ceiling')::numeric = 25 and (select r->>'status' = 'none' from s3) and pg_temp.cs(59003) = 25, (select r::text from s3));

-- S4. an approved document from before the switch showing 24,000 (old rules: 140): g4, top 60.
select pg_temp.mk(59004, '200_400', 60);
select pg_temp.doc_at(59004, 24000, '2026-11-29 10:00+08');
select pg_temp.loan(590041, 59004, '2026-11-15 10:00+07', 15);
select pg_temp.loan(590042, 59004, '2026-12-10 10:00+07', 60);
create temp table s4 as select pg_temp.ap(590042, 'full', 60, null, null, '2026-12-26 12:00+07') as r;
select pg_temp.check_docs('S4: approved document 24,000 from before the switch: tier 4 cap 60 (not 140); a held loan at 60 adds nothing',
  pg_temp.c(59004)->>'group' = 'g4' and (pg_temp.c(59004)->>'ceiling')::numeric = 60 and (select r->>'status' = 'none' from s4) and pg_temp.cs(59004) = 60,
  pg_temp.c(59004)::text || (select r::text from s4));

-- S11. a step taken in tier 3 counts toward the month when the borrower is tier 2 afterwards.
select pg_temp.mk(59011, 'under_200', 15);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(59011), 35, 'g3');
select pg_temp.loan(590111, 59011, '2026-12-09 10:00+07');
create temp table s11a as select pg_temp.ap(590111, 'full', 15, null, null, '2026-12-25 10:00+07') as r;
delete from public.borrower_limit_ceilings where user_id = pg_temp.u(59011);
select pg_temp.loan(590112, 59011, '2026-12-26 10:00+07', 20);
create temp table s11b as select pg_temp.ap(590112, 'full', 20, null, null, '2027-01-10 10:00+07') as r;
select pg_temp.check('S11: +$5 as tier 3, then tier 2: the step counts as used (5 of 3), the next held loan adds nothing (20 stays 20)',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 20 from s11a) and (select r->>'status' = 'none' and r->>'reason' = 'budget' from s11b) and pg_temp.cs(59011) = 20,
  (select r::text from s11b));
-- ... and the other way round: a tier 2 raise, then tier 3, then tier 2 again inside 30 days
select pg_temp.mk(59111, '10_15k', 15);
select pg_temp.loan(591111, 59111, '2026-12-09 10:00+07');
create temp table s11c as select pg_temp.ap(591111, 'full', 15, null, null, '2026-12-20 10:00+07') as r;          -- +1 as tier 2
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(59111), 35, 'g3');  -- tier 3, named by the team
select pg_temp.loan(591112, 59111, '2026-12-21 10:00+07', 16);
create temp table s11d as select pg_temp.ap(591112, 'full', 16, null, null, '2027-01-05 10:00+07') as r;          -- tier 3: what is left of 5 = +4
delete from public.borrower_limit_ceilings where user_id = pg_temp.u(59111);                                      -- tier 2 again
select pg_temp.loan(591113, 59111, '2027-01-06 10:00+07', 20);
create temp table s11e as select pg_temp.ap(591113, 'full', 20, null, null, '2027-01-15 10:00+07') as r;
select pg_temp.check('S11b: tier 2 (+1), tier 3 (+4, what was left of its 5), tier 2 again inside the same 30 days: nothing more (used 5 of 3)',
  pg_temp.cs(59111) = 20 and (select (r->>'to_limit')::numeric = 20 from s11d) and (select r->>'status' = 'none' and r->>'reason' = 'budget' from s11e)
  and app_private.spin_budget_used(pg_temp.u(59111), '2027-01-15 10:00+07', null, true) = 5, (select r::text from s11e));

-- S12. the window is closed on both ends: a held loan repaid exactly 30 days after the month was used up adds nothing.
select pg_temp.tier(59012, 3);
select pg_temp.loan(590121, 59012, '2026-12-09 10:00+07');
create temp table s12a as select pg_temp.ap(590121, 'full', 15, null, null, '2026-12-25 10:00+07') as r;
select pg_temp.loan(590122, 59012, '2027-01-05 10:00+07', 20); select pg_temp.loan(590123, 59012, '2027-01-05 10:00+07', 20);
create temp table s12b as select pg_temp.ap(590122, 'full', 20, null, null, '2027-01-24 10:00+07') as r;
create temp table s12c as select pg_temp.ap(590123, 'full', 20, null, null, '2027-01-24 10:00:01+07') as r;
select pg_temp.check('S12: exactly 30 days after a +5 (tier 3): nothing; one second later: the new month''s +5 (20 -> 25)',
  (select r->>'status' = 'none' from s12b) and (select r->>'status' = 'applied' from s12c) and pg_temp.cs(59012) = 25, (select r::text from s12b));

-- S13. the caller says 'full' one hour after funding: the database decides (under 7 days: nothing).
select pg_temp.mk(59013, 'under_200', 15);
select pg_temp.loan(590131, 59013, '2026-12-09 10:00+07');
update public.loans set due_date = '2027-01-08 10:00+07' where id = pg_temp.l(590131);
create temp table s13 as select pg_temp.ap(590131, 'full', 15, null, null, '2026-12-09 11:00+07') as r;
select pg_temp.check('S13: "full" claimed one hour after funding: the database says too early, nothing is earned, no spin row',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early' from s13) and pg_temp.spins(590131) = 0 and pg_temp.cs(59013) = 15, (select r::text from s13));
select pg_temp.mk(59113, 'under_200', 15);
select pg_temp.loan(591131, 59113, '2026-12-09 10:00+07');
update public.loans set due_date = '2026-12-19 10:00+07' where id = pg_temp.l(591131);
create temp table s13b as select pg_temp.ap(591131, 'early', 15, null, 1, '2026-12-16 10:00+07') as r;
select pg_temp.check('S13b: "early" claimed in the second half (7 days after funding): the database gives the step (kind full, tier 2: 15 -> 16)',
  (select r->>'kind' = 'full' from s13b) and pg_temp.cs(59113) = 16, (select r::text from s13b));
-- the loan itself is checked: not Paid, smaller than the limit
select pg_temp.mk(59213, 'under_200', 20);
select pg_temp.loan(592131, 59213, '2026-12-09 10:00+07', 20); select pg_temp.loan(592132, 59213, '2026-12-09 10:00+07', 15);
create temp table s13c as select app_private.apply_loan_progression_at(pg_temp.l(592131), 'full', 20, null, null, '2026-12-20 10:00+07') as r;
create temp table s13d as select pg_temp.ap(592132, 'full', 20, null, null, '2026-12-20 10:00+07') as r;
update public.loans set repayment_status = 'Paid', repaid_at = '2026-12-20 10:00+07', refunded_at = '2026-12-21 10:00+07' where id = pg_temp.l(592131);
create temp table s13e as select app_private.apply_loan_progression_at(pg_temp.l(592131), 'full', 20, null, null, '2026-12-22 10:00+07') as r;
select pg_temp.check('S-a: a loan that is not Paid, a loan smaller than the limit at request, a refunded loan: skipped, nothing written',
  (select r->>'status' = 'skip' and r->>'reason' = 'not_paid' from s13c) and (select r->>'status' = 'skip' and r->>'reason' = 'not_full_limit' from s13d)
  and (select r->>'status' = 'skip' and r->>'reason' = 'loan' from s13e) and pg_temp.cs(59213) = 20 and pg_temp.marks(592131) = 0 and pg_temp.marks(592132) = 0,
  (select r::text from s13c) || (select r::text from s13d));
-- a full-limit loan stays one when the limit rose after they asked
select pg_temp.mk(59313, '20_25k', 15); select pg_temp.loan(593131, 59313, '2026-12-09 10:00+07', 15);
update public.users set cs = 16 where id = pg_temp.u(59313);
create temp table s13f as select pg_temp.ap(593131, 'full', 16, null, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('S-a: asked for the full limit (15), the limit rose to 16 meanwhile: still a full-limit loan (tier 2: 16 -> 17)',
  (select r->>'status' = 'applied' from s13f) and pg_temp.cs(59313) = 17, (select r::text from s13f));

-- S14. plain +$10 on the step rule (loans funded before the switch): a bigger step is refused for everyone
--      who is not a pre-September legacy borrower.
select pg_temp.mk(59014, '200_400', 20); select pg_temp.loan(590141, 59014, '2026-11-30 10:00+07', 20);
select pg_temp.mk(59114, '200_400', 20, 'approved', '2026-09-15+07'); select pg_temp.loan(591141, 59114, '2026-11-30 10:00+07', 20);
select pg_temp.mk(59214, '200_400', 20, 'approved', '2026-08-15+07'); select pg_temp.loan(592141, 59214, '2026-11-30 10:00+07', 20);
create temp table s14 (who text, failed boolean, r jsonb);
do $$ declare w record; v jsonb; begin
  for w in select * from (values ('track_b', 590141), ('september', 591141), ('legacy', 592141)) x(who, n) loop
    begin v := pg_temp.ap(w.n, 'step', 20, 40, null, '2026-12-25 10:00+07'); insert into s14 values (w.who, false, v);
    exception when others then insert into s14 values (w.who, true, null); end;
  end loop;
end $$;
select pg_temp.check('S14: step 20 -> 40 is refused for a Track B borrower and for a September 2026 joiner; nothing written',
  (select failed from s14 where who = 'track_b') and (select failed from s14 where who = 'september') and pg_temp.cs(59014) = 20 and pg_temp.cs(59114) = 20
  and pg_temp.marks(590141) = 0 and pg_temp.marks(591141) = 0);
select pg_temp.check('S14: a pre-September legacy borrower keeps the old step (20 -> 40)',
  (select not failed and r->>'status' = 'applied' from s14 where who = 'legacy') and pg_temp.cs(59214) = 40, (select r::text from s14 where who = 'legacy'));
create temp table s14b as select pg_temp.ap(591141, 'step', 20, 30, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('S14: the September joiner is placed in a tier like everyone (2: no proof); the plain +$10 step, written after the switch, is cut to tier 2''s +$1 (20 -> 21)', pg_temp.cs(59114) = 21
  and pg_temp.c(59114)->>'group' = 'g2', (select r::text from s14b));

-- S16. an over-sized waiting row (5 + 1) of a tier 2 borrower opens as +1, the tier's size; the app's "left" is never negative.
select pg_temp.mk(59016, 'under_200', 15); select pg_temp.loan(590161, 59016, '2026-12-09 10:00+07');
select pg_temp.wait_row(590161, 59016, 5, 1, 15, '2026-12-12 10:00+07', 'full');
select pg_temp.check('S16: the borrower''s own view while 5 + 1 waits: budget_left 0',
  (app_private.borrower_ceiling_view(pg_temp.u(59016))->>'budget_left')::numeric = 0, app_private.borrower_ceiling_view(pg_temp.u(59016))::text);
create temp table s16 as select app_private.unlock_limit_spins_at('2026-12-12 12:00+08') as done;
select pg_temp.check('S16: it opens as +1 (15 -> 16), tier 2''s size', pg_temp.cs(59016) = 16
  and (select to_limit = 16 from public.limit_boost_spins where loan_id = pg_temp.l(590161)));

-- S18. tier 1 (says under 10,000) with first-rules spins queued before the switch: no growth, the limit stays.
select pg_temp.mk(59018, 'under_10k', 15);
select pg_temp.loan(590181, 59018, '2026-12-05 09:00+07'); select pg_temp.loan(590182, 59018, '2026-12-05 12:00+07');
select pg_temp.loan(590183, 59018, '2026-12-06 09:00+07'); select pg_temp.loan(590184, 59018, '2026-12-07 09:00+07');
create temp table s18 as select n, pg_temp.ap(n, 'spin', 15, null, 5, at) as r from (values
  (590181, timestamptz '2026-12-05 10:00+07'), (590182, '2026-12-05 13:00+07'), (590183, '2026-12-06 10:00+07'), (590184, '2026-12-07 10:00+07')) v(n, at) order by n;
update public.limit_boost_spins set bonus = 1 where user_id = pg_temp.u(59018) and applied_at is null;
create temp table s18u as select d, app_private.unlock_limit_spins_at(d) as done from (values
  (timestamptz '2026-12-08 12:00+08'), ('2026-12-11 12:00+08'), ('2026-12-14 12:00+08'), ('2026-12-17 12:00+08')) v(d) order by d;
select pg_temp.check('S18: tier 1 (says under 10,000): loans repaid even before the switch earn no first-rules spin (none / tier1, marker none, no spin row); 15 stays 15',
  (select bool_and(r->>'status' = 'none' and r->>'reason' = 'tier1') from s18) and pg_temp.cs(59018) = 15
  and not exists (select 1 from public.limit_boost_spins where user_id = pg_temp.u(59018)), pg_temp.cs(59018)::text);
-- a first-rules spin that would open at once after the switch, with the month used up: saved waiting, not lost
select pg_temp.mk(59118, 'under_200', 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(59118), null, 5, 0, 15, 20, '2026-12-09 10:00+07', '2026-12-09 10:00+07', false, 'full');
select pg_temp.loan(591181, 59118, '2026-12-07 10:00+07', 20);
create temp table s18b as select pg_temp.ap(591181, 'spin', 20, null, 4, '2026-12-20 10:00+07') as r;
select pg_temp.check('M2: a first-rules spin repaid after the switch with the month used up: saved WAITING (not applied, not closed)',
  (select r->>'status' = 'waiting' and (r->>'unlocks_at')::timestamptz = timestamptz '2026-12-09 10:00+07' + interval '30 days' + interval '1 second' from s18b) and pg_temp.cs(59118) = 20
  and (select applied_at is null and drawn = 4 from public.limit_boost_spins where loan_id = pg_temp.l(591181)), (select r::text from s18b));
select pg_temp.mk(59218, 'under_200', 15); select pg_temp.loan(592181, 59218, '2026-12-01 10:00+07', 15);
-- (both loans are due well after the repayment: since S5 a first-rules spin needs an on-time repayment too)
update public.loans set due_date = timestamptz '2026-12-20 10:00+07' where id = pg_temp.l(592181);
create temp table s18c as select pg_temp.ap(592181, 'spin', 15, null, 4, '2026-12-08 00:00:00+07') as r;
select pg_temp.mk(59318, 'under_200', 15); select pg_temp.loan(593181, 59318, '2026-12-01 10:00+07', 15);
update public.loans set due_date = timestamptz '2026-12-20 10:00+07' where id = pg_temp.l(593181);
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(59318));
create temp table s18d as select pg_temp.ap(593181, 'spin', 15, null, 5, '2026-12-08 00:00:00+07') as r;
select pg_temp.check('M2: a first-rules spin opening at once exactly at the switch (tier 2): +4 is cut to +1 (15 -> 16); +5 with a saved +1 is cut to +1 too (15 -> 16)',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 16 from s18c) and (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 16 from s18d)
  and pg_temp.cs(59318) = 16, (select r::text from s18c) || (select r::text from s18d));

-- S19 / M1. the deploy window.
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-12-01 11:30:00+07';
select pg_temp.mk(59019, '200_400', 15);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, repayment_status, repaid_at, due_date, credit_limit_at_repayment)
  values (pg_temp.l(590191), pg_temp.u(59019), 15, 'Lent', '2026-11-10 10:00+07', 'Paid', '2026-12-01 11:00+07', '2026-12-05 10:00+07', 15);
update public.users set cs = 25 where id = pg_temp.u(59019);                -- what the OLD edge code did: a raise, no marker
create temp table s19a as select app_private.apply_loan_progression_at(pg_temp.l(590191), 'step', 25, 35, null, '2026-12-01 12:00+07') as r;
select pg_temp.check('S19: a loan repaid before the new functions took over is refused (before_deploy): no second raise',
  (select r->>'status' = 'skip' and r->>'reason' = 'before_deploy' from s19a) and pg_temp.cs(59019) = 25 and pg_temp.marks(590191) = 0, (select r::text from s19a));
select pg_temp.check('M1: the edge function cannot record a hold for such a loan (only a person can allow it)',
  not public.record_loan_growth_hold(pg_temp.l(590191), 'failed', 'x') and not exists (select 1 from public.loan_growth_holds where loan_id = pg_temp.l(590191)));
-- a second borrower: repaid in the window, the old code did NOT raise (limit as at repayment)
select pg_temp.mk(59119, '200_400', 15);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, repayment_status, repaid_at, due_date, credit_limit_at_repayment)
  values (pg_temp.l(591191), pg_temp.u(59119), 15, 'Lent', '2026-11-10 10:00+07', 'Paid', '2026-12-01 11:10+07', '2026-12-05 10:00+07', 15);
-- a third: the old code raised, then they asked for their next loan (limit saved at request), then a referral boost
select pg_temp.mk(59219, '200_400', 15);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, repayment_status, repaid_at, due_date, credit_limit_at_repayment)
  values (pg_temp.l(592191), pg_temp.u(59219), 15, 'Lent', '2026-11-10 10:00+07', 'Paid', '2026-12-01 11:05+07', '2026-12-05 10:00+07', 15);
update public.users set cs = 25 where id = pg_temp.u(59219);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, created_at) values (pg_temp.l(592192), pg_temp.u(59219), 25, 'Requested', '2026-12-01 11:20+07');
update public.users set cs = 30 where id = pg_temp.u(59219);
create temp table s19b as select app_private.backfill_window_progressions(timestamptz '2026-11-30 00:00+07', timestamptz '2026-12-01 12:00+07') as r;
create temp table s19c as select app_private.backfill_window_progressions(timestamptz '2026-11-30 00:00+07', timestamptz '2026-12-01 12:00+07') as r;
select pg_temp.check('M1 backfill: the old code''s raise gets a step marker (15 -> 25, dated at the repayment); no raise = no marker; run twice = the same',
  (select (r->>'marked')::int >= 2 from s19b) and (select (r->>'marked')::int = 0 from s19c)
  and (select kind = 'step' and from_limit = 15 and to_limit = 25 and created_at = '2026-12-01 11:00+07' from public.loan_progressions where loan_id = pg_temp.l(590191))
  and pg_temp.marks(591191) = 0, (select r::text from s19b) || (select r::text from s19c));
select pg_temp.check('M1 backfill: with a later loan request, the raise is read from the limit saved on that request (15 -> 25), not from a later boost',
  (select from_limit = 15 and to_limit = 25 from public.loan_progressions where loan_id = pg_temp.l(592191)));
create temp table s19d as select app_private.apply_loan_progression_at(pg_temp.l(590191), 'step', 25, 35, null, '2026-12-01 12:00+07') as r;
select pg_temp.check('M1: after the backfill the loan answers "already"; the limit is unchanged',
  (select r->>'status' = 'already' from s19d) and pg_temp.cs(59019) = 25, (select r::text from s19d));
-- the team checks the second borrower's loan by hand and allows it
insert into public.test_admins values (pg_temp.u(98)) on conflict do nothing;
insert into public.users (id, created_at) values (pg_temp.u(98), '2026-01-01+07') on conflict do nothing;
create temp table s19e (step text, ok boolean);
grant all on s19e to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(59119));
do $$ begin perform public.admin_allow_loan_growth(pg_temp.l(591191), 'checked'); insert into s19e values ('borrower', false);
exception when insufficient_privilege then insert into s19e values ('borrower', true); end $$;
select pg_temp.as_user(pg_temp.u(98));
do $$ begin perform public.admin_allow_loan_growth(pg_temp.l(591191), '  '); insert into s19e values ('no_note', false);
exception when others then insert into s19e values ('no_note', true); end $$;
insert into s19e select 'admin', (public.admin_allow_loan_growth(pg_temp.l(591191), 'old code did not raise: limit still 15')->>'allowed')::boolean;
reset role;
select pg_temp.check('M1: admin_allow_loan_growth: refused for a borrower and without a note; an admin with a note records a hold (audited)',
  (select bool_and(ok) and count(*) = 3 from s19e) and (select reason = 'team_checked' from public.loan_growth_holds where loan_id = pg_temp.l(591191))
  and exists (select 1 from public.admin_audit_logs where action = 'loan_growth_allowed' and metadata->>'loan_id' = pg_temp.l(591191)::text));
create temp table s19f as select app_private.apply_loan_progression_at(pg_temp.l(591191), 'step', 15, 25, null, '2026-12-01 13:00+07') as r;
select pg_temp.check('M1: with the recorded hold the loan from the window grows once (15 -> 25) and the hold is closed',
  (select r->>'status' = 'applied' from s19f) and pg_temp.cs(59119) = 25
  and (select resolved_at is not null from public.loan_growth_holds where loan_id = pg_temp.l(591191)), (select r::text from s19f));
select pg_temp.check('S-d: loan_growth_gate: allowed with a hold or repaid after the deploy time; not allowed otherwise',
  (public.loan_growth_gate(pg_temp.l(591191))->>'allowed')::boolean and not (public.loan_growth_gate(pg_temp.l(590191))->>'allowed')::boolean
  and (public.loan_growth_gate(pg_temp.l(590121))->>'allowed')::boolean);
-- "functions deployed at" is set once
update public.ladder_deploy_state set functions_deployed_at = null;
select pg_temp.mk(59319, '200_400', 15); select pg_temp.loan(593191, 59319, '2026-11-20 10:00+07');
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '1 minute', due_date = now() where id = pg_temp.l(593191);
delete from public.loan_growth_holds where reason = 'not_deployed';
select pg_temp.mk(59320, '200_400', 15); select pg_temp.loan(593201, 59320, '2026-11-20 10:00+07');
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '1 minute', due_date = now() where id = pg_temp.l(593201);
create temp table s19g as select public.apply_loan_progression(pg_temp.l(593191), 'step', 15, 25, null) as r;
create temp table s19h as select public.apply_loan_progression(pg_temp.l(593201), 'step', 15, 25, null) as r;
create temp table s19i as select functions_deployed_at as at from public.ladder_deploy_state;
select pg_temp.check('M2 (fix round 2026-11-30): while "functions deployed at" is not set nothing is raised AND nothing is written: no hold, no "first" alert (the edge code runs staging''s growth code instead)',
  (select r = '{"status": "skip", "reason": "not_deployed"}'::jsonb from s19g)
  and (select r = '{"status": "skip", "reason": "not_deployed"}'::jsonb from s19h)
  and pg_temp.cs(59319) = 15 and pg_temp.cs(59320) = 15 and pg_temp.marks(593191) = 0 and pg_temp.marks(593201) = 0
  and not exists (select 1 from public.loan_growth_holds where loan_id in (pg_temp.l(593191), pg_temp.l(593201)))
  and (select not_deployed_alerted_at is null from public.ladder_deploy_state),
  (select r::text from s19g) || (select r::text from s19h));
select pg_temp.check('M2: a call of the new apply_loan_progression never sets "functions deployed at" (only a person does); the gate says not allowed yet',
  (select at is null from s19i) and not (public.loan_growth_gate(pg_temp.l(593191))->>'allowed')::boolean);
-- Final review 2026-11-30: while the gate is CLOSED the unlock job and the limit notice are staging's exactly.
select pg_temp.mk(59330, 'under_10k', 15, 'pending', timestamptz '2026-11-20 00:00:00+07');
select pg_temp.loan(593301, 59330, '2026-11-20 10:00+07');
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited)
values (pg_temp.u(59330), pg_temp.l(593301), 2, 0, 15, 17, timestamptz '2026-12-20 09:00:00+08', null, true);
create temp table s19u0 as select coalesce(max(id), 0) as n from public.test_http;
create temp table s19u as select app_private.unlock_limit_spins_at(timestamptz '2026-12-20 12:00:00+08') as done;
select pg_temp.check('closed gate: the unlock job is staging''s: a NOT-approved borrower''s due spin raises (15 -> 17), no hold, no spin_held team post',
  pg_temp.cs(59330) = 17
  and (select held_since is null and applied_at is not null from public.limit_boost_spins where user_id = pg_temp.u(59330))
  and not exists (select 1 from public.test_http h where h.id > (select n from s19u0) and h.body->>'action' = 'spin_held'),
  (select done::text || ' cs=' || pg_temp.cs(59330)::text || ' spin=' || (select row_to_json(x)::text from public.limit_boost_spins x where x.user_id = pg_temp.u(59330)) || ' ceiling=' || coalesce(app_private.limit_ceiling(pg_temp.u(59330))::text, 'null') from s19u));
select pg_temp.mk(59331, 'under_10k', 20, 'approved', timestamptz '2026-10-15 00:00:00+07');
select pg_temp.as_user(pg_temp.u(59331));
select pg_temp.check('closed gate: my_limit_notice answers exactly as staging''s body (the low-income exclusion included)',
  public.my_limit_notice() = app_private.my_limit_notice_staging());
select pg_temp.as_user(null);
create temp table s19m as select app_private.ladder_mark_functions_deployed() as at;
select pg_temp.as_user(pg_temp.u(59331));
select pg_temp.check('open gate: my_limit_notice is the ladder answer (unchanged)', public.my_limit_notice() = app_private.my_limit_notice_ladder());
select pg_temp.as_user(null);
select pg_temp.check('M2: ladder_mark_functions_deployed sets it once and does not move a time that is already set',
  (select at is not null from s19m) and app_private.ladder_mark_functions_deployed(timestamptz '2020-01-01') = (select at from s19m));
create temp table s19n as select public.apply_loan_progression(pg_temp.l(593191), 'step', 15, 25, null) as r;
select pg_temp.check('M2 (fix round 2026-11-30): after the time is set, a loan repaid BEFORE it was the old (staging) code''s: refused as before_deploy, nothing raised, no hold (only a person may allow it)',
  not (public.loan_growth_gate(pg_temp.l(593201))->>'allowed')::boolean and (select r->>'status' = 'skip' and r->>'reason' = 'before_deploy' from s19n)
  and pg_temp.cs(59319) = 15 and pg_temp.marks(593191) = 0, (select r::text from s19n));
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
-- holds are recorded
select pg_temp.mk(59419, '200_400', 15); select pg_temp.loan(594191, 59419, '2026-12-09 10:00+07');
update public.users set credit_progression_paused = true where id = pg_temp.u(59419);
create temp table s19j as select pg_temp.ap(594191, 'step', 15, 25, null, '2026-12-25 10:00+07') as r;
select pg_temp.mk(59519, '200_400', 15, 'rejected'); select pg_temp.loan(595191, 59519, '2026-12-09 10:00+07');
create temp table s19k as select pg_temp.ap(595191, 'step', 15, 25, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('S-d: paused and not-approved answers record a hold on the loan; the edge function can record one for a loan repaid after deploy',
  (select reason = 'paused' and resolved_at is null from public.loan_growth_holds where loan_id = pg_temp.l(594191))
  and (select reason = 'not_approved' from public.loan_growth_holds where loan_id = pg_temp.l(595191))
  and public.record_loan_growth_hold(pg_temp.l(595191), 'failed', 'could not read the ceiling'),
  (select r::text from s19j) || (select r::text from s19k) || (select coalesce(jsonb_agg(to_jsonb(h))::text, 'no holds') from public.loan_growth_holds h where h.loan_id in (pg_temp.l(594191), pg_temp.l(595191))));
select pg_temp.check('S-d: the recorded hold carries the edge function''s reason', (select reason = 'failed' from public.loan_growth_holds where loan_id = pg_temp.l(595191)));

-- Item 11. a team-set row wins over the group top, the freeze, and the +$10 rule's ceiling.
select pg_temp.mk(59021, 'under_10k', 25);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(59021), 40, 'g1');
select pg_temp.loan(590211, 59021, '2026-12-09 10:00+07', 25);
create temp table s21a as select pg_temp.ap(590211, 'full', 25, null, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('item 11: team row (40, tier 1 named): ceiling 40, but tier 1 never grows (25 stays 25)',
  (pg_temp.c(59021)->>'ceiling')::numeric = 40 and pg_temp.c(59021)->>'source' = 'team' and pg_temp.cs(59021) = 25 and (select r->>'reason' = 'tier1' from s21a), pg_temp.c(59021)::text);
select pg_temp.mk(59121, 'under_200', 50);                      -- frozen at 50 (tier 2 cap 25, a loan from before the switch)
select pg_temp.loan(591211, 59121, '2026-11-20 10:00+07', 50);
select pg_temp.check('item 11: before the team row: frozen at their limit 50', (pg_temp.c(59121)->>'ceiling')::numeric = 50 and (pg_temp.c(59121)->>'grandfathered')::boolean);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(59121), 70, 'g5');
select pg_temp.loan(591212, 59121, '2026-12-09 10:00+07', 50); select pg_temp.loan(591213, 59121, '2026-12-26 10:00+07', 60);
select pg_temp.loan(591214, 59121, '2027-01-12 10:00+07', 60); select pg_temp.loan(591215, 59121, '2027-02-01 10:00+07', 70);
create temp table s21b as select pg_temp.ap(591212, 'full', 50, null, null, '2026-12-25 10:00+07') as r;
create temp table s21c as select pg_temp.ap(591213, 'full', 60, null, null, '2027-01-11 10:00+07') as r;
create temp table s21d as select pg_temp.ap(591214, 'full', 60, null, null, '2027-01-28 10:00+07') as r;
create temp table s21e as select pg_temp.ap(591215, 'full', 70, null, null, '2027-03-05 10:00+07') as r;
select pg_temp.check('item 11: team row (70, tier 5 named) lifts the freeze: 50 -> 60, nothing 17 days later (the month''s 10 is used), -> 70 the next month, then stops at the team''s number (not the tier cap 80)',
  (pg_temp.c(59121)->>'ceiling')::numeric = 70 and not (pg_temp.c(59121) ? 'grandfathered') and pg_temp.cs(59121) = 70
  and (select r->>'status' = 'applied' from s21b) and (select r->>'status' = 'none' and r->>'reason' = 'budget' from s21c)
  and (select r->>'status' = 'applied' from s21d) and (select r->>'status' = 'none' and r->>'reason' = 'ceiling' from s21e),
  (select r::text from s21e));
update public.borrower_limit_ceilings set ceiling_usd = 100 where user_id = pg_temp.u(59121);
select pg_temp.check('item 11: the same row set by hand above 80 is honoured too (the table only asks for >= 10; the admin button stops at 80)',
  (pg_temp.c(59121)->>'ceiling')::numeric = 100);

-- 135 everywhere: the request gate reads a limit above 135 as 135 (it read 140).
select pg_temp.mk(59030, '200_400', 140);
grant select, insert on public.loans to authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select pg_temp.ask('140 asks 136', 59030, 136);
select pg_temp.ask('140 asks 135', 59030, 135);
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.check('the request gate caps every limit at 135 (as the app and every other rule do): 136 refused, 135 accepted',
  (select failed from asks where name = '140 asks 136') and (select not failed from asks where name = '140 asks 135'),
  (select string_agg(name || ':' || coalesce(msg, 'ok'), ' | ') from asks where name like '140 asks%'));

-- ════ T. fix round 2 (review 4): the second reviewer's scenarios ════════════════════════════════════════
-- sA / M1. the database decides the timing of a STEP too, and checks the borrower is verified.
-- (the step rule: a loan funded before the switch, from 2026-11-27 on: the second half)
select pg_temp.mk(61001, '15_20k'); select pg_temp.loan(610011, 61001, '2026-12-01 10:00+07'); select pg_temp.loan(610012, 61001, '2026-12-01 10:00+07');
update public.loans set due_date = '2026-12-31 10:00+07', repayment_status = 'Paid', repaid_at = '2026-12-02 10:00+07' where id = pg_temp.l(610011);
create temp table t1 as select app_private.apply_loan_progression_at(pg_temp.l(610011), 'step', 15, 25, null, '2026-12-02 10:05+07') as r;
select pg_temp.check('sA: a caller sends "step" for a step-rule loan repaid on day 1: the database answers none / too_early, nothing raised, nothing written',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early' from t1) and pg_temp.cs(61001) = 15 and pg_temp.marks(610011) = 0, (select r::text from t1));
update public.loans set due_date = '2026-12-31 10:00+07', repayment_status = 'Paid', repaid_at = '2026-12-16 09:59:59+07' where id = pg_temp.l(610012);
create temp table t1b as select app_private.apply_loan_progression_at(pg_temp.l(610012), 'step', 15, 25, null, '2026-12-16 10:00+07') as before_half, null::jsonb as at_half;
update public.loans set repaid_at = '2026-12-16 10:00+07' where id = pg_temp.l(610012);
update t1b set at_half = app_private.apply_loan_progression_at(pg_temp.l(610012), 'step', 15, 25, null, '2026-12-16 10:00+07');
select pg_temp.check('sA: one second before the second half: too early; exactly at it: the step applies (written after the switch to a tier 2 borrower: cut to +1, 15 -> 16)',
  (select before_half->>'reason' = 'too_early' and at_half->>'status' = 'applied' from t1b) and pg_temp.cs(61001) = 16, (select before_half::text || at_half::text from t1b));
select pg_temp.mk(61002, '15_20k'); select pg_temp.loan(610021, 61002, '2026-11-20 10:00+07'); select pg_temp.loan(610022, 61002, '2026-11-20 10:00+07');
update public.loans set due_date = '2026-12-20 10:00+07', repayment_status = 'Paid', repaid_at = '2026-11-22 09:59+07' where id = pg_temp.l(610021);
update public.loans set due_date = '2026-12-20 10:00+07', repayment_status = 'Paid', repaid_at = '2026-11-22 10:00+07' where id = pg_temp.l(610022);
create temp table t1c as select app_private.apply_loan_progression_at(pg_temp.l(610021), 'step', 15, 25, null, '2026-12-09 10:00+07') as a,
  null::jsonb as b;
update t1c set b = app_private.apply_loan_progression_at(pg_temp.l(610022), 'step', 15, 25, null, '2026-12-09 10:00+07');
select pg_temp.check('M1: a loan funded before 2026-11-27 keeps the 48-hour rule: repaid at 47h59 too early, at 48h it counts (first half or not)',
  (select a->>'reason' = 'too_early' and b->>'status' = 'applied' from t1c), (select a::text || b::text from t1c));
select pg_temp.mk(61003, '15_20k'); select pg_temp.mk(61004, '10_15k');
update public.users set is_didit = null, is_world_id = null where id in (pg_temp.u(61003), pg_temp.u(61004));
select pg_temp.loan(610031, 61003, '2026-12-10 10:00+07'); select pg_temp.loan(610041, 61004, '2026-12-10 10:00+07');
create temp table t1d as select pg_temp.ap(610031, 'full', 15, null, null, '2026-12-25 10:00+07') as a, pg_temp.ap(610041, 'early', 15, null, 1, '2026-12-25 10:00+07') as b;
update public.users set is_world_id = 'ACTIVE' where id = pg_temp.u(61003);
create temp table t1e as select pg_temp.ap(610031, 'full', 15, null, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('M1: a borrower who is not verified (no Didit, no World ID) grows nothing, step or spin: none / not_verified, nothing written; verified by World ID: it applies',
  (select a->>'reason' = 'not_verified' and b->>'reason' = 'not_verified' from t1d) and pg_temp.cs(61004) = 15 and pg_temp.marks(610041) = 0
  and (select r->>'status' = 'applied' from t1e) and pg_temp.cs(61003) = 16 and pg_temp.spins(610041) = 0, (select a::text || b::text from t1d));

-- sH / S2. raises the old code made before the migration (no marker) count toward the first month.
select pg_temp.mk(61011, '10_15k', 15, 'approved', '2026-09-15+07');
select pg_temp.loan(610110, 61011, '2026-11-01 10:00+07');
update public.loans set due_date = '2026-11-20', repayment_status = 'Paid', repaid_at = '2026-11-20 10:00+07', credit_limit_at_repayment = 15 where id = pg_temp.l(610110);
update public.users set cs = 25 where id = pg_temp.u(61011);              -- the old code's +10, no marker
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-12-01 00:00:00+07';
select pg_temp.loan(610111, 61011, '2026-12-08 10:00+07', 25);
create temp table t2 as select app_private.spin_budget_used(pg_temp.u(61011), '2026-12-16 12:00+07', null, true) as used,
  pg_temp.ap(610111, 'full', 25, null, 1, '2026-12-16 12:00+07') as r;
create temp table t2u as select app_private.unlock_limit_spins_at('2026-12-11 12:00+08') as done;
select pg_temp.check('sH: tier 2, the old code stepped 15 -> 25 on 11-20 with no marker: the month sees $10 used, the post-switch held loan adds nothing (25 stays 25)',
  (select used = 10 and r->>'status' = 'none' and r->>'reason' = 'budget' from t2) and pg_temp.cs(61011) = 25, (select used::text || r::text from t2));
select pg_temp.check('S2: the inferred raise leaves with its repayment: 30 days after 11-20 it still counts, a second later it does not',
  app_private.unmarked_raises(pg_temp.u(61011), '2026-12-20 10:00+07') = 10 and app_private.unmarked_raises(pg_temp.u(61011), '2026-12-20 10:00:01+07') = 0);
select pg_temp.mk(61012, '10_15k', 15);
select pg_temp.loan(610120, 61012, '2026-11-01 10:00+07');
update public.loans set due_date = '2026-11-20', repayment_status = 'Paid', repaid_at = '2026-11-25 10:00+07', credit_limit_at_repayment = 15 where id = pg_temp.l(610120);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(61012), null, 3, 0, 15, 18, '2026-11-30 10:00+07', '2026-11-30 10:00+07', false, 'spin');
update public.users set cs = 18 where id = pg_temp.u(61012);
select pg_temp.check('S2: a raise that IS recorded since that repayment (a spin, 15 -> 18) is not counted twice: used 3, unmarked 0',
  app_private.unmarked_raises(pg_temp.u(61012), '2026-12-10 12:00+07') = 0 and app_private.spin_budget_used(pg_temp.u(61012), '2026-12-10 12:00+07', null, true) = 3);
update public.users set cs = 23 where id = pg_temp.u(61012);              -- plus an unrecorded +5 (old step, or a referral boost: counted either way)
select pg_temp.check('S2: plus an unrecorded +5: used 8 (over-counting is accepted, under-counting is not)',
  app_private.spin_budget_used(pg_temp.u(61012), '2026-12-10 12:00+07', null, true) = 8);
select pg_temp.mk(61013, '10_15k', 20);
select pg_temp.loan(610130, 61013, '2026-12-09 10:00+07', 15);
update public.loans set due_date = '2026-12-20', repayment_status = 'Paid', repaid_at = '2026-12-12 10:00+07', credit_limit_at_repayment = 15 where id = pg_temp.l(610130);
select pg_temp.check('S2: a loan repaid AFTER the new functions took over is never used for the inference (0)',
  app_private.unmarked_raises(pg_temp.u(61013), '2026-12-15 12:00+07') = 0);
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';

-- sD / S3. a team ceiling with no group named keeps the income group and the old rule.
select pg_temp.tier(61021, 4, 25);
create temp table t3 as select pg_temp.c(61021) as before, null::jsonb as after, null::jsonb as view;
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, note) values (pg_temp.u(61021), 30, 'cap for now');
update t3 set after = pg_temp.c(61021), view = app_private.borrower_ceiling_view(pg_temp.u(61021));
select pg_temp.check('sD: tier 4 borrower, team cap 30 with no tier named: still tier 4 (10 a month, step 10), ceiling 30; their app shows tier 4''s own numbers',
  (select before->>'group' = 'g4' and after->>'group' = 'g4' and (after->>'ceiling')::numeric = 30 and after->>'old_rule' = before->>'old_rule'
          and view->>'mode' = 'budget' and (view->>'budget')::numeric = 10 and (view->>'step')::numeric = 10 from t3), (select after::text || view::text from t3));
select pg_temp.mk(61022, 'under_200', 15);
create temp table t3b as select pg_temp.c(61022)->>'old_rule' as before, null::text as after;
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(61022), 60);
update t3b set after = pg_temp.c(61022)->>'old_rule';
select pg_temp.check('S3: a team cap of 60 on a g2 borrower: still g2, still the old "spin" rule for loans funded before the switch',
  (select before = 'spin' and after = 'spin' from t3b) and pg_temp.c(61022)->>'group' = 'g2' and (pg_temp.c(61022)->>'ceiling')::numeric = 60);
update public.borrower_limit_ceilings set group_id = 'g4' where user_id = pg_temp.u(61022);
select pg_temp.check('S3: only an explicit group changes it (g4 named: +$10 steps)', pg_temp.c(61022)->>'group' = 'g4');

-- S4. a step is added to the limit they have (a game +$1 is not swallowed).
select pg_temp.tier(61031, 4, 16); select pg_temp.loan(610311, 61031, '2026-12-10 10:00+07', 16);
select pg_temp.tier(61032, 3, 31); select pg_temp.loan(610321, 61032, '2026-12-10 10:00+07', 31);
create temp table t4 as select pg_temp.ap(610311, 'full', 16, null, null, '2026-12-25 10:00+07') as a, pg_temp.ap(610321, 'full', 31, null, null, '2026-12-25 10:00+07') as b;
select pg_temp.check('S4: tier 4''s step is +10 from the limit they have (16 -> 26, not 25); tier 3 at 31: +5 capped at the cap 35',
  pg_temp.cs(61031) = 26 and pg_temp.cs(61032) = 35, (select a::text || b::text from t4));

-- S1. the admin "+1 level" goes through the database.
select pg_temp.mk(61041, '10_15k', 15);                                    -- tier 2, cap 25
create temp table t5 as select 1 as n, public.admin_shift_limit(pg_temp.u(61041), 15, 25, pg_temp.u(99), 'trusted') as r;
insert into t5 select 2, public.admin_shift_limit(pg_temp.u(61041), 25, 35, pg_temp.u(99));
insert into t5 select 3, public.admin_shift_limit(pg_temp.u(61041), 15, 20, pg_temp.u(99));
select pg_temp.loan(610411, 61041, '2026-12-10 10:00+07', 25);
create temp table t5b as select pg_temp.ap(610411, 'full', 25, null, 1, now() + interval '1 hour') as r;
insert into t5 select 4, public.admin_shift_limit(pg_temp.u(61041), 25, 15, pg_temp.u(99));
select pg_temp.check('S1 admin +1: applied (15 -> 25, the team''s own decision: applied directly, not cut to the month), audit-logged, and written as $10 used (kind admin)',
  (select r->>'status' = 'applied' and (r->>'to')::numeric = 25 from t5 where n = 1)
  and (select count(*) = 1 and sum(amount) = 10 from public.limit_budget_extras where user_id = pg_temp.u(61041) and kind = 'admin')
  and exists (select 1 from public.admin_audit_logs where action = 'credit_level_shift' and target_user_id = pg_temp.u(61041) and actor_user_id = pg_temp.u(99) and metadata->>'note' = 'trusted'),
  (select jsonb_agg(r order by n)::text from t5));
select pg_temp.check('S1 admin +1: stops at the ceiling ("ceiling"); a stale limit answers "changed"; -1 is applied with no "used" row',
  (select r->>'status' = 'ceiling' from t5 where n = 2) and (select r->>'status' = 'changed' from t5 where n = 3)
  and (select r->>'status' = 'applied' and (r->>'to')::numeric = 15 from t5 where n = 4) and pg_temp.cs(61041) = 15
  and (select count(*) = 1 from public.limit_budget_extras where user_id = pg_temp.u(61041)));
select pg_temp.check('S1: the admin raise counts as used and put them at their cap: a held loan right after it adds nothing',
  (select r->>'status' = 'none' from t5b), (select r::text from t5b));
select pg_temp.check('S1 / N6 grants: admin_shift_limit and record_loan_payment are for the service role only',
  has_function_privilege('service_role', 'public.admin_shift_limit(uuid, numeric, numeric, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_shift_limit(uuid, numeric, numeric, uuid, text)', 'execute')
  and has_function_privilege('service_role', 'public.record_loan_payment(uuid, text, uuid, text[], text, bigint, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_loan_payment(uuid, text, uuid, text[], text, bigint, text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.apply_idr_peg_on_repayment()', 'execute'));

-- ════ U. review 5: the deploy order is enforced, and a hold is closed by any final answer ════════════════
update public.ladder_deploy_state set functions_deployed_at = null, backfill_done_at = null, not_deployed_alerted_at = null;
select pg_temp.mk(62001, '20_25k', 15); select pg_temp.mk(62002, '20_25k', 20); select pg_temp.mk(62003, '20_25k', 15);
select pg_temp.loan(620011, 62001, '2026-11-10 10:00+07'); select pg_temp.loan(620021, 62002, '2026-11-10 10:00+07', 15); select pg_temp.loan(620031, 62003, '2026-11-10 10:00+07');
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '5 minutes', due_date = now() - interval '5 minutes'
  where id in (pg_temp.l(620011), pg_temp.l(620021), pg_temp.l(620031));
create temp table u1 as select n, public.apply_loan_progression(pg_temp.l(n), 'step', cs, cs + 10, null) as r from (values (620011, 15), (620021, 20), (620031, 15)) v(n, cs) order by n;
select pg_temp.check('review 5 (fix round 2026-11-30): before the stamp, three repayments answer not_deployed and NOTHING is written (no hold, no alert claim)',
  (select bool_and(r = '{"status": "skip", "reason": "not_deployed"}'::jsonb) and count(*) = 3 from u1)
  and (select not_deployed_alerted_at is null from public.ladder_deploy_state)
  and not exists (select 1 from public.loan_growth_holds where loan_id in (pg_temp.l(620011), pg_temp.l(620021), pg_temp.l(620031))),
  (select jsonb_agg(r)::text from u1));
-- (the team allowed the three by hand after checking them: admin_allow_loan_growth records 'team_checked')
insert into public.loan_growth_holds (loan_id, user_id, reason, created_at, updated_at)
select l.id, l.borrower_user_id, 'team_checked', now() - interval '3 minutes' + (row_number() over (order by l.id)) * interval '1 second', now()
from public.loans l where l.id in (pg_temp.l(620011), pg_temp.l(620021), pg_temp.l(620031));
create temp table u2 as select app_private.ladder_mark_functions_deployed() as at;
create temp table u3 as select public.apply_loan_progression(pg_temp.l(620011), 'step', 15, 25, null) as r, public.loan_growth_gate(pg_temp.l(620011)) as gate;
select pg_temp.check('S-E: stamp set but the backfill not run: a held loan is NOT released (skip backfill_pending; the gate says why); nothing raised, the hold stays open',
  (select r->>'status' = 'skip' and r->>'reason' = 'backfill_pending' and not (gate->>'allowed')::boolean and gate->>'reason' = 'backfill_pending' from u3)
  and pg_temp.cs(62001) = 15 and (select resolved_at is null from public.loan_growth_holds where loan_id = pg_temp.l(620011)), (select r::text || gate::text from u3));
set role authenticated;
select pg_temp.as_user(pg_temp.u(99));
create temp table u4 as select public.admin_growth_holds() as r;
reset role;
select pg_temp.check('S-D admin_growth_holds: where the deploy stands and the open holds, oldest first',
  (select r->>'deployed_at' is not null and r->'backfill_done_at' = 'null'::jsonb
          and (select count(*) from jsonb_array_elements(r->'holds') h where h->>'reason' = 'team_checked'
               and h->>'loan_id' in (pg_temp.l(620011)::text, pg_temp.l(620021)::text, pg_temp.l(620031)::text)) = 3
          and (select array_agg(h->>'created_at') = array_agg(h->>'created_at' order by h->>'created_at') from jsonb_array_elements(r->'holds') h) from u4),
  (select r::text from u4));
create temp table u5 as select app_private.backfill_window_progressions() as r;
create temp table u6 as select n, public.apply_loan_progression(pg_temp.l(n), 'step', cs, cs + 10, null) as r from (values (620011, 15), (620021, 20)) v(n, cs) order by n;
update public.loans set refunded_at = now() where id = pg_temp.l(620031);
create temp table u7 as select public.apply_loan_progression(pg_temp.l(620031), 'step', 15, 25, null) as r;
select pg_temp.check('S-E: the backfill records that it ran (backfill_done_at); only then is the held loan released (15 -> 25)',
  (select r->>'backfill_done_at' is not null from u5) and (select backfill_done_at is not null from public.ladder_deploy_state)
  and (select r->>'status' = 'applied' from u6 where n = 620011) and pg_temp.cs(62001) = 25, (select jsonb_agg(r)::text from u6));
select pg_temp.check('S-D: every final answer closes the hold and saves the answer on it: applied, a skip (not a full-limit loan), a refunded loan; none stays open',
  (select r->>'status' = 'skip' and r->>'reason' = 'not_full_limit' from u6 where n = 620021) and (select r->>'reason' = 'loan' from u7)
  and (select resolved_at is not null and result = 'applied' from public.loan_growth_holds where loan_id = pg_temp.l(620011))
  and (select resolved_at is not null and result = 'skip / not_full_limit' from public.loan_growth_holds where loan_id = pg_temp.l(620021))
  and (select resolved_at is not null and result = 'skip / loan' from public.loan_growth_holds where loan_id = pg_temp.l(620031)),
  (select jsonb_agg(to_jsonb(h))::text from public.loan_growth_holds h where h.loan_id in (pg_temp.l(620011), pg_temp.l(620021), pg_temp.l(620031))));
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
-- the hooks the pace engine replaces are created only when missing (re-running this file never resets them)
select pg_temp.check('the hooks exist (do-nothing unless a later migration replaced them) and the growth numbers answer by tier and by override',
  to_regprocedure('app_private.growth_rule_override(uuid)') is not null and to_regprocedure('app_private.pace_growth_hook(uuid, uuid, timestamptz)') is not null
  and to_regprocedure('app_private.limit_intake_evidence(uuid)') is not null
  -- M2: tier 1 answers with an explicit row of zeros (never "no row"); nobody without a tier has a row
  and (select count(*) = 1 and bool_and(budget_usd = 0 and step_usd = 0 and early_max = 0 and odds_group = 'g1') from app_private.growth_budget('{"group": "g1"}'::jsonb))
  and (select count(*) = 1 and bool_and(budget_usd = 0 and step_usd = 0 and early_max = 0 and odds_group = 'g1') from app_private.growth_budget('{"group": "g1", "rule_override": "budget"}'::jsonb))
  and not app_private.grows_on_tier('{"group": "g1"}'::jsonb) and not app_private.grows_on_tier('{"group": null}'::jsonb)
  and app_private.grows_on_tier('{"group": "g2"}'::jsonb) and app_private.grows_on_tier('{"group": "g5", "rule_override": "budget"}'::jsonb)
  and not exists (select 1 from app_private.growth_budget('{"group": null}'::jsonb))
  and (select budget_usd = 3 and step_usd = 1 and early_max = 1 and odds_group = 'g2' from app_private.growth_budget('{"group": "g2"}'::jsonb))
  and (select budget_usd = 5 and step_usd = 5 and early_max = 2 and odds_group = 'g3' from app_private.growth_budget('{"group": "g3"}'::jsonb))
  and (select budget_usd = 10 and step_usd = 10 and early_max = 5 and odds_group = 'g4' from app_private.growth_budget('{"group": "g4"}'::jsonb))
  and (select budget_usd = 10 and step_usd = 10 and early_max = 5 and odds_group = 'g5' from app_private.growth_budget('{"group": "g5"}'::jsonb))
  -- spec 6j: the override gives tier 2's numbers and tier 2's spin to tiers 3, 4 and 5 (never more than their own)
  and (select bool_and(b.budget_usd = 3 and b.step_usd = 1 and b.early_max = 1 and b.odds_group = 'g2')
       from unnest(array['g2', 'g3', 'g4', 'g5']) g, app_private.growth_budget(jsonb_build_object('group', g, 'rule_override', 'budget')) b));

-- the budget, over everything this file did: no borrower on a monthly budget ever got more than it in 30 days
select pg_temp.check('the invariant, over every borrower in this file whose tier did not change: tier-rule spins (rows the growth step wrote) opened within any 30 days never pass the tier''s monthly cap, and none is larger than the tier''s largest prize',
  not exists (
    select 1 from public.limit_boost_spins a
    join public.users u on u.id = a.user_id
    cross join lateral (select app_private.limit_ceiling(u.id) as info) i
    join app_private.ladder_groups() g on g.id = i.info->>'group' and g.mode = 'budget'
    where a.applied_at is not null and a.kind = 'early' and a.loan_id is not null and a.to_limit > a.from_limit
      and u.id not in (pg_temp.u(3151), pg_temp.u(3152), pg_temp.u(59011), pg_temp.u(59111), pg_temp.u(4001), pg_temp.u(59016))
      and (a.to_limit - a.from_limit > g.early_max
        or (select sum(b.to_limit - b.from_limit) from public.limit_boost_spins b
           where b.user_id = a.user_id and b.applied_at is not null and b.loan_id is not null and b.kind = 'early' and b.applied_at <= a.applied_at
             and b.applied_at > a.applied_at - interval '30 days') > g.budget_usd)));

-- ════ V. the sure path: notches, every 3rd on-time repayment, the bank ═══════════════════════════════════
-- (claims still off here: a guaranteed +$1 goes straight onto the limit)
create or replace function pg_temp.sure(n int) returns jsonb language sql as $$
  select jsonb_build_object('notches', coalesce((select notches from public.limit_sure_state where user_id = pg_temp.u(n)), 0),
    'repaid', coalesce((select repaid_count from public.limit_sure_state where user_id = pg_temp.u(n)), 0),
    'bank', coalesce((select amount from public.limit_spin_bonus_bank where user_id = pg_temp.u(n)), 0),
    'cs', pg_temp.cs(n)) $$;
-- V1. tier 3, six early repayments (8 days each), every spin lost
select pg_temp.tier(27001, 3);
select pg_temp.loan(270010 + i, 27001, timestamptz '2026-12-10 10:00+08' + (i || ' hours')::interval, 15) from generate_series(1, 6) i;
create temp table v1 (i int, r jsonb, s jsonb);
do $$ declare i int; v jsonb; begin
  for i in 1..6 loop
    update public.loans set loan_amount = pg_temp.cs(27001) where id = pg_temp.l(270010 + i);
    v := pg_temp.tr(270010 + i, interval '8 days', 0.999);
    insert into v1 values (i, v, pg_temp.sure(27001));
  end loop;
end $$;
select pg_temp.check('sure path: lost spins add one notch each (1, 2); the 3rd on-time repayment gives the guaranteed +1 (15 -> 16) and its lost spin a 3rd notch',
  (select array_agg((s->>'notches')::int order by i) from v1 where i <= 3) = array[1, 2, 3]
  and (select (s->>'cs')::numeric from v1 where i = 2) = 15 and (select (s->>'cs')::numeric from v1 where i = 3) = 16
  and (select r->'sure'->'bump'->>'status' = 'applied' and (r->'sure'->>'count')::int = 3 from v1 where i = 3), (select jsonb_agg(s order by i)::text from v1));
select pg_temp.check('sure path: the 5th lost spin is the 5th notch: a guaranteed +1 (16 -> 17) and the notches start again at 0',
  (select (s->>'notches')::int = 4 and (s->>'cs')::numeric = 16 from v1 where i = 4)
  and (select (s->>'notches')::int = 0 and (s->>'cs')::numeric = 17 and r->'notch'->'bump'->>'status' = 'applied' from v1 where i = 5), (select r::text from v1 where i = 5));
select pg_temp.check('sure path: the 6th repayment (again every 3rd) gives +1 (17 -> 18); its lost spin is notch 1 of the next five',
  (select (s->>'notches')::int = 1 and (s->>'cs')::numeric = 18 and (s->>'repaid')::int = 6 from v1 where i = 6), (select s::text from v1 where i = 6));
select pg_temp.check('sure path: every guaranteed +1 is written as used (limit_budget_extras kind sure) and counts in the month: 3 used, 2 of tier 3''s 5 left',
  (select count(*) = 3 and sum(amount) = 3 from public.limit_budget_extras where user_id = pg_temp.u(27001) and kind = 'sure')
  and app_private.spin_budget_used(pg_temp.u(27001), timestamptz '2026-12-18 17:00+08', null, true) = 3
  and (app_private.borrower_ceiling_view(pg_temp.u(27001))->>'notches')::int = 1 and (app_private.borrower_ceiling_view(pg_temp.u(27001))->>'notches_for')::int = 5);
select pg_temp.check('sure path: the audit trail has one row per notch, per counted repayment and per bump',
  (select count(*) filter (where kind = 'notch_spin') = 6 and count(*) filter (where kind = 'repaid') = 6 and count(*) filter (where kind = 'bump') = 3
   from public.limit_sure_events where user_id = pg_temp.u(27001)));
create temp table v1b as select app_private.apply_loan_progression_roll_at(pg_temp.l(270016), 'early', 18, null, null, timestamptz '2026-12-19 10:00+08', 0.999) as r, pg_temp.sure(27001) as s;
select pg_temp.check('sure path: the same loan run again counts nothing twice (already; notches, count and limit as they were)',
  (select r->>'status' = 'already' and not (r ? 'sure') and (s->>'notches')::int = 1 and (s->>'repaid')::int = 6 and (s->>'cs')::numeric = 18 from v1b), (select r::text from v1b));

-- V1c / S1. GAMES ALONE DO NOT CLIMB (spec 6q): the notch bar of someone with no counted repayment in the
-- last 30 days fills and STAYS FULL: nothing granted, nothing banked, the notches are kept.
select pg_temp.tier(27017, 3);
create temp table v1c (i int, r jsonb, s jsonb);
insert into v1c select i, app_private.sure_notch_at(pg_temp.u(27017), 'game', gen_random_uuid(), timestamptz '2026-12-10 12:00+08' + make_interval(days => i)), null from generate_series(1, 8) i;
select pg_temp.check('S1: eight lost tries with no loan at all: notches 1, 2, 3, 4, then the bar is full and stays at 5 ("needs_repay"); no +$1, nothing banked, no bump in the audit trail (15 stays 15)',
  (select array_agg((r->>'notches')::int order by i) from v1c) = array[1, 2, 3, 4, 5, 5, 5, 5]
  and (select bool_and((r->>'needs_repay')::boolean and not (r ? 'bump')) from v1c where i >= 5) and (select bool_and(not (r ? 'needs_repay')) from v1c where i < 5)
  and pg_temp.cs(27017) = 15 and (pg_temp.sure(27017)->>'notches')::int = 5 and (pg_temp.sure(27017)->>'bank')::int = 0
  and not exists (select 1 from public.limit_sure_events where user_id = pg_temp.u(27017) and kind in ('bump', 'banked', 'landed'))
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(27017))
  and not exists (select 1 from public.limit_claims where user_id = pg_temp.u(27017)),
  (select jsonb_agg(r order by i)::text from v1c));
select pg_temp.check('S1: the app is told with one plain yes / no: sure_needs_repay is true with the bar full (5 of 5)',
  (select (v->>'sure_needs_repay')::boolean and (v->>'notches')::int = 5 and (v->>'notches_for')::int = 5 and jsonb_typeof(v->'sure_needs_repay') = 'boolean'
   from (select app_private.borrower_ceiling_view(pg_temp.u(27017)) v) x), app_private.borrower_ceiling_view(pg_temp.u(27017))::text);
-- they borrow at their full limit and repay on time, 8 days after funding: the full bar pays out AT that repayment
select pg_temp.loan(270171, 27017, timestamptz '2026-12-20 10:00+08', 15);
insert into v1c select 100, pg_temp.tr(270171, interval '8 days', 0.999), pg_temp.sure(27017);
select pg_temp.check('S1: their first counted repayment pays the waiting bar out: the lost spin''s notch finds the bar full and gives the +$1 (15 -> 16), the notches start again',
  (select r->'notch'->'bump'->>'status' = 'applied' and (r->'notch'->>'notches')::int = 0 and (r->'sure'->>'count')::int = 1 and not (r->'sure' ? 'bar')
          and (s->>'cs')::numeric = 16 and (s->>'notches')::int = 0 from v1c where i = 100)
  and (select count(*) = 1 from public.limit_sure_events where user_id = pg_temp.u(27017) and kind = 'bump' and reason = 'notches'),
  (select r::text from v1c where i = 100));
-- the same, when the counted repayment itself adds no notch (a held loan: its step), the bar pays out as "bar",
-- banked because the step already raised the limit (never two raises from one repayment)
select pg_temp.tier(27018, 3);
insert into public.limit_sure_state (user_id, notches, repaid_count) values (pg_temp.u(27018), 5, 0);
select pg_temp.loan(270181, 27018, timestamptz '2026-12-20 10:00+08', 15);
insert into v1c select 200, pg_temp.tr(270181, interval '20 days', 0.999), pg_temp.sure(27018);
select pg_temp.check('S1: a full bar waiting, then a held on-time loan: the step is given (+5, 15 -> 20) and the bar''s +$1 is banked at that same repayment (it lands at the next run); notches 0',
  (select r->>'kind' = 'full' and r->'sure'->'bar'->>'status' = 'banked' and (r->'sure'->>'count')::int = 1 and (s->>'cs')::numeric = 20 and (s->>'notches')::int = 0 and (s->>'bank')::int = 1
   from v1c where i = 200), (select r::text || s::text from v1c where i = 200));
-- 31 days after the last counted repayment the bar needs a new one again
insert into v1c select 300 + i, app_private.sure_notch_at(pg_temp.u(27017), 'game', gen_random_uuid(), timestamptz '2027-02-01 12:00+08' + make_interval(days => i)), null from generate_series(1, 6) i;
select pg_temp.check('S1: more than 30 days after their last counted repayment the bar fills and waits again (1, 2, 3, 4, 5, 5; 16 stays 16); my_limit_ceiling says sure_needs_repay',
  (select array_agg((r->>'notches')::int order by i) from v1c where i > 300) = array[1, 2, 3, 4, 5, 5] and pg_temp.cs(27017) = 16
  and (app_private.borrower_ceiling_view(pg_temp.u(27017))->>'sure_needs_repay')::boolean,
  (select jsonb_agg(r order by i)::text from v1c where i > 300));

-- Nit: the bank holds 20 at most; a guaranteed +$1 that cannot be given now while it is full is not earned,
-- and is logged as "bank_full" (it looked banked before, while nothing was saved).
select pg_temp.tier(27019, 3);
insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(27019), 19);
create temp table v1d as select 1 as i, app_private.sure_bump_at(pg_temp.u(27019), 'repaid', null, timestamptz '2026-12-20 12:00+08', true) as r
  union all select 2, app_private.sure_bump_at(pg_temp.u(27019), 'repaid', null, timestamptz '2026-12-20 12:01+08', true)
  union all select 3, app_private.sure_bump_at(pg_temp.u(27019), 'notches', null, timestamptz '2026-12-20 12:02+08', true);
select pg_temp.check('nit: the bank at 19: one more is banked (20); the next two are NOT (status bank_full, logged as bank_full with amount 0, the bank stays at 20); bank_put_one says whether it saved',
  (select array_agg(r->>'status' order by i) from v1d) = array['banked', 'bank_full', 'bank_full']
  and (pg_temp.sure(27019)->>'bank')::int = 20 and pg_temp.cs(27019) = 15
  and (select count(*) filter (where kind = 'banked' and amount = 1) = 1 and count(*) filter (where kind = 'bank_full' and amount = 0) = 2 from public.limit_sure_events where user_id = pg_temp.u(27019))
  and not app_private.bank_put_one(pg_temp.u(27019)) and (pg_temp.sure(27019)->>'bank')::int = 20
  and app_private.bank_take_one(pg_temp.u(27019)) and app_private.bank_put_one(pg_temp.u(27019)) and (pg_temp.sure(27019)->>'bank')::int = 20,
  (select jsonb_agg(r order by i)::text from v1d));

-- V2. one repayment never raises twice: a step that is also the 3rd repayment -> the guaranteed +1 is banked
select pg_temp.tier(27002, 3);
insert into public.limit_sure_state (user_id, notches, repaid_count) values (pg_temp.u(27002), 0, 2);
select pg_temp.loan(270021, 27002, timestamptz '2026-12-10 10:00+08');
create temp table v2 as select pg_temp.tr(270021, interval '20 days', 0.999) as r, pg_temp.sure(27002) as s;
select pg_temp.check('sure path: the held loan gives its step (+5, 15 -> 20) AND is the 3rd repayment: the guaranteed +1 is banked, not added on top',
  (select r->>'kind' = 'full' and r->'sure'->'bump'->>'status' = 'banked' and (s->>'cs')::numeric = 20 and (s->>'bank')::int = 1 from v2)
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(27002)), (select r::text || s::text from v2));
-- a lost spin that is the 5th notch AND the 3rd repayment: the notch bump applies, the repayment one is banked
select pg_temp.tier(27003, 3);
insert into public.limit_sure_state (user_id, notches, repaid_count) values (pg_temp.u(27003), 4, 2);
select pg_temp.loan(270031, 27003, timestamptz '2026-12-10 10:00+08');
create temp table v2b as select pg_temp.tr(270031, interval '8 days', 0.999) as r, pg_temp.sure(27003) as s;
select pg_temp.check('sure path: a lost spin that is the 5th notch and the 3rd repayment at once: +1 only (15 -> 16), the second one banked',
  (select r->'notch'->'bump'->>'status' = 'applied' and r->'sure'->'bump'->>'status' = 'banked' and (s->>'cs')::numeric = 16 and (s->>'bank')::int = 1 and (s->>'notches')::int = 0 from v2b),
  (select r::text || s::text from v2b));
-- a WON spin that is the 3rd repayment: banked too
select pg_temp.tier(27004, 2);
insert into public.limit_sure_state (user_id, notches, repaid_count) values (pg_temp.u(27004), 0, 2);
select pg_temp.loan(270041, 27004, timestamptz '2026-12-10 10:00+08');
create temp table v2c as select pg_temp.tr(270041, interval '8 days', 0) as r, pg_temp.sure(27004) as s;
select pg_temp.check('sure path, tier 2: a won +1 spin on the 3rd repayment: 15 -> 16 only, the guaranteed one banked',
  (select r->>'status' = 'applied' and r->'sure'->'bump'->>'status' = 'banked' and (s->>'cs')::numeric = 16 and (s->>'bank')::int = 1 from v2c), (select r::text from v2c));

-- V3. banked when the month is used up; it lands when the window has room (the unlock job), one dollar at a time
select pg_temp.tier(27005, 2);
insert into public.limit_sure_state (user_id, notches, repaid_count) values (pg_temp.u(27005), 4, 0);
insert into public.limit_budget_extras (user_id, kind, amount, created_at) values (pg_temp.u(27005), 'game', 3, timestamptz '2026-12-15 12:00+08');   -- the month's 3, used
select pg_temp.loan(270051, 27005, timestamptz '2026-12-10 10:00+08');
create temp table v3 as select pg_temp.tr(270051, interval '8 days', 0) as r, pg_temp.sure(27005) as s;
select pg_temp.check('sure path: the month is used up: no spin at all for the early repayment (none / budget), so no notch either',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' and (s->>'notches')::int = 4 and (s->>'cs')::numeric = 15 from v3), (select r::text from v3));
create temp table v3b as select app_private.sure_notch_at(pg_temp.u(27005), 'game', gen_random_uuid(), timestamptz '2026-12-19 12:00+08') as r, pg_temp.sure(27005) as s;
select pg_temp.check('sure path: the 5th notch (a lost lucky try) while the month is used up: the guaranteed +1 is BANKED (limit 15), notches back to 0',
  (select r->'bump'->>'status' = 'banked' and (s->>'bank')::int = 1 and (s->>'cs')::numeric = 15 and (s->>'notches')::int = 0 from v3b), (select r::text || s::text from v3b));
create temp table v3c (at timestamptz, cs numeric, bank int);
do $$ declare d timestamptz; begin
  foreach d in array array[timestamptz '2026-12-20 12:00+08', '2027-01-14 12:00+08', '2027-01-14 12:00:01+08', '2027-01-14 13:00+08'] loop
    perform app_private.unlock_limit_spins_at(d);
    insert into v3c select d, pg_temp.cs(27005), (pg_temp.sure(27005)->>'bank')::int;
  end loop;
end $$;
select pg_temp.check('sure path: the banked +1 waits while the month is full (even exactly 30 days later), lands one second after (15 -> 16), once',
  (select array_agg(cs order by at) from v3c) = array[15, 15, 16, 16]::numeric[] and (select array_agg(bank order by at) from v3c) = array[1, 1, 0, 0]
  and (select count(*) = 1 from public.limit_budget_extras where user_id = pg_temp.u(27005) and kind = 'sure')
  and exists (select 1 from public.limit_sure_events where user_id = pg_temp.u(27005) and kind = 'landed'), (select jsonb_agg(to_jsonb(v3c))::text from v3c));
-- several banked: one per run; never past the cap; paused / not approved / overdue / tier 1 / legacy: nothing lands
select pg_temp.tier(27006, 2, 24); insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(27006), 3);
select pg_temp.tier(27007, 2); insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(27007), 2);
update public.users set credit_progression_paused = true where id = pg_temp.u(27007);
select pg_temp.tier(27008, 2, 15, 'rejected'); insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(27008));
select pg_temp.tier(27009, 1); insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(27009));
select pg_temp.mk(27010, '10_14k', 15, 'approved', '2026-08-15+07'); insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(27010));
select pg_temp.tier(27011, 2); insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(27011));
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date) values (pg_temp.l(270111), pg_temp.u(27011), 15, 'Lent', '2026-12-01 10:00+08', '2026-12-10 10:00+08');
select pg_temp.tier(27012, 2); insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(27012), 4);
-- S1: a saved +$1 lands only for a borrower with a counted repayment in the last 30 days. Each of these
-- borrowers has one (12 days before the runs), so what stops a landing below is what the check names.
select pg_temp.counted(2700600 + n, 27000 + n, timestamptz '2027-01-20 10:00+08') from unnest(array[6, 7, 8, 9, 10, 11, 12]) n;
-- 27014: tier 2, two saved, room in the month and under the cap, approved, nothing overdue, but NO loan at all
select pg_temp.tier(27014, 2); insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(27014), 2);
create temp table v3d (run int, a numeric, b numeric);
insert into v3d select 1, (app_private.unlock_limit_spins_at(timestamptz '2027-02-01 12:00+08'))::numeric, pg_temp.cs(27012);
insert into v3d select 2, (app_private.unlock_limit_spins_at(timestamptz '2027-02-01 13:00+08'))::numeric, pg_temp.cs(27012);
insert into v3d select 3, (app_private.unlock_limit_spins_at(timestamptz '2027-02-01 14:00+08'))::numeric, pg_temp.cs(27012);
insert into v3d select 4, (app_private.unlock_limit_spins_at(timestamptz '2027-02-01 15:00+08'))::numeric, pg_temp.cs(27012);
select pg_temp.check('bank: four saved, tier 2: one lands per run, three in all (the month''s 3), the fourth waits: 16, 17, 18, 18',
  (select array_agg(b order by run) from v3d) = array[16, 17, 18, 18]::numeric[] and (pg_temp.sure(27012)->>'bank')::int = 1, (select jsonb_agg(b order by run)::text from v3d));
select pg_temp.check('bank: at 24 only one fits under the cap 25; the other two stay saved',
  pg_temp.cs(27006) = 25 and (pg_temp.sure(27006)->>'bank')::int = 2);
select pg_temp.check('bank: nothing lands while growth is paused, not approved, tier 1, a legacy joiner, or with a loan overdue',
  pg_temp.cs(27007) = 15 and pg_temp.cs(27008) = 15 and pg_temp.cs(27009) = 15 and pg_temp.cs(27010) = 15 and pg_temp.cs(27011) = 15
  and (pg_temp.sure(27007)->>'bank')::int = 2 and (pg_temp.sure(27011)->>'bank')::int = 1);
select pg_temp.check('S1: a saved +$1 does NOT land for a borrower with no counted repayment in the last 30 days (four runs: 15 stays 15, both stay saved), though they are approved, have room and nothing overdue',
  pg_temp.cs(27014) = 15 and (pg_temp.sure(27014)->>'bank')::int = 2 and app_private.sure_room_at(pg_temp.u(27014), timestamptz '2027-02-01 15:00+08')
  and not app_private.repaid_lately_at(pg_temp.u(27014), timestamptz '2027-02-01 15:00+08')
  and not app_private.land_banked_at(pg_temp.u(27014), timestamptz '2027-02-01 15:30+08'), pg_temp.sure(27014)::text);
-- a loan that does not count changes nothing: too small, repaid late, repaid under 7 days, a test loan, a refunded one
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_at, repayment_status, is_test, refunded_at) values
  (pg_temp.l(2701401), pg_temp.u(27014), 5, 'Lent', '2027-01-10 10:00+08', '2027-02-09 10:00+08', '2027-01-25 10:00+08', 'Paid', false, null),
  (pg_temp.l(2701402), pg_temp.u(27014), 15, 'Lent', '2026-12-20 10:00+08', '2027-01-10 10:00+08', '2027-01-25 10:00+08', 'Paid', false, null),
  (pg_temp.l(2701403), pg_temp.u(27014), 15, 'Lent', '2027-01-20 10:00+08', '2027-02-19 10:00+08', '2027-01-25 10:00+08', 'Paid', false, null),
  (pg_temp.l(2701404), pg_temp.u(27014), 15, 'Lent', '2027-01-10 10:00+08', '2027-02-09 10:00+08', '2027-01-25 10:00+08', 'Paid', true, null),
  (pg_temp.l(2701405), pg_temp.u(27014), 15, 'Lent', '2027-01-10 10:00+08', '2027-02-09 10:00+08', '2027-01-25 10:00+08', 'Paid', false, '2027-01-26 10:00+08');
select pg_temp.check('S1: loans that do not count do not open it: too small, late, repaid under 7 days, a test loan, a refunded loan',
  not app_private.repaid_lately_at(pg_temp.u(27014), timestamptz '2027-02-01 16:00+08') and not app_private.land_banked_at(pg_temp.u(27014), timestamptz '2027-02-01 16:00+08')
  and pg_temp.cs(27014) = 15);
-- one counted repayment (full limit, on time, 10 days after funding) on 2027-02-01: the next run lands one
select pg_temp.counted(2701409, 27014, timestamptz '2027-02-01 16:30+08');
create temp table v3f as select app_private.unlock_limit_spins_at(timestamptz '2027-02-01 17:00+08') as run, pg_temp.cs(27014) as cs;
select pg_temp.check('S1: after ONE counted repayment the saved +$1 lands at the next run (15 -> 16, one still saved); and 31 days after that repayment nothing lands again',
  (select cs = 16 from v3f) and (pg_temp.sure(27014)->>'bank')::int = 1
  and app_private.repaid_lately_at(pg_temp.u(27014), timestamptz '2027-03-03 16:00+08')
  and not app_private.repaid_lately_at(pg_temp.u(27014), timestamptz '2027-03-03 17:00+08')
  and not app_private.land_banked_at(pg_temp.u(27014), timestamptz '2027-03-05 12:00+08') and pg_temp.cs(27014) = 16, pg_temp.sure(27014)::text);

-- the sure path starts at the switch (2026-12-08 00:00 Bangkok): nothing before it
select pg_temp.tier(27013, 2); insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(27013));
select pg_temp.counted(2701301, 27013, timestamptz '2026-12-01 10:00+08');       -- (S1) they repaid a loan that counts a week before
create temp table v3e as select
  app_private.unlock_limit_spins_at(timestamptz '2026-12-07 12:00+08') as run,
  app_private.land_banked_at(pg_temp.u(27013), timestamptz '2026-12-07 23:59:59+07') as landed,
  app_private.sure_notch_at(pg_temp.u(27013), 'game', gen_random_uuid(), timestamptz '2026-12-07 23:59:59+07') as notch,
  app_private.sure_bump_at(pg_temp.u(27013), 'test', null, timestamptz '2026-12-07 23:59:59+07') as bump;
select pg_temp.check('before the switch: a saved +$1 does not land (15 stays 15, still in the bank), a lost try is no notch, and a guaranteed +$1 could only be banked',
  (select not landed and notch is null and bump->>'status' = 'banked' from v3e) and pg_temp.cs(27013) = 15
  and (pg_temp.sure(27013)->>'bank')::int = 2 and (pg_temp.sure(27013)->>'notches')::int = 0, (select to_jsonb(v3e)::text from v3e));
select pg_temp.check('exactly at the switch a saved +$1 lands (15 -> 16)',
  app_private.land_banked_at(pg_temp.u(27013), timestamptz '2026-12-08 00:00:00+07') and pg_temp.cs(27013) = 16);

-- V4. which repayments count toward "every 3rd"
select pg_temp.tier(27020, 3);
select pg_temp.loan(270200 + i, 27020, timestamptz '2026-12-10 10:00+08' + (i || ' hours')::interval, case when i = 5 then 10 else 15 end) from generate_series(1, 7) i;
update public.loans set funded_at = timestamptz '2026-12-07 10:00+07' where id = pg_temp.l(270206);        -- funded before the switch
update public.loans set is_test = true where id = pg_temp.l(270207);
create temp table v4 (name text, r jsonb, repaid int);
insert into v4 select 'under 7 days', pg_temp.tr(270201, interval '6 days', 0.999), (pg_temp.sure(27020)->>'repaid')::int;
insert into v4 select 'late', pg_temp.tr(270202, interval '33 days', 0.999), (pg_temp.sure(27020)->>'repaid')::int;
insert into v4 select 'early, 8 days', pg_temp.tr(270203, interval '8 days', 0.999), (pg_temp.sure(27020)->>'repaid')::int;
insert into v4 select 'held, on time', pg_temp.tr(270204, interval '20 days', 0.999), (pg_temp.sure(27020)->>'repaid')::int;
insert into v4 select 'a smaller loan, on time', pg_temp.tr(270205, interval '20 days', 0.999), (pg_temp.sure(27020)->>'repaid')::int;
insert into v4 select 'funded before the switch', pg_temp.ap(270206, 'step', 20, 30, null, timestamptz '2026-12-30 10:00+07'), (pg_temp.sure(27020)->>'repaid')::int;
-- a third loan at the full limit (20 now), held and on time
select pg_temp.loan(270208, 27020, timestamptz '2026-12-10 20:00+08', 20);
insert into v4 select 'third full-limit loan', pg_temp.tr(270208, interval '20 days', 0.999), (pg_temp.sure(27020)->>'repaid')::int;
select pg_temp.check('sure path: a repayment under 7 days and a late one are not counted; an early one (8 days) and a held one are',
  (select array_agg(repaid order by name) from v4 where name in ('under 7 days', 'late', 'early, 8 days', 'held, on time')) = array[1, 2, 0, 0], (select jsonb_agg(to_jsonb(v4))::text from v4));
select pg_temp.check('S6: a loan smaller than the limit earns no step or spin (skip / not_full_limit) and is NOT a counted repayment either (the count stays 2, nothing banked)',
  (select r->>'status' = 'skip' and r->>'reason' = 'not_full_limit' and not (r ? 'sure') and repaid = 2 from v4 where name = 'a smaller loan, on time')
  and not exists (select 1 from public.limit_sure_events where kind = 'repaid' and ref = pg_temp.l(270205))
  and app_private.sure_repaid_at(pg_temp.l(270205), timestamptz '2026-12-30 11:00+08') is null,
  (select r::text from v4 where name = 'a smaller loan, on time'));
select pg_temp.check('sure path: a loan funded before the switch is never counted (its old rule applies, cut to the month)',
  (select repaid = 2 and not (r ? 'sure') from v4 where name = 'funded before the switch'), (select r::text from v4 where name = 'funded before the switch'));
select pg_temp.check('sure path: the third loan at the full limit IS the 3rd counted repayment; the month''s 5 was just used by the step, so the guaranteed +1 is banked (20 stays 20)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' and r->'sure'->'bump'->>'status' = 'banked' and repaid = 3 from v4 where name = 'third full-limit loan')
  and pg_temp.cs(27020) = 20 and (pg_temp.sure(27020)->>'bank')::int = 1, (select r::text from v4 where name = 'third full-limit loan'));
-- S6 (the reviewer's d3 D1): tier 2 at $10, three $1 loans every week for 8 weeks, each held 7 days of a
-- 14-day term and paid on time. Before the fix each third one was a guaranteed +$1 (10 -> 16 and 2 banked).
select pg_temp.tier(27025, 2, 10);
do $$
declare w int; k int;
begin
  for w in 0..7 loop for k in 1..3 loop
    perform pg_temp.loan(2702500 + w * 10 + k, 27025, timestamptz '2026-12-10 10:00+08' + make_interval(days => w * 7), 1);
  end loop; end loop;
end $$;
create temp table s6 as select w, k, pg_temp.tr(2702500 + w * 10 + k, interval '7 days', 0.999, interval '14 days') as r from generate_series(0, 7) w, generate_series(1, 3) k order by w, k;
select pg_temp.check('S6: 24 tiny $1 loans on a $10 limit, all on time: none is counted, nothing is earned or banked (10 stays 10)',
  (select count(*) = 24 and bool_and(r->>'status' = 'skip' and r->>'reason' = 'not_full_limit' and not (r ? 'sure')) from s6)
  and pg_temp.cs(27025) = 10 and (pg_temp.sure(27025)->>'repaid')::int = 0 and (pg_temp.sure(27025)->>'bank')::int = 0
  and not exists (select 1 from public.limit_sure_events where user_id = pg_temp.u(27025)),
  pg_temp.sure(27025)::text);
-- the same borrower with real loans: three at the full limit ($10), each on time -> the 3rd is counted as the 3rd
select pg_temp.loan(2702590 + k, 27025, timestamptz '2027-03-01 10:00+08' + make_interval(days => k * 40), 10) from generate_series(1, 3) k;
create temp table s6b as select k, pg_temp.tr(2702590 + k, interval '8 days', 0.999) as r from generate_series(1, 3) k order by k;
select pg_temp.check('S6: three loans at the full usable limit, on time, 8 days after funding: counted 1, 2, 3, and the 3rd gives the guaranteed +$1',
  (select array_agg((r->'sure'->>'count')::int order by k) from s6b) = array[1, 2, 3] and (select r->'sure'->'bump'->>'status' from s6b where k = 3) in ('applied', 'banked'),
  (select jsonb_agg(r order by k)::text from s6b));
select pg_temp.check('S6: "counted" is one definition: full usable limit (the limit saved when they asked, or today''s when lower), on time, 7 days or more after funding, not a test, not refunded',
  (select app_private.loan_repay_counts(l, 10) from public.loans l where l.id = pg_temp.l(2702591))
  and not (select app_private.loan_repay_counts(l, 10) from public.loans l where l.id = pg_temp.l(2702501))          -- $1 on a $10 limit
  and not (select app_private.loan_repay_counts(l, 15) from public.loans l where l.id = pg_temp.l(270201))           -- under 7 days
  and not (select app_private.loan_repay_counts(l, 15) from public.loans l where l.id = pg_temp.l(270202))           -- late
  and (select app_private.loan_repay_counts(l, 20) from public.loans l where l.id = pg_temp.l(270203))               -- 8 days, asked at 15 when the limit was 15
  and not (select app_private.loan_repay_counts(l, 20) from public.loans l where l.id = pg_temp.l(270207))           -- a test loan
  and not app_private.loan_repay_counts(null::public.loans, 15));
select pg_temp.check('sure path: a test loan is not counted; tier 1 and legacy joiners collect nothing',
  app_private.sure_repaid_at(pg_temp.l(270207), timestamptz '2027-01-01 10:00+08') is null
  and app_private.sure_notch_at(pg_temp.u(27009), 'spin', gen_random_uuid(), now()) is null
  and app_private.sure_notch_at(pg_temp.u(27010), 'game', gen_random_uuid(), now()) is null
  and app_private.sure_bump_at(pg_temp.u(27009), 'x', null, now()) is null);

-- V5. the settings row: tunable, but never looser than the hard limits
select pg_temp.check('settings: the defaults (7 days, 5 notches, every 3rd, bar 85) with an empty row',
  (select (r->>'early_min_days')::int = 7 and (r->'sure'->>'notches_for_bump')::int = 5 and (r->'sure'->>'repay_every')::int = 3
     and (r->>'tier1_ai_bar')::int = 85 and (r->'sure'->>'notch_spin')::int = 1 and (r->'sure'->>'notch_lucky_try')::int = 1 from (select app_private.ladder_rules() r) x));
update public.ladder_settings set rules = '{"early_min_days": 2, "tier1_ai_bar": 50, "sure": {"notches_for_bump": 1, "repay_every": 1, "notch_lucky_try": 0},
  "spin": {"g2": [{"usd": 5, "pct": 100}], "g3": [{"usd": 2, "pct": 70}, {"usd": 1, "pct": 70}], "g4": "nonsense", "g5": [{"usd": 0, "pct": 50}, {"usd": -3, "pct": 50}]}}'::jsonb;
select pg_temp.check('settings: a loose row is clamped: never under 7 days, never fewer than 3 notches, never more often than every 2nd, never a bar under 85; a kind can be switched off',
  (select (r->>'early_min_days')::int = 7 and (r->'sure'->>'notches_for_bump')::int = 3 and (r->'sure'->>'repay_every')::int = 2
     and (r->>'tier1_ai_bar')::int = 85 and (r->'sure'->>'notch_lucky_try')::int = 0 and (r->'sure'->>'notch_spin')::int = 1 from (select app_private.ladder_rules() r) x),
  app_private.ladder_rules()::text);
select pg_temp.check('settings: a prize above the tier''s largest is cut to it (tier 2: +5 at 100% is still +1); chances past 100 are cut; nonsense and zero prizes never win',
  app_private.spin_prize('g2', 0) = 1 and app_private.spin_prize('g2', 0.999) = 1 and app_private.spin_prizes('g2') = '[1]'::jsonb
  and app_private.spin_prize('g3', 0.69) = 2 and app_private.spin_prize('g3', 0.71) = 1 and app_private.spin_prize('g3', 0.9999) = 1
  and app_private.spin_prize('g4', 0) = 0 and app_private.spin_prizes('g4') = '[]'::jsonb and app_private.spin_prize('g5', 0) = 0 and app_private.spin_prize('g5', 0.6) = 0);
select pg_temp.tier(27030, 2); select pg_temp.loan(270301, 27030, timestamptz '2026-12-10 10:00+08');
create temp table v5 as select pg_temp.tr(270301, interval '8 days', 0.999) as r;
select pg_temp.check('settings: with tier 2 set to always win, the spin still gives +1 and no more (15 -> 16)', pg_temp.cs(27030) = 16, (select r::text from v5));
-- S8. junk in the settings row is clamped, never thrown (the reviewer's fuzz, scenario s8): for each junk
-- row, read the rules, read the borrower's card, run an early repayment (a spin), a held repayment (a step)
-- and a notch. Nothing may raise, and the numbers must be the defaults or inside their limits.
create temp table fz (i int, rules text, what text, res text);
select pg_temp.tier(27035, 3);
do $$
declare
  junk text[] := array['"str"', '[]', 'null', '{"spin":"x"}', '{"spin":{"g3":"x","g2":7}}',
    '{"spin":{"g3":[1,"a",null,{"usd":"abc","pct":-5},{"usd":99,"pct":1e9},{"usd":2.9,"pct":"NaN"}]}}',
    '{"sure":"x"}', '{"sure":{"notches_for_bump":"NaN","repay_every":"NaN"}}', '{"early_min_days":"Infinity"}', '{"early_min_days":1e12}', '{"early_min_days":-5}',
    '{"sure":{"repay_every":1e12,"notches_for_bump":1e12}}', '{"sure":{"notch_spin":"NaN","notch_lucky_try":1e30}}', '{"tier1_ai_bar":"NaN"}',
    '{"spin":{"g3":[{"usd":"NaN","pct":"NaN"}],"g2":[{"usd":"Infinity","pct":"Infinity"}]}}', '{"early_min_days":7.9,"sure":{"repay_every":2.5}}',
    '{"early_min_days":[7],"tier1_ai_bar":{"a":1},"sure":{"notches_for_bump":true,"repay_every":"three","notch_spin":[],"notch_lucky_try":{}}}',
    '{"early_min_days":"-Infinity","tier1_ai_bar":1e300,"sure":{"notches_for_bump":"-Infinity","repay_every":-1e300}}'];
  i int; v text; ln int; r jsonb;
begin
  for i in 1..array_length(junk, 1) loop
    begin update public.ladder_settings set rules = junk[i]::jsonb;
    exception when others then insert into fz values (i, junk[i], 'write settings', 'THROWS ' || sqlstate || ' ' || sqlerrm); continue; end;
    begin r := app_private.ladder_rules(); insert into fz values (i, junk[i], 'ladder_rules', r::text);
    exception when others then insert into fz values (i, junk[i], 'ladder_rules', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin v := app_private.borrower_ceiling_view(pg_temp.u(27035))::text; insert into fz values (i, junk[i], 'card', 'ok');
    exception when others then insert into fz values (i, junk[i], 'card', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    ln := 2703500 + i * 3;
    begin perform pg_temp.loan(ln, 27035, timestamptz '2026-12-10 10:00+08' + make_interval(days => i * 40), pg_temp.cs(27035));
      v := pg_temp.tr(ln, interval '8 days', 0.999)::text; insert into fz values (i, junk[i], 'early repayment', 'ok ' || left(v, 90));
    exception when others then insert into fz values (i, junk[i], 'early repayment', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin perform pg_temp.loan(ln + 1, 27035, timestamptz '2026-12-10 10:00+08' + make_interval(days => i * 40), pg_temp.cs(27035));
      v := pg_temp.tr(ln + 1, interval '20 days', 0)::text; insert into fz values (i, junk[i], 'held repayment', 'ok ' || left(v, 90));
    exception when others then insert into fz values (i, junk[i], 'held repayment', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin v := coalesce(app_private.sure_notch_at(pg_temp.u(27035), 'game', gen_random_uuid(), timestamptz '2026-12-10 12:00+08' + make_interval(days => i * 40))::text, 'null');
      insert into fz values (i, junk[i], 'notch', 'ok ' || v);
    exception when others then insert into fz values (i, junk[i], 'notch', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
  end loop;
end $$;
select pg_temp.check('S8: 18 junk settings rows (text, lists, null, NaN, Infinity, 1e12, 1e300, wrong types), ' || count(*) || ' calls: nothing raises (rules, the borrower''s card, an early and a held repayment, a notch)',
  count(*) = 18 * 5 and count(*) filter (where res like 'THROWS%') = 0,
  (select string_agg(i || ' ' || rules || ' ' || what || ': ' || res, ' | ') from fz where res like 'THROWS%')) from fz;
select pg_temp.check('S8: under every junk row the numbers are whole and inside their limits (7 to 60 days, 3 to 100 notches, every 2nd to 100th, bar 85 to 100, notch 0 or 1), and the spin table is an object',
  bool_and((r->>'early_min_days')::int between 7 and 60 and (r->'sure'->>'notches_for_bump')::int between 3 and 100 and (r->'sure'->>'repay_every')::int between 2 and 100
    and (r->>'tier1_ai_bar')::int between 85 and 100 and (r->'sure'->>'notch_spin')::int in (0, 1) and (r->'sure'->>'notch_lucky_try')::int in (0, 1)
    and jsonb_typeof(r->'spin') = 'object'),
  (select string_agg(x.i || ': ' || x.res, ' | ') from fz x where x.what = 'ladder_rules' and x.i in (8, 9, 10, 12)))
from (select res::jsonb as r from fz where what = 'ladder_rules' and res not like 'THROWS%') q;
select pg_temp.check('S8: NaN, Infinity, 1e12, 1e300 and wrong types read as the DEFAULTS (7 days, 5 notches, every 3rd, bar 85, notch 1), not as a huge number; 7.9 and 2.5 are cut to 7 and 2',
  (select bool_and((res::jsonb->>'early_min_days')::int = 7 and (res::jsonb->'sure'->>'notches_for_bump')::int = 5 and (res::jsonb->'sure'->>'repay_every')::int = 3
     and (res::jsonb->>'tier1_ai_bar')::int = 85 and (res::jsonb->'sure'->>'notch_spin')::int = 1 and (res::jsonb->'sure'->>'notch_lucky_try')::int = 1)
   from fz where what = 'ladder_rules' and i in (1, 2, 3, 7, 8, 9, 10, 11, 12, 13, 14, 17))
  and (select (res::jsonb->>'early_min_days')::int = 7 and (res::jsonb->'sure'->>'repay_every')::int = 2 from fz where what = 'ladder_rules' and i = 16)
  -- row 18: -Infinity is junk (the default), 1e300 is absurd (the default), and -1e300 is a real number below the floor (the floor, every 2nd)
  and (select (res::jsonb->>'early_min_days')::int = 7 and (res::jsonb->>'tier1_ai_bar')::int = 85 and (res::jsonb->'sure'->>'notches_for_bump')::int = 5
         and (res::jsonb->'sure'->>'repay_every')::int = 2 from fz where what = 'ladder_rules' and i = 18),
  (select string_agg(i || ': ' || left(res, 400), ' | ') from fz where what = 'ladder_rules' and i in (8, 10, 12, 17, 18)));
select pg_temp.check('S8: a "spin" that is not an object reads as the default table; entries that cannot be read never win',
  (select res::jsonb->'spin' = '{"g2":[{"usd":1,"pct":20}],"g3":[{"usd":1,"pct":20},{"usd":2,"pct":10}],"g4":[{"usd":3,"pct":25},{"usd":5,"pct":10}],"g5":[{"usd":3,"pct":28},{"usd":5,"pct":12}]}'::jsonb
   from fz where what = 'ladder_rules' and i = 4)
  and (select res::jsonb->'spin' = '{"g3":"x","g2":7}'::jsonb from fz where what = 'ladder_rules' and i = 5),
  (select left(res, 300) from fz where what = 'ladder_rules' and i = 4));
-- (the last junk row is still in place here) NaN / Infinity prizes and chances: before the fix they read as
-- "always wins the tier's largest prize"; they must lose on every roll.
update public.ladder_settings set rules = '{"spin":{"g3":[{"usd":"NaN","pct":"NaN"}],"g2":[{"usd":"Infinity","pct":"Infinity"}],"g4":[{"usd":"NaN","pct":50}],"g5":[{"usd":3,"pct":"NaN"},{"usd":5,"pct":"Infinity"}]}}'::jsonb;
select pg_temp.check('S8: a NaN or Infinity prize or chance never wins (every roll loses) and shows no prize on the wheel',
  not exists (select 1 from (values ('g2'), ('g3'), ('g4'), ('g5')) g(id), (values (0::numeric), (0.1), (0.5), (0.999)) x(roll) where app_private.spin_prize(g.id, x.roll) <> 0)
  and app_private.spin_prizes('g2') = '[]'::jsonb and app_private.spin_prizes('g3') = '[]'::jsonb and app_private.spin_prizes('g5') = '[]'::jsonb,
  (select string_agg(g.id || '@' || x.roll || '=' || app_private.spin_prize(g.id, x.roll), ' ') from (values ('g2'), ('g3'), ('g4'), ('g5')) g(id), (values (0::numeric), (0.5)) x(roll)));
update public.ladder_settings set rules = '{"spin":{"g3":[{"usd":99,"pct":1e9}]}}'::jsonb;
select pg_temp.check('S8: a huge prize with a huge chance is still only the tier''s largest prize (tier 3: +2)', app_private.spin_prize('g3', 0.999) = 2 and app_private.spin_prizes('g3') = '[2]'::jsonb);
-- A borrower's own loan request goes through under a junk settings row.
update public.ladder_settings set rules = '{"early_min_days":1e12,"sure":{"notches_for_bump":"NaN"}}'::jsonb;
grant select, insert on public.loans to authenticated;
do $$
declare v_err text := 'ok';
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', pg_temp.u(27035)::text, true);
  begin
    set local role authenticated;
    insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(2703599), pg_temp.u(27035), 1);
  exception when others then v_err := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into fz values (99, 'bad row', 'borrower insert', v_err);
end $$;
select pg_temp.check('S8: a borrower''s own loan request goes through under a junk settings row (and its tier is still saved for the team)',
  (select res = 'ok' from fz where i = 99) and pg_temp.rt(2703599) = 3, (select res from fz where i = 99));
update public.ladder_settings set rules = '{}'::jsonb;
-- S10: "told once" is a column on the claim row, null until the message went out; reserving it is one statement.
create temp table told (step text, n integer);
select pg_temp.mk(27060, '15k_23k');
insert into public.limit_claims (id, user_id, amount, source) values ('00000000-0000-4000-8000-000000027060', pg_temp.u(27060), 1, 'step');
insert into told select 'new row', count(*) from public.limit_claims where id = '00000000-0000-4000-8000-000000027060' and told_at is null;
with r as (update public.limit_claims set told_at = now() where id = '00000000-0000-4000-8000-000000027060' and told_at is null and claimed_at is null returning 1)
insert into told select 'first reserve', count(*) from r;
with r as (update public.limit_claims set told_at = now() where id = '00000000-0000-4000-8000-000000027060' and told_at is null and claimed_at is null returning 1)
insert into told select 'second reserve', count(*) from r;
select pg_temp.check('S10: a claim row starts untold; the first reserve takes it, a second one gets nothing',
  (select n from told where step = 'new row') = 1 and (select n from told where step = 'first reserve') = 1 and (select n from told where step = 'second reserve') = 0,
  (select string_agg(step || '=' || n, ', ') from told));
create temp table told_seen (step text, j jsonb);
grant all on told_seen to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(27060));
insert into told_seen select 'waiting', public.my_limit_claims();
insert into told_seen select 'claim', public.claim_limit_increase();
reset role;
select pg_temp.as_user(null);
select pg_temp.check('S10: a told raise is claimed as before, and the borrower''s own answers never carry told_at',
  (select (j->>'total')::numeric = 1 and j::text not like '%told%' from told_seen where step = 'waiting')
  and (select (j->>'claimed')::numeric = 1 and j::text not like '%told%' from told_seen where step = 'claim'),
  (select string_agg(step || '=' || j::text, ' | ') from told_seen));
delete from public.limit_claims where id = '00000000-0000-4000-8000-000000027060';
select pg_temp.check('settings: the table is closed to borrowers', not has_table_privilege('authenticated', 'public.ladder_settings', 'select')
  and not has_table_privilege('authenticated', 'public.limit_sure_state', 'select') and not has_table_privilege('authenticated', 'public.limit_claims', 'select')
  and not has_table_privilege('anon', 'public.limit_claims', 'select'));

-- V6. Indonesia keeps today's rules: the old ceiling answer, no tier, +$10 steps, no claims, no sure path
select pg_temp.mk(27040, 'under_200'); update public.users set market = 'ID' where id = pg_temp.u(27040);
select pg_temp.mk(27041, null); update public.users set market = 'ID' where id = pg_temp.u(27041);
select pg_temp.screening(27041, pg_temp.slip(30000, 30));
select pg_temp.check('Indonesia: limit_ceiling is the old function''s answer plus "group": null (35 / 60), whatever proof there is',
  pg_temp.c(27040)::text = (public.old_limit_ceiling(pg_temp.u(27040)) || jsonb_build_object('group', null))::text
  and pg_temp.c(27041)::text = (public.old_limit_ceiling(pg_temp.u(27041)) || jsonb_build_object('group', null))::text
  and (pg_temp.c(27040)->>'ceiling')::numeric = 35 and (pg_temp.c(27041)->>'ceiling')::numeric = 60, pg_temp.c(27041)::text);
select pg_temp.loan(270411, 27041, timestamptz '2026-12-10 10:00+08');
create temp table v6 as select pg_temp.ap(270411, 'step', 15, 25, null, timestamptz '2026-12-28 10:00+08') as r;
select pg_temp.check('Indonesia: a held loan takes the plain +$10 step (15 -> 25), not cut to any monthly cap; the tier kinds are refused; nothing on the sure path; the start amount is not touched',
  (select r->>'status' = 'applied' from v6) and pg_temp.cs(27041) = 25 and not exists (select 1 from public.limit_sure_state where user_id = pg_temp.u(27041))
  and not app_private.apply_group_start(pg_temp.u(27040)) and pg_temp.cs(27040) = 15
  and (app_private.borrower_ceiling_view(pg_temp.u(27041))->>'mode') = 'step', (select r::text from v6));

-- V7. the tier at request time is saved for the loan in the TEAM-ONLY table (for the behaviour dataset;
-- never on the loans row, which the borrower can read), and never changes afterwards
select pg_temp.tier(27050, 3); select pg_temp.loan(270501, 27050, timestamptz '2026-12-10 10:00+08');
select pg_temp.tier(27051, 1); select pg_temp.loan(270511, 27051, timestamptz '2026-12-10 10:00+08');
select pg_temp.mk(27052, '10_14k', 15, 'approved', '2026-08-15+07'); select pg_temp.loan(270521, 27052, timestamptz '2026-12-10 10:00+08');
select pg_temp.loan(270401, 27040, timestamptz '2026-12-10 10:00+08');                                  -- Indonesia
update public.users set monthly_income = '10_14k' where id = pg_temp.u(27050);                          -- now tier 2
update public.loans set loan_amount = 16 where id = pg_temp.l(270501);                                  -- a later update of the loan does not touch it
select pg_temp.check('tier at request: 3 for a tier 3 borrower (kept when their tier and the loan change later), 1 for tier 1, 2 for a plain sign-up answer, no row for a legacy joiner and for Indonesia',
  pg_temp.rt(270501) = 3 and pg_temp.rt(270511) = 1 and pg_temp.rt(3001) = 2 and pg_temp.rt(270521) is null and pg_temp.rt(270401) is null
  and (select count(*) = 1 from public.loan_request_tiers where loan_id = pg_temp.l(270501)),
  concat_ws(',', coalesce(pg_temp.rt(270501)::text, 'null'), coalesce(pg_temp.rt(270511)::text, 'null'), coalesce(pg_temp.rt(270521)::text, 'null')));
select pg_temp.check('M1: public.loans has NO tier column (a borrower reads their own loans row), and the tier table is closed: row level security on, no policy, nothing granted to borrowers or to everyone',
  not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'loans' and c.column_name ~* 'tier|group')
  and (select c.relrowsecurity from pg_class c where c.oid = 'public.loan_request_tiers'::regclass)
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'loan_request_tiers')
  and not has_table_privilege('authenticated', 'public.loan_request_tiers', 'select') and not has_table_privilege('anon', 'public.loan_request_tiers', 'select')
  and not has_table_privilege('authenticated', 'public.loan_request_tiers', 'insert')
  and not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name = 'loan_request_tiers' and g.grantee in ('PUBLIC', 'anon', 'authenticated'))
  and not has_function_privilege('authenticated', 'app_private.save_loan_request_tier(uuid, uuid)', 'execute'));
select app_private.save_loan_request_tier(null, pg_temp.u(27050));
select app_private.save_loan_request_tier(pg_temp.l(270599), null);
select app_private.save_loan_request_tier(pg_temp.l(270501), pg_temp.u(27051));        -- a second call for a loan that has its row
select pg_temp.check('M1: saving the tier never raises and saves nothing without a loan or a borrower; a loan''s row is written once and kept',
  not exists (select 1 from public.loan_request_tiers where loan_id = pg_temp.l(270599) or loan_id is null) and pg_temp.rt(270501) = 3);

-- V8 / M2. TIER 1 NEVER GROWS BY ANY PATH, with or without a team-set number (the reviewer's g1 / g2).
-- 29061: tier 1 by what they said, the team set the number 40 (no tier named). 29062: the TEAM named tier 1,
-- number 40. 29063: tier 1, no team number.
select pg_temp.tier(29061, 1, 20); insert into public.borrower_limit_ceilings (user_id, ceiling_usd, note) values (pg_temp.u(29061), 40, 'team');
select pg_temp.tier(29062, 4, 20); insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id, note) values (pg_temp.u(29062), 40, 'g1', 'team');
select pg_temp.tier(29063, 1, 20);
select pg_temp.check('M2: tier 1 has an explicit zero cap (one row: $0 a month, $0 a step, $0 a prize), with a team number, with the tier named by the team, and without; the ceiling still reads 40 / 40 / 20',
  (select bool_and((select count(*) = 1 and bool_and(b.budget_usd = 0 and b.step_usd = 0 and b.early_max = 0) from app_private.growth_budget(pg_temp.c(n)) b)
                   and not app_private.grows_on_tier(pg_temp.c(n)) and pg_temp.c(n)->>'group' = 'g1') from unnest(array[29061, 29062, 29063]) n)
  and (pg_temp.c(29061)->>'ceiling')::numeric = 40 and (pg_temp.c(29062)->>'ceiling')::numeric = 40 and (pg_temp.c(29063)->>'ceiling')::numeric = 20,
  pg_temp.c(29061)::text);
select pg_temp.check('M2: the tiers still do not apply to legacy joiners and Indonesia (no row at all), and tiers 2 to 5 grow',
  not exists (select 1 from app_private.growth_budget(pg_temp.c(27052))) and not exists (select 1 from app_private.growth_budget(pg_temp.c(27040)))
  and app_private.grows_on_tier(pg_temp.c(27030)));
select pg_temp.check('M2: what a tier 1 borrower''s app sees is the plain rule (mode step, no monthly numbers, no bar), never a "budget: 0"',
  (select bool_and(v->>'mode' = 'step' and not (v ? 'budget') and not (v ? 'budget_left') and not (v ? 'step') and not (v ? 'prizes') and not (v ? 'notches'))
   from (select app_private.borrower_ceiling_view(pg_temp.u(n)) v from unnest(array[29061, 29062, 29063]) n) x),
  app_private.borrower_ceiling_view(pg_temp.u(29061))::text);
-- a held full-limit loan, paid on time
select pg_temp.loan(290610 + k, 29060 + k, timestamptz '2026-12-10 10:00+08', 20) from generate_series(1, 3) k;
create temp table m2a as select k, pg_temp.tr(290610 + k, interval '20 days', 0) as r from generate_series(1, 3) k;
select pg_temp.check('M2: a tier 1 borrower''s held, on-time, full-limit loan earns nothing (none / tier1), team number or not; nothing counted on the sure path',
  (select bool_and(r->>'status' = 'none' and r->>'reason' = 'tier1' and not (r ? 'sure')) from m2a)
  and pg_temp.cs(29061) = 20 and pg_temp.cs(29062) = 20 and pg_temp.cs(29063) = 20
  and not exists (select 1 from public.limit_sure_state where user_id in (pg_temp.u(29061), pg_temp.u(29062), pg_temp.u(29063))),
  (select jsonb_agg(r)::text from m2a));
select pg_temp.check('M2: the sure path gives tier 1 nothing: no notch, no guaranteed +$1, no counted repayment, and a saved +$1 does not land',
  (select bool_and(app_private.sure_notch_at(pg_temp.u(n), 'spin', gen_random_uuid(), timestamptz '2026-12-30 12:00+08') is null
     and app_private.sure_notch_at(pg_temp.u(n), 'game', gen_random_uuid(), timestamptz '2026-12-30 12:00+08') is null
     and app_private.sure_bump_at(pg_temp.u(n), 'notches', null, timestamptz '2026-12-30 12:00+08') is null
     and app_private.sure_bump_at(pg_temp.u(n), 'repaid', null, timestamptz '2026-12-30 12:00+08', true) is null
     and not app_private.sure_room_at(pg_temp.u(n), timestamptz '2026-12-30 12:00+08')) from unnest(array[29061, 29062, 29063]) n)
  and app_private.sure_repaid_at(pg_temp.l(290611), timestamptz '2026-12-30 12:00+08') is null
  and not exists (select 1 from public.limit_sure_events where user_id in (pg_temp.u(29061), pg_temp.u(29062), pg_temp.u(29063)))
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id in (pg_temp.u(29061), pg_temp.u(29062), pg_temp.u(29063))));
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(29061)), (pg_temp.u(29063));
select pg_temp.check('M2: a +$1 saved for a tier 1 borrower before (the old Shark bonus) does not land, with a team number of 40 or without; it stays saved',
  not app_private.land_banked_at(pg_temp.u(29061), timestamptz '2026-12-30 12:00+08') and not app_private.land_banked_at(pg_temp.u(29063), timestamptz '2026-12-30 12:00+08')
  and pg_temp.banked(29061) and pg_temp.banked(29063) and pg_temp.cs(29061) = 20 and pg_temp.cs(29063) = 20);
-- waiting spins (the reviewer's U1 / U2): a first-rules spin (+5 and a saved +1) from a loan funded before the
-- switch, opened by the hourly job AFTER the switch; and a won tier spin whose borrower is tier 1 now
select pg_temp.loan(290621, 29061, timestamptz '2026-12-01 10:00+08', 20); select pg_temp.wait_row(290621, 29061, 5, 1, 20, timestamptz '2026-12-29 10:00+08', 'spin');
select pg_temp.loan(290622, 29062, timestamptz '2026-12-10 10:00+08', 20); select pg_temp.wait_row(290622, 29062, 2, 0, 20, timestamptz '2026-12-29 10:00+08', 'early');
select pg_temp.loan(290623, 29063, timestamptz '2026-12-01 10:00+08', 20); select pg_temp.wait_row(290623, 29063, 5, 1, 20, timestamptz '2026-12-29 10:00+08', null);
select pg_temp.as_user(pg_temp.u(29061));
create temp table m2n as select app_private.next_limit_spin_at(pg_temp.u(29061), timestamptz '2026-12-28 12:00+08') as card;
select pg_temp.as_user(null);
delete from public.test_http;
create temp table m2u as select app_private.unlock_limit_spins_at(timestamptz '2026-12-30 12:00+08') as done;
select pg_temp.check('M2: a tier 1 borrower''s waiting spin is closed with no raise and no wheel when the hourly job reaches it: a first-rules +5 and saved +1 with a team number of 40 (20 stays 20, it gave 26 before), a won tier spin of someone the team named tier 1, and the same without a team number; no countdown card; the saved +$1s did not land in that run either',
  pg_temp.cs(29061) = 20 and pg_temp.cs(29062) = 20 and pg_temp.cs(29063) = 20
  and (select count(*) = 3 and bool_and(s.applied_at = timestamptz '2026-12-30 12:00+08' and s.to_limit = s.from_limit and s.seen_at is not null and s.held_since is null)
       from public.limit_boost_spins s where s.loan_id in (pg_temp.l(290621), pg_temp.l(290622), pg_temp.l(290623)))
  and (select card is null from m2n) and pg_temp.banked(29061) and pg_temp.banked(29063)
  and not exists (select 1 from public.limit_claims where user_id in (pg_temp.u(29061), pg_temp.u(29062), pg_temp.u(29063)))
  and not exists (select 1 from public.limit_budget_extras where user_id in (pg_temp.u(29061), pg_temp.u(29062), pg_temp.u(29063))),
  (select jsonb_agg(to_jsonb(s))::text from public.limit_boost_spins s where s.loan_id in (pg_temp.l(290621), pg_temp.l(290622), pg_temp.l(290623))));
-- the last line of defence, and the one thing that does move a tier 1 limit
create temp table m2g as select app_private.grant_raise_at(pg_temp.u(29061), 1, 'game', null, timestamptz '2026-12-30 12:00+08', true) as claim_on,
  app_private.grant_raise_at(pg_temp.u(29062), 3, 'spin', null, timestamptz '2026-12-30 12:00+08', false) as claim_off;
select pg_temp.check('M2: the one writer of earned raises itself gives tier 1 nothing (no claim row, no limit change), whoever calls it',
  (select claim_on is null and claim_off is null from m2g) and pg_temp.cs(29061) = 20 and pg_temp.cs(29062) = 20
  and not exists (select 1 from public.limit_claims where user_id in (pg_temp.u(29061), pg_temp.u(29062))));
create temp table m2s as select public.admin_shift_limit(pg_temp.u(29061), 20, 21, pg_temp.u(99), 'trusted') as with_number,
  public.admin_shift_limit(pg_temp.u(29063), 20, 21, pg_temp.u(99), 'trusted') as without_number;
select pg_temp.check('M2: only the team''s +1 level button moves a tier 1 limit, and only under the team''s number: 20 -> 21 with the number 40; refused at the ceiling without one',
  (select with_number->>'status' = 'applied' and without_number->>'status' = 'ceiling' from m2s) and pg_temp.cs(29061) = 21 and pg_temp.cs(29063) = 20,
  (select with_number::text || ' ' || without_number::text from m2s));

-- V9 / S5. ON TIME IS REQUIRED TO GROW, on every rule, for everyone who joined from 2026-09-01 (Indonesia
-- excepted, D1 below), also for a loan funded BEFORE the switch (the reviewer's e4: E7, E7c, E7d). Each loan here is at the full limit ($15),
-- funded for 14 days and repaid on day 24 = 10 days late, well inside "its second half".
create or replace function pg_temp.late(p_loan int, p int, p_funded timestamptz, p_kind text, p_step numeric, p_drawn numeric, p_held interval default '24 days') returns jsonb language plpgsql as $$
begin
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_at, repayment_status)
  values (pg_temp.l(p_loan), pg_temp.u(p), 15, 'Lent', p_funded, p_funded + interval '14 days', p_funded + p_held, 'Paid');
  return app_private.apply_loan_progression_roll_at(pg_temp.l(p_loan), p_kind, 15, p_step, p_drawn, p_funded + p_held, 0);
end $$;
create temp table s5 (name text, r jsonb, cs numeric);
select pg_temp.mk(29501, '10_14k', 15, 'approved', '2026-08-01+07');                                    -- legacy joiner
insert into s5 select 'legacy, step, late', pg_temp.late(295011, 29501, '2026-12-10 10:00+08', 'step', 25, null), pg_temp.cs(29501);
select pg_temp.tier(29502, 4);                                                                           -- tier 4, loan funded BEFORE the switch (the step rule then)
insert into s5 select 'tier 4, funded before the switch, step, late', pg_temp.late(295021, 29502, '2026-11-29 10:00+08', 'step', 25, null), pg_temp.cs(29502);
select pg_temp.tier(29503, 4);                                                                           -- tier 4, loan funded after the switch (the tier rule)
insert into s5 select 'tier 4, tier rule, late', pg_temp.late(295031, 29503, '2026-12-10 10:00+08', 'full', null, null), pg_temp.cs(29503);
select pg_temp.mk(29504, 'under_200', 15);                                                               -- first spin ladder (joined November, low answer), loan funded 2026-11-30
insert into s5 select 'first spin ladder, spin, late', pg_temp.late(295041, 29504, '2026-11-30 10:00+08', 'spin', null, 4), pg_temp.cs(29504);
select pg_temp.mk(29505, null, 15, 'approved', '2026-10-15+07'); update public.users set market = 'ID' where id = pg_temp.u(29505);   -- Indonesia, joined October 2026
insert into s5 select 'Indonesia joined October, step, late', pg_temp.late(295051, 29505, '2026-12-10 10:00+08', 'step', 25, null), pg_temp.cs(29505);
select pg_temp.mk(29506, null, 15, 'approved', '2026-10-15+07'); update public.users set market = 'ID' where id = pg_temp.u(29506);   -- a second Indonesian borrower, for the on-time loan
-- D1: the Indonesian borrower who joined in October asks for the legacy joiners' bigger step (15 -> 35): refused loudly, nothing written
create temp table d1big (err text);
do $$ begin
  begin
    perform pg_temp.late(295061, 29506, '2026-12-09 10:00+08', 'step', 35, null);
    insert into d1big values ('no error');
  exception when others then insert into d1big values (sqlstate);
  end;
end $$;
-- the same non-legacy borrowers again, this time ON TIME (repaid on day 12 of 14, in the second half)
insert into s5 select 'tier 4, funded before the switch, step, on time', pg_temp.late(295022, 29502, '2026-11-30 10:00+08', 'step', 25, null, '12 days'), pg_temp.cs(29502);
insert into s5 select 'tier 4, tier rule, on time', pg_temp.late(295032, 29503, '2027-02-10 10:00+08', 'full', null, null, '12 days'), pg_temp.cs(29503);
insert into s5 select 'first spin ladder, spin, on time', pg_temp.late(295042, 29504, '2026-11-30 11:00+08', 'spin', null, 4, '12 days'), pg_temp.cs(29504);
insert into s5 select 'Indonesia joined October, step, on time', pg_temp.late(295062, 29506, '2026-12-11 10:00+08', 'step', 25, null, '12 days'), pg_temp.cs(29506);
select pg_temp.check('S5: a LEGACY joiner (before 2026-09-01) keeps today''s rule: a loan repaid 10 days late in its second half still takes the +$10 step (15 -> 25)',
  (select r->>'status' = 'applied' and cs = 25 from s5 where name = 'legacy, step, late'), (select r::text from s5 where name = 'legacy, step, late'));
select pg_temp.check('S5: everyone else needs an on-time repayment, on EVERY rule: a late step on a loan funded before the switch, a late tier-rule loan and a late first-rules spin all answer none / late (15 stays 15; they answered "applied" or "waiting" before), recorded on the loan',
  (select count(*) = 3 and bool_and(r->>'status' = 'none' and r->>'reason' = 'late' and cs = 15) from s5 where name like '%, late' and name not like 'legacy%' and name not like 'Indonesia%')
  and pg_temp.mark(295021) = 'none' and pg_temp.mark(295031) = 'none' and pg_temp.mark(295041) = 'none'
  and pg_temp.spins(295041) = 0
  and not exists (select 1 from public.limit_claims where user_id in (pg_temp.u(29502), pg_temp.u(29503), pg_temp.u(29504)) and earned_at < timestamptz '2026-12-25'),
  (select jsonb_agg(jsonb_build_object(name, r))::text from s5 where name like '%, late'));
-- D1 (owner, 2026-11-30): Indonesia is exempt from the on-time requirement, whenever they joined.
select pg_temp.check('D1: an INDONESIAN borrower (users.market = ID) who joined in October 2026 keeps today''s rule: a loan repaid 10 days late in its second half still takes the +$10 step (15 -> 25), written straight onto the limit (a step marker, no waiting claim, nothing on the sure path)',
  (select r->>'status' = 'applied' and (r->>'from_limit')::numeric = 15 and (r->>'to_limit')::numeric = 25 and not coalesce((r->>'claim')::boolean, false) and cs = 25
   from s5 where name = 'Indonesia joined October, step, late')
  and pg_temp.mark(295051) = 'step'
  and not exists (select 1 from public.limit_claims where user_id = pg_temp.u(29505))
  and not exists (select 1 from public.limit_sure_state where user_id = pg_temp.u(29505)),
  (select r::text || ' cs=' || cs from s5 where name = 'Indonesia joined October, step, late'));
select pg_temp.check('D1: "legacy" for the bigger old step is still the join date alone: an Indonesian borrower who joined in October asking for 15 -> 35 is refused (22023), nothing written',
  (select err = '22023' from d1big) and pg_temp.mark(295061) is null, (select err from d1big));
select pg_temp.check('S5: the same borrowers paying ON TIME grow as before (a step, the tier''s step, a spin, a step)',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric > (r->>'from_limit')::numeric from s5 where name = 'tier 4, funded before the switch, step, on time')
  and (select r->>'status' = 'applied' and r->>'kind' = 'full' from s5 where name = 'tier 4, tier rule, on time')
  and (select r->>'status' in ('applied', 'waiting') and (r->>'spin')::boolean from s5 where name = 'first spin ladder, spin, on time')
  and (select r->>'status' = 'applied' and cs = 25 from s5 where name = 'Indonesia joined October, step, on time'),
  (select jsonb_agg(jsonb_build_object(name, r))::text from s5 where name like '%on time'));
create temp table s5b as select app_private.apply_loan_progression_roll_at(pg_temp.l(295021), 'step', 15, 25, null, timestamptz '2027-01-15 10:00+08', 0) as r;
select pg_temp.check('S5: a late loan run again changes nothing (already; nothing raised)', (select r->>'status' = 'already' from s5b) and pg_temp.mark(295021) = 'none',
  (select r::text from s5b));

-- ════ W. limit increases are CLAIMED (spec 6p): the switch ON ════════════════════════════════════════════
-- S3: only 'on' is on. A missing row, 'off' and anything else read OFF.
create temp table s3switch (what text, is_on boolean);
delete from public.telegram_bot_settings where key = 'limit_claims';
insert into s3switch select 'missing', app_private.limit_claims_on();
insert into public.telegram_bot_settings (key, value) values ('limit_claims', 'off');
insert into s3switch select 'off', app_private.limit_claims_on();
update public.telegram_bot_settings set value = 'yes' where key = 'limit_claims';
insert into s3switch select 'yes', app_private.limit_claims_on();
update public.telegram_bot_settings set value = '' where key = 'limit_claims';
insert into s3switch select 'empty', app_private.limit_claims_on();
update public.telegram_bot_settings set value = ' ON ' where key = 'limit_claims';
insert into s3switch select 'ON with spaces', app_private.limit_claims_on();
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
insert into s3switch select 'on', app_private.limit_claims_on();
select pg_temp.check('S3: the claims switch: a MISSING row reads OFF (it read on before), so do "off", an empty value and any other word; only "on" is on',
  (select array_agg(what || '=' || is_on order by what) from s3switch) = array['ON with spaces=true', 'empty=false', 'missing=false', 'off=false', 'on=true', 'yes=false'],
  (select string_agg(what || '=' || is_on, ', ' order by what) from s3switch));
-- with the row missing a raise is applied at once (never left waiting for a button that may not be live)
delete from public.telegram_bot_settings where key = 'limit_claims';
select pg_temp.tier(28088, 4);
create temp table s3grant as select app_private.grant_raise_at(pg_temp.u(28088), 1, 'game', null, timestamptz '2026-12-09 12:00+08', true) as claim_id;
select pg_temp.check('S3: with the row missing an earned raise goes straight onto the limit (15 -> 16), no waiting claim',
  (select claim_id is null from s3grant) and pg_temp.cs(28088) = 16 and app_private.pending_claims(pg_temp.u(28088)) = 0);
insert into public.telegram_bot_settings (key, value) values ('limit_claims', 'on');
select pg_temp.check('claims: the switch reads on', app_private.limit_claims_on());
delete from public.test_http;
-- W1. earn -> the limit does not move -> claim -> it does
select pg_temp.tier(28001, 3); select pg_temp.loan(280011, 28001, timestamptz '2026-12-10 10:00+08'); select pg_temp.loan(280012, 28001, timestamptz '2026-12-10 11:00+08');
create temp table w1 as select pg_temp.tr(280011, interval '20 days', 0.999) as r;
select pg_temp.check('claims: a held loan EARNS the step (+5): the answer says applied with claim true, a marker is written, the stored limit stays 15, one waiting row (5, source step, the loan as ref)',
  (select r->>'status' = 'applied' and (r->>'claim')::boolean and (r->>'from_limit')::numeric = 15 and (r->>'to_limit')::numeric = 20 from w1)
  and pg_temp.cs(28001) = 15 and pg_temp.mark(280011) = 'step'
  and (select count(*) = 1 and max(amount) = 5 and max(source) = 'step' and bool_and(claimed_at is null and ref = pg_temp.l(280011)) from public.limit_claims where user_id = pg_temp.u(28001)),
  (select r::text from w1));
select pg_temp.check('claims: the month is charged when the raise is EARNED: 5 of 5 used while it waits, budget_left 0',
  app_private.spin_budget_used(pg_temp.u(28001), timestamptz '2026-12-30 12:00+08', null, true) = 5
  and (app_private.borrower_ceiling_view(pg_temp.u(28001))->>'budget_left')::numeric = 0);
select pg_temp.check('claims: the message goes out when it is earned: one limit_up call with claim true, the amount and the claim id; the plain "limit went up" message is not sent',
  (select count(*) = 1 and bool_and((body->>'claim')::boolean and (body->>'amount')::numeric = 5 and body->>'userId' = pg_temp.u(28001)::text
          and body->>'claimId' = (select id::text from public.limit_claims where user_id = pg_temp.u(28001))
          and (body->>'from')::numeric = 15 and (body->>'to')::numeric = 20)
   from public.test_http where body->>'action' = 'limit_up'), (select jsonb_agg(body)::text from public.test_http));
create temp table w1b as select pg_temp.tr(280012, interval '21 days', 0.999) as r;
select pg_temp.check('claims: waiting to claim never beats the month: a second held loan the same month earns nothing (none / budget), still one waiting row',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from w1b) and (select count(*) = 1 from public.limit_claims where user_id = pg_temp.u(28001)), (select r::text from w1b));
create temp table w1c as select app_private.apply_loan_progression_roll_at(pg_temp.l(280011), 'early', 15, null, null, timestamptz '2026-12-31 10:00+08', 0) as r;
select pg_temp.check('claims: the marker still stops a second earn: the same loan again answers already, still one waiting row',
  (select r->>'status' = 'already' from w1c) and (select count(*) = 1 from public.limit_claims where user_id = pg_temp.u(28001)), (select r::text from w1c));
create temp table claims_seen (name text, v jsonb);
grant all on claims_seen to authenticated;
delete from public.test_http;
set role authenticated;
select pg_temp.as_user(pg_temp.u(28001));
insert into claims_seen select 'waiting', public.my_limit_claims();
insert into claims_seen select 'claim', public.claim_limit_increase();
insert into claims_seen select 'again', public.claim_limit_increase();
insert into claims_seen select 'after', public.my_limit_claims();
reset role;
select pg_temp.check('claims: my_limit_claims shows what is waiting in neutral words (5, "repaid"), no tier, no source name, no chance',
  (select (v->>'total')::numeric = 5 and jsonb_array_length(v->'items') = 1 and v->'items'->0->>'what' = 'repaid' and (v->'items'->0->>'amount')::numeric = 5
     and not (v::text ~ 'g[1-5]|tier|step|source|pct') from claims_seen where name = 'waiting'), (select v::text from claims_seen where name = 'waiting'));
select pg_temp.check('claims: claim -> the limit goes up (15 -> 20), {claimed 5, new_limit 20, remaining 0}; the row keeps when and from / to',
  (select v = jsonb_build_object('claimed', 5, 'new_limit', 20, 'remaining', 0) from claims_seen where name = 'claim') and pg_temp.cs(28001) = 20
  and (select claimed_at is not null and from_limit = 15 and to_limit = 20 from public.limit_claims where user_id = pg_temp.u(28001)), (select v::text from claims_seen where name = 'claim'));
select pg_temp.check('claims: a second tap is a no-op (claimed 0, the limit stays 20); nothing is waiting any more',
  (select (v->>'claimed')::numeric = 0 and (v->>'new_limit')::numeric = 20 from claims_seen where name = 'again') and pg_temp.cs(28001) = 20
  and (select (v->>'total')::numeric = 0 and v->'items' = '[]'::jsonb from claims_seen where name = 'after'));
select pg_temp.check('claims: NOTHING is sent when they claim (no limit_up call at all)', not exists (select 1 from public.test_http where body->>'action' = 'limit_up'),
  (select jsonb_agg(body)::text from public.test_http));
-- W2. the limit cap is charged at earn too; claim one by id, then all; someone else's id does nothing
select pg_temp.tier(28002, 2, 23);
select pg_temp.loan(280020 + i, 28002, timestamptz '2026-12-10 10:00+08' + (i || ' hours')::interval, 23) from generate_series(1, 3) i;
create temp table w2 as select i, pg_temp.tr(280020 + i, interval '20 days', 0.999) as r from generate_series(1, 3) i order by i;
select pg_temp.check('claims: tier 2 at 23 (cap 25): two held loans earn +1 each (the earned limit is 25), the third finds the cap reached (none / ceiling) although the stored limit is still 23',
  (select array_agg(r->>'status' order by i) from w2) = array['applied', 'applied', 'none'] and (select r->>'reason' = 'ceiling' from w2 where i = 3)
  and pg_temp.cs(28002) = 23 and app_private.pending_claims(pg_temp.u(28002)) = 2
  and (select (r->>'from_limit')::numeric = 24 and (r->>'to_limit')::numeric = 25 from w2 where i = 2), (select jsonb_agg(r order by i)::text from w2));
create temp table w2id as select id from public.limit_claims where user_id = pg_temp.u(28002) order by earned_at limit 1;
grant select on w2id to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(28001));
insert into claims_seen select 'someone else', public.claim_limit_increase((select id from w2id));
select pg_temp.as_user(pg_temp.u(28002));
insert into claims_seen select 'one', public.claim_limit_increase((select id from w2id));
insert into claims_seen select 'one again', public.claim_limit_increase((select id from w2id));
insert into claims_seen select 'all', public.claim_limit_increase();
select pg_temp.as_user(null);
create temp table w2x (failed boolean);
grant all on w2x to authenticated;
do $$ begin perform public.claim_limit_increase(); insert into w2x values (false); exception when others then insert into w2x values (true); end $$;
reset role;
select pg_temp.check('claims: another borrower''s claim id does nothing (claimed 0); signed out is refused; anon cannot call either function',
  (select (v->>'claimed')::numeric = 0 from claims_seen where name = 'someone else') and (select failed from w2x)
  and not has_function_privilege('anon', 'public.claim_limit_increase(uuid)', 'execute') and not has_function_privilege('anon', 'public.my_limit_claims()', 'execute')
  and has_function_privilege('authenticated', 'public.claim_limit_increase(uuid)', 'execute'));
select pg_temp.check('claims: one by its id (23 -> 24, 1 remaining), the same id again nothing, then all (24 -> 25, 0 remaining)',
  (select v = jsonb_build_object('claimed', 1, 'new_limit', 24, 'remaining', 1) from claims_seen where name = 'one')
  and (select (v->>'claimed')::numeric = 0 and (v->>'remaining')::numeric = 1 from claims_seen where name = 'one again')
  and (select v = jsonb_build_object('claimed', 1, 'new_limit', 25, 'remaining', 0) from claims_seen where name = 'all') and pg_temp.cs(28002) = 25);
-- W3. spins, the sure path and the bank earn claims too; what they may borrow is the stored limit only
select pg_temp.tier(28003, 4);
select pg_temp.loan(280031, 28003, timestamptz '2026-12-10 10:00+08'); select pg_temp.loan(280032, 28003, timestamptz '2026-12-19 10:00+08');
insert into public.limit_sure_state (user_id, notches, repaid_count) values (pg_temp.u(28003), 4, 0);
create temp table w3 (name text, r jsonb);
insert into w3 select 'won spin', pg_temp.tr(280031, interval '8 days', 0);
insert into w3 select 'lost spin, 5th notch', pg_temp.tr(280032, interval '8 days', 0.999);
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(28003));
insert into w3 select 'unlock', to_jsonb(app_private.unlock_limit_spins_at(timestamptz '2026-12-28 12:00+08'));
select pg_temp.check('claims: a won spin (+3), the 5th-notch guaranteed +1 and a banked +1 landing are each a waiting row (spin 3, sure 1, bank 1); the stored limit is still 15; 5 of the month''s 10 are used',
  pg_temp.cs(28003) = 15
  and (select array_agg(source || ':' || amount order by earned_at, source) from public.limit_claims where user_id = pg_temp.u(28003)) = array['spin:3', 'sure:1', 'bank:1']
  and app_private.spin_budget_used(pg_temp.u(28003), timestamptz '2026-12-28 12:00+08', null, true) = 5
  and (select (r->>'claim')::boolean from w3 where name = 'won spin') and (select (r->'notch'->'bump'->>'claim')::boolean from w3 where name = 'lost spin, 5th notch'),
  (select jsonb_agg(to_jsonb(c))::text from public.limit_claims c where c.user_id = pg_temp.u(28003)));
select pg_temp.check('claims: the saved numbers read from the limit they had EARNED (15 -> 18 for the spin), and the request gate still reads the stored limit: 16 refused, 15 accepted',
  (select from_limit = 15 and to_limit = 18 from public.limit_boost_spins where loan_id = pg_temp.l(280031)) and app_private.effective_limit((select cs from public.users where id = pg_temp.u(28003))) = 15);
grant select, insert on public.loans to authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select pg_temp.ask('unclaimed asks 16', 28003, 16);
select pg_temp.ask('unclaimed asks 15', 28003, 15);
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.check('claims: a waiting raise is not usable until claimed: asking for 16 is refused, 15 is accepted',
  (select failed from asks where name = 'unclaimed asks 16') and (select not failed from asks where name = 'unclaimed asks 15'),
  (select string_agg(name || ':' || coalesce(msg, 'ok'), ' | ') from asks where name like 'unclaimed%'));
select pg_temp.check('tier at request, inside the BORROWER''S OWN insert (their role cannot reach app_private; the trigger function is security definer): the request went through and the tier (4) was saved in the team-only table',
  not has_schema_privilege('authenticated', 'app_private', 'usage')
  and (select count(*) = 1 and max(t.tier) = 4 and max(l.limit_when_requested) = 15
       from public.loans l left join public.loan_request_tiers t on t.loan_id = l.id
       where l.borrower_user_id = pg_temp.u(28003) and l.loan_status = 'Requested'));
-- M1. Nothing a borrower can read carries a tier: their own loans row, what the payment function hands
-- back, and every answer of the borrower-callable functions of this file (tiers 1 to 5, a legacy joiner).
create temp table m1leak (who text, what text, v jsonb);
grant all on m1leak to authenticated;
select pg_temp.tier(28091, 1, 20); select pg_temp.tier(28092, 2, 10); select pg_temp.tier(28093, 3); select pg_temp.tier(28094, 4); select pg_temp.tier(28095, 5);
select pg_temp.mk(28096, '10_14k', 20, 'approved', '2026-08-15+07');
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id, note) values (pg_temp.u(28095), 70, 'g5', 'team');
-- each of them earned something that waits, so the claim answers are real ones
select pg_temp.loan(280900 + n, 28090 + n, timestamptz '2026-12-10 10:00+08', case n when 2 then 10 else 15 end) from generate_series(2, 5) n;
select pg_temp.tr(280900 + n, interval '20 days', 0.5) from generate_series(2, 5) n;
update public.users set is_world_id = 'ACTIVE' where id in (select pg_temp.u(28090 + n) from generate_series(1, 6) n);
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
do $$
declare n int;
begin
  for n in 1..6 loop
    perform set_config('request.jwt.claim.sub', pg_temp.u(28090 + n)::text, false);
    set local role authenticated;
    insert into public.loans (borrower_user_id, loan_amount, total_repayment_amount) values (pg_temp.u(28090 + n), 1, 1.1);
    insert into m1leak select n::text, 'own loans row', to_jsonb(l) from public.loans l where l.borrower_user_id = pg_temp.u(28090 + n);
    insert into m1leak values (n::text, 'my_limit_ceiling', public.my_limit_ceiling()), (n::text, 'my_limit_notice', public.my_limit_notice()),
      (n::text, 'my_limit_claims', public.my_limit_claims()), (n::text, 'my_next_limit_spin', coalesce(public.my_next_limit_spin(), '{}'::jsonb)),
      (n::text, 'claim_limit_increase', public.claim_limit_increase()), (n::text, 'claim_limit_increase again', public.claim_limit_increase());
    reset role;
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
select set_config('request.jwt.claims', '', false);
-- what the payment function hands back (the server passes this loan row on to the borrower's app)
update public.loans set loan_status = 'Lent', funded_at = now() - interval '9 days', due_date = now() + interval '20 days'
where borrower_user_id in (select pg_temp.u(28090 + n) from generate_series(1, 6) n) and loan_status = 'Requested';
insert into m1leak select 'pay', 'record_loan_payment', public.record_loan_payment(l.id, 'repay', l.borrower_user_id, array['0xm1' || l.id::text], '0xm1' || l.id::text, 1100000, '0x00000000000000000000000000000000000000c1')
from public.loans l where l.borrower_user_id in (select pg_temp.u(28090 + n) from generate_series(1, 6) n) and l.loan_amount = 1;
select pg_temp.check('M1: the leak detector itself works (it flags a tier key, a group key, a tier id, a team name; it passes a plain answer)',
  pg_temp.leaks('{"tier_when_requested":3}') and pg_temp.leaks('{"a":{"group":"x"}}') and pg_temp.leaks('{"x":"g3"}') and pg_temp.leaks('{"x":["CORE"]}')
  and pg_temp.leaks(app_private.limit_ceiling(pg_temp.u(28093))) and not pg_temp.leaks('{"limit":25,"mode":"budget","prizes":[1,2]}'));
select pg_temp.check('M1: the tier of each of these loans WAS saved for the team (1, 2, 3, 4, 5; none for the legacy joiner)',
  (select array_agg(t.tier order by t.tier) from public.loan_request_tiers t join public.loans l on l.id = t.loan_id
   where l.loan_amount = 1 and l.borrower_user_id in (select pg_temp.u(28090 + n) from generate_series(1, 6) n)) = array[1, 2, 3, 4, 5],
  (select string_agg(t.tier::text, ',' order by t.tier) from public.loan_request_tiers t join public.loans l on l.id = t.loan_id
   where l.loan_amount = 1 and l.borrower_user_id in (select pg_temp.u(28090 + n) from generate_series(1, 6) n)));
select pg_temp.check('M1: nothing a borrower can read carries a tier number, a tier id or a tier name: their own loans row, record_loan_payment''s loan, my_limit_ceiling, my_limit_notice, my_limit_claims, my_next_limit_spin, claim_limit_increase (' || count(*) || ' answers, tiers 1 to 5 and a legacy joiner)',
  count(*) >= 6 * 7 + 6 and count(*) filter (where what = 'record_loan_payment' and v ? 'loan') = 6 and count(*) filter (where what = 'own loans row') >= 6
  and count(*) filter (where what = 'claim_limit_increase' and (v->>'claimed')::numeric > 0) >= 3
  and not exists (select 1 from m1leak x where pg_temp.leaks(x.v)),
  (select string_agg(x.who || ' ' || x.what || ': ' || left(x.v::text, 200), ' | ') from m1leak x where pg_temp.leaks(x.v))) from m1leak;
-- W4. applied directly, never as a claim: the admin +1, a tier's start amount, legacy joiners, Indonesia
delete from public.test_http;
select pg_temp.tier(28004, 4);
create temp table w4 as select public.admin_shift_limit(pg_temp.u(28004), 15, 25, pg_temp.u(99), 'trusted') as r;
select pg_temp.tier(28005, 2); select app_private.apply_group_start(pg_temp.u(28005));
select pg_temp.mk(28006, '10_14k', 20, 'approved', '2026-08-15+07'); select pg_temp.loan(280061, 28006, timestamptz '2026-12-10 10:00+08', 20);
create temp table w4b as select pg_temp.ap(280061, 'step', 20, 40, null, timestamptz '2026-12-28 10:00+08') as r;
select pg_temp.check('claims on: the admin +1 goes straight onto the limit (15 -> 25) with the ordinary "limit went up" message (no claim flag); the start amount is set directly (10); a legacy joiner''s step is applied directly (20 -> 40); no waiting rows for any of them',
  (select r->>'status' = 'applied' from w4) and pg_temp.cs(28004) = 25 and pg_temp.cs(28005) = 10 and pg_temp.cs(28006) = 40
  and (select (r->>'claim')::boolean = false from w4b)
  and not exists (select 1 from public.limit_claims where user_id in (pg_temp.u(28004), pg_temp.u(28005), pg_temp.u(28006)))
  and (select count(*) = 1 and bool_and(not (body ? 'claim') and (body->>'to')::numeric = 25) from public.test_http where body->>'action' = 'limit_up' and body->>'userId' = pg_temp.u(28004)::text),
  (select jsonb_agg(body)::text from public.test_http));
select pg_temp.tier(28007, 4, 55); select pg_temp.loan(280071, 28007, timestamptz '2026-12-10 10:00+08', 55);
create temp table w4c as select pg_temp.tr(280071, interval '20 days', 0.999) as r;
create temp table w4d as select public.admin_shift_limit(pg_temp.u(28007), 55, 65, pg_temp.u(99)) as r;
select pg_temp.check('claims: the admin +1 leaves room for what is waiting: at 55 with +5 earned (cap 60) it answers "ceiling" and changes nothing',
  (select (r->>'to_limit')::numeric = 60 from w4c) and (select r->>'status' = 'ceiling' from w4d) and pg_temp.cs(28007) = 55, (select r::text from w4d));
-- W5. a not-approved borrower is not told; the admin view
select pg_temp.tier(28008, 3); select pg_temp.loan(280081, 28008, timestamptz '2026-12-10 10:00+08');
delete from public.test_http;
create temp table w5 as select pg_temp.tr(280081, interval '20 days', 0.999) as r;
update public.limit_claims set earned_at = now() - interval '5 hours' where user_id = pg_temp.u(28008);
set role authenticated;
select pg_temp.as_user(pg_temp.u(28008));
insert into claims_seen select 'w5', public.claim_limit_increase();
select pg_temp.as_user(pg_temp.u(99));
insert into claims_seen select 'admin', public.admin_limit_ceiling(pg_temp.u(28008));
insert into claims_seen select 'admin waiting', public.admin_limit_ceiling(pg_temp.u(28003));
reset role;
select pg_temp.check('claims: the admin user page shows earned vs claimed and the time to claim (5 hours), the switch, and what is still waiting for another borrower (5)',
  (select (v->>'claims_on')::boolean and (v->>'claims_waiting')::numeric = 0 and jsonb_array_length(v->'claims') = 1
     and (v->'claims'->0->>'amount')::numeric = 5 and v->'claims'->0->>'source' = 'step' and (v->'claims'->0->>'hours_to_claim')::numeric between 4.9 and 5.1
     and (v->>'tier')::int = 3 and v->>'name' = 'CORE' and (v->>'month_cap')::numeric = 5 from claims_seen where name = 'admin')
  and (select (v->>'claims_waiting')::numeric = 5 and (v->>'month_cap')::numeric = 10 and (v->>'month_used')::numeric = 5 and (v->>'month_left')::numeric = 5
     and (v->>'notches')::int = 0 and (v->>'banked')::int = 0 from claims_seen where name = 'admin waiting'),
  (select v::text from claims_seen where name = 'admin'));
-- W6. the switch off again: applied at once; what was already waiting stays claimable
update public.telegram_bot_settings set value = 'off' where key = 'limit_claims';
select pg_temp.loan(280033, 28003, timestamptz '2026-12-29 10:00+08');
create temp table w6 as select pg_temp.tr(280033, interval '20 days', 0.999) as r;
select pg_temp.check('claims off again: a held loan is applied at once: what the month leaves (tier 4: 10, less the 2 still inside the 30 days = +8), measured from the earned limit (20 -> 28): the stored limit goes 15 -> 23 and the 5 still wait',
  (select r->>'status' = 'applied' and (r->>'claim')::boolean = false and (r->>'from_limit')::numeric = 20 and (r->>'to_limit')::numeric = 28 from w6)
  and pg_temp.cs(28003) = 23 and app_private.pending_claims(pg_temp.u(28003)) = 5, (select r::text from w6));
set role authenticated;
select pg_temp.as_user(pg_temp.u(28003));
insert into claims_seen select 'w6', public.claim_limit_increase();
reset role;
select pg_temp.check('claims off: the rows that were waiting are still claimable (23 -> 28); everything earned is on the limit; exactly the month''s 10 is used, never more',
  (select (v->>'claimed')::numeric = 5 and (v->>'new_limit')::numeric = 28 from claims_seen where name = 'w6') and pg_temp.cs(28003) = 28
  and app_private.spin_budget_used(pg_temp.u(28003), timestamptz '2027-01-18 10:00+08', null, true) = 10);
-- W7 / S2. A CLAIM RESPECTS THE BORROWER'S STATE TODAY (the reviewer's a1: A2, A2b, A2c, A3). Each borrower
-- here is tier 4 at $20 and earned +$10 on a held, on-time loan while claims were on; then something changed.
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
alter table public.users add column if not exists blocked_for_good_at timestamptz, add column if not exists ghosted_at timestamptz, add column if not exists account_status text;
create temp table s2claims (name text, v jsonb, cs numeric, pend numeric);
create or replace function pg_temp.claim_at(p_name text, n int, p_now timestamptz) returns void language plpgsql as $$
declare v jsonb;
begin
  v := app_private.claim_limit_increase_at(pg_temp.u(n), null, p_now);
  insert into s2claims values (p_name, v, pg_temp.cs(n), app_private.pending_claims(pg_temp.u(n)));
end $$;
select pg_temp.tier(28100 + k, 4, 20), pg_temp.loan(281000 + k * 10 + 1, 28100 + k, timestamptz '2026-12-10 10:00+08', 20) from generate_series(1, 9) k;
create temp table s2earn as select k, pg_temp.tr(281000 + k * 10 + 1, interval '20 days', 0.5) as r from generate_series(1, 9) k;
select pg_temp.check('S2 setup: nine tier 4 borrowers each earned +10 that waits (20 stored, 10 waiting)',
  (select count(*) = 9 and bool_and(r->>'status' = 'applied' and (r->>'claim')::boolean) from s2earn)
  and (select bool_and(pg_temp.cs(28100 + k) = 20 and app_private.pending_claims(pg_temp.u(28100 + k)) = 10) from generate_series(1, 9) k), (select jsonb_agg(r)::text from s2earn));
-- A2: their proof is gone, they are tier 2 now (cap 25)
delete from public.pre_screenings where user_id = pg_temp.u(28101);
select pg_temp.claim_at('A2 first tap', 28101, timestamptz '2026-12-31 12:00+08');
select pg_temp.claim_at('A2 second tap', 28101, timestamptz '2026-12-31 12:01+08');
select pg_temp.as_user(pg_temp.u(28101));
insert into s2claims select 'A2 what the app lists', public.my_limit_claims(), null, null;
select pg_temp.as_user(null);
select pg_temp.check('S2 / A2 (fix round 2026-11-30): the borrower dropped to tier 2 (cap 25, $3 in any 30 days) after earning +10 at 20: the claim gives what fits tier 2''s 30-day number (+3, 20 -> 23; the cap alone allowed +5, it took them to 30 before) and the other 7 keeps waiting on the same row; a second tap claims nothing; the app lists 7',
  (select v = '{"claimed": 3, "new_limit": 23, "remaining": 7, "waiting": true, "reason": "ceiling"}'::jsonb and cs = 23 and pend = 7 from s2claims where name = 'A2 first tap')
  and (select v = '{"claimed": 0, "new_limit": 23, "remaining": 7, "waiting": true, "reason": "ceiling"}'::jsonb and cs = 23 and pend = 7 from s2claims where name = 'A2 second tap')
  and (select count(*) = 1 and bool_and(amount = 10 and claimed_amount = 3 and claimed_at is null) from public.limit_claims where user_id = pg_temp.u(28101))
  and (select (v->>'total')::numeric = 7 and (v->'items'->0->>'amount')::numeric = 7 and jsonb_array_length(v->'items') = 1 from s2claims where name = 'A2 what the app lists')
  and (pg_temp.c(28101)->>'ceiling')::numeric = 25, (select jsonb_agg(v)::text from s2claims where name like 'A2%'));
-- ... and when their ceiling has room again (a payslip again: tier 4, cap 60) the rest is claimed
insert into public.pre_screenings (user_id, grade, graded_at, verdict)
values (pg_temp.u(28101), jsonb_build_object('income', jsonb_build_object('score', 9, 'read', jsonb_build_object('doc_type', 'payslip',
  'currency', 'PHP', 'readable', true, 'problem', null, 'warnings', '[]'::jsonb, 'net_pay', 22000))), now() - interval '1 day', 'good');
select pg_temp.claim_at('A2 room again', 28101, timestamptz '2027-01-02 12:00+08');
select pg_temp.check('S2 / A2: nothing was lost: once their tier is back (tier 4: cap 60, $10 a month) the waiting 7 is claimed (23 -> 30) and the row is closed, the whole 10 claimed',
  (select v = '{"claimed": 7, "new_limit": 30, "remaining": 0}'::jsonb and cs = 30 and pend = 0 from s2claims where name = 'A2 room again')
  and (select count(*) = 1 and bool_and(amount = 10 and claimed_amount = 10 and claimed_at = timestamptz '2027-01-02 12:00+08' and to_limit = 30) from public.limit_claims where user_id = pg_temp.u(28101)),
  (select v::text from s2claims where name = 'A2 room again'));
-- A2b: the team lowered their number to 20 (their limit), later raised it to 26
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, note) values (pg_temp.u(28102), 20, 'team lowers the cap');
select pg_temp.claim_at('A2b team number 20', 28102, timestamptz '2026-12-31 12:00+08');
update public.borrower_limit_ceilings set ceiling_usd = 26 where user_id = pg_temp.u(28102);
select pg_temp.claim_at('A2b team number 26', 28102, timestamptz '2026-12-31 13:00+08');
select pg_temp.check('S2 / A2b: a claim never passes the team-set number: at 20 nothing is claimed (20 stays 20, the 10 waits; it went to 30 before); at 26 exactly 6 is claimed and 4 waits',
  (select v = '{"claimed": 0, "new_limit": 20, "remaining": 10, "waiting": true, "reason": "ceiling"}'::jsonb and cs = 20 and pend = 10 from s2claims where name = 'A2b team number 20')
  and (select v = '{"claimed": 6, "new_limit": 26, "remaining": 4, "waiting": true, "reason": "ceiling"}'::jsonb and cs = 26 and pend = 4 from s2claims where name = 'A2b team number 26'),
  (select jsonb_agg(v)::text from s2claims where name like 'A2b%'));
-- A2c: tier 1 now (says under 10k, no proof), with and without a team number of 40
update public.users set monthly_income = 'under_10k' where id in (pg_temp.u(28103), pg_temp.u(28109));
delete from public.pre_screenings where user_id in (pg_temp.u(28103), pg_temp.u(28109));
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, note) values (pg_temp.u(28109), 40, 'team');
select pg_temp.claim_at('A2c tier 1', 28103, timestamptz '2026-12-31 12:00+08');
select pg_temp.claim_at('A2c tier 1 with a team number', 28109, timestamptz '2026-12-31 12:00+08');
select pg_temp.check('S2 / A2c: tier 1 now: the claim is refused, with or without a team number of 40 (20 stays 20, the 10 keeps waiting); the answer gives no reason beyond "hold" and carries no tier',
  (select bool_and(v = '{"claimed": 0, "new_limit": 20, "remaining": 10, "waiting": true, "reason": "hold"}'::jsonb and cs = 20 and pend = 10 and not pg_temp.leaks(v))
   from s2claims where name like 'A2c%') and (select count(*) = 2 from s2claims where name like 'A2c%')
  and pg_temp.c(28103)->>'group' = 'g1' and pg_temp.c(28109)->>'group' = 'g1', (select jsonb_agg(v)::text from s2claims where name like 'A2c%'));
-- A3: overdue / paused / not approved / blocked / ghosted / account not active, one each, and all at once
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date) values
  (pg_temp.l(2810492), pg_temp.u(28104), 5, 'Lent', '2026-12-15 10:00+08', '2026-12-25 10:00+08'),
  (pg_temp.l(2810592), pg_temp.u(28105), 5, 'Lent', '2026-12-15 10:00+08', '2026-12-25 10:00+08');
update public.users set credit_progression_paused = true, loan_access_status = 'rejected' where id = pg_temp.u(28105);
update public.users set credit_progression_paused = true where id = pg_temp.u(28106);
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(28107);
select pg_temp.claim_at('A3 overdue', 28104, timestamptz '2027-01-05 12:00+08');
select pg_temp.claim_at('A3 overdue + paused + rejected', 28105, timestamptz '2027-01-05 12:00+08');
select pg_temp.claim_at('A3 paused', 28106, timestamptz '2027-01-05 12:00+08');
select pg_temp.claim_at('A3 rejected', 28107, timestamptz '2027-01-05 12:00+08');
update public.users set blocked_for_good_at = now() where id = pg_temp.u(28108);
select pg_temp.claim_at('A3 blocked for good', 28108, timestamptz '2027-01-05 12:00+08');
update public.users set blocked_for_good_at = null, ghosted_at = now() where id = pg_temp.u(28108);
select pg_temp.claim_at('A3 ghosted', 28108, timestamptz '2027-01-05 12:01+08');
update public.users set ghosted_at = null, account_status = 'deleted' where id = pg_temp.u(28108);
select pg_temp.claim_at('A3 account not active', 28108, timestamptz '2027-01-05 12:02+08');
update public.users set account_status = 'active', loan_access_status = 'none' where id = pg_temp.u(28108);
select pg_temp.claim_at('A3 access none', 28108, timestamptz '2027-01-05 12:03+08');
select pg_temp.check('S2 / A3: a claim is refused while a loan is overdue ("overdue") and while growth is paused, they are not approved, blocked, ghosted or their account is not active ("hold"): 20 stays 20 and the 10 keeps waiting every time (it went to 30 before)',
  (select v = '{"claimed": 0, "new_limit": 20, "remaining": 10, "waiting": true, "reason": "overdue"}'::jsonb and cs = 20 and pend = 10 from s2claims where name = 'A3 overdue')
  and (select count(*) = 7 and bool_and(v = '{"claimed": 0, "new_limit": 20, "remaining": 10, "waiting": true, "reason": "hold"}'::jsonb and cs = 20 and pend = 10)
       from s2claims where name like 'A3%' and name <> 'A3 overdue')
  and not exists (select 1 from public.limit_claims c where c.user_id in (select pg_temp.u(28100 + k) from generate_series(3, 9) k) and (c.claimed_at is not null or c.claimed_amount <> 0)),
  (select jsonb_agg(jsonb_build_object(name, v))::text from s2claims where name like 'A3%'));
-- nothing was lost: the overdue loan is paid, growth is unpaused, they are approved again -> the same tap works
update public.loans set repayment_status = 'Paid', repaid_at = '2027-01-06 10:00+08' where id = pg_temp.l(2810492);
update public.users set credit_progression_paused = false, loan_access_status = 'approved' where id in (pg_temp.u(28106), pg_temp.u(28107), pg_temp.u(28108));
select pg_temp.claim_at('after: ' || n, n, timestamptz '2027-01-07 12:00+08') from unnest(array[28104, 28106, 28107, 28108]) n;
select pg_temp.check('S2: nothing was lost by a refused claim: once the loan is paid / growth unpaused / they are approved again, the same tap claims the whole 10 (20 -> 30)',
  (select count(*) = 4 and bool_and(v = '{"claimed": 10, "new_limit": 30, "remaining": 0}'::jsonb and cs = 30 and pend = 0) from s2claims where name like 'after:%'),
  (select jsonb_agg(v)::text from s2claims where name like 'after:%'));
-- through the function the app calls (the clock is now): a tier 1 borrower's tap, as the borrower
set role authenticated;
select pg_temp.as_user(pg_temp.u(28103));
insert into claims_seen select 's2 tier 1 as the borrower', public.claim_limit_increase();
reset role;
select pg_temp.as_user(null);
select pg_temp.check('S2: the same through public.claim_limit_increase as the borrower: refused, "hold", nothing claimed',
  (select v = '{"claimed": 0, "new_limit": 20, "remaining": 10, "waiting": true, "reason": "hold"}'::jsonb from claims_seen where name = 's2 tier 1 as the borrower') and pg_temp.cs(28103) = 20
  and not has_function_privilege('authenticated', 'app_private.claim_limit_increase_at(uuid, uuid, timestamptz)', 'execute'),
  (select v::text from claims_seen where name = 's2 tier 1 as the borrower'));
-- (section X runs with claims ON; since S3 that needs the row to say so: a missing row is off)
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';

-- ════ X. each tier's 90 days, at random, claims ON: nothing ever passes the monthly cap or the limit cap ═══
-- Three borrowers per tier (2 to 5). Each takes loan after loan at the limit they can borrow (the stored
-- limit), holds it a random time (under 7 days / early / second half on time / late: 4 days after the due
-- date, past the 48-hour grace of 20261201180000, whose half steps grace_half_step.chain.test.sql covers), the spin's roll is
-- random, the unlock job runs every day at noon, and they claim at random moments (or never). A saved +$1
-- is dropped into the bank now and then (a banked lucky-try win). Then every raise EARNED is added up.
select setseed(0.4242);
do $$
declare
  v_tier int; k int; n int; v_now timestamptz; v_end timestamptz; v_hold interval; v_loan int := 900000; v_cs numeric; v_day timestamptz;
begin
  for v_tier in 2..5 loop
    for k in 1..3 loop
      n := 9000 + v_tier * 10 + k;
      perform pg_temp.tier(n, v_tier, case v_tier when 2 then 10 else 15 end);
      v_now := timestamptz '2026-12-09 10:00+08' + (k || ' hours')::interval;
      v_end := v_now + interval '90 days';
      v_day := v_now;
      while v_now < v_end loop
        v_loan := v_loan + 1;
        select coalesce(cs, 15) into v_cs from public.users where id = pg_temp.u(n);
        perform pg_temp.loan(v_loan, n, v_now, v_cs);
        v_hold := case floor(random() * 6)::int
          when 0 then interval '1 day' * (1 + floor(random() * 5)) when 1 then interval '7 days' when 2 then interval '1 day' * (8 + floor(random() * 6))
          when 3 then interval '15 days' when 4 then interval '1 day' * (16 + floor(random() * 14)) else interval '34 days' end;
        perform pg_temp.tr(v_loan, v_hold, random()::numeric * 0.9999);
        v_now := v_now + v_hold + interval '1 hour';
        -- the days in between: the unlock job at noon, a saved +$1 now and then, a claim now and then
        while v_day < v_now loop
          v_day := v_day + interval '1 day';
          if random() < 0.08 then perform app_private.bank_put_one(pg_temp.u(n)); end if;
          perform app_private.unlock_limit_spins_at(date_trunc('day', v_day at time zone 'Asia/Manila') at time zone 'Asia/Manila' + interval '12 hours');
          if k < 3 and random() < 0.3 then
            perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
            perform public.claim_limit_increase();
          end if;
        end loop;
      end loop;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
create temp table earned as
  select s.user_id, s.applied_at as at, s.to_limit - s.from_limit as amount, 'spin' as what from public.limit_boost_spins s
  where s.applied_at is not null and s.to_limit > s.from_limit and s.user_id in (select pg_temp.u(9000 + t * 10 + k) from generate_series(2, 5) t, generate_series(1, 3) k)
  union all
  select p.user_id, p.created_at, p.to_limit - p.from_limit, 'step' from public.loan_progressions p
  where p.kind = 'step' and p.to_limit > p.from_limit and p.user_id in (select pg_temp.u(9000 + t * 10 + k) from generate_series(2, 5) t, generate_series(1, 3) k)
  union all
  select e.user_id, e.created_at, e.amount, e.kind from public.limit_budget_extras e
  where e.user_id in (select pg_temp.u(9000 + t * 10 + k) from generate_series(2, 5) t, generate_series(1, 3) k);
create temp table sim as
  select t as tier, k, pg_temp.u(9000 + t * 10 + k) as id, g.budget_usd, g.top_usd, g.step_usd, g.early_max
  from generate_series(2, 5) t, generate_series(1, 3) k, app_private.ladder_groups() g where g.pos = t;
select pg_temp.check('90 days at random: the run did something in every tier (loans, steps, spins won and lost, guaranteed +1s, claims)',
  (select count(distinct s.tier) = 4 from sim s join earned e on e.user_id = s.id)
  and (select count(*) > 20 from earned) and exists (select 1 from earned where what = 'spin') and exists (select 1 from earned where what = 'step')
  and exists (select 1 from earned where what = 'sure')
  and exists (select 1 from public.limit_boost_spins x join sim s on s.id = x.user_id where x.drawn = 0)
  and exists (select 1 from public.limit_claims c join sim s on s.id = c.user_id where c.claimed_at is not null)
  and exists (select 1 from public.limit_claims c join sim s on s.id = c.user_id where c.claimed_at is null),
  (select string_agg(what || ':' || n, ' ') from (select what, count(*) n from earned group by what) x));
select pg_temp.check('90 days at random, tier ' || s.tier || ' borrower ' || s.k || ': what was EARNED in any rolling 30 days never passes the monthly cap of ' || s.budget_usd,
  not exists (select 1 from earned a where a.user_id = s.id
              and (select sum(b.amount) from earned b where b.user_id = s.id and b.at <= a.at and b.at >= a.at - interval '30 days') > s.budget_usd),
  (select max((select sum(b.amount) from earned b where b.user_id = s.id and b.at <= a.at and b.at >= a.at - interval '30 days'))::text from earned a where a.user_id = s.id))
from sim s order by s.tier, s.k;
select pg_temp.check('90 days at random: the stored limit plus what waits to be claimed never passes the limit cap (25 / 35 / 60 / 80), and equals the start plus everything earned',
  not exists (select 1 from sim s join public.users u on u.id = s.id
              where app_private.effective_limit(u.cs) + app_private.pending_claims(u.id) > s.top_usd
                 or app_private.effective_limit(u.cs) + app_private.pending_claims(u.id)
                    <> (case s.tier when 2 then 10 else 15 end) + coalesce((select sum(e.amount) from earned e where e.user_id = s.id), 0)),
  (select string_agg(s.tier || ':' || u.cs || '+' || app_private.pending_claims(u.id), ' ') from sim s join public.users u on u.id = s.id));
select pg_temp.check('90 days at random: no single event is larger than the tier allows (a step: 1 / 5 / 10 / 10; a spin: 1 / 2 / 5 / 5; a guaranteed or banked +1: 1), and what was claimed equals the claim rows',
  not exists (select 1 from earned e join sim s on s.id = e.user_id
              where e.amount > case e.what when 'step' then s.step_usd when 'spin' then s.early_max else 1 end)
  and not exists (select 1 from sim s join public.users u on u.id = s.id
                  where app_private.effective_limit(u.cs) <> (case s.tier when 2 then 10 else 15 end)
                    + coalesce((select sum(c.amount) from public.limit_claims c where c.user_id = s.id and c.claimed_at is not null), 0)));
select pg_temp.check('90 days at random, tier 2: every single raise is exactly +1', not exists (select 1 from earned e join sim s on s.id = e.user_id where s.tier = 2 and e.amount <> 1),
  (select string_agg(e.what || ':' || e.amount, ' ') from earned e join sim s on s.id = e.user_id where s.tier = 2));
select pg_temp.check('90 days at random: one loan never earned twice (one marker a loan at most, one spin row a loan at most, one counted repayment a loan at most)',
  not exists (select 1 from public.loan_progressions p join sim s on s.id = p.user_id group by p.loan_id having count(*) > 1)
  and not exists (select 1 from public.limit_boost_spins x join sim s on s.id = x.user_id where x.loan_id is not null group by x.loan_id having count(*) > 1)
  and not exists (select 1 from public.limit_sure_events v join sim s on s.id = v.user_id where v.kind = 'repaid' group by v.ref having count(*) > 1)
  and not exists (select 1 from public.limit_claims c join sim s on s.id = c.user_id where c.source in ('step', 'spin') group by c.ref having count(*) > 1));
select pg_temp.check('90 days at random: nothing was earned on a loan repaid under 7 days after funding or after its due day',
  not exists (select 1 from public.loans l join sim s on s.id = l.borrower_user_id join public.loan_progressions p on p.loan_id = l.id
              where p.to_limit > p.from_limit and (l.repaid_at < l.funded_at + interval '7 days' or l.repaid_at >= l.due_date + interval '2 days'))
  and exists (select 1 from public.loans l join sim s on s.id = l.borrower_user_id where l.repaid_at < l.funded_at + interval '7 days'));

-- my_limit_claims().banked: the caller's own saved +$1 count for the "Boosts" bar (0 to 20, a whole number).
select pg_temp.mk(99801, '10_14k'); select pg_temp.mk(99802, '10_14k'); select pg_temp.mk(99803, '10_14k');
insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(99802), 3), (pg_temp.u(99803), 20);
create temp table banked_seen (who int, r jsonb);
grant all on banked_seen to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(99801)); insert into banked_seen select 1, public.my_limit_claims();
select pg_temp.as_user(pg_temp.u(99802)); insert into banked_seen select 2, public.my_limit_claims();
select pg_temp.as_user(pg_temp.u(99803)); insert into banked_seen select 3, public.my_limit_claims();
select pg_temp.as_user(null);
reset role;
select pg_temp.check('my_limit_claims().banked: 0 with nothing saved, their own count otherwise (3, 20), a JSON whole number, never another borrower''s',
  (select r -> 'banked' = '0'::jsonb from banked_seen where who = 1) and (select r -> 'banked' = '3'::jsonb from banked_seen where who = 2)
  and (select r -> 'banked' = '20'::jsonb from banked_seen where who = 3)
  and (select bool_and(jsonb_typeof(r -> 'banked') = 'number' and (r ->> 'banked') ~ '^[0-9]+$' and (r ->> 'banked')::int between 0 and 20) from banked_seen),
  (select string_agg(r ->> 'banked', ',' order by who) from banked_seen));
select pg_temp.check('my_limit_claims() carries exactly total, banked and items (nothing else about the bank)',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(r) k) = array['banked', 'items', 'total']) from banked_seen),
  (select (select string_agg(k, ',' order by k) from jsonb_object_keys(r) k) from banked_seen where who = 2));
delete from public.limit_spin_bonus_bank where user_id in (pg_temp.u(99802), pg_temp.u(99803));

-- ════ Z. fix round 2026-11-30 (independent review): market guard, Indonesia exemption, gate, linked funders, claims ═══
-- Z1 (review s4 / s10): a borrower cannot relabel themselves Indonesia; join_id_track-style server code can.
select pg_temp.mk(99901, '10_14k', 15);
grant select, update on public.users to authenticated;     -- (as on live: Supabase grants it; RLS keeps them to their own row)
set role authenticated;
select pg_temp.as_user(pg_temp.u(99901));
update public.users set market = 'ID', market_set_at = now(), monthly_income = '10_14k' where id = pg_temp.u(99901);
select pg_temp.as_user(null);
reset role;
select pg_temp.check('Z1: a borrower''s own UPDATE of users.market / market_set_at is quietly kept as it was (no error, the rest of the save goes through)',
  (select market is null and market_set_at is null from public.users where id = pg_temp.u(99901)));
create or replace function public.zz_test_join_track() returns text language plpgsql security definer set search_path = '' as $$
begin
  update public.users set market = 'ID', market_set_at = now() where id = auth.uid();
  return 'ID';
end $$;
grant execute on function public.zz_test_join_track() to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(99901));
select public.zz_test_join_track();
select pg_temp.as_user(null);
reset role;
select pg_temp.check('Z1: a SECURITY DEFINER server function (the join_id_track path) still sets the market for the signed-in borrower',
  (select market = 'ID' and market_set_at is not null from public.users where id = pg_temp.u(99901)));
drop function public.zz_test_join_track();
revoke update on public.users from authenticated;
update public.users set market = null, market_set_at = null where id = pg_temp.u(99901);
select pg_temp.check('Z1: the service role / owner can still change it',
  (select market is null from public.users where id = pg_temp.u(99901)));
-- Z2: the exemption is for a borrower who never asked for a loan off the Indonesia track
select pg_temp.mk(99902, '10_14k', 15); update public.users set market = 'ID', market_set_at = '2026-11-10+07' where id = pg_temp.u(99902);
select pg_temp.loan(999021, 99902, '2026-12-10 10:00+08', 15);                      -- asked as ID (the trigger copies 'ID')
select pg_temp.mk(99903, '10_14k', 15);
select pg_temp.loan(999031, 99903, '2026-12-10 10:00+08', 15);                      -- asked as PH ...
update public.users set market = 'ID', market_set_at = now() where id = pg_temp.u(99903);   -- ... then put on the track
select pg_temp.mk(99904, '10_14k', 15); update public.users set market = 'ID', market_set_at = '2026-12-20+07' where id = pg_temp.u(99904);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, market, created_at)
values (pg_temp.l(999041), pg_temp.u(99904), 15, 'Lent', '2026-12-10 10:00+08', 'ID', '2026-12-09 10:00+08');   -- a loan from BEFORE the market was set
select pg_temp.check('Z2: is_id_exempt: yes for an Indonesian borrower whose loans were all asked on the track; no with a loan asked off it, no when the market was set after their first loan, no for PH',
  app_private.is_id_exempt(pg_temp.u(99902)) and not app_private.is_id_exempt(pg_temp.u(99903)) and not app_private.is_id_exempt(pg_temp.u(99904))
  and not app_private.is_id_exempt(pg_temp.u(99901)) and not app_private.is_id_exempt(null));
select pg_temp.check('Z2: the ceiling follows the exemption: the exempt borrower gets the old answer ("group": null), the two who are not get their tier (tier 2, cap 25)',
  pg_temp.c(99902) ? 'group' and pg_temp.c(99902)->>'group' is null
  and pg_temp.c(99903)->>'group' = 'g2' and (pg_temp.c(99903)->>'ceiling')::numeric = 25 and pg_temp.c(99904)->>'group' = 'g2',
  pg_temp.c(99903)::text);
-- (the on-time rule: a late step for the relabelled borrower answers none / late; for the exempt one it still grows)
update public.loans set repayment_status = 'Paid', repaid_at = funded_at + interval '40 days', due_date = funded_at + interval '30 days'
 where id in (pg_temp.l(999021), pg_temp.l(999031));
create temp table z2 as select n, app_private.apply_loan_progression_roll_at(pg_temp.l(n), case n when 999021 then 'step' else 'full' end, 15, 25, null,
  (select repaid_at from public.loans where id = pg_temp.l(n)) + interval '1 hour', 0.5) as r from unnest(array[999021, 999031]) n;
select pg_temp.check('Z2: late repayment: the exempt Indonesian borrower keeps the +$10 step (15 -> 25); the relabelled one gets none / late (on time is required)',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 25 from z2 where n = 999021)
  and (select r->>'status' = 'none' and r->>'reason' = 'late' from z2 where n = 999031) and pg_temp.cs(99903) = 15,
  (select jsonb_agg(r)::text from z2));
-- Z3 (review s6): the gate closed = staging: staging's ceiling, no $10 start
update public.ladder_deploy_state set functions_deployed_at = null;
select pg_temp.mk(99905, '10_14k', 15);
create temp table z3 as select app_private.limit_ceiling(pg_temp.u(99905)) as c, app_private.limit_ceiling_legacy(pg_temp.u(99905)) as legacy,
  app_private.apply_group_start(pg_temp.u(99905)) as started, app_private.ladder_live() as live;
select pg_temp.check('Z3: gate closed: limit_ceiling is limit_ceiling_legacy (staging''s answer) plus "group": null; apply_group_start changes nothing ($15 stays)',
  (select c = legacy || '{"group": null}'::jsonb and not started and not live and (c->>'ceiling')::numeric = 60 from z3) and pg_temp.cs(99905) = 15,
  (select c::text from z3));
-- (a spin staging's growth code saved waiting while the gate was closed: the release's unlock job opens it
-- as staging's would, under staging's ceiling, with no monthly cut)
select pg_temp.mk(99912, 'under_200', 15);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited)
values (pg_temp.u(99912), null, 3, 0, 15, 18, timestamptz '2026-12-20 10:00+08', null, true);
create temp table z3u as select app_private.unlock_limit_spins_at(timestamptz '2026-12-20 12:00+08') as n;
select pg_temp.check('Z3: gate closed: a waiting spin saved by staging''s code (no kind, +3) is opened by the unlock job: 15 -> 18, under staging''s ceiling (35)',
  pg_temp.cs(99912) = 18 and (select applied_at is not null and to_limit = 18 from public.limit_boost_spins where user_id = pg_temp.u(99912))
  and (pg_temp.c(99912)->>'ceiling')::numeric = 35 and pg_temp.c(99912)->>'group' is null,
  (select to_jsonb(s)::text from public.limit_boost_spins s where s.user_id = pg_temp.u(99912)));
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07';
select pg_temp.check('Z3: gate open: the same borrower is tier 2 (cap 25) and approval starts them at $10',
  pg_temp.c(99905)->>'group' = 'g2' and app_private.apply_group_start(pg_temp.u(99905)) and pg_temp.cs(99905) = 10);
-- Z4: a loan funded by the borrower or by a linked account is not a counted repayment
select pg_temp.mk(99906, '10_14k', 15); select pg_temp.mk(99907, null, 15); select pg_temp.mk(99908, null, 15);
create or replace function public.linked_accounts(p_user uuid) returns jsonb language sql stable as $$
  select case when p_user = pg_temp.u(99906) then jsonb_build_array(jsonb_build_object('user_id', pg_temp.u(99907), 'via', 'same WhatsApp number'))
              when p_user = pg_temp.u(99909) then (select 1 / 0)::text::jsonb else '[]'::jsonb end $$;
select pg_temp.counted(999061, 99906, '2026-12-20 10:00+08'); update public.loans set lender_user_id = pg_temp.u(99907) where id = pg_temp.l(999061);
select pg_temp.counted(999062, 99906, '2026-12-21 10:00+08'); update public.loans set lender_user_id = pg_temp.u(99908) where id = pg_temp.l(999062);
select pg_temp.counted(999063, 99906, '2026-12-22 10:00+08'); update public.loans set lender_user_id = pg_temp.u(99906) where id = pg_temp.l(999063);
select pg_temp.mk(99909, '10_14k', 15);
select pg_temp.counted(999091, 99909, '2026-12-20 10:00+08'); update public.loans set lender_user_id = pg_temp.u(99908) where id = pg_temp.l(999091);
select pg_temp.check('Z4: loan_repay_counts: not for a loan funded by a linked account or by themselves; yes for an unrelated lender; not when the links cannot be read',
  (select not app_private.loan_repay_counts(l, 15) from public.loans l where l.id = pg_temp.l(999061))
  and (select app_private.loan_repay_counts(l, 15) from public.loans l where l.id = pg_temp.l(999062))
  and (select not app_private.loan_repay_counts(l, 15) from public.loans l where l.id = pg_temp.l(999063))
  and (select not app_private.loan_repay_counts(l, 15) from public.loans l where l.id = pg_temp.l(999091)));
drop function public.linked_accounts(uuid);
-- Z5: a claim made after a tier drop, of a raise earned over 30 days before: held to today's 30-day number,
-- charged to this month ('claim'), and a second tap in the same month gives nothing
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
select pg_temp.tier(99910, 4, 20); select pg_temp.loan(999101, 99910, timestamptz '2026-12-10 10:00+08', 20);
create temp table z5 (name text, v jsonb);
insert into z5 select 'earn', pg_temp.tr(999101, interval '20 days', 0.5);
delete from public.pre_screenings where user_id = pg_temp.u(99910);                 -- proof gone: tier 2 ($3 a month, cap 25)
insert into z5 select 'claim 40 days later', app_private.claim_limit_increase_at(pg_temp.u(99910), null, timestamptz '2027-02-10 12:00+08');
insert into z5 select 'again next day', app_private.claim_limit_increase_at(pg_temp.u(99910), null, timestamptz '2027-02-11 12:00+08');
select pg_temp.check('Z5: an old raise (+10, earned as tier 4) claimed as tier 2: +3 (the 30-day number), recorded as this month''s; the next day nothing (7 still waiting)',
  (select v->>'status' = 'applied' and (v->>'claim')::boolean from z5 where name = 'earn')
  and (select v = '{"claimed": 3, "new_limit": 23, "remaining": 7, "waiting": true, "reason": "ceiling"}'::jsonb from z5 where name = 'claim 40 days later')
  and (select v = '{"claimed": 0, "new_limit": 23, "remaining": 7, "waiting": true, "reason": "ceiling"}'::jsonb from z5 where name = 'again next day')
  and (select count(*) = 1 and sum(amount) = 3 from public.limit_budget_extras where user_id = pg_temp.u(99910) and kind = 'claim'),
  (select jsonb_agg(v)::text from z5));
select pg_temp.tier(99911, 4, 20); select pg_temp.loan(999111, 99911, timestamptz '2026-12-10 10:00+08', 20);
insert into z5 select 'no drop earn', pg_temp.tr(999111, interval '20 days', 0.5);
insert into z5 select 'no drop claim', app_private.claim_limit_increase_at(pg_temp.u(99911), null, timestamptz '2027-01-01 12:00+08');
select pg_temp.check('Z5: no drop: earned +10 (tier 4''s whole month) is claimed whole (20 -> 30) and nothing is recorded as a "claim" extra',
  (select v = '{"claimed": 10, "new_limit": 30, "remaining": 0}'::jsonb from z5 where name = 'no drop claim')
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(99911) and kind = 'claim'),
  (select jsonb_agg(v)::text from z5 where name like 'no drop%'));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins for the Supabase pieces the two migrations depend on, shaped like the live database
-- BEFORE they are applied (the old limit_ceiling, the old guard, the 3-argument admin_set_limit_ceiling, the
-- ">= 15" check, the old notify trigger, the loan-request gate, the facility-link trigger).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
create schema if not exists private;
-- As on live: borrowers reach public and (for the admin check) private, but NOT app_private. A trigger that
-- runs as the borrower and calls into app_private fails here exactly as it would live.
grant usage on schema public, private to anon, authenticated;
create type public.loan_status as enum ('Requested', 'Lent', 'Cancelled');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.users (
  id uuid primary key, cs integer default 15, credit_progression_paused boolean, loan_access_status text default 'approved',
  monthly_income text, income_type text, is_world_id text, is_didit text default 'ACTIVE', mal integer default 3, market text, market_set_at timestamptz,
  created_at timestamptz not null default now());
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid references public.users(id), loan_amount numeric,
  credit_limit_at_repayment numeric, loan_status public.loan_status not null default 'Requested',
  repayment_status public.repayment_status default 'Unpaid', repaid_amount numeric default 0, total_repayment_amount numeric,
  funded_at timestamptz, repaid_at timestamptz, due_date timestamptz, refunded_at timestamptz, created_at timestamptz not null default now(),
  lender_user_id uuid, lender_wallet text, hash text[] default '{}', onchain_loan_id text, onchain_request_id text,
  is_sellable boolean not null default false, listing_price numeric, listing_tx_hash text, loan_note_owner_wallet text,
  interest_returned_at timestamptz, interest_return_hash text, is_test boolean default false, market text,
  repay_idr numeric, repaid_idr numeric);
-- (live since 20261107120000: trg_set_loan_market copies users.market onto every new loan; here only when
-- the test row does not name one itself)
create or replace function public.zz_stub_set_loan_market() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.market is null then
    select u.market into new.market from public.users u where u.id = new.borrower_user_id;
  end if;
  return new;
end $$;
create trigger trg_set_loan_market before insert on public.loans for each row execute function public.zz_stub_set_loan_market();
create table public.limit_boost_spins (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  loan_id uuid references public.loans(id) on delete set null, drawn numeric not null, from_limit numeric not null,
  to_limit numeric not null, created_at timestamptz not null default now(), seen_at timestamptz,
  unlocks_at timestamptz not null default now(), applied_at timestamptz default now(), waited boolean not null default false,
  bonus numeric not null default 0);
create unique index limit_boost_spins_loan_uniq on public.limit_boost_spins (loan_id) where loan_id is not null;
create table public.limit_spin_bonus_bank (
  user_id uuid primary key references public.users(id) on delete cascade, banked_at timestamptz not null default now());
create table public.admin_audit_logs (
  actor_user_id uuid, action text, target_table text, target_user_id uuid, metadata jsonb, created_at timestamptz default now());
-- (live since 20261107170000; record_loan_payment writes one row per payment hash)
create table public.used_payment_hashes (hash text primary key, loan_id uuid, created_at timestamptz not null default now());
create table public.borrower_limit_ceilings (
  user_id uuid primary key references public.users(id) on delete cascade, ceiling_usd numeric not null check (ceiling_usd >= 15),
  note text, set_by uuid, set_at timestamptz not null default now());
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id), doc_type text,
  decision text, status text, risk text, verdict text, score numeric, flags jsonb, metrics jsonb, extracted jsonb,
  created_at timestamptz not null default now());
create table public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid references public.users(id), grade jsonb, graded_at timestamptz,
  verdict text, team_decision text, team_rejected_at timestamptz, created_at timestamptz not null default now());
revoke all on public.users, public.loans, public.limit_boost_spins, public.limit_spin_bonus_bank, public.borrower_limit_ceilings,
  public.income_documents, public.pre_screenings, public.admin_audit_logs from anon, authenticated;
-- The admin check: here, one table of made-up admins.
create table public.test_admins (user_id uuid primary key);
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.test_admins a where a.user_id = auth.uid()) $$;
grant execute on function private.current_user_is_admin() to authenticated;
-- pg_net and the vault: the call is recorded instead of sent.
create schema if not exists net;
create schema if not exists vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://test'), ('SUPABASE_SECRET_KEY', 'k'), ('ADMIN_API_TOKEN', 't');
create table public.test_http (id serial primary key, url text, body jsonb);
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint
language plpgsql as $$ begin insert into public.test_http (url, body) values (url, body); return 1; end $$;
-- Existing helpers, copied from the live definitions (20261128000000).
create or replace function app_private.safe_date(p_text text) returns date language plpgsql immutable set search_path to '' as $function$
begin
  if p_text is null or p_text !~ '^\d{4}-\d{2}-\d{2}' then
    return null;
  end if;
  return left(p_text, 10)::date;
exception when others then
  return null;
end;
$function$;
create or replace function app_private.income_doc_monthly_php(p_metrics jsonb, p_currency text, p_doc_type text)
returns numeric language plpgsql immutable set search_path to '' as $function$
declare
  v_net numeric;
  v_months numeric;
  v_regular numeric;
  v_in numeric;
begin
  if coalesce(upper(p_currency), 'PHP') <> 'PHP' then
    return null;
  end if;
  begin
    v_net := nullif(p_metrics->>'net_pay', '')::numeric;
    v_months := nullif(p_metrics->>'months_covered', '')::numeric;
    v_regular := nullif(p_metrics->'regular_deposits'->0->>'amount', '')::numeric;
    v_in := nullif(p_metrics->>'monthly_in', '')::numeric;
  exception when others then
    return null;
  end;
  if p_doc_type = 'payslip' and coalesce(v_net, 0) > 0 then
    return round(v_net / case when coalesce(v_months, 0) between 0.2 and 3 then v_months else 1 end);
  end if;
  if coalesce(v_regular, 0) > 0 then
    return round(v_regular);
  end if;
  if coalesce(v_in, 0) > 0 then
    return round(v_in);
  end if;
  if coalesce(v_net, 0) > 0 then
    return round(v_net);
  end if;
  return null;
end;
$function$;
-- The real one returns the start of the loan's second half; here: halfway between funding and the due date.
create or replace function app_private.loan_reward_from_at(l public.loans) returns timestamptz language sql stable as $$
  select l.funded_at + (l.due_date - l.funded_at) / 2 $$;
-- The ceiling as it is live today (20261128030000), twice: under its real name (the migration replaces it)
-- and as public.old_limit_ceiling, which nothing replaces, to compare legacy joiners against.
create or replace function app_private.limit_ceiling(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  doc as (
    select php, dated from docs
    where php > 0 and dated >= current_date - 90
    order by dated desc, created_at desc
    limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  )
  select case
    when (select ceiling_usd from team) is not null
      then jsonb_build_object('ceiling', (select ceiling_usd from team), 'source', 'team')
    when (select php from doc) is not null
      then jsonb_build_object(
        'ceiling', case when (select php from doc) >= 23000 then 140 when (select php from doc) >= 12000 then 60 else 35 end,
        'source', 'income_proof',
        'monthly_php', (select php from doc),
        'proof_until', ((select dated from doc) + 90))
    else jsonb_build_object(
      'ceiling', case when (select income_type from me) = 'none' or (select monthly_income from me) = 'under_200' then 35 else 60 end,
      'source', 'sign_up',
      'answered', (select monthly_income from me) is not null)
  end;
$function$;
create or replace function public.old_limit_ceiling(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  doc as (
    select php, dated from docs
    where php > 0 and dated >= current_date - 90
    order by dated desc, created_at desc
    limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  )
  select case
    when (select ceiling_usd from team) is not null
      then jsonb_build_object('ceiling', (select ceiling_usd from team), 'source', 'team')
    when (select php from doc) is not null
      then jsonb_build_object(
        'ceiling', case when (select php from doc) >= 23000 then 140 when (select php from doc) >= 12000 then 60 else 35 end,
        'source', 'income_proof',
        'monthly_php', (select php from doc),
        'proof_until', ((select dated from doc) + 90))
    else jsonb_build_object(
      'ceiling', case when (select income_type from me) = 'none' or (select monthly_income from me) = 'under_200' then 35 else 60 end,
      'source', 'sign_up',
      'answered', (select monthly_income from me) is not null)
  end;
$function$;
create or replace function public.my_limit_ceiling() returns jsonb language sql stable security definer set search_path to '' as $$
  select case when auth.uid() is null then null else app_private.limit_ceiling(auth.uid()) end $$;
revoke all on function public.my_limit_ceiling() from public, anon;
grant execute on function public.my_limit_ceiling() to authenticated;
-- The 3-argument admin setter as live (the migration must leave exactly one admin_set_limit_ceiling).
create or replace function public.admin_set_limit_ceiling(p_user uuid, p_ceiling numeric, p_note text default null)
returns jsonb language sql security definer set search_path to '' as $$ select '{"old": true}'::jsonb $$;
grant execute on function public.admin_set_limit_ceiling(uuid, numeric, text) to authenticated;
-- The guard trigger as live (the migration replaces the function only).
create or replace function app_private.guard_ladder_inputs() returns trigger language plpgsql set search_path to '' as $$
begin return new; end $$;
create trigger guard_ladder_inputs before insert or update on public.users
  for each row execute function app_private.guard_ladder_inputs();
-- The limit-up trigger as live.
create or replace function private.notify_limit_up() returns trigger language plpgsql security definer set search_path = '' as $$
begin return new; end $$;
create trigger zz_notify_limit_up after update of cs on public.users for each row
  when (new.cs > greatest(coalesce(old.cs, 15), 15) and new.loan_access_status = 'approved')
  execute function private.notify_limit_up();
-- The loan-request gate as live (body replaced by the migration; the trigger stays).
create or replace function public.enforce_borrower_credit_limits() returns trigger language plpgsql security definer set search_path = public as $$
begin return new; end $$;
create trigger trg_enforce_borrower_credit_limits before insert on public.loans
  for each row execute function public.enforce_borrower_credit_limits();
-- Lender credit facilities, enough for link_credit_facility_loan.
create table public.credit_facilities (id uuid primary key default gen_random_uuid(), lender_user_id uuid, start_date date);
create table public.credit_facility_loans (facility_id uuid, loan_id uuid primary key, rationale text);
create or replace function app_private.draft_facility_rationale(p_loan uuid) returns text language sql as $$ select 'test'::text $$;
create or replace function app_private.link_credit_facility_loan() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin return null; end $$;
create trigger zz_link_credit_facility_loan after insert or update of loan_status, funded_at, lender_user_id on public.loans
  for each row execute function app_private.link_credit_facility_loan();
-- Live helpers the tier rules read (20261109160000): the end of the due day, and "fully repaid on time".
-- Here: Manila, no two-payment loans (game_lucky_try.test.sql's stand-in replaces the first when both load).
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable set search_path to '' as $$
  select (((p_loan.due_date at time zone 'UTC')::date + 1)::timestamp at time zone 'Asia/Manila') $$;
create or replace function app_private.is_loan_repaid_on_time(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select p_loan.repayment_status::text = 'Paid' and p_loan.repaid_at < app_private.loan_past_due_at(p_loan) $$;
-- The settings table (the income_ask switch is read from it).
create table if not exists public.telegram_bot_settings (key text primary key, value text);
-- Functions the migrations leave alone but the tests call, as they are live.
create or replace function public.my_unseen_limit_spin() returns jsonb language sql stable security definer set search_path to '' as $$
  select to_jsonb(s) - 'user_id' from public.limit_boost_spins s
  where s.user_id = auth.uid() and s.applied_at is not null and s.seen_at is null and s.applied_at > now() - interval '14 days'
  order by s.applied_at desc limit 1 $$;
grant execute on function public.my_unseen_limit_spin() to authenticated;
\endif

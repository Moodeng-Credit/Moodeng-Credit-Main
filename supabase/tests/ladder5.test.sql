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
-- The growth step with the clock passed in.
-- The database reads the loan itself (Paid, repaid_at, second half or not), so the helper first marks the
-- loan repaid at p_now, with a due date that puts p_now before the second half for 'early' and inside it
-- for everything else (the stand-in loan_reward_from_at is halfway between funding and the due date).
create or replace function pg_temp.ap(p_loan int, p_kind text, p_cs numeric, p_step numeric, p_drawn numeric, p_now timestamptz)
returns jsonb language plpgsql as $$
begin
  update public.loans set repayment_status = 'Paid', repaid_at = p_now,
    due_date = coalesce(due_date, case when p_kind = 'early' then funded_at + 2 * (p_now - funded_at) + interval '10 days' else p_now end)
  where id = pg_temp.l(p_loan) and repayment_status is distinct from 'Paid';
  return app_private.apply_loan_progression_at(pg_temp.l(p_loan), p_kind, p_cs, p_step, p_drawn, p_now);
end $$;
-- The new edge functions "took over" long before any loan in this file was repaid (section S tests the window).
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
-- One line per check.
create or replace function pg_temp.expect(p_name text, n int, p_ceiling numeric, p_source text) returns void language sql as $$
  insert into results select p_name, (c->>'ceiling')::numeric = p_ceiling and c->>'source' = p_source, c::text from (select pg_temp.c(n) c) x $$;
create or replace function pg_temp.expect_group(p_name text, n int, p_group text, p_ceiling numeric, p_start numeric, p_source text) returns void language sql as $$
  insert into results select p_name,
    c->>'group' = p_group and (c->>'ceiling')::numeric = p_ceiling and (c->>'start')::numeric = p_start and c->>'source' = p_source, c::text
  from (select pg_temp.c(n) c) x $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

-- ════ A. the groups, the dates, the floor ════════════════════════════════════════════════════════════════
select pg_temp.check('groups: the five rows are exactly the owner''s table',
  (select jsonb_agg(to_jsonb(g) order by g.pos) from app_private.ladder_groups() g) = '[
    {"id":"g1","pos":1,"min_php":0,"start_usd":10,"top_usd":25,"mode":"budget","budget_usd":2,"early_max":1},
    {"id":"g2","pos":2,"min_php":10000,"start_usd":15,"top_usd":35,"mode":"budget","budget_usd":5,"early_max":2},
    {"id":"g3","pos":3,"min_php":15000,"start_usd":15,"top_usd":45,"mode":"step","budget_usd":null,"early_max":null},
    {"id":"g4","pos":4,"min_php":20000,"start_usd":15,"top_usd":60,"mode":"step","budget_usd":null,"early_max":null},
    {"id":"g5","pos":5,"min_php":25000,"start_usd":15,"top_usd":80,"mode":"step","budget_usd":null,"early_max":null}]'::jsonb,
  (select jsonb_agg(to_jsonb(g) order by g.pos)::text from app_private.ladder_groups() g));
select pg_temp.check('group for pesos: ' || v.php || ' -> ' || v.g, app_private.ladder_group_for_php(v.php) = v.g, app_private.ladder_group_for_php(v.php))
from (values (0, 'g1'), (9999, 'g1'), (9999.99, 'g1'), (10000, 'g2'), (14999, 'g2'), (15000, 'g3'), (19999, 'g3'), (20000, 'g4'),
             (24999, 'g4'), (25000, 'g5'), (145000, 'g5'), (-5, 'g1')) v(php, g);
select pg_temp.check('group for pesos: nothing -> g1', app_private.ladder_group_for_php(null) = 'g1');
select pg_temp.check('group for a team number: ' || v.c || ' -> ' || v.g, app_private.ladder_group_for_ceiling(v.c) = v.g, app_private.ladder_group_for_ceiling(v.c))
from (values (10, 'g1'), (25, 'g1'), (25.9, 'g1'), (26, 'g2'), (30, 'g2'), (35, 'g2'), (35.9, 'g2'), (36, 'g3'), (45, 'g3'), (46, 'g4'),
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
select pg_temp.expect_group('said under_10k: g1, top 25, start 10', 1001, 'g1', 25, 10, 'sign_up');
select pg_temp.expect_group('said 10_15k: g2, top 35, start 15', 1002, 'g2', 35, 15, 'sign_up');
select pg_temp.expect_group('old answer under_200: g2, top 35 (as today)', 1003, 'g2', 35, 15, 'sign_up');
select pg_temp.expect_group('said 15_20k: g3, top 45', 1004, 'g3', 45, 15, 'sign_up');
select pg_temp.expect_group('said 20_25k: g4, top 60', 1005, 'g4', 60, 15, 'sign_up');
select pg_temp.expect_group('said 25k_plus: g4, top 60 (saying it never reaches g5)', 1006, 'g4', 60, 15, 'sign_up');
select pg_temp.expect_group('old answer 200_400: g4, top 60 (as today)', 1007, 'g4', 60, 15, 'sign_up');
select pg_temp.expect_group('old answer 400_700: g4, top 60 (as today)', 1008, 'g4', 60, 15, 'sign_up');
select pg_temp.expect_group('old answer 700_plus: g4, top 60 (as today)', 1009, 'g4', 60, 15, 'sign_up');
select pg_temp.expect_group('never answered: g4, top 60 (as today)', 1010, 'g4', 60, 15, 'sign_up');
select pg_temp.check('never answered reads answered = false; an answer reads true',
  (pg_temp.c(1010)->>'answered')::boolean = false and (pg_temp.c(1002)->>'answered')::boolean, pg_temp.c(1010)::text);
select pg_temp.expect_group('income type none with an old higher answer: g2, top 35 (as today)', 1011, 'g2', 35, 15, 'sign_up');
select pg_temp.expect_group('income type none with under_10k: stays g1', 1012, 'g1', 25, 10, 'sign_up');
select pg_temp.expect_group('income type none, never answered: g2, top 35 (as today)', 1013, 'g2', 35, 15, 'sign_up');
select pg_temp.expect_group('income type none with 15_20k: held at g2', 1014, 'g2', 35, 15, 'sign_up');
select pg_temp.expect_group('an answer nobody knows reads like the old default: g4', 1015, 'g4', 60, 15, 'sign_up');
select pg_temp.check('old_rule: a low answer, joined from October -> spin; a g4 answer -> step',
  pg_temp.c(1003)->>'old_rule' = 'spin' and pg_temp.c(1002)->>'old_rule' = 'spin' and pg_temp.c(1001)->>'old_rule' = 'spin'
  and pg_temp.c(1005)->>'old_rule' = 'step' and pg_temp.c(1010)->>'old_rule' = 'step' and pg_temp.c(1004)->>'old_rule' = 'step',
  pg_temp.c(1003)::text);
select pg_temp.person(1016, 'under_200', 'full-time', '2026-09-15+07');
select pg_temp.check('old_rule: a low answer, joined in September (Track A) -> step; still g2',
  pg_temp.c(1016)->>'old_rule' = 'step' and pg_temp.c(1016)->>'group' = 'g2', pg_temp.c(1016)::text);
select pg_temp.check('someone who does not exist: the default answer, no error',
  (pg_temp.c(999999)->>'ceiling')::numeric = 60 and pg_temp.c(999999)->>'group' = 'g4', pg_temp.c(999999)::text);
select pg_temp.check('a plain sign-up answer carries no leftover keys',
  (select array_agg(k order by k) from jsonb_object_keys(pg_temp.c(1002)) k) = array['answered', 'ceiling', 'group', 'old_rule', 'source', 'start'],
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
  for r in select * from (values (9999, 'g1', 25, 10), (10000, 'g2', 35, 15), (14999, 'g2', 35, 15), (15000, 'g3', 45, 15),
                                 (19999, 'g3', 45, 15), (20000, 'g4', 60, 15), (24999, 'g4', 60, 15), (25000, 'g5', 80, 15),
                                 (90000, 'g5', 80, 15)) v(php, g, top, start)
  loop
    n := n + 1;
    perform pg_temp.person(n, '200_400');
    perform pg_temp.upload(n, r.php, 1, 'approved');
    perform pg_temp.expect_group('approved document showing ' || r.php || ' a month: ' || r.g || ', top ' || r.top, n, r.g, r.top, r.start, 'income_proof');
  end loop;
end $$;
select pg_temp.check('an approved document carries the figure and the date it counts until',
  (pg_temp.c(1104)->>'monthly_php')::numeric = 15000 and (pg_temp.c(1104)->>'proof_until')::date = (now() - interval '3 days')::date + 90, pg_temp.c(1104)::text);
select pg_temp.check('an approved document can LOWER the group (said 200_400 = g4, shows 9,999 = g1): the team has checked it',
  pg_temp.c(1101)->>'group' = 'g1', pg_temp.c(1101)::text);
select pg_temp.person(1120, 'under_200');
select pg_temp.upload(1120, 30000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '100 days');
select pg_temp.expect_group('an approved document from 100 days ago no longer counts', 1120, 'g2', 35, 15, 'sign_up');
select pg_temp.person(1121, 'under_200');
select pg_temp.upload(1121, 30000, 1, 'declined');
select pg_temp.expect_group('a declined document never counts', 1121, 'g2', 35, 15, 'sign_up');
select pg_temp.person(1122, 'under_200');
select pg_temp.upload(1122, 30000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '10 days');
select pg_temp.upload(1122, 12000, 1, 'approved', 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '2 days');
select pg_temp.expect_group('two approved documents: the latest one counts (12,000 -> g2)', 1122, 'g2', 35, 15, 'income_proof');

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
select pg_temp.expect_group('team number 30 with group g1: g1, ceiling 30', 1202, 'g1', 30, 10, 'team');
select pg_temp.expect_group('team number 50 with group g2: the monthly budget, up to 50', 1203, 'g2', 50, 15, 'team');
select pg_temp.expect_group('team number 80, no group: ceiling 80, still their income group g2 (monthly budget)', 1204, 'g2', 80, 15, 'team');
select pg_temp.expect_group('an older team number 35.9 reads as 35 whole dollars: g2', 1205, 'g2', 35, 15, 'team');
select pg_temp.expect_group('an older team number 140 stays valid: ceiling 140, still their income group g2', 1206, 'g2', 140, 15, 'team');
select pg_temp.expect_group('team number 45, no group: ceiling 45, still their income group g4', 1207, 'g4', 45, 15, 'team');
select pg_temp.expect_group('team number 20 with group g4: +$10 steps, up to 20', 1208, 'g4', 20, 15, 'team');

-- ════ E. limit_ceiling: AI-read evidence (the tests of branch income-evidence-rule, moved to the five bands) ══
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
select pg_temp.person(1, 'under_200');
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(1), 30);
select pg_temp.screening(1, pg_temp.slip(15000));
select pg_temp.expect('team number wins over an AI-read payslip', 1, 30, 'team');

-- 2. A team-approved document wins over AI-read evidence.
select pg_temp.person(2, 'under_200');
select pg_temp.upload(2, 30000, 1, 'approved');
select pg_temp.screening(2, pg_temp.slip(15000));
select pg_temp.expect('approved document (30,000: g5, top 80) wins over an AI-read payslip', 2, 80, 'income_proof');

-- 3. Pre-screening payslip of 15,000 with no dates: counted as it is -> $60.
select pg_temp.person(3, 'under_200');
select pg_temp.screening(3, pg_temp.slip(15000));
select pg_temp.expect('pre-screening payslip 15,000 (no dates) lifts g2 to g3 (top 45)', 3, 45, 'ai_evidence');
insert into results select 'the AI-read ceiling carries the figure, the kind, the sign-up base and no review flag',
  (c->>'monthly_php')::numeric = 15000 and c->>'evidence' = 'pre_screening' and (c->>'base_ceiling')::numeric = 35
    and not (c ? 'review_for') and c ? 'proof_until', c::text from (select pg_temp.c(3) c) x;

-- 4/5. 9,000 with no dates is under the line: ignored, the sign-up answer stands (and is never doubled).
select pg_temp.person(4, 'under_200');
select pg_temp.screening(4, pg_temp.slip(9000));
select pg_temp.expect('9,000 with no dates is ignored: 35 stays 35', 4, 35, 'sign_up');
select pg_temp.person(5, '200_400');
select pg_temp.screening(5, pg_temp.slip(9000));
select pg_temp.expect('9,000 with no dates is ignored: 60 stays 60', 5, 60, 'sign_up');
insert into results select 'an ignored payslip leaves the sign-up answer flags as they were',
  (c->>'answered')::boolean and not (c ? 'monthly_php'), c::text from (select pg_temp.c(5) c) x;

-- 6. A 15-day payslip of 7,000 is half a month: 14,000 -> $60.
select pg_temp.person(6, 'under_200');
select pg_temp.screening(6, pg_temp.slip(7000, 15));
select pg_temp.expect('half-month payslip 7,000 over 15 days counts as 14,000: g2, the group they said', 6, 35, 'ai_evidence');
insert into results select 'half-month figure is doubled exactly once', (c->>'monthly_php')::numeric = 14000, c::text from (select pg_temp.c(6) c) x;

-- 7. 30,000 a month: still $60, flagged for the team to confirm $140.
select pg_temp.person(7, 'under_200');
select pg_temp.screening(7, pg_temp.slip(30000, 30));
select pg_temp.expect('30,000 a month gives g4 (top 60), not g5', 7, 60, 'ai_evidence');
insert into results select '30,000 a month is flagged review_for g5', c->>'review_for' = 'g5' and c->>'group' = 'g4', c::text from (select pg_temp.c(7) c) x;

-- 8. Not pesos: ignored.
select pg_temp.person(8, 'under_200');
select pg_temp.screening(8, pg_temp.slip(30000, 30, 5, 'USD'));
select pg_temp.expect('a payslip in dollars is ignored', 8, 35, 'sign_up');

-- 9. Income score 8: not good enough (9 or 10 only).
select pg_temp.person(9, 'under_200');
select pg_temp.screening(9, pg_temp.slip(30000, 30), 8);
select pg_temp.expect('income score 8 is ignored', 9, 35, 'sign_up');
select pg_temp.person(10, 'under_200');
select pg_temp.screening(10, pg_temp.slip(30000, 30), 10);
select pg_temp.expect('income score 10 counts', 10, 60, 'ai_evidence');

-- 11-13. A problem, a warning, or unreadable: ignored.
select pg_temp.person(11, 'under_200');
select pg_temp.screening(11, pg_temp.slip(30000, 30) || '{"problem": "looks generated"}'::jsonb);
select pg_temp.expect('a payslip with a problem is ignored', 11, 35, 'sign_up');
select pg_temp.person(12, 'under_200');
select pg_temp.screening(12, pg_temp.slip(30000, 30) || '{"warnings": ["looks edited"]}'::jsonb);
select pg_temp.expect('a payslip with a warning is ignored', 12, 35, 'sign_up');
select pg_temp.person(13, 'under_200');
select pg_temp.screening(13, pg_temp.slip(30000, 30) || '{"readable": false}'::jsonb);
select pg_temp.expect('an unreadable payslip is ignored', 13, 35, 'sign_up');

-- 14-16. Not a payslip: bank statement / GCash history / remittance stay for the team.
select pg_temp.person(14, 'under_200');
select pg_temp.screening(14, pg_temp.slip(30000, 30, 5, 'PHP', 'bank_statement') || '{"monthly_in": 30000}'::jsonb);
select pg_temp.expect('a pre-screening bank statement is ignored', 14, 35, 'sign_up');
select pg_temp.person(15, 'under_200');
select pg_temp.upload(15, 30000, 1, null, 'gcash_history');
select pg_temp.expect('an uploaded GCash history is ignored even when green', 15, 35, 'sign_up');
select pg_temp.person(16, 'under_200');
select pg_temp.upload(16, 30000, 1, null, 'bank_statement');
select pg_temp.expect('an uploaded bank statement is ignored even when green', 16, 35, 'sign_up');

-- 17. A declined document never counts.
select pg_temp.person(17, 'under_200');
select pg_temp.upload(17, 30000, 1, 'declined');
select pg_temp.expect('a declined payslip is ignored', 17, 35, 'sign_up');

-- 18/19. Older than 90 days: ignored (pre-screening by its period end, upload by its date).
select pg_temp.person(18, 'under_200');
select pg_temp.screening(18, pg_temp.slip(30000, 30, 120));
select pg_temp.expect('a payslip that ended 120 days ago is ignored', 18, 35, 'sign_up');
select pg_temp.person(19, 'under_200');
select pg_temp.upload(19, 30000, 1, null, 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'done', interval '100 days');
select pg_temp.expect('an upload from 100 days ago is ignored', 19, 35, 'sign_up');
select pg_temp.person(20, 'under_200');
select pg_temp.screening(20, pg_temp.slip(30000, 30, 80));
select pg_temp.expect('a payslip that ended 80 days ago still counts', 20, 60, 'ai_evidence');

-- 21. Evidence can never lower a ceiling.
select pg_temp.person(21, '700_plus');
select pg_temp.screening(21, pg_temp.slip(5000, 30));
select pg_temp.expect('a 5,000 payslip does not lower a 60 sign-up ceiling', 21, 60, 'sign_up');
select pg_temp.person(22, '700_plus');
select pg_temp.upload(22, 4000, 0.5);
select pg_temp.expect('a small uploaded payslip does not lower a 60 sign-up ceiling', 22, 60, 'sign_up');

-- 23-27. Malformed reads: ignored, no error.
select pg_temp.person(23, 'under_200');
select pg_temp.screening(23, '"not an object"'::jsonb);
select pg_temp.expect('a read that is a plain string is ignored', 23, 35, 'sign_up');
select pg_temp.person(24, 'under_200');
select pg_temp.screening(24, 'null'::jsonb);
select pg_temp.expect('a null read is ignored', 24, 35, 'sign_up');
select pg_temp.person(25, 'under_200');
select pg_temp.screening(25, '[1, 2, 3]'::jsonb);
select pg_temp.expect('a read that is a list is ignored', 25, 35, 'sign_up');
select pg_temp.person(26, 'under_200');
select pg_temp.screening(26, pg_temp.slip(30000, 30) || '{"net_pay": "a lot", "period_end": "soon"}'::jsonb);
select pg_temp.expect('a net pay that is not a number is ignored', 26, 35, 'sign_up');
select pg_temp.person(27, 'under_200');
insert into public.pre_screenings (user_id, grade, graded_at, verdict)
  values (pg_temp.u(27), '{"income": {"score": "high", "read": {"doc_type": "payslip"}}}'::jsonb, now(), 'good');
select pg_temp.expect('a score that is not a number is ignored', 27, 35, 'sign_up');
-- The same read saved as a JSON string still parses.
select pg_temp.person(28, 'under_200');
select pg_temp.screening(28, to_jsonb(pg_temp.slip(15000)::text));
select pg_temp.expect('a read saved as a JSON string is still understood', 28, 45, 'ai_evidence');

-- 29. No pre-screening and no documents: unchanged.
select pg_temp.person(29, 'under_200');
select pg_temp.expect('no evidence: low sign-up answer stays 35', 29, 35, 'sign_up');
select pg_temp.person(30, null, null);
select pg_temp.expect('no evidence, never answered: default 60', 30, 60, 'sign_up');
insert into results select 'never answered still reads answered = false', (c->>'answered')::boolean = false, c::text from (select pg_temp.c(30) c) x;
select pg_temp.person(31, '700_plus', 'none');
select pg_temp.expect('income type none stays 35 without evidence', 31, 35, 'sign_up');

-- 32-36. Uploaded payslips with a clean AI check that nobody decided yet.
select pg_temp.person(32, 'under_200');
select pg_temp.upload(32, 8750, 0.5);
select pg_temp.expect('a clean undecided uploaded payslip (17,500 a month) lifts g2 to g3 (top 45)', 32, 45, 'ai_evidence');
insert into results select 'the uploaded payslip is named as the evidence',
  c->>'evidence' = 'document' and (c->>'monthly_php')::numeric = 17500, c::text from (select pg_temp.c(32) c) x;
select pg_temp.person(33, 'under_200');
select pg_temp.upload(33, 30000, 1, null, 'payslip', 'green', 'looks_good', 85, '["one flag"]'::jsonb);
select pg_temp.expect('an uploaded payslip with a flag is ignored', 33, 35, 'sign_up');
select pg_temp.person(34, 'under_200');
select pg_temp.upload(34, 30000, 1, null, 'payslip', 'green', 'looks_good', 80);
select pg_temp.expect('an uploaded payslip scored 80 is ignored', 34, 35, 'sign_up');
select pg_temp.person(35, 'under_200');
select pg_temp.upload(35, 30000, 1, null, 'payslip', 'orange', 'needs_review', 90);
select pg_temp.expect('an orange uploaded payslip is ignored', 35, 35, 'sign_up');
select pg_temp.person(36, 'under_200');
select pg_temp.upload(36, 30000, 1, null, 'payslip', 'green', 'looks_good', 85, '[]'::jsonb, 'PHP', 'processing');
select pg_temp.expect('an upload still being read is ignored', 36, 35, 'sign_up');

-- 37/38. Several items: the lowest figure is the one that counts.
select pg_temp.person(37, 'under_200');
select pg_temp.screening(37, pg_temp.slip(25000, 30));
select pg_temp.upload(37, 9500);
select pg_temp.expect('25,000 and 9,500 disagree: the lower one counts, so nothing changes', 37, 35, 'sign_up');
select pg_temp.person(38, 'under_200');
select pg_temp.screening(38, pg_temp.slip(30000, 30));
select pg_temp.upload(38, 14000);
select pg_temp.expect('30,000 and 14,000: the lower figure decides (g2)', 38, 35, 'ai_evidence');
insert into results select 'the lower figure means no review flag',
  (c->>'monthly_php')::numeric = 14000 and not (c ? 'review_for'), c::text from (select pg_temp.c(38) c) x;

-- 39. Only the LATEST pre-screening counts.
select pg_temp.person(39, 'under_200');
select pg_temp.screening(39, pg_temp.slip(20000, 30), 9, 'good', interval '10 days');
select pg_temp.screening(39, pg_temp.slip(20000, 30), 4, 'weak', interval '1 day');
select pg_temp.expect('an older good pre-screening does not count once a newer one is weak', 39, 35, 'sign_up');

-- 40-42. The pre-screening as a whole must be good and not turned down by the team.
select pg_temp.person(40, 'under_200');
select pg_temp.screening(40, pg_temp.slip(20000, 30), 9, 'ok');
select pg_temp.expect('pre-screening verdict "ok" is not enough', 40, 35, 'sign_up');
select pg_temp.person(41, 'under_200');
select pg_temp.screening(41, pg_temp.slip(20000, 30), 9, 'good', interval '2 days', 'not_fit');
select pg_temp.expect('team said not a fit: payslip ignored', 41, 35, 'sign_up');
select pg_temp.person(42, 'under_200');
select pg_temp.screening(42, pg_temp.slip(20000, 30), 9, 'good', interval '2 days', null, true);
select pg_temp.expect('team rejected the pre-screening: payslip ignored', 42, 35, 'sign_up');

-- 43-46. Pay-period handling.
select pg_temp.person(43, 'under_200');
select pg_temp.screening(43, pg_temp.slip(60000, 61));
insert into results select 'a 61-day payslip of 60,000 is scaled to one month (29,508)',
  (c->>'monthly_php')::numeric = 29508 and (c->>'ceiling')::numeric = 60 and c->>'review_for' = 'g5', c::text from (select pg_temp.c(43) c) x;
select pg_temp.person(44, 'under_200');
select pg_temp.screening(44, pg_temp.slip(7000, 10));
select pg_temp.expect('a 10-day payslip of 7,000 is NOT doubled', 44, 35, 'sign_up');
select pg_temp.person(45, 'under_200');
select pg_temp.screening(45, pg_temp.slip(7000, 7));
select pg_temp.expect('a weekly payslip of 7,000 is NOT multiplied', 45, 35, 'sign_up');
select pg_temp.person(46, 'under_200');
select pg_temp.screening(46, pg_temp.slip(7500, 13));
select pg_temp.expect('a 13-day payslip of 7,500 counts as 15,000: right on the g3 line', 46, 45, 'ai_evidence');
select pg_temp.person(47, 'under_200');
select pg_temp.screening(47, pg_temp.slip(7499, 16));
select pg_temp.expect('a 16-day payslip of 7,499 counts as 14,998: just under the g3 line', 47, 35, 'ai_evidence');
insert into results select 'exactly 25,000 belongs to g5 (review), 24,999 to g4',
  (app_private.prescreen_payslip_monthly_php(pg_temp.slip(25000, 30)) = 25000)
  and (app_private.prescreen_payslip_monthly_php(pg_temp.slip(24999, 30)) = 24999)
  and app_private.ladder_group_for_php(25000) = 'g5' and app_private.ladder_group_for_php(24999) = 'g4', '';

-- 48. A period that ends after the grading day is dated on the grading day.
select pg_temp.person(48, 'under_200');
select pg_temp.screening(48, pg_temp.slip(15000, 30, -10));
insert into results select 'a period ending in the future is dated the day it was graded',
  (c->>'proof_until')::date = ((now() - interval '2 days')::date + 90), c::text from (select pg_temp.c(48) c) x;

-- 49. safe_num never raises.
insert into results select 'safe_num reads numbers and returns null for anything else',
  app_private.safe_num('12.5') = 12.5 and app_private.safe_num(' 9 ') = 9 and app_private.safe_num('nine') is null
  and app_private.safe_num('') is null and app_private.safe_num(null) is null, '';

-- What the borrower's own app is told.
grant select on results to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(7));
insert into results select 'borrower view of an AI-read ceiling: a plain 60, no figure, no review flag, no evidence kind, no group',
  (v->>'ceiling')::numeric = 60 and v->>'source' = 'sign_up' and (v->>'answered')::boolean and v->>'mode' = 'step' and not (v ? 'group')
    and not (v ? 'monthly_php') and not (v ? 'review_for') and not (v ? 'evidence') and not (v ? 'base_ceiling'),
  v::text from (select public.my_limit_ceiling() v) x;
insert into results select 'borrower lifted by a payslip is told until when it counts',
  v ? 'proof_until', v::text from (select public.my_limit_ceiling() v) x;
reset role;
-- Sign-up alone already gives 60: the payslip changes nothing for them, so no "counts until" date.
select pg_temp.person(50, '400_700');
select pg_temp.screening(50, pg_temp.slip(15000, 30));
select pg_temp.expect('said g4 (top 60), a 15,000 payslip shows less: ignored, never lowered', 50, 60, 'sign_up');
set role authenticated;
select pg_temp.as_user(pg_temp.u(50));
insert into results select 'borrower whose sign-up answer already gave 60 gets no "counts until" date',
  (v->>'ceiling')::numeric = 60 and not (v ? 'proof_until'), v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(1));
insert into results select 'borrower view of a team ceiling: the number, the team as source, their own rule only',
  v = jsonb_build_object('ceiling', 30, 'source', 'team', 'answered', true, 'mode', 'step', 'prior', 'spin'), v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(4));
insert into results select 'borrower view of a sign-up ceiling: their own rule only',
  v = jsonb_build_object('ceiling', 35, 'source', 'sign_up', 'answered', true, 'mode', 'budget', 'prior', 'spin', 'budget', 5, 'budget_left', 5), v::text from (select public.my_limit_ceiling() v) x;
select pg_temp.as_user(pg_temp.u(2));
insert into results select 'borrower view of approved proof: the ceiling and the date, never the peso figure',
  (v->>'ceiling')::numeric = 80 and v->>'source' = 'income_proof' and v ? 'proof_until' and not (v ? 'monthly_php') and v->>'mode' = 'step', v::text from (select public.my_limit_ceiling() v) x;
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
select pg_temp.person(61, 'under_200');                                  -- approved 15,000 document, newer 30,000 payslip
select pg_temp.upload(61, 15000, 1, 'approved');
select pg_temp.screening(61, pg_temp.slip(30000, 30));
select pg_temp.person(62, 'under_200');                                  -- 30,000, one loan fully repaid
select pg_temp.screening(62, pg_temp.slip(30000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount)
  values (pg_temp.u(62), now() - interval '20 days', 'Paid', 16.5, 16.5);
select pg_temp.person(63, 'under_200');                                  -- 30,000, only a refunded loan
select pg_temp.screening(63, pg_temp.slip(30000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount, refunded_at)
  values (pg_temp.u(63), now() - interval '20 days', 'Paid', 16.5, 16.5, now() - interval '19 days');
select pg_temp.person(64, 'under_200');                                  -- 30,000, loan still open (part paid)
select pg_temp.screening(64, pg_temp.slip(30000, 30));
insert into public.loans (borrower_user_id, funded_at, repayment_status, repaid_amount, total_repayment_amount)
  values (pg_temp.u(64), now() - interval '5 days', 'Partial', 8, 16.5);
select pg_temp.person(65, 'under_200');                                  -- 145,000: far outside the normal range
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
  exists (select 1 from review where r->>'user_id' = pg_temp.u(1)::text and (r->>'suggested_ceiling')::numeric = 45 and r->>'suggested_group' = 'g3'
    and (r->>'ceiling')::numeric = 30 and r->>'source' = 'team'), '';
insert into results select 'review list: an approved g3 (15,000) with a 30,000 payslip is listed for g5',
  exists (select 1 from review where r->>'user_id' = pg_temp.u(61)::text and (r->>'suggested_ceiling')::numeric = 80 and (r->>'ceiling')::numeric = 45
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
select pg_temp.check('funded before the switch, limit 50 above the g2 top: ceiling 50, still g2, marked grandfathered',
  (pg_temp.c(2101)->>'ceiling')::numeric = 50 and pg_temp.c(2101)->>'group' = 'g2' and (pg_temp.c(2101)->>'grandfathered')::boolean
  and (pg_temp.c(2101)->>'group_top')::numeric = 35, pg_temp.c(2101)::text);
select pg_temp.mk(2102, 'under_200', 50);                       -- the same person with no loan before the switch
select pg_temp.loan(2102, 2102, '2026-12-08 00:00:00+07', 50);
select pg_temp.check('first loan funded exactly at the switch: not grandfathered (ceiling is the g2 top; the limit itself is never cut)',
  (pg_temp.c(2102)->>'ceiling')::numeric = 35 and not (pg_temp.c(2102) ? 'grandfathered') and pg_temp.cs(2102) = 50, pg_temp.c(2102)::text);
select pg_temp.mk(2103, 'under_200', 50);
select pg_temp.loan(2103, 2103, '2026-12-07 23:59:59+07', 50);
select pg_temp.check('a loan funded one second before the switch: grandfathered',
  (pg_temp.c(2103)->>'ceiling')::numeric = 50 and (pg_temp.c(2103)->>'grandfathered')::boolean, pg_temp.c(2103)::text);

select pg_temp.mk(2104, null, 25);                              -- never answered (old rules 60); document from before the switch shows 13,000
select pg_temp.doc_at(2104, 13000, '2026-11-29 10:00+08');
select pg_temp.loan(2104, 2104, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('document 13,000 from before the switch + a loan from before (limit 25): the g2 top 35, the old top 60 is NOT kept',
  pg_temp.c(2104)->>'group' = 'g2' and (pg_temp.c(2104)->>'ceiling')::numeric = 35 and not (pg_temp.c(2104) ? 'grandfathered')
  and pg_temp.c(2104)->>'old_rule' = 'step', pg_temp.c(2104)::text);
select pg_temp.mk(2105, null, 15);                              -- the same document, never had a loan: the new top applies
select pg_temp.doc_at(2105, 13000, '2026-11-29 10:00+08');
select pg_temp.check_docs('the same document with NO funded loan: the g2 top 35 (this borrower''s ceiling was 60 under the old rules)',
  pg_temp.c(2105)->>'group' = 'g2' and (pg_temp.c(2105)->>'ceiling')::numeric = 35 and not (pg_temp.c(2105) ? 'grandfathered'), pg_temp.c(2105)::text);

select pg_temp.mk(2106, null, 25);                              -- never answered (60); a document AFTER the switch shows 30,000
select pg_temp.doc_at(2106, 30000, '2026-12-09 10:00+08');
select pg_temp.loan(2106, 2106, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('a document approved AFTER the switch showing 30,000: g5 top 80, never the retired 140',
  pg_temp.c(2106)->>'group' = 'g5' and (pg_temp.c(2106)->>'ceiling')::numeric = 80 and not (pg_temp.c(2106) ? 'grandfathered')
  and app_private.limit_ceiling_prior(pg_temp.u(2106)) = 60, pg_temp.c(2106)::text);
select pg_temp.mk(2107, null, 25);                              -- never answered (60); a document after the switch shows 8,000
select pg_temp.doc_at(2107, 8000, '2026-12-09 10:00+08');
select pg_temp.loan(2107, 2107, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('a document approved after the switch showing 8,000, limit 25: g1, ceiling 25 (its top; they are at it, no growth to 35)',
  pg_temp.c(2107)->>'group' = 'g1' and (pg_temp.c(2107)->>'ceiling')::numeric = 25 and not (pg_temp.c(2107) ? 'grandfathered')
  and app_private.limit_ceiling_prior(pg_temp.u(2107)) = 35, pg_temp.c(2107)::text);
select pg_temp.mk(2108, null, 25);                              -- before the switch 30,000 (old rules 140), cs 25
select pg_temp.doc_at(2108, 30000, '2026-11-29 10:00+08');
select pg_temp.loan(2108, 2108, '2026-11-25 10:00+08', 25);
select pg_temp.check_docs('a document from BEFORE the switch showing 30,000 + a loan from before: the g5 top 80, the retired 140 is NOT kept',
  pg_temp.c(2108)->>'group' = 'g5' and (pg_temp.c(2108)->>'ceiling')::numeric = 80 and not (pg_temp.c(2108) ? 'grandfathered'), pg_temp.c(2108)::text);

select pg_temp.mk(2109, 'under_10k', 20);                       -- the new lowest answer, with a loan from before
select pg_temp.loan(2109, 2109, '2026-11-25 10:00+08', 20);
select pg_temp.check('new low answer (under_10k) + a loan from before, limit 20: g1 top 25 (never the old 35)',
  pg_temp.c(2109)->>'group' = 'g1' and (pg_temp.c(2109)->>'ceiling')::numeric = 25 and not (pg_temp.c(2109) ? 'grandfathered'), pg_temp.c(2109)::text);
select pg_temp.mk(2110, '15_20k', 20);                          -- g3 (45); the old rules gave 60
select pg_temp.loan(2110, 2110, '2026-11-25 10:00+08', 20);
select pg_temp.check('said 15_20k + a loan from before, limit 20: the g3 top 45 (the old top 60 is NOT kept)',
  pg_temp.c(2110)->>'group' = 'g3' and (pg_temp.c(2110)->>'ceiling')::numeric = 45 and not (pg_temp.c(2110) ? 'grandfathered'), pg_temp.c(2110)::text);
-- frozen = the limit they have, and only a REAL loan from before the switch counts
select pg_temp.mk(2120, 'under_10k', 30); select pg_temp.loan(2120, 2120, '2026-11-25 10:00+08', 30);
select pg_temp.check('g1 with limit 30 and a loan from before: ceiling 30 = their limit (frozen, not the old 35)',
  (pg_temp.c(2120)->>'ceiling')::numeric = 30 and (pg_temp.c(2120)->>'grandfathered')::boolean and (pg_temp.c(2120)->>'group_top')::numeric = 25, pg_temp.c(2120)::text);
select pg_temp.mk(2121, 'under_10k', 30); select pg_temp.loan(2121, 2121, '2026-11-25 10:00+08', 30);
update public.loans set refunded_at = '2026-11-26 10:00+08' where id = pg_temp.l(2121);
select pg_temp.mk(2122, 'under_10k', 30); select pg_temp.loan(2122, 2122, '2026-11-25 10:00+08', 30);
update public.loans set is_test = true where id = pg_temp.l(2122);
select pg_temp.check('the grandfather check ignores a refunded loan and a test loan: ceiling is the g1 top 25, not marked',
  (pg_temp.c(2121)->>'ceiling')::numeric = 25 and not (pg_temp.c(2121) ? 'grandfathered')
  and (pg_temp.c(2122)->>'ceiling')::numeric = 25 and not (pg_temp.c(2122) ? 'grandfathered'), pg_temp.c(2121)::text || pg_temp.c(2122)::text);
select pg_temp.mk(2111, '15_20k', 20);                          -- the same answer, no loan yet
select pg_temp.check('said 15_20k, no loan yet: the g3 top 45', (pg_temp.c(2111)->>'ceiling')::numeric = 45 and not (pg_temp.c(2111) ? 'grandfathered'), pg_temp.c(2111)::text);
select pg_temp.mk(2112, '200_400', 40);                         -- team number below their limit: taken as it is
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(2112), 25);
select pg_temp.loan(2112, 2112, '2026-11-25 10:00+08', 40);
select pg_temp.check('a team number is taken as it is, even below the limit and with a loan from before (the limit itself stays 40)',
  (pg_temp.c(2112)->>'ceiling')::numeric = 25 and not (pg_temp.c(2112) ? 'grandfathered') and pg_temp.cs(2112) = 40, pg_temp.c(2112)::text);
select pg_temp.mk(2113, '200_400', 20);                         -- nothing to protect: ceiling 60 either way
select pg_temp.loan(2113, 2113, '2026-11-25 10:00+08', 20);
select pg_temp.check('old and new top the same (60): not marked grandfathered',
  (pg_temp.c(2113)->>'ceiling')::numeric = 60 and not (pg_temp.c(2113) ? 'grandfathered'), pg_temp.c(2113)::text);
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
              where k not in ('ceiling', 'mode', 'prior', 'source', 'answered', 'proof_until', 'budget', 'budget_left')),
  (select jsonb_agg(v)::text from views));
select pg_temp.check('my_limit_ceiling: never the peso figure, the group, the start, the review, the evidence or the floor',
  not exists (select 1 from views where v ?| array['monthly_php', 'group', 'start', 'review_for', 'evidence', 'base_ceiling', 'old_rule',
                                                   'grandfathered', 'group_top', 'team_ceiling']),
  (select jsonb_agg(v)::text from views));
select pg_temp.check('my_limit_ceiling: nothing in it names a group or a peso amount',
  not exists (select 1 from views where v::text ~ 'g[1-5]|000|php'), (select jsonb_agg(v)::text from views));
select pg_temp.check('my_limit_ceiling g1: ceiling 25, budget mode, budget 2, all of it left',
  (select v from views where n = 1001) = jsonb_build_object('ceiling', 25, 'mode', 'budget', 'prior', 'spin', 'source', 'sign_up', 'answered', true, 'budget', 2, 'budget_left', 2),
  (select v::text from views where n = 1001));
select pg_temp.check('my_limit_ceiling g2: ceiling 35, budget mode, budget 5',
  (select v from views where n = 1002) = jsonb_build_object('ceiling', 35, 'mode', 'budget', 'prior', 'spin', 'source', 'sign_up', 'answered', true, 'budget', 5, 'budget_left', 5),
  (select v::text from views where n = 1002));
select pg_temp.check('my_limit_ceiling g3: step mode, no budget keys',
  (select v from views where n = 1004) = jsonb_build_object('ceiling', 45, 'mode', 'step', 'prior', 'step', 'source', 'sign_up', 'answered', true),
  (select v::text from views where n = 1004));
select pg_temp.check('my_limit_ceiling never answered: answered false (the app asks the income question)',
  (select v from views where n = 1010) = jsonb_build_object('ceiling', 60, 'mode', 'step', 'prior', 'step', 'source', 'sign_up', 'answered', false),
  (select v::text from views where n = 1010));
select pg_temp.check('my_limit_ceiling approved document g5: ceiling 80, step, the date, no figure',
  (select v - 'proof_until' from views where n = 1108) = jsonb_build_object('ceiling', 80, 'mode', 'step', 'prior', 'step', 'source', 'income_proof', 'answered', true)
  and (select v ? 'proof_until' from views where n = 1108), (select v::text from views where n = 1108));
select pg_temp.check('my_limit_ceiling legacy joiner: step mode, the old ceiling',
  (select v from views where n = 2001) = jsonb_build_object('ceiling', 35, 'mode', 'step', 'prior', 'step', 'source', 'sign_up', 'answered', true)
  and (select (v->>'ceiling')::numeric = 140 and v->>'mode' = 'step' and not (v ? 'monthly_php') from views where n = 2006),
  (select v::text from views where n = 2001));
select pg_temp.check('my_limit_ceiling grandfathered: just the ceiling they keep (50), nothing that says why',
  (select (v->>'ceiling')::numeric = 50 and v->>'mode' = 'budget' from views where n = 2101), (select v::text from views where n = 2101));
select pg_temp.check('my_limit_ceiling AI-read payslip: shows as a sign-up answer, answered, with its date',
  (select v->>'source' = 'sign_up' and (v->>'answered')::boolean and v ? 'proof_until' and (v->>'ceiling')::numeric = 45 from views where n = 3),
  (select v::text from views where n = 3));
select pg_temp.check('my_limit_ceiling: anon cannot call it; signed out gets nothing',
  not has_function_privilege('anon', 'public.my_limit_ceiling()', 'execute') and has_function_privilege('authenticated', 'public.my_limit_ceiling()', 'execute'));
-- budget_left follows the spin rows: one waiting (+2), one opened 29 days ago (+1), one opened 31 days ago (not counted).
select pg_temp.mk(2201, '10_15k', 18);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind) values
  (pg_temp.u(2201), null, 2, 0, 18, 20, now() + interval '2 days', null, true, 'early'),
  (pg_temp.u(2201), null, 1, 0, 17, 18, now() - interval '29 days', now() - interval '29 days', false, 'early'),
  (pg_temp.u(2201), null, 2, 0, 15, 17, now() - interval '31 days', now() - interval '31 days', false, 'early');
set role authenticated;
select pg_temp.as_user(pg_temp.u(2201));
insert into results select 'my_limit_ceiling: budget_left = 5 - 2 waiting - 1 opened 29 days ago (31 days ago is free again) = 2',
  (public.my_limit_ceiling()->>'budget_left')::numeric = 2, public.my_limit_ceiling()::text;
reset role;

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
  (2321, 'under_200', 'made_up', 'under_200');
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
select pg_temp.check('admin_set_limit_ceiling: 10 is accepted; with no group named the borrower keeps their income group (g4)',
  (select not failed from adm where name = '10') and pg_temp.c(2401)->>'group' = 'g4' and (pg_temp.c(2401)->>'ceiling')::numeric = 10, pg_temp.c(2401)::text);
set role authenticated;
create temp table adm2 as select public.admin_set_limit_ceiling(pg_temp.u(2401), 80, ' proof seen ', 'g3') as r;
create temp table adm3 as select public.admin_set_limit_ceiling(p_user => pg_temp.u(2402), p_ceiling => 30, p_note => 'three named arguments') as r;
reset role;
select pg_temp.check('admin_set_limit_ceiling: 80 with group g3 is saved, shown back, and audit-logged',
  (select (r->>'ceiling')::numeric = 80 and r->>'group' = 'g3' and r->>'team_group' = 'g3' and (r->>'team_ceiling')::numeric = 80 and r->>'team_note' = 'proof seen' from adm2)
  and exists (select 1 from public.admin_audit_logs where target_user_id = pg_temp.u(2401) and action = 'limit_ceiling_set'
              and metadata->>'group' = 'g3' and (metadata->>'ceiling')::numeric = 80 and actor_user_id = pg_temp.u(99)), (select r::text from adm2));
select pg_temp.check('admin_set_limit_ceiling: a call with three arguments (the admin page today) still works; the group stays their income group (g4)',
  (select r->>'group' = 'g4' and r->'team_group' = 'null'::jsonb from adm3), (select r::text from adm3));
set role authenticated;
create temp table adm4 as select public.admin_set_limit_ceiling(pg_temp.u(2401), null) as r;
reset role;
select pg_temp.check('admin_set_limit_ceiling: null clears the team number (back to the sign-up answer)',
  (select r->>'source' = 'sign_up' and r->>'group' = 'g4' from adm4) and not exists (select 1 from public.borrower_limit_ceilings where user_id = pg_temp.u(2401)));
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

-- ════ K. the $10 start ═══════════════════════════════════════════════════════════════════════════════════
select pg_temp.mk(2501, 'under_10k', 15);
select pg_temp.mk(2502, 'under_10k', null);
select pg_temp.mk(2503, 'under_10k', 20);
select pg_temp.mk(2504, '10_15k', 15);
select pg_temp.mk(2505, 'under_10k', 15);
select pg_temp.loan(2505, 2505, '2026-12-09 10:00+08');
select pg_temp.mk(2506, 'under_10k', 15, 'approved', '2026-08-15+07');
select pg_temp.mk(2507, 'under_10k', 15);
insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(2507), pg_temp.u(2507), 15);   -- asked, never funded
create temp table starts as select n, app_private.apply_group_start(pg_temp.u(n)) as changed from generate_series(2501, 2507) n;
select pg_temp.check('apply_group_start: g1, never funded, limit 15 -> 10', (select changed from starts where n = 2501) and pg_temp.cs(2501) = 10);
select pg_temp.check('apply_group_start: g1, never funded, no limit saved -> 10', (select changed from starts where n = 2502) and pg_temp.cs(2502) = 10);
select pg_temp.check('apply_group_start: a limit that is not the default (20) is left alone', (select not changed from starts where n = 2503) and pg_temp.cs(2503) = 20);
select pg_temp.check('apply_group_start: g2 is left alone', (select not changed from starts where n = 2504) and pg_temp.cs(2504) = 15);
select pg_temp.check('apply_group_start: someone who has had a funded loan is left alone', (select not changed from starts where n = 2505) and pg_temp.cs(2505) = 15);
select pg_temp.check('apply_group_start: a legacy joiner is left alone', (select not changed from starts where n = 2506) and pg_temp.cs(2506) = 15);
select pg_temp.check('apply_group_start: a request that was never funded does not count as a loan', (select changed from starts where n = 2507) and pg_temp.cs(2507) = 10);
select pg_temp.check('apply_group_start: running it again changes nothing', not app_private.apply_group_start(pg_temp.u(2501)) and pg_temp.cs(2501) = 10);
select pg_temp.check('apply_group_start: someone who does not exist -> false', not app_private.apply_group_start(pg_temp.u(999998)));

-- ════ L. the growth step: apply_loan_progression (clock passed in) ═══════════════════════════════════════
-- Fixed times. F = a loan funded after the switch; D4 = four days later (72 hours have passed: a spin opens
-- at once); H2 = two hours after funding (a spin waits).
create temp table t as select
  timestamptz '2026-12-10 10:00:00+08' as f,
  timestamptz '2026-12-10 12:00:00+08' as h2,
  timestamptz '2026-12-14 10:00:00+08' as d4,
  timestamptz '2026-12-01 10:00:00+08' as before_switch;
grant select on t to authenticated;

-- L1. g2, an early repayment: each draw the server can make
select pg_temp.mk(3001, '10_15k'); select pg_temp.loan(3001, 3001, (select f from t));
select pg_temp.mk(3002, '10_15k'); select pg_temp.loan(3002, 3002, (select f from t));
select pg_temp.mk(3003, '10_15k'); select pg_temp.loan(3003, 3003, (select f from t));
create temp table l1 as select n, pg_temp.ap(n, 'early', 15, null, d, (select d4 from t)) as r from (values (3001, 1), (3002, 2), (3003, 3)) v(n, d);
select pg_temp.check('g2 early, draw +1: 15 -> 16, a spin row of kind early, marker spin',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 16 and r->>'kind' = 'early' from l1 where n = 3001) and pg_temp.cs(3001) = 16
  and (select kind = 'early' and drawn = 1 and bonus = 0 and from_limit = 15 and to_limit = 16 and applied_at = (select d4 from t) from public.limit_boost_spins where loan_id = pg_temp.l(3001))
  and pg_temp.mark(3001) = 'spin', (select r::text from l1 where n = 3001));
select pg_temp.check('g2 early, draw +2: 15 -> 17', (select r->>'status' = 'applied' from l1 where n = 3002) and pg_temp.cs(3002) = 17, (select r::text from l1 where n = 3002));
select pg_temp.check('g2 early, a draw of +3 is not in the rules: cut to +2 by the database', pg_temp.cs(3003) = 17
  and (select drawn = 2 from public.limit_boost_spins where loan_id = pg_temp.l(3003)), (select r::text from l1 where n = 3003));

-- L2. g1, early and full; the $10 floor
select pg_temp.mk(3011, 'under_10k', 10); select pg_temp.loan(3011, 3011, (select f from t), 10);
select pg_temp.mk(3012, 'under_10k', 10); select pg_temp.loan(3012, 3012, (select f from t), 10);
select pg_temp.mk(3013, 'under_10k', 10); select pg_temp.loan(3013, 3013, (select f from t), 10); select pg_temp.loan(30131, 3013, (select f from t), 10);
create temp table l2a as select pg_temp.ap(3011, 'early', 10, null, 2, (select d4 from t)) as r;
create temp table l2b as select pg_temp.ap(3012, 'full', 10, null, null, (select d4 from t)) as r;
select pg_temp.check('g1 early: +1 only (a draw of 2 is cut to 1): 10 -> 11, never a jump to 15',
  pg_temp.cs(3011) = 11 and (select from_limit = 10 and to_limit = 11 and drawn = 1 from public.limit_boost_spins where loan_id = pg_temp.l(3011)), (select r::text from l2a));
select pg_temp.check('g1 second half: the whole month''s +2: 10 -> 12',
  pg_temp.cs(3012) = 12 and (select kind = 'full' and drawn = 2 from public.limit_boost_spins where loan_id = pg_temp.l(3012)), (select r::text from l2b));
create temp table l2c as select pg_temp.ap(3013, 'full', 10, null, null, (select d4 from t)) as r;
create temp table l2d as select pg_temp.ap(30131, 'early', 12, null, 1, (select d4 from t) + interval '5 days') as r;
select pg_temp.check('g1: after the month''s +2, the next early repayment earns nothing (marker none, no spin row, limit 12)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l2d) and pg_temp.cs(3013) = 12 and pg_temp.spins(30131) = 0 and pg_temp.mark(30131) = 'none',
  (select r::text from l2d));

-- L3. g2 second half: everything left of the month
select pg_temp.mk(3021, '10_15k'); select pg_temp.loan(3021, 3021, (select f from t));
create temp table l3 as select pg_temp.ap(3021, 'full', 15, null, null, (select d4 from t)) as r;
select pg_temp.check('g2 second half, nothing used yet: the whole +5: 15 -> 20',
  pg_temp.cs(3021) = 20 and (select kind = 'full' and drawn = 5 and bonus = 0 from public.limit_boost_spins where loan_id = pg_temp.l(3021)), (select r::text from l3));
select pg_temp.mk(3022, '10_15k'); select pg_temp.loan(3022, 3022, (select f from t)); select pg_temp.loan(30221, 3022, (select f from t) + interval '5 days', 17);
create temp table l3a as select pg_temp.ap(3022, 'early', 15, null, 2, (select d4 from t)) as r;
create temp table l3b as select pg_temp.ap(30221, 'full', 17, null, null, (select d4 from t) + interval '10 days') as r;
select pg_temp.check('g2 second half after an early +2 the same month: the remaining +3 (17 -> 20), 5 in total',
  pg_temp.cs(3022) = 20 and (select drawn = 3 and from_limit = 17 and to_limit = 20 from public.limit_boost_spins where loan_id = pg_temp.l(30221)), (select r::text from l3b));

-- L4. three quick loans, all repaid within hours: the rows wait, and waiting rows count
select pg_temp.mk(3031, '10_15k');
select pg_temp.loan(30311, 3031, (select f from t)); select pg_temp.loan(30312, 3031, (select f from t));
select pg_temp.loan(30313, 3031, (select f from t)); select pg_temp.loan(30314, 3031, (select f from t));
create temp table l4 as select n, pg_temp.ap(n, 'early', 15, null, 2, (select h2 from t)) as r from generate_series(30311, 30314) n order by n;
select pg_temp.check('three quick loans drawing +2 each: saved as +2, +2, +1 (waiting rows count toward the month)',
  (select array_agg(drawn order by loan_id) from public.limit_boost_spins where user_id = pg_temp.u(3031)) = array[2, 2, 1]::numeric[]
  and (select bool_and(r->>'status' = 'waiting') from l4 where n < 30314) and pg_temp.cs(3031) = 15,
  (select jsonb_agg(r)::text from l4));
select pg_temp.check('the fourth quick loan the same month: nothing (none / budget), no spin row, marker none',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l4 where n = 30314) and pg_temp.spins(30314) = 0 and pg_temp.mark(30314) = 'none',
  (select r::text from l4 where n = 30314));
select pg_temp.check('two calls in a row that together would pass the budget: what was planned never passes $5',
  (select sum(drawn + bonus) from public.limit_boost_spins where user_id = pg_temp.u(3031)) = 5);
-- they open one by one, 72 hours apart, and the limit ends exactly $5 higher
create temp table l4u (step text, done integer);
insert into l4u select 'a', app_private.unlock_limit_spins_at((select f from t) + interval '72 hours');
insert into l4u select 'b', app_private.unlock_limit_spins_at((select f from t) + interval '144 hours');
insert into l4u select 'c', app_private.unlock_limit_spins_at((select f from t) + interval '216 hours');
select pg_temp.check('three quick loans: opened 72 hours apart, the limit ends at 20 (15 + 5), never more',
  pg_temp.cs(3031) = 20 and (select count(*) = 3 and sum(to_limit - from_limit) = 5 from public.limit_boost_spins where user_id = pg_temp.u(3031) and applied_at is not null),
  (select string_agg(step || ':' || done, ' ') from l4u));

-- L5. seven quick loans drawing +1: five grow the limit, the sixth and seventh earn nothing
select pg_temp.mk(3041, '10_15k');
select pg_temp.loan(30410 + i, 3041, (select f from t)) from generate_series(1, 7) i;
create temp table l5 as select i, pg_temp.ap(30410 + i, 'early', 15, null, 1, (select h2 from t)) as r from generate_series(1, 7) i order by i;
select pg_temp.check('seven quick loans: the first five save +1 each, the sixth and the seventh earn nothing',
  (select count(*) = 5 from public.limit_boost_spins where user_id = pg_temp.u(3041))
  and (select bool_and(r->>'status' = 'none') from l5 where i in (6, 7)) and (select bool_and(r->>'status' = 'waiting') from l5 where i <= 5),
  (select jsonb_agg(r->>'status' order by i)::text from l5));

-- L6. the month is a rolling 30 days, by when a raise was opened
select pg_temp.mk(3051, '10_15k', 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(3051), null, 5, 0, 15, 20, timestamptz '2026-12-13 10:00+08', timestamptz '2026-12-13 10:00+08', false, 'full');
select pg_temp.loan(30511, 3051, timestamptz '2027-01-05 10:00+08', 20); select pg_temp.loan(30512, 3051, timestamptz '2027-01-05 10:00+08', 20);
select pg_temp.loan(30513, 3051, timestamptz '2027-01-05 10:00+08', 20);
create temp table l6a as select pg_temp.ap(30511, 'early', 20, null, 1, timestamptz '2026-12-13 10:00+08' + interval '30 days' - interval '1 second') as r;
create temp table l6b as select pg_temp.ap(30512, 'early', 20, null, 1, timestamptz '2026-12-13 10:00+08' + interval '30 days') as r;
select pg_temp.check('one second before 30 days after the +5: the month is still used up (nothing)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l6a), (select r::text from l6a));
select pg_temp.check('exactly 30 days after the +5: STILL used up (the window is closed on both ends)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from l6b) and pg_temp.cs(3051) = 20, (select r::text from l6b));
create temp table l6c as select pg_temp.ap(30513, 'early', 20, null, 1, timestamptz '2026-12-13 10:00+08' + interval '30 days' + interval '1 second') as r;
select pg_temp.check('30 days and one second after the +5: the month is free again (+1, 20 -> 21)',
  (select r->>'status' = 'applied' from l6c) and pg_temp.cs(3051) = 21, (select r::text from l6c));
select pg_temp.check('spin_budget_used: exactly 30 days still counts, one second more does not',
  app_private.spin_budget_used(pg_temp.u(3021), (select d4 from t) + interval '30 days', null, true) = 5
  and app_private.spin_budget_used(pg_temp.u(3021), (select d4 from t) + interval '30 days' + interval '1 second', null, true) = 0);

-- L7. the Shark bonus counts inside the month
select pg_temp.mk(3061, '10_15k'); select pg_temp.loan(3061, 3061, (select f from t));
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3061));
create temp table l7a as select pg_temp.ap(3061, 'early', 15, null, 1, (select d4 from t)) as r;
select pg_temp.check('Shark bonus with room in the month: +1 drawn +1 bonus = 15 -> 17, bonus on the row, the saved bonus used',
  pg_temp.cs(3061) = 17 and (select drawn = 1 and bonus = 1 from public.limit_boost_spins where loan_id = pg_temp.l(3061)) and not pg_temp.banked(3061), (select r::text from l7a));
select pg_temp.check('Shark bonus: it used $2 of the month, not $1', app_private.spin_budget_used(pg_temp.u(3061), (select d4 from t), null, true) = 2);
select pg_temp.mk(3062, '10_15k'); select pg_temp.loan(3062, 3062, (select f from t));
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3062));
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(3062), null, 4, 0, 15, 19, (select d4 from t) + interval '1 day', null, true, 'early');
create temp table l7b as select pg_temp.ap(3062, 'early', 15, null, 2, (select d4 from t)) as r;
select pg_temp.check('Shark bonus with $1 of the month left: the spin gives that $1, the bonus is NOT added on top and stays saved',
  (select drawn = 1 and bonus = 0 and to_limit - from_limit = 1 from public.limit_boost_spins where loan_id = pg_temp.l(3062)) and pg_temp.banked(3062), (select r::text from l7b));
select pg_temp.mk(3063, '10_15k'); select pg_temp.loan(3063, 3063, (select f from t));
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3063));
create temp table l7c as select pg_temp.ap(3063, 'full', 15, null, null, (select d4 from t)) as r;
select pg_temp.check('Shark bonus on a second-half repayment: the whole +5 and no more (15 -> 20), the bonus stays saved',
  pg_temp.cs(3063) = 20 and (select bonus = 0 from public.limit_boost_spins where loan_id = pg_temp.l(3063)) and pg_temp.banked(3063), (select r::text from l7c));
select pg_temp.mk(3064, 'under_10k', 10); select pg_temp.loan(3064, 3064, (select f from t), 10);
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(3064));
create temp table l7d as select pg_temp.ap(3064, 'early', 10, null, 1, (select d4 from t)) as r;
select pg_temp.check('g1 with a Shark bonus: +1 +1 = the whole month (10 -> 12), never past $2',
  pg_temp.cs(3064) = 12 and not pg_temp.banked(3064), (select r::text from l7d));

-- L8. the room under the top
select pg_temp.mk(3071, '10_15k', 34); select pg_temp.loan(3071, 3071, (select f from t), 34);
select pg_temp.mk(3072, '10_15k', 35); select pg_temp.loan(3072, 3072, (select f from t), 35);
select pg_temp.mk(3073, '10_15k', 33); select pg_temp.loan(3073, 3073, (select f from t), 33);
select pg_temp.mk(3074, 'under_10k', 25); select pg_temp.loan(3074, 3074, (select f from t), 25);
create temp table l8 as select n, pg_temp.ap(n, k, c, null, d, (select d4 from t)) as r
  from (values (3071, 'early', 34, 2), (3072, 'early', 35, 1), (3073, 'full', 33, null), (3074, 'full', 25, null)) v(n, k, c, d);
select pg_temp.check('g2 at 34, draw +2: only $1 of room under 35 (34 -> 35)', pg_temp.cs(3071) = 35
  and (select drawn = 1 from public.limit_boost_spins where loan_id = pg_temp.l(3071)), (select r::text from l8 where n = 3071));
select pg_temp.check('g2 at the top (35): nothing (none / ceiling), marker none, no spin row',
  (select r->>'status' = 'none' and r->>'reason' = 'ceiling' from l8 where n = 3072) and pg_temp.cs(3072) = 35 and pg_temp.spins(3072) = 0 and pg_temp.mark(3072) = 'none',
  (select r::text from l8 where n = 3072));
select pg_temp.check('g2 at 33, second half: +2, stops at 35', pg_temp.cs(3073) = 35, (select r::text from l8 where n = 3073));
select pg_temp.check('g1 at the top (25): nothing', (select r->>'status' = 'none' from l8 where n = 3074) and pg_temp.cs(3074) = 25, (select r::text from l8 where n = 3074));

-- L9. g3 / g4 / g5: +$10 a step, up to 45 / 60 / 80 (the kind is 'step'; the caller names the target)
select pg_temp.mk(3081, '15_20k', 35); select pg_temp.loan(3081, 3081, (select f from t), 35);
select pg_temp.mk(3082, '15_20k', 40); select pg_temp.loan(3082, 3082, (select f from t), 40);
select pg_temp.mk(3083, '15_20k', 45); select pg_temp.loan(3083, 3083, (select f from t), 45);
select pg_temp.mk(3084, '20_25k', 55); select pg_temp.loan(3084, 3084, (select f from t), 55);
select pg_temp.mk(3085, '200_400', 75); select pg_temp.doc_at(3085, 26000, '2026-11-29 10:00+08'); select pg_temp.loan(3085, 3085, (select f from t), 75);
select pg_temp.mk(3086, '15_20k', 15); select pg_temp.loan(3086, 3086, (select f from t), 15);
create temp table l9 as select n, pg_temp.ap(n, 'step', c, s, null, (select d4 from t)) as r
  from (values (3081, 35, 45), (3082, 40, 50), (3083, 45, 55), (3084, 55, 65), (3085, 75, 85), (3086, 15, 25)) v(n, c, s);
select pg_temp.check('g3 at 15: +10 -> 25, marker step, no spin row', pg_temp.cs(3086) = 25 and pg_temp.mark(3086) = 'step' and pg_temp.spins(3086) = 0, (select r::text from l9 where n = 3086));
select pg_temp.check('g3 at 35: +10 -> 45', pg_temp.cs(3081) = 45, (select r::text from l9 where n = 3081));
select pg_temp.check('g3 at 40: stops at the top 45', pg_temp.cs(3082) = 45, (select r::text from l9 where n = 3082));
select pg_temp.check('g3 at 45: nothing', (select r->>'status' = 'none' from l9 where n = 3083) and pg_temp.cs(3083) = 45, (select r::text from l9 where n = 3083));
select pg_temp.check('g4 at 55: stops at the top 60', pg_temp.cs(3084) = 60, (select r::text from l9 where n = 3084));
select pg_temp.check_docs('g5 at 75: stops at the top 80', pg_temp.cs(3085) = 80, (select r::text from l9 where n = 3085));

-- L10. the kind must fit the database's own rule; otherwise nothing is written ('changed', reason 'rule')
select pg_temp.mk(3091, '10_15k'); select pg_temp.loan(3091, 3091, (select f from t));
select pg_temp.mk(3092, '20_25k'); select pg_temp.loan(3092, 3092, (select f from t));
create temp table l10 as select n, k, pg_temp.ap(n, k, 15, s, d, (select d4 from t)) as r
  from (values (3091, 'step', 25, null), (3091, 'spin', null, 3), (3092, 'early', null, 1), (3092, 'full', null, null), (3092, 'spin', null, 3)) v(n, k, s, d);
select pg_temp.check('a ' || k || ' asked for a ' || case n when 3091 then 'monthly-budget (g2)' else '+$10 (g4)' end || ' borrower''s loan: refused as changed / rule, nothing written',
  r->>'status' = 'changed' and r->>'reason' = 'rule' and r->>'rule' = case n when 3091 then 'budget' else 'step' end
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
create temp table l11c as select pg_temp.ap(31011, 'early', 18, null, 2, timestamptz '2026-12-14 10:00+08') as r;
select pg_temp.check('their next loan, funded after the switch: the month has $2 left after that old +3 (18 -> 20)',
  pg_temp.cs(3101) = 20, (select r::text from l11c));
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
select pg_temp.check('loan funded 2026-11-27 (rule = step) by a g2 borrower, repaid AFTER the switch: the +$10 step is cut to the month''s $5 (15 -> 20)',
  (select r->>'rule' = 'step' from l11f) and pg_temp.cs(3104) = 20 and pg_temp.mark(3104) = 'step', (select r::text from l11g));
select pg_temp.mk(3105, 'under_200', 15, 'approved', '2026-09-15+07');   -- joined in September: Track A, not legacy
select pg_temp.loan(3105, 3105, (select before_switch from t)); select pg_temp.loan(31051, 3105, (select f from t));
create temp table l11h as select pg_temp.ap(3105, 'spin', 15, null, 3, timestamptz '2026-12-20 10:00+08') as r;
create temp table l11i as select pg_temp.ap(31051, 'early', 15, null, 1, timestamptz '2026-12-20 10:00+08') as r;
select pg_temp.check('September joiner (Track A) with a low answer: a loan from before the switch is a step loan, as today',
  (select r->>'status' = 'changed' and r->>'rule' = 'step' from l11h), (select r::text from l11h));
select pg_temp.check('September joiner with a low answer: a loan funded after the switch goes by the group (monthly budget, +1)',
  (select r->>'status' = 'applied' from l11i) and pg_temp.cs(3105) = 16, (select r::text from l11i));

-- L12. paused / not approved / changed are decided by the database, under the lock
select pg_temp.mk(3111, '10_15k'); select pg_temp.loan(3111, 3111, (select f from t));
update public.users set credit_progression_paused = true where id = pg_temp.u(3111);
create temp table l12a as select pg_temp.ap(3111, 'early', 15, null, 1, (select d4 from t)) as r;
select pg_temp.check('growth paused: status paused, nothing written (no marker, no spin row, limit 15)',
  (select r->>'status' = 'paused' from l12a) and pg_temp.marks(3111) = 0 and pg_temp.spins(3111) = 0 and pg_temp.cs(3111) = 15, (select r::text from l12a));
update public.users set credit_progression_paused = false where id = pg_temp.u(3111);
create temp table l12b as select pg_temp.ap(3111, 'early', 15, null, 1, (select d4 from t)) as r;
select pg_temp.check('unpaused and run again: it grows now (15 -> 16), once', (select r->>'status' = 'applied' from l12b) and pg_temp.cs(3111) = 16 and pg_temp.marks(3111) = 1);
update public.users set credit_progression_paused = true where id = pg_temp.u(3111);
create temp table l12c as select pg_temp.ap(3111, 'early', 16, null, 2, (select d4 from t)) as r;
select pg_temp.check('a loan that already grew, run again while growth is paused: answers "already" (15 -> 16), not "paused"',
  (select r->>'status' = 'already' and (r->>'from_limit')::numeric = 15 and (r->>'to_limit')::numeric = 16 from l12c) and pg_temp.cs(3111) = 16, (select r::text from l12c));
select pg_temp.check('loan_progression_done: null before, the saved numbers after',
  public.loan_progression_done(pg_temp.l(3092)) is null
  and (select d->>'status' = 'already' and (d->>'to_limit')::numeric = 16 and (d->>'spin')::boolean from (select public.loan_progression_done(pg_temp.l(3111)) d) x)
  and (select d->>'kind' = 'step' and not (d->>'spin')::boolean from (select public.loan_progression_done(pg_temp.l(3086)) d) x)
  and (select d->>'kind' = 'none' from (select public.loan_progression_done(pg_temp.l(3072)) d) x));
select pg_temp.mk(3112, '20_25k', 15, 'rejected'); select pg_temp.loan(3112, 3112, (select f from t));
create temp table l12d as select pg_temp.ap(3112, 'step', 15, 25, null, (select d4 from t)) as r;
select pg_temp.check('not approved, a +$10 step: status not_approved, nothing written',
  (select r->>'status' = 'not_approved' and r->>'access' = 'rejected' from l12d) and pg_temp.marks(3112) = 0 and pg_temp.cs(3112) = 15, (select r::text from l12d));
select pg_temp.mk(3113, '10_15k', 15, 'rejected'); select pg_temp.loan(3113, 3113, (select f from t));
create temp table l12e as select pg_temp.ap(3113, 'early', 15, null, 1, (select d4 from t)) as r;
select pg_temp.check('not approved, a spin due now: saved waiting, the limit unchanged',
  (select r->>'status' = 'waiting' from l12e) and pg_temp.cs(3113) = 15 and (select applied_at is null and waited from public.limit_boost_spins where loan_id = pg_temp.l(3113)), (select r::text from l12e));
select pg_temp.mk(3114, '10_15k'); select pg_temp.loan(3114, 3114, (select f from t));
create temp table l12f as select pg_temp.ap(3114, 'early', 20, null, 1, (select d4 from t)) as r;
select pg_temp.check('the limit is not what the caller thought (20 vs 15): changed, nothing written',
  (select r->>'status' = 'changed' and (r->>'cs')::numeric = 15 and not (r ? 'reason') from l12f) and pg_temp.marks(3114) = 0, (select r::text from l12f));
-- the ceiling is the database's own: there is no ceiling argument to get wrong
select pg_temp.mk(3115, '200_400', 35); select pg_temp.loan(3115, 3115, (select f from t), 35);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(3115), 40, 'g4');
create temp table l12g as select pg_temp.ap(3115, 'step', 35, 45, null, (select d4 from t)) as r;
select pg_temp.check('the ceiling is read inside the function: a step to 45 stops at the team''s 40', pg_temp.cs(3115) = 40, (select r::text from l12g));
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
select pg_temp.loan(31212, 3121, (select f from t));
create temp table l13 as select n, pg_temp.ap(n, 'step', 15, 25, null, (select d4 from t)) as r from (values (3121), (31211), (999999)) v(n);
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
create temp table l14a as select pg_temp.ap(3131, 'early', 15, null, 1, (select d4 from t)) as r;
select pg_temp.check('no limit saved: counted as 15 (15 -> 16)', pg_temp.cs(3131) = 16 and (select from_limit = 15 from public.limit_boost_spins where loan_id = pg_temp.l(3131)), (select r::text from l14a));
select pg_temp.mk(3132, 'under_10k', 5); select pg_temp.loan(3132, 3132, (select f from t), 10);
create temp table l14b as select pg_temp.ap(3132, 'early', 5, null, 1, (select d4 from t)) as r;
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
begin if new.id = pg_temp.u(3141) and new.cs = 17 then raise exception 'test: limit write fails'; end if; return new; end $$;
create trigger test_boom before update on public.users for each row execute function pg_temp.boom();
create temp table l15 (failed boolean);
do $$ begin
  perform pg_temp.ap(3141, 'early', 15, null, 1, timestamptz '2026-12-14 10:00+08');
  insert into l15 values (false);
exception when others then insert into l15 values (true);
end $$;
drop trigger test_boom on public.users;
select pg_temp.check('an error inside: no marker, no spin row, the saved bonus and the limit as they were',
  (select failed from l15) and pg_temp.marks(3141) = 0 and pg_temp.spins(3141) = 0 and pg_temp.cs(3141) = 15 and pg_temp.banked(3141));
create temp table l15b as select pg_temp.ap(3141, 'early', 15, null, 1, (select d4 from t)) as r;
create temp table l15c as select pg_temp.ap(3141, 'early', 17, null, 2, (select d4 from t)) as r;
select pg_temp.check('then a retry works once (15 -> 17), and a further call is "already"',
  pg_temp.cs(3141) = 17 and (select r->>'status' = 'already' from l15c) and pg_temp.spins(3141) = 1 and pg_temp.marks(3141) = 1, (select r::text from l15c));

-- L16. a group that changes between loans: each loan goes by the group at its own repayment
select pg_temp.mk(3151, '10_15k'); select pg_temp.loan(3151, 3151, (select f from t)); select pg_temp.loan(31511, 3151, (select f from t) + interval '6 days', 16);
create temp table l16a as select pg_temp.ap(3151, 'early', 15, null, 1, (select d4 from t)) as r;
update public.users set monthly_income = '20_25k' where id = pg_temp.u(3151);          -- now g4
create temp table l16b as select pg_temp.ap(31511, 'early', 16, null, 1, (select d4 from t) + interval '20 days') as r;
update public.loans set due_date = repaid_at where id = pg_temp.l(31511);       -- repaid in its second half (the database checks a step's timing itself)
create temp table l16c as select pg_temp.ap(31511, 'step', 16, 25, null, (select d4 from t) + interval '20 days') as r;
select pg_temp.check('g2 then g4: the budget kind is refused for the second loan; it takes a step (to 25, the next level the edge function names from 16)',
  (select r->>'rule' = 'step' from l16b) and pg_temp.cs(3151) = 25 and pg_temp.mark(31511) = 'step', (select r::text from l16c));
select pg_temp.mk(3152, '20_25k'); select pg_temp.loan(3152, 3152, (select f from t)); select pg_temp.loan(31521, 3152, (select f from t) + interval '6 days', 25);
create temp table l16d as select pg_temp.ap(3152, 'step', 15, 25, null, (select d4 from t)) as r;
update public.users set monthly_income = 'under_10k' where id = pg_temp.u(3152);        -- now g1 (top 25)
create temp table l16e as select pg_temp.ap(31521, 'full', 25, null, null, (select d4 from t) + interval '20 days') as r;
select pg_temp.check('g4 then g1: already at the g1 top (25): the limit stays 25, nothing more',
  (select r->>'status' = 'none' from l16e) and pg_temp.cs(3152) = 25, (select r::text from l16e));

-- ════ M. opening waiting spins: the month is checked again, stuck spins are flagged once ═════════════════
create temp table tu as select timestamptz '2026-12-20 10:00:00+08' as u1;
create or replace function pg_temp.wait_row(n int, p int, p_drawn numeric, p_bonus numeric, p_from numeric, p_at timestamptz, p_kind text) returns void language sql as $$
  insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(p), pg_temp.l(n), p_drawn, p_bonus, p_from, p_from + p_drawn + p_bonus, p_at, null, true, p_kind) $$;
-- u4001: two waiting rows (+2 and +3 = the whole month); Shark Chomp then adds +1 to the first one
select pg_temp.mk(4001, '10_15k'); select pg_temp.loan(40011, 4001, (select f from t)); select pg_temp.loan(40012, 4001, (select f from t));
select pg_temp.wait_row(40011, 4001, 2, 0, 15, (select u1 from tu), 'early');
select pg_temp.wait_row(40012, 4001, 3, 0, 15, (select u1 from tu) + interval '72 hours', 'early');
update public.limit_boost_spins set bonus = 1 where loan_id = pg_temp.l(40011);       -- what chomp_level_reward does
-- u4002: +5 opened 29 days before; a row saved meanwhile must not open on top of it
select pg_temp.mk(4002, '10_15k', 20); select pg_temp.loan(4002, 4002, (select f from t), 20);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(4002), null, 5, 0, 15, 20, (select u1 from tu) - interval '29 days', (select u1 from tu) - interval '29 days', false, 'full');
select pg_temp.wait_row(4002, 4002, 2, 0, 20, (select u1 from tu), 'early');
-- u4003: a budget row whose borrower has since moved to a +$10 group: no monthly cap, still only what was saved
select pg_temp.mk(4003, '20_25k', 20); select pg_temp.loan(4003, 4003, (select f from t), 20);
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
select pg_temp.mk(4008, 'under_10k', 10); select pg_temp.loan(4008, 4008, (select f from t), 10);
select pg_temp.wait_row(4008, 4008, 1, 0, 10, (select u1 from tu), 'early');
select pg_temp.mk(4009, '10_15k'); select pg_temp.loan(4009, 4009, (select f from t)); update public.loans set refunded_at = now() where id = pg_temp.l(4009);
select pg_temp.wait_row(4009, 4009, 1, 0, 15, (select u1 from tu), 'early');
delete from public.test_http;
create temp table m1 as select app_private.unlock_limit_spins_at((select u1 from tu)) as done;
select pg_temp.check('unlock: a +2 spin with a Shark +1 added while it waited opens as +3 (15 -> 18): inside the month',
  pg_temp.cs(4001) = 18 and (select from_limit = 15 and to_limit = 18 and applied_at = (select u1 from tu) from public.limit_boost_spins where loan_id = pg_temp.l(40011)));
select pg_temp.check('unlock: their second spin is not due yet and waits', (select applied_at is null from public.limit_boost_spins where loan_id = pg_temp.l(40012)));
select pg_temp.check('unlock: the month was used up 29 days ago: the waiting spin is closed with no raise (20 stays 20), no wheel',
  pg_temp.cs(4002) = 20 and (select applied_at is not null and to_limit = 20 and from_limit = 20 and seen_at is not null from public.limit_boost_spins where loan_id = pg_temp.l(4002)));
select pg_temp.check('unlock: borrower now in a +$10 group: no monthly cap, the spin adds what it was saved with (20 -> 22)', pg_temp.cs(4003) = 22);
select pg_temp.check('unlock: a first-rules spin (+3 and Shark +1) of a g2 borrower who had +5 twenty days ago is NOT opened on top of it: it stays waiting, untouched, unmarked',
  pg_temp.cs(4004) = 20 and (select applied_at is null and held_since is null and drawn = 3 and bonus = 1 from public.limit_boost_spins where loan_id = pg_temp.l(4004)));
select pg_temp.check('unlock: no limit saved counts as 15 (15 -> 18); g1 from 10 -> 11', pg_temp.cs(4007) = 18 and pg_temp.cs(4008) = 11);
select pg_temp.check('unlock: a refunded loan''s spin is closed with no raise', pg_temp.cs(4009) = 15
  and (select applied_at is not null and to_limit = from_limit from public.limit_boost_spins where loan_id = pg_temp.l(4009)));
select pg_temp.check('unlock: paused / not approved stay waiting, and are marked with when and why',
  pg_temp.cs(4005) = 15 and pg_temp.cs(4006) = 15
  and (select applied_at is null and held_since = (select u1 from tu) and held_reason = 'paused' from public.limit_boost_spins where loan_id = pg_temp.l(4005))
  and (select applied_at is null and held_since = (select u1 from tu) and held_reason = 'not_approved' from public.limit_boost_spins where loan_id = pg_temp.l(4006)));
select pg_temp.check('unlock: the team is told in ONE message about every stuck spin (the two here and the not-approved borrower''s spin saved in L12)',
  (select count(*) = 1 from public.test_http where body->>'action' = 'spin_held')
  and (select url = 'http://test/functions/v1/admin-messenger' and jsonb_array_length(body->'items') = 3
         and body->'items' @> jsonb_build_array(jsonb_build_object('userId', pg_temp.u(4005), 'loanId', pg_temp.l(4005), 'reason', 'paused'))
         and body->'items' @> jsonb_build_array(jsonb_build_object('userId', pg_temp.u(4006), 'reason', 'not_approved'))
         and body->'items' @> jsonb_build_array(jsonb_build_object('userId', pg_temp.u(3113), 'reason', 'not_approved'))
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
  and (select jsonb_array_length(body->'items') = 1 and body->'items'->0->>'userId' = pg_temp.u(3113)::text from public.test_http where body->>'action' = 'spin_held' order by id desc limit 1)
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
select pg_temp.check('unlock: the second spin, 72 hours later, gets what is left of the month: +2 of its +3 (18 -> 20). Never more than $5 in the month',
  pg_temp.cs(4001) = 20 and (select from_limit = 18 and to_limit = 20 from public.limit_boost_spins where loan_id = pg_temp.l(40012)));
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
create temp table notices (n int, v jsonb);
grant all on notices to authenticated;
set role authenticated;
do $$
declare n int;
begin
  for n in 5001..5009 loop
    perform set_config('request.jwt.claim.sub', ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0')), false);
    insert into notices values (n, public.my_limit_notice());
  end loop;
end $$;
reset role;
create temp table old_ok as select now() <= timestamptz '2026-12-26 00:00+07' as fresh;
select pg_temp.check('limit notice: monthly-budget borrower, new loan repaid on day 1 -> no card (it earned a spin)',
  (select not (v->>'show')::boolean from notices where n = 5001), (select v::text from notices where n = 5001));
select pg_temp.check('limit notice: +$10 borrower, new loan repaid on day 1 -> the card shows',
  (select (v->>'show')::boolean and (v->>'limit')::numeric = 15 from notices where n = 5002), (select v::text from notices where n = 5002));
select pg_temp.check('limit notice: +$10 borrower, repaid in the second half -> no card',
  (select not (v->>'show')::boolean from notices where n = 5003), (select v::text from notices where n = 5003));
select pg_temp.check('limit notice: first-spin-ladder loan (2026-11-30) repaid on day 1 -> no card' || case when (select fresh from old_ok) then '' else ' (skipped: older than 30 days)' end,
  not (select fresh from old_ok) or (select not (v->>'show')::boolean from notices where n = 5004), (select v::text from notices where n = 5004));
select pg_temp.check('limit notice: low answer, loan from before the first spin ladder repaid early -> the card shows' || case when (select fresh from old_ok) then '' else ' (skipped: older than 30 days)' end,
  not (select fresh from old_ok) or (select (v->>'show')::boolean from notices where n = 5005), (select v::text from notices where n = 5005));
select pg_temp.check('limit notice: September joiner (Track A), low answer, 2026-11-30 loan repaid on day 1 -> the card shows (step rule then)' || case when (select fresh from old_ok) then '' else ' (skipped: older than 30 days)' end,
  not (select fresh from old_ok) or (select (v->>'show')::boolean from notices where n = 5006), (select v::text from notices where n = 5006));
select pg_temp.check('limit notice: team number 15.9 is 15 whole dollars: at the ceiling already, no card',
  (select not (v->>'show')::boolean from notices where n = 5007), (select v::text from notices where n = 5007));
select pg_temp.check('limit notice: g1 at $10 reads its limit as 10 (and has no card: pay any time)',
  (select not (v->>'show')::boolean and (v->>'limit')::numeric = 10 from notices where n = 5008), (select v::text from notices where n = 5008));
select pg_temp.check('limit notice: no limit saved reads as 15',
  (select (v->>'limit')::numeric = 15 and (v->>'show')::boolean from notices where n = 5009), (select v::text from notices where n = 5009));
set role authenticated;
select pg_temp.as_user(null);
insert into results select 'limit notice: signed out -> show false', public.my_limit_notice() = jsonb_build_object('show', false), public.my_limit_notice()::text;
reset role;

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
select pg_temp.mk(9001, '10_15k', 18); select pg_temp.loan(9001, 9001, timestamptz '2026-12-12 10:00+08', 18);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(9001), null, 1, 0, 17, 18, timestamptz '2026-12-14 09:00+08', timestamptz '2026-12-14 09:00+08', true, 'early');
create temp table r1 as select pg_temp.ap(9001, 'early', 18, null, 1, timestamptz '2026-12-15 12:00+08') as r;
set role authenticated;
select pg_temp.as_user(pg_temp.u(9001));
create temp table r1b as select public.my_spin_opens_if_paid(pg_temp.l(9001)) as at, public.my_next_limit_spin() as nxt;
reset role;
select pg_temp.check('spacing: a budget spin earned 27 hours after their last raise waits until 72 hours after it; the repay page and the countdown agree',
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
-- S1. g2: a +$10 step earned on a loan funded before the switch, written after it, is cut to the month's $5;
--     a second-half repayment 16 days later finds the month used up.
select pg_temp.mk(59001, 'under_200');
select pg_temp.loan(590011, 59001, '2026-11-20 10:00+07');
create temp table s1a as select pg_temp.ap(590011, 'step', 15, 25, null, '2026-12-10 12:00+07') as r;
select pg_temp.loan(590012, 59001, '2026-12-10 13:00+07', 20);
create temp table s1b as select pg_temp.ap(590012, 'full', 20, null, null, '2026-12-26 12:00+07') as r;
select pg_temp.check('S1: step after the switch for a g2 borrower is cut to +$5 (15 -> 20), then the second-half repayment 16 days later adds nothing',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 20 from s1a) and (select r->>'status' = 'none' and r->>'reason' = 'budget' from s1b)
  and pg_temp.cs(59001) = 20 and app_private.spin_budget_used(pg_temp.u(59001), '2026-12-26 13:00+07', null, true) = 5,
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
do $$ declare d timestamptz; begin
  foreach d in array array[timestamptz '2026-12-08 12:00+08', '2026-12-11 12:00+08', '2026-12-14 12:00+08', '2026-12-17 12:00+08', '2026-12-20 12:00+08',
                           '2027-01-07 12:00+08', '2027-01-07 13:00+08', '2027-01-10 13:00+08', '2027-01-20 13:00+08'] loop
    insert into s2u select d, app_private.unlock_limit_spins_at(d), pg_temp.cs(59002);
  end loop;
end $$;
select pg_temp.check('S2: the first queued first-rules spin opens after the switch cut to the month''s $5 (15 -> 20); the others wait, they are not closed',
  (select bool_and(r->>'status' = 'waiting') from s2) and (select cs = 20 from s2u where at = '2026-12-20 12:00+08')
  and (select count(*) = 3 from public.limit_boost_spins where user_id = pg_temp.u(59002) and applied_at is null)
  and not exists (select 1 from public.limit_boost_spins where user_id = pg_temp.u(59002) and applied_at is not null and to_limit = from_limit)
  and (select from_limit = 15 and to_limit = 20 and applied_at = '2026-12-08 12:00+08' from public.limit_boost_spins where loan_id = pg_temp.l(590021)),
  (select string_agg(cs::text, ',' order by at) from s2u));
select pg_temp.check('S2: exactly 30 days later it still waits; an hour after that the next one opens, again cut to $5 (20 -> 25); never more than $5 in 30 days',
  (select cs = 20 from s2u where at = '2027-01-07 12:00+08') and (select cs = 25 from s2u where at = '2027-01-07 13:00+08')
  and (select cs = 25 from s2u where at = '2027-01-20 13:00+08'), (select string_agg(cs::text, ',' order by at) from s2u));
select pg_temp.check('S2: the countdown card of a spin waiting for the month shows when the month next has room (30 days after the last +5), not a time already passed',
  (app_private.next_limit_spin_at(pg_temp.u(59002), '2027-01-21 12:00+08')->>'unlocks_at')::timestamptz = timestamptz '2027-01-07 13:00+08' + interval '30 days' + interval '1 second',
  app_private.next_limit_spin_at(pg_temp.u(59002), '2027-01-21 12:00+08')::text);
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
create temp table s4 as select pg_temp.ap(590042, 'step', 60, 70, null, '2026-12-26 12:00+07') as r;
select pg_temp.check_docs('S4: approved document 24,000 from before the switch: g4 top 60 (not 140); the step 60 -> 70 adds nothing',
  pg_temp.c(59004)->>'group' = 'g4' and (pg_temp.c(59004)->>'ceiling')::numeric = 60 and (select r->>'status' = 'none' from s4) and pg_temp.cs(59004) = 60,
  pg_temp.c(59004)::text || (select r::text from s4));

-- S11. a step taken as g3 counts toward the month when the borrower is g2 two days later.
select pg_temp.mk(59011, 'under_200', 15);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(59011), 45, 'g3');
select pg_temp.loan(590111, 59011, '2026-12-09 10:00+07');
create temp table s11a as select pg_temp.ap(590111, 'step', 15, 25, null, '2026-12-25 10:00+07') as r;
delete from public.borrower_limit_ceilings where user_id = pg_temp.u(59011);
select pg_temp.loan(590112, 59011, '2026-12-26 10:00+07', 25);
create temp table s11b as select pg_temp.ap(590112, 'full', 25, null, null, '2026-12-27 10:00+07') as r;
select pg_temp.check('S11: +$10 as g3, then g2 two days later: the step counts as used, the second-half repayment adds nothing (25 stays 25)',
  (select r->>'status' = 'applied' from s11a) and (select r->>'status' = 'none' and r->>'reason' = 'budget' from s11b) and pg_temp.cs(59011) = 25,
  (select r::text from s11b));
-- ... and the other way round: a budget raise, then a +$10 group, then back in a budget group inside 30 days
select pg_temp.mk(59111, '10_15k', 15);
select pg_temp.loan(591111, 59111, '2026-12-09 10:00+07');
create temp table s11c as select pg_temp.ap(591111, 'full', 15, null, null, '2026-12-20 10:00+07') as r;          -- +5 as g2
update public.users set monthly_income = '15_20k' where id = pg_temp.u(59111);                                     -- g3 (set by the team here: the test runs as owner)
select pg_temp.loan(591112, 59111, '2026-12-21 10:00+07', 20);
create temp table s11d as select pg_temp.ap(591112, 'step', 20, 30, null, '2027-01-05 10:00+07') as r;             -- +10 as g3
update public.users set monthly_income = '10_15k' where id = pg_temp.u(59111);                                     -- g2 again
select pg_temp.loan(591113, 59111, '2027-01-06 10:00+07', 30);
create temp table s11e as select pg_temp.ap(591113, 'full', 30, null, null, '2027-01-15 10:00+07') as r;
select pg_temp.check('S11b: g2 (+5), g3 (+10), g2 again inside the same 30 days: nothing more (used 15 of 5)',
  pg_temp.cs(59111) = 30 and (select r->>'status' = 'none' and r->>'reason' = 'budget' from s11e)
  and app_private.spin_budget_used(pg_temp.u(59111), '2027-01-15 10:00+07', null, true) = 15, (select r::text from s11e));

-- S12. the window is closed on both ends: a second-half repayment exactly 30 days after the last one adds nothing.
select pg_temp.mk(59012, 'under_200', 15);
select pg_temp.loan(590121, 59012, '2026-12-09 10:00+07');
create temp table s12a as select pg_temp.ap(590121, 'full', 15, null, null, '2026-12-25 10:00+07') as r;
select pg_temp.loan(590122, 59012, '2027-01-05 10:00+07', 20); select pg_temp.loan(590123, 59012, '2027-01-05 10:00+07', 20);
create temp table s12b as select pg_temp.ap(590122, 'full', 20, null, null, '2027-01-24 10:00+07') as r;
create temp table s12c as select pg_temp.ap(590123, 'full', 20, null, null, '2027-01-24 10:00:01+07') as r;
select pg_temp.check('S12: exactly 30 days after a +5: nothing; one second later: the new month''s +5 (20 -> 25)',
  (select r->>'status' = 'none' from s12b) and (select r->>'status' = 'applied' from s12c) and pg_temp.cs(59012) = 25, (select r::text from s12b));

-- S13. the caller says 'full' one hour after funding: the database decides it is 'early' (+1, waiting).
select pg_temp.mk(59013, 'under_200', 15);
select pg_temp.loan(590131, 59013, '2026-12-09 10:00+07');
update public.loans set due_date = '2027-01-08 10:00+07' where id = pg_temp.l(590131);
create temp table s13 as select pg_temp.ap(590131, 'full', 15, null, null, '2026-12-09 11:00+07') as r;
select pg_temp.check('S13: "full" claimed one hour after funding: saved as an EARLY spin of +1, not the month''s +5',
  (select r->>'status' = 'waiting' and r->>'kind' = 'early' and (r->>'to_limit')::numeric = 16 from s13)
  and (select kind = 'early' and drawn = 1 from public.limit_boost_spins where loan_id = pg_temp.l(590131)), (select r::text from s13));
select pg_temp.mk(59113, 'under_200', 15);
select pg_temp.loan(591131, 59113, '2026-12-09 10:00+07');
update public.loans set due_date = '2026-12-19 10:00+07' where id = pg_temp.l(591131);
create temp table s13b as select pg_temp.ap(591131, 'early', 15, null, 1, '2026-12-16 10:00+07') as r;
select pg_temp.check('S13b: "early" claimed in the second half: the database gives the whole month (kind full, 15 -> 20)',
  (select r->>'kind' = 'full' from s13b) and pg_temp.cs(59113) = 20, (select r::text from s13b));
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
create temp table s13f as select pg_temp.ap(593131, 'step', 16, 25, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('S-a: asked for the full limit (15), the limit rose to 16 meanwhile: still a full-limit loan (16 -> 25)',
  (select r->>'status' = 'applied' from s13f) and pg_temp.cs(59313) = 25, (select r::text from s13f));

-- S14. plain +$10: a bigger step is refused for everyone who is not a pre-September legacy borrower.
select pg_temp.mk(59014, '200_400', 20); select pg_temp.loan(590141, 59014, '2026-12-09 10:00+07', 20);
select pg_temp.mk(59114, '200_400', 20, 'approved', '2026-09-15+07'); select pg_temp.loan(591141, 59114, '2026-12-09 10:00+07', 20);
select pg_temp.mk(59214, '200_400', 20, 'approved', '2026-08-15+07'); select pg_temp.loan(592141, 59214, '2026-12-09 10:00+07', 20);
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
select pg_temp.check('S14: the September joiner takes plain +$10 (20 -> 30) and is placed in a group like everyone', pg_temp.cs(59114) = 30
  and pg_temp.c(59114)->>'group' = 'g4', (select r::text from s14b));

-- S16. a waiting second-half row (+5) that got a Shark +1 while it waited opens as +5, never +6; the app's "left" is never negative.
select pg_temp.mk(59016, 'under_200', 15); select pg_temp.loan(590161, 59016, '2026-12-09 10:00+07');
select pg_temp.wait_row(590161, 59016, 5, 1, 15, '2026-12-12 10:00+07', 'full');
select pg_temp.check('S16: the borrower''s own view while 5 + 1 waits: budget_left 0',
  (app_private.borrower_ceiling_view(pg_temp.u(59016))->>'budget_left')::numeric = 0, app_private.borrower_ceiling_view(pg_temp.u(59016))::text);
create temp table s16 as select app_private.unlock_limit_spins_at('2026-12-12 12:00+08') as done;
select pg_temp.check('S16: it opens as +5 (15 -> 20), inside the month', pg_temp.cs(59016) = 20
  and (select to_limit = 20 from public.limit_boost_spins where loan_id = pg_temp.l(590161)));

-- S18. g1 with first-rules spins queued before the switch: +2 a month, not +5 or +6 each.
select pg_temp.mk(59018, 'under_10k', 15);
select pg_temp.loan(590181, 59018, '2026-12-05 09:00+07'); select pg_temp.loan(590182, 59018, '2026-12-05 12:00+07');
select pg_temp.loan(590183, 59018, '2026-12-06 09:00+07'); select pg_temp.loan(590184, 59018, '2026-12-07 09:00+07');
create temp table s18 as select n, pg_temp.ap(n, 'spin', 15, null, 5, at) as r from (values
  (590181, timestamptz '2026-12-05 10:00+07'), (590182, '2026-12-05 13:00+07'), (590183, '2026-12-06 10:00+07'), (590184, '2026-12-07 10:00+07')) v(n, at) order by n;
update public.limit_boost_spins set bonus = 1 where user_id = pg_temp.u(59018) and applied_at is null;
create temp table s18u as select d, app_private.unlock_limit_spins_at(d) as done from (values
  (timestamptz '2026-12-08 12:00+08'), ('2026-12-11 12:00+08'), ('2026-12-14 12:00+08'), ('2026-12-17 12:00+08')) v(d) order by d;
select pg_temp.check('S18: g1 with four queued first-rules spins: 15 -> 17 by 2026-12-17 (the month''s $2), the rest wait',
  (select bool_and(r->>'status' = 'waiting') from s18) and pg_temp.cs(59018) = 17
  and (select count(*) = 3 from public.limit_boost_spins where user_id = pg_temp.u(59018) and applied_at is null), pg_temp.cs(59018)::text);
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
create temp table s18c as select pg_temp.ap(592181, 'spin', 15, null, 4, '2026-12-08 00:00:00+07') as r;
select pg_temp.mk(59318, 'under_200', 15); select pg_temp.loan(593181, 59318, '2026-12-01 10:00+07', 15);
insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(59318));
create temp table s18d as select pg_temp.ap(593181, 'spin', 15, null, 5, '2026-12-08 00:00:00+07') as r;
select pg_temp.check('M2: a first-rules spin opening at once exactly at the switch: +4 applies as it is (15 -> 19); +5 with a Shark +1 is cut to the month''s $5 (15 -> 20)',
  (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 19 from s18c) and (select r->>'status' = 'applied' and (r->>'to_limit')::numeric = 20 from s18d)
  and pg_temp.cs(59318) = 20, (select r::text from s18c) || (select r::text from s18d));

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
select pg_temp.check('M2: while "functions deployed at" is not set nothing is raised: each loan gets a recorded hold; only the FIRST answer says "first" (one team alert)',
  (select r->>'status' = 'skip' and r->>'reason' = 'not_deployed' and (r->>'first')::boolean from s19g)
  and (select r->>'reason' = 'not_deployed' and not (r->>'first')::boolean from s19h)
  and pg_temp.cs(59319) = 15 and pg_temp.cs(59320) = 15 and pg_temp.marks(593191) = 0
  and (select count(*) = 2 from public.loan_growth_holds where reason = 'not_deployed' and loan_id in (pg_temp.l(593191), pg_temp.l(593201))),
  (select r::text from s19g) || (select r::text from s19h));
select pg_temp.check('M2: a call of the new apply_loan_progression never sets "functions deployed at" (only a person does); the gate says not allowed yet',
  (select at is null from s19i) and not (public.loan_growth_gate(pg_temp.l(593191))->>'allowed')::boolean);
create temp table s19m as select app_private.ladder_mark_functions_deployed() as at;
select pg_temp.check('M2: ladder_mark_functions_deployed sets it once and does not move a time that is already set',
  (select at is not null from s19m) and app_private.ladder_mark_functions_deployed(timestamptz '2020-01-01') = (select at from s19m));
create temp table s19n as select public.apply_loan_progression(pg_temp.l(593191), 'step', 15, 25, null) as r;
select pg_temp.check('M2: after the time is set, the held loan (repaid before it) is released by a re-run because its hold is recorded: 15 -> 25, once',
  (public.loan_growth_gate(pg_temp.l(593201))->>'allowed')::boolean and (select r->>'status' = 'applied' from s19n) and pg_temp.cs(59319) = 25
  and public.apply_loan_progression(pg_temp.l(593191), 'step', 25, 35, null)->>'status' = 'already', (select r::text from s19n));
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
select pg_temp.check('item 11: team row (40, g1) over the g1 top 25: ceiling 40, the month''s +2 applies (25 -> 27)',
  (pg_temp.c(59021)->>'ceiling')::numeric = 40 and pg_temp.c(59021)->>'source' = 'team' and pg_temp.cs(59021) = 27, pg_temp.c(59021)::text);
select pg_temp.mk(59121, 'under_200', 50);                      -- frozen at 50 (g2 top 35, a loan from before the switch)
select pg_temp.loan(591211, 59121, '2026-11-20 10:00+07', 50);
select pg_temp.check('item 11: before the team row: frozen at their limit 50', (pg_temp.c(59121)->>'ceiling')::numeric = 50 and (pg_temp.c(59121)->>'grandfathered')::boolean);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(59121), 70, 'g5');
select pg_temp.loan(591212, 59121, '2026-12-09 10:00+07', 50); select pg_temp.loan(591213, 59121, '2026-12-26 10:00+07', 60);
select pg_temp.loan(591214, 59121, '2027-01-12 10:00+07', 70);
create temp table s21b as select pg_temp.ap(591212, 'step', 50, 60, null, '2026-12-25 10:00+07') as r;
create temp table s21c as select pg_temp.ap(591213, 'step', 60, 70, null, '2027-01-11 10:00+07') as r;
create temp table s21d as select pg_temp.ap(591214, 'step', 70, 80, null, '2027-01-28 10:00+07') as r;
select pg_temp.check('item 11: team row 70 lifts the freeze: 50 -> 60 -> 70 by +$10, then stops at the team''s number (not the group top 80)',
  (pg_temp.c(59121)->>'ceiling')::numeric = 70 and not (pg_temp.c(59121) ? 'grandfathered') and pg_temp.cs(59121) = 70
  and (select r->>'status' = 'applied' from s21b) and (select r->>'status' = 'applied' from s21c) and (select r->>'status' = 'none' from s21d),
  (select r::text from s21d));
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
select pg_temp.mk(61001, '15_20k'); select pg_temp.loan(610011, 61001, '2026-12-10 10:00+07'); select pg_temp.loan(610012, 61001, '2026-12-10 10:00+07');
update public.loans set due_date = '2027-01-09 10:00+07', repayment_status = 'Paid', repaid_at = '2026-12-11 10:00+07' where id = pg_temp.l(610011);
create temp table t1 as select app_private.apply_loan_progression_at(pg_temp.l(610011), 'step', 15, 25, null, '2026-12-11 10:05+07') as r;
select pg_temp.check('sA: a caller sends "step" for a g3 loan repaid on day 1: the database answers none / too_early, nothing raised, nothing written',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early' from t1) and pg_temp.cs(61001) = 15 and pg_temp.marks(610011) = 0, (select r::text from t1));
update public.loans set due_date = '2027-01-09 10:00+07', repayment_status = 'Paid', repaid_at = '2026-12-25 09:59:59+07' where id = pg_temp.l(610012);
create temp table t1b as select app_private.apply_loan_progression_at(pg_temp.l(610012), 'step', 15, 25, null, '2026-12-25 10:00+07') as before_half, null::jsonb as at_half;
update public.loans set repaid_at = '2026-12-25 10:00+07' where id = pg_temp.l(610012);
update t1b set at_half = app_private.apply_loan_progression_at(pg_temp.l(610012), 'step', 15, 25, null, '2026-12-25 10:00+07');
select pg_temp.check('sA: one second before the second half: too early; exactly at it: the step applies (15 -> 25)',
  (select before_half->>'reason' = 'too_early' and at_half->>'status' = 'applied' from t1b) and pg_temp.cs(61001) = 25, (select before_half::text || at_half::text from t1b));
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
create temp table t1d as select pg_temp.ap(610031, 'step', 15, 25, null, '2026-12-25 10:00+07') as a, pg_temp.ap(610041, 'full', 15, null, 1, '2026-12-25 10:00+07') as b;
update public.users set is_world_id = 'ACTIVE' where id = pg_temp.u(61003);
create temp table t1e as select pg_temp.ap(610031, 'step', 15, 25, null, '2026-12-25 10:00+07') as r;
select pg_temp.check('M1: a borrower who is not verified (no Didit, no World ID) grows nothing, step or spin: none / not_verified, nothing written; verified by World ID: it applies',
  (select a->>'reason' = 'not_verified' and b->>'reason' = 'not_verified' from t1d) and pg_temp.cs(61004) = 15 and pg_temp.marks(610041) = 0
  and (select r->>'status' = 'applied' from t1e) and pg_temp.cs(61003) = 25, (select a::text || b::text from t1d));

-- sH / S2. raises the old code made before the migration (no marker) count toward the first month.
select pg_temp.mk(61011, '10_15k', 15, 'approved', '2026-09-15+07');
select pg_temp.loan(610110, 61011, '2026-11-01 10:00+07');
update public.loans set due_date = '2026-11-20', repayment_status = 'Paid', repaid_at = '2026-11-20 10:00+07', credit_limit_at_repayment = 15 where id = pg_temp.l(610110);
update public.users set cs = 25 where id = pg_temp.u(61011);              -- the old code's +10, no marker
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-12-01 00:00:00+07';
select pg_temp.loan(610111, 61011, '2026-12-08 10:00+07', 25);
create temp table t2 as select app_private.spin_budget_used(pg_temp.u(61011), '2026-12-10 12:00+07', null, true) as used,
  pg_temp.ap(610111, 'full', 25, null, 1, '2026-12-10 12:00+07') as r;
create temp table t2u as select app_private.unlock_limit_spins_at('2026-12-11 12:00+08') as done;
select pg_temp.check('sH: g2, the old code stepped 15 -> 25 on 11-20 with no marker: the budget sees $10 used, the post-switch second-half repayment adds nothing (25 stays 25)',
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
select pg_temp.mk(61021, '20_25k', 25);
create temp table t3 as select pg_temp.c(61021) as before, null::jsonb as after, null::jsonb as view;
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, note) values (pg_temp.u(61021), 30, 'cap for now');
update t3 set after = pg_temp.c(61021), view = app_private.borrower_ceiling_view(pg_temp.u(61021));
select pg_temp.check('sD: g4 borrower, team cap 30 with no group: still g4 (+$10 steps), ceiling 30; their app still says step, not a monthly budget',
  (select before->>'group' = 'g4' and after->>'group' = 'g4' and (after->>'ceiling')::numeric = 30 and after->>'old_rule' = before->>'old_rule'
          and view->>'mode' = 'step' and not (view ? 'budget') from t3), (select after::text || view::text from t3));
select pg_temp.mk(61022, 'under_200', 15);
create temp table t3b as select pg_temp.c(61022)->>'old_rule' as before, null::text as after;
insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(61022), 60);
update t3b set after = pg_temp.c(61022)->>'old_rule';
select pg_temp.check('S3: a team cap of 60 on a g2 borrower: still g2, still the old "spin" rule for loans funded before the switch',
  (select before = 'spin' and after = 'spin' from t3b) and pg_temp.c(61022)->>'group' = 'g2' and (pg_temp.c(61022)->>'ceiling')::numeric = 60);
update public.borrower_limit_ceilings set group_id = 'g4' where user_id = pg_temp.u(61022);
select pg_temp.check('S3: only an explicit group changes it (g4 named: +$10 steps)', pg_temp.c(61022)->>'group' = 'g4');

-- S4. g3-g5: a step is +$10 from the limit they have (a game +$1 is not swallowed).
select pg_temp.mk(61031, '20_25k', 16); select pg_temp.loan(610311, 61031, '2026-12-10 10:00+07', 16);
select pg_temp.mk(61032, '15_20k', 41); select pg_temp.loan(610321, 61032, '2026-12-10 10:00+07', 41);
create temp table t4 as select pg_temp.ap(610311, 'step', 16, 26, null, '2026-12-25 10:00+07') as a, pg_temp.ap(610321, 'step', 41, 51, null, '2026-12-25 10:00+07') as b;
select pg_temp.check('S4: step 16 -> 26 is accepted (not 25); 41 -> 51 in g3 is capped at the top 45',
  pg_temp.cs(61031) = 26 and pg_temp.cs(61032) = 45, (select a::text || b::text from t4));

-- S1. the admin "+1 level" goes through the database.
select pg_temp.mk(61041, '10_15k', 25);                                    -- g2, top 35
create temp table t5 as select 1 as n, public.admin_shift_limit(pg_temp.u(61041), 25, 35, pg_temp.u(99), 'trusted') as r;
insert into t5 select 2, public.admin_shift_limit(pg_temp.u(61041), 35, 45, pg_temp.u(99));
insert into t5 select 3, public.admin_shift_limit(pg_temp.u(61041), 25, 30, pg_temp.u(99));
insert into t5 select 4, public.admin_shift_limit(pg_temp.u(61041), 35, 25, pg_temp.u(99));
select pg_temp.check('S1 admin +1: applied (25 -> 35), audit-logged, and written as $10 used (kind admin)',
  (select r->>'status' = 'applied' and (r->>'to')::numeric = 35 from t5 where n = 1)
  and (select count(*) = 1 and sum(amount) = 10 from public.limit_budget_extras where user_id = pg_temp.u(61041) and kind = 'admin')
  and exists (select 1 from public.admin_audit_logs where action = 'credit_level_shift' and target_user_id = pg_temp.u(61041) and actor_user_id = pg_temp.u(99) and metadata->>'note' = 'trusted'),
  (select jsonb_agg(r order by n)::text from t5));
select pg_temp.check('S1 admin +1: stops at the ceiling ("ceiling"); a stale limit answers "changed"; -1 is applied with no "used" row',
  (select r->>'status' = 'ceiling' from t5 where n = 2) and (select r->>'status' = 'changed' from t5 where n = 3)
  and (select r->>'status' = 'applied' and (r->>'to')::numeric = 25 from t5 where n = 4) and pg_temp.cs(61041) = 25
  and (select count(*) = 1 from public.limit_budget_extras where user_id = pg_temp.u(61041)));
select pg_temp.loan(610411, 61041, '2026-12-10 10:00+07', 25);
create temp table t5b as select pg_temp.ap(610411, 'full', 25, null, 1, now() + interval '1 hour') as r;
select pg_temp.check('S1: the admin raise counts as used: a second-half repayment right after it adds nothing this month',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from t5b), (select r::text from t5b));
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
select pg_temp.check('review 5: before the stamp, three repayments are held; exactly ONE answer carries "first" (claimed on the deploy row, not counted from the holds)',
  (select count(*) filter (where (r->>'first')::boolean) = 1 and bool_and(r->>'reason' = 'not_deployed') from u1)
  and (select not_deployed_alerted_at is not null from public.ladder_deploy_state)
  and (select count(*) = 3 from public.loan_growth_holds where reason = 'not_deployed' and resolved_at is null and loan_id in (pg_temp.l(620011), pg_temp.l(620021), pg_temp.l(620031))),
  (select jsonb_agg(r)::text from u1));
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
          and (select count(*) from jsonb_array_elements(r->'holds') h where h->>'reason' = 'not_deployed'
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
select pg_temp.check('the growth hooks exist (do-nothing unless the pace engine replaced them) and the budget helper answers by group and by override',
  to_regprocedure('app_private.growth_rule_override(uuid)') is not null and to_regprocedure('app_private.pace_growth_hook(uuid, uuid, timestamptz)') is not null
  and (select budget_usd = 2 from app_private.growth_budget('{"group": "g1"}'::jsonb)) and (select budget_usd = 5 and early_max = 2 from app_private.growth_budget('{"group": "g4", "rule_override": "budget"}'::jsonb))
  and (select budget_usd = 2 from app_private.growth_budget('{"group": "g1", "rule_override": "budget"}'::jsonb))
  and not exists (select 1 from app_private.growth_budget('{"group": "g4"}'::jsonb)));

-- the budget, over everything this file did: no borrower on a monthly budget ever got more than it in 30 days
select pg_temp.check('the invariant, over every borrower in this file: budget-kind raises opened within any 30 days never pass the group''s budget',
  not exists (
    select 1 from public.limit_boost_spins a
    join public.users u on u.id = a.user_id
    cross join lateral (select app_private.limit_ceiling(u.id) as info) i
    join app_private.ladder_groups() g on g.id = i.info->>'group' and g.mode = 'budget'
    where a.applied_at is not null and a.kind in ('early', 'full') and a.to_limit > a.from_limit
      and (select sum(b.to_limit - b.from_limit) from public.limit_boost_spins b
           where b.user_id = a.user_id and b.applied_at is not null and b.applied_at <= a.applied_at
             and b.applied_at > a.applied_at - interval '30 days') > g.budget_usd));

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
  monthly_income text, income_type text, is_world_id text, is_didit text default 'ACTIVE', mal integer default 3, market text,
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
-- Functions the migrations leave alone but the tests call, as they are live.
create or replace function public.my_unseen_limit_spin() returns jsonb language sql stable security definer set search_path to '' as $$
  select to_jsonb(s) - 'user_id' from public.limit_boost_spins s
  where s.user_id = auth.uid() and s.applied_at is not null and s.seen_at is null and s.applied_at > now() - interval '14 days'
  order by s.applied_at desc limit 1 $$;
grant execute on function public.my_unseen_limit_spin() to authenticated;
\endif

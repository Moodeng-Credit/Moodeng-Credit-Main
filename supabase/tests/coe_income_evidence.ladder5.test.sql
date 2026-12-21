-- End-to-end checks for migration 20261202040000_coe_income_evidence.sql through the REAL ladder
-- (app_private.limit_ceiling from 20261129100000), on top of the ladder5 harness. Throwaway database only.
--
--   createdb coeladder
--   psql -d coeladder -f supabase/tests/ladder5.test.sql                                   -- ladder5 stubs
--   psql -d coeladder -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d coeladder -f supabase/migrations/20261129100000_ladder_five_groups.sql
--   psql -d coeladder -f supabase/tests/coe_income_evidence.ladder5.test.sql               -- the live shape ladder5 leaves out
--   psql -d coeladder -f supabase/migrations/20261202040000_coe_income_evidence.sql
--   psql -d coeladder -v run_tests=1 -f supabase/tests/ladder5.test.sql -f supabase/tests/coe_income_evidence.ladder5.test.sql
--   (ONE psql session for the last line: these checks use ladder5's pg_temp helpers and its results table.)
--
-- Expected final line: every ladder5 test still passes with the COE migration applied (switch off), plus
-- the COE checks below (2026-12-01 in PGlite: 643/643). Made-up people only (ids 87654301..87654305).

\if :{?run_tests}
update public.ladder_deploy_state set functions_deployed_at = coalesce(functions_deployed_at, timestamptz '2026-10-01 00:00:00+07');
create or replace function pg_temp.coe_rd(p_amount numeric, p_per text default 'month', p_basis text default 'basic') returns jsonb language sql as $$
  select jsonb_build_object('v', 1, 'doc', 'p/coe.jpg', 'agreed', true, 'kind', 'salary_notice', 'readable', true, 'name_matches', true,
    'issued_on', (current_date - 30)::text, 'amount', p_amount, 'currency', 'PHP', 'per', p_per, 'basis', p_basis, 'warnings', '[]'::jsonb) $$;
create or replace function pg_temp.coe_ps(n int, p_read jsonb) returns void language sql as $$
  insert into public.pre_screenings (user_id, grade, answers, coe_read, graded_at, verdict)
  values (pg_temp.u(n), jsonb_build_object('answers', jsonb_build_array(jsonb_build_object('q', 'coe', 'score', 10))),
    jsonb_build_array(jsonb_build_object('q', 'coe', 'doc', 'p/coe.jpg')), p_read, now() - interval '2 days', 'good') $$;
select pg_temp.mk(87654301, '200_400'); select pg_temp.coe_ps(87654301, pg_temp.coe_rd(18500));
select pg_temp.mk(87654302, '200_400'); select pg_temp.coe_ps(87654302, pg_temp.coe_rd(35000, 'month', 'net'));
select pg_temp.mk(87654303, '10_14k');  select pg_temp.coe_ps(87654303, pg_temp.coe_rd(18500));
select pg_temp.mk(87654304, '200_400'); select pg_temp.coe_ps(87654304, pg_temp.coe_rd(18500));
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(87654304), 25, 'g2');
select pg_temp.mk(87654305, '200_400'); select pg_temp.coe_ps(87654305, pg_temp.coe_rd(9000, 'month', 'net'));
select pg_temp.check('COE0 switch off: COE-only borrower stays tier 2 from the sign-up answer',
  pg_temp.c(87654301)->>'source' = 'sign_up' and pg_temp.c(87654301)->>'group' = 'g2' and (pg_temp.c(87654301)->>'ceiling')::numeric = 25, pg_temp.c(87654301)::text);
update public.telegram_bot_settings set value = 'on' where key = 'coe_evidence';
select pg_temp.expect_group('COE1 said tier 4, COE 18,500 basic (15,725): tier 3 cap 35 from ai_evidence', 87654301, 'g3', 35, 15, 'ai_evidence');
select pg_temp.check('COE1b evidence is coe', pg_temp.c(87654301)->>'evidence' = 'coe', pg_temp.c(87654301)::text);
select pg_temp.expect_group('COE2 COE 35,000 net: tier 4 at most (cap 60)', 87654302, 'g4', 60, 15, 'ai_evidence');
select pg_temp.check('COE2b flagged for review to tier 5', pg_temp.c(87654302)->>'review_for' = 'g5', pg_temp.c(87654302)::text);
select pg_temp.expect_group('COE3 said tier 2, COE shows tier 3: stays tier 2 (the lower of said and shown)', 87654303, 'g2', 25, 10, 'ai_evidence');
select pg_temp.expect('COE4 a team row wins', 87654304, 25, 'team');
select pg_temp.check('COE4b team tier kept', pg_temp.c(87654304)->>'group' = 'g2');
select pg_temp.expect_group('COE5 COE under 10,000: never below the no-proof tier', 87654305, 'g2', 25, 10, 'sign_up');
select pg_temp.check('COE6 has_income_proof true with a COE', app_private.has_income_proof(pg_temp.u(87654301)));
update public.telegram_bot_settings set value = 'off' where key = 'coe_evidence';
select pg_temp.check('COE7 switch back off: back to tier 2', pg_temp.c(87654301)->>'group' = 'g2' and not app_private.has_income_proof(pg_temp.u(87654301)));
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- The live columns the ladder5 stand-ins leave out (the COE migration reads and writes them).
alter table public.pre_screenings add column if not exists answers jsonb;
alter table public.telegram_bot_settings add column if not exists description text, add column if not exists updated_at timestamptz default now();
\endif

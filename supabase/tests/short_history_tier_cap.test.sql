-- Checks for migration 20261210120000_short_history_tier_cap.sql through the REAL ladder
-- (app_private.limit_ceiling), on top of the ladder5 harness. Throwaway database only.
--
--   createdb shorthist
--   psql -d shorthist -f supabase/tests/ladder5.test.sql                                 -- ladder5 stubs
--   psql -d shorthist -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d shorthist -f supabase/migrations/20261129100000_ladder_five_groups.sql
--   psql -d shorthist -f supabase/tests/short_history_tier_cap.test.sql                  -- the live column ladder5 leaves out
--   psql -d shorthist -f supabase/migrations/20261210120000_short_history_tier_cap.sql
--   psql -d shorthist -f supabase/migrations/20261210120000_short_history_tier_cap.sql   -- again
--   psql -d shorthist -v run_tests=1 -f supabase/tests/ladder5.test.sql -f supabase/tests/short_history_tier_cap.test.sql
--   (ONE psql session for the last line: these checks use ladder5's pg_temp helpers and its results table.)
--
-- Expected final line: every ladder5 test still passes, plus the checks below. Made-up people only
-- (ids 87655301..87655308).

\if :{?run_tests}
update public.ladder_deploy_state set functions_deployed_at = coalesce(functions_deployed_at, timestamptz '2026-10-01 00:00:00+07');
create or replace function pg_temp.hist(n int, p_type text, p_by text, p_months numeric, p_in numeric, p_regular numeric default null)
returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at, decided_by)
  values (pg_temp.u(n), p_type, 'approved', 'done', 'orange', 'needs_review', 55, '[]'::jsonb,
    jsonb_build_object('months_covered', p_months, 'monthly_in', p_in, 'net_pay', null,
      'regular_deposits', case when p_regular is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('amount', p_regular)) end),
    jsonb_build_object('currency', 'PHP', 'period_end', (current_date - 1)::text), now() - interval '1 day', p_by) $$;

-- W1: the case that started it. Said tier 4, AI-approved GCash, 5 days, no pay, money in scaled to 33,000.
select pg_temp.mk(87655301, '25k_plus'); select pg_temp.hist(87655301, 'gcash_history', 'auto (AI lean lend)', 0.25, 33000);
select pg_temp.expect_group('W1 AI-approved 1-week GCash with no pay: tier 2 cap 25, not tier 5', 87655301, 'g2', 25, 10, 'income_proof');
select pg_temp.check('W1b marked weak_proof', (pg_temp.c(87655301)->>'weak_proof')::boolean, pg_temp.c(87655301)::text);
-- W2: the same history approved by a person keeps today's rule.
select pg_temp.mk(87655302, '25k_plus'); select pg_temp.hist(87655302, 'gcash_history', '@teammate', 0.25, 33000);
select pg_temp.expect_group('W2 same history approved by a person: tier 5 as before', 87655302, 'g5', 80, 15, 'income_proof');
select pg_temp.check('W2b not marked weak', pg_temp.c(87655302)->'weak_proof' is null, pg_temp.c(87655302)::text);
-- W3: a month of history with regular pay in it is real proof.
select pg_temp.mk(87655303, '25k_plus'); select pg_temp.hist(87655303, 'gcash_history', 'auto (AI lean lend)', 1, 40000, 30000);
select pg_temp.expect_group('W3 AI-approved month with regular pay 30,000: tier 5', 87655303, 'g5', 80, 15, 'income_proof');
-- W4: a full month but no regular pay: still weak.
select pg_temp.mk(87655304, '25k_plus'); select pg_temp.hist(87655304, 'bank_statement', 'auto (AI lend)', 1, 30000);
select pg_temp.expect_group('W4 AI-approved month of statement with no regular pay: tier 2', 87655304, 'g2', 25, 10, 'income_proof');
-- W5: 10 days WITH regular pay is still under 2 weeks: weak.
select pg_temp.mk(87655305, '25k_plus'); select pg_temp.hist(87655305, 'maya_history', 'auto (AI lean lend)', 0.33, 30000, 30000);
select pg_temp.expect_group('W5 AI-approved 10-day Maya history with a pay deposit: tier 2', 87655305, 'g2', 25, 10, 'income_proof');
-- W6: payslips are not touched.
select pg_temp.mk(87655306, '25k_plus');
insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at, decided_by)
values (pg_temp.u(87655306), 'payslip', 'approved', 'done', 'green', 'looks_good', 90, '[]'::jsonb,
  jsonb_build_object('net_pay', 30000, 'months_covered', 1, 'monthly_in', 30000), jsonb_build_object('currency', 'PHP'), now() - interval '1 day', 'auto (AI lend)');
select pg_temp.expect_group('W6 AI-approved payslip unchanged: tier 5', 87655306, 'g5', 80, 15, 'income_proof');
-- W7: a team row still wins over a weak history.
select pg_temp.mk(87655307, '25k_plus'); select pg_temp.hist(87655307, 'gcash_history', 'auto (AI lean lend)', 0.25, 33000);
insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id) values (pg_temp.u(87655307), 60, 'g4');
select pg_temp.expect('W7 team row wins', 87655307, 60, 'team');
select pg_temp.check('W7b team tier kept', pg_temp.c(87655307)->>'group' = 'g4', pg_temp.c(87655307)::text);
-- W8: a weak history never LIFTS anyone who would be lower (low money in stays where the money puts them).
select pg_temp.mk(87655308, '25k_plus'); select pg_temp.hist(87655308, 'gcash_history', 'auto (AI lean lend)', 0.25, 11000);
select pg_temp.check('W8 weak history with ₱11,000 in: not above tier 2', pg_temp.c(87655308)->>'group' <= 'g2', pg_temp.c(87655308)::text);
-- W9: the helper by itself.
select pg_temp.check('W9 helper: no decided_by is not weak',
  not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 0.25}'::jsonb, null));
select pg_temp.check('W9b helper: pay line counts as regular pay',
  not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 1, "pay": {"monthly": 25000}}'::jsonb, 'auto (AI lend)'));
select pg_temp.check('W9c helper: junk metrics never raise',
  app_private.income_doc_weak_history('gcash_history', '{"months_covered": "abc", "regular_deposits": "x"}'::jsonb, 'auto (AI lend)'));
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- The live column the ladder5 stand-ins leave out (the migration reads it).
alter table public.income_documents add column if not exists decided_by text;
\endif

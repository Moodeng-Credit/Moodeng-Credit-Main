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
--   psql -d shorthist -f supabase/migrations/20261210130000_short_history_tier_cap_2.sql
--   psql -d shorthist -f supabase/migrations/20261210130000_short_history_tier_cap_2.sql   -- again
--   sed -n '1,17p' supabase/migrations/20261203190000_income_gross_calibrated.sql | psql -d shorthist   -- app_private.counted_pay only
--   psql -d shorthist -f supabase/migrations/20261212150000_income_doc_income_in.sql       -- twice
--   psql -d shorthist -v run_tests=1 -f supabase/tests/ladder5.test.sql -f supabase/tests/short_history_tier_cap.test.sql
--   (ONE psql session for the last line: these checks use ladder5's pg_temp helpers and its results table.)
--
-- Expected final line: every ladder5 test still passes, plus the checks below. Made-up people only
-- (ids 87655301..87655316).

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
select pg_temp.check('W9 helper: a blank decided_by is not a person (weak)',
  app_private.income_doc_weak_history('gcash_history', '{"months_covered": 0.25}'::jsonb, null));
select pg_temp.check('W9d helper: a person''s approval is never weak',
  not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 0.25}'::jsonb, '@teammate')
  and not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 0.25}'::jsonb, 'admin'));
select pg_temp.check('W9e helper: every type but a payslip; a payslip never',
  app_private.income_doc_weak_history('remittance', '{"months_covered": 1}'::jsonb, 'auto (AI lend)')
  and app_private.income_doc_weak_history('other', '{"months_covered": 0.25}'::jsonb, 'auto (AI lean lend)')
  and not app_private.income_doc_weak_history('payslip', '{"months_covered": 0.25}'::jsonb, 'auto (AI lend)'));
select pg_temp.check('W9b helper: pay line counts as regular pay',
  not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 1, "pay": {"monthly": 25000}}'::jsonb, 'auto (AI lend)'));
select pg_temp.check('W9c helper: junk metrics never raise',
  app_private.income_doc_weak_history('gcash_history', '{"months_covered": "abc", "regular_deposits": "x"}'::jsonb, 'auto (AI lend)'));
-- W10: a one-week remittance the AI approved: capped like a GCash history.
select pg_temp.mk(87655310, '25k_plus'); select pg_temp.hist(87655310, 'remittance', 'auto (AI lend)', 0.25, 33000);
select pg_temp.expect_group('W10 AI-approved 1-week remittance: tier 2', 87655310, 'g2', 25, 10, 'income_proof');
-- W11: a person-approved payslip from 10 days ago is not replaced by yesterday's weak GCash history.
select pg_temp.mk(87655311, '25k_plus');
insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at, decided_by)
values (pg_temp.u(87655311), 'payslip', 'approved', 'done', 'green', 'looks_good', 90, '[]'::jsonb,
  jsonb_build_object('net_pay', 30000, 'months_covered', 1), jsonb_build_object('currency', 'PHP'), now() - interval '10 days', '@teammate');
select pg_temp.hist(87655311, 'gcash_history', 'auto (AI lean lend)', 0.25, 33000);
select pg_temp.expect_group('W11 older real payslip beats a newer weak history: tier 5', 87655311, 'g5', 80, 15, 'income_proof');
select pg_temp.check('W11b not marked weak', pg_temp.c(87655311)->'weak_proof' is null, pg_temp.c(87655311)::text);
-- W12..W15: the income questions (pre-screening intake).
create or replace function pg_temp.intake(n int, p_reads jsonb, p_shown numeric) returns void language sql as $$
  insert into public.pre_screenings (user_id, intake_flow, intake_reads, intake_result, created_at)
  values (pg_temp.u(n), true, p_reads, jsonb_build_object('outcome', 'result', 'shownPhp', p_shown, 'at', (current_date - 1)::text), now() - interval '1 day') $$;
-- W12: an 8-day GCash statement standing in for the proof, all money in ₱27,500: was tier 4, now tier 2.
select pg_temp.mk(87655312, '25k_plus');
select pg_temp.intake(87655312, '{"gcash": {"statement": true, "doc_type": "gcash_history", "monthly_php": 27500, "history": {"span_days": 8, "money_in": 27500}, "period_days": 331}}'::jsonb, 27500);
select pg_temp.check('W12 intake: 8-day statement (period_days 331 ignored) caps at tier 2, weak_proof',
  pg_temp.c(87655312)->>'group' = 'g2' and (pg_temp.c(87655312)->>'weak_proof')::boolean and pg_temp.c(87655312)->>'source' = 'ai_evidence', pg_temp.c(87655312)::text);
-- W13: a month-long statement: unchanged (tier 4 at most on an intake read).
select pg_temp.mk(87655313, '25k_plus');
select pg_temp.intake(87655313, '{"gcash": {"statement": true, "doc_type": "gcash_history", "monthly_php": 28400, "history": {"span_days": 32}}}'::jsonb, 28400);
select pg_temp.check('W13 intake: 32-day statement stays tier 4', pg_temp.c(87655313)->>'group' = 'g4' and pg_temp.c(87655313)->'weak_proof' is null, pg_temp.c(87655313)::text);
-- W14: a payslip proof with a 1-day statement beside it: the payslip is the figure, unchanged.
select pg_temp.mk(87655314, '25k_plus');
select pg_temp.intake(87655314, '{"proof": {"doc_type": "payslip", "monthly_php": 31800}, "gcash": {"statement": true, "history": {"span_days": 1}}}'::jsonb, 31800);
select pg_temp.check('W14 intake: payslip proof not capped by a short statement', pg_temp.c(87655314)->>'group' = 'g4' and pg_temp.c(87655314)->'weak_proof' is null, pg_temp.c(87655314)::text);
-- W15: a short statement a person corrected (team_correction) is the team's figure: unchanged.
select pg_temp.mk(87655315, '25k_plus');
select pg_temp.intake(87655315, '{"gcash": {"statement": true, "monthly_php": 26550, "history": {"span_days": 10}, "team_correction": {"why": "checked"}}}'::jsonb, 26550);
select pg_temp.check('W15 intake: a team-corrected short statement keeps tier 4', pg_temp.c(87655315)->>'group' = 'g4', pg_temp.c(87655315)::text);
-- W16: limit_intake_evidence still answers for has_income_proof (the weak mark is extra, never a null).
select pg_temp.check('W16 weak intake evidence is still evidence', app_private.limit_intake_evidence(pg_temp.u(87655312)) ? 'monthly_php'
  and (app_private.limit_intake_evidence(pg_temp.u(87655312))->>'weak')::boolean and not (app_private.limit_intake_evidence(pg_temp.u(87655313)) ? 'weak'));
-- 2026-12-12 (20261212150000_income_doc_income_in.sql): turnover is not income.
-- T1: rows that carry the `pay` key are judged by `pay` alone: a repeating top-up is not regular pay.
select pg_temp.check('T1 helper: pay key present and empty, repeating amounts there: weak',
  app_private.income_doc_weak_history('gcash_history', '{"months_covered": 1, "pay": null, "regular_deposits": [{"amount": 1500}]}'::jsonb, 'auto (AI lean lend)'));
select pg_temp.check('T1b helper: older row (no pay key) with a regular deposit: as before, not weak',
  not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 1, "regular_deposits": [{"amount": 30000}]}'::jsonb, 'auto (AI lean lend)'));
select pg_temp.check('T1c helper: pay key with a pay deposit: not weak',
  not app_private.income_doc_weak_history('gcash_history', '{"months_covered": 1, "pay": {"monthly": 25000}, "regular_deposits": [{"amount": 1500}]}'::jsonb, 'auto (AI lean lend)'));
-- T2: the monthly figure uses income_in when the key is there.
select pg_temp.check('T2 income_in replaces monthly_in',
  app_private.income_doc_monthly_php('{"pay": null, "monthly_in": 104000, "income_in": 52000}'::jsonb, 'PHP', 'gcash_history') = 52000);
select pg_temp.check('T2b no income_in key: monthly_in as before',
  app_private.income_doc_monthly_php('{"pay": null, "monthly_in": 104000}'::jsonb, 'PHP', 'gcash_history') = 104000);
select pg_temp.check('T2c income_in null (untrusted read) or 0 (all pass-through): no figure',
  app_private.income_doc_monthly_php('{"pay": null, "monthly_in": 104000, "income_in": null}'::jsonb, 'PHP', 'gcash_history') is null
  and app_private.income_doc_monthly_php('{"pay": null, "monthly_in": 104000, "income_in": 0}'::jsonb, 'PHP', 'gcash_history') is null);
select pg_temp.check('T2d a pay deposit still comes first',
  app_private.income_doc_monthly_php('{"pay": {"monthly": 18000}, "monthly_in": 104000, "income_in": 52000}'::jsonb, 'PHP', 'gcash_history') = 18000);
-- T3: through the ladder: an AI-approved month of turnover with repeating top-ups and no pay is tier 2.
select pg_temp.mk(87655320, '25k_plus');
insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at, decided_by)
values (pg_temp.u(87655320), 'gcash_history', 'approved', 'done', 'orange', 'needs_review', 60, '[]'::jsonb,
  '{"months_covered": 1, "monthly_in": 104000, "income_in": 52000, "pay": null, "net_pay": null, "regular_deposits": [{"amount": 3000}, {"amount": 1500}]}'::jsonb,
  jsonb_build_object('currency', 'PHP', 'period_end', (current_date - 1)::text), now() - interval '1 day', 'auto (AI lean lend)');
select pg_temp.expect_group('T3 AI-approved month of turnover, top-ups repeat, no pay: tier 2', 87655320, 'g2', 25, 10, 'income_proof');
select pg_temp.check('T3b the figure shown is income_in', (pg_temp.c(87655320)->>'monthly_php')::numeric = 52000, pg_temp.c(87655320)::text);
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- The live column the ladder5 stand-ins leave out (the migration reads it).
alter table public.income_documents add column if not exists decided_by text;
-- The income-questions columns limit_intake_evidence reads (20261129200000_income_intake.sql and later).
alter table public.pre_screenings add column if not exists intake_flow boolean not null default false,
  add column if not exists intake_reads jsonb, add column if not exists intake_result jsonb, add column if not exists payslip_month jsonb;
do $do$ begin
  if to_regprocedure('app_private.payslip_month_php(jsonb)') is null then
    create function app_private.payslip_month_php(p jsonb) returns numeric language sql immutable set search_path to '' as $f$ select null::numeric $f$;
  end if;
end $do$;
\endif

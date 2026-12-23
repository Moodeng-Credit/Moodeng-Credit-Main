-- Checks for migration 20261223233000_foreign_pay.sql through the REAL ladder (app_private.limit_ceiling). Throwaway
-- database only; made-up people only (ids 87655401..87655409). Set up exactly as short_history_tier_cap.test.sql says,
-- then this migration's functions, then in ONE psql session with -v run_tests=1:
--   ladder5.test.sql, short_history_tier_cap.test.sql, foreign_pay.test.sql
\if :{?run_tests}
create or replace function pg_temp.paper(n int, p_type text, p_by text, p_cur text, p_net numeric, p_gross numeric, p_in numeric, p_end date)
returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at, decided_by)
  values (pg_temp.u(n), p_type, 'approved', 'done', 'green', 'looks_good', 65, '[]'::jsonb,
    jsonb_build_object('months_covered', 1, 'income_in', p_in, 'net_pay', p_net, 'gross_pay', p_gross, 'pay', null, 'regular_deposits', '[]'::jsonb),
    jsonb_build_object('currency', p_cur, 'period_end', p_end::text), now() - interval '1 hour', p_by) $$;

-- F1: the case that started it: an older payslip in yen and a newer yen bank screenshot, both approved by the AI.
select pg_temp.mk(87655401, '10_14k');
select pg_temp.paper(87655401, 'payslip', 'auto (AI lend)', 'JPY', 200000, 250000, 0, current_date - 50);
select pg_temp.paper(87655401, 'bank_statement', 'auto (AI lend)', 'JPY', null, null, 200000, current_date - 28);
select pg_temp.expect_group('F1 yen payslip wins over the newer weak screenshot', 87655401, 'g5', 80, 15, 'income_proof');
select pg_temp.check('F1b in pesos', (pg_temp.c(87655401)->>'monthly_php')::numeric = 86364, pg_temp.c(87655401)::text);
-- F2: only the screenshot: tier 2 at most, as in pesos.
select pg_temp.mk(87655402, '10_14k');
select pg_temp.paper(87655402, 'bank_statement', 'auto (AI lend)', 'JPY', null, null, 200000, current_date - 28);
select pg_temp.expect_group('F2 weak yen screenshot alone stays tier 2', 87655402, 'g2', 25, 10, 'income_proof');
-- F3: small yen pay is small: never read as pesos.
select pg_temp.mk(87655403, '10_14k');
select pg_temp.paper(87655403, 'payslip', 'auto (AI lend)', 'JPY', 45000, 45000, 0, current_date - 10);
select pg_temp.expect_group('F3 JPY 45,000 is about 15,500 pesos: tier 3', 87655403, 'g3', 35, 15, 'income_proof');
-- F4 / F5: no rate, and rupiah: counted for nothing, as before.
select pg_temp.mk(87655404, '10_14k');
select pg_temp.paper(87655404, 'payslip', 'auto (AI lend)', 'XYZ', 200000, 250000, 0, current_date - 10);
select pg_temp.expect_group('F4 a currency with no rate counts for nothing', 87655404, 'g2', 25, 10, 'sign_up');
select pg_temp.mk(87655405, '10_14k');
select pg_temp.paper(87655405, 'payslip', 'auto (AI lend)', 'IDR', 5000000, 5000000, 0, current_date - 10);
select pg_temp.expect_group('F5 rupiah stays out', 87655405, 'g2', 25, 10, 'sign_up');
-- F6: pesos exactly as before.
select pg_temp.check('F6 pesos unchanged', app_private.income_doc_monthly_php('{"net_pay":9000,"months_covered":0.5}', 'PHP', 'payslip') = 18000
  and app_private.income_doc_monthly_php('{"net_pay":9000,"months_covered":0.5}', null, 'payslip') = 18000, '');
select pg_temp.check('F7 money in words', app_private.money_text(200000, 'JPY') = 'JPY 200,000' and app_private.money_text(1200, null) = '₱1,200'
  and app_private.money_text(null, 'JPY') is null, '');
\endif

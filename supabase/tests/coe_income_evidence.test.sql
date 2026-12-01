-- Behaviour tests for migration 20261202040000_coe_income_evidence.sql (the COE / salary notice as
-- AI-read income evidence for the ladder).
--
-- Run against a THROWAWAY Postgres database only (never production). Part 1 creates small stand-ins for
-- what the migration reads (the readers it keeps are stubbed: their own tests are in ladder5.test.sql),
-- then you apply the migration yourself (twice, to prove that is safe):
--
--   createdb coetest
--   psql -d coetest -f supabase/tests/coe_income_evidence.test.sql
--   psql -d coetest -f supabase/migrations/20261202040000_coe_income_evidence.sql
--   psql -d coetest -f supabase/migrations/20261202040000_coe_income_evidence.sql
--   psql -d coetest -f supabase/migrations/20261202060000_coe_effective_date.sql
--   psql -d coetest -v run_tests=1 -f supabase/tests/coe_income_evidence.test.sql
--
-- Expected final line: "N/N passed". All people here are made up (numbered). Dates are relative to today.
-- How a COE's evidence becomes a tier (the lower of said and shown, at most tier 4, never below tier 2) is
-- app_private.limit_ceiling, unchanged, and tested for ai_evidence in ladder5.test.sql section E.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);

create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.expect_ok(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- A read as _shared/coeSalary.ts saves it; over = keys to change.
create or replace function pg_temp.rd(over jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object('v', 1, 'doc', 'p/coe.jpg', 'agreed', true, 'reads', 3, 'kind', 'salary_notice', 'readable', true,
    'name_matches', true, 'employer', 'Sample City Hall', 'issued_on', (current_date - 30)::text, 'amount', 18500,
    'currency', 'PHP', 'per', 'month', 'basis', 'basic', 'warnings', '[]'::jsonb, 'problem', null, 'model', 'test') || over $$;
create or replace function pg_temp.m(over jsonb default '{}'::jsonb, p_seen date default current_date) returns numeric language sql as $$
  select app_private.prescreen_coe_monthly_php(pg_temp.rd(over), p_seen) $$;
-- A graded pre-screening for person n: COE scored p_coe (null = no COE answer), the read, income score.
create or replace function pg_temp.ps(n int, p_coe int, p_read jsonb, p_graded timestamptz default now() - interval '2 days',
  p_verdict text default 'good', p_inc jsonb default null, p_doc text default 'p/coe.jpg') returns void language sql as $$
  insert into public.pre_screenings (user_id, grade, answers, coe_read, graded_at, verdict)
  values (pg_temp.u(n),
    jsonb_build_object('answers', case when p_coe is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('q', 'coe', 'score', p_coe, 'note', 'made up')) end,
                       'income', p_inc),
    case when p_coe is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('q', 'coe', 'doc', p_doc, 'doc_mime', 'image/jpeg')) end,
    p_read, p_graded, p_verdict) $$;
create or replace function pg_temp.ev(n int) returns jsonb language sql as $$ select app_private.limit_ai_evidence(pg_temp.u(n)) $$;
create or replace function pg_temp.switch(p text) returns void language sql as $$
  update public.telegram_bot_settings set value = p where key = 'coe_evidence' $$;

-- ── A. the monthly figure ───────────────────────────────────────────────────────────────────────────────
select pg_temp.expect_ok('A1 per month, basic pay: x 0.85 (18,500 -> 15,725)', pg_temp.m() = 15725, pg_temp.m()::text);
select pg_temp.expect_ok('A2 per month, net: as printed', pg_temp.m('{"basis": "net"}') = 18500);
select pg_temp.expect_ok('A3 gross counts like basic', pg_temp.m('{"basis": "gross"}') = 15725);
select pg_temp.expect_ok('A4 unknown basis counts like basic', pg_temp.m('{"basis": "unknown"}') = 15725);
select pg_temp.expect_ok('A5 per year: / 13, then x 0.85 (300,000 -> 19,615)', pg_temp.m('{"per": "year", "amount": 300000, "basis": "gross"}') = 19615,
  pg_temp.m('{"per": "year", "amount": 300000, "basis": "gross"}')::text);
select pg_temp.expect_ok('A6 per half month, net: x 2', pg_temp.m('{"per": "half_month", "amount": 9000, "basis": "net"}') = 18000);
select pg_temp.expect_ok('A7 per day / hour / no period: does not count',
  pg_temp.m('{"per": "day", "amount": 900}') is null and pg_temp.m('{"per": "hour", "amount": 120}') is null and pg_temp.m('{"per": null}') is null);
select pg_temp.expect_ok('A8 the reads did not agree: does not count', pg_temp.m('{"agreed": false}') is null);
select pg_temp.expect_ok('A9 not their name / name unknown: does not count', pg_temp.m('{"name_matches": false}') is null and pg_temp.m('{"name_matches": null}') is null);
select pg_temp.expect_ok('A10 a contract, a payslip, other: do not count',
  pg_temp.m('{"kind": "contract"}') is null and pg_temp.m('{"kind": "payslip"}') is null and pg_temp.m('{"kind": "other"}') is null);
select pg_temp.expect_ok('A11 a plain COE counts', pg_temp.m('{"kind": "coe"}') = 15725);
select pg_temp.expect_ok('A12 not pesos: does not count', pg_temp.m('{"currency": "USD"}') is null);
select pg_temp.expect_ok('A13 lower-case php is pesos', pg_temp.m('{"currency": "php"}') = 15725);
select pg_temp.expect_ok('A14 a warning: does not count', pg_temp.m('{"warnings": ["numbers pasted in"]}') is null);
select pg_temp.expect_ok('A15 unreadable: does not count', pg_temp.m('{"readable": false}') is null);
select pg_temp.expect_ok('A16 no issue date: does not count', pg_temp.m('{"issued_on": null}') is null and pg_temp.m('{"issued_on": "soon"}') is null);
select pg_temp.expect_ok('A17 issued 365 days before grading counts, 366 does not',
  pg_temp.m(jsonb_build_object('issued_on', (current_date - 365)::text)) = 15725
  and pg_temp.m(jsonb_build_object('issued_on', (current_date - 366)::text)) is null);
select pg_temp.expect_ok('A18 issued after the grading day: does not count', pg_temp.m(jsonb_build_object('issued_on', (current_date + 1)::text)) is null);
select pg_temp.expect_ok('A19 junk amount / zero / absurd: does not count',
  pg_temp.m('{"amount": "abc"}') is null and pg_temp.m('{"amount": 0}') is null and pg_temp.m('{"amount": -5}') is null
  and pg_temp.m('{"amount": 900000}') is null and pg_temp.m('{"amount": "NaN"}') is null);
select pg_temp.expect_ok('A20 not an object / null: null, never an error',
  app_private.prescreen_coe_monthly_php('"x"'::jsonb, current_date) is null and app_private.prescreen_coe_monthly_php(null, current_date) is null
  and app_private.prescreen_coe_monthly_php(pg_temp.rd(), null) is null);

select pg_temp.expect_ok('A21 no issue date but an effective date in the last year: counts (a salary notice)',
  pg_temp.m(jsonb_build_object('issued_on', null, 'effective_on', (current_date - 200)::text)) = 15725);
select pg_temp.expect_ok('A22 effective date in the future or over a year old: does not count',
  pg_temp.m(jsonb_build_object('issued_on', null, 'effective_on', (current_date + 30)::text)) is null
  and pg_temp.m(jsonb_build_object('issued_on', null, 'effective_on', (current_date - 400)::text)) is null);
select pg_temp.expect_ok('A23 an issue date wins over the effective date',
  pg_temp.m(jsonb_build_object('issued_on', (current_date - 400)::text, 'effective_on', (current_date - 10)::text)) is null);

-- ── B. limit_ai_evidence ────────────────────────────────────────────────────────────────────────────────
-- 1 a strong COE (10/10), nothing else          2 COE scored 8
-- 3 a pre-screening payslip 12,000 + a COE        4 income questions proved 30,000 + a COE
-- 5 verdict 'ok'                                  6 team said not a fit        7 team rejected
-- 8 the read is of another file                   9 graded 100 days ago
-- 10 an uploaded clean payslip 25,000 + a COE     11 an older pre-screening had the COE, the latest has none
-- 12 no pre-screening                             13 a COE whose read did not agree
-- 14 COE scored 9 exactly                          15 graded 89 days ago, issued 300 days before that
select pg_temp.ps(1, 10, pg_temp.rd());
select pg_temp.ps(2, 8, pg_temp.rd());
select pg_temp.ps(3, 10, pg_temp.rd(), p_inc => '{"score": 9, "read": {"doc_type": "payslip", "net_pay": 12000}}');
select pg_temp.ps(4, 10, pg_temp.rd());
insert into test_intake values (pg_temp.u(4), 30000);
select pg_temp.ps(5, 10, pg_temp.rd(), p_verdict => 'ok');
select pg_temp.ps(6, 10, pg_temp.rd());
update public.pre_screenings set team_decision = 'not_fit' where user_id = pg_temp.u(6);
select pg_temp.ps(7, 10, pg_temp.rd());
update public.pre_screenings set team_rejected_at = now() where user_id = pg_temp.u(7);
select pg_temp.ps(8, 10, pg_temp.rd('{"doc": "p/other.jpg"}'));
select pg_temp.ps(9, 10, pg_temp.rd(jsonb_build_object('issued_on', (current_date - 120)::text)), now() - interval '100 days');
select pg_temp.ps(10, 10, pg_temp.rd());
insert into public.income_documents (user_id, decision, status, doc_type, risk, verdict, score, extracted, flags, metrics, created_at)
values (pg_temp.u(10), null, 'done', 'payslip', 'green', 'looks_good', 90, '{"currency": "PHP"}', '[]', '{"net_pay": 25000}', now() - interval '3 days');
select pg_temp.ps(11, 10, pg_temp.rd(), now() - interval '10 days');
select pg_temp.ps(11, null, null, now() - interval '1 day');
select pg_temp.ps(13, 10, pg_temp.rd('{"agreed": false}'));
select pg_temp.ps(14, 9, pg_temp.rd());
select pg_temp.ps(15, 10, pg_temp.rd(jsonb_build_object('issued_on', (current_date - 389)::text)), now() - interval '89 days');

-- switch OFF (as the migration leaves it): nothing changes
select pg_temp.expect_ok('B0 the migration writes the switch off', (select value from public.telegram_bot_settings where key = 'coe_evidence') = 'off');
select pg_temp.expect_ok('B1 switch off: a strong COE alone gives no evidence', pg_temp.ev(1) is null);
select pg_temp.expect_ok('B2 switch off: the payslip reader works as before', pg_temp.ev(3)->>'evidence' = 'pre_screening' and (pg_temp.ev(3)->>'monthly_php')::numeric = 12000);
select pg_temp.expect_ok('B3 switch off: the uploaded payslip works as before', pg_temp.ev(10)->>'evidence' = 'document' and (pg_temp.ev(10)->>'monthly_php')::numeric = 25000);
select pg_temp.expect_ok('B4 switch off: limit_coe_evidence still answers (for the dry run)', (app_private.limit_coe_evidence(pg_temp.u(1))->>'monthly_php')::numeric = 15725);
select pg_temp.switch('yes');
select pg_temp.expect_ok('B5 a switch that is not exactly on is off', pg_temp.ev(1) is null);
delete from public.telegram_bot_settings where key = 'coe_evidence';
select pg_temp.expect_ok('B6 no switch row: off', pg_temp.ev(1) is null and app_private.coe_evidence_on() = false);
insert into public.telegram_bot_settings (key, value) values ('coe_evidence', 'on');

-- switch ON
select pg_temp.expect_ok('B7 a strong COE alone: evidence coe, 15,725, dated the grading day',
  pg_temp.ev(1) = jsonb_build_object('monthly_php', 15725, 'evidence', 'coe', 'dated', (now() - interval '2 days')::date), pg_temp.ev(1)::text);
select pg_temp.expect_ok('B8 COE scored 8: nothing', pg_temp.ev(2) is null);
select pg_temp.expect_ok('B9 COE scored 9: counts', (pg_temp.ev(14)->>'monthly_php')::numeric = 15725);
select pg_temp.expect_ok('B10 a lower payslip read is kept (COE never replaces it)', pg_temp.ev(3)->>'evidence' = 'pre_screening' and (pg_temp.ev(3)->>'monthly_php')::numeric = 12000);
select pg_temp.expect_ok('B11 a higher uploaded payslip is kept (COE never lowers it)', pg_temp.ev(10)->>'evidence' = 'document' and (pg_temp.ev(10)->>'monthly_php')::numeric = 25000);
select pg_temp.expect_ok('B12 income questions evidence: the COE stays out', pg_temp.ev(4) is null);
select pg_temp.expect_ok('B13 verdict ok: nothing', pg_temp.ev(5) is null);
select pg_temp.expect_ok('B14 team said not a fit: nothing', pg_temp.ev(6) is null);
select pg_temp.expect_ok('B15 team rejected: nothing', pg_temp.ev(7) is null);
select pg_temp.expect_ok('B16 a read of another file: nothing', pg_temp.ev(8) is null);
select pg_temp.expect_ok('B17 graded 100 days ago: too old', pg_temp.ev(9) is null);
select pg_temp.expect_ok('B18 only the latest pre-screening counts', pg_temp.ev(11) is null);
select pg_temp.expect_ok('B19 no pre-screening: nothing', pg_temp.ev(12) is null);
select pg_temp.expect_ok('B20 reads that did not agree: nothing', pg_temp.ev(13) is null);
select pg_temp.expect_ok('B21 graded 89 days ago, issued 300 days before it: counts', (pg_temp.ev(15)->>'monthly_php')::numeric = 15725);
-- junk in the grade or answers never breaks it
update public.pre_screenings set grade = jsonb_build_object('answers', 'x') where user_id = pg_temp.u(14);
select pg_temp.expect_ok('B22 grade answers not a list: nothing, no error', pg_temp.ev(14) is null);
update public.pre_screenings set answers = '{"q": "coe"}'::jsonb, grade = jsonb_build_object('answers', jsonb_build_array(jsonb_build_object('q', 'coe', 'score', 'ten'))) where user_id = pg_temp.u(14);
select pg_temp.expect_ok('B23 answers not a list, score not a number: nothing, no error', pg_temp.ev(14) is null);

-- ── C. privileges ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.expect_ok('C1 borrowers cannot call the new functions',
  not has_function_privilege('authenticated', 'app_private.prescreen_coe_monthly_php(jsonb, date)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.limit_coe_evidence(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.coe_evidence_on()', 'execute')
  and not has_function_privilege('anon', 'app_private.limit_ai_evidence(uuid)', 'execute'));

select name, case when ok then 'ok' else 'FAIL' end as result, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;

\else
-- ── part 1: stand-ins ───────────────────────────────────────────────────────────────────────────────────
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists app_private;

create table if not exists public.telegram_bot_settings (key text primary key, value text, description text, updated_at timestamptz default now());
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid, grade jsonb, answers jsonb, graded_at timestamptz,
  verdict text, team_decision text, team_rejected_at timestamptz, created_at timestamptz default now());
create table if not exists public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid, decision text, status text, doc_type text, risk text,
  verdict text, score numeric, extracted jsonb, flags jsonb, metrics jsonb, created_at timestamptz default now());
create table if not exists public.test_intake (user_id uuid primary key, php numeric);

create or replace function app_private.safe_num(p_text text) returns numeric language plpgsql immutable set search_path to '' as $f$
declare v numeric;
begin
  if p_text is null or btrim(p_text) = '' then return null; end if;
  v := btrim(p_text)::numeric;
  if v::text in ('NaN', 'Infinity', '-Infinity') then return null; end if;
  return v;
exception when others then return null;
end $f$;
create or replace function app_private.safe_date(p_text text) returns date language plpgsql immutable set search_path to '' as $f$
begin return p_text::date; exception when others then return null; end $f$;
-- The two kept readers, simplified (their own tests are in ladder5.test.sql).
create or replace function app_private.prescreen_payslip_monthly_php(p_read jsonb) returns numeric language sql immutable set search_path to '' as $f$
  select case when p_read->>'doc_type' = 'payslip' then app_private.safe_num(p_read->>'net_pay') end $f$;
create or replace function app_private.income_doc_monthly_php(p_metrics jsonb, p_currency text, p_doc_type text) returns numeric language sql immutable set search_path to '' as $f$
  select app_private.safe_num(p_metrics->>'net_pay') $f$;
create or replace function app_private.limit_intake_evidence(p_user uuid) returns jsonb language sql stable set search_path to '' as $f$
  select jsonb_build_object('monthly_php', t.php, 'dated', current_date) from public.test_intake t where t.user_id = p_user $f$;
\endif

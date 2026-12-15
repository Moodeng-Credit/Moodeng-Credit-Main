-- Tests for 20261216125000_two_accounts_papers.sql (two accounts in one send). Run by two_accounts_papers.sh:
--   1. this file (stand-ins, the \else block)   2. the real functions, cut out of their own migrations
--   3. this file with -v run_tests=1 -v before=1: what the old functions answered, kept to compare
--   4. the migration TWICE   5. this file with -v run_tests=1. Expected last line "N/N passed".
-- Made-up people and amounts only.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A read with one account: its dates (days ago) and one line.
create or replace function pg_temp.acc(p_from int, p_to int, p_line text default 'Sent to ANA C.') returns jsonb language sql as $$
  select jsonb_build_object('doc_type', 'gcash_history', 'period_start', (current_date - p_from)::text, 'period_end', (current_date - p_to)::text,
                            'transactions', jsonb_build_array(jsonb_build_object('description', p_line, 'source_text', p_line, 'amount', -100))) $$;
-- What every rule says about one document.
create or replace function pg_temp.says(p_extracted jsonb, p_doc_type text default 'bank_statement') returns jsonb language plpgsql as $$
declare r jsonb;
begin
  delete from public.income_documents; delete from public.paper_sends;
  insert into public.income_documents (id, user_id, doc_type, extracted, created_at) values (pg_temp.u(9), pg_temp.u(1), p_doc_type, p_extracted, now());
  insert into public.paper_sends (doc_id, user_id, paper) values (pg_temp.u(9), pg_temp.u(1), 'papers_pay_lands');
  select jsonb_build_object(
    'span', app_private.paper_span_days(p_extracted, now()), 'window', app_private.paper_days_in_window(p_extracted, now()),
    'month', app_private.papers_history_ok(pg_temp.u(1)), 'lenders', app_private.lending_apps_seen(pg_temp.u(1)),
    'raise_days', app_private.raise_proof_parts(pg_temp.u(1))->'history_days', 'raise', app_private.raise_proof_parts(pg_temp.u(1))->'history',
    'lands_fault', (select x->>'code' from jsonb_array_elements(app_private.paper_states(pg_temp.u(1), 'food')) x limit 1),
    'home', public.evidence_dashboard_cards()->'history') into r;
  return r;
end $$;
create temp table cases (name text, doc jsonb, typ text default 'bank_statement');
insert into cases values
  ('one long account', pg_temp.acc(60, 1), 'gcash_history'),
  ('one short account', pg_temp.acc(10, 1, 'Payment to BillEase'), 'bank_statement'),
  ('one old account', pg_temp.acc(200, 120), 'bank_statement'),
  ('no dates', pg_temp.acc(60, 1) - 'period_start' - 'period_end', 'bank_statement'),
  ('no start date', pg_temp.acc(60, 1) - 'period_start', 'bank_statement'),
  ('no end date', pg_temp.acc(60, 1) - 'period_end', 'bank_statement'),
  ('a payslip', pg_temp.acc(60, 1), 'payslip'),
  ('broken rows', pg_temp.acc(60, 1) || '{"transactions": "x", "accounts": 5}', 'bank_statement'),
  ('nothing', '{}', 'bank_statement');
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
\if :{?before}
create table public.old_says as select name, pg_temp.says(doc, typ) as r from cases;
\else
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

select pg_temp.check('the same as before: ' || c.name, pg_temp.says(c.doc, c.typ) = o.r, pg_temp.says(c.doc, c.typ)::text || ' was ' || o.r) from cases c join public.old_says o using (name);
select pg_temp.check('the old rules were really run', (select count(*) = 9 and bool_or(r->>'month' = 'true') and bool_or(r->'lenders' ? 'BillEase') and bool_or(r->>'home' = 'true') from public.old_says), (select string_agg(r::text, ' ') from public.old_says));

create temp table two as select pg_temp.says(pg_temp.acc(10, 1) || jsonb_build_object('accounts', jsonb_build_array(pg_temp.acc(60, 1, 'Payment to BillEase')))) as r;
select pg_temp.check('a long second account: days counted', r->>'span' = '60' and r->>'window' = '60', r::text) from two;
select pg_temp.check('a long second account: a month of history', r->>'month' = 'true' and r->>'raise' = 'true' and r->>'raise_days' = '60' and r->>'home' = 'true', r::text) from two;
select pg_temp.check('a lending app in the second account is seen', r->'lenders' ? 'BillEase', r::text) from two;
select pg_temp.check('the payday is on the second account: not called too short', r->>'lands_fault' = 'wrong_paper', r::text) from two;
select pg_temp.check('neither account is long: still short', r->>'month' = 'false' and r->>'span' = '12' and r->>'lands_fault' = 'old_history', r::text)
  from (select pg_temp.says(pg_temp.acc(10, 1) || jsonb_build_object('accounts', jsonb_build_array(pg_temp.acc(12, 1)))) as r) q;
select pg_temp.check('two short ones are not added up', r->>'month' = 'false', r::text)
  from (select pg_temp.says(pg_temp.acc(20, 1) || jsonb_build_object('accounts', jsonb_build_array(pg_temp.acc(40, 21)))) as r) q;
select pg_temp.check('the main account''s own lenders still count', r->'lenders' ? 'BillEase', r::text)
  from (select pg_temp.says(pg_temp.acc(10, 1, 'Payment to BillEase') || jsonb_build_object('accounts', jsonb_build_array(pg_temp.acc(12, 1)))) as r) q;
select pg_temp.check('broken accounts never throw', r->>'month' = 'true', r::text)
  from (select pg_temp.says(pg_temp.acc(60, 1) || '{"accounts": [1, null, {"transactions": {}}, {"period_start": "soon"}]}') as r) q;
select pg_temp.check('the helpers are not callable from outside', not has_function_privilege('authenticated', 'app_private.paper_periods(jsonb)', 'execute') and not has_function_privilege('anon', 'app_private.paper_rows(jsonb)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, market text, income_type text);
insert into public.users (id) values ('00000000-0000-0000-0000-000000000001');
create table public.pay_landings (user_id uuid primary key, checked_at timestamptz);
insert into public.pay_landings values ('00000000-0000-0000-0000-000000000001', now() + interval '1 hour');
create table public.paid_in_cash_says (user_id uuid primary key, said_at timestamptz);
create table public.pre_screenings (id uuid, user_id uuid, intake jsonb, draft_intake jsonb, intake_reads jsonb, payslip_month jsonb, created_at timestamptz);
create table public.income_documents (id uuid, user_id uuid, status text default 'done', doc_type text, verdict text, resend_reason text, decision text, extracted jsonb, metrics jsonb, password_at timestamptz, created_at timestamptz);
create table public.borrower_statements (user_id uuid, status text, source_app text, days_covered int, lender_names text[], submitted_at timestamptz, created_at timestamptz);
create table public.borrower_evidence (user_id uuid, key text, value jsonb, updated_at timestamptz);
create table public.paper_sends (doc_id uuid, user_id uuid, paper text, created_at timestamptz default now());
create table public.evidence_card_attempts (user_id uuid, card text, path text, readable boolean, created_at timestamptz);
create table public.evidence_card_snoozes (user_id uuid, card text, until timestamptz);
create table public.document_scans (user_id uuid, origin text, slot text, paths text[], doc_type text, readable boolean, extracted jsonb, created_at timestamptz);
create table public.proof_requests (id uuid, user_id uuid, status text, review text, reviewed_at timestamptz);
create function app_private.evidence_switch_on(k text, u uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.evidence_intake_read(a jsonb, r jsonb, c text) returns jsonb language sql immutable as $$ select null::jsonb $$;
create function app_private.evidence_read_days(r jsonb) returns numeric language sql immutable as $$ select 0::numeric $$;
create function app_private.payslip_month_php(m jsonb) returns numeric language sql immutable as $$ select null::numeric $$;
create function app_private.paper_link_scans(p uuid) returns table (s_type text, s_extracted jsonb, s_created timestamptz) language sql stable as $$ select null::text, null::jsonb, null::timestamptz where false $$;
create function app_private.paper_link_state(p uuid, t text, m boolean default false) returns jsonb language sql stable as $$ select null::jsonb $$;
-- The pay must land 30 days ago: only that paper is asked.
create function app_private.papers_check(p uuid, t text) returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('id', 'papers_pay_lands', 'done', false, 'from', current_date - 30)) $$;
\endif

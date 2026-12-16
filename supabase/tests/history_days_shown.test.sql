-- Behaviour tests for 20261216230000_history_days_shown, run by history_days_shown.sh on a throwaway database.
-- -v before=1: the same people on the functions as they were. Everyone here is made up.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.days(n int) returns int language sql as $$ select (app_private.raise_proof_parts(pg_temp.u(n)) ->> 'history_days')::int $$;
create or replace function pg_temp.month(n int) returns boolean language sql as $$
  select case when (app_private.raise_proof_parts(pg_temp.u(n)) ->> 'history')::boolean = app_private.papers_history_ok(pg_temp.u(n)) then app_private.papers_history_ok(pg_temp.u(n)) end $$;
create or replace function pg_temp.unseen(n int) returns jsonb language sql as $$ select extracted -> 'unseen' from public.income_documents where user_id = pg_temp.u(n) $$;
\if :{?before}
select pg_temp.check('before: the old photo made 401 days and a month', pg_temp.days(1) = 401 and pg_temp.month(1), pg_temp.days(1)::text);
select pg_temp.check('before: two weeks with a hole made a month', pg_temp.days(2) = 31 and pg_temp.month(2), pg_temp.days(2)::text);
\else
-- sign-up reads
select pg_temp.check('1 sign-up: the statement''s own count', pg_temp.days(1) = 7 and not pg_temp.month(1), pg_temp.days(1)::text);
select pg_temp.check('1 nothing else on the read changed', (select (intake_reads -> 'gcash') - 'shown_days'::text = '{"path": "t/intake-gcash-1.jpg", "status": "read", "readable": true, "statement": true, "period_days": 401, "history": {"span_days": 10}}'::jsonb
  and intake_reads -> 'bill' = '{"path": "b"}'::jsonb from public.pre_screenings where user_id = pg_temp.u(1)));
select pg_temp.check('6 a read that is not from the statement step is left as it was', pg_temp.days(6) = 30 and pg_temp.month(6)
  and (select intake_reads -> 'gcash' -> 'shown_days' is null from public.pre_screenings where user_id = pg_temp.u(6)), pg_temp.days(6)::text);
select pg_temp.check('a whole month stays a month', app_private.evidence_read_days('{"shown_days": 30, "period_days": 59, "history": {"span_days": 32}}') = 30);
select pg_temp.check('a broken count falls back', app_private.evidence_read_days('{"shown_days": "x", "period_days": 12}') = 12 and app_private.evidence_read_days(null) = 0);
-- papers
select pg_temp.check('2 a hole between two photos', pg_temp.unseen(2) = jsonb_build_array(jsonb_build_object('from', (current_date - 33)::text, 'to', (current_date - 10)::text))
  and pg_temp.days(2) = 7 and not pg_temp.month(2), pg_temp.unseen(2)::text || ' ' || pg_temp.days(2));
select pg_temp.check('3 one photo with a quiet stretch counts whole', pg_temp.unseen(3) is null and pg_temp.days(3) = 31 and pg_temp.month(3));
select pg_temp.check('4 a PDF in the send is left alone', pg_temp.unseen(4) is null and pg_temp.days(4) = 31 and pg_temp.month(4));
select pg_temp.check('5 the balance joins up: nothing missing', pg_temp.unseen(5) is null and pg_temp.days(5) = 31 and pg_temp.month(5));
select pg_temp.check('7 a small gap is a quiet account', pg_temp.unseen(7) is null and pg_temp.days(7) = 31 and pg_temp.month(7));
select pg_temp.check('8 a hole, but a month is still shown', jsonb_array_length(pg_temp.unseen(8)) = 1 and pg_temp.days(8) = 43 and pg_temp.month(8), pg_temp.unseen(8)::text || ' ' || pg_temp.days(8));
-- each account on its own, and only the days inside the window
select pg_temp.check('two accounts: the longest one shown counts', app_private.paper_span_days(
  '{"period_start": "2026-11-01", "period_end": "2026-11-10", "accounts": [{"period_start": "2026-10-01", "period_end": "2026-12-01", "unseen": [{"from": "2026-10-11", "to": "2026-11-20"}]}]}', now()) = 21);
select pg_temp.check('the window takes off only its own days', app_private.paper_days_in_window(jsonb_build_object('period_start', (current_date - 400)::text, 'period_end', current_date::text,
  'unseen', jsonb_build_array(jsonb_build_object('from', (current_date - 390)::text, 'to', (current_date - 10)::text))), now()) = 10);
select pg_temp.check('no start date: nothing', app_private.paper_span_days('{"period_end": "2026-11-10"}', now()) is null and app_private.paper_days_in_window('{"unseen": 3}', now()) is null);
select pg_temp.check('broken unseen never throws', app_private.paper_unseen_days('[1, null, {"from": "soon"}, {"from": "2026-11-05", "to": "2026-11-01"}]', '2026-11-01', '2026-11-30') = 0
  and app_private.paper_unseen_days('{}', '2026-11-01', '2026-11-30') = 0 and app_private.paper_unseen_days(null, null, null) = 0);
select pg_temp.check('the helpers are not callable from outside', not has_function_privilege('authenticated', 'app_private.paper_shown(jsonb)', 'execute')
  and not has_function_privilege('anon', 'app_private.paper_unseen_days(jsonb,date,date)', 'execute'));
\endif
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema app_private;
create table public.users (id uuid primary key, income_type text);
create table public.pre_screenings (id uuid primary key, user_id uuid, intake jsonb, draft_intake jsonb, intake_reads jsonb, payslip_month jsonb, created_at timestamptz default now());
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, status text default 'done', doc_type text default 'bank_statement', verdict text, decision text, files jsonb, extracted jsonb, metrics jsonb, created_at timestamptz default now());
create table public.borrower_statements (user_id uuid, context text default 'registration', pre_screening_id uuid, status text, days_covered int, submitted_at timestamptz default now());
create table public.borrower_evidence (user_id uuid, key text, value jsonb);
create function app_private.payslip_month_php(m jsonb) returns numeric language sql immutable as $$ select null::numeric $$;
create function app_private.paper_link_scans(p uuid) returns table (s_type text, s_extracted jsonb, s_created timestamptz) language sql stable as $$ select null::text, null::jsonb, null::timestamptz where false $$;
create function app_private.t_u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users (id) select app_private.t_u(n) from generate_series(1, 8) n;
-- 1: an old photo next to this week's, through the statement step; 6: a read from before that step
insert into public.pre_screenings (id, user_id, intake, intake_reads) values
  (app_private.t_u(101), app_private.t_u(1), '{"gcash": {"files": [{"path": "t/intake-gcash-1.jpg"}]}}', '{"bill": {"path": "b"}, "gcash": {"path": "t/intake-gcash-1.jpg", "status": "read", "readable": true, "statement": true, "period_days": 401, "history": {"span_days": 10}}}'),
  (app_private.t_u(106), app_private.t_u(6), '{"gcash": {"files": [{"path": "t/intake-gcash-6.jpg"}]}}', '{"gcash": {"path": "t/intake-gcash-6.jpg", "status": "read", "readable": true, "period_days": 30, "history": {"span_days": 9}}}');
insert into public.borrower_statements (user_id, pre_screening_id, status, days_covered) values (app_private.t_u(1), app_private.t_u(101), 'partial', 7);
-- One paper: files, then its rows as {days ago, page, amount, balance}; its period is first row to last.
create function app_private.t_paper(n int, p_files text[], variadic p_rows numeric[]) returns void language sql as $$
  insert into public.income_documents (user_id, files, extracted)
  select app_private.t_u(n), (select jsonb_agg(jsonb_build_object('path', f)) from unnest(p_files) f),
         jsonb_build_object('period_start', (current_date - max(ago)::int)::text, 'period_end', (current_date - min(ago)::int)::text,
           'transactions', jsonb_agg(jsonb_build_object('date', (current_date - ago::int)::text, 'page', pg, 'amount', amt, 'balance', nullif(bal, 0)) order by ago desc))
  from (select p_rows[i] as ago, p_rows[i + 1]::int as pg, p_rows[i + 2] as amt, p_rows[i + 3] as bal from generate_series(1, array_length(p_rows, 1), 4) i) r $$;
do $$ begin perform app_private.t_paper(2, '{a.jpg,b.jpg}', 35, 1, 100, 0, 34, 1, 100, 0, 9, 2, 100, 0, 5, 2, 100, 0); end $$;
do $$ begin perform app_private.t_paper(3, '{a.jpg}', 35, 1, 100, 0, 5, 1, 100, 0); end $$;
do $$ begin perform app_private.t_paper(4, '{a.pdf,b.jpg}', 35, 1, 100, 0, 5, 2, 100, 0); end $$;
do $$ begin perform app_private.t_paper(5, '{a.jpg,b.jpg}', 35, 1, 500, 1500, 5, 2, -200, 1300); end $$;
do $$ begin perform app_private.t_paper(7, '{a.jpg,b.jpg}', 35, 1, 100, 0, 20, 1, 100, 0, 13, 2, 100, 0, 5, 2, 100, 0); end $$;
do $$ begin perform app_private.t_paper(8, '{a.jpg,b.jpg}', 60, 1, 100, 0, 40, 1, 100, 0, 26, 2, 100, 0, 5, 2, 100, 0); end $$;
\endif

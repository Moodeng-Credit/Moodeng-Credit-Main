-- Behaviour tests for migration 20261216223000_photo_gambling_checks.sql.
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb photogambling
--   psql -d photogambling -f supabase/tests/photo_gambling_checks.test.sql                    -- part 1: stand-ins
--   psql -d photogambling -f supabase/migrations/20261216223000_photo_gambling_checks.sql
--   psql -d photogambling -f supabase/migrations/20261216223000_photo_gambling_checks.sql     -- again: safe twice
--   psql -d photogambling -v run_tests=1 -f supabase/tests/photo_gambling_checks.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, no names).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.facts(n int) returns jsonb language sql as $$
  select app_private.statement_facts(pg_temp.u(n))->0 $$;
create or replace function pg_temp.stmt(n int, p_files jsonb, p_names text[] default null) returns void language sql as $$
  insert into public.borrower_statements (user_id, status, files, bet_total_php, bet_names) values (pg_temp.u(n), 'complete', p_files, 0, p_names) $$;
create or replace function pg_temp.doc(n int, p_score int, p_flags jsonb, p_decision text default null, p_at timestamptz default now()) returns void language sql as $$
  insert into public.income_documents (user_id, status, verdict, risk, score, flags, decision, created_at)
  values (pg_temp.u(n), 'done', 'needs_review', 'orange', p_score, p_flags, p_decision, p_at) $$;

-- Statement facts
select pg_temp.stmt(1, '[{"path":"a.jpg","mime":"image/jpeg","gambling":{"ok":true}},{"path":"b.pdf","mime":"application/pdf"}]');
select pg_temp.check('checked photo: counted, nothing unchecked', pg_temp.facts(1)->>'gambling_photos' = '1' and not pg_temp.facts(1) ? 'gambling_unchecked', pg_temp.facts(1)::text);
select pg_temp.check('nothing found: no names, no maybe', not pg_temp.facts(1) ? 'bet_names' and not pg_temp.facts(1) ? 'gambling_ai', pg_temp.facts(1)::text);

select pg_temp.stmt(2, '[{"path":"a.jpg","mime":"image/jpeg","gambling":{"ok":false}},{"path":"b.jpg","mime":"image/jpeg"},{"path":"c.jpg","mime":"image/png","gambling":{"ok":true}}]');
select pg_temp.check('a failed read and an old photo without a mark are both unchecked', pg_temp.facts(2)->>'gambling_unchecked' = '2' and pg_temp.facts(2)->>'gambling_photos' = '3', pg_temp.facts(2)::text);

select pg_temp.stmt(3, '[{"path":"a.jpg","mime":"image/jpeg","gambling":{"ok":true,"names":["TestBetSite"],"ai":["Maybe Game"]}}]', array['TestBetSite']);
select pg_temp.check('listed name is a bet name, the AI-only one is a maybe', pg_temp.facts(3)->'bet_names' = '["TestBetSite"]' and pg_temp.facts(3)->'gambling_ai' = '["Maybe Game"]', pg_temp.facts(3)::text);

select pg_temp.stmt(4, '[{"path":"a.jpg","mime":"image/jpeg","problem":"wrong_doc"},{"path":"b.jpg","mime":"image/jpeg","problem":"unreadable","gambling":{"ok":false}},{"path":"c.pdf","mime":"application/pdf"}]');
select pg_temp.check('files that are not part of the history are not counted; a text PDF neither', not pg_temp.facts(4) ? 'gambling_photos' and not pg_temp.facts(4) ? 'gambling_unchecked', pg_temp.facts(4)::text);

select pg_temp.stmt(5, '[{"path":"a.pdf","mime":"application/pdf","gambling":{"ok":false}}]');
select pg_temp.check('a scanned PDF with a failed read counts', pg_temp.facts(5)->>'gambling_unchecked' = '1', pg_temp.facts(5)::text);
select pg_temp.stmt(6, null);
select pg_temp.check('no files at all', pg_temp.facts(6)->>'status' = 'complete' and not pg_temp.facts(6) ? 'gambling_photos', pg_temp.facts(6)::text);

-- Onboarding
select pg_temp.doc(10, 72, '[]');
select pg_temp.check('60+ without these flags passes, as before', app_private.journey_income_check(pg_temp.u(10)) = 'pass');
select pg_temp.doc(11, 72, null);
select pg_temp.check('60+ with no flags saved passes, as before', app_private.journey_income_check(pg_temp.u(11)) = 'pass');
select pg_temp.doc(12, 92, '[{"code":"short_history","severity":"orange"},{"code":"gambling_not_checked","severity":"orange"}]');
select pg_temp.check('photos not checked: waits for the team', app_private.journey_income_check(pg_temp.u(12)) = 'hold');
select pg_temp.doc(13, 92, '[{"code":"gambling_maybe","severity":"orange"}]');
select pg_temp.check('may be betting: waits for the team', app_private.journey_income_check(pg_temp.u(13)) = 'hold');
select pg_temp.doc(14, 92, '[{"code":"gambling_not_checked","severity":"orange"}]', 'approved');
select pg_temp.check('the team approved it: passes', app_private.journey_income_check(pg_temp.u(14)) = 'pass');
select pg_temp.doc(15, 92, '[{"code":"gambling_not_checked","severity":"orange"}]', null, now() - interval '1 day');
select pg_temp.doc(15, 40, '[]');
select pg_temp.check('an earlier unchecked send does not carry a later one', app_private.journey_income_check(pg_temp.u(15)) = 'hold');
select pg_temp.doc(16, 80, '[]', null, now() - interval '1 day');
select pg_temp.doc(16, 92, '[{"code":"gambling_not_checked","severity":"orange"}]');
select pg_temp.check('someone who passed already stays passed', app_private.journey_income_check(pg_temp.u(16)) = 'pass');
select pg_temp.check('borrowers cannot call either one', not has_function_privilege('authenticated', 'app_private.statement_facts(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.journey_income_check(uuid)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema app_private;
create table public.borrower_statements (
  id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now(), submitted_at timestamptz, context text, status text,
  source_app text, income_in_php numeric, days_covered int, bet_total_php numeric, bet_days int, bet_names text[], lender_out_php numeric,
  holder_match text, holder_said_mine boolean, unlock text, route text, problems text[], files jsonb);
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now(), status text, verdict text, risk text, score int,
  flags jsonb, decision text);
\endif

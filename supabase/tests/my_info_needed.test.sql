-- Behaviour tests for migration 20261216090000_my_info_needed.sql. THROWAWAY Postgres only (never production):
--   createdb infotest
--   psql -d infotest -f supabase/tests/my_info_needed.test.sql
-- Expected last line: "all passed". Everyone here is made up.
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, loan_access_status text);
create table public.loans (id serial, borrower_user_id uuid, loan_amount numeric, loan_status text, on_hold_reason text, funded_at timestamptz, created_at timestamptz default now());
create schema if not exists app_private;
create schema if not exists storage;
create table storage.objects (bucket_id text default 'proof-requests', name text, created_at timestamptz default now());
create table public.calls (k text, id uuid);
create or replace function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_key, p_id) $$;
create table public.messenger_attachments (user_id uuid, sent_at timestamptz, created_at timestamptz, kind text, skipped text);
create table public.borrower_statements (user_id uuid, submitted_at timestamptz, context text);
create table public.proof_requests (id uuid default gen_random_uuid(), files jsonb not null default '[]', user_id uuid, token text, status text default 'open', items jsonb, review text, review_note text, sent_at timestamptz, opened_at timestamptz, created_at timestamptz default now(), expires_at timestamptz default now() + interval '1 day', submitted_at timestamptz, submit_count int default 1, ai_read jsonb);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, files jsonb, decision text, verdict text, resend_reason text, password_tries int default 0, status text default 'done', doc_type text, extracted jsonb, created_at timestamptz default now());
create table public.locked_pdfs (path text, opened_at timestamptz, bucket text default 'income-docs', source_id uuid, tries int default 0, found_at timestamptz default now(), user_id uuid, opened_how text);
create table public.document_scans (user_id uuid, paths text[], doc_type text, extracted jsonb, created_at timestamptz default now());
\i supabase/migrations/20261216090000_my_info_needed.sql
\i supabase/migrations/20261216090000_my_info_needed.sql
\i supabase/migrations/20261216091000_proof_link_pdf_locked.sql
\i supabase/migrations/20261216091000_proof_link_pdf_locked.sql
\i supabase/migrations/20261216092000_info_needed_fixes.sql
\i supabase/migrations/20261216092000_info_needed_fixes.sql
\i supabase/migrations/20261216093000_proof_link_pdf_password.sql
\i supabase/migrations/20261216093000_proof_link_pdf_password.sql
\i supabase/migrations/20261216094000_proof_link_pdf_fixes.sql
\i supabase/migrations/20261216094000_proof_link_pdf_fixes.sql
\i supabase/migrations/20261227130000_locked_pdf_box_stays.sql
\i supabase/migrations/20261227130000_locked_pdf_box_stays.sql
\i supabase/migrations/20261227160000_locked_pdf_box_needs_dates.sql
\i supabase/migrations/20261227160000_locked_pdf_box_needs_dates.sql
insert into users values ('00000000-0000-4000-8000-000000000001','approved'),('00000000-0000-4000-8000-000000000002','rejected'),('00000000-0000-4000-8000-000000000003','approved');
insert into loans (borrower_user_id, loan_amount, loan_status, on_hold_reason) select id, 40, 'Requested', 'awaiting_proof' from users where id::text not like '%3';
insert into proof_requests (user_id, token, items) select id, 'tok'||right(id::text,1), '[{"id":"work","label":"Your latest payslip","hint":"or a COE"}]' from users where id::text not like '%3';
insert into income_documents (user_id, files, verdict, resend_reason) select id, '[{"path":"a","name":"bank.pdf"},{"path":"b","name":"ok.jpg"}]', 'resend', 'password_protected' from users where id::text not like '%3';
insert into locked_pdfs values ('a', null);
create function pg_temp.ok(what text, good boolean) returns void language plpgsql as $$ begin if good is not true then raise exception 'FAILED: %', what; end if; end $$;
set t.uid = '00000000-0000-4000-8000-000000000001';
select pg_temp.ok('both', my_info_needed()->>'token'='tok1' and (my_info_needed()->>'amount')::numeric=40 and my_info_needed()->'items'->0->>'label'='Your latest payslip' and my_info_needed()->'locked'->'files'='["bank.pdf"]');
select pg_temp.ok('link is not marked opened', not exists(select 1 from proof_requests where opened_at is not null));
set t.uid = '00000000-0000-4000-8000-000000000002';
select pg_temp.ok('turned down: asked nothing', my_info_needed() = '{"amount":null,"token":null,"items":[],"locked":null,"locked_link":null}');
set t.uid = '00000000-0000-4000-8000-000000000003';
select pg_temp.ok('someone else: nothing', my_info_needed() = '{"amount":null,"token":null,"items":[],"locked":null,"locked_link":null}');
set t.uid = '';
select pg_temp.ok('signed out: nothing', my_info_needed() = '{"amount":null,"token":null,"items":[],"locked":null,"locked_link":null}');
select pg_temp.ok('anon may not call it', not has_function_privilege('anon','public.my_info_needed()','execute') and has_function_privilege('authenticated','public.my_info_needed()','execute'));
set t.uid = '00000000-0000-4000-8000-000000000001';
select pg_temp.ok('link page: locked for hers, not for someone turned down or a made-up link', proof_link_pdf_locked('tok1') and not proof_link_pdf_locked('tok2') and not proof_link_pdf_locked('nope'));
update income_documents set password_tries = 5;
select pg_temp.ok('link page: no tries left, still locked', proof_link_pdf_locked('tok1'));
select pg_temp.ok('no tries left: still asked, as screenshots', my_info_needed()->'locked'->>'tries_left' = '0');
update income_documents set password_tries = 0, verdict = null, resend_reason = null;
select pg_temp.ok('opened: no box', my_info_needed()->'locked' = 'null');
update proof_requests set review = 'ask_again', review_note = 'A clearer payslip';
select pg_temp.ok('asked again: only what the team wrote', jsonb_array_length(my_info_needed()->'items') = 1 and my_info_needed()->'items'->0->>'hint' = 'A clearer payslip');
update proof_requests set status = 'submitted';
select pg_temp.ok('sent: no items, request still waits', my_info_needed()->'items' = '[]' and my_info_needed()->>'amount' = '40');
-- A locked PDF sent through the link (tokens here are short; the page's own check wants 20+).
update proof_requests set token = repeat('a', 31)||right(token, 1), files = '[{"item":"work","path":"x/p.pdf","name":"secret-name.pdf"}]';
insert into locked_pdfs (path, bucket, source_id) select 'x/p.pdf', 'proof-requests', id from proof_requests;
select pg_temp.ok('link pdf: named by what was asked, never the file name', my_info_needed()->'locked_link' = jsonb_build_object('token', repeat('a', 31)||'1', 'files', '["Your latest payslip"]'::jsonb, 'tries_left', 10));
select pg_temp.ok('the page: same, not for someone turned down, a short or unknown token', proof_link_locked(repeat('a', 31)||'1')->>'tries_left' = '10' and proof_link_locked(repeat('a', 31)||'2') is null and proof_link_locked('a') is null and proof_link_locked(repeat('b', 32)) is null and proof_link_locked(null) is null);
select pg_temp.ok('who may ask', has_function_privilege('anon','public.proof_link_locked(text)','execute') and not has_function_privilege('anon','app_private.link_pdf_waits(uuid)','execute') and not has_function_privilege('anon','public.my_info_needed()','execute'));
update locked_pdfs set tries = 12;
select pg_temp.ok('no tries left', my_info_needed()->'locked_link'->>'tries_left' = '0');
insert into income_documents (user_id, verdict, doc_type, created_at) values ('00000000-0000-4000-8000-000000000001', 'looks_good', 'bank_statement', now() + interval '1 minute');
select pg_temp.ok('bank screenshots do not answer a payslip', my_info_needed()->'locked_link' <> 'null');
insert into income_documents (user_id, verdict, doc_type, created_at) values ('00000000-0000-4000-8000-000000000001', 'looks_good', 'payslip', now() + interval '2 minutes');
select pg_temp.ok('a readable payslip does', my_info_needed()->'locked_link' = 'null');
delete from income_documents where doc_type is not null;
update proof_requests set status = 'reviewed';
select pg_temp.ok('team closed it: not asked', my_info_needed()->'locked_link' = 'null');
update proof_requests set status = 'submitted'; update locked_pdfs set opened_at = now();
select pg_temp.ok('opened: not asked', my_info_needed()->'locked_link' = 'null');
-- 20261216094000: screenshots through the link itself, files still being looked at, and the proof guard.
create function pg_temp.fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.tok() returns text language sql as $$ select repeat('a', 31)||'1' $$;
update locked_pdfs set opened_at = null, tries = 12, found_at = now() - interval '1 hour' where bucket = 'proof-requests';
insert into storage.objects (name, created_at) values ('x/p.pdf', now() - interval '1 hour'), (pg_temp.tok()||'/shots/1.jpg', now());
select pg_temp.ok('sent link lets uploads in only while a PDF waits', app_private.proof_request_open(pg_temp.tok()) and not app_private.proof_request_open(repeat('a', 31)||'2'));
select pg_temp.ok('shots: bad path, missing upload, someone turned down', pg_temp.fails('select add_proof_files(pg_temp.tok(), ''[{"path":"zz/1.jpg"}]'')') and pg_temp.fails('select add_proof_files(pg_temp.tok(), ''[]'')') and pg_temp.fails($q$select add_proof_files(pg_temp.tok(), jsonb_build_array(jsonb_build_object('path', pg_temp.tok()||'/shots/none.jpg')))$q$) and pg_temp.fails($q$select add_proof_files(repeat('a', 31)||'2', '[{"path":"a"}]')$q$));
update proof_requests set status = 'open', review = 'ask_again' where token = pg_temp.tok();
delete from calls;
select add_proof_files(pg_temp.tok(), jsonb_build_array(jsonb_build_object('path', pg_temp.tok()||'/shots/1.jpg', 'name', 'p1.jpg', 'mime', 'image/jpeg', 'size', 5)));
select pg_temp.ok('shots: added to the payslip, sent, the team pinged, not asked any more', (select status = 'submitted' and submit_count = 2 and jsonb_array_length(files) = 2 and files->1->>'item' = 'work' from proof_requests where token = pg_temp.tok()) and (select count(*) from calls where k = 'proof_request') = 1 and proof_link_locked(pg_temp.tok()) is null and my_info_needed()->'locked_link' = 'null');
select pg_temp.ok('then closed', not app_private.proof_request_open(pg_temp.tok()) and pg_temp.fails($q$select add_proof_files(pg_temp.tok(), jsonb_build_array(jsonb_build_object('path', pg_temp.tok()||'/shots/1.jpg')))$q$));
-- A fresh PDF: checking until it was looked at.
update locked_pdfs set opened_at = now() where path = 'x/p.pdf';
update proof_requests set submitted_at = now(), files = '[{"item":"work","path":"new.pdf","mime":"application/pdf"}]' where token = pg_temp.tok();
select pg_temp.ok('checking', proof_link_locked(pg_temp.tok()) = '{"checking": true}');
update proof_requests set ai_read = jsonb_build_object('at', to_char(now() + interval '1 second', 'YYYY-MM-DD"T"HH24:MI:SSOF')) where token = pg_temp.tok();
select pg_temp.ok('read: done checking', proof_link_locked(pg_temp.tok()) is null);
update proof_requests set ai_read = null, submitted_at = now() - interval '3 minutes' where token = pg_temp.tok();
select pg_temp.ok('never for long', proof_link_locked(pg_temp.tok()) is null);
-- An expired open link asks nothing.
update locked_pdfs set opened_at = null where path = 'x/p.pdf';
update proof_requests set status = 'open', expires_at = now() - interval '1 minute', files = '[{"item":"work","path":"x/p.pdf"}]' where token = pg_temp.tok();
select pg_temp.ok('expired: not asked', proof_link_locked(pg_temp.tok()) is null);
select pg_temp.ok('guard: nothing arrived', not app_private.proof_sent_elsewhere('00000000-0000-4000-8000-000000000003', now() - interval '1 day'));
insert into locked_pdfs (path, bucket, user_id, opened_at, opened_how) values ('g.pdf', 'proof-requests', '00000000-0000-4000-8000-000000000003', now(), 'typed');
select pg_temp.ok('guard: the password counts as an answer', app_private.proof_sent_elsewhere('00000000-0000-4000-8000-000000000003', now() - interval '1 day') and not app_private.proof_sent_elsewhere('00000000-0000-4000-8000-000000000003', now() + interval '1 day'));
-- 20261227130000: one month was asked for. A locked PDF keeps its box until later histories span a month.
delete from income_documents; delete from storage.objects;
update locked_pdfs set opened_at = null, tries = 0, found_at = now() - interval '1 hour' where path = 'x/p.pdf';
update proof_requests set status = 'submitted', items = '[{"id":"papers_history","label":"One month of GCash or bank history"}]', files = '[{"item":"papers_history","path":"x/p.pdf"}]' where token = pg_temp.tok();
create function pg_temp.hist(a text, b text) returns void language sql as $$
  insert into income_documents (user_id, verdict, doc_type, extracted) values ('00000000-0000-4000-8000-000000000001', 'needs_review', 'bank_statement', jsonb_build_object('period_start', a, 'period_end', b)) $$;
select pg_temp.ok('month: the box is there', proof_link_locked(pg_temp.tok())->>'tries_left' = '10');
select pg_temp.hist('2026-12-10', '2026-12-17');
select pg_temp.ok('month: 8 days of screenshots do not replace the PDF', proof_link_locked(pg_temp.tok())->>'tries_left' = '10');
select pg_temp.hist('2026-11-18', '2026-12-09');
select pg_temp.ok('month: together they span one, so they do', proof_link_locked(pg_temp.tok()) is null);
delete from income_documents; select pg_temp.hist('2026-02-01', '2026-02-28');
select pg_temp.ok('month: all of February is a month', proof_link_locked(pg_temp.tok()) is null);
delete from income_documents; select pg_temp.hist('2026-13-45', null);
select pg_temp.ok('month: a date nobody can read is for a person to look at, and never an error', proof_link_locked(pg_temp.tok()) is null);
delete from income_documents; select pg_temp.hist('2026-12-10', '2026-12-17');
update proof_requests set items = '[{"id":"wallet","label":"GCash or Maya history"}]', files = '[{"item":"wallet","path":"x/p.pdf"}]' where token = pg_temp.tok();
select pg_temp.ok('the call sheet''s history ask: the same', proof_link_locked(pg_temp.tok())->>'tries_left' = '10');
update proof_requests set items = '[{"id":"q1","label":"Your GCash history"}]', files = '[{"item":"q1","path":"x/p.pdf"}]' where token = pg_temp.tok();
select pg_temp.ok('another ask: any later history replaces it, as before', proof_link_locked(pg_temp.tok()) is null);
-- 20261227160000: later files under the same question are looked at too, and asks written by hand that name a first day.
select pg_temp.ok('days: from the day the ask names, with 3 to spare', app_private.ask_history_days('q1', 'Your GCash history, Nov 27 to today', '2026-12-27 04:00+00') = 27 and app_private.ask_history_days('q1', 'The account your pay goes into, Dec 5 to today', '2026-12-27 04:00+00') = 19 and app_private.ask_history_days('papers_history', 'Your GoTyme history, December 20 to today', '2026-12-27 04:00+00') = 4);
select pg_temp.ok('days: last year''s December, seen in January', app_private.ask_history_days('q1', 'Your Maya history, Dec 20 to today', '2027-01-08 04:00+00') = 16);
select pg_temp.ok('days: today is the day in Manila', app_private.ask_history_days('q1', 'Your Maya history, Dec 7 to today', '2026-12-26 17:00+00') = 17);
select pg_temp.ok('days: the fixed asks want a month', app_private.ask_history_days('papers_history', 'One month of GCash or bank history', now()) = 27 and app_private.ask_history_days('wallet', 'GCash or Maya history', now()) = 27);
select pg_temp.ok('days: none named, not a history, a day that does not exist', app_private.ask_history_days('q1', 'Your Metrobank history', now()) is null and app_private.ask_history_days('work', 'Your payslips, Nov 1 to today', now()) is null and app_private.ask_history_days('q1', 'Your GCash history, Feb 31 to today', now()) is null and app_private.ask_history_days(null, null, now()) is null);
select pg_temp.ok('days: nobody outside may ask', not has_function_privilege('anon', 'app_private.ask_history_days(text,text,timestamptz)', 'execute') and not has_function_privilege('anon', 'app_private.link_pdf_waits(uuid)', 'execute'));
-- A made-up copy of the real case: a locked PDF, then screenshots under the same question.
delete from income_documents; delete from document_scans; delete from storage.objects;
update locked_pdfs set opened_at = null, tries = 0, found_at = now() - interval '1 hour' where path = 'x/p.pdf';
create function pg_temp.shot(n text, a text, b text) returns void language sql as $$
  insert into storage.objects (name) values ('x/' || n);
  update proof_requests set files = files || jsonb_build_array(jsonb_build_object('item', files->0->>'item', 'path', 'x/' || n)) where token = pg_temp.tok();
  insert into document_scans (user_id, paths, doc_type, extracted) select '00000000-0000-4000-8000-000000000001', array['x/' || n], 'gcash_history', jsonb_build_object('period_start', a, 'period_end', b) where a <> 'not read' $$;
create function pg_temp.asks(i text, l text) returns void language sql as $$
  update proof_requests set items = jsonb_build_array(jsonb_build_object('id', i, 'label', l)), files = jsonb_build_array(jsonb_build_object('item', i, 'path', 'x/p.pdf')) where token = pg_temp.tok();
  delete from storage.objects; delete from document_scans; delete from income_documents $$;
create function pg_temp.day(back int) returns text language sql as $$ select to_char((now() at time zone 'Asia/Manila')::date - back, 'YYYY-MM-DD') $$;
create function pg_temp.since(back int) returns text language sql as $$ select to_char((now() at time zone 'Asia/Manila')::date - back, 'FMMon FMDD') || ' to today' $$;
create function pg_temp.box() returns boolean language sql as $$ select coalesce(proof_link_locked(pg_temp.tok())->>'tries_left' = '10', false) $$;
select pg_temp.asks('p_gcash', 'Your GCash history, ' || pg_temp.since(30));
select pg_temp.ok('by hand: the box is there', pg_temp.box());
select pg_temp.shot('1.jpg', pg_temp.day(30), pg_temp.day(29));
select pg_temp.ok('by hand: two days of screenshots leave the box', pg_temp.box() and my_info_needed()->'locked_link'->>'tries_left' = '10' and app_private.proof_request_open(pg_temp.tok()));
select pg_temp.shot('2.jpg', 'not read', null);
select pg_temp.ok('by hand: a screenshot not read yet: no box while we look', not pg_temp.box());
insert into document_scans (user_id, paths, extracted) values ('00000000-0000-4000-8000-000000000001', array['x/2.jpg'], jsonb_build_object('period_start', pg_temp.day(28), 'period_end', pg_temp.day(12)));
select pg_temp.ok('by hand: read, and still short: the box is back', pg_temp.box());
select pg_temp.shot('3.jpg', pg_temp.day(12), pg_temp.day(0));
select pg_temp.ok('by hand: together they are all the days: no box', not pg_temp.box());
select pg_temp.asks('p_gcash', 'Your GCash history, ' || pg_temp.since(30)); select pg_temp.shot('1.jpg', pg_temp.day(30), pg_temp.day(14));
insert into income_documents (user_id, verdict, doc_type, extracted) values ('00000000-0000-4000-8000-000000000001', 'looks_good', 'gcash_history', jsonb_build_object('period_start', pg_temp.day(15), 'period_end', pg_temp.day(1)));
select pg_temp.ok('by hand: half on the link and half on Documents are counted together', not pg_temp.box());
select pg_temp.asks('p_gcash', 'Your GCash history, ' || pg_temp.since(10)); select pg_temp.shot('1.jpg', pg_temp.day(9), pg_temp.day(1));
select pg_temp.ok('by hand: a short ask needs only its own days', not pg_temp.box());
select pg_temp.asks('papers_history', 'One month of GCash or bank history'); select pg_temp.shot('1.jpg', pg_temp.day(30), pg_temp.day(22));
select pg_temp.ok('one month: 8 days under the same question leave the box', pg_temp.box());
select pg_temp.shot('2.jpg', pg_temp.day(22), pg_temp.day(1));
select pg_temp.ok('one month: a month does not', not pg_temp.box());
select pg_temp.asks('wallet', 'GCash or Maya history'); select pg_temp.shot('1.jpg', null, null);
select pg_temp.ok('dates nobody can read: a person looks', not pg_temp.box());
select pg_temp.asks('q1', 'Your Metrobank history'); select pg_temp.shot('1.jpg', pg_temp.day(3), pg_temp.day(1));
select pg_temp.ok('no days named: any later file replaces it, as before', not pg_temp.box());
select pg_temp.asks('work', 'Your latest payslip'); select pg_temp.shot('1.jpg', pg_temp.day(20), pg_temp.day(6));
select pg_temp.ok('a payslip: the same', not pg_temp.box());
select 'all passed';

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
create table public.proof_requests (id uuid default gen_random_uuid(), files jsonb not null default '[]', user_id uuid, token text, status text default 'open', items jsonb, review text, review_note text, sent_at timestamptz, opened_at timestamptz, created_at timestamptz default now(), expires_at timestamptz default now() + interval '1 day');
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, files jsonb, decision text, verdict text, resend_reason text, password_tries int default 0, status text default 'done', doc_type text, created_at timestamptz default now());
create table public.locked_pdfs (path text, opened_at timestamptz, bucket text default 'income-docs', source_id uuid, tries int default 0, found_at timestamptz default now());
\i supabase/migrations/20261216090000_my_info_needed.sql
\i supabase/migrations/20261216090000_my_info_needed.sql
\i supabase/migrations/20261216091000_proof_link_pdf_locked.sql
\i supabase/migrations/20261216091000_proof_link_pdf_locked.sql
\i supabase/migrations/20261216092000_info_needed_fixes.sql
\i supabase/migrations/20261216092000_info_needed_fixes.sql
\i supabase/migrations/20261216093000_proof_link_pdf_password.sql
\i supabase/migrations/20261216093000_proof_link_pdf_password.sql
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
select 'all passed';

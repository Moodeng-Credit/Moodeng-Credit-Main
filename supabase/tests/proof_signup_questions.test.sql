-- Checks for 20261217190000_proof_and_signup_questions (run by proof_signup_questions.sh). Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null')) $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.as_user(p int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when p is null then '' else '00000000-0000-0000-0000-' || lpad(p::text, 12, '0') end, false) $$;
\set tok '''tok-aaaaaaaaaaaaaaaaaaaaaaaa'''
create or replace function pg_temp.open_ids() returns text language sql as $$
  select string_agg(q->>'id', ',') from jsonb_array_elements(public.proof_link_questions('tok-aaaaaaaaaaaaaaaaaaaaaaaa')->'ask'->'open') q $$;
create or replace function pg_temp.reading() returns text language sql as $$ select public.proof_link_questions('tok-aaaaaaaaaaaaaaaaaaaaaaaa')->>'reading' $$;

select pg_temp.check('just sent, not read yet: keep looking', pg_temp.reading(), 'true');
select pg_temp.check('just sent: nothing asked', pg_temp.open_ids(), null);
select pg_temp.check('nothing asked: no upload', app_private.proof_request_open(:tok)::text, 'false');
select pg_temp.check('nothing asked: no answer taken', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q1', 'x')$$), 'nothing asked');

update public.proof_requests set ai_ask = '{"for": 1, "at": "2026-12-17T05:00:00Z", "list": [], "answers": []}';
select pg_temp.check('read, nothing to ask: stop looking', pg_temp.reading(), 'false');
select pg_temp.check('an empty list asks nothing', pg_temp.open_ids(), null);

update public.proof_requests set ai_ask = '{"for": 1, "at": "2026-12-17T05:00:00Z", "answers": [], "list": [
  {"id": "q1", "team": "t", "en": "Can you send the first payslip of November?", "local": "Paki-send ang unang payslip ng November?", "kind": "file", "item": "papers_payslips"},
  {"id": "q2", "team": "t", "en": "Who is Maria Cruz?", "local": null, "kind": "text", "item": null}]}';
select pg_temp.check('two questions', pg_temp.open_ids(), 'q1,q2');
select pg_temp.check('only the question words leave the server',
  (select string_agg(distinct k, ',' order by k) from jsonb_array_elements(public.proof_link_questions(:tok)->'ask'->'open') q, jsonb_object_keys(q) k), 'id,kind,q');
select pg_temp.check('English by default', public.proof_link_questions(:tok)->'ask'->'open'->0->>'q', 'Can you send the first payslip of November?');
update public.users set preferred_locale = 'fil' where id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('their language', public.proof_link_questions(:tok)->'ask'->'open'->0->>'q', 'Paki-send ang unang payslip ng November?');
select pg_temp.check('a wrong token: nothing', public.proof_link_questions('tok-bbbbbbbbbbbbbbbbbbbbbbbb')::text, null);
select pg_temp.check('a file question takes files', app_private.proof_request_open(:tok)::text, 'true');

select pg_temp.as_user(1);
select pg_temp.check('home screen asks it', (public.my_paper_questions()->>'link') || jsonb_array_length(public.my_paper_questions()->'open'), 'tok-aaaaaaaaaaaaaaaaaaaaaaaa2');
select pg_temp.as_user(2);
select pg_temp.check('not somebody else''s home screen', public.my_paper_questions()::text, null);
select pg_temp.as_user(1);
insert into public.loans values ('00000000-0000-0000-0000-000000000001', 'Lent', 'Unpaid');
select pg_temp.check('a loan is out: the home screen is for repaying', public.my_paper_questions()::text, null);
select pg_temp.check('the link still asks', pg_temp.open_ids(), 'q1,q2');
delete from public.loans;
update public.users set loan_access_status = 'rejected' where id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('turned down: asked nothing', coalesce(pg_temp.open_ids(), '-') || coalesce(public.my_paper_questions()::text, '-') || pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q2', 'x')$$), '--nothing asked');
update public.users set loan_access_status = 'approved' where id = '00000000-0000-0000-0000-000000000001';
insert into app_private.fake_income_ask values ('{"doc": "d1", "open": [{"id": "q1"}]}');
select pg_temp.check('a paper''s own questions come first', public.my_paper_questions()->>'doc', 'd1');
delete from app_private.fake_income_ask;

select pg_temp.check('an unknown question', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q9', 'x')$$), 'unknown question');
select pg_temp.check('an empty answer', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q2', '  ')$$), 'no answer');
select pg_temp.check('files on a words question', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q2', null, '[{"path": "tok-aaaaaaaaaaaaaaaaaaaaaaaa/answers/n1.jpg"}]')$$), 'words only');
select pg_temp.check('a file that was never uploaded', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q1', null, '[{"path": "tok-aaaaaaaaaaaaaaaaaaaaaaaa/answers/no.jpg"}]')$$), 'file not found');
select pg_temp.check('a file of another link', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q1', null, '[{"path": "tok-cccccccccccccccccccccccc/x.jpg"}]')$$), 'file not found');
select pg_temp.check('a file sent before does not answer it', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q1', null, '[{"path": "tok-aaaaaaaaaaaaaaaaaaaaaaaa/papers_payslips/a.jpg"}]')$$), 'file not found');
select pg_temp.check('wrong tries saved nothing', (select (ai_ask->'answers')::text || jsonb_array_length(files) from public.proof_requests), '[]1');

select pg_temp.check('files answer it: one left', public.answer_proof_question(:tok, 'q1', null, '[{"path": "tok-aaaaaaaaaaaaaaaaaaaaaaaa/answers/n1.jpg", "name": "n1.jpg", "mime": "image/jpeg", "size": 9}]')::text, '1');
select pg_temp.check('the file is under the paper it is about', (select files->1->>'item' || (files->1->>'ask') from public.proof_requests), 'papers_payslipsq1');
select pg_temp.check('no read before the last answer', (select count(*)::text from app_private.calls), '0');
select pg_temp.check('tapped twice: nothing added', public.answer_proof_question(:tok, 'q1', 'again')::text || (select jsonb_array_length(ai_ask->'answers') from public.proof_requests), '11');
select pg_temp.check('only words left: no more uploads', app_private.proof_request_open(:tok)::text, 'false');
select pg_temp.check('the last answer', public.answer_proof_question(:tok, 'q2', '  My mother  ')::text, '0');
select pg_temp.check('one fresh read', (select string_agg(key, ',') from app_private.calls), 'proof_answers');
select pg_temp.check('answer kept as they wrote it', (select ai_ask->'answers'->1->>'a' from public.proof_requests), 'My mother');
select pg_temp.check('the link, its send date and its review are untouched', (select status || submit_count || (submitted_at < now())::text || coalesce(review, '-') from public.proof_requests), 'submitted1true-');
select pg_temp.check('answered: nothing open', pg_temp.open_ids(), null);
select pg_temp.check('answered: a second answer refused', pg_temp.err($$select public.answer_proof_question('tok-aaaaaaaaaaaaaaaaaaaaaaaa', 'q2', 'x')$$), 'nothing asked');

update public.proof_requests set ai_ask = ai_ask || '{"answers": []}', submit_count = 2, submitted_at = now();
select pg_temp.check('sent again: the old questions are gone, the new read is on its way', coalesce(pg_temp.open_ids(), '-') || pg_temp.reading(), '-true');
update public.proof_requests set submitted_at = now() - interval '7 minutes';
select pg_temp.check('a read that never came: stop looking', pg_temp.reading(), 'false');
update public.proof_requests set submit_count = 1, status = 'reviewed';
select pg_temp.check('the team decided: asked nothing', pg_temp.open_ids(), null);
update public.proof_requests set status = 'submitted', submitted_at = now() - interval '15 days';
select pg_temp.check('two weeks old: asked nothing', pg_temp.open_ids(), null);

select pg_temp.check('rights', has_function_privilege('anon', 'public.proof_link_questions(text)', 'execute')::text
  || has_function_privilege('anon', 'public.answer_proof_question(text,text,text,jsonb)', 'execute')::text
  || has_function_privilege('anon', 'public.my_paper_questions()', 'execute')::text
  || has_function_privilege('authenticated', 'public.my_paper_questions()', 'execute')::text
  || has_function_privilege('authenticated', 'app_private.my_income_doc_questions()', 'execute')::text
  || has_function_privilege('anon', 'app_private.proof_ask(uuid)', 'execute')::text, 'truetruefalsetruefalsefalse');

-- Sign-up: the questions' own switch, with evidence_signup off.
select pg_temp.check('sign-up switch starts off', (select value from public.telegram_bot_settings where key = 'signup_paper_questions'), 'off');
select pg_temp.check('off: refused', public.evidence_signup_answer('proof:s0', 'family')->>'reason', 'off');
update public.telegram_bot_settings set value = 'on' where key = 'signup_paper_questions';
select pg_temp.check('on: saved', public.evidence_signup_answer('proof:s0', 'family')->>'ok', 'true');
select pg_temp.check('the other sign-up cards stay off', public.evidence_switches()->>'evidence_signup', 'false');
select pg_temp.check('and their saves too', public.evidence_signup_save('pay_lands:where', '{"where": "gcash"}')->>'reason', 'off');
delete from public.borrower_evidence;
update public.telegram_bot_settings set value = 'off' where key = 'signup_paper_questions';

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
alter table public.users add column loan_access_status text, add column preferred_locale text;
create table public.loans (borrower_user_id uuid, loan_status text, repayment_status text);
create schema if not exists storage;
create table storage.objects (bucket_id text, name text);
insert into storage.objects values ('proof-requests', 'tok-aaaaaaaaaaaaaaaaaaaaaaaa/papers_payslips/a.jpg'), ('proof-requests', 'tok-aaaaaaaaaaaaaaaaaaaaaaaa/answers/n1.jpg'), ('proof-requests', 'tok-cccccccccccccccccccccccc/x.jpg');
create table public.proof_requests (id uuid primary key default gen_random_uuid(), token text, user_id uuid, items jsonb, files jsonb, status text, submit_count int, submitted_at timestamptz, expires_at timestamptz, review text);
insert into public.proof_requests (token, user_id, items, files, status, submit_count, submitted_at, expires_at) values ('tok-aaaaaaaaaaaaaaaaaaaaaaaa', '00000000-0000-0000-0000-000000000001',
  '[{"id": "papers_history", "kind": "proof", "label": "History"}, {"id": "papers_payslips", "kind": "proof", "label": "Payslips"}]',
  '[{"item": "papers_payslips", "path": "tok-aaaaaaaaaaaaaaaaaaaaaaaa/papers_payslips/a.jpg"}]', 'submitted', 1, now() - interval '1 minute', now() + interval '9 days');
create table app_private.calls (key text, id uuid);
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into app_private.calls values (p_key, p_id) $$;
create function app_private.link_pdf_waits(p uuid) returns jsonb language sql stable as $$ select null::jsonb $$;
create table app_private.fake_income_ask (ask jsonb);
create function public.my_paper_questions() returns jsonb language sql stable security definer as $$ select ask from app_private.fake_income_ask limit 1 $$;
create function public.income_doc_question_text(p_question jsonb, p_locale text, p_market text) returns text language sql immutable as $$
  select coalesce(case when p_locale = 'en' then null when p_market = 'ID' or p_locale = 'fil' then nullif(trim(p_question->>'local'), '') end, p_question->>'en') $$;
\endif

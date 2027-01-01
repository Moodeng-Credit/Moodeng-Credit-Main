-- Everything they sent, in one list (20270102000000). Everybody is made up. Run by my_sent_papers.sh.
\set ana '''00000000-0000-4000-8000-00000000000a'''
\set ben '''00000000-0000-4000-8000-00000000000b'''
\set cat '''00000000-0000-4000-8000-00000000000c'''
create function pg_temp.is(p_what text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$ begin
  if p_got is distinct from p_want then raise exception 'FAILED: % is %, not %', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
-- One line of somebody's list as text: "what state days to".
create function pg_temp.lines(p_user uuid) returns text[] language sql as $$
  select coalesce(array_agg(concat_ws(' ', x ->> 'door', x ->> 'what', x ->> 'files', x ->> 'state', x ->> 'reason', x ->> 'to',
           (select string_agg((d ->> 'from') || '..' || (d ->> 'to'), ',') from jsonb_array_elements(x -> 'days') d)) order by o), '{}')
    from jsonb_array_elements(app_private.sent_papers(p_user)) with ordinality t(x, o) $$;
insert into public.users (id, user_role, loan_access_status) values (:ana, 'borrower', 'approved'), (:ben, 'borrower', 'none'), (:cat, 'borrower', 'rejected');

-- Ana sent papers on every door. Newest first below.
insert into public.income_documents (user_id, files, note, doc_type, extracted, verdict, resend_reason, status, created_at) values
  (:ana, '[{"path":"a1"}]', 'Sent on Messenger', 'other', '{"unreadable_reason":"Selfie of a person"}', 'resend', 'not_financial', 'failed', '2030-01-10'),
  (:ana, '[{"path":"a2"}]', 'I have a job · Payslip', null, null, null, null, 'processing', '2030-01-09'),
  (:ana, '[{"path":"a3"}]', 'Sent on the website link', null, null, 'resend', 'password_protected', 'failed', '2030-01-08');
insert into public.income_documents (id, user_id, files, doc_type, extracted, verdict, created_at) values
  ('00000000-0000-4000-8000-0000000000d1', :ana, '[{"path":"a4"},{"path":"a5"}]', 'gcash_history',
   '{"period_start":"2030-01-01","period_end":"2030-01-07","holder_name":"Somebody Else","accounts":[{"period_start":"2029-12-10","period_end":"2029-12-31"},{"period_start":"2029-11-01","period_end":"2029-11-15"}]}', 'looks_good', '2030-01-07');
insert into public.paper_sends values ('00000000-0000-4000-8000-0000000000d1', :ana, 'papers_history', '2030-01-07');
insert into public.proof_requests (user_id, token, items, files, created_by, created_at, submitted_at) values
  (:ana, 'tok', '[{"id":"papers_payslips","label":"Payslips"},{"id":"papers_bill","label":"A bill"}]', '[{"item":"papers_payslips","path":"l1"},{"item":"papers_payslips","path":"l2"},{"item":"papers_bill","path":"l3"},{"item":"papers_bill","path":"l4"}]', 'Papers rule', '2030-01-05', '2030-01-06'),
  (:ana, 'mail', '[{"id":"papers_history"}]', '[{"item":"papers_history","path":"m1"}]', 'Email', '2030-01-04', '2030-01-05'),
  (:ana, 'open', '[{"id":"papers_history"}]', '[]', 'Papers rule', '2030-01-11', null);
insert into public.document_scans (user_id, paths, doc_type, readable, extracted, created_at) values
  (:ana, '{l1,l2}', 'payslip', true, '{"period_start":"2029-12-01","period_end":"2029-12-15"}', '2030-01-06'), (:ana, '{l3}', 'other', true, '{}', '2030-01-06');
insert into public.locked_pdfs values ('proof-requests', 'l4', :ana, null), ('proof-requests', 'l3', :ana, now());
insert into public.borrower_statements (user_id, context, source_app, files, submitted_at) values
  (:ana, 'registration', 'bpi', '[{"path":"s1","from":"2029-11-01","to":"2029-11-10"},{"path":"s2","from":"2029-11-11","to":"2029-11-20"},{"path":"s3","from":"2029-12-01","to":"2029-12-03"},{"path":"s4","problem":"wrong_doc"},{"path":"s5","problem":"locked"}]', '2030-01-03'),
  (:ana, 'loan_request', 'gcash', '[{"path":"z"}]', null);
insert into public.pre_screenings (user_id, income_files, sent_at) values (:ana, '[{"path":"s1"},{"path":"s2"},{"path":"s3"},{"path":"p1"},{"path":"p2","kind":"bill"}]', '2030-01-02'), (:ana, '[{"path":"draft"}]', null);
insert into public.evidence_card_attempts values (:ana, 'bill', false, false, '2030-01-01'), (:ana, 'gscore', true, false, '2029-12-31');

select pg_temp.is('every door, newest first, the days put together', pg_temp.lines(:ana), array[
  'messenger photo 1 again not_financial /documents?again=1', 'page paper 1 reading', 'link pdf 1 not_opened password_protected',
  'form gcash 2 received 2029-11-01..2029-11-15,2029-12-10..2030-01-07',
  'link bill 1 received', 'link payslip 2 received 2029-12-01..2029-12-15', 'link pdf 1 not_opened password_protected /proof/tok', 'email history 1 received',
  'sign_up bank 3 received 2029-11-01..2029-11-20,2029-12-01..2029-12-03', 'sign_up pdf 1 not_opened password_protected', 'sign_up photo 1 unused',
  'sign_up bill 1 received', 'sign_up paper 1 received', 'home bill 1 unused', 'home gscore 1 received']);

-- The newest was sent back; then another one came: the old one asks for nothing any more.
insert into public.income_documents (user_id, files, doc_type, verdict, created_at) values (:ana, '[{"path":"a9"}]', 'payslip', 'looks_good', '2030-01-12');
select pg_temp.is('sent back, and another one came since', (pg_temp.lines(:ana))[1:2], array['page payslip 1 received', 'messenger photo 1 unused not_financial']);

-- Ben's papers carry every mark that is only for the team. All of them read "received", with nothing else.
insert into public.income_documents (user_id, files, doc_type, extracted, verdict, resend_reason, status, decision, decision_reason, decided_by, flags, risk, score, memo, ai_note, doc_checks, created_at) values
  (:ben, '[{"path":"b1"}]', 'payslip', '{"holder_name":"Somebody Else"}', 'needs_review', null, 'done', null, null, null, '[{"code":"gambling","severity":"red","detail":"BETSITE 5,000"}]', 'red', 3, 'BETSITE', 'LEAN DECLINE', '{"hold":["name"]}', '2030-01-09'),
  (:ben, '[{"path":"b2"}]', 'payslip', '{}', 'needs_review', null, 'done', null, null, null, '[{"code":"sample_paper","severity":"red"}]', 'red', 1, 'SAMPLE', null, null, '2030-01-08'),
  (:ben, '[{"path":"b3"}]', 'payslip', '{}', 'needs_review', null, 'done', null, null, null, '[{"code":"ai_label","severity":"red"},{"code":"edited","severity":"orange"}]', 'orange', 20, 'made by AI', null, null, '2030-01-07'),
  (:ben, '[{"path":"b4"}]', 'payslip', '{}', 'looks_good', null, 'done', 'declined', 'Team only words', 'Emma', '[]', null, 90, null, null, null, '2030-01-06'),
  (:ben, '[{"path":"b5"}]', 'payslip', '{}', 'looks_good', null, 'done', 'approved', null, 'auto', '[]', null, 90, null, null, null, '2030-01-05'),
  (:ben, '[{"path":"b6"}]', 'payslip', '{}', 'resend', 'garbled_print', 'done', null, null, null, '[{"code":"garbled","severity":"red"}]', 'red', null, 'garbled', null, null, '2030-01-04'),
  (:ben, '[{"path":"b7"}]', 'payslip', '{}', 'resend', 'unreadable', 'done', 'declined', 'Team only words', 'Emma', '[]', null, null, null, null, null, '2030-01-03'),
  (:ben, '[{"path":"b8"}]', 'payslip', '{}', 'needs_review', null, 'failed', null, null, null, '[]', null, null, null, null, null, '2030-01-02');
insert into public.borrower_statements (user_id, context, source_app, files, submitted_at, bet_total_php, bet_names, bet_hold, holder_match, lender_names) values
  (:ben, 'registration', 'gcash', '[{"path":"bs","from":"2029-12-01","to":"2029-12-31","bet":{"name":"BETSITE"},"gambling":["BETSITE"],"problem":"other_name"}]', '2030-01-01', 9000, '{BETSITE}', true, false, '{LENDERAPP}');
insert into public.proof_requests (user_id, token, items, files, created_by, created_at, submitted_at, review, review_note, bet_find) values
  (:ben, 't2', '[{"id":"bet_explain","label":"Tell us about BETSITE","bet":true}]', '[{"item":"bet_explain","path":"bl"}]', 'Emma', '2029-12-30', '2029-12-30', 'ask_again', 'Team only words', '{"names":["BETSITE"]}');
insert into public.document_scans (user_id, paths, doc_type, readable, extracted, doc_checks, created_at) values (:ben, '{bl}', 'gcash_history', true, '{"holder_name":"Somebody Else"}', '{"hold":["BETSITE"]}', '2029-12-30');
insert into public.pre_screenings (user_id, income_files, sent_at, grade, score, team_decision, team_reason) values (:ben, '[{"path":"bp"}]', '2029-12-29', '{"flags":["BETSITE"]}', 12, 'not_fit', 'Team only words');
select pg_temp.is('a mark, a decision, a bad print: all "received"', pg_temp.lines(:ben), array_fill('page payslip 1 received'::text, array[8]) || array[
  'sign_up gcash 1 received 2029-12-01..2029-12-31', 'link gcash 1 received', 'sign_up paper 1 received']);
select pg_temp.is('and no word of it anywhere', app_private.sent_papers(:ben)::text ~* 'bet|gambl|sample|\mai\M|edit|garbl|score|flag|risk|red|orange|decline|approv|emma|team|somebody|lender|hold|b[0-9]"', false);
select pg_temp.is('only these fields', (select array_agg(distinct k order by k) from jsonb_array_elements(app_private.sent_papers(:ana) || app_private.sent_papers(:ben)) x, jsonb_object_keys(x) k)
  <@ array['at', 'days', 'door', 'files', 'reason', 'state', 'to', 'what', 'why'], true);
-- The function does not even read those columns.
select pg_temp.is('reads none of those columns', (select string_agg(regexp_replace(prosrc, '--[^\n]*', '', 'g'), ' ') from pg_proc where proname in ('sent_papers', 'sent_what', 'sent_days', 'my_sent_papers'))
  ~* '\m(flags|risk|score|memo|ai_note|checks|doc_checks|metrics|decision_reason|decided_by|team_\w+|grade|review\w*|bet\w*|holder\w*|lender_\w+|ai_read|gambling)\M', false);

-- Turned down: the same list, and nothing to send.
insert into public.income_documents (user_id, files, doc_type, verdict, resend_reason, created_at) values (:cat, '[{"path":"c1"}]', 'other', 'resend', 'not_financial', '2030-01-01');
select pg_temp.is('turned down: asked for nothing', pg_temp.lines(:cat), array['page paper 1 unused not_financial']);

-- Only their own, only signed in.
select pg_temp.is('nobody signed in', public.my_sent_papers(), '[]'::jsonb);
set test.uid = '00000000-0000-4000-8000-00000000000c';
select pg_temp.is('signed in: their own list', public.my_sent_papers(), app_private.sent_papers(:cat));
select pg_temp.is('who may ask', array[has_function_privilege('authenticated', 'public.my_sent_papers()', 'execute'), has_function_privilege('anon', 'public.my_sent_papers()', 'execute'),
  has_function_privilege('authenticated', 'app_private.sent_papers(uuid)', 'execute')], array[true, false, false]);

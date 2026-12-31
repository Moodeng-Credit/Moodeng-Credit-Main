-- Checks for 20261231090000_question_items_and_again (run by question_items_again.sh). Made-up people and papers only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000b01'::uuid $$;
insert into public.users (id, market, preferred_locale) values (pg_temp.u(), 'PH', 'en'), ('00000000-0000-4000-8000-000000000b02', 'PH', 'en');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.sent(p_q jsonb, p_ago interval, p_a jsonb default '[]', p_paper text default 'papers_payslips', p_type text default 'payslip', p_more jsonb default '{}') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.income_documents (user_id, doc_type, status, verdict, decision, decided_by, questions, answers, questions_asked_at, extracted, files, created_at)
  values (coalesce(p_more ->> 'user', pg_temp.u()::text)::uuid, p_type, 'done', coalesce(p_more ->> 'verdict', 'needs_review'), p_more ->> 'decision', p_more ->> 'by', p_q, p_a, now() - p_ago, '{}', '[]', now() - p_ago) returning id into v;
  if p_paper is not null then insert into public.paper_sends (doc_id, user_id, paper, created_at) select v, d.user_id, p_paper, d.created_at from public.income_documents d where d.id = v; end if;
  return v;
end $$;
create function pg_temp.fresh() returns void language sql as $$ delete from public.paper_sends; delete from public.income_documents $$;
create function pg_temp.row() returns jsonb language sql stable as $$ select app_private.papers_with_questions(pg_temp.u(), '[{"id": "papers_payslips", "state": "done"}]') -> 0 -> 'ask' $$;
create function pg_temp.doors() returns text language sql stable as $$
  select concat_ws(' ', coalesce(pg_temp.row() ->> 'again', '-'), coalesce(public.my_paper_questions() ->> 'again', '-'), coalesce((select string_agg(distinct coalesce(q ->> 'again', '-'), ',') from public.get_my_income_document() g, jsonb_array_elements(g.questions) q), 'none')) $$;
\set loans '[{"id": "d_debts_payslip", "kind": "text", "en": "How much is left on each?", "items": [{"label": "SSS Loan", "amount": 905, "want": "left", "note": "x"}, {"label": "Coop", "amount": 462, "want": "what"}]}]'
\set two '[{"id": "p1", "kind": "text", "en": "Edited?"}, {"id": "p2", "kind": "photo", "en": "From where?"}]'
\set pay '[{"id": "d_pay_amount", "kind": "text", "en": "How much?"}]'

-- items
select pg_temp.fresh(); select pg_temp.sent(:'loans', '1 hour') \g /dev/null
\set want '[{"want": "left", "label": "SSS Loan", "amount": 905}, {"want": "what", "label": "Coop", "amount": 462}]'
select pg_temp.is_((pg_temp.row() -> 'open' -> 0 -> 'items')::text, :'want', 'on the row, and only the three values of each');
select pg_temp.is_((public.my_paper_questions() -> 'open' -> 0 -> 'items')::text, :'want', 'on Home');
select pg_temp.is_((select (g.questions -> 0 -> 'items')::text from public.get_my_income_document() g), :'want', 'on Documents');
select pg_temp.is_((select string_agg(app_private.question_items(x)::text, '') from (values ('{}'::jsonb), ('{"items": []}'), ('{"items": "a"}'), ('{"items": [{"label": "A", "amount": "5", "want": "left"}]}'), ('{"items": [{"label": "A", "amount": 5, "want": "left"}, {"label": "B", "amount": 5, "want": "why"}]}'),
  ('{"items": [{"label": " ", "amount": 5, "want": "left"}]}'), ('{"items": [1,2]}'), (jsonb_build_object('items', (select jsonb_agg('{"label": "A", "amount": 5, "want": "left"}'::jsonb) from generate_series(1, 7))))) t(x)), '{}{}{}{}{}{}{}{}', 'anything else: no list, so words');

-- again
select pg_temp.is_(pg_temp.doors(), '- - -', 'one send: no');
select pg_temp.fresh(); select pg_temp.sent(:'pay', '2 days') \g /dev/null
select pg_temp.sent(:'loans', '1 hour') \g /dev/null
select pg_temp.is_(pg_temp.doors(), 'true true true', 'sent again with the old question open: yes, on every door');
update public.income_documents set answers = '[{"id": "d_pay_amount", "a": "9,300"}]' where created_at < now() - interval '1 day';
select pg_temp.is_(pg_temp.doors(), '- - -', 'the old one was answered: no');
select pg_temp.fresh(); select pg_temp.sent(:'two', '2 days') \g /dev/null
select pg_temp.sent(:'pay', '1 hour') \g /dev/null
select pg_temp.is_(pg_temp.doors(), '- - -', 'only p1 and p2 were left open: no');
select pg_temp.fresh(); select pg_temp.sent(:'pay', '2 days') \g /dev/null
select pg_temp.sent(:'two', '1 hour') \g /dev/null
select pg_temp.is_(pg_temp.doors(), '- - -', 'nothing that stops it on the new one: no');
select pg_temp.fresh(); select pg_temp.sent(:'pay', '15 days') \g /dev/null
select pg_temp.sent(:'pay', '1 hour') \g /dev/null
select pg_temp.is_(pg_temp.doors(), '- - -', 'more than 14 days ago: no');
select pg_temp.fresh(); select pg_temp.sent(:'pay', '2 days', '[]', 'papers_history', 'gcash_history') \g /dev/null
select pg_temp.sent(:'pay', '2 days', '[]', 'papers_payslips', 'payslip', '{"user": "00000000-0000-4000-8000-000000000b02"}') \g /dev/null
select pg_temp.sent(:'pay', '2 days', '[]', 'papers_payslips', 'payslip', '{"verdict": "resend"}') \g /dev/null
select pg_temp.sent(:'pay', '2 days', '[]', 'papers_payslips', 'payslip', '{"decision": "declined"}') \g /dev/null
select pg_temp.sent(:'pay', '1 hour') \g /dev/null
select pg_temp.is_(pg_temp.doors(), '- - -', 'another paper, another person, one we asked to send again, one a person decided: no');
select pg_temp.fresh(); select pg_temp.sent(:'pay', '2 days', '[]', null, 'gcash_history') \g /dev/null
select pg_temp.sent(:'pay', '1 hour', '[]', null) \g /dev/null
select pg_temp.is_(public.my_paper_questions() ->> 'again', null, 'from Documents, another kind of paper: no');
select pg_temp.sent(:'pay', '30 minutes', '[]', null) \g /dev/null
select pg_temp.is_(public.my_paper_questions() ->> 'again', 'true', 'from Documents, the same kind: yes');
select pg_temp.fresh(); select pg_temp.sent('[{"id": "p3", "kind": "file", "en": "Your history?"}]', '2 days') \g /dev/null
select pg_temp.sent(:'pay', '1 hour') \g /dev/null
select pg_temp.is_(pg_temp.row() ->> 'again', null, 'a question the form never showed there: no');
\endif

-- Checks for 20261231060000_questions_do_not_ask_for_papers (run by questions_not_papers.sh). Made-up people and papers only.
\if :{?before}
-- What was open before the migration (part 4 moves some of it).
insert into public.users (id, market) values ('00000000-0000-4000-8000-000000000c02', 'PH');
create table public.was (n int primary key, id uuid);
create function public.old_send(p_n int, p_type text, p_q jsonb, p_a jsonb default '[]', p_decision text default null, p_by text default null, p_ago interval default '2 days') returns void language sql as $$
  with d as (insert into public.income_documents (user_id, doc_type, status, questions, answers, checks, decision, decided_by, created_at)
             values ('00000000-0000-4000-8000-000000000c02', p_type, 'done', p_q, p_a, '[{"key": "income", "status": "pass", "notes": []}]', p_decision, p_by, now() - p_ago) returning id)
  insert into public.was select p_n, id from d $$;
select public.old_send(1, 'gcash_history', '[{"id": "q1", "kind": "file", "en": "Can you send a payslip?"}, {"id": "q2", "kind": "text", "en": "Who is Ana?"}, {"id": "l_q1", "kind": "file", "en": "Can you send your ID?"}]');
select public.old_send(2, 'payslip', '[{"id": "q1", "kind": "file", "en": "Send the rest?"}]');
select public.old_send(3, 'freelance_earnings', '[{"id": "q1", "kind": "file", "en": "More payments?"}]');
select public.old_send(4, 'payslip', '[{"id": "q1", "kind": "file", "en": "Send it?"}, {"id": "p1", "kind": "text", "en": "Edited?"}, {"id": "r2_q1", "kind": "file", "en": "A lender?"}, {"id": "d_debts_answer", "kind": "file", "en": "Lender?"}]', '[{"id": "q1", "a": "I have none"}]');
select public.old_send(5, 'payslip', '[{"id": "q1", "kind": "file", "en": "Send it?"}]', '[]', 'approved', '@team');
select public.old_send(6, 'payslip', '[{"id": "q1", "kind": "file", "en": "Send it?"}]', '[]', null, null, '20 days');
\endif
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000b01'::uuid $$;
create function pg_temp.d(n int) returns text language sql stable as $$ select ((now() at time zone 'Asia/Manila')::date - n)::text $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null

-- ── 4 ── what was open
create function pg_temp.left_(p_n int) returns text language sql stable as $$
  select coalesce((select string_agg(q ->> 'id', ',' order by o) from jsonb_array_elements(d.questions) with ordinality t(q, o)), 'none') || ' | '
         || coalesce((select (c -> 'notes')::text || ' ' || jsonb_array_length(c -> 'was') from jsonb_array_elements(d.checks) c where c ->> 'key' = 'paper_wanted'), 'no note') || ' | ' || (d.checks -> 0 ->> 'key')
    from public.was w join public.income_documents d on d.id = w.id where w.n = p_n $$;
select pg_temp.is_(pg_temp.left_(1), 'q2 | ["Can you send a payslip?", "Can you send your ID?"] 2 | income', 'the two asks for a paper are for the team, the question stays, once also after a second run');
select pg_temp.is_(pg_temp.left_(2), 'none | ["Send the rest?"] 1 | income', 'the only one: no questions left');
select pg_temp.is_((select jsonb_typeof(d.questions) is null from public.was w join public.income_documents d on d.id = w.id where w.n = 2)::text, 'true', 'and it is empty, not an empty list');
select pg_temp.is_(pg_temp.left_(3), 'q1 | no note | income', 'an earnings screen keeps it');
select pg_temp.is_(pg_temp.left_(4), 'q1,p1,r2_q1,d_debts_answer | no note | income', 'answered, fixed, a later round, our own: they stay');
select pg_temp.is_(pg_temp.left_(5) || ' / ' || pg_temp.left_(6), 'q1 | no note | income / q1 | no note | income', 'decided by a person, or too old to show: they stay');

-- ── 2 ── shows, and does not stop the request
create temp table s (id uuid);
with d as (insert into public.income_documents (user_id, doc_type, status, verdict, questions, created_at) values (pg_temp.u(), 'payslip', 'done', 'looks_good',
  '[{"id": "p1", "kind": "text", "en": "Edited?"}, {"id": "p2", "kind": "photo", "en": "From where?"}, {"id": "q1", "kind": "text", "en": "Who is Ana?"}]', now() - interval '1 hour') returning id) insert into s select id from d;
insert into public.paper_sends (doc_id, user_id, paper, created_at) select id, pg_temp.u(), 'papers_payslips', now() - interval '1 hour' from s;
create function pg_temp.r() returns jsonb language sql stable as $$ select app_private.papers_with_questions(pg_temp.u(), '[{"id": "papers_payslips", "label": "Payslips", "state": "done"}]') -> 0 $$;
create function pg_temp.asks() returns text language sql stable as $$
  select coalesce((select string_agg((q ->> 'id') || case when q ->> 'optional' = 'true' then '?' else '' end, ',' order by o) from jsonb_array_elements(pg_temp.r() -> 'ask' -> 'open') with ordinality t(q, o)), 'none')
         || ' ' || app_private.paper_asks_open(pg_temp.r()) || ' ' || app_private.paper_tone(pg_temp.r()) $$;
select pg_temp.is_(pg_temp.asks(), 'q1,p1?,p2? 1 theirs', 'the real question first, and only that one stops the request');
update public.income_documents set answers = '[{"id": "q1", "a": "My sister"}]' where id = (select id from s);
select pg_temp.is_(pg_temp.asks(), 'p1?,p2? 0 done', 'the two payslip questions alone: they show, the paper is done');
select pg_temp.is_(app_private.paper_asks_open('{}')::text || app_private.paper_asks_open('{"ask": {"open": "x"}}')::text || app_private.paper_tone('{"state": "missing"}'), '00theirs', 'nothing asked: as before');

-- ── 1 ── the sentence of the half month, without the question
create function pg_temp.half(p_q jsonb, p_month jsonb) returns text language plpgsql as $$
begin
  update public.income_documents set answers = '[]', questions = p_q, metrics = jsonb_build_object('pay_month', p_month) where id = (select id from s);
  return coalesce(app_private.payslip_half_words(pg_temp.u()), '-');
end $$;
select pg_temp.is_(pg_temp.half('[{"id": "p0", "en": "We have your payslip for Dec 1–15. We still need the one for Dec 16–31. No payslip for those days? Just tell us why."}]', '{"status": "part"}'),
  'We have your payslip for Dec 1–15. We still need the one for Dec 16–31. No payslip for those days? Just tell us why.', 'as a question, as before');
select pg_temp.is_(pg_temp.half('[{"id": "p1", "en": "Edited?"}]', '{"status": "part", "ask": "We have your payslip for Dec 1–15. We still need the one for Dec 16–31. No payslip for those days? Just tell us why."}'),
  'We have your payslip for Dec 1–15. We still need the one for Dec 16–31. No payslip for those days? Just tell us why.', 'kept with the month, no question');
select pg_temp.is_(pg_temp.half(null, '{"status": "part"}') || pg_temp.half(null, '{"status": "full", "ask": "We have your payslip for Dec 1–15. We still need the one for Dec 16–31. No payslip for those days? Just tell us why."}')
  || pg_temp.half(null, '{"status": "part", "ask": "something else"}'), '---', 'no sentence, a whole month, other words: nothing');

-- ── 3 ── photos or a PDF
select pg_temp.is_(concat_ws(' ', app_private.sent_as('[{"mime": "image/png"}, {"path": "a/b.JPG"}]'), app_private.sent_as('[{"mime": "image/png"}, {"mime": "application/pdf"}]'), app_private.sent_as('[{"path": "a/b.pdf"}]'),
  coalesce(app_private.sent_as('[{"path": "a/b.txt"}, {"mime": "image/png"}]'), '-'), coalesce(app_private.sent_as('[]'), '-'), coalesce(app_private.sent_as(null), '-'), coalesce(app_private.sent_as('{"a": 1}'), '-')), 'photos pdf pdf - - - -', 'the files of one send');
create function pg_temp.fresh() returns void language sql as $$
  delete from public.paper_sends; delete from public.income_documents; delete from public.document_scans; delete from public.proof_requests; delete from public.rule;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}]', null) $$;
create function pg_temp.sent(p_files jsonb, p_from int, p_to int, p_ago interval) returns uuid language sql as $$
  insert into public.income_documents (user_id, doc_type, status, extracted, files, created_at)
  values (pg_temp.u(), 'gcash_history', 'done', jsonb_build_object('readable', true, 'period_start', pg_temp.d(p_from), 'period_end', pg_temp.d(p_to)), p_files, now() - p_ago) returning id $$;
create function pg_temp.w() returns text language sql stable as $$ select coalesce((select coalesce(x -> 'window' ->> 'app', '-') || ' ' || coalesce(x -> 'window' ->> 'as', '-') from jsonb_array_elements(public.my_papers_for('', 10) -> 'papers') x where x ->> 'id' = 'papers_history' and x ? 'window'), 'no window') $$;
create temp table f (id uuid);
select pg_temp.fresh(); insert into f select pg_temp.sent('[{"mime": "image/png", "path": "x/a.png"}]', 29, 10, '2 days');
select pg_temp.is_(pg_temp.w(), 'gcash photos', 'the month we hold in part: photos');
select pg_temp.is_(app_private.paper_saw(pg_temp.u(), 'papers_history', 'short_history', (select id from f)) ->> 'as', 'photos', 'and what we saw on that file');
select pg_temp.is_(coalesce(app_private.paper_saw(pg_temp.u(), 'papers_history', 'wrong_paper', (select id from f)) ->> 'as', '-'), '-', 'not for another fault');
select pg_temp.sent('[{"mime": "application/pdf", "path": "x/b.pdf"}]', 9, 5, '1 day') \g /dev/null
select pg_temp.is_(pg_temp.w(), 'gcash pdf', 'the newest file decides');
select pg_temp.fresh(); select pg_temp.sent(null, 29, 10, '2 days') \g /dev/null
select pg_temp.is_(pg_temp.w(), 'gcash -', 'files we know nothing of: not said');
\endif

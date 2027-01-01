-- Checks for 20261231070000_only_what_stops_the_request (run by only_what_stops.sh). Made-up people and papers only.
\if :{?before}
insert into public.users (id, market) values ('00000000-0000-4000-8000-000000000d02', 'PH');
create table public.was (n int primary key, id uuid);
create function public.link(p_n int, p_list jsonb, p_answers jsonb default '[]', p_more jsonb default '{}', p_ago interval default '2 days') returns void language sql as $$
  with p as (insert into public.proof_requests (id, user_id, status, submitted_at, submit_count, token, ai_read, ai_ask)
             values (gen_random_uuid(), '00000000-0000-4000-8000-000000000d02', 'submitted', now() - p_ago, 1, 'token-of-a-made-up-link-' || p_n, '{"at": "x", "checks": [{"tone": "good", "text": "fine"}]}', jsonb_build_object('for', 1, 'at', 'x', 'list', p_list, 'answers', p_answers) || p_more) returning id)
  insert into public.was select p_n, id from p $$;
select public.link(1, '[{"id": "q1", "kind": "file", "en": "Can you send a payslip?"}, {"id": "q2", "kind": "text", "en": "Who is Ana?"}]');
select public.link(2, '[{"id": "q1", "kind": "file", "en": "Can you send the rest?"}]');
select public.link(3, '[{"id": "q1", "kind": "file", "en": "Please send that week.", "ready": true}]');
select public.link(4, '[{"id": "q1", "kind": "file", "en": "Can you send it?"}, {"id": "q2", "kind": "text", "en": "Who is Ana?"}]', '[{"id": "q2", "a": "My sister"}]');
select public.link(5, '[{"id": "q1", "kind": "file", "en": "Can you send it?"}]', '[{"id": "q1", "a": "I have none"}]', '{"done_at": "x"}');
select public.link(6, '[{"id": "q1", "kind": "file", "en": "Can you send it?"}]', '[]', '{}', '20 days');
select public.link(7, '[{"id": "q1", "kind": "file", "en": "Can you send it?"}]', '[]', '{"for": 0}');
\endif
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000b01'::uuid $$;
insert into public.users (id, market, messenger_psid, preferred_locale) values (pg_temp.u(), 'PH', 'psid', 'en');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null

-- ── 5 ── links
create function pg_temp.l(p_n int) returns text language sql stable as $$
  select coalesce((select string_agg(q ->> 'id', ',') from jsonb_array_elements(p.ai_ask -> 'list') q), 'none') || ' | ' || coalesce(jsonb_array_length(p.ai_ask -> 'moved')::text, '-') || ' | ' || jsonb_array_length(p.ai_read -> 'checks')
         || ' | ' || coalesce((select string_agg(o ->> 'id', ',') from jsonb_array_elements(app_private.proof_ask(p.id) -> 'open') o), 'nothing open') from public.was w join public.proof_requests p on p.id = w.id where w.n = p_n $$;
select pg_temp.is_(pg_temp.l(1), 'q2 | 1 | 2 | q2', 'a wish for a paper goes to the team once, the question stays');
select pg_temp.is_(pg_temp.l(2), 'none | 1 | 2 | nothing open', 'the only one: nothing holds the link');
select pg_temp.is_((select ai_read -> 'checks' -> 1 ->> 'text' from public.proof_requests p join public.was w on w.id = p.id where n = 2), 'A paper the AI would like (not asked, their list asks for what is missing): “Can you send the rest?”', 'in the words the function uses');
select pg_temp.is_(concat_ws(' / ', pg_temp.l(3), pg_temp.l(4), pg_temp.l(5), pg_temp.l(6), pg_temp.l(7)), 'q1 | - | 1 | q1 / q1,q2 | - | 1 | q1 / q1 | - | 1 | nothing open / q1 | - | 1 | nothing open / q1 | - | 1 | nothing open',
  'our own check, a last one next to an answer, answered, old, an earlier send: they stay');

-- ── 2 ── who is told that something is open
create function pg_temp.sent(p_q jsonb, p_a jsonb default '[]', p_paper text default 'papers_payslips', p_type text default 'payslip', p_ago interval default '1 hour') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.income_documents (user_id, doc_type, status, verdict, questions, answers, questions_asked_at, extracted, created_at) values (pg_temp.u(), p_type, 'done', 'needs_review', p_q, p_a, now() - p_ago, '{}', now() - p_ago) returning id into v;
  if p_paper is not null then insert into public.paper_sends (doc_id, user_id, paper, created_at) values (v, pg_temp.u(), p_paper, now() - p_ago); end if;
  return v;
end $$;
create function pg_temp.fresh() returns void language sql as $$ delete from public.paper_sends; delete from public.income_documents where user_id = pg_temp.u(); delete from public.called; delete from public.paper_cant_says $$;
create function pg_temp.told() returns text language sql as $$
  select coalesce((select string_agg(q ->> 'id', ',') || '/' || max(x ->> 'total') from (select public.my_paper_questions() as x) m, jsonb_array_elements(x -> 'open') q), 'nothing') || ' ' ||
         coalesce((select string_agg((i ->> 'count') || ' ' || (i ->> 'question'), ',') from jsonb_array_elements(public.paper_questions_to_tell(true) -> 'items') i), 'nobody') $$;
\set two '[{"id": "p1", "kind": "text", "en": "Edited?"}, {"id": "p2", "kind": "photo", "en": "From where?"}]'
\set three '[{"id": "p1", "kind": "text", "en": "Edited?"}, {"id": "p8", "kind": "file", "en": "The original?"}, {"id": "p2", "kind": "photo", "en": "From where?"}]'
create temp table s (id uuid);
select pg_temp.fresh(); insert into s select pg_temp.sent(:'two');
select pg_temp.is_(pg_temp.told(), 'nothing nobody', 'only the two payslip questions: nothing on Home, no message');
select pg_temp.is_((select x -> 'ask' -> 'open' -> 0 ->> 'optional' from (select app_private.papers_with_questions(pg_temp.u(), '[{"id": "papers_payslips", "state": "done"}]') -> 0 as x) t), 'true', 'they still show under the paper');
select pg_temp.fresh(); delete from s; insert into s select pg_temp.sent(:'three');
select pg_temp.is_(pg_temp.told(), 'p8/1 1 The original?', 'one that stops it: that one, and it is one of one');
select pg_temp.fresh(); delete from s; insert into s select pg_temp.sent(:'three', '[]', null);
select pg_temp.is_(pg_temp.told(), 'p8/1 1 The original?', 'the same for a send from anywhere else');
select pg_temp.fresh(); select pg_temp.sent('[{"id": "q1", "kind": "text", "en": "Who is Ana?"}]', '[]', 'papers_history', 'gcash_history', '3 hours') \g /dev/null
select pg_temp.sent(:'two') \g /dev/null
select pg_temp.is_(pg_temp.told(), 'q1/1 1 Who is Ana?', 'an older question that stops it is not hidden behind the two');

-- ── 3 ── the answer goes to the team
create function pg_temp.a(p_q text, p_a text) returns text language plpgsql as $$
declare n int;
begin
  n := public.save_income_doc_answer((select id from s), pg_temp.u(), p_q, p_a, 'page');
  return n || ' ' || (select count(*) from public.called);
end $$;
select pg_temp.fresh(); delete from s; insert into s select pg_temp.sent(:'three');
select pg_temp.is_(pg_temp.a('p8', 'I do not have the original, it was sent to me like this'), '2 1', 'the last one that stops it: read now, with the two still open');
update public.income_documents set answers_reviewed_at = now() where id = (select id from s);
select pg_temp.is_(pg_temp.a('p1', 'No') || ' / ' || pg_temp.a('p2', 'photo:x/answers/a.jpg'), '1 1 / 0 2', 'the two answered later: read once more, at the last one');
select pg_temp.fresh(); delete from s; insert into s select pg_temp.sent(:'three');
select pg_temp.a('p8', 'None') \g /dev/null
update public.income_documents set answers_reviewed_at = now() where id = (select id from s);
select pg_temp.is_(pg_temp.a('p1', '[Not the borrower’s words: they skipped this question.]') || ' / ' || pg_temp.a('p2', '[Not the borrower’s words: they skipped this question.]'), '1 1 / 0 1', 'skipped later: not read again');
select pg_temp.fresh(); delete from s; insert into s select pg_temp.sent(:'two');
select pg_temp.is_(pg_temp.a('p1', 'No') || ' / ' || pg_temp.a('p2', 'I have none'), '1 0 / 0 1', 'only the two: once, at the last one, as before');
select pg_temp.fresh(); delete from s; insert into s select pg_temp.sent('[{"id": "q1", "en": "A"}, {"id": "p1", "en": "B"}, {"id": "d_x", "en": "C"}]');
select pg_temp.is_(pg_temp.a('q1', 'x') || ' / ' || pg_temp.a('p1', 'x') || ' / ' || pg_temp.a('d_x', 'x'), '2 0 / 1 0 / 0 1', 'one that stops it is still open: not yet');

-- ── 4 ── an earnings screen that is too short, and nothing more to send
create function pg_temp.st() returns text language sql stable as $$ select (x ->> 'state') || coalesce(':' || (x ->> 'code'), '') from jsonb_array_elements(app_private.paper_states(pg_temp.u(), '')) x where x ->> 'id' = 'papers_payslips' $$;
select pg_temp.fresh(); delete from public.rule; insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_payslips", "label": "Payslips for the whole month", "done": false}]', null);
select pg_temp.sent(null, '[]', 'papers_payslips', 'freelance_earnings') \g /dev/null
select pg_temp.is_(pg_temp.st(), 'not_enough:short_earnings', 'too short: the row asks for more');
insert into public.paper_cant_says values (pg_temp.u(), 'papers_payslips', 'I started last month', now() - interval '2 hours');
select pg_temp.is_(pg_temp.st(), 'not_enough:short_earnings', '"I can''t get this" from before that send says nothing about it');
update public.paper_cant_says set said_at = now();
select pg_temp.is_(pg_temp.st(), 'waiting_team', 'said after it: a person decides');
\endif

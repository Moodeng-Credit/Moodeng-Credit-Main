-- Tests for 20261228070000_area_answers_test.sql (one answer per area, a test beside today's rules).
-- Run with supabase/tests/area_answers.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
-- "today > new", with "!" when the two differ.
create function pg_temp.look(n int) returns text language sql as $$
  select (j ->> 'today') || ' > ' || (j ->> 'new') || case when (j ->> 'differs')::boolean then ' !' else '' end
    from (select app_private.area_answers(pg_temp.u(n)) as j) x $$;
create function pg_temp.area(n int, k text) returns text language sql as $$
  select a ->> 'answer' from jsonb_array_elements(app_private.area_answers(pg_temp.u(n)) -> 'areas') a where a ->> 'key' = k $$;
-- Somebody with everything in and our check run after it (as in clean_for_loan.test.sql).
create function pg_temp.good(n int, p_papers text[] default array['history=done', 'payslips=done']) returns void language sql as $$
  insert into public.users (id, username, loan_access_status, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'none', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true);
  insert into public.pre_screenings (id, user_id, name, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check, team_card)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'Sample ' || n, 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', '{}', 90,
          '{"purpose": {"v": "school"}}', '{"holds": []}', jsonb_build_object('flags', '[]'::jsonb, 'at', now() - interval '1 hour'), '{"chat": 1, "msg": 2}');
  insert into public.test_papers (user_id, papers)
  select pg_temp.u(n), jsonb_agg(jsonb_build_object('id', 'papers_' || split_part(p, '=', 1), 'state', split_part(p, '=', 2), 'label', split_part(p, '=', 1)) order by o)
    from unnest(p_papers) with ordinality t(p, o);
  insert into public.test_facts values (pg_temp.u(n), '{"errors": []}') $$;
create function pg_temp.yes_for_call(n int) returns void language sql as $$
  update public.pre_screenings set team_decision = 'good', team_decided_by = 'Sample Admin', team_decided_at = now() - interval '1 day' where user_id = pg_temp.u(n) $$;

-- ── The order: fine, missing, ours, odd, no ──
select pg_temp.good(1);
select pg_temp.is('1 everything in, nothing odd: both say loan', pg_temp.look(1), 'loan > loan');
select pg_temp.is('1 no warnings left out', app_private.area_answers(pg_temp.u(1)) ->> 'not_counted', '[]');

select pg_temp.good(2, array['history=missing', 'payslips=done']);
select pg_temp.is('2 a paper is missing: ask', pg_temp.area(2, 'history') || ' / ' || (app_private.area_answers(pg_temp.u(2)) ->> 'new'), 'missing / ask');
select pg_temp.is('2 the words say what to ask for', left(app_private.area_answers(pg_temp.u(2)) ->> 'new_text', 28), 'Ask them for: Money history ');

select pg_temp.good(3, array['history=done', 'payslips=waiting_team']);
select pg_temp.is('3 sent, nobody has looked: ours, a person looks', pg_temp.area(3, 'pay') || ' / ' || (app_private.area_answers(pg_temp.u(3)) ->> 'new'), 'ours / look');

select pg_temp.good(4, array['history=missing', 'payslips=waiting_team']);
select pg_temp.is('4 missing comes before a look', app_private.area_answers(pg_temp.u(4)) ->> 'new', 'ask');

-- ── Betting: one amount, one answer ──
select pg_temp.good(6);
update public.test_facts set f = '{"errors": [], "finds": {"betting": [{"php": 500}]}}' where user_id = pg_temp.u(6);
insert into public.test_bets values (pg_temp.u(6), now() - interval '1 day', 500);
select pg_temp.is('6 betting under the limit: odd, a person looks', pg_temp.area(6, 'betting') || ' / ' || (app_private.area_answers(pg_temp.u(6)) ->> 'new'), 'odd / look');
select pg_temp.good(7);
update public.test_facts set f = '{"errors": [], "finds": {"betting": [{"php": 100}]}}' where user_id = pg_temp.u(7);
insert into public.test_bets values (pg_temp.u(7), now() - interval '2 days', 100), (pg_temp.u(7), now() - interval '1 day', 1500);
select pg_temp.is('7 two counts, the bigger one is over the limit: no', pg_temp.area(7, 'betting') || ' / ' || (app_private.area_answers(pg_temp.u(7)) ->> 'new'), 'no / no');
select pg_temp.is('7 the no says the amount', app_private.area_answers(pg_temp.u(7)) ->> 'new_text', 'No: betting of ₱1,500, our limit is ₱1,000, and nothing says they are an agent');
select pg_temp.is('6 under the limit says so', (select a ->> 'why' from jsonb_array_elements(app_private.area_answers(pg_temp.u(6)) -> 'areas') a where a ->> 'key' = 'betting'), 'betting of ₱500, under our limit of ₱1,000');
select pg_temp.good(9);
update public.test_facts set f = '{"errors": [], "finds": {"betting": [{"php": 5000}]}}' where user_id = pg_temp.u(9);
insert into public.test_bets values (pg_temp.u(9), now(), 5000);
insert into public.betting_goals (user_id, matter) values (pg_temp.u(9), 'agent');
select pg_temp.is('9 asked as an agent: a person decides, never an automatic no', pg_temp.area(9, 'betting') || ' / ' || (app_private.area_answers(pg_temp.u(9)) ->> 'new'), 'odd / look');
select pg_temp.is('9 …and it says so', (select a ->> 'why' from jsonb_array_elements(app_private.area_answers(pg_temp.u(9)) -> 'areas') a where a ->> 'key' = 'betting'), 'betting of ₱5,000, asked whose bets they are (an agent or not): a person decides');
select pg_temp.good(8, array['history=missing', 'payslips=done']);
update public.test_facts set f = '{"errors": [], "finds": {"betting": [{"php": 2000}]}}' where user_id = pg_temp.u(8);
insert into public.test_bets values (pg_temp.u(8), now(), 2000);
select pg_temp.is('8 a no wins over a missing paper', app_private.area_answers(pg_temp.u(8)) ->> 'new', 'no');

-- ── Our other checks land in their own area ──
select pg_temp.good(10);
insert into public.test_issues values (pg_temp.u(10), '[{"key": "pay_not_found", "text": "Pay not proven."}]');
select pg_temp.is('10 pay not seen arriving: the pay area is odd', pg_temp.area(10, 'pay') || ' / ' || (app_private.area_answers(pg_temp.u(10)) ->> 'new'), 'odd / look');
select pg_temp.good(11);
insert into public.test_issues values (pg_temp.u(11), '[{"key": "passing", "text": "Money passing through."}]');
select pg_temp.is('11 money straight in and out: the money history is odd', pg_temp.area(11, 'history'), 'odd');
select pg_temp.good(12);
insert into public.test_issues values (pg_temp.u(12), '[{"key": "unanswered", "text": "Asked in the app, not answered yet: Who is this?"}]');
select pg_temp.is('12 a question they have not answered: ask', pg_temp.area(12, 'answers') || ' / ' || (app_private.area_answers(pg_temp.u(12)) ->> 'new'), 'missing / ask');
select pg_temp.good(13, array['history=missing', 'payslips=done']);
insert into public.test_issues values (pg_temp.u(13), '[{"key": "passing", "text": "Money passing through."}]');
select pg_temp.is('13 missing and odd: asked first, the odd thing is kept', pg_temp.area(13, 'history') || ' / ' ||
  (select a ->> 'also' from jsonb_array_elements(app_private.area_answers(pg_temp.u(13)) -> 'areas') a where a ->> 'key' = 'history'), 'missing / Money passing through.');
select pg_temp.good(16, array['history=missing', 'payslips=done']);
insert into public.test_issues values (pg_temp.u(16), '[{"key": "papers", "text": "Papers not finished: history."}, {"key": "something_new", "text": "A new kind of warning."}]');
select pg_temp.is('16 "papers not finished" is not said twice, a warning with no area is listed', app_private.area_answers(pg_temp.u(16)) ->> 'not_counted', '["A new kind of warning."]');
select pg_temp.good(14);
insert into public.linked_account_alerts (user_id, hold_at) values (pg_temp.u(14), now());
select pg_temp.is('14 one borrower per home: who they are is odd', pg_temp.area(14, 'id'), 'odd');

select pg_temp.good(17);
select pg_temp.yes_for_call(17);
insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, opened_at, submitted_at, expires_at, sent_via)
values (pg_temp.u(17), 'submitted', '[{"id": "wallet", "label": "Your GCash screen"}]', 'Sample Admin', now() - interval '12 hours', now() - interval '12 hours', now() - interval '12 hours', now() - interval '6 hours', now() + interval '2 days', '{push}');
select pg_temp.is('17 they answered, nobody has read it: ours, never a loan', pg_temp.area(17, 'answers') || ' / ' || (app_private.area_answers(pg_temp.u(17)) ->> 'new'), 'ours / look');
select pg_temp.is('17 …and it is the same step as today', pg_temp.look(17), 'look > look');
select pg_temp.is('4 the ask names what a person looks at after', right(app_private.area_answers(pg_temp.u(4)) ->> 'new_text', 29), '. Then a person looks at: Pay');

-- ── Where the two ways differ ──
select pg_temp.good(20, array['history=missing', 'payslips=done']);
select pg_temp.yes_for_call(20);
select pg_temp.is('20 yes for a call, a paper still missing: differs', pg_temp.look(20), 'call > ask !');
select pg_temp.good(21);
select pg_temp.yes_for_call(21);
insert into public.test_issues values (pg_temp.u(21), '[{"key": "pay_not_found", "text": "Pay not proven."}]');
select pg_temp.is('21 yes for a call, one odd thing: the same step, now with what the call is about', pg_temp.look(21), 'call > look');
select pg_temp.good(22);
update public.pre_screenings set score = 60 where user_id = pg_temp.u(22);
select pg_temp.is('22 a low score alone stops nobody here: differs', pg_temp.look(22), 'look > loan !');
select pg_temp.is('22 …and is listed as not counted', app_private.area_answers(pg_temp.u(22)) ->> 'not_counted', '["weak answers in the interview"]');
select pg_temp.is('22 …with why today says no', app_private.area_answers(pg_temp.u(22)) ->> 'today_why', 'To look at: weak answers in the interview');
select pg_temp.good(23);
update public.pre_screenings set auto_check = null where user_id = pg_temp.u(23);
select pg_temp.is('23 our own check has not run: wait, never a loan', app_private.area_answers(pg_temp.u(23)) ->> 'new', 'wait');

-- ── The list and the daily note ──
select pg_temp.good(30);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(30);
select pg_temp.is('30 approved: not in the list', (select count(*)::text from app_private.area_test_people(60) w where w = pg_temp.u(30)), '0');
select pg_temp.good(31);
update public.pre_screenings set team_decision = 'not_fit' where user_id = pg_temp.u(31);
select pg_temp.is('31 turned down: not in the list', (select count(*)::text from app_private.area_test_people(60) w where w = pg_temp.u(31)), '0');
select pg_temp.is('the list puts the different ones first', (public.admin_area_test(60) -> 0 ->> 'differs'), 'true');
select pg_temp.is('the list has everyone who waits, once', jsonb_array_length(public.admin_area_test(60))::text, (select count(*)::text from app_private.area_test_people(60)));
select pg_temp.is('the note saves everyone the first time', app_private.area_test_note()::text, (select count(*)::text from app_private.area_test_people(60)));
select pg_temp.is('…nothing the second time', app_private.area_test_note()::text, '0');
update public.test_papers set papers = '[{"id": "papers_history", "state": "done", "label": "history"}, {"id": "papers_payslips", "state": "done", "label": "payslips"}]' where user_id = pg_temp.u(2);
select pg_temp.is('…and one row when an answer changed', app_private.area_test_note()::text, '1');
select pg_temp.is('…with no name in it', (select bool_or(l.answers ? 'name')::text from app_private.area_test_log l), 'false');
select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of the checklist, clean_for_loan, betting_line and last_check tests ──
create table if not exists public.betting_goals (user_id uuid, matter text, held_at timestamptz);
\endif

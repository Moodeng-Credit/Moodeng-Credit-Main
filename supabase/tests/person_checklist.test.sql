-- Tests for 20261226000000_one_eligibility_checklist.sql (one checklist per person, and the look before the ask).
-- Run with supabase/tests/person_checklist.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.hasnt(p_name text, p_got text, p_part text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(strpos(p_got, p_part) = 0, false), 'got ' || coalesce(p_got, 'null') || ', must not say ' || p_part) $$;
create function pg_temp.c(n int) returns jsonb language sql as $$ select public.admin_person_checklist(pg_temp.u(n)) $$;
create function pg_temp.answer(n int) returns text language sql as $$ select pg_temp.c(n) ->> 'answer' $$;
-- One line as "state: text".
create function pg_temp.line(n int, k text) returns text language sql as $$
  select (x ->> 'state') || ': ' || (x ->> 'text') from jsonb_array_elements(pg_temp.c(n) -> 'lines') x where x ->> 'key' = k $$;
-- A graded new user. Papers: {"history": "done", …}, each a state of the form's own check.
create function pg_temp.person(n int, p_papers jsonb default '{}', p_grade jsonb default '{}', p_holds jsonb default '[]', p_flags jsonb default '[]', p_score numeric default 90, p_intake jsonb default '{"purpose": {"v": "school"}}') returns void
language sql as $$
  insert into public.users (id, username, loan_access_status, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'none', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true);
  insert into public.pre_screenings (id, user_id, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', p_grade, p_score, p_intake,
          jsonb_build_object('holds', p_holds), jsonb_build_object('flags', p_flags));
  insert into public.test_papers (user_id, papers)
  select pg_temp.u(n), coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', 'papers_' || k, 'state', split_part(v, '/', 1), 'code', nullif(split_part(v, '/', 2), ''), 'days', nullif(split_part(v, '/', 3), ''),
           'label', case k when 'history' then 'One month of GCash or bank history' when 'payslips' then 'Payslips for the whole month' when 'pay_lands' then 'Where your pay arrives'
                           when 'gscore' then 'Your GScore' when 'electric' then 'Your electric bill' when 'medical' then 'The prescription or hospital bill' else 'The bill' end))
           order by o), '[]') from jsonb_each_text(p_papers) with ordinality t(k, v, o) $$;
create function pg_temp.facts(n int, f jsonb) returns void language sql as $$ insert into public.test_facts values (pg_temp.u(n), f) $$;

-- ── 1. Everything here: ready for a person's yes ──
select pg_temp.person(1, '{"history": "done", "payslips": "done"}');
select pg_temp.facts(1, '{"pay": {"payslip": {"employer": "Sample Foods"}, "landed": {"net": 1}}}');
select pg_temp.is('1 all here, nothing to look at', pg_temp.answer(1), 'ready');
select pg_temp.is('1 ID comes later', pg_temp.line(1, 'id'), 'later: checked on the loan form');
select pg_temp.is('1 job by the payslip', pg_temp.line(1, 'job'), 'done: on their payslip');
select pg_temp.is('1 pay, and it was seen arriving', pg_temp.line(1, 'pay'), 'done: payslips for the whole month: here; seen arriving in their account');
select pg_temp.is('1 history', pg_temp.line(1, 'history'), 'done: here');
select pg_temp.is('1 betting', pg_temp.line(1, 'betting'), 'done: none seen');
select pg_temp.is('1 other loans', pg_temp.line(1, 'loans'), 'done: none seen');
select pg_temp.is('1 bills', pg_temp.line(1, 'bills'), 'none: no bill asked for yet');
select pg_temp.is('1 nothing extra to look at: no such line', pg_temp.line(1, 'other'), null);
select pg_temp.hasnt('1 the employer''s name stays out', pg_temp.c(1)::text, 'Sample Foods');

-- ── 2. Papers missing, and whether we asked ──
select pg_temp.person(2, '{"history": "not_enough/short_history/12", "payslips": "missing"}');
select pg_temp.is('2 nobody asked them: it waits for us', pg_temp.answer(2), 'us');
select pg_temp.is('2 what is wrong with the history', pg_temp.line(2, 'history'), 'missing: only 12 days, asked for again');
select pg_temp.is('2 pay', pg_temp.line(2, 'pay'), 'missing: payslips for the whole month: not here yet');
select pg_temp.is('2 job waits for the pay papers', pg_temp.line(2, 'job'), 'later: only what they told us, their pay papers will show it');
select pg_temp.is('2 betting cannot be told yet', pg_temp.line(2, 'betting'), 'later: we can tell once their money history is here');
select pg_temp.is('2 the list of what is missing', pg_temp.c(2) ->> 'missing', '["one month of GCash or bank history", "payslips for the whole month"]');
insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, expires_at)
values (pg_temp.u(2), 'open', '[{"id": "papers_payslips", "label": "Payslips for the whole month"}]', 'Papers rule', now(), now(), now() + interval '7 days');
select pg_temp.is('2 asked: it waits for them', pg_temp.answer(2), 'them');
select pg_temp.is('2 the day we asked is on the line', pg_temp.line(2, 'pay'), 'missing: payslips for the whole month: not here yet, asked ' || app_private.stage_day(now()));
select pg_temp.is('2 not on a line we did not ask', pg_temp.line(2, 'history'), 'missing: only 12 days, asked for again');

-- ── 3. Things a person must look at ──
select pg_temp.person(3, '{"history": "done", "payslips": "done"}', '{"goal_check": {"goals": [{"goal": "work", "result": "contradicted"}, {"goal": "who", "result": "proven"}]}}', '["health", "costs", "no_history"]',
  '["🎰 Gambling check couldn’t read every screenshot: look at the history yourself", "income questions: Loan for an uncle who is in hospital", "linked to an account we blocked"]');
select pg_temp.facts(3, '{"finds": {"betting": [{"php": 500}], "lenders": ["Sample Cash"]}}');
select pg_temp.is('3 it needs us', pg_temp.answer(3), 'us');
select pg_temp.is('3 betting, both reasons', pg_temp.line(3, 'betting'), 'person: betting seen in what they sent; papers our betting check could not read');
select pg_temp.is('3 job', pg_temp.line(3, 'job'), 'person: two things about their work do not match');
select pg_temp.is('3 bills', pg_temp.line(3, 'bills'), 'person: nothing left after rent, bills and debts');
select pg_temp.is('3 linked', pg_temp.line(3, 'id'), 'person: linked to a bad account');
select pg_temp.is('3 a lender we saw', pg_temp.line(3, 'loans'), 'done: Sample Cash seen');
select pg_temp.is('3 health is never spelled out', pg_temp.line(3, 'other'), 'person: a warning on their page');
select pg_temp.hasnt('3 ...anywhere', lower(pg_temp.c(3)::text), 'health');
select pg_temp.hasnt('3 ...nor its paper', lower(pg_temp.c(3)::text), 'hospital');
select pg_temp.is('3 "no history" is not said when the history is here', pg_temp.line(3, 'history'), 'done: here');
update public.pre_screenings set team_decision = 'good', team_decided_by = 'AI (90/100, no red flags)', team_decided_at = now() where user_id = pg_temp.u(3);
select pg_temp.is('3 the automatic yes has looked at nobody', pg_temp.line(3, 'bills'), 'person: nothing left after rent, bills and debts');
update public.pre_screenings set team_decided_by = 'Rosa' where user_id = pg_temp.u(3);
select pg_temp.is('3 after a person''s yes it is seen', pg_temp.line(3, 'bills'), 'seen: nothing left after rent, bills and debts (a person has said yes since)');
select pg_temp.is('3 told to book a call', pg_temp.answer(3), 'them');
update public.users set video_call_starts_at = now() + interval '1 day', video_call_scheduled_at = now() where id = pg_temp.u(3);
select pg_temp.is('3 the call is booked and nothing is missing', pg_temp.answer(3), 'ready');

-- What came in after that yes is new again.
update public.test_facts set f = jsonb_set(f, '{finds,betting,0,at}', to_jsonb((now() + interval '1 day')::date::text)) where user_id = pg_temp.u(3);
select pg_temp.is('3 betting in a paper sent after the yes', pg_temp.line(3, 'betting'), 'person: betting seen in what they sent; papers our betting check could not read (a person has said yes since)');
select pg_temp.is('3 a call is booked: there a person looks', pg_temp.answer(3), 'ready');
select pg_temp.person(14, '{"history": "missing", "payslips": "done"}');
select pg_temp.facts(14, '{"pay": {"history": true}}');
select pg_temp.is('14 part of a history is here', pg_temp.line(14, 'history') || ' / ' || pg_temp.line(14, 'betting'), 'missing: part of one is here, not the whole last month / later: none seen so far, the whole month is not here');

-- ── 4. A weak interview is a person's call, and no number is given ──
select pg_temp.person(4, '{"history": "done", "payslips": "done"}', '{}', '[]', '[]', 57);
select pg_temp.is('4 not ready', pg_temp.answer(4), 'us');
select pg_temp.is('4 why', pg_temp.line(4, 'other'), 'person: weak answers in the interview');
select pg_temp.hasnt('4 the score is not in it', pg_temp.c(4)::text, '57');
update public.pre_screenings set asks = '{"_loop": {"score": 88}}' where user_id = pg_temp.u(4);
select pg_temp.is('4 good answers to our questions count', pg_temp.answer(4), 'ready');
insert into public.telegram_bot_settings values ('prescreen_auto_good_at', '95');
select pg_temp.is('4 the bar is the one the automatic yes uses', pg_temp.answer(4), 'us');
delete from public.telegram_bot_settings where key = 'prescreen_auto_good_at';

-- ── 5. Papers with us, or being read ──
select pg_temp.person(5, '{"history": "reading", "payslips": "done"}');
select pg_temp.is('5 our AI is reading', pg_temp.answer(5) || ' / ' || pg_temp.line(5, 'history'), 'system / checking: our AI is reading it');
select pg_temp.person(6, '{"history": "waiting_team", "payslips": "done", "medical": "waiting_team"}');
select pg_temp.is('6 sent, nobody looked', pg_temp.answer(6) || ' / ' || pg_temp.line(6, 'history'), 'us / person: sent, nobody has looked yet');
select pg_temp.hasnt('6 a health paper keeps its other name', lower(pg_temp.c(6)::text), 'prescription');
select pg_temp.person(7, '{"history": "done", "payslips": "missing"}', '{}', '["unproven"]');
select pg_temp.is('7 missing first, then what to look at', pg_temp.line(7, 'pay'), 'missing: payslips for the whole month: not here yet; said far more income than the proof shows');

-- ── 6. Steps with nothing to tick, a pass, another market ──
insert into public.users (id, username, loan_access_status) values (pg_temp.u(8), 'sample8', 'none'), (pg_temp.u(9), 'sample9', 'rejected');
select pg_temp.is('8 still signing up', pg_temp.answer(8) || ' ' || (pg_temp.c(8) ->> 'lines'), 'them []');
select pg_temp.is('9 turned down', pg_temp.answer(9) || ' ' || (pg_temp.c(9) ->> 'lines'), 'no []');
select pg_temp.person(10, '{"history": "missing", "payslips": "missing"}');
insert into public.paper_passes (user_id, ends_at) values (pg_temp.u(10), now() + interval '1 day');
select pg_temp.is('10 a pass: nothing is missing', pg_temp.answer(10) || ' / ' || pg_temp.line(10, 'history'), 'ready / none: let go on without it');
select pg_temp.person(11, '{"history": "done"}');
update public.users set loan_access_status = 'approved', loan_access_approved_at = now(), is_didit = 'ACTIVE' where id = pg_temp.u(11);
select pg_temp.is('11 ID checked', pg_temp.line(11, 'id'), 'done: checked');
update public.users set is_didit = 'NOT_STARTED', is_world_id = 'INACTIVE' where id = pg_temp.u(11);
select pg_temp.is('11 a word in the World ID column is not a check', pg_temp.line(11, 'id'), 'missing: not checked yet, the loan form asks for it');
select pg_temp.is('12 nobody by that id', pg_temp.c(999)::text, null);

-- ── 7. Something broken in one part never breaks the list ──
select pg_temp.person(13, '{"history": "done", "payslips": "done"}');
select pg_temp.facts(13, '"broken"');
select pg_temp.is('13 the facts cannot be read', pg_temp.line(13, 'history'), 'done: here');
update public.pre_screenings set intake_result = '"odd"', auto_check = '[]', grade = '{"goal_check": {"failed": true}}' where user_id = pg_temp.u(13);
select pg_temp.is('13 odd saved results', pg_temp.answer(13), 'ready');

-- ── 8. The look asks nobody, the ask asks once ──
select pg_temp.is('20 what is missing', public.papers_look(pg_temp.u(1002))::text, '{"on": true, "missing": ["One month of GCash or bank history", "Payslips for the whole month"], "waiting": [], "asked_before": false}');
select pg_temp.is('20 the look wrote and asked nothing', (select count(*)::text from public.test_asks), '0');
select pg_temp.is('20 the ask', (public.papers_for_prescreen(pg_temp.u(1002)) - 'proof_id')::text, '{"on": true, "asked": true, "missing": ["One month of GCash or bank history", "Payslips for the whole month"], "waiting": [], "asked_before": false}');
select pg_temp.is('20 ...with what the loan is for', (select reason from public.test_asks), 'school fees');
select pg_temp.is('20 everything here: both say so, nobody is asked', public.papers_look(pg_temp.u(1001))::text || public.papers_for_prescreen(pg_temp.u(1001))::text, '{"on": true, "missing": []}{"on": true, "missing": []}');
select pg_temp.is('20 a pass', public.papers_for_prescreen(pg_temp.u(1010))::text, '{"on": true, "missing": []}');
select pg_temp.is('20 no such interview', public.papers_for_prescreen(pg_temp.u(5555))::text, '{"on": true, "missing": [], "no_account": true}');
select pg_temp.is('20 one ask in all', (select count(*)::text from public.test_asks), '1');
select pg_temp.person(n, '{"history": "missing"}') from generate_series(22, 25) n;
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(22);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(23);
insert into public.intake_interviews (pre_screening_id, not_now_until) values (pg_temp.u(1024), current_date + 9), (pg_temp.u(1025), current_date - 9);
select pg_temp.is('22 who is not asked first', (select string_agg(coalesce(public.papers_look(pg_temp.u(1000 + n)) ->> 'skip', 'ask'), ' ' order by n) from generate_series(22, 25) n), 'closed approved closed ask');
select pg_temp.is('21 a loan for someone''s health', app_private.prescreen_reason('{"purpose": {"v": "health"}}'), 'medicine');
select pg_temp.is('21 nothing said', app_private.prescreen_reason(null), '');

-- ── 9. Every hold has words, every line a place ──
select pg_temp.is('30 no hold is left without a line', (select count(*)::text from unnest(array['health','unsure','remit','famirreg','relatives','loanloan','late','debtlate','costs','bet','betmiss','no_read','incomplete','unproven','tier1_pass','tier1_not_now']) h where app_private.checklist_key(app_private.hold_words(h)) is null), '0');
select pg_temp.is('30 where they go', (select string_agg(h || '=' || app_private.checklist_key(app_private.hold_words(h)), ' ') from unnest(array['health','unsure','remit','loanloan','late','debtlate','costs','bet','no_read','unproven','tier1_pass']) h),
  'health=other unsure=pay remit=pay loanloan=loans late=bills debtlate=bills costs=bills bet=betting no_read=pay unproven=pay tier1_pass=pay');

select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of stuck_people.test.sql ──
alter table public.users add column is_world_id text default 'INACTIVE';
alter table public.pre_screenings add column team_decided_by text, add column draft_intake jsonb, add column score numeric, add column grade jsonb;
alter table public.proof_requests add column pre_screening_id uuid;
create table public.test_facts (user_id uuid, f jsonb);
create table public.test_asks (user_id uuid, reason text);
create function app_private.person_risk_facts(p uuid) returns jsonb language sql stable as $$ select f from public.test_facts where user_id = p $$;
create function app_private.papers_pass(p uuid) returns boolean language sql stable as $$ select exists (select 1 from public.paper_passes where user_id = p and ends_at > now()) $$;
create function app_private.papers_ask(p uuid, r text, s uuid) returns uuid language sql as $$ insert into public.test_asks values (p, r) returning p $$;
\endif

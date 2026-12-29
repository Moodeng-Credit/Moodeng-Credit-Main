-- Tests for 20261225219000_stuck_people.sql (who is stuck, on what, whose move, since when).
-- Run with supabase/tests/stuck_people.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- One person's answer as "stage/whose/blocker", and their sentence.
create or replace function pg_temp.st(n int) returns text language sql as $$
  select (s->>'stage') || '/' || (s->>'whose') || '/' || (s->>'blocker') from app_private.person_stage(pg_temp.u(n)) s $$;
create or replace function pg_temp.line(n int) returns text language sql as $$ select app_private.stage_team_line(app_private.person_stage(pg_temp.u(n))) $$;
create or replace function pg_temp.since(n int) returns timestamptz language sql as $$ select (app_private.person_stage(pg_temp.u(n))->>'since')::timestamptz $$;
create or replace function pg_temp.listed(n int, p_days int default 45) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(app_private.stuck_people_rows(p_days)) x where x->>'user_id' = pg_temp.u(n)::text) $$;
create or replace function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || p_want) $$;
create or replace function pg_temp.has(p_name text, p_got text, p_part text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(strpos(p_got, p_part) > 0, false), 'got ' || coalesce(p_got, 'null') || ', want in it ' || p_part) $$;
-- "since" is this long ago (each statement has its own now(), so to the minute).
create or replace function pg_temp.age(p_name text, n int, p interval) returns void language sql as $$
  insert into results (name, ok, detail) select p_name, coalesce(abs(extract(epoch from now() - p - s)) < 60, false), 'got ' || coalesce(s::text, 'null') || ', want ' || (now() - p)::text from pg_temp.since(n) s $$;
create or replace function pg_temp.hasnt(p_name text, p_got text, p_part text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(strpos(p_got, p_part) = 0, false), 'got ' || coalesce(p_got, 'null') || ', must not say ' || p_part) $$;
create or replace function pg_temp.person(n int, p_access text default 'none') returns void language sql as $$
  insert into public.users (id, username, display_name, loan_access_status, loan_access_approved_at, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'Sample ' || n, p_access, case when p_access = 'approved' then now() - interval '20 days' end,
          now() - interval '30 days', now() - interval '30 days', now() - interval '30 days', now() - interval '30 days', true) $$;
create or replace function pg_temp.req(n int, p_age interval, p_hold text default null) returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, reason, created_at, on_hold_since, on_hold_reason)
  values (pg_temp.u(n), 'Requested', 'Unpaid', 12345, 'school', now() - p_age, case when p_hold is not null then now() - p_age end, p_hold) $$;
create or replace function pg_temp.link(n int, p_age interval, p_status text, p_sent interval, p_by text default 'Rosa', p_reviewed interval default null) returns void language sql as $$
  insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, opened_at, submitted_at, reviewed_at, expires_at, sent_via)
  values (pg_temp.u(n), p_status, '[{"id": "wallet", "label": "Your GCash screen"}]', p_by, now() - p_age, now() - p_age, now() - p_age,
          now() - p_sent, now() - p_reviewed, now() + interval '2 days', '{push}') $$;
create or replace function pg_temp.good(n int, p_age interval) returns void language sql as $$
  insert into public.pre_screenings (user_id, status, sent_at, graded_at, created_at, team_decision, team_decided_at)
  values (pg_temp.u(n), 'graded', now() - p_age - interval '1 day', now() - p_age - interval '1 day', now() - p_age - interval '2 days', 'good', now() - p_age) $$;
create or replace function pg_temp.booked(n int, p_age interval, p_by text) returns void language sql as $$
  insert into public.loan_access_requests (user_id, kind, status, created_at, decided_at, decided_by) values (pg_temp.u(n), 'call', 'expired', now() - p_age - interval '9 days', now() - p_age, p_by) $$;
create or replace function pg_temp.guard(p_on boolean) returns void language sql as $$ update public.test_guard set is_on = p_on $$;

-- ── 1. A request runs out after 7 days ──
select pg_temp.person(1, 'approved'), pg_temp.req(1, '6 days');
select pg_temp.is('0 the name of a paper never tells the team about health',
  app_private.stage_list('["Your electric bill", "The prescription or hospital bill"]'), 'electric bill and the bill this loan is for');
select pg_temp.is('0 ...also not one with other words', app_private.stage_list('["Your medical certificate"]'), 'a paper (see their page)');
select pg_temp.is('0 ...and the other names stay', app_private.stage_list('["Your latest payslip", "GCash history"]'), 'latest payslip and GCash history');
select pg_temp.is('1 a request of 6 days is on the board', pg_temp.st(1), 'board/us/not_funded');
select pg_temp.person(2, 'approved'), pg_temp.req(2, '9 days');
select pg_temp.is('1 after 7 days it ran out: their move', pg_temp.st(2), 'form/them/request_expired');
select pg_temp.age('1 since = the day it ran out', 2, '2 days');
select pg_temp.has('1 the sentence', pg_temp.line(2), 'Their request for $12345 ran out ');
select pg_temp.hasnt('1 not held: nothing about a hold', pg_temp.line(2), 'It was held');
select pg_temp.person(3, 'approved'), pg_temp.req(3, '9 days', 'awaiting_call');
select pg_temp.has('1 held when it ran out: what it waited for', pg_temp.line(3), 'no new one sent. It was held, waiting for their video call.');
select pg_temp.person(4, 'approved'), pg_temp.req(4, '9 days');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, created_at, funded_at) values (pg_temp.u(4), 'Lent', 'Unpaid', 12345, now() - interval '1 day', now() - interval '1 day');
select pg_temp.is('1 ran out, then funded: nothing is stuck', pg_temp.st(4), 'active/nobody/repaying');
select pg_temp.person(5, 'approved'), pg_temp.req(5, '9 days', 'awaiting_proof'), pg_temp.req(5, '1 day');
select pg_temp.is('1 ran out, then a newer request: the newer one counts', pg_temp.st(5), 'board/us/not_funded');
select pg_temp.person(6, 'approved'), pg_temp.req(6, '60 days');
select pg_temp.is('1 on the list only while it ran out in the last p_days', pg_temp.listed(2)::text || pg_temp.listed(6)::text || pg_temp.listed(6, 60)::text, 'truefalsetrue');

-- ── 2. The loan form: whose move, as papersCanSend ──
create or replace function pg_temp.form(n int, p_papers jsonb) returns void language sql as $$
  select pg_temp.person(n, 'approved');
  insert into public.loan_request_drafts (user_id, amount, reason, stopped_at, started_at, updated_at) values (pg_temp.u(n), 12345, 'school', 'video_answers', now() - interval '2 days', now() - interval '1 day');
  insert into public.test_papers values (pg_temp.u(n), p_papers); $$;
select pg_temp.form(10, '[{"id": "papers_history", "label": "Your GCash history", "state": "done"}, {"id": "papers_electric", "label": "Your electric bill", "state": "waiting_team"}]');
select pg_temp.is('2 a paper waits for our look, the form lets them send: their move', pg_temp.st(10), 'form/them/form_stopped_at_video_answers');
select pg_temp.guard(false);
select pg_temp.is('2 guard off: the form refuses, our move', pg_temp.st(10), 'papers/us/paper_team_check');
select pg_temp.form(11, '[{"id": "papers_electric", "label": "Your electric bill", "state": "waiting_team", "none": "said"}]');
select pg_temp.is('2 guard off, "no electric bill" still sends', pg_temp.st(11), 'form/them/form_stopped_at_video_answers');
select pg_temp.guard(true);
select pg_temp.form(12, '[{"id": "papers_history", "label": "Your GCash history", "state": "reading"}]');
select pg_temp.is('2 our AI is reading: our system', pg_temp.st(12), 'papers/system/paper_reading');
select pg_temp.form(13, '[{"id": "papers_history", "label": "Your GCash history", "state": "done", "checking": true}]');
select pg_temp.is('2 a newer send is being read: our system', pg_temp.st(13), 'papers/system/paper_reading');
select pg_temp.form(14, '[{"id": "papers_electric", "label": "Your electric bill", "state": "missing"}, {"id": "papers_history", "label": "Your GCash history", "state": "reading"}]');
select pg_temp.is('2 one paper missing: their move', pg_temp.st(14), 'papers/them/paper_missing');

-- ── 3. An answer nobody has looked at ──
select pg_temp.person(20), pg_temp.good(20, '3 days'), pg_temp.link(20, '2 days', 'submitted', '1 day');
select pg_temp.is('3 good fit, asked again, answered: our move', pg_temp.st(20), 'decision/us/answer_not_read');
select pg_temp.age('3 since = when they answered', 20, '1 day');
select pg_temp.has('3 the sentence', pg_temp.line(20), 'They answered what Rosa asked');
select pg_temp.person(21), pg_temp.good(21, '3 days'), pg_temp.link(21, '5 days', 'submitted', '4 days');
select pg_temp.is('3 the link is older than the yes: not this', pg_temp.st(21), 'book_call/them/call_not_booked');
select pg_temp.person(22, 'rejected'), pg_temp.link(22, '2 days', 'submitted', '1 day');
insert into public.state_events (user_id, kind, to_state, created_at) values (pg_temp.u(22), 'loan_access', 'rejected', now() - interval '3 days');
select pg_temp.is('3 turned down, asked again, answered: on the list', pg_temp.st(22) || pg_temp.listed(22)::text, 'decision/us/answer_not_readtrue');
select pg_temp.person(23, 'rejected'), pg_temp.link(23, '4 days', 'submitted', '3 days');
insert into public.state_events (user_id, kind, to_state, created_at) values (pg_temp.u(23), 'loan_access', 'rejected', now() - interval '2 days');
select pg_temp.is('3 turned down after the answer: stays closed', pg_temp.st(23), 'closed/nobody/rejected');
select pg_temp.form(24, '[]'), pg_temp.link(24, '2 days', 'submitted', '1 day');
select pg_temp.is('3 before an unsent form', pg_temp.st(24), 'decision/us/answer_not_read');
select pg_temp.person(25, 'approved'), pg_temp.link(25, '2 days', 'submitted', '1 day', 'Papers rule');
select pg_temp.is('3 a papers link of a request that is gone does not count', pg_temp.st(25), 'form/them/form_not_opened');
select pg_temp.person(26, 'rejected'), pg_temp.link(26, '2 days', 'submitted', '1 day');
update public.users set blocked_for_good_at = now() - interval '3 days' where id = pg_temp.u(26);
select pg_temp.is('3 blocked stays closed', pg_temp.st(26), 'closed/nobody/blocked');

-- ── 4. Our yes or no counts from the first moment we could decide ──
create or replace function pg_temp.graded(n int, p_sent interval, p_graded interval, p_reminded interval, p_retries int default 0) returns void language sql as $$
  select pg_temp.person(n);
  insert into public.pre_screenings (user_id, status, sent_at, graded_at, team_reminded_at, ai_retries, created_at) values (pg_temp.u(n), 'graded', now() - p_sent, now() - p_graded, now() - p_reminded, p_retries, now() - p_sent - interval '1 day') $$;
select pg_temp.graded(30, '20 days', '15 days', '19 days');
select pg_temp.age('4 a re-grade does not restart the wait', 30, '20 days');
select pg_temp.has('4 the sentence', pg_temp.line(30), 'Waiting 20 days for your yes or no.');
select pg_temp.graded(31, '20 days', '15 days', '18 days', 3);
select pg_temp.age('4 the AI failed first: from the first reminder to the team', 31, '18 days');
select pg_temp.graded(32, '2 hours 1 minute', '2 hours', null);
select pg_temp.age('4 one grade: from the grade', 32, '2 hours');

update public.pre_screenings set auto_check = '{"flags": ["income questions: Loan for an uncle who is in hospital"]}' where user_id = pg_temp.u(32);
select pg_temp.has('4 a health reason is never spelled out', pg_temp.line(32), 'yes or no. To look at: a warning on their page.');

-- ── 5 and 6. Inside the interview ──
create or replace function pg_temp.iv(n int, p_answers jsonb) returns uuid language sql as $$
  select pg_temp.person(n);
  insert into public.pre_screenings (user_id, status, created_at, draft_at, intake_flow, questions, draft_answers)
  values (pg_temp.u(n), 'open', now() - interval '3 days', now() - interval '2 days', true, '[{"id": "job", "kind": "job"}, {"id": "job_photo", "kind": "photo"}, {"id": "medical", "kind": "medical"}]', p_answers) returning id $$;
select pg_temp.iv(40, '{"job": 1, "job_photo": 1}') is not null as made \gset
select pg_temp.has('5 only the medical question left, no talk yet = the money questions', pg_temp.line(40), 'stopped at the money questions (2 of 3 answered');
select pg_temp.iv(41, '{"job": 1, "job_photo": 1}') as s41 \gset
insert into public.intake_interviews (pre_screening_id, updated_at) values (:'s41', now() - interval '2 days');
select pg_temp.has('5 the talk has started = the interview after them', pg_temp.line(41), 'stopped at the interview after the money questions');
select pg_temp.iv(42, '{"job": 1}') is not null as made \gset
select pg_temp.has('5 an earlier question is still open: that one', pg_temp.line(42), 'stopped at a photo');
select pg_temp.iv(43, '{"job": 1, "job_photo": 1}') as s43 \gset
insert into public.intake_interviews (pre_screening_id, updated_at, finished_at, not_now_until) values (:'s43', now(), now() - interval '2 days', current_date + 20);
select pg_temp.is('6 told "not yet": closed until that day, not on the list', pg_temp.st(43) || pg_temp.listed(43)::text, 'closed/nobody/not_yetfalse');
update public.intake_interviews set not_now_until = current_date - 2 where pre_screening_id = :'s43';
select pg_temp.is('6 the day has come: their move again', pg_temp.st(43), 'interview_open/them/questions_left');

-- ── 7. A slot nobody confirmed ──
select pg_temp.person(50), pg_temp.good(50, '20 days'), pg_temp.booked(50, '10 days', 'unconfirmed-slot-released');
select pg_temp.is('7 good fit, slot given up', pg_temp.st(50), 'book_call/them/call_slot_released');
select pg_temp.age('7 since = the day it was given up', 50, '10 days');
select pg_temp.has('7 says so', pg_temp.line(50), 'did not confirm it: the slot was given up');
select pg_temp.hasnt('7 never "none booked"', pg_temp.line(50), 'none booked');
select pg_temp.person(51), pg_temp.booked(51, '10 days', 'unconfirmed-slot-released');
update public.users set prescreen_path = false where id = pg_temp.u(51);
select pg_temp.is('7 the same off the interview path', pg_temp.st(51), 'book_call/them/call_slot_released');
select pg_temp.person(52), pg_temp.good(52, '20 days'), pg_temp.booked(52, '10 days', 'booking-cancelled');
select pg_temp.has('7 cancelled is not "did not confirm"', pg_temp.line(52), 'cancelled their call');
select pg_temp.person(53, 'approved'), pg_temp.req(53, '3 days', 'awaiting_call'), pg_temp.booked(53, '1 day', 'unconfirmed-slot-released');
select pg_temp.is('7 a held request', pg_temp.st(53), 'call/them/call_slot_released');
select pg_temp.has('7 a held request says so', pg_temp.line(53), 'they booked their first call, did not confirm it and the slot was given up');

-- ── 8. Before loan forms were saved ──
select pg_temp.has('8 approved before Nov 18: no record', app_private.stage_team_line('{"blocker": "form_not_opened", "since": "2026-10-02T03:33:00Z"}'), 'no loan request on record.');
select pg_temp.has('8 approved after: never opened', app_private.stage_team_line('{"blocker": "form_not_opened", "since": "2026-12-09T03:33:00Z"}'), 'never opened the loan form.');

-- ── 9. The second answer after "ask again" ──
insert into public.test_papers select pg_temp.u(n), '[{"id": "papers_history", "label": "Your GCash history", "state": "not_enough"}]' from generate_series(60, 62) n;
select pg_temp.person(60, 'approved'), pg_temp.req(60, '3 days', 'awaiting_proof'), pg_temp.link(60, '3 days', 'submitted', '1 day', 'Papers rule', '2 days');
select pg_temp.is('9 answered again after our look: our move', pg_temp.st(60), 'team_check/us/team_check_papers');
select pg_temp.age('9 since = the second answer', 60, '1 day');
select pg_temp.has('9 the sentence', pg_temp.line(60), 'they sent back what we asked');
select pg_temp.person(61, 'approved'), pg_temp.req(61, '3 days', 'awaiting_proof'), pg_temp.link(61, '3 days', 'submitted', '2 days', 'Papers rule', '1 day');
select pg_temp.is('9 looked at after they answered: not unread', pg_temp.st(61), 'papers/them/paper_missing');

-- ── 10. The post waits for the page ──
select pg_temp.is('10 the post starts off', (select value from public.telegram_bot_settings where key = 'stuck_post'), 'off');
select pg_temp.is('10 a switch somebody set is left alone (the file ran twice)', (select value from public.telegram_bot_settings where key = 'stuck_post_chat_id'), 'kept');

-- ── Holds, in the words of requestHoldWords.ts ──
select pg_temp.person(70, 'approved'), pg_temp.req(70, '8 days');
update public.loans set on_hold_reason = 'id_payout_in_progress' where borrower_user_id = pg_temp.u(70);
select pg_temp.is('hold: a payout is not waiting for a lender, "since" empty or not', pg_temp.st(70), 'team_check/us/team_check_id_payout_in_progress');
select pg_temp.has('hold: Moodeng is paying it out', pg_temp.line(70), 'Moodeng started paying it out');
select pg_temp.person(71, 'approved'), pg_temp.req(71, '2 days', 'rebooked');
select pg_temp.is('hold: held after they booked again = a person must look', pg_temp.st(71), 'team_check/us/team_check_rebooked');
select pg_temp.person(72, 'approved'), pg_temp.req(72, '2 days', 'something_new');
select pg_temp.has('hold: a new reason is still held', pg_temp.line(72), 'held: something new, a person must look');

-- ── The other branches: not there yet ──
select pg_temp.form(80, '[{"id": "papers_electric", "label": "Your electric bill", "state": "missing"}]');
select pg_temp.hasnt('papers they cannot get: no table yet, nothing said', pg_temp.line(80), 'cannot get');
select pg_temp.iv(81, '{"job": 1}') is not null as made \gset
select pg_temp.has('job F missing: our own guess', pg_temp.line(81), 'stopped at a photo (1 of 3 answered');
select pg_temp.person(82);
update public.users set messenger_verified_at = null where id = pg_temp.u(82);
select pg_temp.has('job F missing: Messenger', pg_temp.line(82), 'Messenger not connected.');

-- ── The other branches: there ──
create table public.paper_cant_says (user_id uuid, paper text, why text, said_at timestamptz default now());
create table public.paper_nudges (user_id uuid, kind text, proof_id uuid, sent_at timestamptz, ways text[]);
insert into public.paper_cant_says values (pg_temp.u(80), 'papers_electric', 'my landlord keeps it');
select pg_temp.form(83, '[{"id": "papers_history", "label": "Your GCash history", "state": "missing"}]');
insert into public.paper_nudges values (pg_temp.u(83), 'draft', null, now() - interval '3 hours', '{}');
select pg_temp.has('they cannot get it: in the sentence', pg_temp.line(80), 'they say they cannot get electric bill (told us ');
select pg_temp.hasnt('their own words are not in the sentence', pg_temp.line(80), 'landlord');
select pg_temp.is('their own words are in the detail', app_private.person_stage(pg_temp.u(80))->'detail'->'cannot_get_why'->>0, 'Your electric bill: my landlord keeps it');
select pg_temp.has('a paper reminder that reached nobody', pg_temp.line(83), 'nothing reached them.');
insert into public.paper_nudges values (pg_temp.u(83), 'draft', null, now() - interval '5 hours', '{push,email}');
select pg_temp.has('a paper reminder that reached them', pg_temp.line(83), '(push, email).');

create table public.test_signup (user_id uuid primary key, j jsonb);
create function app_private.signup_stuck(p uuid) returns jsonb language sql stable as $$ select j from public.test_signup where user_id = p $$;
insert into public.test_signup values
  (pg_temp.u(81), jsonb_build_object('contact', null, 'reminders', jsonb_build_object('label', 'Notifications are blocked on this phone', 'at', now()),
     'interview_screen', jsonb_build_object('label', 'Stopped at: the photo at work', 'detail', 'q:job_photo1', 'at', now() - interval '2 days'),
     'interview_problem', jsonb_build_object('label', 'Camera or microphone not allowed', 'detail', null, 'at', now() - interval '1 day'))),
  (pg_temp.u(82), jsonb_build_object('contact', jsonb_build_object('label', 'No Messenger app on this phone', 'detail', 'connect', 'at', now())));
select pg_temp.has('job F: where they stopped', pg_temp.line(81), 'Stopped at: the photo at work');
select pg_temp.has('job F: the camera', pg_temp.line(81), 'Camera or microphone not allowed');
select pg_temp.has('job F: reminders cannot reach them, call', pg_temp.line(81), 'Notifications are blocked on this phone: better to call them.');
select pg_temp.has('job F: why Messenger is not connected', pg_temp.line(82), 'Messenger not connected: No Messenger app on this phone');
update public.test_signup set j = jsonb_set(jsonb_set(j, '{interview_screen,detail}', '"call me +63 900"'), '{interview_screen,label}', '"Stopped at: call me +63 900"') where user_id = pg_temp.u(81);
select pg_temp.hasnt('job F: a made-up screen text from a phone never comes through', pg_temp.line(81), '+63 900');
update public.test_signup set j = jsonb_set(j, '{interview_screen}', jsonb_build_object('label', 'Stopped at: the job question', 'detail', 'q:job', 'at', now() - interval '4 days')) where user_id = pg_temp.u(81);
select pg_temp.hasnt('job F: a note older than their last answer is not used', pg_temp.line(81), 'the job question');
create or replace function app_private.signup_stuck(p uuid) returns jsonb language plpgsql stable as $$ begin raise exception 'broken'; end $$;
select pg_temp.has('job F broken: the list still works', pg_temp.line(81), 'stopped at a photo');

-- ── SECOND REVIEW ───────────────────────────────────────────────────────────────────────────────────
create or replace function pg_temp.event(n int, p_age interval, p_kind text) returns void language sql as $$
  insert into public.call_events values (pg_temp.u(n), p_kind, now() - p_age + interval '1 day', now() - p_age) $$;
create or replace function pg_temp.lent(n int, p_funded interval, p_repaid interval) returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, created_at, funded_at, repaid_at)
  values (pg_temp.u(n), 'Lent', case when p_repaid is null then 'Unpaid' else 'Paid' end, 12345, now() - p_funded, now() - p_funded, now() - p_repaid) $$;

-- R1. The booking log, where there is no call request
select pg_temp.person(100), pg_temp.good(100, '9 days'), pg_temp.event(100, '8 days', 'booked'), pg_temp.event(100, '6 days', 'unconfirmed');
select pg_temp.is('R1 given up, only in the booking log', pg_temp.st(100), 'book_call/them/call_slot_released');
select pg_temp.age('R1 since = the day it was given up', 100, '6 days');
select pg_temp.hasnt('R1 never "none booked"', pg_temp.line(100), 'none booked');
select pg_temp.person(101), pg_temp.good(101, '20 days'), pg_temp.booked(101, '12 days', 'unconfirmed-slot-released'), pg_temp.event(101, '3 days', 'booked');
select pg_temp.has('R1 the newer source counts: booked again after that, and gone', pg_temp.line(101), 'the call they booked');
select pg_temp.person(102), pg_temp.good(102, '20 days'), pg_temp.event(102, '12 days', 'unconfirmed'), pg_temp.booked(102, '3 days', 'booking-cancelled');
select pg_temp.has('R1 the newer source counts: cancelled after the slot given up', pg_temp.line(102), 'they cancelled their call');
select pg_temp.person(103), pg_temp.good(103, '9 days'), pg_temp.event(103, '6 days', 'unconfirmed'), pg_temp.link(103, '4 days', 'submitted', '3 days');
select pg_temp.has('R1 an unread answer says it too', pg_temp.line(103), 'did not confirm the call they booked: slot given up');

-- R2 and R3. Settled by a loan; an answer nobody looked at never goes away by itself
select pg_temp.person(110, 'approved'), pg_temp.link(110, '12 days', 'submitted', '11 days'), pg_temp.lent(110, '10 days', '1 day');
select pg_temp.is('R2 answered, funded, repaid: settled', pg_temp.st(110), 'active/nobody/no_open_loan');
select pg_temp.person(111, 'approved'), pg_temp.link(111, '12 days', 'submitted', '9 days'), pg_temp.lent(111, '10 days', '1 day');
select pg_temp.is('R2 asked before the loan, answered just after it: settled too', pg_temp.st(111), 'active/nobody/no_open_loan');
select pg_temp.person(112, 'approved'), pg_temp.lent(112, '10 days', '6 days'), pg_temp.link(112, '4 days', 'submitted', '3 days');
select pg_temp.is('R2 asked after that loan: our move', pg_temp.st(112), 'decision/us/answer_not_read');
select pg_temp.person(113, 'rejected'), pg_temp.link(113, '80 days', 'submitted', '79 days');
insert into public.state_events (user_id, kind, to_state, created_at) values (pg_temp.u(113), 'loan_access', 'rejected', now() - interval '81 days');
update public.users set created_at = now() - interval '90 days' where id = pg_temp.u(113);
select pg_temp.is('R3 an unread answer of 80 days is still our move and on the list', pg_temp.st(113) || pg_temp.listed(113)::text, 'decision/us/answer_not_readtrue');
select pg_temp.person(114, 'approved'), pg_temp.link(114, '80 days', 'submitted', '79 days'), pg_temp.lent(114, '70 days', '2 days');
update public.users set loan_access_approved_at = now() - interval '85 days' where id = pg_temp.u(114);
select pg_temp.is('R3 old and settled does not come back', pg_temp.st(114), 'active/nobody/no_open_loan');
select pg_temp.person(115, 'rejected'), pg_temp.link(115, '80 days', 'submitted', '79 days'), pg_temp.link(115, '40 days', 'open', null);
insert into public.state_events (user_id, kind, to_state, created_at) values (pg_temp.u(115), 'loan_access', 'rejected', now() - interval '81 days');
select pg_temp.is('R3 a newer link that is forgotten does not bring the older answer back', pg_temp.st(115), 'closed/nobody/rejected');
insert into public.test_papers values (pg_temp.u(116), '[{"id": "papers_history", "label": "Your GCash history", "state": "missing"}]');
select pg_temp.person(116, 'approved'), pg_temp.link(116, '15 days', 'submitted', '14 days'), pg_temp.lent(116, '13 days', '4 days'), pg_temp.req(116, '2 days', 'awaiting_proof');
select pg_temp.is('R3 a settled answer is not "they sent back what we asked" for a new request', pg_temp.st(116), 'papers/them/paper_missing');

-- R4. Older people with a booking that moved
select pg_temp.person(n) from generate_series(120, 123) n;
update public.users set created_at = now() - interval '90 days', messenger_verified_at = now() - interval '60 days', prescreen_path = false where id in (select pg_temp.u(n) from generate_series(120, 123) n);
select pg_temp.booked(120, '25 days', 'unconfirmed-slot-released'), pg_temp.booked(121, '25 days', 'booking-cancelled'), pg_temp.event(122, '25 days', 'unconfirmed');
select pg_temp.is('R4 given up, cancelled, only in the log: listed. Nothing moved: not', pg_temp.listed(120)::text || pg_temp.listed(121)::text || pg_temp.listed(122)::text || pg_temp.listed(123)::text, 'truetruetruefalse');
select pg_temp.is('R4 and only inside p_days', pg_temp.listed(120, 20)::text, 'false');

-- R5. Who cancelled
select pg_temp.person(130), pg_temp.good(130, '9 days'), pg_temp.booked(130, '5 days', 'call-cancelled by the borrower (Messenger booking bot)');
select pg_temp.has('R5 with the Messenger bot: they cancelled', pg_temp.line(130), 'they cancelled their call');
select pg_temp.age('R5 since = the day it was cancelled', 130, '5 days');
select pg_temp.person(131), pg_temp.good(131, '9 days'), pg_temp.booked(131, '5 days', 'call-cancelled by Rosa (rebook offer)');
select pg_temp.has('R5 our button: we cancelled', pg_temp.line(131), 'we cancelled their call');
select pg_temp.hasnt('R5 not "told to book a call, none booked"', pg_temp.line(131), 'told to book a call');
select pg_temp.person(132), pg_temp.booked(132, '5 days', 'Rosa (bad line)');
update public.users set prescreen_path = false where id = pg_temp.u(132);
select pg_temp.has('R5 closed by hand: we cancelled, off the interview path too', pg_temp.line(132), 'Messenger connected 30 days ago, we cancelled their call');
select pg_temp.person(133), pg_temp.good(133, '9 days'), pg_temp.booked(133, '5 days', 'cron');
select pg_temp.has('R5 a request that only ran out is not a cancelled call', pg_temp.line(133), 'told to book a call, none booked.');
select pg_temp.person(134, 'approved'), pg_temp.req(134, '3 days', 'awaiting_call'), pg_temp.booked(134, '1 day', 'call-cancelled by Rosa');
select pg_temp.has('R5 a held request', pg_temp.line(134), 'waiting for a call: we cancelled their call');

-- R6. At the Messenger step, first questions empty
create or replace function pg_temp.newcomer(n int, p_joined timestamptz, p_code timestamptz) returns void language sql as $$
  insert into public.users (id, username, email, created_at, prescreen_path) values (pg_temp.u(n), 'sample' || n, 'sample' || n || '@example.com', p_joined, true);
  insert into public.contact_verification_codes select pg_temp.u(n), p_code where p_code is not null $$;
select pg_temp.newcomer(140, now() - interval '3 days', now() - interval '2 days');
select pg_temp.is('R6 asked for a code: the Messenger step', pg_temp.st(140), 'contact/them/no_contact');
select pg_temp.age('R6 since = the code', 140, '2 days');
select pg_temp.has('R6 the sentence', pg_temp.line(140), 'Asked for a Messenger code 2 days ago, Messenger not connected.');
select pg_temp.newcomer(141, now() - interval '3 days', null);
select pg_temp.is('R6 no code: still the first questions', pg_temp.st(141), 'signup/them/first_questions');
select pg_temp.newcomer(142, '2026-11-28 03:33+00', null), pg_temp.newcomer(143, '2026-12-09 03:33+00', null);
update public.users set about_you_at = created_at where id in (pg_temp.u(142), pg_temp.u(143));
select pg_temp.hasnt('R6 joined before the household promise existed: not said', pg_temp.line(142), 'household promise');
select pg_temp.has('R6 joined after: said', pg_temp.line(143), 'the household promise is not');

-- R7. A request that ran out hides nothing
select pg_temp.form(150, '[{"id": "papers_history", "label": "Your GCash history", "state": "missing"}]'), pg_temp.req(150, '70 days');
update public.users set created_at = now() - interval '90 days' where id = pg_temp.u(150);
insert into public.income_documents values (pg_temp.u(150), now() - interval '1 day', null, 'resend', 'password_protected');
select pg_temp.is('R7 a newer form counts, and keeps them on the list', pg_temp.st(150) || pg_temp.listed(150)::text, 'papers/them/locked_pdftrue');
select pg_temp.form(151, '[]'), pg_temp.req(151, '9 days');
select pg_temp.has('R7 the old request is still named', pg_temp.line(151), 'Their last request ran out ');
select pg_temp.person(152), pg_temp.req(152, '9 days');
update public.users set video_call_starts_at = now() + interval '1 day' where id = pg_temp.u(152);
select pg_temp.is('R7 a booked call comes first', pg_temp.st(152), 'call/nobody/call_booked');
select pg_temp.person(153, 'approved'), pg_temp.req(153, '9 days', 'awaiting_call');
update public.users set video_call_starts_at = now() - interval '1 day' where id = pg_temp.u(153);
select pg_temp.is('R7 approved, the call after it has no outcome: our move', pg_temp.st(153), 'call/us/call_no_outcome');
select pg_temp.person(154, 'approved'), pg_temp.req(154, '9 days');
update public.users set video_call_starts_at = now() - interval '21 days', video_call_outcome = 'attended' where id = pg_temp.u(154);
select pg_temp.is('R7 approved: the call they were approved on hides nothing', pg_temp.st(154), 'form/them/request_expired');

-- R8. Messenger help and the sign-up email
update public.users set messenger_stuck_alerted_at = now() - interval '1 day' where id in (pg_temp.u(140), pg_temp.u(141));
select pg_temp.is('R8 the alert goes out for a code: the Messenger step, also when the code is gone', pg_temp.st(141), 'contact/them/no_contact');
select pg_temp.has('R8 help was sent or tried', pg_temp.line(141), 'Messenger help was sent or tried ');
select pg_temp.hasnt('R8 never "no reminder"', pg_temp.line(141), 'No reminder');
select pg_temp.has('R8 the first questions sentence says it the same way', app_private.stage_team_line('{"blocker": "first_questions", "since": "2026-12-09T03:33:00Z", "detail": {"help_at": "2026-12-09T03:33:00Z"}}'), 'first questions not finished. Messenger help was sent or tried Dec 9.');
select pg_temp.has('R8 Messenger step: the same', pg_temp.line(140), 'Messenger help was sent or tried ');
select pg_temp.has('R8 no email table yet: the old words', pg_temp.line(143), 'No reminder on record');
create table public.signup_email_nudges (user_id uuid, sent int, last_at timestamptz, result text);
insert into public.signup_email_nudges values (pg_temp.u(143), 1, now() - interval '1 day', 'email'), (pg_temp.u(142), 1, now() - interval '1 day', 'unreached'), (pg_temp.u(140), 1, now(), null);
select pg_temp.has('R8 the email reached them', pg_temp.line(143), '(email).');
select pg_temp.is('R8 last_told_at is set', (app_private.person_stage(pg_temp.u(143))->>'last_told_at' is not null)::text, 'true');
select pg_temp.has('R8 the email reached nobody', pg_temp.line(142), 'nothing reached them.');
select pg_temp.is('R8 no result saved: nothing claimed', app_private.person_stage(pg_temp.u(140))->>'last_told_at', null);
alter table public.signup_email_nudges rename column result to other;
select pg_temp.has('R8 the table fails: the list still works', pg_temp.line(143), 'first questions not finished');

-- R9. Nothing of the flag itself comes through. Every flag here is invented, each with a name, a number and a quote inside.
create temp table flags (flag text, want text);
insert into flags values
  ('name on the document doesn’t match (Zed Quill 98765)', 'the name on a paper does not match'),
  ('document looks fake or edited (Zed Quill 98765)', 'a paper looks fake or edited'),
  ('document tagged as AI-made', 'a paper looks made by an AI tool'),
  ('proof of income looks made by an AI tool', 'a paper looks made by an AI tool'),
  ('AI stamp on a paper, maybe a photo enhancer like Remini: ask for the original photo', 'an AI stamp on a paper, maybe only a photo enhancer'),
  ('🖨️ Printed words came out wrong: “Zedqill” for Quill 98765. AI picture tools do this. Not auto-approved; your call.', 'words printed wrong on a paper'),
  ('borrowing to repay other loans (Zed Quill 98765)', 'borrowing to repay other loans'),
  ('money is only allowance / family support (Zed Quill)', 'only allowance or family support'),
  ('possible mule / gambling account (money doesn’t fit them) (they answered: read it)', 'money that does not fit them'),
  ('payslip from their own business (self-issued, not proof) (Zed Quill)', 'a payslip from their own business'),
  ('doesn’t need a small loan (big income / just testing us) (98765)', 'may not need a small loan'),
  ('the AI red-flag check didn’t run', 'our AI check for warnings did not run'),
  ('they sent a PDF with a password and our AI has not read it', 'a locked PDF our AI has not read'),
  ('a paper they sent after applying has not been read yet', 'a paper our AI has not read'),
  ('a file they sent on Messenger or the link could not be opened', 'a file we could not open'),
  ('we could not hear their intro video, so they typed it: watch it first', 'an intro video we could not hear'),
  ('nobody on camera in an answer', 'nobody on camera in an answer'),
  ('says they urgently need the loan', 'says they urgently need the loan'),
  ('typed answers in CAPS', 'answers typed in capital letters'),
  ('job photo #1: skipped (Zed Quill was asleep)', 'a job photo they skipped'),
  ('job photo #1: LATE: sent 98m76s after the ask', 'a job photo sent late'),
  ('job photo #1: photo is older than 2 months', 'an old job photo'),
  ('job photo #1: looks made by an AI image generator', 'a job photo that looks made by an AI tool'),
  ('job photo #1: looks like a photo of a screen or a printout', 'a job photo taken of a screen or a printout'),
  ('job photo #1: Zed Quill 98765', 'a job photo'),
  ('changed the job 3 times: Zed Quill → baker → 98765', 'changed their job answer several times'),
  ('sensitive work (“Zed Quill”) — look by hand', 'work we check by hand'),
  ('OFW: no work permit checked (skipped or not seen) — ask for it', 'no work permit checked'),
  ('OFW: work permit expired, ending soon or not theirs (Zed Quill 98765)', 'a problem with their work permit'),
  ('outside the Philippines and Indonesia: internet only from ZZ, phone +987…', 'may live outside the Philippines and Indonesia'),
  ('linked to a bad account: @zedquill (Zed Quill) — same phone', 'linked to a bad account'),
  ('🎰 Betting / game money in their answers: free time “Zed Quill 98765”, earns “98765”', 'betting or game money in their answers'),
  ('🎰 Gambling in their statement: ZedQuill ×98 (98 lines)', 'betting in their history'),
  ('🎰 Small betting in their statement: ZedQuill (2 lines, 98765)', 'betting in their history'),
  ('🎰 Gambling on a paper they sent after applying: ZedQuill. Open it in their files and decide', 'maybe betting on a paper or photo'),
  ('🎰 Our backup reader saw ZedQuill on their photos. Open the photos and look', 'maybe betting on a paper or photo'),
  ('🎰 Gambling check couldn’t read every screenshot: look at the history yourself', 'papers our betting check could not read'),
  ('🎰 98 papers they sent after applying couldn’t be checked for gambling', 'papers our betting check could not read'),
  ('🎰 Couldn’t check whether they left out a photo they sent during sign-up', 'maybe a photo they left out'),
  ('income questions: Not sure how they will pay it back', 'not sure how they will pay it back'),
  ('income questions: Money from family — a person approves these for now', 'money from family'),
  ('income questions: Family money is not regular', 'family money that is not regular'),
  ('income questions: Money from other relatives — a person checks', 'money from other relatives'),
  ('income questions: Loan to pay a lending app they are late with', 'borrowing to repay other loans'),
  ('income questions: A bill is more than 2 months late', 'a bill they are months late with'),
  ('income questions: Nothing left after rent, bills and debts', 'nothing left after rent, bills and debts'),
  ('income questions: Betting above a fifth of their income', 'betting, by their own answers'),
  ('income questions: Proof could not be read', 'a proof of income we could not read'),
  ('income questions: Some answers are missing for the income the proof shows', 'income answers that are missing'),
  ('income questions: Said at least twice what the proof shows', 'said far more income than the proof shows'),
  ('income questions: No 30-day bank / e-wallet history (the statement rule is on): a person decides', 'no bank or e-wallet history'),
  ('income questions: Tier 1 (under ₱98,765 proven): the harsh check says not now', 'low income, a person decides'),
  -- health in any words, and anything not known
  ('loan for a sick family member (Zed Quill)', 'a warning on their page'),
  ('medical: aunt, Zedquillitis, loan for a coming cost', 'a warning on their page'),
  ('income questions: Loan for a family member’s health', 'a warning on their page'),
  ('may sakit ang nanay ni @zedquill, 98765 daw', 'a warning on their page'),
  ('something our check never said before: Zed Quill 98765', 'a warning on their page');
select pg_temp.is('R9 ' || left(flag, 60), app_private.stage_flag_words(flag), want) from flags;
select pg_temp.is('R9 no number, name, quote or handle in any phrase', (select count(*)::text from flags where app_private.stage_flag_words(flag) ~* 'zed|quill|[0-9“”@₱]'), '0');
select pg_temp.graded(160, '2 days', '2 days', null);
update public.pre_screenings set auto_check = '{"flags": ["linked to a bad account: @zedquill (Zed Quill) — same phone"]}' where user_id = pg_temp.u(160);
select pg_temp.has('R9 the sentence', pg_temp.line(160), 'for your yes or no. To look at: linked to a bad account.');
select pg_temp.hasnt('R9 the other borrower is not named', pg_temp.line(160), 'zedquill');

-- R10 and R11. They say they cannot get it (paper_cant_says is there since the cases above)
select pg_temp.is('R10 the only missing paper: our move', pg_temp.st(80), 'papers/us/paper_cannot_get');
select pg_temp.form(170, '[{"id": "papers_electric", "label": "Your electric bill", "state": "missing"}, {"id": "papers_history", "label": "Your GCash history", "state": "missing"}]');
insert into public.paper_cant_says values (pg_temp.u(170), 'papers_electric', 'my landlord keeps it', now() - interval '2 days');
select pg_temp.is('R10 one of two: still their move', pg_temp.st(170), 'papers/them/paper_missing');
select pg_temp.has('R10 one of two: said in the sentence', pg_temp.line(170), 'They say they cannot get: electric bill.');
insert into public.paper_cant_says values (pg_temp.u(170), 'papers_history', 'no phone', now() - interval '1 day');
select pg_temp.is('R10 both: our move', pg_temp.st(170), 'papers/us/paper_cannot_get');
select pg_temp.age('R10 since = when they said the last one', 170, '1 day');
select pg_temp.has('R10 the sentence', pg_temp.line(170), 'Loan form for $12345 not sent: they say they cannot get electric bill and GCash history (told us ');
select pg_temp.has('R10 the sentence asks for a decision', pg_temp.line(170), 'You decide what they can send instead.');
insert into public.test_papers values (pg_temp.u(171), '[{"id": "papers_electric", "label": "Your electric bill", "state": "missing"}]');
select pg_temp.person(171, 'approved'), pg_temp.req(171, '3 days', 'awaiting_proof');
insert into public.paper_cant_says values (pg_temp.u(171), 'papers_electric', 'my landlord keeps it', now() - interval '1 day');
select pg_temp.is('R10 a held request: our move', pg_temp.st(171), 'papers/us/paper_cannot_get');
select pg_temp.has('R10 a held request: the sentence', pg_temp.line(171), 'Request for $12345 held: they say they cannot get electric bill');
select pg_temp.graded(172, '20 days', '20 days', null), pg_temp.link(172, '10 days', 'open', null);
select pg_temp.is('R10 an open link: their move', pg_temp.st(172), 'asked/them/team_question_open');
insert into public.paper_cant_says values (pg_temp.u(172), 'wallet', 'no phone', now() - interval '9 days');
select pg_temp.is('R10 an open link, all of it: our move. R11: said since we asked counts', pg_temp.st(172), 'asked/us/paper_cannot_get');
select pg_temp.has('R10 an open link: the sentence', pg_temp.line(172), ': they say they cannot get GCash screen (told us ');
update public.proof_requests set items = items || '[{"id": "q_job", "kind": "question", "label": "Where do you work?"}]' where user_id = pg_temp.u(172);
select pg_temp.is('R10 an open link with a question left: their move', pg_temp.st(172), 'asked/them/team_question_open');
update public.paper_cant_says set said_at = now() - interval '8 days' where user_id = pg_temp.u(80);
select pg_temp.is('R11 the loan form: said more than 7 days ago does not count', pg_temp.st(80), 'papers/them/paper_missing');
select pg_temp.hasnt('R11 and is not said', pg_temp.line(80), 'cannot get');
update public.paper_cant_says set said_at = now() - interval '12 days' where user_id = pg_temp.u(172);
select pg_temp.hasnt('R11 a link: said before we asked and over 7 days ago does not count', pg_temp.line(172), 'cannot get');

-- ── Who our reminders cannot reach (part 3 of 20261225222000) ──
create or replace function pg_temp.row(n int) returns jsonb language sql as $$
  select x from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x->>'user_id' = pg_temp.u(n)::text $$;
create or replace function pg_temp.hand(p_name text, n int, p_want boolean) returns void language sql as $$
  insert into results (name, ok, detail)
  select p_name, coalesce((r ? 'write_by_hand') = p_want and (r->>'team_line' like '%. Our reminders cannot reach them: write to them by hand.') = p_want, false), coalesce(r::text, 'not listed')
    from (select pg_temp.row(n) as r) x $$;
create or replace function pg_temp.asked(n int, p_age interval) returns void language sql as $$
  insert into public.pre_screenings (user_id, status, sent_at, graded_at, created_at) values (pg_temp.u(n), 'graded', now() - interval '6 days', now() - interval '6 days', now() - interval '7 days');
  select pg_temp.person(n), pg_temp.link(n, p_age, 'open', null) $$;
select pg_temp.asked(n, '30 hours') from generate_series(200, 212) n;
select pg_temp.hand('H no way at all, a day after we asked: by hand', 200, true);
select pg_temp.is('H their step and whose move stay', pg_temp.st(200), 'asked/them/team_question_open');
select pg_temp.is('H one row, not two', (select count(*)::text from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x->>'user_id' = pg_temp.u(200)::text), '1');
update public.users set email = 'ana@example.com' where id = pg_temp.u(201);
select pg_temp.hand('H a real email reaches them', 201, false);
update public.users set email = k || '_0000@moodeng.app' from (values (202, 'guest'), (203, 'tiktok'), (204, 'facebook'), (205, 'phone')) v(n, k) where id = pg_temp.u(n);
select pg_temp.hand('H a made-up address does not: ' || n, n, true) from generate_series(202, 205) n;
select pg_temp.is('H ...and is not shown as an email way: ' || n, pg_temp.row(n)->'reach'->>'email', 'false') from generate_series(202, 205) n;
update public.users set chat_id = '1' where id in (pg_temp.u(206), pg_temp.u(207));
update public.users set notif_account_activity = false where id = pg_temp.u(207);
select pg_temp.hand('H Telegram reaches them', 206, false), pg_temp.hand('H Telegram with account messages off does not', 207, true);
insert into public.push_subscriptions values (pg_temp.u(208), 0, now(), now());
select pg_temp.hand('H push reaches them', 208, false);
update public.users set messenger_psid = 'made-up-' || right(id::text, 3) where id in (pg_temp.u(209), pg_temp.u(210));
insert into public.messenger_contact_events values (pg_temp.u(209), 'made-up-209', 'message', now() - interval '2 hours'), (pg_temp.u(210), 'made-up-210', 'message', now() - interval '2 days');
select pg_temp.hand('H Messenger is open', 209, false), pg_temp.hand('H Messenger is closed', 210, true);
update public.proof_requests set reminded_at = now() - interval '2 hours' where user_id = pg_temp.u(211);
select pg_temp.hand('H our last word is 2 hours old: not yet', 211, false);
update public.proof_requests set status = 'submitted', submitted_at = now() where user_id = pg_temp.u(212);
select pg_temp.hand('H they answered', 212, false);
select pg_temp.asked(213, '20 hours'), pg_temp.hand('H asked 20 hours ago: not yet', 213, false);
select pg_temp.person(214, 'approved'), pg_temp.req(214, '2 days', 'awaiting_proof'), pg_temp.link(214, '30 hours', 'open', null);
insert into public.test_papers values (pg_temp.u(214), '[{"id": "papers_electric", "label": "Your electric bill", "state": "missing"}]');
select pg_temp.is('H a held request: their move', pg_temp.st(214), 'papers/them/paper_missing');
select pg_temp.hand('H a held request that waits for the link: by hand too', 214, true);

-- ── The list as a whole ──
select pg_temp.is('no row without a sentence or a day', (select count(*)::text from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x->>'since' is null or coalesce(x->>'team_line', '') = '' or x->>'team_line' like 'Stage:%'), '0');
select pg_temp.is('our move first, then our system, then theirs, then booked calls', (select string_agg(w, ',') from (select x->>'whose' as w, min(o) as o from jsonb_array_elements(app_private.stuck_people_rows(45)) with ordinality t(x, o) group by 1 order by 2) z), 'us,system,them,nobody');

-- ── 20261228130000: graded, no yes or no yet, whatever its age ──
create or replace function pg_temp.old_graded(n int, p_access text, p_decision text) returns void language sql as $$
  select pg_temp.person(n, p_access);
  update public.users set created_at = now() - interval '90 days' where id = pg_temp.u(n);
  insert into public.pre_screenings (user_id, status, sent_at, graded_at, created_at, team_decision, team_decided_at)
  values (pg_temp.u(n), 'graded', now() - interval '80 days', now() - interval '80 days', now() - interval '81 days', p_decision,
          case when p_decision is not null then now() - interval '79 days' end) $$;
select pg_temp.old_graded(901, 'none', null), pg_temp.old_graded(902, 'rejected', null), pg_temp.old_graded(903, 'none', 'not_fit');
select pg_temp.is('undecided for 80 days: our move', pg_temp.st(901), 'decision/us/team_decision');
select pg_temp.is('...and still on the list; rejected or not fit is not', pg_temp.listed(901)::text || pg_temp.listed(902)::text || pg_temp.listed(903)::text, 'truefalsefalse');

select 'FAIL ' || name || ' | ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema private; create schema auth; create schema cron;
create function auth.role() returns text language sql stable as $$ select 'service_role'::text $$;
create function private.current_user_is_admin() returns boolean language sql stable as $$ select true $$;
create table auth.users (id uuid, last_sign_in_at timestamptz);
create function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;
create function cron.unschedule(text) returns boolean language sql as $$ select true $$;
create table public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz default now());
insert into public.telegram_bot_settings values ('stuck_post_chat_id', 'kept');
create table public.users (id uuid primary key, username text, display_name text, facebook_name text, email text, is_test boolean, user_role text, market text,
  account_status text default 'active', loan_access_status text default 'none', loan_access_approved_at timestamptz, loan_access_reject_reason text, loan_access_retry_at timestamptz,
  blocked_for_good_at timestamptz, ghosted_at timestamptz, is_didit text, prescreen_path boolean, created_at timestamptz default now(),
  messenger_verified_at timestamptz, whatsapp_verified_at timestamptz, messenger_psid text, whatsapp_contact_id text, viber_number text, chat_id text,
  notif_push boolean, notif_whatsapp boolean, notif_viber boolean, notif_account_activity boolean, email_unsubscribed_at timestamptz, about_you_at timestamptz, household_pledge_at timestamptz, contact_step_skipped_at timestamptz, messenger_stuck_alerted_at timestamptz,
  prescreen_start_nudged_at timestamptz, prescreen_start_nudge_result text, prescreen_start_nudges int,
  video_call_starts_at timestamptz, video_call_outcome text, video_call_scheduled_at timestamptz, video_call_confirmed_at timestamptz, video_call_outcome_at timestamptz);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, name text, status text, created_at timestamptz default now(), sent_at timestamptz, draft_at timestamptz,
  graded_at timestamptz, team_decision text, team_decided_at timestamptz, team_rejected_at timestamptz, team_reminded_at timestamptz, ai_retries int default 0, ai_retried_at timestamptz,
  good_sms_result text, good_sms_at timestamptz, book_nudge_result text, book_nudged_at timestamptz, book_nudges int, asks jsonb, auto_check jsonb, intake_result jsonb, intake jsonb, intake_flow boolean,
  followup_sent_at timestamptz, followup_nudged_at timestamptz, followup_questions jsonb, questions jsonb, draft_answers jsonb, intake_remind_result text, intake_reminded_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, repayment_status text, loan_amount numeric, reason text, is_test boolean, created_at timestamptz,
  due_date timestamptz, funded_at timestamptz, repaid_at timestamptz, refunded_at timestamptz, on_hold_since timestamptz, on_hold_reason text);
create table public.loan_request_drafts (user_id uuid, amount numeric, reason text, stopped_at text, started_at timestamptz, updated_at timestamptz, sent_at timestamptz);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, status text, items jsonb, created_by text, created_at timestamptz, sent_at timestamptz, opened_at timestamptz,
  reminded_at timestamptz, last_call_at timestamptz, declined_at timestamptz, submitted_at timestamptz, reviewed_at timestamptz, expires_at timestamptz, sent_via text[]);
create table public.intake_interviews (pre_screening_id uuid, updated_at timestamptz, finished_at timestamptz, not_now_until date);
create table public.call_events (user_id uuid, kind text, call_at timestamptz, recorded_at timestamptz);
create table public.loan_access_requests (user_id uuid, kind text, status text, created_at timestamptz, decided_at timestamptz, decided_by text);
create table public.state_events (user_id uuid, kind text, to_state text, created_at timestamptz);
create table public.auth_ip_log (user_id uuid, last_seen_at timestamptz);
create table public.messenger_contact_events (user_id uuid, contact_id text, kind text, occurred_at timestamptz);
create table public.income_documents (user_id uuid, created_at timestamptz, decision text, verdict text, resend_reason text);
create table public.push_subscriptions (user_id uuid, failure_count int, last_success_at timestamptz, created_at timestamptz);
create table public.paper_passes (user_id uuid, cancelled_at timestamptz, ends_at timestamptz);
create table public.signup_no_papers_steps (user_id uuid, sent_at timestamptz, voided_at timestamptz, ways text[]);
create table public.contact_verification_codes (user_id uuid, created_at timestamptz default now());
create table public.admin_users (user_id uuid, active boolean);
-- The loan form's own check, as a table: one row per person.
create table public.test_papers (user_id uuid, papers jsonb);
create table public.test_guard (is_on boolean);
insert into public.test_guard values (true);
create function app_private.papers_rule_on() returns boolean language sql stable as $$ select true $$;
create function app_private.proof_guard_settings() returns table (is_on boolean) language sql stable as $$ select is_on from public.test_guard $$;
create function app_private.paper_states(p uuid, r text) returns jsonb language sql stable as $$ select papers from public.test_papers where user_id = p $$;
create function app_private.papers_with_questions(p uuid, x jsonb) returns jsonb language sql stable as $$ select x $$;
create function app_private.papers_with_names(p uuid, x jsonb) returns jsonb language sql stable as $$ select x $$;
create function app_private.paper_of_item(i jsonb) returns text language sql stable as $$ select i ->> 'id' $$;
create function app_private.link_pdf_waits(p uuid) returns uuid language sql stable as $$ select null::uuid $$;
create function app_private.pre_screening_call(p jsonb) returns void language sql as $$ select $$;
\endif

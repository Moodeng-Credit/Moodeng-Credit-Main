-- Tests for 20261225212000_my_next_step.sql (the borrower's own "next step" card).
-- Run with supabase/tests/my_next_step.sh. Expected last line "N/N passed". Made-up people only.
-- app_private.person_stage has its own tests (stuck_people.test.sql): here it answers what the test tells it to.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- What person n reads.
create function pg_temp.ask(n int) returns jsonb language plpgsql as $$
begin
  perform set_config('test.uid', pg_temp.u(n)::text, false);
  return public.my_next_step();
end $$;
create function pg_temp.step(n int) returns text language sql as $$ select coalesce(pg_temp.ask(n)->>'step', 'none') $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
-- What person_stage says about them.
create function pg_temp.stage(n int, p_stage text, p_whose text, p_blocker text, p_detail jsonb default '{}') returns void language sql as $$
  delete from public.test_stage where user_id = pg_temp.u(n);
  insert into public.test_stage values (pg_temp.u(n), jsonb_build_object('stage', p_stage, 'whose', p_whose, 'blocker', p_blocker, 'since', now() - interval '2 days', 'detail', p_detail)) $$;
create function pg_temp.person(n int, p_access text default 'none', p_call interval default null, p_outcome text default null) returns void language sql as $$
  insert into public.users (id, loan_access_status, video_call_starts_at, video_call_outcome) values (pg_temp.u(n), p_access, now() + p_call, p_outcome) $$;
create function pg_temp.req(n int, p_age interval, p_hold text default null, p_due interval default interval '20 days') returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, created_at, due_date, on_hold_since, on_hold_reason)
  values (pg_temp.u(n), 'Requested', 'Unpaid', 12345, now() - p_age, now() + p_due, case when p_hold is not null then now() - p_age end, p_hold) $$;
-- "Nothing to say": the same answer, whatever the reason is.
create function pg_temp.nothing() returns text language sql immutable as $$ select '{"on": true, "stage": "active", "whose": "nobody", "step": null}'::jsonb::text $$;

-- ── An interview they left: 20 hours ──
select pg_temp.person(1), pg_temp.person(2), pg_temp.person(3), pg_temp.person(4);
select pg_temp.stage(n, 'interview_open', 'them', 'questions_left', '{"part": "questions", "answered": 4, "total": 9}') from generate_series(1, 4) n;
insert into public.pre_screenings (user_id, status, created_at) values
  (pg_temp.u(1), 'open', now() - interval '19 hours'),
  (pg_temp.u(2), 'open', now() - interval '21 hours'),
  (pg_temp.u(3), 'open', now() - interval '9 days'), (pg_temp.u(3), 'open', now() - interval '2 hours'),
  (pg_temp.u(4), 'graded', now() - interval '2 hours');
select pg_temp.is('interview under 20 hours: finish it', pg_temp.step(1), 'finish_interview');
select pg_temp.is('interview under 20 hours: how far they are', (pg_temp.ask(1)->'progress')::text, '{"done": 4, "total": 9}');
select pg_temp.is('interview over 20 hours: start again', pg_temp.step(2), 'start_interview');
select pg_temp.is('interview over 20 hours: no count', (pg_temp.ask(2) ? 'progress')::text, 'false');
select pg_temp.is('an old one and a new one: the new one counts', pg_temp.step(3), 'finish_interview');
select pg_temp.is('only an open one counts', pg_temp.step(4), 'start_interview');
select pg_temp.stage(1, 'interview_open', 'them', 'nothing_answered', '{"part": "questions", "answered": 0, "total": 9}');
select pg_temp.is('nothing answered yet: start', pg_temp.step(1), 'start_interview');

-- ── An answer nobody has read ──
select pg_temp.person(10, 'rejected'), pg_temp.person(11), pg_temp.person(12), pg_temp.person(13, 'none', '1 day'), pg_temp.person(14, 'none', '-3 days'),
       pg_temp.person(15, 'approved'), pg_temp.person(16, 'approved'), pg_temp.person(17), pg_temp.person(18, 'none', '-3 hours');
select pg_temp.stage(n, 'decision', 'us', 'answer_not_read', jsonb_build_object('after', a))
  from (values (10, 'rejected'), (11, 'ghosted'), (12, 'good'), (13, 'good'), (14, 'good'), (15, 'approved'), (16, 'approved'), (17, 'not_fit'), (18, 'good')) v(n, a);
insert into public.loan_request_drafts (user_id, amount, stopped_at, updated_at) values (pg_temp.u(16), 12345, 'reason', now() - interval '1 day');
select pg_temp.is('unread answer after a no: we got it', pg_temp.step(10), 'answers_in');
select pg_temp.is('unread answer after ghosted: we got it', pg_temp.step(11), 'answers_in');
select pg_temp.is('unread answer after good, no call: book it', pg_temp.step(12), 'book_call');
select pg_temp.is('unread answer after good: their move', pg_temp.ask(12)->>'whose', 'them');
select pg_temp.is('unread answer after good, call tomorrow: the call', pg_temp.step(13), 'call_booked');
select pg_temp.is('unread answer after good, call 3 hours ago: ours to sort out', pg_temp.step(18), 'call_over');
select pg_temp.is('unread answer after good, call 3 days ago: a new time', pg_temp.step(14), 'call_again');
select pg_temp.is('unread answer after approved: the form', pg_temp.step(15), 'request');
select pg_temp.is('unread answer after approved, unsent request: finish it', pg_temp.step(16), 'finish_request');
select pg_temp.is('unread answer after anything else: no card', pg_temp.step(17), 'none');

-- ── A call that passed and nobody marked ──
select pg_temp.person(20, 'none', '-2 days'), pg_temp.person(21, 'none', '-20 hours'), pg_temp.person(22, 'pending', '-2 days'), pg_temp.person(23, 'none', '-2 days', 'no_show');
select pg_temp.stage(n, 'call', 'us', 'call_no_outcome') from generate_series(20, 23) n;
select pg_temp.is('call over a day ago: a new time', pg_temp.step(20), 'call_again');
select pg_temp.is('call over a day ago: their move', pg_temp.ask(20)->>'whose', 'them');
select pg_temp.is('booking names no step', pg_temp.ask(20)->>'link', '/onboarding/connect');
select pg_temp.is('call under a day ago: ours', pg_temp.step(21), 'call_over');
select pg_temp.is('call over a day ago, our team has their case', pg_temp.step(22), 'call_over');
select pg_temp.is('only a marked no-show is "we missed you"', pg_temp.step(23), 'rebook_call');

-- ── Through the gate: no sign-up, Messenger, interview or call step ──
insert into public.users (id, loan_access_status, is_didit) select pg_temp.u(n), 'none', 'ACTIVE' from generate_series(30, 36) n;
insert into public.users (id, loan_access_status) select pg_temp.u(n), 'none' from generate_series(40, 46) n;
insert into public.pre_screenings (user_id, status) values (pg_temp.u(33), 'open'), (pg_temp.u(43), 'open');
update public.users set video_call_starts_at = now() + interval '1 day' where id in (pg_temp.u(35), pg_temp.u(45));
update public.users set video_call_starts_at = now() - interval '1 hour', video_call_outcome = 'attended' where id in (pg_temp.u(36), pg_temp.u(46));
select pg_temp.stage(k + i, st, wh, b)
  from (values (30), (40)) g(k), (values (0, 'signup', 'them', 'first_questions'), (1, 'contact', 'them', 'no_contact'), (2, 'interview_start', 'them', 'not_started'),
    (3, 'interview_open', 'them', 'questions_left'), (4, 'book_call', 'them', 'call_not_booked'), (5, 'call', 'nobody', 'call_booked'), (6, 'call', 'us', 'call_done_no_decision')) v(i, st, wh, b);
select pg_temp.is('ID checked, ' || st || ': no card', pg_temp.step(30 + i), 'none'), pg_temp.is('not through the gate, ' || st, pg_temp.step(40 + i), want)
  from (values (0, 'signup', 'finish_signup'), (1, 'contact', 'connect'), (2, 'interview not started', 'start_interview'), (3, 'interview open', 'finish_interview'),
    (4, 'no call', 'book_call'), (5, 'call booked', 'call_booked'), (6, 'call done', 'call_done')) v(i, st, want);
select pg_temp.person(50, 'approved'), pg_temp.req(50, '1 day', 'awaiting_call');
select pg_temp.stage(50, 'call', 'them', 'call_not_booked', '{"request_id": "x"}');
select pg_temp.is('a held request waits for a call: the step stays', pg_temp.step(50), 'book_call');
-- ID checked, but our team said yes to a call only (call_comes_first): the call steps show, nothing else of sign-up does.
insert into public.test_call_first select pg_temp.u(30 + i) from generate_series(1, 6) i;
select pg_temp.is('ID checked, call first, ' || st || ': the call is their step', pg_temp.step(30 + i), want)
  from (values (4, 'no call', 'book_call'), (5, 'call booked', 'call_booked'), (6, 'call done', 'call_done')) v(i, st, want);
select pg_temp.is('ID checked, call first: no interview step', pg_temp.step(33), 'none');
delete from public.test_call_first;
select pg_temp.is('and is booked on the request itself', pg_temp.ask(50)->>'link', '/request-board?highlight=' || (select id from public.loans where borrower_user_id = pg_temp.u(50)));

-- ── Holds nobody hears about here ──
select pg_temp.person(n, 'approved') from generate_series(60, 66) n;
select pg_temp.req(60, '1 day', 'team_hidden'), pg_temp.req(61, '1 day', 'risk_stop'), pg_temp.req(62, '1 day', 'not_sent'), pg_temp.req(63, '1 day', 'team_check'),
       pg_temp.req(64, '1 day', 'paid_scammer'), pg_temp.req(65, '1 day'), pg_temp.req(66, '1 day', '');
select pg_temp.stage(n, 'team_check', 'us', 'team_check', '{"request_id": "x"}') from generate_series(60, 64) n;
select pg_temp.stage(65, 'board', 'us', 'not_funded', '{"request_id": "x"}'), pg_temp.stage(66, 'board', 'us', 'not_funded', '{"request_id": "x"}');
insert into public.test_info values (pg_temp.u(61), '{"token": "made-up", "items": [{"label": "Your latest payslip"}]}');
select pg_temp.is(h || ': nothing to say, not even an open question', pg_temp.ask(n)::text, pg_temp.nothing()) from (values (60, 'team_hidden'), (61, 'risk_stop'), (62, 'not_sent')) v(n, h);
select pg_temp.stage(60, 'active', 'nobody', 'repaying');
select pg_temp.is('the same answer as someone with nothing to do', pg_temp.ask(60)::text, pg_temp.nothing());
select pg_temp.is(h || ': our team is checking', pg_temp.step(n), 'team_check') from (values (63, 'team_check'), (64, 'paid_scammer'), (66, 'a hold without a reason, said to be on the board')) v(n, h);
select pg_temp.is('no hold: on the board', pg_temp.step(65), 'on_board');
select pg_temp.is('a hold reason never leaves the server', (pg_temp.ask(64)::text ~ 'scam|hold')::text, 'false');
select pg_temp.person(67, 'approved'), pg_temp.req(67, '3 days', 'risk_stop'), pg_temp.req(67, '1 day');
select pg_temp.stage(67, 'board', 'us', 'not_funded', '{"request_id": "x"}');
select pg_temp.is('only the newest request counts', pg_temp.step(67), 'on_board');

-- ── Past its due day, or over 7 days old ──
select pg_temp.person(n, 'approved') from generate_series(70, 72) n;
select pg_temp.req(70, '3 days', null, '-2 days'), pg_temp.req(71, '3 days', 'team_check', '-2 days'), pg_temp.req(72, '8 days');
select pg_temp.stage(70, 'board', 'us', 'not_funded', '{"request_id": "x"}'), pg_temp.stage(71, 'team_check', 'us', 'team_check', '{"request_id": "x"}'), pg_temp.stage(72, 'board', 'us', 'not_funded', '{"request_id": "x"}');
select pg_temp.is('past its due day: not on the board', pg_temp.step(70), 'none');
select pg_temp.is('past its due day: nobody is checking it', pg_temp.step(71), 'none');
select pg_temp.is('over 7 days old: not on the board', pg_temp.step(72), 'none');

-- ── They can't get a paper ──
select pg_temp.person(80), pg_temp.stage(80, 'asked', 'us', 'paper_cannot_get');
insert into public.test_info values (pg_temp.u(80), '{"token": "made-up", "items": [{"label": "Your electric bill"}]}');
select pg_temp.is('can''t get it: our turn', pg_temp.step(80) || ' ' || (pg_temp.ask(80)->>'whose'), 'cannot_get us');
select pg_temp.is('can''t get it: not asked for again', (pg_temp.ask(80)->'items')::text, '[]');
select pg_temp.stage(80, 'asked', 'them', 'team_question_open');
select pg_temp.is('else it is their turn, by name', pg_temp.step(80) || ' ' || (pg_temp.ask(80)->'items'->0->>'label'), 'answer Your electric bill');

-- ── Closed, and an old loan ──
select pg_temp.person(n, 'rejected') from generate_series(90, 94) n;
select pg_temp.stage(n, 'closed', 'nobody', 'rejected') from generate_series(90, 94) n;
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, funded_at) select pg_temp.u(900 + n), pg_temp.u(n), 'Lent', case n when 93 then 'Unpaid' else 'Paid' end, 12345, now() from generate_series(91, 94) n;
insert into public.old_loan_plans (id, user_id, status, owed) values (pg_temp.u(992), pg_temp.u(92), 'active', 2), (pg_temp.u(993), pg_temp.u(93), 'active', 2), (pg_temp.u(994), pg_temp.u(94), 'active', 2);
insert into public.old_loan_plan_loans values (pg_temp.u(992), 1), (pg_temp.u(994), 2);
select pg_temp.is(what, pg_temp.ask(n)->>'closed_kind', want) from (values (90, 'never borrowed', 'applied'), (91, 'repaid', 'repaid'), (92, 'an old loan still being paid off', 'old_loan'),
  (93, 'a loan still out goes first', 'owing'), (94, 'an old loan paid off', 'repaid')) v(n, what, want);

-- ── Our turn, and a paper of theirs is missing (20261227110000) ──
select pg_temp.person(n) from generate_series(110, 121) n;
update public.users set video_call_starts_at = now() - interval '20 hours', video_call_outcome = case id when pg_temp.u(116) then 'attended' end where id in (pg_temp.u(116), pg_temp.u(117));
select pg_temp.stage(n, 'decision', 'us', 'team_decision') from generate_series(110, 121) n;
select pg_temp.stage(112, 'grading', 'system', 'grading'), pg_temp.stage(116, 'call', 'us', 'call_done_no_decision'), pg_temp.stage(117, 'call', 'us', 'call_no_outcome'),
       pg_temp.stage(118, 'decision', 'us', 'answer_not_read', '{"after": "rejected"}');
insert into public.test_rows select pg_temp.u(n), '[{"id": "papers_history", "label": "One month of GCash or bank history", "tone": "done", "state": "done", "done": true},
  {"id": "papers_payslips", "label": "Payslips for the whole month", "hint": "Both payslips", "tone": "theirs", "state": "missing", "done": false},
  {"id": "papers_bill", "label": "The bill", "hint": "A photo of it", "tone": "theirs", "state": "not_enough", "code": "unreadable", "done": false}]' from generate_series(110, 121) n;
update public.test_rows set rows = '[{"id": "papers_history", "label": "One month of GCash or bank history", "tone": "done", "state": "done"}, {"id": "papers_bill", "label": "The bill", "tone": "ours", "state": "waiting_team"}]' where user_id = pg_temp.u(111);
select pg_temp.is('a paper is missing: their turn', pg_temp.step(110) || ' ' || (pg_temp.ask(110)->>'whose') || ' ' || (pg_temp.ask(110)->>'link') || ' ' || (pg_temp.ask(110)->>'blocker'), 'answer them /papers paper_missing');
select pg_temp.is('by name, with what to send, and no reason', (pg_temp.ask(110)->'items')::text,
  '[{"hint": "Both payslips", "kind": "paper", "label": "Payslips for the whole month"}, {"hint": "A photo of it", "kind": "paper", "label": "The bill"}]'::jsonb::text);
select pg_temp.is('next to what we have', (pg_temp.ask(110)->'have')::text, '[{"label": "One month of GCash or bank history", "state": "done"}]'::jsonb::text);
select pg_temp.is('no "usually within"', (pg_temp.ask(110) ? 'usual_days')::text, 'false');
select pg_temp.is('nothing of theirs is missing: our turn', pg_temp.step(111) || ' ' || (pg_temp.ask(111)->>'whose'), 'reading us');
select pg_temp.is('our AI still reads the interview: not yet', pg_temp.step(112), 'reading');
insert into public.proof_requests (user_id, status, token, items) values (pg_temp.u(113), 'submitted', 'sent-and-not-looked-at', '[]');
select pg_temp.is('something they sent waits for our team: that first', pg_temp.step(113), 'reading');
insert into public.paper_cant_says values (pg_temp.u(114), 'papers_payslips', 'made-up reason', now() - interval '20 days'), (pg_temp.u(115), 'papers_payslips', '', now()), (pg_temp.u(115), 'papers_bill', '', now()),
  (pg_temp.u(121), 'papers_payslips', '', now() - interval '91 days');
select pg_temp.is('a paper they can''t get is not asked for', (pg_temp.ask(114)->'items'->0->>'label') || ' ' || jsonb_array_length(pg_temp.ask(114)->'items'), 'The bill 1');
select pg_temp.is('they can''t get any of it: our turn', pg_temp.step(115), 'reading');
select pg_temp.is('said over 90 days ago: asked again', jsonb_array_length(pg_temp.ask(121)->'items')::text, '2');
select pg_temp.is('after the call too', pg_temp.step(116) || ' ' || (pg_temp.ask(116)->>'whose'), 'answer them');
select pg_temp.is('and when nobody wrote down the call', pg_temp.step(117) || ' ' || (pg_temp.ask(117)->>'whose'), 'answer them');
select pg_temp.is('after a no: never asked by the card', pg_temp.step(118), 'answers_in');
create function pg_temp.open(n int) returns text language plpgsql as $$ begin perform set_config('test.uid', pg_temp.u(n)::text, false); return public.open_my_papers()->>'token'; end $$;
create function pg_temp.links(n int) returns bigint language sql as $$ select count(*) from public.proof_requests where user_id = pg_temp.u(n) $$;
select pg_temp.is('nothing to send: no link', coalesce(pg_temp.open(111), 'none') || ' ' || pg_temp.links(111), 'none 0');
select pg_temp.is('another step: no link', coalesce(pg_temp.open(1), 'none') || ' ' || pg_temp.links(1), 'none 0');
select pg_temp.is('something waits for our team: no second link', coalesce(pg_temp.open(113), 'none') || ' ' || pg_temp.links(113), 'none 1');
create temp table opened as select pg_temp.open(110) as token;
select pg_temp.is('one link, the papers rule''s own, with both papers', (select k.created_by || ' ' || k.status || ' ' || (k.token = o.token) || ' ' || array_to_string(k.told_papers, '+') from public.proof_requests k, opened o where k.user_id = pg_temp.u(110)),
  'Papers rule open true papers_payslips+papers_bill');
select pg_temp.is('what it asks', (select items::text from public.proof_requests where user_id = pg_temp.u(110)),
  '[{"id": "papers_payslips", "kind": "proof", "hint": "Both payslips", "label": "Payslips for the whole month"}, {"id": "papers_bill", "kind": "proof", "hint": "A photo of it", "label": "The bill"}]'::jsonb::text);
select pg_temp.is('it ticks what we have', (select count(*) from public.proof_requests k, jsonb_array_elements(k.papers) x where k.user_id = pg_temp.u(110) and x->>'done' = 'true')::text, '1');
select pg_temp.is('nobody was messaged: not marked as sent', (select (sent_at is null)::text from public.proof_requests where user_id = pg_temp.u(110)), 'true');
-- the link is open now, so they stand at "asked"
select pg_temp.stage(110, 'asked', 'them', 'team_question_open');
insert into public.test_info select pg_temp.u(110), jsonb_build_object('token', token, 'items', '[{"label": "The bill"}]'::jsonb) from opened;
select pg_temp.is('a second tap: the same link', (select (pg_temp.open(110) = token)::text from opened) || ' ' || pg_temp.links(110), 'true 1');
select pg_temp.is('who may call it', has_function_privilege('anon', 'public.open_my_papers()', 'execute')::text || ' ' || has_function_privilege('authenticated', 'public.open_my_papers()', 'execute')::text
  || ' ' || has_function_privilege('authenticated', 'app_private.owed_papers(uuid, jsonb)', 'execute')::text, 'false true false');

-- ── moodeng.app/papers with a link of our team open (20261227220000): what is missing goes on that link ──
select pg_temp.person(n) from generate_series(130, 145) n;
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(141);
insert into public.state_events values (pg_temp.u(141), 'loan_access', 'rejected', now() - interval '3 days');
select pg_temp.stage(n, 'asked', 'them', 'team_question_open') from generate_series(130, 145) n;
insert into public.test_rows select pg_temp.u(n), '[{"id": "papers_history", "label": "One month of GCash or bank history", "hint": "The last 30 days", "tone": "theirs", "state": "missing", "done": false},
  {"id": "papers_payslips", "label": "Proof of what you earn", "tone": "done", "state": "done", "done": true},
  {"id": "papers_bill", "label": "The bill", "hint": "A photo of it", "tone": "theirs", "state": "missing", "done": false},
  {"id": "papers_electric", "label": "Your electric bill", "tone": "ours", "state": "waiting_team", "done": false}]' from generate_series(130, 145) n;
-- A link of our team, as the admin page makes it, and the same person's card (my_info_needed answers with that link).
create function pg_temp.link(n int, p_items jsonb, p_by text default 'made-up admin', p_expires interval default '10 days') returns void language sql as $$
  insert into public.proof_requests (user_id, token, items, created_by, sent_at, expires_at) values (pg_temp.u(n), 'team-link-' || n, p_items, p_by, now() - interval '1 hour', now() + p_expires);
  insert into public.test_info values (pg_temp.u(n), jsonb_build_object('token', 'team-link-' || n, 'items', p_items)) $$;
create function pg_temp.asks(n int) returns text language sql as $$
  select string_agg(i ->> 'id', ' ' order by o) from public.proof_requests k, jsonb_array_elements(k.items) with ordinality t(i, o) where k.user_id = pg_temp.u(n) $$;
\set work '[{"id": "work", "kind": "proof", "label": "Proof you work at your company"}, {"id": "wallet", "kind": "proof", "label": "GCash or Maya history"}]'
select pg_temp.link(130, :'work');
select pg_temp.is('the card itself opens the link of our team', pg_temp.ask(130)->>'link', '/proof/team-link-130');
select pg_temp.is('our team''s link: opened, not a second one', pg_temp.open(130) || ' ' || pg_temp.links(130), 'team-link-130 1');
select pg_temp.is('the missing bill is on it, the history not twice, nothing we have or check', pg_temp.asks(130), 'work wallet papers_bill');
select pg_temp.is('what our team asked is as it was', (select (items->0 = :'work'::jsonb->0 and items->1 = :'work'::jsonb->1)::text from public.proof_requests where user_id = pg_temp.u(130)), 'true');
select pg_temp.is('the bill as the papers rule asks it', (select (items->2)::text from public.proof_requests where user_id = pg_temp.u(130)), '{"id": "papers_bill", "kind": "proof", "hint": "A photo of it", "label": "The bill"}'::jsonb::text);
select pg_temp.is('still our team''s, still open, not sent again; the papers rule knows they saw it', (select created_by || ' ' || status || ' ' || (sent_at < now() - interval '59 minutes') || ' ' || array_to_string(told_papers, '+') from public.proof_requests where user_id = pg_temp.u(130)),
  'made-up admin open true papers_bill');
select pg_temp.is('a second tap: nothing twice', pg_temp.open(130) || ' ' || pg_temp.asks(130), 'team-link-130 work wallet papers_bill');
select pg_temp.link(131, '[{"id": "cf_bank", "kind": "proof", "label": "Bank history"}, {"id": "cf_bills", "kind": "proof", "label": "Your bills"}]');
select pg_temp.is('all of it is on the link under other names: as it was', pg_temp.open(131) || ' ' || pg_temp.asks(131), 'team-link-131 cf_bank cf_bills');
select pg_temp.link(132, '[{"id": "work", "kind": "proof", "label": "Proof you work at your company"}, {"id": "q_job", "kind": "question", "label": "What is your job?"}]');
select pg_temp.is('papers and a question: added after them', pg_temp.open(132) || ' ' || pg_temp.asks(132), 'team-link-132 work q_job papers_history papers_bill');
insert into public.paper_cant_says values (pg_temp.u(133), 'papers_bill', 'made-up reason', now() - interval '2 days');
select pg_temp.link(133, :'work');
select pg_temp.is('they told us they can''t get the bill: not asked', pg_temp.open(133) || ' ' || pg_temp.asks(133), 'team-link-133 work wallet');
-- Links read in their own way stay as they are, and still open.
select pg_temp.link(134, '[{"id": "applicant_ask", "kind": "question", "label": "Who is this?"}]'), pg_temp.link(135, '[{"id": "bet_explain", "kind": "question", "label": "Who made these?"}]', 'Betting rule'),
       pg_temp.link(136, '[{"id": "bet_promise", "kind": "promise", "label": "Sign your promise"}]'), pg_temp.link(137, '[{"id": "agent_page", "kind": "proof", "label": "Your agent page"}]'),
       pg_temp.link(138, '[{"id": "applicant_ask", "kind": "proof", "label": "One screenshot"}]'), pg_temp.link(139, '[{"id": "bet_proof", "kind": "proof", "label": "Proof they paid you"}]', 'Betting rule');
select pg_temp.is(what || ': as it was', pg_temp.open(n) || ' ' || pg_temp.asks(n), 'team-link-' || n || ' ' || want)
  from (values (134, 'our own question', 'applicant_ask'), (135, 'about betting', 'bet_explain'), (136, 'a promise to sign', 'bet_promise'), (137, 'an agent''s proof', 'agent_page'),
               (138, 'our own question that takes a file', 'applicant_ask'), (139, 'the betting rule''s papers', 'bet_proof')) v(n, what, want);
select pg_temp.link(140, :'work'), pg_temp.req(140, '1 day');
select pg_temp.is('a request of theirs waits: as it was', pg_temp.asks(140) || ' ' || coalesce(pg_temp.open(140), 'none') || ' ' || pg_temp.asks(140), 'work wallet team-link-140 work wallet');
select pg_temp.link(141, :'work');
select pg_temp.is('asked again after a no: only what our team asked', pg_temp.step(141) || ' ' || pg_temp.open(141) || ' ' || pg_temp.asks(141), 'answer_again team-link-141 work wallet');
select pg_temp.link(142, :'work');
insert into public.proof_requests (user_id, status, token, items) values (pg_temp.u(142), 'submitted', 'made-up-sent', '[]');
select pg_temp.is('something they sent waits for our team: that first', pg_temp.open(142) || ' ' || pg_temp.asks(142), 'team-link-142 work wallet');
select pg_temp.link(143, :'work');
update public.test_info set answer = answer || '{"token": "team-link-145"}' where user_id = pg_temp.u(143);
select pg_temp.link(145, :'work');
select pg_temp.is('never on somebody else''s link', pg_temp.open(143) || ' ' || pg_temp.asks(143) || ' ' || pg_temp.asks(145), 'team-link-145 work wallet work wallet');
select pg_temp.link(144, :'work');
update public.test_rows set rows = '"breaks"' where user_id = pg_temp.u(144);
select pg_temp.is('the papers check fails: their link still opens', pg_temp.open(144) || ' ' || pg_temp.asks(144), 'team-link-144 work wallet');
select pg_temp.is('only looking at the card changes nothing', (pg_temp.ask(145)->>'step') || ' ' || pg_temp.asks(145), 'answer work wallet');

-- ── Next to what is missing: what we have (20261226000000) ──
select pg_temp.person(n) from generate_series(95, 97) n;
insert into public.test_rows select pg_temp.u(n), '[{"label": "One month of GCash or bank history", "tone": "done"}, {"label": "Payslips for the whole month", "tone": "theirs"},
  {"label": "Your electric bill", "tone": "ours", "state": "waiting_team", "none": "said"}, {"label": "Your GScore", "tone": "reading"}, {"label": "", "tone": "done"}]' from generate_series(95, 97) n;
insert into public.test_info values (pg_temp.u(95), '{"items": [{"label": "Payslips for the whole month"}], "token": "t95"}'),
  (pg_temp.u(96), '{"items": [{"label": "One month of GCash or bank history"}], "token": "t96"}');
select pg_temp.stage(95, 'asked', 'them', 'team_question_open'), pg_temp.stage(96, 'asked', 'them', 'team_question_open'), pg_temp.stage(97, 'book_call', 'them', 'call_not_booked');
select pg_temp.is('papers we have, and papers we check; the missing one is in the other list', pg_temp.ask(95)->>'have',
  '[{"label": "One month of GCash or bank history", "state": "done"}, {"label": "Your electric bill", "state": "checking"}, {"label": "Your GScore", "state": "checking"}]');
select pg_temp.is('...and what they said about one stays out', (pg_temp.ask(95)::text ~ 'said|waiting_team')::text, 'false');
select pg_temp.is('a paper we ask for again is not called here', (pg_temp.ask(96)->'have' @> '[{"label": "One month of GCash or bank history"}]')::text, 'false');
select pg_temp.is('other steps: no papers', pg_temp.ask(97)->>'have', '[]');
drop table public.test_rows;
select pg_temp.is('their papers could not be read: the card still comes', pg_temp.step(95) || ' ' || (pg_temp.ask(95)->>'have'), 'answer []');

-- ── The switch, and signed out ──
insert into public.telegram_bot_settings values ('next_step_card', 'off');
select pg_temp.is('switched off', pg_temp.ask(65)::text, '{"on": false}');
delete from public.telegram_bot_settings;
select set_config('test.uid', '', false);
select pg_temp.is('signed out', public.my_next_step()::text, '{"on": false}');

select 'FAIL ' || name || ' | ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text not null);
create table public.users (id uuid primary key, is_test boolean, market text, user_role text, is_didit text, loan_access_status text, loan_access_retry_at timestamptz,
  video_call_starts_at timestamptz, video_call_outcome text);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, repayment_status text, loan_amount numeric, is_test boolean,
  created_at timestamptz default now(), due_date timestamptz, funded_at timestamptz, refunded_at timestamptz, offplatform_settled_at timestamptz, on_hold_since timestamptz, on_hold_reason text);
create table public.loan_request_drafts (user_id uuid, amount numeric, stopped_at text, updated_at timestamptz, sent_at timestamptz);
create table public.pre_screenings (user_id uuid, status text, created_at timestamptz default now(), sent_at timestamptz, team_decided_at timestamptz);
create table public.proof_requests (id uuid default gen_random_uuid(), user_id uuid, status text not null default 'open', token text not null default replace(gen_random_uuid()::text, '-', ''), items jsonb, review text, review_note text,
  created_by text, papers jsonb, told_papers text[] not null default '{}', created_at timestamptz default now(), sent_at timestamptz, expires_at timestamptz default now() + interval '14 days');
create table public.paper_cant_says (user_id uuid, paper text, why text, said_at timestamptz);
create function app_private.paper_of_item(i jsonb) returns text language sql immutable as $$ select i->>'id' $$;
create table public.state_events (user_id uuid, kind text, to_state text, created_at timestamptz);
create table public.old_loan_plans (id uuid primary key, user_id uuid, status text, owed numeric);
create table public.old_loan_plan_loans (plan_id uuid, paid numeric);
create table public.test_stage (user_id uuid primary key, answer jsonb);
create table public.test_info (user_id uuid primary key, answer jsonb);
create function app_private.person_stage(p uuid) returns jsonb language sql stable as $$ select answer from public.test_stage where user_id = p $$;
create table public.test_rows (user_id uuid primary key, rows jsonb);
create function app_private.person_papers(p uuid) returns jsonb language sql stable as $$ 
  select jsonb_build_object('on', true, 'rows', case when rows = '"breaks"' then to_jsonb(1 / (length(rows::text) - 8)) else rows end) from public.test_rows where user_id = p $$;
create function public.my_info_needed() returns jsonb language sql stable as $$ select coalesce((select answer from public.test_info where user_id = auth.uid()), '{"items": []}') $$;
create function app_private.old_loan_plan_sums(p uuid) returns table (attached numeric, paid numeric) language sql stable as $$
  select coalesce(sum(x.paid), 0), coalesce(sum(x.paid), 0) from public.old_loan_plan_loans x where x.plan_id = p $$;
-- Past due the day after the due day (the live one also knows the time zone and loans in 2 parts).
create function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql stable as $$ select l.due_date + interval '1 day' $$;
create table public.test_call_first (user_id uuid primary key);
create function public.call_comes_first(p uuid) returns boolean language sql stable as $$ select exists (select 1 from public.test_call_first c where c.user_id = p) $$;
create function public.needs_pre_kyc_gate(p uuid) returns boolean language sql stable as $$
  select u.is_didit is distinct from 'ACTIVE' and u.loan_access_status is distinct from 'approved'
     and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.funded_at is not null) from public.users u where u.id = p $$;
\endif

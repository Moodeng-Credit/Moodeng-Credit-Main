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
create table public.proof_requests (user_id uuid, status text, token text, items jsonb, review text, review_note text, created_at timestamptz, sent_at timestamptz, expires_at timestamptz);
create table public.state_events (user_id uuid, kind text, to_state text, created_at timestamptz);
create table public.old_loan_plans (id uuid primary key, user_id uuid, status text, owed numeric);
create table public.old_loan_plan_loans (plan_id uuid, paid numeric);
create table public.test_stage (user_id uuid primary key, answer jsonb);
create table public.test_info (user_id uuid primary key, answer jsonb);
create function app_private.person_stage(p uuid) returns jsonb language sql stable as $$ select answer from public.test_stage where user_id = p $$;
create table public.test_rows (user_id uuid primary key, rows jsonb);
create function app_private.person_papers(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('on', true, 'rows', rows) from public.test_rows where user_id = p $$;
create function public.my_info_needed() returns jsonb language sql stable as $$ select coalesce((select answer from public.test_info where user_id = auth.uid()), '{"items": []}') $$;
create function app_private.old_loan_plan_sums(p uuid) returns table (attached numeric, paid numeric) language sql stable as $$
  select coalesce(sum(x.paid), 0), coalesce(sum(x.paid), 0) from public.old_loan_plan_loans x where x.plan_id = p $$;
-- Past due the day after the due day (the live one also knows the time zone and loans in 2 parts).
create function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql stable as $$ select l.due_date + interval '1 day' $$;
create function public.needs_pre_kyc_gate(p uuid) returns boolean language sql stable as $$
  select u.is_didit is distinct from 'ACTIVE' and u.loan_access_status is distinct from 'approved'
     and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.funded_at is not null) from public.users u where u.id = p $$;
\endif

-- Tests of 20261229180000 (ready for a call, and close). Run: ready_for_call.sh. Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.look(n int) returns text language sql as $$
  select (j ->> 'state') || coalesce(' ' || (j ->> 'missing'), '') || case when j ->> 'state' = 'no' then ': ' || (j ->> 'why') else '' end from app_private.call_ready(pg_temp.u(n)) j $$;
create function pg_temp.read(n int, p_outcome text, p_read jsonb, p_at timestamptz default now()) returns void language sql as $$
  insert into public.claude_reads (user_id, batch_at, outcome, read) values (pg_temp.u(n), p_at, p_outcome,
    '{"monthly_income": 20000, "not_opened": 0, "left_out": 0, "why": "x", "betting": {"found": false, "total_out": 0},
      "call": {"ready": true, "big_open": false, "pay_in_their_name": true, "pay_arrives": true, "not_ready_because": null, "ask_on_call": ["How much is left of the @loan? https://bad.example/x"]}}'::jsonb || p_read) $$;
-- Somebody with all five.
create function pg_temp.good(n int, p_read boolean default true) returns void language sql as $$
  insert into public.users (id, username, display_name) values (pg_temp.u(n), 'sample' || n, 'Sample ' || n);
  insert into public.pre_screenings (id, user_id, status, sent_at, graded_at, created_at) values (pg_temp.u(1000 + n), pg_temp.u(n), 'graded', now() - interval '1 day', now() - interval '1 day', now() - interval '2 days');
  insert into public.test_spend values (pg_temp.u(n), 'seen');
  select case when p_read then pg_temp.read(n, 'ask', '{}') end $$;

select pg_temp.good(1);
select pg_temp.is('all five', pg_temp.look(1), 'ready');
-- 1. the interview, and no yes or no yet
select pg_temp.good(2); update public.pre_screenings set status = 'open' where user_id = pg_temp.u(2);
select pg_temp.is('the interview is still open', pg_temp.look(2), 'no: the interview is not finished');
select pg_temp.good(3); update public.pre_screenings set team_decision = 'good' where user_id = pg_temp.u(3);
select pg_temp.is('has a yes already', pg_temp.look(3), 'no: there is no yes or no to give');
select pg_temp.good(4); update public.users set loan_access_status = 'rejected' where id = pg_temp.u(4);
select pg_temp.is('was turned down', pg_temp.look(4), 'no: there is no yes or no to give');
-- 2. pay
select pg_temp.good(5, false); select pg_temp.read(5, 'ask', '{"call": {"ready": false, "big_open": false, "pay_in_their_name": true, "pay_arrives": false}}');
select pg_temp.is('no pay seen arriving', pg_temp.look(5), 'close pay');
select pg_temp.good(6, false); select pg_temp.read(6, 'ask', '{"monthly_income": null}');
select pg_temp.is('no monthly pay', pg_temp.look(6), 'close pay');
-- 3. the account they spend from
select pg_temp.good(7); update public.test_spend set state = 'missing' where user_id = pg_temp.u(7);
select pg_temp.is('spending account missing', pg_temp.look(7), 'close spending');
select pg_temp.good(8, false); select pg_temp.read(8, 'ask', '{"monthly_income": null}'); update public.test_spend set state = 'missing' where user_id = pg_temp.u(8);
select pg_temp.is('two things missing is not close', left(pg_temp.look(8), 13), 'no: their pay');
select pg_temp.good(9); update public.test_spend set state = 'checking' where user_id = pg_temp.u(9);
select pg_temp.is('still being read', left(pg_temp.look(9), 23), 'no: their money history');
select pg_temp.good(10); delete from public.test_spend where user_id = pg_temp.u(10);
select pg_temp.is('no answer is not "seen"', left(pg_temp.look(10), 2), 'no');
-- 4. betting, in any look
select pg_temp.good(11, false); select pg_temp.read(11, 'ask', '{"betting": {"found": true, "total_out": 1034}}', now() - interval '3 hours'); select pg_temp.read(11, 'ask', '{"betting": {"found": true, "total_out": 50}}');
select pg_temp.is('an older read saw more', pg_temp.look(11), 'no: ₱1,000 or more of betting');
select pg_temp.good(12); insert into public.test_bets values (pg_temp.u(12), 1000, 0);
select pg_temp.is('our app saw it', pg_temp.look(12), 'no: ₱1,000 or more of betting');
select pg_temp.good(13); insert into public.test_bets values (pg_temp.u(13), 999, 0);
select pg_temp.is('under 1,000', pg_temp.look(13), 'ready');
select pg_temp.good(14); insert into public.test_bets values (pg_temp.u(14), null, 1);
select pg_temp.is('betting we cannot count', pg_temp.look(14), 'no: betting, and we do not know how much');
select pg_temp.good(15, false); select pg_temp.read(15, 'ask', '{"betting": {"found": true, "total_out": null}}');
select pg_temp.is('Claude saw it and could not count it', pg_temp.look(15), 'no: betting, and we do not know how much');
-- 5. read by Claude, all of it
select pg_temp.good(16, false);
select pg_temp.is('never read', pg_temp.look(16), 'read');
select pg_temp.good(17); insert into public.income_documents values (pg_temp.u(17), now() + interval '1 minute');
select pg_temp.is('a newer paper', pg_temp.look(17), 'read');
select pg_temp.good(18); insert into public.messenger_attachments values (pg_temp.u(18), 'image/jpeg', 'receipt', now() + interval '1 minute', now());
select pg_temp.is('a newer photo in the chat', pg_temp.look(18), 'read');
select pg_temp.good(19); insert into public.messenger_attachments values (pg_temp.u(19), 'image/png', 'meme_or_sticker', now() + interval '1 minute', now());
select pg_temp.is('a sticker is no paper', pg_temp.look(19), 'ready');
select pg_temp.good(20, false); insert into public.claude_reads (user_id, batch_at, outcome, read) values (pg_temp.u(20), now(), 'lend', '{"monthly_income": 20000}');
select pg_temp.is('a read from before this rule', pg_temp.look(20), 'read');
select pg_temp.good(21, false); select pg_temp.read(21, 'reject', '{}');
select pg_temp.is('Claude says no', pg_temp.look(21), 'no: Claude says no: x');
select pg_temp.good(22, false); select pg_temp.read(22, 'ask', '{"call": {"ready": false, "big_open": true, "pay_in_their_name": true, "pay_arrives": true, "not_ready_because": "The payslip looks changed"}}');
select pg_temp.is('something big is open', pg_temp.look(22), 'no: The payslip looks changed');
select pg_temp.good(23, false); select pg_temp.read(23, 'ask', '{"not_opened": 1}');
select pg_temp.is('a paper did not open', pg_temp.look(23), 'no: a paper could not be opened');
select pg_temp.good(24, false); select pg_temp.read(24, 'ask', '{"call": {"ready": "true", "big_open": false, "pay_in_their_name": true, "pay_arrives": true}}');
select pg_temp.is('"ready" must be a real true', left(pg_temp.look(24), 2), 'no');
select pg_temp.good(32, false); select pg_temp.read(32, 'ask', '{"call": {"ready": false, "big_open": true, "pay_in_their_name": false, "pay_arrives": false, "not_ready_because": "Two files are locked"}}');
select pg_temp.is('pay missing and something else: not close', pg_temp.look(32), 'no: Two files are locked');
select pg_temp.good(33, false); select pg_temp.read(33, 'ask', '{"call": {"ready": false, "big_open": true, "pay_in_their_name": true, "pay_arrives": true, "not_ready_because": "x"}}'); update public.test_spend set state = 'missing' where user_id = pg_temp.u(33);
select pg_temp.is('spending account missing and something else: not close', left(pg_temp.look(33), 14), 'no: the accoun');
-- on hold, a warning, the chat
select pg_temp.good(25); insert into public.linked_account_alerts values (pg_temp.u(25), now(), null);
select pg_temp.is('on hold', left(pg_temp.look(25), 11), 'no: on hold');
select pg_temp.good(26); update public.pre_screenings set auto_check = '{"flags": ["document looks fake or edited"]}' where user_id = pg_temp.u(26);
select pg_temp.is('our check has a warning', left(pg_temp.look(26), 13), 'no: a warning');
select pg_temp.good(27); update public.pre_screenings set auto_check = '{"flags": ["medical: mother, credited later"]}' where user_id = pg_temp.u(27);
select pg_temp.is('a note is no warning', pg_temp.look(27), 'ready');
select pg_temp.good(28); insert into public.stuck_chats values (pg_temp.u(28), 'no_loan');
select pg_temp.is('they want no loan', pg_temp.look(28), 'no: they said they do not want the loan');
select pg_temp.good(29); insert into public.test_skip values (pg_temp.u(29), 'waits_for_us');
select pg_temp.is('they wrote, nobody answered', left(pg_temp.look(29), 17), 'no: they wrote to');
select pg_temp.good(30); insert into public.test_skip values (pg_temp.u(30), 'team_in_chat');
select pg_temp.is('the team is typing: fine', pg_temp.look(30), 'ready');
select pg_temp.good(31); insert into public.test_stage values (pg_temp.u(31), 'team_question_open');
select pg_temp.is('our question is open', left(pg_temp.look(31), 12), 'no: the team');

-- ── the yes ──
select pg_temp.is('off: nothing happens', app_private.approve_ready_calls(false)::text, '{"skipped": "switched off"}');
select pg_temp.is('a dry look works while it is off', (jsonb_array_length(app_private.approve_ready_calls(true) -> 'approved'))::text, '5');
select pg_temp.is('and changes nothing', (select count(*) from public.pre_screenings where team_decision = 'good') || ' ' || (select count(*) from public.test_calls) || (select count(*) from public.test_outbox) || (select count(*) from app_private.call_close_told) || (select count(*) from public.team_notes), '1 0000');
insert into public.telegram_bot_settings values ('ready_call', 'on');
select extract(hour from now() at time zone 'Asia/Manila') between 8 and 20 as day \gset
\if :day
select app_private.approve_ready_calls(false);
select pg_temp.is('5 people: 1, 13, 19, 27, 30', (select string_agg(right(user_id::text, 2), ',' order by user_id) from public.pre_screenings where team_decided_by like 'AI (%'), '01,13,19,27,30');
select pg_temp.is('each told to book, once', (select count(*) || ' ' || count(distinct body) from public.test_calls), '5 5');
select pg_temp.is('no loan for anybody', (select count(*)::text from public.users where loan_access_status = 'approved'), '0');
select pg_temp.is('what to ask is on their page', (select lines -> 1 ->> 'text' from public.team_notes where user_id = pg_temp.u(1)), 'Ask on the call: How much is left of the @loan? https://bad.example/x');
select pg_temp.is('one post, no link or @ of a stranger', (select count(*) || ' ' || bool_or(body ~ '@|bad\.example') from public.test_outbox), '1 false');
select pg_temp.is('close people are in it', (select (body like '%Sample 5: proof of pay%' and body like '%Sample 7: a month of the account%')::text from public.test_outbox), 'true');
select app_private.approve_ready_calls(false);
select pg_temp.is('again: nothing new, no second post', (select count(*) from public.test_calls) || ' ' || (select count(*) from public.test_outbox), '5 1');
\else
select pg_temp.is('night: nothing goes out', left(app_private.approve_ready_calls(false) ->> 'skipped', 5), 'night');
\endif
select pg_temp.is('nobody from outside can call it', (has_function_privilege('authenticated', 'app_private.approve_ready_calls(boolean)', 'execute') or has_function_privilege('anon', 'app_private.call_ready(uuid)', 'execute'))::text, 'false');

select 'FAILED ' || name || ': ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- The world it stands on, as small as it can be.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema app_private; create schema private;
create table public.users (id uuid primary key, username text, display_name text, facebook_name text, market text default 'PH', prescreen_path boolean default true, loan_access_status text default 'none',
  blocked_for_good_at timestamptz, ghosted_at timestamptz, is_test boolean default false);
create table public.pre_screenings (id uuid primary key, user_id uuid, status text, sent_at timestamptz, graded_at timestamptz, created_at timestamptz, team_decision text, team_decided_by text, team_decided_at timestamptz, team_reason text, team_rejected_at timestamptz, auto_check jsonb);
create table public.claude_reads (id uuid default gen_random_uuid(), user_id uuid, batch_at timestamptz, outcome text, read jsonb);
create table public.linked_account_alerts (user_id uuid, hold_at timestamptz, hold_released_at timestamptz);
create table public.stuck_chats (user_id uuid, problem text);
create table public.income_documents (user_id uuid, created_at timestamptz);
create table public.proof_requests (user_id uuid, submitted_at timestamptz);
create table public.borrower_statements (user_id uuid, submitted_at timestamptz, created_at timestamptz);
create table public.messenger_attachments (user_id uuid, mime text, category text, sent_at timestamptz, created_at timestamptz);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.team_notes (id uuid default gen_random_uuid(), user_id uuid, source text, lines jsonb, made_by uuid);
create table public.test_spend (user_id uuid, state text);
create table public.test_bets (user_id uuid, php numeric, open integer);
create table public.test_skip (user_id uuid, skip text);
create table public.test_stage (user_id uuid, blocker text);
create table public.test_calls (body jsonb);
create table public.test_outbox (body text);
create function app_private.spending_state(p_user uuid) returns jsonb language sql stable as $$ select jsonb_build_object('state', t.state, 'words', 'only 9 days seen') from public.test_spend t where t.user_id = p_user $$;
create function public.betting_size(p_user uuid) returns jsonb language sql stable as $$ select jsonb_build_object('php', max(t.php), 'open', coalesce(max(t.open), 0)) from public.test_bets t where t.user_id = p_user $$;
create function public.quiet_rows(p_users uuid[]) returns table (user_id uuid, skip text) language sql stable as $$ select t.user_id, t.skip from public.test_skip t where t.user_id = any (p_users) $$;
create function app_private.person_stage(p_user uuid) returns jsonb language sql stable as $$ select jsonb_build_object('blocker', coalesce((select t.blocker from public.test_stage t where t.user_id = p_user), 'team_decision')) $$;
create function app_private.pre_screening_call(p_body jsonb) returns void language sql as $$ insert into public.test_calls values (p_body) $$;
create function private.telegram_outbox_add(p_kind text, p_chats text, p_text text) returns bigint language sql as $$ insert into public.test_outbox values (p_text); select 1::bigint $$;
\endif

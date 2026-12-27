-- Tests of 20261228010000 (requests that wait for us, and what is missing as data). Run: waiting_requests.sh. Made-up people only.
\if :{?run_tests}
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception E'% \n  got:  %\n  want: %', p_name, coalesce(p_got, '(null)'), coalesce(p_want, '(null)'); end if;
  raise notice 'ok %', p_name;
end $$;
create function pg_temp.tell() returns text language sql as $$ select app_private.tell_requests_waiting()::text $$;
create function pg_temp.posts() returns text language sql as $$ select count(*)::text from public.test_outbox $$;

-- what is missing, as data: the same words as the sentence, and which paper each one is
insert into public.users (id, username, display_name) values (pg_temp.u(1), 'one', 'One @Person');
insert into public.pre_screenings (user_id, status, created_at, sent_at, graded_at) values (pg_temp.u(1), 'graded', now() - interval '2 days', now() - interval '1 day', now() - interval '1 day');
insert into public.test_papers values (pg_temp.u(1), '[{"id": "papers_history", "label": "One month of GCash or bank history", "state": "not_enough", "code": "short_history", "days": 9, "tone": "theirs"},
  {"id": "papers_payslips", "label": "Payslips for the whole month", "state": "waiting_team", "tone": "ours"},
  {"id": "papers_electric", "label": "Your electric bill", "state": "missing", "tone": "theirs"}, {"id": "papers_gscore", "label": "Your GScore", "state": "done", "tone": "done"}]');
create function pg_temp.row() returns jsonb language sql as $$ select x from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x ->> 'user_id' = pg_temp.u(1)::text $$;
select pg_temp.is('the sentence did not change', pg_temp.row() ->> 'missing',
  'Missing from them: one month of GCash or bank history (only 9 days came). For us to look at: payslips for the whole month. Not asked for yet: electric bill.');
select pg_temp.is('the sentence is the one stuck_missing_line makes', pg_temp.row() ->> 'missing', app_private.stuck_missing_line(pg_temp.u(1), app_private.person_stage(pg_temp.u(1))));
select pg_temp.is('each paper by its name', pg_temp.row() -> 'gaps' ->> 'items',
  '[{"id": "papers_history", "who": "them", "words": "one month of GCash or bank history (only 9 days came)"}, {"id": "papers_payslips", "who": "us", "words": "payslips for the whole month"}, {"id": "papers_electric", "who": "later", "words": "electric bill"}]');

-- a request held for our look at the papers
update public.users set loan_access_status = 'approved', loan_access_approved_at = now() - interval '1 day' where id = pg_temp.u(1);
insert into public.loans (id, borrower_user_id, loan_status, loan_amount, reason, is_test, created_at, on_hold_since, on_hold_reason)
  values (pg_temp.u(11), pg_temp.u(1), 'Requested', 15, 'bills', false, now() - interval '5 minutes', now() - interval '5 minutes', 'awaiting_proof');
update public.test_papers set papers = '[{"id": "papers_payslips", "label": "Payslips for the whole month", "state": "waiting_team", "tone": "ours"}]';
select pg_temp.is('it is our move', (select count(*)::text from app_private.requests_waiting()), '1');
select pg_temp.is('off: nothing goes out', pg_temp.tell(), '{"skipped": "switched off"}');
update public.telegram_bot_settings set value = 'on' where key = 'requests_waiting';
select pg_temp.is('5 minutes: our own check may still clear it', pg_temp.tell(), '{"waiting": 0}');
update public.loans set created_at = now() - interval '20 minutes', on_hold_since = now() - interval '20 minutes' where id = pg_temp.u(11);
select pg_temp.is('a dry look saves nothing', (app_private.tell_requests_waiting(true) ->> 'new') || (select count(*) from app_private.request_waits) || pg_temp.posts(), '100');
select pg_temp.is('told at once', pg_temp.tell(), '{"told": true, "waiting": 1}');
select pg_temp.is('one post, to the quiet group, nobody''s @', (select count(*) || max(chats) || max(position('@' in body)) from public.test_outbox), '1requests_waiting_chat_id, team_group_chat_id0');
do $$ declare b text := (select body from public.test_outbox); begin
  if b not like E'🔔 A loan request waits for you\n\n1. One Person\nRequest for $15 held: waiting for our check: payslips for the whole month (%).\nhttps://moodeng.app/admin/requests?person=00000000-0000-0000-0000-000000000001\n\nI ask again%'
    then raise exception 'the post: %', b; end if;
  raise notice 'ok the post says who, how much, what for, and links there';
end $$;
select pg_temp.is('ten minutes later: quiet', pg_temp.tell(), '{"waiting": 1}');
select pg_temp.is('still one post', pg_temp.posts(), '1');
update app_private.request_waits set told_at = now() - interval '3 hours';
-- the hour is the real one, so both ways are fine here
select pg_temp.tell();
select pg_temp.is('3 hours later: again, by day only', pg_temp.posts() || (select times from app_private.request_waits),
  case when extract(hour from now() at time zone 'Asia/Bangkok') between 8 and 21 then '22' else '11' end);

-- a second one: one post names both, longest waiting first
insert into public.users (id, username, loan_access_status, loan_access_approved_at) values (pg_temp.u(2), 'two', 'approved', now() - interval '9 days');
insert into public.loans (id, borrower_user_id, loan_status, loan_amount, reason, is_test, created_at, on_hold_since, on_hold_reason)
  values (pg_temp.u(12), pg_temp.u(2), 'Requested', 10, 'bills', false, now() - interval '2 hours', now() - interval '2 hours', 'team_check');
select pg_temp.tell();
select pg_temp.is('both in one', (select (body like E'🔔 2 loan requests wait for you\n\n1. two\n%2. One Person\n%')::text from public.test_outbox order by id desc limit 1), 'true');

-- on the board, theirs, a test loan, run out: not our decision
update public.loans set on_hold_since = null, on_hold_reason = null where id = pg_temp.u(12);
select pg_temp.is('on the board is no decision', (select string_agg(name, ',') from app_private.requests_waiting()), 'One @Person');
update public.test_papers set papers = '[{"id": "papers_payslips", "label": "Payslips for the whole month", "state": "missing", "tone": "theirs"}]';
select pg_temp.is('their move: not named', pg_temp.tell(), '{"waiting": 0}');
select pg_temp.is('and it counts as new the next time it is ours', (select count(*)::text from app_private.request_waits), '0');
update public.loans set on_hold_since = now() - interval '2 hours', on_hold_reason = 'team_check', is_test = true where id = pg_temp.u(12);
select pg_temp.is('a test loan', (select count(*)::text from app_private.requests_waiting()), '0');
update public.loans set is_test = false, created_at = now() - interval '9 days' where id = pg_temp.u(12);
select pg_temp.is('older than a request lives', (select count(*)::text from app_private.requests_waiting()), '0');
-- our own software that hangs is ours after an hour
update public.loans set created_at = now() - interval '2 hours', on_hold_reason = 'not_sent', on_hold_since = now() - interval '30 minutes' where id = pg_temp.u(12);
select pg_temp.is('our software, half an hour', (select count(*)::text from app_private.requests_waiting()), '0');
update public.loans set on_hold_since = now() - interval '2 hours' where id = pg_temp.u(12);
select pg_temp.is('our software, two hours', (select name from app_private.requests_waiting()), 'two');

select pg_temp.is('nobody outside can call it', bool_or(has_function_privilege('authenticated', p.oid, 'execute'))::text, 'false')
  from pg_proc p where p.proname in ('requests_waiting', 'tell_requests_waiting', 'stuck_gaps', 'stuck_people_rows');
select pg_temp.is('the job is in the dispatcher', (select string_agg(jobname, ',') from public.test_folded), 'requests-waiting-10min,requests-waiting-10min');
select 'all passed';
\else
-- stand-ins for the sender and the dispatcher
create table public.test_outbox (id bigint generated always as identity, kind text, chats text, body text);
create function private.telegram_outbox_add(p_kind text, p_chats text, p_text text) returns bigint language sql as $$
  insert into public.test_outbox (kind, chats, body) values (p_kind, p_chats, p_text) returning id $$;
create table private.cron_tasks (jobname text primary key, every_min int, offset_min int, utc_hours int[], expected_schedule text, priority int);
create table public.test_folded (jobname text);
create function private.cron_fold(p text) returns text language sql as $$ insert into public.test_folded values (p) returning jobname $$;
\endif

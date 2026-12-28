-- Tests for 20261228213000_spending_account_first.sql, parts 1 and 4. Run with spending_account_first.sh. Made-up people only.
begin;
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.st(n int) returns text language sql as $$ select app_private.spending_state(pg_temp.u(n)) ->> 'state' $$;
create function pg_temp.line(n int) returns text language sql as $$
  select (x ->> 'state') || ': ' || (x ->> 'text') from jsonb_array_elements(app_private.person_checklist(pg_temp.u(n)) -> 'lines') x where x ->> 'key' = 'spending' $$;
create function pg_temp.good(n int) returns void language sql as $$
  insert into public.users (id, username, loan_access_status, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'none', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true);
  insert into public.pre_screenings (id, user_id, name, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check, team_card)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'Sample ' || n, 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', '{}', 90,
          '{"purpose": {"v": "school"}}', '{"holds": []}', jsonb_build_object('flags', '[]'::jsonb, 'at', now() - interval '1 minute'), '{"chat": 1, "msg": 2}');
  insert into public.test_papers (user_id, papers) values (pg_temp.u(n), '[{"id": "papers_history", "state": "done", "label": "history"}, {"id": "papers_payslips", "state": "done", "label": "payslips"}]');
  insert into public.test_facts values (pg_temp.u(n), '{"errors": []}') $$;
create function pg_temp.scan(n int, p_age interval) returns void language sql as $$ insert into public.document_scans values (pg_temp.u(n), 'gcash_history', now() - p_age) $$;
create function pg_temp.seen(n int, p_seen boolean, p_age interval) returns void language sql as $$
  insert into public.spending_seen (user_id, seen, words, checked_at) values (pg_temp.u(n), p_seen, case when p_seen then 'a month of GCash seen' else 'only 9 days of GCash seen' end, now() - p_age) $$;

select pg_temp.good(n) from generate_series(1, 7) n;
select pg_temp.is('off: no line', pg_temp.line(1), null);
select pg_temp.is('off: all clean as before', public.clean_for_loan(pg_temp.u(1)) ->> 'clean', 'true');
select pg_temp.is('off: nothing for the buttons', (select count(*)::text from public.spending_states(array[pg_temp.u(1)])), '0');
update public.telegram_bot_settings set value = 'on' where key = 'spending_first';

select pg_temp.is('no history at all', pg_temp.st(1), 'missing');
select pg_temp.is('not "all clean" without it', public.clean_for_loan(pg_temp.u(1)) ->> 'clean', 'false');
select pg_temp.scan(2, '1 hour'), pg_temp.seen(2, true, '30 minutes');
select pg_temp.is('seen', pg_temp.line(2), 'done: a month of GCash seen');
select pg_temp.is('all clean with it', public.clean_for_loan(pg_temp.u(2)) ->> 'clean', 'true');
select pg_temp.scan(3, '1 hour'), pg_temp.seen(3, false, '30 minutes');
select pg_temp.is('not seen', pg_temp.line(3), 'missing: only 9 days of GCash seen');
select pg_temp.scan(4, '10 minutes'), pg_temp.seen(4, true, '30 minutes');
select pg_temp.is('a newer history came in', pg_temp.st(4), 'checking');
select pg_temp.scan(5, '1 hour'), pg_temp.seen(5, false, '30 minutes');
insert into public.income_documents (user_id, status, created_at) values (pg_temp.u(5), 'pending', now());
select pg_temp.is('a paper is still being read', pg_temp.st(5), 'checking');
select pg_temp.scan(6, '1 hour'), pg_temp.seen(6, false, '30 minutes');
insert into public.paper_passes (user_id, ends_at) values (pg_temp.u(6), now() + interval '1 day');
select pg_temp.is('let go on without papers', pg_temp.st(6), 'seen');
update public.users set loan_access_status = 'approved' where id = pg_temp.u(3);
select pg_temp.is('can borrow already: no line', pg_temp.line(3), null);
select pg_temp.is('the buttons', (select string_agg(s.state, ',' order by s.user_id) from public.spending_states(array[pg_temp.u(1), pg_temp.u(2), pg_temp.u(4)]) s), 'missing,seen,checking');

update public.users set loan_access_status = 'none';
select pg_temp.scan(7, '1 hour');
select pg_temp.is('who has to be looked at: a newer paper, or never looked at', (select string_agg(right(user_id::text, 1), ',' order by user_id) from public.spending_due(20)), '4,7');
update public.users set loan_access_status = 'pending' where id = pg_temp.u(4);
select pg_temp.is('also somebody who booked a call', (select string_agg(right(user_id::text, 1), ',' order by user_id) from public.spending_due(20)), '4,7');
select pg_temp.is('nobody outside may read the table', (select has_table_privilege('anon', 'public.spending_seen', 'select')::text || has_table_privilege('authenticated', 'public.spending_seen', 'select')::text), 'falsefalse');
create or replace function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select false $$;
do $$ begin perform * from public.spending_states(array[pg_temp.u(1)]); insert into results (name, ok, detail) values ('a borrower asks', false, 'let in');
exception when insufficient_privilege then insert into results (name, ok, detail) values ('a borrower asks', true, ''); end $$;
select 'FAIL ' || name || ': ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed (the account they spend from)' from results;
rollback;

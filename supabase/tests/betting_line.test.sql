-- Tests for 20261227220000_betting_line_two_more.sql (the "Betting" line of the checklist). Run with
-- supabase/tests/betting_line.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.line(n int) returns text language sql as $$
  select (x ->> 'state') || ': ' || (x ->> 'text') from jsonb_array_elements(public.admin_person_checklist(pg_temp.u(n)) -> 'lines') x where x ->> 'key' = 'betting' $$;
-- Somebody with everything in. p_yes = when a person said yes.
create function pg_temp.good(n int, p_yes timestamptz default null) returns void language sql as $$
  insert into public.users (id, username, loan_access_status, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'none', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true);
  insert into public.pre_screenings (id, user_id, name, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check, team_card, team_decision, team_decided_by, team_decided_at)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'Sample ' || n, 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', '{}', 90,
          '{"purpose": {"v": "school"}}', '{"holds": []}', jsonb_build_object('flags', '[]'::jsonb, 'at', now() - interval '1 hour'), '{"chat": 1, "msg": 2}',
          case when p_yes is not null then 'good' end, case when p_yes is not null then 'Rosa' end, p_yes);
  insert into public.test_papers (user_id, papers) values (pg_temp.u(n), '[{"id": "papers_history", "state": "done", "label": "history"}, {"id": "papers_payslips", "state": "done", "label": "payslips"}]');
  insert into public.test_facts values (pg_temp.u(n), '{"errors": []}') $$;
-- A find, as the facts give it (only the day) and as it was saved (with the time).
create function pg_temp.find(n int, p_at timestamptz) returns void language sql as $$
  insert into public.test_bets values (pg_temp.u(n), p_at, 500);
  update public.test_facts set f = jsonb_build_object('errors', '[]'::jsonb, 'finds', jsonb_build_object('betting', jsonb_build_array(jsonb_build_object('php', 500, 'at', (p_at at time zone 'Asia/Manila')::date)))) where user_id = pg_temp.u(n) $$;

select pg_temp.good(1);
select pg_temp.is('1 nothing found, everything checked', pg_temp.line(1), 'done: none seen');
select pg_temp.is('1 ...all clean', public.clean_for_loan(pg_temp.u(1)) ->> 'clean', 'true');

-- ── The time of a find, not its day ──
select pg_temp.good(2, date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' + interval '9 hours');
select pg_temp.find(2, date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' + interval '11 hours');
select pg_temp.is('2 found two hours after the yes: new', pg_temp.line(2), 'person: betting seen in what they sent');
select pg_temp.good(3, date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' + interval '11 hours');
select pg_temp.find(3, date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' + interval '9 hours');
select pg_temp.is('3 found two hours before the yes: seen', pg_temp.line(3), 'seen: betting seen in what they sent (a person has said yes since)');
select pg_temp.good(4);
select pg_temp.find(4, now());
select pg_temp.is('4 no yes at all', pg_temp.line(4), 'person: betting seen in what they sent');

-- ── The second look at their photos ──
select pg_temp.good(10);
insert into public.test_late values (pg_temp.u(10), 'income', pg_temp.u(5010), 28352);
insert into app_private.late_photo_checks (paper, paper_id, user_id, tried_at) values ('income', pg_temp.u(5010), pg_temp.u(10), now() - interval '1 hour');
select pg_temp.is('10 it found some: never "none seen"', pg_temp.line(10), 'person: betting seen on their photos, ₱28,352');
select pg_temp.is('10 ...never all clean', public.clean_for_loan(pg_temp.u(10)) ->> 'why', 'Betting: betting seen on their photos, ₱28,352');
select pg_temp.good(11, now() - interval '10 minutes');
insert into public.test_late values (pg_temp.u(11), 'link', pg_temp.u(5011), null);
insert into app_private.late_photo_checks (paper, paper_id, user_id, tried_at) values ('link', pg_temp.u(5011), pg_temp.u(11), now() - interval '1 hour');
select pg_temp.is('11 no amount read, and a yes since', pg_temp.line(11), 'seen: betting seen on their photos (a person has said yes since)');

-- ── A paper nobody has checked ──
select pg_temp.good(20);
insert into public.test_unchecked values (pg_temp.u(20));
select pg_temp.is('20 not checked is not "none seen"', pg_temp.line(20), 'later: none seen so far, a paper is not checked for betting yet');
select pg_temp.is('20 ...not all clean, as before', public.clean_for_loan(pg_temp.u(20)) ->> 'why', 'Betting: none seen so far, a paper is not checked for betting yet');

-- ── A person let them go on (20261227210000) stays as it is ──
select pg_temp.good(30);
insert into public.test_left values (pg_temp.u(30), 'found before we let them back in, ₱40,743');
select pg_temp.is('30 found before we let them back in', pg_temp.line(30), 'seen: found before we let them back in, ₱40,743');
select pg_temp.find(30, now());
select pg_temp.is('30 found again since: a person looks', pg_temp.line(30), 'person: betting seen in what they sent');

-- ── The check breaks ──
select pg_temp.good(40);
insert into public.test_left values (pg_temp.u(40), 'break');
select pg_temp.is('40 broken is not "none seen"', pg_temp.line(40), 'later: none seen so far, the check could not be read just now');

select case when ok then null else 'FAILED ' || name || ': ' || detail end from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
create table public.test_bets (user_id uuid, at timestamptz, php numeric);
create table public.test_late (user_id uuid, paper text, paper_id uuid, php numeric);
create table public.test_left (user_id uuid, words text);
create table if not exists app_private.late_photo_checks (paper text, paper_id uuid, user_id uuid, tried_at timestamptz);
alter table public.borrower_statements add column if not exists used_by text, add column if not exists submitted_at timestamptz;
create or replace function app_private.betting_finds(p_user uuid, p_since timestamptz) returns table(src text, at timestamptz, php numeric, open integer, names text[])
language plpgsql stable as $$ begin
  if exists (select 1 from public.test_left l where l.user_id = p_user and l.words = 'break') then raise exception 'broken'; end if;
  return query select 'proof link'::text, b.at, b.php, 0, '{}'::text[] from public.test_bets b where b.user_id = p_user and b.at >= p_since;
end $$;
create or replace function app_private.late_bets(p_user uuid) returns table(paper text, paper_id uuid, php numeric, counted numeric, names text[])
language sql stable as $$ select l.paper, l.paper_id, l.php, null::numeric, '{}'::text[] from public.test_late l where l.user_id = p_user $$;
create or replace function app_private.betting_left_out(p_user uuid) returns text
language sql stable as $$ select l.words from public.test_left l where l.user_id = p_user and l.words <> 'break' limit 1 $$;
\endif

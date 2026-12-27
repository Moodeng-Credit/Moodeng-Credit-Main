-- Tests for 20261227181500_clean_for_loan.sql (everything in and nothing odd: loan without a call).
-- Run with supabase/tests/clean_for_loan.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
-- "clean", or "no: why" with "(check)" when only our own check has to run.
create function pg_temp.look(n int) returns text language sql as $$
  select case when (j ->> 'clean')::boolean then 'clean' else 'no: ' || (j ->> 'why') || case when j ? 'needs_check' then ' (check)' else '' end end
    from (select public.clean_for_loan(pg_temp.u(n)) as j) x $$;
create function pg_temp.line(n int, k text) returns text language sql as $$
  select (x ->> 'state') || ': ' || (x ->> 'text') from jsonb_array_elements(public.admin_person_checklist(pg_temp.u(n)) -> 'lines') x where x ->> 'key' = k $$;
-- Somebody with everything in and our check run after it.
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

select pg_temp.good(1);
select pg_temp.is('1 everything in, nothing odd', pg_temp.look(1), 'clean');

-- ── Papers ──
select pg_temp.good(2, array['history=missing', 'payslips=done']);
select pg_temp.is('2 a paper is missing', left(pg_temp.look(2), 18), 'no: Money history:');
select pg_temp.good(3, array['history=done', 'payslips=waiting_team']);
select pg_temp.is('3 sent, nobody looked', left(pg_temp.look(3), 8), 'no: Pay:');
select pg_temp.good(4, array['history=reading', 'payslips=done']);
select pg_temp.is('4 still being read', left(pg_temp.look(4), 18), 'no: Money history:');
select pg_temp.good(5, array['history=done', 'payslips=done', 'bill=done']);
select pg_temp.is('5 a bill that is in', pg_temp.look(5), 'clean');
select pg_temp.good(6, array['history=done', 'payslips=done', 'bill=missing']);
select pg_temp.is('6 a bill that is not', left(pg_temp.look(6), 9), 'no: Bills');
select pg_temp.good(7);
insert into public.paper_passes (user_id, ends_at) values (pg_temp.u(7), now() + interval '1 day');
select pg_temp.is('7 let go on without papers: not "everything in"', left(pg_temp.look(7), 3), 'no:');

-- ── Something odd ──
select pg_temp.good(10);
update public.pre_screenings set intake_result = '{"holds": ["costs"]}' where user_id = pg_temp.u(10);
select pg_temp.is('10 a worry from the interview', pg_temp.look(10), 'no: Bills: nothing left after rent, bills and debts');
select pg_temp.good(11);
update public.pre_screenings set score = 60 where user_id = pg_temp.u(11);
select pg_temp.is('11 weak answers', pg_temp.look(11), 'no: To look at: weak answers in the interview');
select pg_temp.good(12);
update public.test_facts set f = '{"errors": [], "finds": {"betting": [{"php": 500}]}}' where user_id = pg_temp.u(12);
select pg_temp.is('12 betting', pg_temp.look(12), 'no: Betting: betting seen in what they sent');
select pg_temp.good(13);
insert into public.test_issues values (pg_temp.u(13), '[{"key": "pay_not_found", "text": "Pay not proven."}]');
select pg_temp.is('13 one of our other checks is open', pg_temp.look(13), 'no: Pay not proven.');
select pg_temp.good(14);
insert into public.test_unchecked values (pg_temp.u(14));
select pg_temp.is('14 a paper nobody checked for betting', pg_temp.look(14), 'no: a paper nobody has checked for betting yet');
select pg_temp.good(15);
insert into public.linked_account_alerts (user_id, hold_at) values (pg_temp.u(15), now());
select pg_temp.is('15 one borrower per home', pg_temp.look(15), 'no: on hold, one borrower per home');
update public.linked_account_alerts set hold_released_at = now() where user_id = pg_temp.u(15);
select pg_temp.is('15 ...let go', pg_temp.look(15), 'clean');

-- ── Our own check for warnings ──
select pg_temp.good(20);
update public.pre_screenings set auto_check = null where user_id = pg_temp.u(20);
select pg_temp.is('20 it never ran', pg_temp.look(20), 'no: our check for warnings has not run since their newest paper (check)');
update public.pre_screenings set auto_check = jsonb_build_object('flags', '["income questions: Tier 1"]'::jsonb, 'at', now()) where user_id = pg_temp.u(20);
select pg_temp.is('20 it stopped before it looked', right(pg_temp.look(20), 7), '(check)');
select pg_temp.good(21);
insert into public.income_documents (user_id, created_at) values (pg_temp.u(21), now() - interval '5 minutes');
select pg_temp.is('21 a paper came after it', right(pg_temp.look(21), 7), '(check)');
select pg_temp.good(22);
update public.pre_screenings set auto_check = jsonb_build_object('flags', '["linked to an account we blocked"]'::jsonb, 'at', now()) where user_id = pg_temp.u(22);
select pg_temp.is('22 it found something', left(pg_temp.look(22), 6), 'no: ID');
select pg_temp.good(23, array['history=missing', 'payslips=done']);
update public.pre_screenings set auto_check = null where user_id = pg_temp.u(23);
select pg_temp.is('23 not run for someone who is not done anyway', (pg_temp.look(23) like '%(check)')::text, 'false');

-- ── Broken reads are never "nothing found" ──
select pg_temp.good(30);
update public.test_facts set f = '{"errors": ["finds"]}' where user_id = pg_temp.u(30);
select pg_temp.is('30 a part of the facts broke', pg_temp.look(30), 'no: their papers could not be checked just now');
select pg_temp.good(31);
update public.test_papers set papers = '[]' where user_id = pg_temp.u(31);
update public.test_facts set f = '{"errors": [], "pay": {"proven": true, "history": true, "payslip": {"employer": "x"}}}' where user_id = pg_temp.u(31);
select pg_temp.is('31 no list of papers', pg_temp.look(31), 'no: their papers could not be checked just now');
select pg_temp.good(32);
update public.test_facts set f = '"broken"' where user_id = pg_temp.u(32);
select pg_temp.is('32 facts that are no facts', pg_temp.look(32), 'no: their papers could not be checked just now');
select pg_temp.is('33 nobody by that id', left(pg_temp.look(999), 3), 'no:');

-- ── Where they are ──
select pg_temp.good(40);
update public.pre_screenings set team_decision = 'good', team_decided_by = 'Rosa', team_decided_at = now() where user_id = pg_temp.u(40);
select pg_temp.is('40 a yes for a call, no time picked', pg_temp.look(40), 'clean');
update public.pre_screenings set intake_result = '{"holds": ["costs"]}' where user_id = pg_temp.u(40);
select pg_temp.is('40 the yes was for a call to talk about it', left(pg_temp.look(40), 9), 'no: Bills');
update public.pre_screenings set intake_result = '{"holds": []}' where user_id = pg_temp.u(40);
update public.users set video_call_starts_at = now() + interval '1 day', video_call_scheduled_at = now() where id = pg_temp.u(40);
select pg_temp.is('40 the call is booked', left(pg_temp.look(40), 3), 'no:');
select pg_temp.good(41);
update public.pre_screenings set team_decision = 'not_fit', team_decided_at = now() where user_id = pg_temp.u(41);
select pg_temp.is('41 turned down', pg_temp.look(41), 'no: there is no yes or no to give');
select pg_temp.good(42);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(42);
select pg_temp.is('42 can borrow already', pg_temp.look(42), 'no: there is no yes or no to give');
select pg_temp.good(43);
update public.users set market = 'ID' where id = pg_temp.u(43);
select pg_temp.is('43 another market', pg_temp.look(43), 'no: there is no yes or no to give');
select pg_temp.good(44);
insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, expires_at)
values (pg_temp.u(44), 'open', '[{"id": "applicant_ask"}]', 'Rosa', now(), now(), now() + interval '7 days');
select pg_temp.is('44 a question of ours is open', left(pg_temp.look(44), 3), 'no:');

-- ── The checklist: "could not be read" goes away once a pay paper is here ──
select pg_temp.good(50);
update public.pre_screenings set intake_result = '{"holds": ["no_read"]}' where user_id = pg_temp.u(50);
select pg_temp.is('50 read since', pg_temp.line(50, 'pay'), 'done: payslips: here');
select pg_temp.is('50 clean', pg_temp.look(50), 'clean');
select pg_temp.good(51, array['history=done', 'payslips=missing']);
update public.pre_screenings set intake_result = '{"holds": ["no_read"]}' where user_id = pg_temp.u(51);
select pg_temp.is('51 not here yet: still said', pg_temp.line(51, 'pay'), 'missing: payslips: not here yet; a proof of income we could not read');
select pg_temp.good(52);
update public.pre_screenings set intake_result = '{"holds": ["no_read", "unproven"]}' where user_id = pg_temp.u(52);
select pg_temp.is('52 other pay worries stay', pg_temp.line(52, 'pay'), 'person: said far more income than the proof shows');

-- ── The lists ──
select pg_temp.is('60 the board gets only the clean ones', (select string_agg(right(x::text, 2), ' ' order by x) from unnest(public.admin_clean_for_loan(array[pg_temp.u(1), pg_temp.u(1), pg_temp.u(2), pg_temp.u(5), pg_temp.u(999)])) x), '01 05');
select pg_temp.is('60 nobody asked for', public.admin_clean_for_loan('{}')::text, '{}');
create temp view due as select x ->> 'name' as name, (x ->> 'needs_check')::boolean as chk from jsonb_array_elements(public.clean_for_loan_due()) x;
select pg_temp.is('61 the run: whose check has to run', (select string_agg(name, ', ' order by name) from due where chk), 'Sample 20, Sample 21');
select pg_temp.is('61 who to tell the team about', (select string_agg(name, ', ' order by name) from due where not chk), 'Sample 1, Sample 15, Sample 5, Sample 50');
update public.pre_screenings set loan_offer_at = now() where user_id in (pg_temp.u(1), pg_temp.u(20));
select pg_temp.is('61 told once', (select string_agg(name, ', ' order by name) from due), 'Sample 15, Sample 20, Sample 21, Sample 5, Sample 50');
update public.pre_screenings set loan_no_call_at = now() where user_id = pg_temp.u(5);
select pg_temp.is('61 approved: gone', (select count(*)::text from due where name = 'Sample 5'), '0');

update public.pre_screenings set loan_check_at = now() - interval '1 hour' where user_id = pg_temp.u(20);
update public.pre_screenings set loan_check_at = now() - interval '4 hours' where user_id = pg_temp.u(21);
select pg_temp.is('61 a check that failed waits, then goes again', (select string_agg(name, ', ' order by name) from due where chk), 'Sample 21');
update public.pre_screenings set team_card = null where user_id in (pg_temp.u(15), pg_temp.u(21));
update public.pre_screenings set team_card = null, followup_card = '{"chat": 1, "msg": 3}' where user_id = pg_temp.u(50);
select pg_temp.is('61 no card to say it under', (select string_agg(name, ', ' order by name) from due), 'Sample 50');

-- ── Who may read it ──
select pg_temp.is('70 grants', (select string_agg(r || ':' || f || '=' || has_function_privilege(r, f, 'execute')::text, ' ' order by o, r)
  from unnest(array['anon', 'authenticated']) r, unnest(array['public.admin_clean_for_loan(uuid[])', 'public.clean_for_loan_due()', 'public.clean_for_loan(uuid)']) with ordinality t(f, o)),
  'anon:public.admin_clean_for_loan(uuid[])=false authenticated:public.admin_clean_for_loan(uuid[])=true anon:public.clean_for_loan_due()=false authenticated:public.clean_for_loan_due()=false anon:public.clean_for_loan(uuid)=false authenticated:public.clean_for_loan(uuid)=false');
create or replace function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select false $$;
do $$ begin
  perform public.admin_clean_for_loan(array[pg_temp.u(1)]);
  insert into results (name, ok, detail) values ('70 somebody who is not on the team', false, 'it answered');
exception when insufficient_privilege then insert into results (name, ok, detail) values ('70 somebody who is not on the team', true, '');
end $$;

select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of stuck_people.test.sql and person_checklist.test.sql ──
alter table public.pre_screenings add column if not exists team_card jsonb, add column if not exists followup_card jsonb;
create table public.linked_account_alerts (user_id uuid, hold_at timestamptz, hold_released_at timestamptz);
create table public.borrower_statements (user_id uuid, submitted_at timestamptz, created_at timestamptz);
create table public.test_issues (user_id uuid, j jsonb);
create table public.test_unchecked (user_id uuid);
create function app_private.open_issues(p uuid, l boolean) returns jsonb language sql stable as $$ select coalesce((select j from public.test_issues where user_id = p), '[]'::jsonb) $$;
create function app_private.paper_not_checked(p uuid) returns jsonb language sql stable as $$ select case when exists (select 1 from public.test_unchecked where user_id = p) then '[{}]' else '[]' end::jsonb $$;
\endif

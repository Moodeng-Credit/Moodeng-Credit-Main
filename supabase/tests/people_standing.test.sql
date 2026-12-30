-- Tests for 20261229100000_admin_people_standing.sql (where a few people stand, without the whole list).
-- Run with supabase/tests/people_standing.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.refused(p_name text, p_sql text, p_want text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into results (name, ok, detail) values (p_name, false, 'it was let through');
exception when others then
  insert into results (name, ok, detail) values (p_name, sqlerrm = p_want, 'got ' || sqlerrm || ', want ' || p_want);
end $$;
create function pg_temp.signed_in(p_role text, p_admin text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('role', p_role)::text, false), set_config('test.admin', p_admin, false) $$;
create function pg_temp.person(n int, p_joined interval, p_access text default 'none') returns void language sql as $$
  insert into public.users (id, username, display_name, loan_access_status, loan_access_approved_at, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'Sample ' || n, p_access, case when p_access = 'approved' then now() - p_joined end,
          now() - p_joined, now() - p_joined, now() - p_joined, now() - p_joined, true) $$;
create function pg_temp.graded(n int, p_age interval) returns void language sql as $$
  insert into public.pre_screenings (user_id, name, status, sent_at, graded_at, created_at)
  values (pg_temp.u(n), 'Sample ' || n, 'graded', now() - p_age, now() - p_age, now() - p_age - interval '1 day') $$;
select pg_temp.signed_in('service_role', 'no');

-- ── The people: one of every kind the list tells apart ──
select pg_temp.person(1, '9 days'), pg_temp.graded(1, '2 days');                       -- waits for our yes or no
insert into public.test_papers values (pg_temp.u(1), '[{"id": "papers_history", "state": "missing", "tone": "theirs", "label": "One month of GCash or bank history"}]');
select pg_temp.person(2, '9 days'), pg_temp.graded(2, '5 days');                       -- asked, and none of our reminders reach them
insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, expires_at)
values (pg_temp.u(2), 'open', '[{"id": "wallet", "label": "Your GCash screen"}]', 'Rosa', now() - interval '3 days', now() - interval '3 days', now() + interval '4 days');
select pg_temp.person(3, '2 days');                                                    -- never opened the interview
select pg_temp.person(4, '90 days'), pg_temp.graded(4, '80 days');                     -- graded long ago, no yes or no yet
select pg_temp.person(5, '30 days', 'approved');                                       -- has a request on the board
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, created_at) values (pg_temp.u(5), 'Requested', 'Unpaid', 15, now() - interval '1 day');
select pg_temp.person(6, '90 days', 'approved');                                       -- their request ran out 53 days ago
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, created_at) values (pg_temp.u(6), 'Requested', 'Unpaid', 15, now() - interval '60 days');
select pg_temp.person(7, '90 days');                                                   -- joined long ago, nothing open
select pg_temp.person(8, '9 days');  update public.users set is_test = true where id = pg_temp.u(8);
select pg_temp.person(9, '9 days');  update public.users set user_role = 'lender' where id = pg_temp.u(9);
select pg_temp.person(10, '9 days'); insert into public.admin_users values (pg_temp.u(10), true);
select pg_temp.person(11, '9 days'); update public.users set market = 'ID' where id = pg_temp.u(11);
select pg_temp.person(12, '9 days', 'rejected');                                       -- turned down
select pg_temp.person(13, '30 days', 'approved');                                      -- is paying back
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, created_at, funded_at) values (pg_temp.u(13), 'Lent', 'Unpaid', 15, now() - interval '3 days', now() - interval '2 days');

create temp table list as select x ->> 'user_id' as id, x from jsonb_array_elements(app_private.stuck_people_rows(45)) x;
create temp table standing as select x ->> 'user_id' as id, x from jsonb_array_elements(public.admin_people_standing((select array_agg(id) from public.users))) x;
create temp table one as select u.id::text as id, x from public.users u cross join lateral (select public.admin_stuck_person(u.id) as x offset 0) o where x is not null;

-- ── 1. The same people and the same answers as the list ──
select pg_temp.is('1 who is on the list', (select string_agg(ltrim(right(id, 3), '0'), ' ' order by id) from list), '1 2 3 4 5');
select pg_temp.is('1 the same people, a few at a time', (select string_agg(ltrim(right(id, 3), '0'), ' ' order by id) from standing), '1 2 3 4 5');
select pg_temp.is('1 the same people, one at a time', (select string_agg(ltrim(right(id, 3), '0'), ' ' order by id) from one), '1 2 3 4 5');
select pg_temp.is('1 the step and its sentence, word for word', (select count(*) from list l join standing s using (id)
  where s.x = jsonb_build_object('user_id', l.x -> 'user_id', 'stage', l.x -> 'stage', 'whose', l.x -> 'whose', 'since', l.x -> 'since', 'detail', l.x -> 'detail', 'team_line', l.x -> 'team_line'))::text, '5');
select pg_temp.is('1 one person: the whole row, without the risk group', (select count(*) from list l join one o using (id) where o.x = l.x - 'risk')::text, '5');
select pg_temp.is('1 the rows really differ', (select string_agg(concat_ws('/', x ->> 'stage', x ->> 'whose'), ' ' order by id) from list), 'decision/us asked/them interview_start/them decision/us board/us');
select pg_temp.is('1 what is missing is there', (select x ->> 'missing' from one where id = pg_temp.u(1)::text), 'Not asked for yet: one month of GCash or bank history.');
select pg_temp.is('1 so is our check-in', ((select x -> 'check_in_at' from one where id = pg_temp.u(3)::text) is not null)::text, 'true');
select pg_temp.is('1 nobody reaches them: the sentence says it', (select (x ->> 'write_by_hand') || ' ' || (x ->> 'team_line' like '%write to them by hand.')::text from one where id = pg_temp.u(2)::text), 'true true');
select pg_temp.is('1 and the light answer too', (select (x ->> 'team_line' like '%write to them by hand.')::text from standing where id = pg_temp.u(2)::text), 'true');

-- ── 2. Never more than what was asked for ──
select pg_temp.is('2 only who was asked for', (select string_agg(x ->> 'user_id', ' ') from jsonb_array_elements(public.admin_people_standing(array[pg_temp.u(1), pg_temp.u(1), pg_temp.u(7)])) x), pg_temp.u(1)::text);
select pg_temp.is('2 nobody asked for: nobody', public.admin_people_standing(null)::text || public.admin_people_standing('{}')::text || public.admin_people_standing(array[null]::uuid[])::text, '[][][]');
select pg_temp.is('2 one person: no name, no row', public.admin_stuck_person(null)::text, null);
select pg_temp.is('2 six fields, no more', (select string_agg(k, ' ' order by k) from (select distinct jsonb_object_keys(x) k from standing) a), 'detail since stage team_line user_id whose');
select pg_temp.is('2 the risk group is not read here', (select count(*) from one where x ? 'risk')::text, '0');
select pg_temp.is('2 400 people is the most', jsonb_array_length(public.admin_people_standing((select array_agg(pg_temp.u(g)) from generate_series(1, 400) g)))::text, '5');
select pg_temp.refused('2 401 is too many', 'select public.admin_people_standing((select array_agg(gen_random_uuid()) from generate_series(1, 401)))', 'Too many people at once');

-- ── 3. Who may ask ──
select pg_temp.signed_in('authenticated', 'no');
select pg_temp.refused('3 a borrower cannot ask', format('select public.admin_people_standing(array[%L]::uuid[])', pg_temp.u(1)), 'Admins only');
select pg_temp.refused('3 nor for one person', format('select public.admin_stuck_person(%L)', pg_temp.u(1)), 'Admins only');
select pg_temp.signed_in('authenticated', 'yes');
select pg_temp.is('3 an admin can', jsonb_array_length(public.admin_people_standing(array[pg_temp.u(1)]))::text || ' ' || (public.admin_stuck_person(pg_temp.u(1)) ->> 'stage'), '1 decision');
select pg_temp.is('3 rights', (select string_agg(p.proname || ':' || r || '=' || has_function_privilege(r, p.oid, 'execute')::text, ' ' order by p.proname, r)
    from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r where p.proname in ('admin_people_standing', 'admin_stuck_person', 'stuck_rows')),
  'admin_people_standing:anon=false admin_people_standing:authenticated=true admin_people_standing:service_role=true admin_stuck_person:anon=false admin_stuck_person:authenticated=true admin_stuck_person:service_role=true stuck_rows:anon=false stuck_rows:authenticated=false stuck_rows:service_role=false');
select pg_temp.is('3 they may take 25 seconds, as the list', (select string_agg(array_to_string(p.proconfig, ' '), ' | ') from pg_proc p where p.proname in ('admin_people_standing', 'admin_stuck_person')),
  'search_path="" statement_timeout=25s | search_path="" statement_timeout=25s');

select 'FAILED ' || name || ': ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of the others: who asks comes from the sign-in, and what the row reads beside the step ──
create or replace function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select current_setting('test.admin', true) = 'yes' $$;
create or replace function app_private.check_in_at(p_user uuid, p_stage jsonb) returns timestamptz language sql stable as $$ select '2026-12-01T00:00:00Z'::timestamptz $$;
create or replace function app_private.stage_risk(p_user uuid) returns jsonb language sql stable as $$ select '{"label": "Sample group"}'::jsonb $$;
\endif

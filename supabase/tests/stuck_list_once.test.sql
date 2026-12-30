-- Tests for 20261229110000_stuck_list_once.sql (the risk group only for who is read, the dots with the list, nobody worked
-- out twice). Run with supabase/tests/stuck_list_once.sh. Expected "N/N passed" twice: after the update, and after its
-- ROLLBACK. Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
-- One moment for all of it: the answers hold how long ago things were.
begin;
select :'part' = 'new' as is_new \gset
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
create function pg_temp.nums(p text[]) returns text language sql as $$ select string_agg(ltrim(right(x, 3), '0'), ' ' order by x) from unnest(p) x $$;
select pg_temp.signed_in('service_role', 'no');

create temp table was as select x ->> 'user_id' as id, x, n from jsonb_array_elements(app_private.was_stuck_people_rows(45)) with ordinality t(x, n);
create temp table list as select x ->> 'user_id' as id, x, n from jsonb_array_elements(public.admin_stuck_people(45)) with ordinality t(x, n);
create temp table dots as select x ->> 'user_id' as id, x from jsonb_array_elements(public.admin_people_paths((select array_agg(id) from public.users))) x;
create temp table was_dots as select u.id::text as id, x from public.users u cross join lateral (select app_private.was_person_path_facts(u.id) as x offset 0) o;

-- ── 1. The same people, the same answers, the same order: after the update and after the way back ──
select pg_temp.is('1 who is on the list', (select pg_temp.nums(array_agg(id)) from was), '1 2 3 4 5 6 7 8');
select pg_temp.is('1 the list: nobody new, nobody lost', (select pg_temp.nums(array_agg(id)) from list), '1 2 3 4 5 6 7 8');
select pg_temp.is('1 every row the same but for the risk group, in the same place', (select count(*) from was w join list l using (id) where l.x - 'risk' = w.x - 'risk' and l.n = w.n)::text, '8');
select pg_temp.is('1 the dots one by one, as before', (select count(*) from was_dots w join dots d using (id) where d.x = w.x)::text || ' of ' || (select count(*) from public.users), '9 of 9');
select pg_temp.is('1 what is missing, asked with two arguments', (select count(*) from was w where app_private.person_gaps(w.id::uuid, w.x) is not distinct from app_private.was_person_gaps(w.id::uuid, w.x))::text, '8');
select pg_temp.is('1 papers that cannot be read: nothing is said about them, the person stays', (select (x ? 'gaps')::text || ' ' || (x ->> 'stage') from list where id = pg_temp.u(6)::text), 'false decision');
select pg_temp.is('1 both keep their 25 seconds', (select string_agg(array_to_string(p.proconfig, ' '), ' | ') from pg_proc p where p.proname in ('admin_stuck_people', 'admin_people_paths')),
  'search_path="" statement_timeout=25s | search_path="" statement_timeout=25s');

\if :is_new
create temp table page as select x ->> 'user_id' as id, x, n from jsonb_array_elements(public.admin_stuck_page(45)) with ordinality t(x, n);

-- ── 2. The risk group: who stopped lately, and who waits for our yes or no however long ago ──
select pg_temp.is('2 who has one', (select pg_temp.nums(array_agg(id)) from list where x ->> 'risk' is not null), '1 2 3 4 6 8');
select pg_temp.is('2 it is the one of before', (select count(*) from was w join list l using (id) where l.x ->> 'risk' is not null and l.x -> 'risk' = w.x -> 'risk')::text, '6');
select pg_temp.is('2 for everybody else the field is there and empty', (select string_agg(l.x -> 'risk' #>> '{}', '') || count(*) from list l where l.x ? 'risk' and l.x ->> 'risk' is null), null);
select pg_temp.is('2 ...so nothing that reads it breaks', (select count(*) from list where x ? 'risk')::text, '8');

-- ── 3. The list with the dots ──
select pg_temp.is('3 the same rows in the same places', (select count(*) from list l join page p using (id) where p.x - 'path' = l.x and p.n = l.n)::text || ' of ' || (select count(*) from page), '8 of 8');
select pg_temp.is('3 the dots of who is on the page; not of 8, who is off it since our check-in', (select pg_temp.nums(array_agg(id)) from page where x ? 'path'), '1 2 3 4 6');
select pg_temp.is('3 they are the dots of before', (select count(*) from page p join was_dots d using (id) where p.x ? 'path' and p.x -> 'path' = d.x)::text, '5');
select pg_temp.is('3 papers that cannot be read: dots without papers, as before', (select (x #>> '{path,papers_known}') || ' ' || (x #>> '{path,papers}') from page where id = pg_temp.u(6)::text), 'false []');
select pg_temp.is('3 only on the page', (select count(*) from list where x ? 'path')::text || (select count(*) from jsonb_array_elements(app_private.stuck_rows(45, null, 'row')) x where x ? 'path' or x ? 'risk')::text, '00');
-- Nobody's papers are read twice: the stand-in counts.
do $$ begin perform setval('public.test_reads', 1, false), public.admin_stuck_page(45); end $$;
select pg_temp.is('3 papers read once each for the page', (nextval('public.test_reads') - 1)::text, '5');

-- ── 4. Who may ask ──
select pg_temp.signed_in('authenticated', 'no');
select pg_temp.refused('4 a borrower cannot', 'select public.admin_stuck_page(45)', 'Admins only');
select pg_temp.signed_in('authenticated', 'yes');
select pg_temp.is('4 an admin can', jsonb_array_length(public.admin_stuck_page())::text, '8');
select pg_temp.is('4 rights', (select string_agg(p.oid::regprocedure || ' ' || r, ', ' order by p.proname, r) from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
   where (p.proname in ('admin_stuck_page', 'person_papers_or_null', 'stuck_rows', 'stuck_people_rows') or p.proname in ('person_gaps', 'person_path_facts')) and has_function_privilege(r, p.oid, 'execute')),
  'admin_stuck_page(integer) authenticated, admin_stuck_page(integer) service_role');
select pg_temp.is('4 it may take 25 seconds', (select array_to_string(p.proconfig, ' ') from pg_proc p where p.proname = 'admin_stuck_page'), 'search_path="" statement_timeout=25s');

-- ── 5. Somebody changed the list since: the update stops instead of losing it ──
select pg_temp.is('5 it knows its own version', (select string_agg((position('20261229110000' in p.prosrc) > 0)::text, ' ') from pg_proc p where p.oid in ('app_private.stuck_people_rows(integer)'::regprocedure, 'app_private.person_gaps(uuid, jsonb)'::regprocedure, 'app_private.person_path_facts(uuid)'::regprocedure)), 'true true true');
\else
select pg_temp.is('6 back: the texts of before', (select string_agg(md5(p.prosrc), ' ' order by p.proname) from pg_proc p where p.proname in ('stuck_people_rows', 'person_gaps', 'person_path_facts')),
  '10f1d736e59a1e2ab836c82017a14164 a9f3033150110309ce9d6aedac99e75b 5123eb0fba99ff05fe4cd443c074e829');
select pg_temp.is('6 everybody has a risk group again', (select count(*) from was w join list l using (id) where l.x = w.x)::text, '8');
select pg_temp.is('6 what the update brought is gone', (to_regprocedure('public.admin_stuck_page(integer)') is null and to_regprocedure('app_private.person_papers_or_null(uuid)') is null)::text, 'true');
select pg_temp.is('6 the menu and the person page still work', jsonb_array_length(public.admin_people_standing((select array_agg(id) from public.users)))::text || ' ' || (public.admin_stuck_person(pg_temp.u(1)) ->> 'stage'), '8 decision');
\endif

commit;
select 'FAILED ' || name || ': ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of the others, and the people. Then the functions of before under other names ──
create sequence public.test_reads;
drop function app_private.person_papers(uuid);
create function app_private.person_papers(p_user uuid) returns jsonb language plpgsql volatile as $$
begin
  perform nextval('public.test_reads');
  if p_user = '00000000-0000-0000-0000-000000000006' then raise exception 'a paper that breaks the check'; end if;
  return (select jsonb_build_object('on', true, 'pass', false, 'rows', papers) from public.test_papers where user_id = p_user);
end $$;
-- Our check-in: long ago for 8, an hour ago for everybody else.
create or replace function app_private.check_in_at(p_user uuid, p_stage jsonb) returns timestamptz language sql stable as $$
  select now() - case when p_user = '00000000-0000-0000-0000-000000000008' then interval '30 hours' else interval '1 hour' end $$;
create or replace function app_private.stage_risk(p_user uuid) returns jsonb language sql stable as $$ select jsonb_build_object('label', 'Sample group ' || right(p_user::text, 1)) $$;

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.person(n int, p_joined interval, p_access text default 'none') returns void language sql as $$
  insert into public.users (id, username, display_name, loan_access_status, loan_access_approved_at, messenger_verified_at, messenger_psid, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'Sample ' || n, p_access, case when p_access = 'approved' then now() - p_joined end,
          now() - p_joined, 'psid' || n, now() - p_joined, now() - p_joined, now() - p_joined, true) $$;
create function pg_temp.graded(n int, p_age interval) returns void language sql as $$
  insert into public.pre_screenings (user_id, name, status, sent_at, graded_at, created_at)
  values (pg_temp.u(n), 'Sample ' || n, 'graded', now() - p_age, now() - p_age, now() - p_age - interval '1 day') $$;
select pg_temp.person(1, '9 days'), pg_temp.graded(1, '2 days');                       -- waits for our yes or no
insert into public.test_papers select pg_temp.u(g), '[{"id": "papers_history", "state": "missing", "tone": "theirs", "label": "One month of GCash or bank history"}, {"id": "papers_payslips", "state": "done", "tone": "done", "label": "Payslips for the whole month"}]' from unnest(array[1, 2, 4, 5]) g;
select pg_temp.person(2, '9 days'), pg_temp.graded(2, '5 days');                       -- asked, no answer
insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, expires_at)
values (pg_temp.u(2), 'open', '[{"id": "wallet", "label": "Your GCash screen"}]', 'Rosa', now() - interval '3 days', now() - interval '3 days', now() + interval '4 days');
select pg_temp.person(3, '2 days');                                                    -- never opened the interview, no papers known
select pg_temp.person(4, '90 days'), pg_temp.graded(4, '80 days');                     -- graded long ago, no yes or no yet
select pg_temp.person(5, '30 days', 'approved');                                       -- approved a month ago, never asked for a loan
select pg_temp.person(6, '9 days'), pg_temp.graded(6, '1 day');                        -- their papers cannot be read
select pg_temp.person(7, '30 days');                                                   -- stopped a month ago, before the interview
select pg_temp.person(8, '3 days');                                                    -- the same three days ago, and no answer to our check-in
select pg_temp.person(9, '9 days', 'rejected');                                        -- turned down
do $$
declare
  v text;
begin
  for v in select replace(replace(replace(pg_get_functiondef(f), 'app_private.stuck_people_rows(', 'app_private.was_stuck_people_rows('),
                                  'app_private.person_gaps(', 'app_private.was_person_gaps('), 'app_private.person_path_facts(', 'app_private.was_person_path_facts(')
             from unnest(array['app_private.person_gaps(uuid, jsonb)', 'app_private.person_path_facts(uuid)', 'app_private.stuck_people_rows(integer)']::regprocedure[]) f loop
    execute v;
  end loop;
end $$;
\endif

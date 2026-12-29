-- Tests for 20261229120000_stuck_saved_copy.sql (the last answer of Stuck people is kept, and shown until the new one is there).
-- Run with supabase/tests/stuck_saved_copy.sh. Expected: "N/N passed". Made-up people only: the ones of stuck_list_once.test.sql.
\set ON_ERROR_STOP 1
-- Not one transaction: what a Refresh means depends on when a call starts.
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
create function pg_temp.who(p jsonb) returns text language sql as $$ select string_agg(ltrim(right(x ->> 'user_id', 3), '0'), ' ' order by x ->> 'user_id') from jsonb_array_elements(p -> 'people') x $$;
create function pg_temp.reads() returns int language sql as $$ select (nextval('public.test_reads') - 1)::int $$;
create function pg_temp.count_from_here() returns void language sql as $$ select setval('public.test_reads', 1, false) $$;
create function pg_temp.of(p jsonb, n int) returns jsonb language sql as $$ select x from jsonb_array_elements(p -> 'people') x where x ->> 'user_id' = pg_temp.u(n)::text $$;
select pg_temp.signed_in('service_role', 'no');

-- ── 1. The first answer, and the copy of it ──
select pg_temp.is('1 no copy yet: nothing, not an empty list', public.admin_stuck_saved()::text, null);
create temp table first as select public.admin_stuck_now() as a;
-- Without check_in_at: the stand-in takes it from the clock, and these are two calls.
create function pg_temp.plain(p jsonb) returns jsonb language sql as $$ select jsonb_agg(x - 'check_in_at' order by n) from jsonb_array_elements(p) with ordinality t(x, n) $$;
select pg_temp.is('1 the new answer is the page''s own, in its order', (select (pg_temp.plain(a -> 'people') = pg_temp.plain(public.admin_stuck_page()))::text from first), 'true');
select pg_temp.is('1 it is not old', (select a ->> 'age_s' from first), '0');
select pg_temp.count_from_here();
select pg_temp.is('1 the copy is that answer', (select (public.admin_stuck_saved() -> 'people' = a -> 'people')::text from first), 'true');
select pg_temp.is('1 nobody is worked out for it', pg_temp.reads()::text, '0');

-- ── 2. When a new answer is made ──
select pg_temp.count_from_here();
select count(public.admin_stuck_now());
select pg_temp.is('2 one of a moment ago is good enough', pg_temp.reads()::text, '0');
select pg_temp.count_from_here();
select count(public.admin_stuck_now(true));
select pg_temp.is('2 Refresh always makes a new one', pg_temp.reads()::text, '5');
update app_private.stuck_saved set at = now() - interval '21 seconds';
select pg_temp.is('2 the copy says how old it is', (public.admin_stuck_saved() ->> 'age_s'), '21');
select pg_temp.count_from_here();
select count(public.admin_stuck_now());
select pg_temp.is('2 over 20 seconds old: a new one', pg_temp.reads()::text, '5');
select pg_temp.is('2 it takes the place of the old one', (select count(*) || ' ' || (max(at) > now() - interval '5 seconds')::text from app_private.stuck_saved), '1 true');

-- ── 3. What the team did since the copy was made ──
update app_private.stuck_saved set at = now() - interval '1 hour', people = (select jsonb_agg(x || '{"team_line": "from the copy"}') from jsonb_array_elements(people) x);
select pg_temp.is('3 nothing happened: all from the copy', (select count(*) from jsonb_array_elements(public.admin_stuck_saved() -> 'people') x where x ->> 'team_line' = 'from the copy')::text, '8');
update public.pre_screenings set team_decision = 'bad', team_decided_at = now() where user_id = pg_temp.u(1);
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(1);
select pg_temp.count_from_here();
select pg_temp.is('3 somebody got our no: off the list at once', pg_temp.who(public.admin_stuck_saved()), '2 3 4 5 6 7 8');
insert into public.proof_requests (user_id, status, items, created_by, created_at, sent_at, expires_at)
values (pg_temp.u(4), 'open', '[{"id": "wallet", "label": "Your GCash screen"}]', 'Rosa', now(), now(), now() + interval '7 days');
insert into public.person_updates (user_id, step, body, ways, sent_by_name) values (pg_temp.u(3), 'interview', 'Sample words', '{Messenger}', 'Rosa');
create temp table after as select public.admin_stuck_saved() as a;
select pg_temp.is('3 asked for papers: read again, now it is their move', (select pg_temp.of(a, 4) ->> 'whose' from after), 'them');
select pg_temp.is('3 written to: the dots know by whom', (select pg_temp.of(a, 3) #>> '{path,update,by}' from after), 'Rosa');
select pg_temp.is('3 everybody else as in the copy, everybody once', (select count(*) filter (where x ->> 'team_line' = 'from the copy') || ' ' || count(*) || ' ' || count(distinct x ->> 'user_id')
  from after, jsonb_array_elements(a -> 'people') x), '5 7 7');
select pg_temp.is('3 the copy itself is not written over', (select count(*) from app_private.stuck_saved, jsonb_array_elements(people) x where x ->> 'team_line' = 'from the copy')::text, '8');
-- The buttons on a call and "Approve for loan" write on the account only.
update public.users set loan_access_status = 'approved', loan_access_approved_at = now(), updated_at = now() where id = pg_temp.u(6);
select pg_temp.is('3 approved for a loan: not shown as waiting for our yes', (coalesce(pg_temp.of(public.admin_stuck_saved(), 6) ->> 'stage', 'gone') <> 'decision')::text, 'true');
update public.users set loan_access_status = 'rejected', updated_at = now() where id = pg_temp.u(7);
select pg_temp.is('3 our no on the account: off the list', (pg_temp.of(public.admin_stuck_saved(), 7) is null)::text, 'true');
update public.users set video_call_outcome = 'no_show', video_call_outcome_at = now(), updated_at = now() where id = pg_temp.u(8);
select pg_temp.is('3 their call was marked: read again', (pg_temp.of(public.admin_stuck_saved(), 8) ->> 'team_line' is distinct from 'from the copy')::text, 'true');
update public.users set updated_at = now() where id = pg_temp.u(5);
select pg_temp.is('3 anything else on an account: as in the copy', pg_temp.of(public.admin_stuck_saved(), 5) ->> 'team_line', 'from the copy');
-- More than 8: the last 8 are read again, the others are not shown as they were.
update public.pre_screenings set team_decided_at = null;
update public.users set updated_at = now() - interval '2 days' where id <= pg_temp.u(10);
delete from public.person_updates;
delete from public.proof_requests where user_id = pg_temp.u(4);
insert into public.users (id, username, display_name, loan_access_status, created_at) select pg_temp.u(g), 'sample' || g, 'Sample ' || g, 'none', now() - interval '3 days' from generate_series(11, 20) g;
insert into public.person_updates (user_id, step, body, ways, created_at) select pg_temp.u(g), 'interview', 'Sample words', '{Messenger}', now() - make_interval(mins => 30 - g) from generate_series(11, 20) g;
update app_private.stuck_saved set people = people || jsonb_build_array(jsonb_build_object('user_id', pg_temp.u(11), 'team_line', 'from the copy'));
select pg_temp.is('3 the last 8, and nobody as they were', (select count(*) from jsonb_array_elements(public.admin_stuck_saved() -> 'people') x where x ->> 'user_id' between pg_temp.u(11)::text and pg_temp.u(20)::text)
  || ' ' || (pg_temp.of(public.admin_stuck_saved(), 20) is not null) || ' ' || (pg_temp.of(public.admin_stuck_saved(), 11) is not null), '8 true false');
-- Turned down long ago, not in the copy, and they only opened the app: they take nobody's place.
insert into public.users (id, username, loan_access_status, updated_at) select pg_temp.u(g), 'old' || g, 'rejected', now() + interval '1 minute' from generate_series(21, 30) g;
select pg_temp.is('3 somebody turned down long ago takes no place', (select count(*) from jsonb_array_elements(public.admin_stuck_saved() -> 'people') x where x ->> 'user_id' between pg_temp.u(11)::text and pg_temp.u(20)::text)::text, '8');
delete from public.users where id between pg_temp.u(21) and pg_temp.u(30);
delete from public.person_updates;

-- ── 4. A copy that must not be shown ──
delete from public.pre_screenings where user_id = pg_temp.u(2);
delete from public.proof_requests where user_id = pg_temp.u(2);
delete from public.test_papers where user_id = pg_temp.u(2);
delete from public.users where id = pg_temp.u(2);
select pg_temp.is('4 an account that is gone is not shown from the copy', (pg_temp.of(public.admin_stuck_saved(), 2) is null)::text, 'true');
update app_private.stuck_saved set at = now() - interval '25 hours';
select pg_temp.is('4 older than a day: none', public.admin_stuck_saved()::text, null);

-- ── 5. Who may ask ──
select pg_temp.signed_in('authenticated', 'no');
select pg_temp.refused('5 a borrower gets no new answer', 'select public.admin_stuck_now()', 'Admins only');
select pg_temp.refused('5 a borrower gets no copy', 'select public.admin_stuck_saved()', 'Admins only');
select pg_temp.is('5 ...and changed nothing by asking', (select (at < now() - interval '24 hours')::text from app_private.stuck_saved), 'true');
select pg_temp.signed_in('authenticated', 'yes');
select pg_temp.is('5 an admin gets a new answer', (jsonb_array_length(public.admin_stuck_now() -> 'people') > 5)::text, 'true');
select pg_temp.is('5 ...and the copy', (public.admin_stuck_saved() is not null)::text, 'true');
select pg_temp.is('5 rights', (select string_agg(p.oid::regprocedure || ' ' || r, ', ' order by p.proname, r) from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
   where p.proname in ('admin_stuck_now', 'admin_stuck_saved') and has_function_privilege(r, p.oid, 'execute')),
  'admin_stuck_now(boolean) authenticated, admin_stuck_now(boolean) service_role, admin_stuck_saved() authenticated, admin_stuck_saved() service_role');
select pg_temp.is('5 nobody reads the table itself', (select string_agg(r || ' ' || x, ', ') from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete']) x
   where has_table_privilege(r, 'app_private.stuck_saved', x)), null);
select pg_temp.is('5 locked for everybody else', (select relrowsecurity::text from pg_class where oid = 'app_private.stuck_saved'::regclass), 'true');
select pg_temp.is('5 a new answer may take 25 seconds', (select array_to_string(p.proconfig, ' ') from pg_proc p where p.proname = 'admin_stuck_now'), 'search_path="" statement_timeout=25s');

select 'FAILED ' || name || ': ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

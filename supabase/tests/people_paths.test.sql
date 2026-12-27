-- Tests for 20261227100000_people_paths.sql (the facts behind the line of dots, and the update to a stuck person).
-- Run with supabase/tests/people_paths.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.f(n int) returns jsonb language sql as $$ select public.admin_people_paths(array[pg_temp.u(n)]) -> 0 $$;
create function pg_temp.refused(p_name text, p_sql text, p_want text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into results (name, ok, detail) values (p_name, false, 'it was let through');
exception when others then
  insert into results (name, ok, detail) values (p_name, sqlerrm = p_want, 'got ' || sqlerrm || ', want ' || p_want);
end $$;
create function pg_temp.who(p_role text, p_admin text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('role', p_role)::text, false), set_config('test.admin', p_admin, false) $$;
create function pg_temp.person(n int) returns void language sql as $$
  insert into public.users (id, username, display_name, loan_access_status, messenger_verified_at, messenger_psid, about_you_at, household_pledge_at, created_at, prescreen_path, preferred_locale)
  values (pg_temp.u(n), 'sample' || n, 'Sample ' || n, 'none', now() - interval '9 days', 'psid' || n, now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true, 'fil');
  insert into public.pre_screenings (id, user_id, status, sent_at, graded_at, created_at)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days') $$;
select pg_temp.who('service_role', 'no');

-- ── 1. The facts ──
select pg_temp.person(1);
insert into public.test_papers values (pg_temp.u(1), '[
  {"id": "papers_history", "state": "not_enough", "code": "short_history", "days": "12", "label": "One month of GCash or bank history"},
  {"id": "papers_payslips", "state": "done", "label": "Payslips for the whole month"},
  {"id": "papers_medical", "state": "missing", "label": "The prescription or hospital bill"}]');
insert into public.messenger_contact_events values (pg_temp.u(1), 'psid1', 'message', now() - interval '3 days'), (pg_temp.u(1), 'psid1', 'opened', now());
select pg_temp.is('1 the step comes from person_stage', pg_temp.f(1) ->> 'stage', app_private.person_stage(pg_temp.u(1)) ->> 'stage');
select pg_temp.is('1 connected by Messenger', pg_temp.f(1) ->> 'contact', 'messenger');
select pg_temp.is('1 the interview is sent and graded', (pg_temp.f(1) ->> 'interview_sent') || ' ' || (pg_temp.f(1) ->> 'interview_graded'), 'true true');
select pg_temp.is('1 papers: whose move', (select string_agg(x ->> 'id' || '=' || (x ->> 'tone') || '/' || (x ->> 'asked'), ' ') from jsonb_array_elements(pg_temp.f(1) -> 'papers') x),
  'papers_history=theirs/true papers_payslips=done/false papers_medical=theirs/false');
select pg_temp.is('1 papers: the name and the words', pg_temp.f(1) #>> '{papers,0,name}', 'one month of GCash or bank history');
select pg_temp.is('1 health is never spelled out', (pg_temp.f(1)::text ~* '(hospital|prescription)')::text, 'false');
select pg_temp.is('1 no yes, no ID, no request, no loan', concat_ws(' ', pg_temp.f(1) ->> 'yes', pg_temp.f(1) ->> 'id_ok', pg_temp.f(1) ->> 'request', pg_temp.f(1) ->> 'had_loan'), 'false false false false');
select pg_temp.is('1 when they last wrote: a message only', ((pg_temp.f(1) ->> 'wrote_at')::timestamptz < now() - interval '2 days')::text, 'true');
update public.pre_screenings set team_decision = 'good', team_decided_at = now() where user_id = pg_temp.u(1);
update public.users set video_call_starts_at = now() + interval '1 day', is_didit = 'ACTIVE' where id = pg_temp.u(1);
select pg_temp.is('1 our yes, the call and the ID', concat_ws(' ', pg_temp.f(1) ->> 'yes', pg_temp.f(1) ->> 'id_ok', pg_temp.f(1) ->> 'stage', pg_temp.f(1) ->> 'blocker'), 'true true call call_booked');
select pg_temp.is('2 nobody by that id', public.admin_people_paths(array[pg_temp.u(99)])::text, '[]');
select pg_temp.is('2 no ids', public.admin_people_paths(null)::text, '[]');
select pg_temp.is('2 the same id twice is one person', jsonb_array_length(public.admin_people_paths(array[pg_temp.u(1), pg_temp.u(1)]))::text, '1');
select pg_temp.refused('2 too many at once', 'select public.admin_people_paths((select array_agg(gen_random_uuid()) from generate_series(1, 401)))', 'Too many people at once');

-- A loan form that is not sent is not a request; a request that ran out is not one either.
select pg_temp.person(4);
update public.users set loan_access_status = 'approved', loan_access_approved_at = now() - interval '1 day' where id = pg_temp.u(4);
insert into public.loan_request_drafts values (pg_temp.u(4), 15, 'school', 'amount', now(), now(), null);
select pg_temp.is('4 a form not sent', (pg_temp.f(4) ->> 'stage') || ' ' || (pg_temp.f(4) ->> 'request'), 'form false');
insert into public.loans (borrower_user_id, loan_status, loan_amount, created_at) values (pg_temp.u(4), 'Requested', 15, now() + interval '1 minute');
select pg_temp.is('4 sent', (pg_temp.f(4) ->> 'stage') || ' ' || (pg_temp.f(4) ->> 'request'), 'board true');
update public.loans set created_at = now() - interval '9 days' where borrower_user_id = pg_temp.u(4);
delete from public.loan_request_drafts;
select pg_temp.is('4 it ran out', (pg_temp.f(4) ->> 'blocker') || ' ' || (pg_temp.f(4) ->> 'request'), 'request_expired false');

-- ── 2. The look: asked as them, put back after ──
select pg_temp.is('5 the card is asked as the person', public.person_update_look(pg_temp.u(1)) #>> '{card,asked_as}', pg_temp.u(1)::text || ' authenticated');
select pg_temp.is('5 and we are ourselves again after', auth.role() || ' ' || coalesce(auth.uid()::text, 'nobody'), 'service_role nobody');
select pg_temp.is('5 what the sender needs', (public.person_update_look(pg_temp.u(1)) -> 'person')::text, '{"name": "Sample 1", "psid": "psid1", "email": null, "locale": "fil"}');
select pg_temp.is('5 how to reach them, and the dots', concat_ws(' ', public.person_update_look(pg_temp.u(1)) #>> '{reach,messenger}', public.person_update_look(pg_temp.u(1)) #>> '{path,stage}'), 'true call');
select pg_temp.is('5 nobody', public.person_update_look(pg_temp.u(99))::text, null);

-- ── 3. One update in 12 hours ──
select pg_temp.is('6 the first one', (public.person_update_claim(pg_temp.u(1), 'reading', 'Hi!', pg_temp.u(500), 'Rosa') is not null)::text, 'true');
select pg_temp.is('6 a second press while it is being sent', public.person_update_claim(pg_temp.u(1), 'reading', 'Hi!', null, null)::text, null);
select public.person_update_sent((select id from public.person_updates), array['Messenger']);
select pg_temp.is('6 shown on the page', (pg_temp.f(1) #>> '{update,by}') || ' ' || (pg_temp.f(1) #>> '{update,ways}'), 'Rosa ["Messenger"]');
update public.person_updates set created_at = now() - interval '11 hours';
select pg_temp.is('6 11 hours later: still no', public.person_update_claim(pg_temp.u(1), 'reading', 'Hi!', null, null)::text, null);
update public.person_updates set created_at = now() - interval '13 hours';
select pg_temp.is('6 13 hours later', (public.person_update_claim(pg_temp.u(1), 'reading', 'Hi!', null, null) is not null)::text, 'true');
select public.person_update_sent((select id from public.person_updates order by created_at desc limit 1), null);
select pg_temp.is('6 one that reached nobody can be tried again', (public.person_update_claim(pg_temp.u(1), 'reading', 'Hi!', null, null) is not null)::text, 'true');
update public.person_updates set created_at = now() - interval '6 minutes' where ways is null;
select pg_temp.is('6 one that broke off halfway does not block for long', (public.person_update_claim(pg_temp.u(1), 'reading', 'Hi!', null, null) is not null)::text, 'true');

-- ── 4. Who may ask ──
select pg_temp.who('authenticated', 'no');
select pg_temp.refused('7 a borrower cannot read the paths', 'select public.admin_people_paths(null)', 'Admins only');
select pg_temp.refused('7 nor look', format('select public.person_update_look(%L)', pg_temp.u(1)), 'Service role only');
select pg_temp.who('authenticated', 'yes');
select pg_temp.is('7 an admin reads the paths', jsonb_array_length(public.admin_people_paths(array[pg_temp.u(1)]))::text, '1');
select pg_temp.refused('7 an admin sends only through the function', format('select public.person_update_claim(%L, null, null, null, null)', pg_temp.u(1)), 'Service role only');
select pg_temp.is('8 rights', (select string_agg(p.proname || ':' || r || '=' || has_function_privilege(r, p.oid, 'execute')::text, ' ' order by p.proname, r)
    from pg_proc p, unnest(array['anon', 'authenticated']) r where p.proname in ('admin_people_paths', 'person_update_look', 'person_update_claim', 'person_update_sent', 'person_path_facts')),
  'admin_people_paths:anon=false admin_people_paths:authenticated=true person_path_facts:anon=false person_path_facts:authenticated=false person_update_claim:anon=false person_update_claim:authenticated=false person_update_look:anon=false person_update_look:authenticated=false person_update_sent:anon=false person_update_sent:authenticated=false');
select pg_temp.is('8 the table is closed', (select string_agg(has_table_privilege(r, 'public.person_updates', 'select')::text, ' ') from unnest(array['anon', 'authenticated']) r) || ' ' || (select relrowsecurity::text from pg_class where relname = 'person_updates'), 'false false true');

select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of the other two: who asks comes from the sign-in, as on live ──
alter table public.users add column if not exists preferred_locale text;
create or replace function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select current_setting('test.admin', true) = 'yes' $$;
create or replace function public.my_next_step() returns jsonb language sql stable security definer as $$ select jsonb_build_object('on', true, 'step', 'reading', 'asked_as', auth.uid()::text || ' ' || auth.role()) $$;
\endif

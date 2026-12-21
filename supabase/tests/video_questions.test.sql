-- Behaviour test for 20261216150000_video_questions.sql, on a throwaway database:
--   1. this file (stand-ins)   2. the migration   3. this file with -v run_tests=1. Everyone here is made up.
\set ON_ERROR_STOP 1
\if :{?run_tests}
begin;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('test.uid', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.mine(n int) returns text language plpgsql as $$ begin perform pg_temp.as_user(n); return public.my_video_questions()::text; end $$;
create or replace function pg_temp.sw(v text) returns void language sql as $$ update public.telegram_bot_settings set value = v where key = 'video_questions' $$;

insert into public.users (id, loan_access_status, is_test, market) values
  (pg_temp.u(1), 'approved', false, 'PH'), (pg_temp.u(2), 'none', false, null), (pg_temp.u(3), 'approved', true, 'PH'),
  (pg_temp.u(4), 'approved', false, 'ID'), (pg_temp.u(5), 'rejected', false, 'PH'), (pg_temp.u(6), 'none', false, 'PH'), (pg_temp.u(9), 'none', false, 'PH');
insert into public.admin_users (user_id, display_name, active) values (pg_temp.u(9), 'Emma', true);

select pg_temp.ck('ships switched off', (select value from public.telegram_bot_settings where key = 'video_questions'), 'off');
select pg_temp.ck('off: nobody', pg_temp.mine(1), '{"on": false}');
select pg_temp.ck('off: cannot be opened', public.video_questions_open(pg_temp.u(1), 'loan', '[{"kind":"a","en":"E","fil":"F","paper":"P"}]')::text, null);
select pg_temp.sw('test');
update public.telegram_bot_settings set value = pg_temp.u(3)::text || ' , ' || upper(pg_temp.u(2)::text) where key = 'video_questions_test_user_ids';
select pg_temp.ck('test: not on the list', pg_temp.mine(1), '{"on": false}');
select pg_temp.ck('test: on the list, even a test account', pg_temp.mine(3), '{"on": true, "state": "none"}');
select pg_temp.ck('test: spaces and capitals are fine', pg_temp.mine(2), '{"on": true, "state": "none"}');
update public.telegram_bot_settings set value = '' where key = 'video_questions_test_user_ids';
select pg_temp.sw(' ON ');
select pg_temp.ck('on: existing borrower', pg_temp.mine(1), '{"on": true, "state": "none"}');
select pg_temp.ck('on: new borrower', pg_temp.mine(2), '{"on": true, "state": "none"}');
select pg_temp.ck('on: test account no', pg_temp.mine(3), '{"on": false}');
select pg_temp.ck('on: Indonesia no', pg_temp.mine(4), '{"on": false}');
select pg_temp.ck('on: rejected no', pg_temp.mine(5), '{"on": false}');
select pg_temp.ck('on: signed out no', pg_temp.mine(null), '{"on": false}');

create temp table s (id uuid, k text);
insert into s select public.video_questions_open(pg_temp.u(1), 'loan', '[{"kind":"a","en":"E1","fil":"F1","paper":"P1"},{"kind":"b","en":"E2","fil":"F2","paper":"P2"},{"kind":"c","en":"E3","fil":"F3"}]'), 'first';
insert into s select public.video_questions_open(pg_temp.u(1), 'new', '[{"kind":"z","en":"Z","fil":"Z","paper":"Z"}]'), 'again';
select pg_temp.ck('asked twice: the same set, the same questions', (select count(distinct id)::text from s) || (select string_agg(text_en, '' order by n) from public.video_answers), '1E1E2E3');
select pg_temp.ck('progress, no question text', (pg_temp.mine(1)::jsonb - 'set')::text, '{"on": true, "saved": 0, "state": "open", "total": 3}');
select pg_temp.ck('no questions: no set', public.video_questions_open(pg_temp.u(2), 'new', '[]')::text, null);

-- uploads: own folder, own open set
select pg_temp.as_user(1);
select pg_temp.ck('own open set', app_private.video_answer_folder_open(pg_temp.u(1)::text, (select id::text from s limit 1))::text, 'true');
select pg_temp.ck('a made-up set', app_private.video_answer_folder_open(pg_temp.u(1)::text, pg_temp.u(77)::text)::text, 'false');
select pg_temp.as_user(2);
select pg_temp.ck('someone else''s set', app_private.video_answer_folder_open(pg_temp.u(1)::text, (select id::text from s limit 1))::text, 'false');
select pg_temp.ck('someone else''s set under my name', app_private.video_answer_folder_open(pg_temp.u(2)::text, (select id::text from s limit 1))::text, 'false');
select pg_temp.as_user(1);
insert into storage.objects (bucket_id, name) select 'video-answers', pg_temp.u(1)::text || '/' || (select id::text from s limit 1) || '/1-' || g || '.mp4' from generate_series(1, 20) g;
select pg_temp.ck('20 files is enough', app_private.video_answer_folder_open(pg_temp.u(1)::text, (select id::text from s limit 1))::text, 'false');

-- an old set nobody answered is replaced; a started one is kept
update public.video_question_sets set created_at = now() - interval '15 days';
insert into s select public.video_questions_open(pg_temp.u(1), 'loan', '[{"kind":"n","en":"N","fil":"N","paper":"N"}]'), 'fresh';
select pg_temp.ck('two weeks old, unanswered: new questions', (select string_agg(text_en, '') from public.video_answers), 'N');
update public.video_question_sets set created_at = now() - interval '15 days';
update public.video_answers set saved_at = now();
select pg_temp.ck('two weeks old, started: kept', (public.video_questions_open(pg_temp.u(1), 'loan', '[{"kind":"n","en":"M","fil":"N","paper":"N"}]') = (select id from s where k = 'fresh'))::text, 'true');

-- done once = done for 90 days
update public.video_question_sets set status = 'sent', sent_at = now() - interval '89 days';
select pg_temp.ck('answered: done', pg_temp.mine(1), '{"on": true, "state": "done"}');
select pg_temp.ck('answered: no new set', public.video_questions_open(pg_temp.u(1), 'loan', '[{"kind":"n","en":"M","fil":"N","paper":"N"}]')::text, null);
select pg_temp.ck('answered: uploads closed', app_private.video_answer_folder_open(pg_temp.u(1)::text, (select id::text from s where k = 'fresh'))::text, 'false');
update public.video_question_sets set sent_at = now() - interval '91 days';
select pg_temp.ck('three months later: asked again', pg_temp.mine(1), '{"on": true, "state": "none"}');
update public.video_question_sets set sent_at = now();

-- the team
create or replace function pg_temp.try(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return r; exception when others then return sqlstate; end $$;
select pg_temp.ck('a borrower cannot read it', pg_temp.try(format('select public.admin_video_answers(%L)', pg_temp.u(1))), '42501');
select pg_temp.ck('a borrower cannot decide', pg_temp.try(format('select public.admin_video_answers_decide(%L, ''ok'')', (select id from s where k = 'fresh'))), '42501');
select pg_temp.ck('a borrower cannot waive', pg_temp.try(format('select public.admin_video_answers_waive(%L)', pg_temp.u(1))), '42501');
select pg_temp.as_user(9);
select pg_temp.ck('Emma sees question and paper', public.admin_video_answers(pg_temp.u(1)) -> 'answers' -> 0 ->> 'question' || (public.admin_video_answers(pg_temp.u(1)) -> 'answers' -> 0 ->> 'paper'), 'NN');
select pg_temp.ck('nobody asked yet', public.admin_video_answers(pg_temp.u(2))::text, '{"on": true, "set": null}');
select pg_temp.ck('Emma decides', public.admin_video_answers_decide((select id from s where k = 'fresh'), 'ok') ->> 'decided_by', 'Emma');
select pg_temp.ck('it changes nobody''s access', (select loan_access_status::text from public.users where id = pg_temp.u(1)), 'approved');
select pg_temp.ck('only the two answers', pg_temp.try(format('select public.admin_video_answers_decide(%L, ''reject'')', (select id from s where k = 'fresh'))), 'P0001');
select pg_temp.ck('Emma skips a new borrower', public.admin_video_answers_waive(pg_temp.u(2)) ->> 'ok', 'true');
select pg_temp.ck('skipped: not asked', pg_temp.mine(2), '{"on": true, "state": "done"}');
select pg_temp.ck('written down', (select count(*)::text from public.admin_audit_logs), '2');
insert into s select public.video_questions_open(pg_temp.u(9), 'new', '[{"kind":"n","en":"M","fil":"N","paper":"N"}]'), 'emma';
select pg_temp.as_user(9);
select pg_temp.ck('skip while they are answering', public.admin_video_answers_waive(pg_temp.u(9)) ->> 'ok', 'true');
select pg_temp.ck('the open set itself is closed', (select status from public.video_question_sets where id = (select id from s where k = 'emma')), 'waived');

-- the bucket, as a signed-in person: into my own open set only, and only the team reads
insert into s select public.video_questions_open(pg_temp.u(6), 'new', '[{"kind":"n","en":"M","fil":"N","paper":"N"}]'), 'six';
create or replace function pg_temp.put(who int, folder int, st uuid) returns text language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name) values ('video-answers', pg_temp.u(folder)::text || '/' || st || '/1-x.mp4');
  return 'in';
exception when insufficient_privilege then return 'no'; end $$;
grant select on s to authenticated;
set local role authenticated;
select pg_temp.as_user(6);
select pg_temp.ck('my own open set: the upload goes in', pg_temp.put(6, 6, (select id from s where k = 'six')), 'in');
select pg_temp.ck('a set that is not mine: no', pg_temp.put(6, 6, (select id from s where k = 'fresh')), 'no');
select pg_temp.ck('a borrower cannot list clips, not even their own', (select count(*)::text from storage.objects), '0');
select pg_temp.as_user(1);
select pg_temp.ck('someone else''s open set: no', pg_temp.put(1, 6, (select id from s where k = 'six')), 'no');
select pg_temp.ck('my answered set: no', pg_temp.put(1, 1, (select id from s where k = 'fresh')), 'no');
select pg_temp.as_user(9);
select pg_temp.ck('Emma can open the clips', (select (count(*) > 0)::text from storage.objects), 'true');
reset role;

-- the tables themselves
select pg_temp.ck('a signed-in person cannot write', (has_table_privilege('authenticated', 'public.video_answers', 'insert, update, delete') or has_table_privilege('authenticated', 'public.video_question_sets', 'insert, update, delete'))::text, 'false');
select pg_temp.ck('signed out cannot even read', has_table_privilege('anon', 'public.video_answers', 'select')::text, 'false');
set local role authenticated;
select pg_temp.as_user(1);
select pg_temp.ck('a borrower sees no rows, so no questions early', (select count(*)::text from public.video_answers), '0');
select pg_temp.as_user(9);
select pg_temp.ck('Emma sees them', (select (count(*) > 0)::text from public.video_answers), 'true');
select pg_temp.ck('opening a set is for the server only', has_function_privilege('authenticated', 'public.video_questions_open(uuid, text, jsonb)', 'execute')::text, 'false');
reset role;
rollback;
\else
-- Stand-ins for what the migration leans on.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
create schema if not exists storage;
-- as live: signed-in people may not name anything in app_private themselves; the policies still work
grant usage on schema auth, storage, public to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, loan_access_status text, is_test boolean, market text);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.admin_users (user_id uuid, display_name text, active boolean);
create table public.admin_audit_logs (id uuid default gen_random_uuid(), actor_user_id uuid, action text not null, target_table text, target_id uuid, target_user_id uuid, metadata jsonb not null default '{}');
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant select, insert on storage.objects to authenticated;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer as $$ select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
\endif

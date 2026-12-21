-- Behaviour test for 20261216233000_admin_interview_videos.sql, on a throwaway database:
--   1. this file (stand-ins)   2. the migration   3. this file with -v run_tests=1. Everyone here is made up.
\set ON_ERROR_STOP 1
\if :{?run_tests}
begin;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
create or replace function pg_temp.clips(n int) returns text language sql as $$
  select coalesce(string_agg(concat_ws(':', c ->> 'qid', c ->> 'level', coalesce(c ->> 'path', '-'), coalesce(c ->> 'typed', '-'), coalesce(c -> 'read' ->> 'english', '-'), c ->> 'unfinished'), ' | ' order by i), '')
    from jsonb_array_elements(public.admin_interview_videos(pg_temp.u(n))) with ordinality x(c, i) $$;

insert into public.pre_screenings (id, user_id, status, created_at, files_removed_at, draft_answers) values
  (pg_temp.u(101), pg_temp.u(1), 'open', now() - interval '1 day', null, '{"intro": {"video": "a/intro.mp4"}}'),
  (pg_temp.u(102), pg_temp.u(2), 'graded', now() - interval '3 days', null, '{"intro": {"video": "b/intro.mp4"}}'),
  (pg_temp.u(103), pg_temp.u(3), 'graded', now() - interval '3 days', now(), null),
  (pg_temp.u(104), pg_temp.u(2), 'open', now() - interval '1 hour', null, '{}');
insert into public.intake_interview_steps (pre_screening_id, channel, seq, qid, kind, level, raw, video_path, server, created_at) values
  (pg_temp.u(101), 'app', 1, 'photo:bill', 'photo', 1, null, null, null, now() - interval '20 hours'),
  (pg_temp.u(101), 'app', 2, 'video:v_work', 'video', 1, null, 'a/1.mp4', '{"read": null, "late": {"read": {"english": "late"}}}', now() - interval '19 hours'),
  (pg_temp.u(101), 'app', 3, 'video:v_work', 'video', 2, 'typed words', null, null, now() - interval '18 hours'),
  (pg_temp.u(101), 'messenger', 1, 'fact:payday', 'fact', 1, 'every 15', null, null, now() - interval '17 hours'),
  (pg_temp.u(102), 'app', 1, 'video:v_pay', 'video', 1, null, 'b/1.mp4', '{"read": {"english": "first"}, "late": {"read": {"english": "late"}}}', now() - interval '2 days'),
  (pg_temp.u(104), 'app', 1, 'video:v_pay', 'video', 1, null, 'b/2.mp4', null, now() - interval '50 minutes'),
  (pg_temp.u(103), 'app', 1, 'video:v_show', 'video', 1, null, 'c/1.mp4', null, now() - interval '2 days');

select set_config('test.admin', 'on', false);
select pg_temp.ck('unfinished: the intro, the late read, what they typed', pg_temp.clips(1),
  'intro:1:a/intro.mp4:-:-:true | video:v_work:1:a/1.mp4:-:late:true | video:v_work:2:-:typed words:-:true');
select pg_temp.ck('finished: no intro here, the first read wins, both tries in order', pg_temp.clips(2),
  'video:v_pay:1:b/1.mp4:-:first:false | video:v_pay:1:b/2.mp4:-:-:true');
select pg_temp.ck('deleted files: no path', pg_temp.clips(3), 'video:v_show:1:-:-:-:false');
select pg_temp.ck('nothing recorded', public.admin_interview_videos(pg_temp.u(9))::text, '[]');
select set_config('test.admin', 'off', false);
do $$ begin
  perform public.admin_interview_videos('00000000-0000-0000-0000-000000000001');
  raise exception 'a borrower got in';
exception when insufficient_privilege then raise notice 'ok not for a borrower'; end $$;
select pg_temp.ck('signed out: no right to call it', has_function_privilege('anon', 'public.admin_interview_videos(uuid)', 'execute')::text, 'false');
select pg_temp.ck('signed in: may call it (and is then checked)', has_function_privilege('authenticated', 'public.admin_interview_videos(uuid)', 'execute')::text, 'true');
rollback;
\echo 'all passed'
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema if not exists app_private;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = 'on' $$;
create table public.pre_screenings (id uuid primary key, user_id uuid, status text, created_at timestamptz, files_removed_at timestamptz, draft_answers jsonb);
create table public.intake_interview_steps (id bigserial primary key, pre_screening_id uuid, channel text, seq int, qid text, kind text, level int, raw text, video_path text, server jsonb, created_at timestamptz);
\endif

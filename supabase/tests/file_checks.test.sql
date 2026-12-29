-- Behaviour test for 20261229230000_file_checks.sql, on a throwaway database:
--   1. this file (stand-ins)   2. the migration, twice   3. this file with -v run_tests=1. Every file here is made up.
\set ON_ERROR_STOP 1
\if :{?run_tests}
begin;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
create or replace function pg_temp.fails(name text, q text, code text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate = code then raise notice 'ok %', name; return; end if;
    raise exception '% : got % (%), want %', name, sqlstate, sqlerrm, code;
  end;
  raise exception '% : it worked, want %', name, code;
end $$;
create or replace function pg_temp.file(b text, p text, content text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values (b, p, jsonb_build_object('eTag', '"' || md5(content) || '"', 'mimetype', 'image/jpeg')) $$;
create or replace function pg_temp.seen(b text, p text) returns jsonb language sql as $$
  select coalesce(public.admin_file_checks(jsonb_build_array(jsonb_build_object('bucket', b, 'path', p))) -> 0, 'null'::jsonb) $$;
create or replace function pg_temp.state(b text, p text, k text) returns text language sql as $$ select pg_temp.seen(b, p) -> 'checks' -> k ->> 'state' $$;

select pg_temp.file('income-docs', 'u/one.jpg', 'one'), pg_temp.file('proof-requests', 'r/one-again.jpg', 'one'), pg_temp.file('income-docs', 'u/two.jpg', 'two'),
       pg_temp.file('messenger-attachments', 'm/chat.jpg', 'chat'), pg_temp.file('income-docs', 'u/chat.jpg', 'chat'),
       pg_temp.file('income-docs', 'u/locked.pdf', 'locked'), pg_temp.file('income-docs', 'u/locked.open.pdf', 'open'), pg_temp.file('avatars', 'u/face.jpg', 'face');
insert into public.locked_pdfs (bucket, path, open_path) values ('income-docs', 'u/locked.pdf', 'u/locked.open.pdf');

-- Who may do what.
select set_config('test.admin', 'false', true);
set local role authenticated;
select pg_temp.fails('a borrower cannot read the checks', 'select public.admin_file_checks(''[]''::jsonb)', '42501');
select pg_temp.fails('nor the table', 'select * from public.file_checks', '42501');
select pg_temp.fails('nor save', 'select public.save_file_checks(''[]''::jsonb, ''code'', 1)', '42501');
reset role;
set local role anon;
select pg_temp.fails('nobody without a login', 'select public.admin_file_checks(''[]''::jsonb)', '42501');
reset role;
select set_config('test.admin', 'true', true);

select pg_temp.ck('nobody checked it', pg_temp.seen('income-docs', 'u/one.jpg') ->> 'checks', '{}');
set local role service_role;
select pg_temp.ck('saved by path', public.save_file_checks('[{"path": "u/one.jpg", "ai": {"state": "ok"}, "dates": {"state": "bad", "reason": "PAID on a day still to come"}}]', 'code', 1)::text,
  '{"saved": 2, "checks": 2, "no_file": []}');
reset role;
select pg_temp.ck('the same photo in another place has it too', pg_temp.state('proof-requests', 'r/one-again.jpg', 'dates'), 'bad');
select pg_temp.ck('with its reason', pg_temp.seen('proof-requests', 'r/one-again.jpg') -> 'checks' -> 'dates' ->> 'reason', 'PAID on a day still to come');
select pg_temp.ck('what was left out is still not checked', pg_temp.state('income-docs', 'u/one.jpg', 'numbers'), null);
select pg_temp.ck('another photo has nothing', pg_temp.seen('income-docs', 'u/two.jpg') ->> 'checks', '{}');

-- The worse one stays.
select pg_temp.ck('ok does not clean a bad one', public.save_file_checks(jsonb_build_array(jsonb_build_object('etag', md5('one'), 'dates', '{"state": "ok"}'::jsonb)), 'code', 1) ->> 'saved', '0');
select pg_temp.ck('nor by another checker, also a newer version', public.save_file_checks(jsonb_build_array(jsonb_build_object('etag', md5('one'), 'dates', '{"state": "ok"}'::jsonb)), 'claude', 9) ->> 'saved', '0');
select pg_temp.ck('still bad', pg_temp.state('income-docs', 'u/one.jpg', 'dates'), 'bad');
select pg_temp.ck('a newer version of the same checker does', public.save_file_checks(jsonb_build_array(jsonb_build_object('etag', md5('one'), 'dates', '{"state": "ok"}'::jsonb)), 'code', 2) ->> 'saved', '1');
select pg_temp.ck('now ok', pg_temp.state('income-docs', 'u/one.jpg', 'dates'), 'ok');
select public.save_file_checks('[{"path": "u/one.jpg", "ai": {"state": "look", "reason": "AI stamp"}}]', 'claude', 1);
select pg_temp.ck('a worse one goes on top of ok', pg_temp.state('income-docs', 'u/one.jpg', 'ai'), 'look');
select public.save_file_checks('[{"path": "u/one.jpg", "ai": {"state": "cannot", "reason": "locked"}}]', 'claude', 1);
select pg_temp.ck('cannot tell does not take it away', pg_temp.state('income-docs', 'u/one.jpg', 'ai'), 'look');

-- The list for the old files.
select pg_temp.ck('by key, with quotes and capitals, twice in one list, one file gone',
  public.save_file_checks(jsonb_build_array(
    jsonb_build_object('etag', '"' || upper(md5('two')) || '"', 'ai', '{"state": "ok"}'::jsonb, 'numbers', '{"state": "ok"}'::jsonb),
    jsonb_build_object('etag', md5('two'), 'numbers', '{"state": "bad", "reason": "123 Business Avenue"}'::jsonb),
    jsonb_build_object('etag', md5('gone'), 'ai', '{"state": "ok"}'::jsonb)), 'claude', 1)::text,
  format('{"saved": 2, "checks": 2, "no_file": ["%s"]}', md5('gone')));
select pg_temp.ck('the worse of the two', pg_temp.state('income-docs', 'u/two.jpg', 'numbers'), 'bad');
select pg_temp.ck('who', pg_temp.seen('income-docs', 'u/two.jpg') -> 'checks' -> 'ai' ->> 'by', 'claude');
select pg_temp.fails('an odd state', 'select public.save_file_checks(''[{"path": "u/two.jpg", "ai": {"state": "fine"}}]'', ''claude'', 1)', '23514');
select pg_temp.fails('bad needs a reason', 'select public.save_file_checks(''[{"path": "u/chat.jpg", "ai": {"state": "bad"}}]'', ''claude'', 1)', '23514');
select pg_temp.fails('an odd checker', 'select public.save_file_checks(''[{"path": "u/chat.jpg", "ai": {"state": "ok"}}]'', ''somebody'', 1)', '23514');
select pg_temp.fails('not a list', 'select public.save_file_checks(''{}'', ''claude'', 1)', '22023');
select pg_temp.ck('a photo of a face is not in this', public.save_file_checks('[{"path": "u/face.jpg", "ai": {"state": "ok"}}]', 'code', 1) ->> 'no_file', '["u/face.jpg"]');

-- Messenger, locked PDFs.
select pg_temp.ck('a copy of a chat photo says so', pg_temp.seen('income-docs', 'u/chat.jpg') ->> 'chat', 'true');
select pg_temp.ck('a photo sent in the app does not', pg_temp.seen('income-docs', 'u/one.jpg') ->> 'chat', 'false');
select public.save_file_checks('[{"path": "u/locked.pdf", "ai": {"state": "cannot", "reason": "locked"}}, {"path": "u/locked.open.pdf", "ai": {"state": "ok"}, "dates": {"state": "bad", "reason": "Feb 30"}}]', 'claude', 1);
select pg_temp.ck('a locked PDF has what its open copy shows', pg_temp.state('income-docs', 'u/locked.pdf', 'dates'), 'bad');
select pg_temp.ck('but not "no stamp": we made that copy', pg_temp.state('income-docs', 'u/locked.pdf', 'ai'), 'cannot');
select pg_temp.ck('read from that copy under the first name: no "no stamp" either, the rest counts',
  public.save_file_checks('[{"path": "u/locked.pdf", "ai": {"state": "ok"}, "numbers": {"state": "ok"}}]', 'code', 1) ->> 'saved', '1');
select pg_temp.ck('still cannot tell', pg_temp.state('income-docs', 'u/locked.pdf', 'ai'), 'cannot');
select public.save_file_checks('[{"path": "u/locked.pdf", "ai": {"state": "look", "reason": "AI stamp"}}]', 'code', 1);
select pg_temp.ck('a stamp in it is a stamp', pg_temp.state('income-docs', 'u/locked.pdf', 'ai'), 'look');
select pg_temp.ck('a file that is gone is left out', pg_temp.seen('income-docs', 'u/none.jpg')::text, 'null');
select pg_temp.ck('nothing asked', public.admin_file_checks('[]')::text, '[]');

-- The nightly job.
delete from storage.objects where name = 'u/two.jpg';
do $$ begin execute (select command from cron.job where jobname = 'file-checks-gone'); end $$;
select pg_temp.ck('its row goes with the last copy', (select count(*) from public.file_checks where etag = md5('two'))::text, '0');
select pg_temp.ck('the others stay', (select count(distinct etag) from public.file_checks)::text, '3');
select pg_temp.ck('one job, also after the second run', (select count(*) from cron.job where jobname = 'file-checks-gone')::text, '1');
rollback;
\echo 'all passed'
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema if not exists storage; create schema if not exists app_private; create schema if not exists cron;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = 'true' $$;
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, unique (bucket_id, name));
create table if not exists public.locked_pdfs (bucket text, path text, open_path text, primary key (bucket, path));
create table if not exists cron.job (jobname text primary key, schedule text, command text);
create or replace function cron.schedule(n text, s text, c text) returns bigint language sql as $$
  insert into cron.job values (n, s, c) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command; select 1::bigint $$;
\endif

-- Behaviour tests for 20261201190000_call_lesson, on ONE throwaway database: this file's stand-ins (the \else
-- block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ctx(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role ' || case when p_as is null then 'anon' else 'authenticated' end;
  r := public.call_lesson_context();
  reset role;
  return r;
end $$;
create or replace function pg_temp.mark(p_as uuid, p_result text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.call_lesson_mark(p_result);
  reset role;
  return r;
end $$;

insert into public.users (id, market, created_at) values
  (pg_temp.u(1), 'PH', now() - interval '2 days'),
  (pg_temp.u(2), 'PH', now() - interval '2 days'),
  (pg_temp.u(3), 'ID', now() - interval '2 days'),
  (pg_temp.u(4), null, timestamptz '2026-09-15 00:00:00+07');
insert into public.limit_ceilings_stub (user_id, ceiling) values (pg_temp.u(2), 35), (pg_temp.u(4), 30);

select pg_temp.check('switch defaults to off', (select value from public.telegram_bot_settings where key = 'call_lesson') = 'off');
select pg_temp.check('off: exactly {on:false}', pg_temp.ctx(pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('anonymous: {on:false}', pg_temp.ctx(null) = '{"on": false}'::jsonb);
select pg_temp.check('off: mark is refused and writes nothing', pg_temp.mark(pg_temp.u(1), 'done') = '{"ok": false}'::jsonb
  and not exists (select 1 from public.call_lesson_progress));
select pg_temp.check('off: not due for the call messages', public.call_lesson_due_for(pg_temp.u(1)) = false);

select pg_temp.sw('call_lesson', ' Test ');
select pg_temp.sw('call_lesson_test_user_ids', upper(pg_temp.u(1)::text) || ' , ' || pg_temp.u(3)::text);
select pg_temp.check('test: a listed account is on', (pg_temp.ctx(pg_temp.u(1)) ->> 'on')::boolean);
select pg_temp.check('test: an unlisted account is off', pg_temp.ctx(pg_temp.u(2)) = '{"on": false}'::jsonb);
select pg_temp.check('test: Indonesia never, even when listed', pg_temp.ctx(pg_temp.u(3)) = '{"on": false}'::jsonb);

select pg_temp.sw('call_lesson', 'on');
select pg_temp.check('on: fresh person = not done, not skipped, not shown',
  pg_temp.ctx(pg_temp.u(1)) = '{"on": true, "done": false, "skipped": false, "shown": false, "low": false}'::jsonb);
select pg_temp.check('on: due for the call messages', public.call_lesson_due_for(pg_temp.u(1)));
select pg_temp.check('low income ($35, joined from October) plays the other version', (pg_temp.ctx(pg_temp.u(2)) ->> 'low')::boolean);
select pg_temp.check('joined before October is never the low version', not (pg_temp.ctx(pg_temp.u(4)) ->> 'low')::boolean);
select pg_temp.check('a bad result word is refused', pg_temp.mark(pg_temp.u(1), 'nope') = '{"ok": false}'::jsonb);
select pg_temp.mark(pg_temp.u(1), 'shown');
select pg_temp.mark(pg_temp.u(1), 'skipped');
select pg_temp.check('skip: shown + skipped, still due for the messages',
  (pg_temp.ctx(pg_temp.u(1)) ->> 'skipped')::boolean and (pg_temp.ctx(pg_temp.u(1)) ->> 'shown')::boolean and public.call_lesson_due_for(pg_temp.u(1)));
select pg_temp.mark(pg_temp.u(1), 'done');
select pg_temp.check('done: no longer due', (pg_temp.ctx(pg_temp.u(1)) ->> 'done')::boolean and not public.call_lesson_due_for(pg_temp.u(1)));
select pg_temp.check('first times are kept', (select skipped_at is not null and done_at is not null and shown_at <= done_at from public.call_lesson_progress where user_id = pg_temp.u(1)));
select pg_temp.check('borrowers cannot read the table', not has_table_privilege('authenticated', 'public.call_lesson_progress', 'select'));
select pg_temp.check('borrowers cannot ask about someone else', not has_function_privilege('authenticated', 'public.call_lesson_due_for(uuid)', 'execute'));
select pg_temp.check('the server can', has_function_privilege('service_role', 'public.call_lesson_due_for(uuid)', 'execute'));

select case when count(*) filter (where not ok) = 0 then '' else string_agg(case when not ok then 'FAIL ' || name end, E'\n') end from results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, and the tables /
-- functions the migration reads (only the columns it uses). app_private.limit_ceiling reads a stub table.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema app_private to anon, authenticated;
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create table public.users (id uuid primary key, market text, created_at timestamptz default now());
create table public.telegram_bot_settings (key text primary key, value text not null);
create table public.limit_ceilings_stub (user_id uuid primary key, ceiling numeric);
revoke all on public.users, public.telegram_bot_settings, public.limit_ceilings_stub from anon, authenticated;
create or replace function app_private.limit_ceiling(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ceiling', s.ceiling) from public.limit_ceilings_stub s where s.user_id = p_user), '{}'::jsonb) $$;
\endif

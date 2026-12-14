-- Behaviour tests for 20261214120000_borrower_money_asks, on ONE throwaway LOCAL database: this file's stand-ins
-- (the \else block), then the migration twice (it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Run one statement as a signed-in person (null = anonymous visitor). Returns 'ok', or the error's SQLSTATE.
create or replace function pg_temp.try(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text := 'ok';
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql;
  exception when others then
    r := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;
-- Call a function as a signed-in person and return its jsonb answer.
create or replace function pg_temp.ask(p_as uuid, p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql into r;
  exception when others then
    r := jsonb_build_object('error', sqlstate);
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;

-- u(1), u(2): borrowers. u(3): an Indonesia borrower. u(9): an admin.
insert into public.users (id, market) values (pg_temp.u(1), 'PH'), (pg_temp.u(2), 'PH'), (pg_temp.u(3), 'ID'), (pg_temp.u(9), 'PH') on conflict do nothing;
insert into public.admin_users (user_id) values (pg_temp.u(9)) on conflict do nothing;
delete from public.borrower_money_asks;

select pg_temp.check('switch rows exist and start off',
  (select value from public.telegram_bot_settings where key = 'money_goes_ask') = 'off'
  and exists (select 1 from public.telegram_bot_settings where key = 'money_goes_ask_test_user_ids'));
select pg_temp.check('RLS is on, one policy', (select relrowsecurity from pg_class where oid = 'public.borrower_money_asks'::regclass)
  and (select count(*) from pg_policies where tablename = 'borrower_money_asks') = 1);
select pg_temp.check('anon has no grant', not has_table_privilege('anon', 'public.borrower_money_asks', 'select'));
select pg_temp.check('anon cannot call the functions',
  not has_function_privilege('anon', 'public.money_goes_asks()', 'execute')
  and not has_function_privilege('anon', 'public.money_goes_answer(text, text)', 'execute'));

-- The admin's scorecard writes the rows, the way PostgREST upserts them
select pg_temp.check('admin writes asks',
  pg_temp.try(pg_temp.u(9), format($q$insert into public.borrower_money_asks (user_id, key, kind, label, php, times, paper) values
    (%1$L, 'person:9183334444', 'person', '0918 ••• 4444', 6500, 4, 'GCash history'),
    (%1$L, 'account:maribank', 'account', 'Maribank account', 4000, 2, 'GCash history'),
    (%1$L, 'person:testa sample', 'person', 'Testa Sample', 3000, 2, 'GCash history'),
    (%1$L, 'person:fourth one', 'person', 'Fourth One', 1000, 2, 'GCash history'),
    (%2$L, 'person:other borrower', 'person', 'Other Borrower', 9000, 3, 'GCash history')
    on conflict (user_id, key) do update set kind = excluded.kind, label = excluded.label, php = excluded.php, times = excluded.times, paper = excluded.paper$q$,
    pg_temp.u(1), pg_temp.u(2))) = 'ok');
select pg_temp.check('the rows are there', (select count(*) from public.borrower_money_asks) = 5);
select pg_temp.check('a borrower reads no rows from the table, not even their own',
  pg_temp.ask(pg_temp.u(1), 'select to_jsonb(count(*)) from public.borrower_money_asks') = '0'::jsonb);
select pg_temp.check('an admin reads them all',
  pg_temp.ask(pg_temp.u(9), 'select to_jsonb(count(*)) from public.borrower_money_asks') = '5'::jsonb);
select pg_temp.check('a borrower cannot insert a row',
  pg_temp.try(pg_temp.u(1), format('insert into public.borrower_money_asks (user_id, key, kind, label, php) values (%L, %L, %L, %L, 1)', pg_temp.u(1), 'x', 'person', 'X')) = '42501');
select pg_temp.try(pg_temp.u(1), 'update public.borrower_money_asks set answer = ''family''');
select pg_temp.check('a borrower cannot update the table directly', (select count(*) from public.borrower_money_asks where answer is not null) = 0);
select pg_temp.check('an answer outside the list is rejected by the table',
  pg_temp.try(pg_temp.u(9), 'update public.borrower_money_asks set answer = ''scammer''') = '23514');

-- Switch off: nothing
select pg_temp.check('off: asks says off', pg_temp.ask(pg_temp.u(1), 'select public.money_goes_asks()') = '{"on": false}'::jsonb);
select pg_temp.check('off: answer refused',
  pg_temp.ask(pg_temp.u(1), 'select public.money_goes_answer(''person:9183334444'', ''family'')') ->> 'reason' = 'off');

-- Test mode: only the listed person
update public.telegram_bot_settings set value = 'test' where key = 'money_goes_ask';
update public.telegram_bot_settings set value = pg_temp.u(1)::text where key = 'money_goes_ask_test_user_ids';
select pg_temp.check('test: the listed person is on', (pg_temp.ask(pg_temp.u(1), 'select public.money_goes_asks()') ->> 'on')::boolean);
select pg_temp.check('test: someone else is off', pg_temp.ask(pg_temp.u(2), 'select public.money_goes_asks()') = '{"on": false}'::jsonb);

update public.telegram_bot_settings set value = 'on' where key = 'money_goes_ask';
select pg_temp.check('on: three asks at most, biggest first, their own only',
  (select jsonb_agg(a ->> 'key') from jsonb_array_elements(pg_temp.ask(pg_temp.u(1), 'select public.money_goes_asks()') -> 'asks') a)
    = '["person:9183334444", "account:maribank", "person:testa sample"]'::jsonb);
select pg_temp.check('on: no score or answer in what they get',
  (select bool_and(not (a ? 'answer') and not (a ? 'user_id')) from jsonb_array_elements(pg_temp.ask(pg_temp.u(1), 'select public.money_goes_asks()') -> 'asks') a));
select pg_temp.check('Indonesia sees nothing', pg_temp.ask(pg_temp.u(3), 'select public.money_goes_asks()') = '{"on": false}'::jsonb);
select pg_temp.check('signed out sees nothing', pg_temp.ask(null, 'select public.money_goes_asks()') ? 'error');

-- Answering
select pg_temp.check('an answer is accepted',
  (pg_temp.ask(pg_temp.u(1), 'select public.money_goes_answer(''person:9183334444'', ''family'')') ->> 'ok')::boolean);
select pg_temp.check('the answer is saved',
  (select answer = 'family' and answered_at is not null from public.borrower_money_asks where user_id = pg_temp.u(1) and key = 'person:9183334444'));
select pg_temp.check('an answer outside the list is refused',
  pg_temp.ask(pg_temp.u(1), 'select public.money_goes_answer(''account:maribank'', ''scammer'')') ->> 'reason' = 'bad_answer');
select pg_temp.check('a key that is not theirs is refused',
  pg_temp.ask(pg_temp.u(1), 'select public.money_goes_answer(''person:other borrower'', ''family'')') ->> 'reason' = 'no_such_ask');
select pg_temp.check('the other person''s row is still unanswered',
  (select answer is null from public.borrower_money_asks where user_id = pg_temp.u(2)));
select pg_temp.check('a made-up key adds no row',
  pg_temp.ask(pg_temp.u(1), 'select public.money_goes_answer(''person:made up'', ''family'')') ->> 'reason' = 'no_such_ask'
  and (select count(*) from public.borrower_money_asks) = 5);
select pg_temp.check('not now puts it off, and the next one comes up',
  (pg_temp.ask(pg_temp.u(1), 'select public.money_goes_answer(''account:maribank'', ''not_now'')') ->> 'ok')::boolean
  and (select jsonb_agg(a ->> 'key') from jsonb_array_elements(pg_temp.ask(pg_temp.u(1), 'select public.money_goes_asks()') -> 'asks') a)
    = '["person:testa sample", "person:fourth one"]'::jsonb);
update public.borrower_money_asks set not_now_until = now() - interval '1 minute' where key = 'account:maribank';
select pg_temp.check('after the 7 days it comes back',
  (select count(*) from jsonb_array_elements(pg_temp.ask(pg_temp.u(1), 'select public.money_goes_asks()') -> 'asks') a where a ->> 'key' = 'account:maribank') = 1);

-- The scorecard writes again: the answer stays
select pg_temp.try(pg_temp.u(9), format($q$insert into public.borrower_money_asks (user_id, key, kind, label, php, times, paper) values
    (%L, 'person:9183334444', 'person', '0918 ••• 4444', 7000, 5, 'GCash history')
    on conflict (user_id, key) do update set kind = excluded.kind, label = excluded.label, php = excluded.php, times = excluded.times, paper = excluded.paper$q$, pg_temp.u(1)));
select pg_temp.check('a later scorecard write keeps the answer and updates the amount',
  (select answer = 'family' and php = 7000 from public.borrower_money_asks where user_id = pg_temp.u(1) and key = 'person:9183334444'));

delete from public.users where id = pg_temp.u(2);
select pg_temp.check('rows go with the person', (select count(*) from public.borrower_money_asks where user_id = pg_temp.u(2)) = 0);

select name, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, users, admin_users,
-- the settings table and the admin check.
create extension if not exists pgcrypto;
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
grant usage on schema app_private to anon, authenticated, service_role;
create table public.users (id uuid primary key, market text);
create table public.admin_users (user_id uuid primary key, active boolean not null default true);
revoke all on public.admin_users from anon, authenticated;
create table public.telegram_bot_settings (key text primary key, value text);
revoke all on public.telegram_bot_settings from anon, authenticated;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated;
\endif

-- Behaviour tests for 20261207100000_evidence_switches_and_record, on ONE throwaway database: this file's stand-ins
-- (the \else block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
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
-- Ask as a signed-in person (null = anonymous visitor), through the authenticated role.
create or replace function pg_temp.ask(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_switches();
  reset role;
  return r;
end $$;
-- How many evidence rows can this role see? p_admin = the stand-in admin check says yes.
create or replace function pg_temp.seen(p_role text, p_admin boolean) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform set_config('test.admin', case when p_admin then 'on' else 'off' end, false);
  execute format('set role %I', p_role);
  begin
    select count(*) into n from public.borrower_evidence;
  exception when insufficient_privilege then
    n := -1;
  end;
  reset role;
  perform set_config('test.admin', 'off', false);
  return n;
end $$;
-- Can this role write a row? (no borrower or anon writes in this phase)
create or replace function pg_temp.can_insert(p_role text) returns boolean language plpgsql as $$
declare ok boolean := true;
begin
  execute format('set role %I', p_role);
  begin
    insert into public.borrower_evidence (user_id, claim, key) values ('00000000-0000-0000-0000-000000000001', 'job', 'role_write_try');
  exception when insufficient_privilege then
    ok := false;
  end;
  reset role;
  return ok;
end $$;
-- Does this row break a rule (check / unique)?
create or replace function pg_temp.rejected(p_claim text, p_key text, p_value jsonb default '{}'::jsonb, p_source text default 'signup')
returns boolean language plpgsql as $$
begin
  insert into public.borrower_evidence (user_id, claim, key, value, source) values (pg_temp.u(1), p_claim, p_key, p_value, p_source);
  delete from public.borrower_evidence where user_id = pg_temp.u(1) and key = p_key;
  return false;
exception when check_violation or unique_violation then
  return true;
end $$;

-- Defaults
select pg_temp.check('all four switches default to off',
  (select count(*) from public.telegram_bot_settings
    where key in ('evidence_signup', 'evidence_business', 'evidence_apps_recording', 'evidence_dashboard') and value = 'off') = 4);
select pg_temp.check('test lists default to empty',
  (select count(*) from public.telegram_bot_settings
    where key in ('evidence_signup_test_user_ids', 'evidence_business_test_user_ids',
                  'evidence_apps_recording_test_user_ids', 'evidence_dashboard_test_user_ids') and value = '') = 4);
select pg_temp.check('off: all false', pg_temp.ask(pg_temp.u(1)) =
  '{"evidence_signup": false, "evidence_business": false, "evidence_apps_recording": false, "evidence_dashboard": false}'::jsonb);
select pg_temp.check('no user: all false', pg_temp.ask(null) =
  '{"evidence_signup": false, "evidence_business": false, "evidence_apps_recording": false, "evidence_dashboard": false}'::jsonb);

-- Test lists (spaces and letter case ignored), each list its own
select pg_temp.sw('evidence_signup', 'test');
select pg_temp.sw('evidence_signup_test_user_ids', ' ' || upper(pg_temp.u(1)::text) || ' , ' || pg_temp.u(3)::text);
select pg_temp.check('test: listed person gets evidence_signup', (pg_temp.ask(pg_temp.u(1)) ->> 'evidence_signup')::boolean);
select pg_temp.check('test: the other switches stay off', pg_temp.ask(pg_temp.u(1)) =
  '{"evidence_signup": true, "evidence_business": false, "evidence_apps_recording": false, "evidence_dashboard": false}'::jsonb);
select pg_temp.check('test: someone else gets nothing', not (pg_temp.ask(pg_temp.u(2)) ->> 'evidence_signup')::boolean);
select pg_temp.sw('evidence_dashboard', ' TEST ');
select pg_temp.sw('evidence_dashboard_test_user_ids', pg_temp.u(2)::text);
select pg_temp.check('the lists are separate', pg_temp.ask(pg_temp.u(2)) =
  '{"evidence_signup": false, "evidence_business": false, "evidence_apps_recording": false, "evidence_dashboard": true}'::jsonb);
select pg_temp.check('test with no user: false', not (pg_temp.ask(null) ->> 'evidence_dashboard')::boolean);

-- On / unknown values / missing rows
select pg_temp.sw('evidence_business', 'on');
select pg_temp.sw('evidence_apps_recording', 'on');
select pg_temp.check('on: everyone signed in', (pg_temp.ask(pg_temp.u(9)) ->> 'evidence_business')::boolean
  and (pg_temp.ask(pg_temp.u(9)) ->> 'evidence_apps_recording')::boolean);
select pg_temp.check('on: still nothing without a user', not (pg_temp.ask(null) ->> 'evidence_business')::boolean);
select pg_temp.sw('evidence_business', 'yes');
select pg_temp.check('an unknown value is off', not (pg_temp.ask(pg_temp.u(1)) ->> 'evidence_business')::boolean);
delete from public.telegram_bot_settings where key = 'evidence_apps_recording';
select pg_temp.check('a missing row is off', not (pg_temp.ask(pg_temp.u(1)) ->> 'evidence_apps_recording')::boolean);

-- The helper only knows its four keys (and the card helper is untouched)
select pg_temp.sw('cards_v2', 'on');
select pg_temp.check('helper ignores other keys', not app_private.evidence_switch_on('cards_v2', pg_temp.u(1)));

-- Grants
select pg_temp.check('anon cannot call', not has_function_privilege('anon', 'public.evidence_switches()', 'execute'));
select pg_temp.check('authenticated can call', has_function_privilege('authenticated', 'public.evidence_switches()', 'execute'));
select pg_temp.check('helper hidden from authenticated', not has_function_privilege('authenticated', 'app_private.evidence_switch_on(text, uuid)', 'execute'));
select pg_temp.check('helper hidden from anon', not has_function_privilege('anon', 'app_private.evidence_switch_on(text, uuid)', 'execute'));

-- The evidence record: shape rules
select pg_temp.check('a good row goes in', not pg_temp.rejected('job_start', 'job_start_band', '{"band": "m4_12"}'));
select pg_temp.check('unknown claim refused', pg_temp.rejected('salary', 'pay_lands'));
select pg_temp.check('capital letters in key refused', pg_temp.rejected('pay_lands', 'Pay_Lands'));
select pg_temp.check('spaces in key refused', pg_temp.rejected('pay_lands', 'pay lands'));
select pg_temp.check('empty key refused', pg_temp.rejected('pay_lands', ''));
select pg_temp.check('61-letter key refused', pg_temp.rejected('pay_lands', repeat('k', 61)));
select pg_temp.check('sender:1 style keys allowed', not pg_temp.rejected('pay_lands', 'sender:1'));
select pg_temp.check('unknown source refused', pg_temp.rejected('pay_lands', 'pay_lands', '{}', 'borrower'));
select pg_temp.check('a huge value refused', pg_temp.rejected('apps', 'apps_recording',
  jsonb_build_object('note', (select string_agg(md5(i::text), '') from generate_series(1, 1000) i))));
insert into public.borrower_evidence (user_id, claim, key, value) values (pg_temp.u(1), 'pay_lands', 'pay_lands', '{"where": "gcash"}');
select pg_temp.check('one row per person and key', pg_temp.rejected('pay_lands', 'pay_lands'));
insert into public.borrower_evidence (user_id, claim, key, value) values (pg_temp.u(2), 'pay_lands', 'pay_lands', '{"where": "bank"}');
select pg_temp.check('the same key for another person is fine',
  (select count(*) from public.borrower_evidence where key = 'pay_lands') = 2);
select pg_temp.check('defaults filled', (select source = 'signup' and value is not null and pre_screening_id is null
  and created_at is not null and updated_at is not null from public.borrower_evidence where user_id = pg_temp.u(2) and key = 'pay_lands'));
delete from public.users where id = pg_temp.u(2);
select pg_temp.check('rows go with the person', not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(2)));

-- The evidence record: who sees and writes it
select pg_temp.check('RLS is on', (select relrowsecurity from pg_class where oid = 'public.borrower_evidence'::regclass));
select pg_temp.check('an admin sees the rows', pg_temp.seen('authenticated', true) = 1);
select pg_temp.check('a borrower sees nothing', pg_temp.seen('authenticated', false) = 0);
select pg_temp.check('anon cannot read', pg_temp.seen('anon', false) = -1);
select pg_temp.check('a borrower cannot write', not pg_temp.can_insert('authenticated'));
select pg_temp.check('anon cannot write', not pg_temp.can_insert('anon'));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table,
-- the users table, and an admin check the tests switch with the test.admin setting.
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
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$
  select coalesce(current_setting('test.admin', true), '') = 'on' $$;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key);
insert into public.users (id) values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003');
\endif

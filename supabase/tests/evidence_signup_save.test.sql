-- Behaviour tests for 20261207120000_evidence_signup_save, on ONE throwaway database: this file's stand-ins (the
-- \else block), then 20261207100000_evidence_switches_and_record, then 20261207120000 (twice: it must be safe to
-- re-run), then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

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
-- Save as a signed-in person (null = anonymous visitor), through the authenticated role.
create or replace function pg_temp.save(p_as uuid, p_key text, p_value jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_signup_save(p_key, p_value);
  reset role;
  return r;
end $$;
create or replace function pg_temp.row_of(p_user uuid, p_key text) returns public.borrower_evidence language sql as $$
  select * from public.borrower_evidence where user_id = p_user and key = p_key $$;

-- Switch off (the default): nothing is written
select pg_temp.check('off: refused', pg_temp.save(pg_temp.u(1), 'pay_lands:where', '{"where": "gcash"}') = '{"ok": false, "reason": "off"}'::jsonb);
select pg_temp.check('off: no row', not exists (select 1 from public.borrower_evidence));
select pg_temp.check('signed out: refused', pg_temp.save(null, 'pay_lands:where', '{"where": "gcash"}') = '{"ok": false, "reason": "signed_out"}'::jsonb);

-- Test mode: only the listed person
select pg_temp.sw('evidence_signup', 'test');
select pg_temp.sw('evidence_signup_test_user_ids', pg_temp.u(1)::text);
select pg_temp.check('test: someone else refused', (pg_temp.save(pg_temp.u(2), 'pay_lands:where', '{"where": "gcash"}') ->> 'reason') = 'off');
select pg_temp.check('test: listed person saved', (pg_temp.save(pg_temp.u(1), 'pay_lands:where', '{"where": "gcash"}') ->> 'ok')::boolean);
select pg_temp.check('row: claim, value, source', (select r.claim = 'pay_lands' and r.value = '{"where": "gcash"}'::jsonb and r.source = 'signup'
  from pg_temp.row_of(pg_temp.u(1), 'pay_lands:where') r));
select pg_temp.check('row: tied to their newest open pre-screening',
  (select r.pre_screening_id from pg_temp.row_of(pg_temp.u(1), 'pay_lands:where') r) = '00000000-0000-0000-0000-00000000aa02'::uuid);

-- Every key and its value check
select pg_temp.sw('evidence_signup', 'on');
select pg_temp.check('job start saved', (pg_temp.save(pg_temp.u(2), 'job_start:band', '{"band": "lt4"}') ->> 'ok')::boolean
  and (select r.claim = 'job_start' and r.value = '{"band": "lt4"}'::jsonb from pg_temp.row_of(pg_temp.u(2), 'job_start:band') r));
select pg_temp.check('job start 4to12 saved', (pg_temp.save(pg_temp.u(2), 'job_start:band', '{"band": "4to12"}') ->> 'ok')::boolean);
select pg_temp.check('job start: old m4_12 refused', (pg_temp.save(pg_temp.u(2), 'job_start:band', '{"band": "m4_12"}') ->> 'reason') = 'bad_value');
select pg_temp.check('job start: one row per key (upsert)', (select count(*) from public.borrower_evidence where user_id = pg_temp.u(2) and key = 'job_start:band') = 1
  and (select r.value ->> 'band' from pg_temp.row_of(pg_temp.u(2), 'job_start:band') r) = '4to12');
select pg_temp.check('pay lands: unknown place refused', (pg_temp.save(pg_temp.u(2), 'pay_lands:where', '{"where": "piggy"}') ->> 'reason') = 'bad_value');
select pg_temp.check('pay lands: extra key refused', (pg_temp.save(pg_temp.u(2), 'pay_lands:where', '{"where": "maya", "x": 1}') ->> 'reason') = 'bad_value');
select pg_temp.check('pay lands: number refused', (pg_temp.save(pg_temp.u(2), 'pay_lands:where', '{"where": 3}') ->> 'reason') = 'bad_value');
select pg_temp.check('gcredit saved under debts', (pg_temp.save(pg_temp.u(2), 'debts:gcredit', '{"uses": "unsure"}') ->> 'ok')::boolean
  and (select r.claim from pg_temp.row_of(pg_temp.u(2), 'debts:gcredit') r) = 'debts');
select pg_temp.check('gscore cant saved with the call line', (pg_temp.save(pg_temp.u(2), 'debts:gscore', '{"status": "cant"}') ->> 'ok')::boolean
  and (select r.value from pg_temp.row_of(pg_temp.u(2), 'debts:gscore') r) = '{"status": "cant", "shown_in_call_needed": true}'::jsonb);
select pg_temp.check('gscore call saved', (pg_temp.save(pg_temp.u(2), 'debts:gscore', '{"status": "call"}') ->> 'ok')::boolean);
select pg_temp.check('gscore read refused (only the server writes a read)', (pg_temp.save(pg_temp.u(2), 'debts:gscore', '{"status": "read"}') ->> 'reason') = 'bad_value');
select pg_temp.check('gscore with a typed score refused', (pg_temp.save(pg_temp.u(2), 'debts:gscore', '{"status": "call", "score": 900}') ->> 'reason') = 'bad_value');
select pg_temp.check('seen proof saved under pay', (pg_temp.save(pg_temp.u(2), 'seen:proof', '{"answer": "wrong", "tries": 2}') ->> 'ok')::boolean
  and (select r.claim = 'pay' and r.value = '{"answer": "wrong", "tries": 2}'::jsonb from pg_temp.row_of(pg_temp.u(2), 'seen:proof') r));
select pg_temp.check('seen proof: bad tries refused', (pg_temp.save(pg_temp.u(2), 'seen:proof', '{"answer": "ok", "tries": 12}') ->> 'reason') = 'bad_value');
select pg_temp.check('unknown key refused', (pg_temp.save(pg_temp.u(2), 'betting:apps', '{"names": []}') ->> 'reason') = 'bad_value');
select pg_temp.check('a key with a different claim refused', (pg_temp.save(pg_temp.u(2), 'job_start_band', '{"band": "lt4"}') ->> 'reason') = 'bad_value');
select pg_temp.check('not an object refused', (pg_temp.save(pg_temp.u(2), 'pay_lands:where', '"gcash"') ->> 'reason') = 'bad_value');
select pg_temp.check('null refused', (pg_temp.save(pg_temp.u(2), 'pay_lands:where', null) ->> 'reason') = 'bad_value');
select pg_temp.check('no open pre-screening: saved without one', (select r.pre_screening_id is null from pg_temp.row_of(pg_temp.u(2), 'job_start:band') r));

-- The server's GScore read row is not overwritten by a refused save, and a later cant/call replaces it
insert into public.borrower_evidence (user_id, claim, key, value, source)
values (pg_temp.u(3), 'debts', 'debts:gscore', '{"status": "read", "score": 712}', 'signup');
select pg_temp.save(pg_temp.u(3), 'debts:gscore', '{"status": "read", "score": 999}');
select pg_temp.check('a typed read never replaces the server read', (select r.value ->> 'score' from pg_temp.row_of(pg_temp.u(3), 'debts:gscore') r) = '712');

-- Indonesia track: nothing new
select pg_temp.check('Indonesia track refused', (pg_temp.save(pg_temp.u(4), 'pay_lands:where', '{"where": "gcash"}') ->> 'reason') = 'off');
select pg_temp.check('Indonesia track: no row', not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(4)));

-- Grants
select pg_temp.check('anon cannot call', not has_function_privilege('anon', 'public.evidence_signup_save(text, jsonb)', 'execute'));
select pg_temp.check('authenticated can call', has_function_privilege('authenticated', 'public.evidence_signup_save(text, jsonb)', 'execute'));
select pg_temp.check('value check hidden from authenticated', not has_function_privilege('authenticated', 'app_private.evidence_signup_value(text, jsonb)', 'execute'));
select pg_temp.check('a borrower still cannot write the table directly', not has_table_privilege('authenticated', 'public.borrower_evidence', 'insert'));

-- intake_save_read takes the GScore read, and still refuses other cards
select pg_temp.check('intake_save_read takes gscore',
  public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'gscore', '{"path": "t/intake-gscore-1.jpg", "readable": true}'));
select pg_temp.check('the gscore read sits next to the others',
  (select intake_reads ? 'gscore' and intake_reads ? 'proof' from public.pre_screenings where id = '00000000-0000-0000-0000-00000000aa02'));
select pg_temp.check('intake_save_read still takes proof',
  public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'proof', '{"path": "t/intake-proof-2.jpg"}'));
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'selfie', '{}');
  perform pg_temp.check('intake_save_read refuses an unknown card', false);
exception when others then
  perform pg_temp.check('intake_save_read refuses an unknown card', sqlerrm = 'bad_read');
end $$;

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table, the
-- users table (with market), pre_screenings (the columns used here) and an admin check.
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
create table public.users (id uuid primary key, market text);
insert into public.users (id, market) values
  ('00000000-0000-0000-0000-000000000001', null), ('00000000-0000-0000-0000-000000000002', null),
  ('00000000-0000-0000-0000-000000000003', null), ('00000000-0000-0000-0000-000000000004', 'ID');
create table public.pre_screenings (
  id uuid primary key, user_id uuid, status text not null default 'open', created_at timestamptz not null default now(),
  intake_flow boolean not null default true, intake_reads jsonb);
revoke all on public.pre_screenings from anon, authenticated;
insert into public.pre_screenings (id, user_id, status, created_at, intake_reads) values
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '3 days', null),
  ('00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '1 hour', '{"proof": {"path": "t/intake-proof-1.jpg"}}'),
  ('00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-000000000001', 'sent', now(), null),
  ('00000000-0000-0000-0000-00000000aa04', '00000000-0000-0000-0000-000000000002', 'sent', now(), null);
\endif

-- Behaviour tests for 20261207200000_evidence_seen_gcash ("This is wrong" on the recap after the statement step keeps
-- its own row seen:gcash), on ONE throwaway database: this file's stand-ins (the \else block), then
-- 20261207100000_evidence_switches_and_record, 20261207120000_evidence_signup_save, 20261207150000_evidence_followups
-- (the intake_save_read before the business and apps branches; its clearing of the read-then-ask rows is the same in
-- 20261207180000), then 20261207200000 (twice: it must be safe to re-run), then this file with -v run_tests=1.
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

select pg_temp.sw('evidence_signup', 'on');

-- seen:gcash: the same value check and claim as seen:proof
select pg_temp.check('seen gcash wrong saved under pay', (pg_temp.save(pg_temp.u(1), 'seen:gcash', '{"answer": "wrong", "tries": 1}') ->> 'ok')::boolean
  and (select r.claim = 'pay' and r.value = '{"answer": "wrong", "tries": 1}'::jsonb and r.source = 'signup' from pg_temp.row_of(pg_temp.u(1), 'seen:gcash') r));
select pg_temp.check('seen gcash: tied to the newest open pre-screening',
  (select r.pre_screening_id from pg_temp.row_of(pg_temp.u(1), 'seen:gcash') r) = '00000000-0000-0000-0000-00000000aa02'::uuid);
select pg_temp.check('seen gcash: ok saved too', (pg_temp.save(pg_temp.u(2), 'seen:gcash', '{"answer": "ok", "tries": 0}') ->> 'ok')::boolean);
select pg_temp.check('seen gcash: other answer refused', (pg_temp.save(pg_temp.u(2), 'seen:gcash', '{"answer": "maybe", "tries": 1}') ->> 'reason') = 'bad_value');
select pg_temp.check('seen gcash: bad tries refused', (pg_temp.save(pg_temp.u(2), 'seen:gcash', '{"answer": "wrong", "tries": 12}') ->> 'reason') = 'bad_value');
select pg_temp.check('seen gcash: tries as text refused', (pg_temp.save(pg_temp.u(2), 'seen:gcash', '{"answer": "wrong", "tries": "1"}') ->> 'reason') = 'bad_value');
select pg_temp.check('seen gcash: extra key refused', (pg_temp.save(pg_temp.u(2), 'seen:gcash', '{"answer": "wrong", "tries": 1, "card": "proof"}') ->> 'reason') = 'bad_value');
select pg_temp.check('a similar key still refused', (pg_temp.save(pg_temp.u(2), 'seen:bill', '{"answer": "wrong", "tries": 1}') ->> 'reason') = 'bad_value');

-- The payslip recap answered later ("ok" on seen:proof) never touches seen:gcash: two rows
select pg_temp.check('seen proof ok saved', (pg_temp.save(pg_temp.u(1), 'seen:proof', '{"answer": "ok", "tries": 0}') ->> 'ok')::boolean);
select pg_temp.check('both rows kept', (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key in ('seen:proof', 'seen:gcash')) = 2
  and (select r.value ->> 'answer' from pg_temp.row_of(pg_temp.u(1), 'seen:gcash') r) = 'wrong'
  and (select r.value ->> 'answer' from pg_temp.row_of(pg_temp.u(1), 'seen:proof') r) = 'ok');

-- seen:proof and every other key unchanged (what the phone sends today)
select pg_temp.check('seen proof wrong still saved', (pg_temp.save(pg_temp.u(3), 'seen:proof', '{"answer": "wrong", "tries": 2}') ->> 'ok')::boolean
  and (select r.claim = 'pay' and r.value = '{"answer": "wrong", "tries": 2}'::jsonb from pg_temp.row_of(pg_temp.u(3), 'seen:proof') r));
select pg_temp.check('seen proof bad tries still refused', (pg_temp.save(pg_temp.u(3), 'seen:proof', '{"answer": "ok", "tries": 12}') ->> 'reason') = 'bad_value');
select pg_temp.check('pay lands still saved', (pg_temp.save(pg_temp.u(3), 'pay_lands:where', '{"where": "gcash"}') ->> 'ok')::boolean
  and (select r.claim from pg_temp.row_of(pg_temp.u(3), 'pay_lands:where') r) = 'pay_lands');
select pg_temp.check('job start still saved', (pg_temp.save(pg_temp.u(3), 'job_start:band', '{"band": "gt12"}') ->> 'ok')::boolean);
select pg_temp.check('gcredit still under debts', (pg_temp.save(pg_temp.u(3), 'debts:gcredit', '{"uses": "no"}') ->> 'ok')::boolean
  and (select r.claim from pg_temp.row_of(pg_temp.u(3), 'debts:gcredit') r) = 'debts');
select pg_temp.check('gscore read still refused', (pg_temp.save(pg_temp.u(3), 'debts:gscore', '{"status": "read"}') ->> 'reason') = 'bad_value');

-- Switch off, signed out, Indonesia: nothing
select pg_temp.check('signed out refused', (pg_temp.save(null, 'seen:gcash', '{"answer": "wrong", "tries": 1}') ->> 'reason') = 'signed_out');
select pg_temp.check('Indonesia track refused', (pg_temp.save(pg_temp.u(4), 'seen:gcash', '{"answer": "wrong", "tries": 1}') ->> 'reason') = 'off');
select pg_temp.sw('evidence_signup', 'off');
select pg_temp.check('switch off refused', (pg_temp.save(pg_temp.u(2), 'seen:gcash', '{"answer": "wrong", "tries": 1}') ->> 'reason') = 'off');
select pg_temp.check('switch off: no new row', (select r.value ->> 'answer' from pg_temp.row_of(pg_temp.u(2), 'seen:gcash') r) = 'ok');

-- A new read (GCash card or proof) clears the read-then-ask rows but neither recap row (as today for seen:proof)
select pg_temp.check('new gcash read saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'gcash', '{"path": "t/intake-gcash-2.png"}'));
select pg_temp.check('new proof read saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'proof', '{"path": "t/intake-proof-2.jpg"}'));
select pg_temp.check('seen gcash kept after a new read', (select r.value ->> 'answer' from pg_temp.row_of(pg_temp.u(1), 'seen:gcash') r) = 'wrong');
select pg_temp.check('seen proof kept after a new read', (select r.value ->> 'answer' from pg_temp.row_of(pg_temp.u(1), 'seen:proof') r) = 'ok');

-- Grants as before
select pg_temp.check('anon cannot call', not has_function_privilege('anon', 'public.evidence_signup_save(text, jsonb)', 'execute'));
select pg_temp.check('authenticated can call', has_function_privilege('authenticated', 'public.evidence_signup_save(text, jsonb)', 'execute'));
select pg_temp.check('value check hidden from authenticated', not has_function_privilege('authenticated', 'app_private.evidence_signup_value(text, jsonb)', 'execute'));
select pg_temp.check('the writer is security definer', (select prosecdef from pg_proc where oid = 'public.evidence_signup_save(text, jsonb)'::regprocedure));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table, the
-- users table (with market), pre_screenings (the columns used here) and an admin check. intake_save_read is granted
-- to the service role only, as in 20261129200000.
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

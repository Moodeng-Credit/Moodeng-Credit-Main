-- Behaviour tests for 20261207180000_evidence_apps_recording, on ONE throwaway database: this file's stand-ins (the \else
-- block), then 20261207100000_evidence_switches_and_record, 20261207120000_evidence_signup_save,
-- 20261207150000_evidence_followups, 20261207160000_evidence_business, then 20261207180000 (twice: it must be safe to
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
create or replace function pg_temp.apps(p_as uuid, p_key text, p_value jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_apps_save(p_key, p_value);
  reset role;
  return r;
end $$;
create or replace function pg_temp.row_of(p_user uuid, p_key text) returns public.borrower_evidence language sql as $$
  select * from public.borrower_evidence where user_id = p_user and key = p_key $$;
create or replace function pg_temp.reason(p jsonb) returns text language sql as $$ select p ->> 'reason' $$;
create or replace function pg_temp.ok(p jsonb) returns boolean language sql as $$ select coalesce((p ->> 'ok')::boolean, false) $$;
-- What the server's apps reader writes (service role, source 'system').
create or replace function pg_temp.recording(p_user uuid) returns void language sql as $$
  insert into public.borrower_evidence (user_id, claim, key, value, source)
  values (p_user, 'apps', 'apps:recording', '{"via": "recording", "status": "read", "betting": ["Sample Bet"], "games": ["Sample Game"]}', 'system')
  on conflict (user_id, key) do update set value = excluded.value, source = 'system' $$;
create or replace function pg_temp.call_value() returns jsonb language sql immutable as $$ select '{"status": "call"}'::jsonb $$;

-- Switches off (the default): nothing is written
select pg_temp.check('off: refused', pg_temp.apps(pg_temp.u(1), 'apps:call', pg_temp.call_value()) = '{"ok": false, "reason": "off"}'::jsonb);
select pg_temp.check('off: no row', not exists (select 1 from public.borrower_evidence));
select pg_temp.check('signed out: refused', pg_temp.reason(pg_temp.apps(null, 'apps:call', pg_temp.call_value())) = 'signed_out');
select pg_temp.sw('evidence_signup', 'on');
select pg_temp.sw('evidence_business', 'on');
select pg_temp.check('sign-up evidence and business on, apps off: refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:call', pg_temp.call_value())) = 'off'
  and not exists (select 1 from public.borrower_evidence));
select pg_temp.sw('evidence_signup', 'off');
select pg_temp.sw('evidence_apps_recording', 'on');
select pg_temp.check('apps on, sign-up evidence off: refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:call', pg_temp.call_value())) = 'off');
select pg_temp.sw('evidence_signup', 'on');

-- "Show us in your call"
select pg_temp.check('in the call: saved for a person', pg_temp.ok(pg_temp.apps(pg_temp.u(1), 'apps:call', pg_temp.call_value()))
  and (select r.claim = 'apps' and r.source = 'signup' and r.value = '{"status": "call", "shown_in_call_needed": true}'::jsonb
         and r.pre_screening_id = '00000000-0000-0000-0000-00000000bb02'::uuid
       from pg_temp.row_of(pg_temp.u(1), 'apps:call') r));
select pg_temp.check('in the call again = one row', pg_temp.ok(pg_temp.apps(pg_temp.u(1), 'apps:call', pg_temp.call_value()))
  and (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key = 'apps:call') = 1);
select pg_temp.check('a borrower cannot write what the recording shows', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:recording', '{"status": "read", "betting": []}')) = 'bad_key'
  and pg_temp.row_of(pg_temp.u(1), 'apps:recording') is null);
select pg_temp.check('an unknown key refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:games', pg_temp.call_value())) = 'bad_key');
select pg_temp.check('another status refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:call', '{"status": "read"}')) = 'bad_value');
select pg_temp.check('an extra key refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:call', '{"status": "call", "betting": ["x"]}')) = 'bad_value');
select pg_temp.check('not an object refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:call', '"call"')) = 'bad_value');
select pg_temp.check('null refused', pg_temp.reason(pg_temp.apps(pg_temp.u(1), 'apps:call', null)) = 'bad_value');
select pg_temp.check('no open pre-screening: saved without one', pg_temp.ok(pg_temp.apps(pg_temp.u(5), 'apps:call', pg_temp.call_value()))
  and (select r.pre_screening_id is null from pg_temp.row_of(pg_temp.u(5), 'apps:call') r));

-- Test mode and the Indonesia track
select pg_temp.sw('evidence_apps_recording', 'test');
select pg_temp.sw('evidence_apps_recording_test_user_ids', ' ' || upper(pg_temp.u(2)::text) || ' ');
select pg_temp.check('test mode: not listed refused', pg_temp.reason(pg_temp.apps(pg_temp.u(3), 'apps:call', pg_temp.call_value())) = 'off');
select pg_temp.check('test mode: listed saved', pg_temp.ok(pg_temp.apps(pg_temp.u(2), 'apps:call', pg_temp.call_value())));
select pg_temp.sw('evidence_apps_recording', 'on');
select pg_temp.check('Indonesia track refused', pg_temp.reason(pg_temp.apps(pg_temp.u(4), 'apps:call', pg_temp.call_value())) = 'off'
  and not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(4)));

-- The switches the phone reads: the apps card never on the Indonesia track; the rest as before
create or replace function pg_temp.switches(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_switches();
  reset role;
  return r;
end $$;
select pg_temp.check('switches: apps on in the Philippines', pg_temp.switches(pg_temp.u(1)) =
  '{"evidence_signup": true, "evidence_business": true, "evidence_apps_recording": true, "evidence_dashboard": false}'::jsonb);
select pg_temp.check('switches: apps off on the Indonesia track, the others unchanged', pg_temp.switches(pg_temp.u(4)) =
  '{"evidence_signup": true, "evidence_business": true, "evidence_apps_recording": false, "evidence_dashboard": false}'::jsonb);
select pg_temp.check('switches: signed out = all off', pg_temp.switches(null) =
  '{"evidence_signup": false, "evidence_business": false, "evidence_apps_recording": false, "evidence_dashboard": false}'::jsonb);

-- A recording or screenshots sent again clear the old apps rows, nothing else
select pg_temp.recording(pg_temp.u(1));
select pg_temp.recording(pg_temp.u(2));
insert into public.borrower_evidence (user_id, claim, key, value, source)
values (pg_temp.u(1), 'business', 'business:type', '{"type": "food"}', 'signup');
select pg_temp.check('a recording read: saved', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'apps', '{"path": "t/intake-apps-2.mp4", "status": "read"}'));
select pg_temp.check('the old read of the apps and "in the call" are gone',
  pg_temp.row_of(pg_temp.u(1), 'apps:recording') is null and pg_temp.row_of(pg_temp.u(1), 'apps:call') is null);
select pg_temp.check('the person''s other rows stay', (pg_temp.row_of(pg_temp.u(1), 'business:type')).key is not null);
select pg_temp.check('someone else''s apps rows stay', (pg_temp.row_of(pg_temp.u(2), 'apps:recording')).key is not null
  and (pg_temp.row_of(pg_temp.u(2), 'apps:call')).key is not null);
select pg_temp.apps(pg_temp.u(1), 'apps:call', pg_temp.call_value());
select pg_temp.check('screenshots sent: "in the call" goes too', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'appsshots', '{"path": "t/intake-appsshots-1.jpg"}')
  and pg_temp.row_of(pg_temp.u(1), 'apps:call') is null);
select pg_temp.check('the reads are kept on the pre-screening',
  (select p.intake_reads ? 'apps' and p.intake_reads ? 'appsshots' from public.pre_screenings p where p.id = '00000000-0000-0000-0000-00000000bb02'));
select pg_temp.recording(pg_temp.u(1));
select pg_temp.check('a business photo read still works and leaves the apps row', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'biz0', '{"path": "t/intake-biz0-1.jpg"}')
  and (pg_temp.row_of(pg_temp.u(1), 'apps:recording')).key is not null);
select pg_temp.check('an income card read still works and leaves the apps row', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'proof', '{"path": "t/intake-proof-1.jpg"}')
  and (pg_temp.row_of(pg_temp.u(1), 'apps:recording')).key is not null);
select pg_temp.check('a read on a pre-screening that is not the income questions: not saved, rows stay',
  not public.intake_save_read('00000000-0000-0000-0000-00000000bb06', 'apps', '{"path": "t/x.mp4"}')
  and (pg_temp.row_of(pg_temp.u(1), 'apps:recording')).key is not null);
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'apps2', '{}');
  perform pg_temp.check('intake_save_read refuses a made-up apps card', false);
exception when others then
  perform pg_temp.check('intake_save_read refuses a made-up apps card', sqlerrm = 'bad_read');
end $$;
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'apps', jsonb_build_object('path', repeat('a', 8000)));
  perform pg_temp.check('intake_save_read still refuses a read over 8000', false);
exception when others then
  perform pg_temp.check('intake_save_read still refuses a read over 8000', sqlerrm = 'bad_read');
end $$;

-- Grants
select pg_temp.check('anon cannot save', not has_function_privilege('anon', 'public.evidence_apps_save(text, jsonb)', 'execute'));
select pg_temp.check('anon cannot read the switches', not has_function_privilege('anon', 'public.evidence_switches()', 'execute'));
select pg_temp.check('authenticated can save', has_function_privilege('authenticated', 'public.evidence_apps_save(text, jsonb)', 'execute'));
select pg_temp.check('a borrower still cannot save a read', not has_function_privilege('authenticated', 'public.intake_save_read(uuid, text, jsonb)', 'execute'));
select pg_temp.check('a borrower still cannot write the table directly', not has_table_privilege('authenticated', 'public.borrower_evidence', 'insert'));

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
  ('00000000-0000-0000-0000-000000000003', null), ('00000000-0000-0000-0000-000000000004', 'ID'),
  ('00000000-0000-0000-0000-000000000005', null);
create table public.pre_screenings (
  id uuid primary key, user_id uuid, status text not null default 'open', created_at timestamptz not null default now(),
  intake_flow boolean not null default true, intake_reads jsonb);
revoke all on public.pre_screenings from anon, authenticated;
-- Ana Reyes (u1) has an older and a newer open pre-screening; Lito Cruz (u5) has only a sent one.
insert into public.pre_screenings (id, user_id, status, created_at, intake_flow, intake_reads) values
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '3 days', true, null),
  ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '1 hour', true, null),
  ('00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-000000000002', 'open', now(), true, null),
  ('00000000-0000-0000-0000-00000000bb05', '00000000-0000-0000-0000-000000000005', 'sent', now(), true, null),
  ('00000000-0000-0000-0000-00000000bb06', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '2 days', false, null);
\endif

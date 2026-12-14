-- Behaviour tests for 20261214190000_gscore_ask, on ONE throwaway database: this file's stand-ins (the \else block),
-- then 20261214190000 (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line
-- "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.p(n int, card text, id text default 'a1b2') returns text language sql immutable as $$
  select pg_temp.u(n)::text || '/evidence/' || card || '-' || id || '.jpg' $$;
-- As the signed-in borrower (the phone), through the authenticated role.
create or replace function pg_temp.state(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.gscore_ask_state();
  reset role;
  return r;
end $$;
create or replace function pg_temp.answer(p_as uuid, p_answer text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.gscore_ask_answer(p_answer);
  reset role;
  return r;
end $$;
-- As the edge function (service role).
create or replace function pg_temp.gate(p_user uuid, p_card text, p_path text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set role service_role';
  r := public.evidence_card_begin(p_user, p_card, p_path);
  reset role;
  return r;
end $$;
create or replace function pg_temp.row_status(n int) returns text language sql as $$
  select e.value ->> 'status' from public.borrower_evidence e where e.user_id = pg_temp.u(n) and e.key = 'debts:gscore' $$;
-- What the server's reader writes after reading a screenshot.
create or replace function pg_temp.read_row(n int, p_score int, p_age interval default '0') returns void language sql as $$
  insert into public.borrower_evidence (user_id, claim, key, value, source, updated_at)
  values (pg_temp.u(n), 'debts', 'debts:gscore', jsonb_build_object('status', 'read', 'score', p_score), 'dashboard', now() - p_age)
  on conflict (user_id, key) do update set value = excluded.value, updated_at = excluded.updated_at $$;

-- The switch is written off, and off means nothing happens
select pg_temp.check('the switch was written off', (select value from public.telegram_bot_settings where key = 'gscore_ask') = 'off');
select pg_temp.check('off: not asked', pg_temp.state(pg_temp.u(1)) = '{"ask": false}'::jsonb);
select pg_temp.check('off: an answer is refused', pg_temp.answer(pg_temp.u(1), 'none') = '{"ok": false}'::jsonb and pg_temp.row_status(1) is null);
select pg_temp.check('off: the GScore send stays closed', (pg_temp.gate(pg_temp.u(1), 'gscore', pg_temp.p(1, 'gscore')) ->> 'reason') = 'off');

-- Test mode: only the listed person
select pg_temp.sw('gscore_ask', 'test');
select pg_temp.sw('gscore_ask_test_user_ids', pg_temp.u(1)::text);
select pg_temp.check('test: the listed person is asked', pg_temp.state(pg_temp.u(1)) = '{"ask": true, "why": "never"}'::jsonb, pg_temp.state(pg_temp.u(1))::text);
select pg_temp.check('test: someone else is not', pg_temp.state(pg_temp.u(2)) = '{"ask": false}'::jsonb);
select pg_temp.check('test: someone else cannot send', (pg_temp.gate(pg_temp.u(2), 'gscore', pg_temp.p(2, 'gscore')) ->> 'reason') = 'off');

-- On: every Philippine borrower, never the Indonesia track, never signed out
select pg_temp.sw('gscore_ask', 'on');
select pg_temp.check('on: asked', pg_temp.state(pg_temp.u(2)) = '{"ask": true, "why": "never"}'::jsonb);
select pg_temp.check('on: Indonesia is not asked', pg_temp.state(pg_temp.u(4)) = '{"ask": false}'::jsonb);
select pg_temp.check('on: Indonesia cannot answer', pg_temp.answer(pg_temp.u(4), 'none') = '{"ok": false}'::jsonb);
select pg_temp.check('on: signed out is not asked', pg_temp.state(null) = '{"ask": false}'::jsonb);
select pg_temp.check('on: the GScore send opens', (pg_temp.gate(pg_temp.u(2), 'gscore', pg_temp.p(2, 'gscore')) ->> 'ok')::boolean);
select pg_temp.check('on: Indonesia cannot send', (pg_temp.gate(pg_temp.u(4), 'gscore', pg_temp.p(4, 'gscore')) ->> 'reason') = 'off');
select pg_temp.check('on: the bill send is not opened by this switch', (pg_temp.gate(pg_temp.u(2), 'bill', pg_temp.p(2, 'bill')) ->> 'reason') = 'off');

-- "I don't have a GScore": kept, and not asked again
select pg_temp.check('2 says none: saved', pg_temp.answer(pg_temp.u(2), 'none') = '{"ok": true}'::jsonb and pg_temp.row_status(2) = 'none');
select pg_temp.check('2 says none: not asked again', pg_temp.state(pg_temp.u(2)) = '{"ask": false}'::jsonb);
select pg_temp.check('2 "could not be read" never replaces "none"', pg_temp.answer(pg_temp.u(2), 'cant') = '{"ok": true}'::jsonb and pg_temp.row_status(2) = 'none');
update public.borrower_evidence set updated_at = now() - interval '181 days' where user_id = pg_temp.u(2);
select pg_temp.check('2 six months later: asked again', pg_temp.state(pg_temp.u(2)) = '{"ask": true, "why": "old"}'::jsonb);

-- Three screenshots that could not be read: noted for the call, asked again next time
select pg_temp.check('3 could not be read: saved', pg_temp.answer(pg_temp.u(3), 'cant') = '{"ok": true}'::jsonb and pg_temp.row_status(3) = 'cant');
select pg_temp.check('3 could not be read: marked for the call',
  (select (value ->> 'shown_in_call_needed')::boolean from public.borrower_evidence where user_id = pg_temp.u(3)));
select pg_temp.check('3 could not be read: still asked', pg_temp.state(pg_temp.u(3)) = '{"ask": true, "why": "never"}'::jsonb);
select pg_temp.check('3 then says none: replaces it', pg_temp.answer(pg_temp.u(3), 'none') = '{"ok": true}'::jsonb and pg_temp.row_status(3) = 'none');

-- A screenshot the server read: answered, and never overwritten while it is fresh
select pg_temp.read_row(5, 640);
select pg_temp.check('5 read: not asked', pg_temp.state(pg_temp.u(5)) = '{"ask": false}'::jsonb);
select pg_temp.check('5 read: "none" does not replace a fresh read', pg_temp.answer(pg_temp.u(5), 'none') = '{"ok": true}'::jsonb and pg_temp.row_status(5) = 'read');
select pg_temp.check('5 read: the score is still there', (select (value ->> 'score')::int from public.borrower_evidence where user_id = pg_temp.u(5)) = 640);
select pg_temp.read_row(5, 640, '181 days');
select pg_temp.check('5 an old read: asked again', pg_temp.state(pg_temp.u(5)) = '{"ask": true, "why": "old"}'::jsonb);
select pg_temp.check('5 an old read: "none" may replace it now', pg_temp.answer(pg_temp.u(5), 'none') = '{"ok": true}'::jsonb and pg_temp.row_status(5) = 'none');

-- A sign-up "show it in the call" answer is not an answer here
insert into public.borrower_evidence (user_id, claim, key, value, source) values (pg_temp.u(6), 'debts', 'debts:gscore', '{"status": "call"}', 'signup');
select pg_temp.check('6 a "call" row from sign-up: still asked', pg_temp.state(pg_temp.u(6)) = '{"ask": true, "why": "never"}'::jsonb);

-- Bad input, and who may call what
select pg_temp.check('an unknown answer is refused', pg_temp.answer(pg_temp.u(7), 'maybe') = '{"ok": false}'::jsonb and pg_temp.answer(pg_temp.u(7), null) = '{"ok": false}'::jsonb
  and pg_temp.row_status(7) is null);
select pg_temp.check('anon cannot call either', not has_function_privilege('anon', 'public.gscore_ask_state()', 'execute')
  and not has_function_privilege('anon', 'public.gscore_ask_answer(text)', 'execute'));
select pg_temp.check('a borrower cannot open the gate themselves', not has_function_privilege('authenticated', 'public.evidence_card_begin(uuid, text, text)', 'execute'));
select pg_temp.check('the other switches still read', not app_private.evidence_switch_on('evidence_dashboard', pg_temp.u(2)) and not app_private.evidence_switch_on('nonsense', pg_temp.u(2)));

-- The twelfth stored number
insert into public.borrower_scorecards (user_id, gscore, seen, rules_version) values (pg_temp.u(8), 71, 1, 6);
select pg_temp.check('scorecard: a GScore number is stored', (select gscore from public.borrower_scorecards where user_id = pg_temp.u(8)) = 71);
do $$ begin
  begin
    insert into public.borrower_scorecards (user_id, gscore, seen, rules_version) values (pg_temp.u(9), 101, 1, 6);
    perform pg_temp.check('scorecard: over 100 is refused', false);
  exception when check_violation then
    perform pg_temp.check('scorecard: over 100 is refused', true);
  end;
end $$;

select name, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table,
-- users (with market), and the three tables this migration touches (as their own migrations make them).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema app_private to anon, authenticated, service_role;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key, market text);
insert into public.users (id, market)
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, case when n = 4 then 'ID' end from generate_series(1, 14) n;
create table public.borrower_evidence (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  pre_screening_id uuid, claim text not null, key text not null, value jsonb not null default '{}'::jsonb,
  source text not null default 'signup' check (source in ('signup', 'dashboard', 'call', 'system')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (user_id, key));
alter table public.borrower_evidence enable row level security;
revoke all on public.borrower_evidence from anon, authenticated;
create table public.evidence_card_attempts (
  id bigint generated always as identity primary key, user_id uuid not null references public.users(id) on delete cascade,
  card text not null check (card in ('bill', 'gscore')), path text not null, readable boolean, created_at timestamptz not null default now());
alter table public.evidence_card_attempts enable row level security;
revoke all on public.evidence_card_attempts from anon, authenticated;
create table public.borrower_scorecards (
  user_id uuid primary key references public.users(id) on delete cascade, seen smallint not null, rules_version smallint not null);
\endif

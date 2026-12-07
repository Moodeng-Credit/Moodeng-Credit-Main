-- Behaviour tests for 20261207183000_evidence_dashboard_send, on ONE throwaway database: this file's stand-ins (the
-- \else block), then 20261207100000_evidence_switches_and_record, 20261207170000_evidence_dashboard_cards, then
-- 20261207183000 (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line
-- "N/N passed". Everyone here is made up. (supabase/tests/evidence_dashboard_cards.test.sql still covers everything
-- else the rebuilt evidence_dashboard_cards() answers; run on top of this migration its only change is the new
-- gscore_call key in the "exact shape" check.)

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
create or replace function pg_temp.cards(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_dashboard_cards();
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
create or replace function pg_temp.call(p_user uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set role service_role';
  r := public.evidence_card_call(p_user);
  reset role;
  return r;
end $$;

-- Switch off (the default): the gate refuses, the read says off
select pg_temp.check('off: gate refuses', (pg_temp.gate(pg_temp.u(1), 'bill', pg_temp.p(1, 'bill')) ->> 'reason') = 'off');
select pg_temp.check('off: no attempt row', not exists (select 1 from public.evidence_card_attempts));
select pg_temp.check('off: call refused', (pg_temp.call(pg_temp.u(1)) ->> 'reason') = 'off');
select pg_temp.check('off: cards off', pg_temp.cards(pg_temp.u(1)) = '{"on": false}'::jsonb);

-- Test mode: only the listed person
select pg_temp.sw('evidence_dashboard', 'test');
select pg_temp.sw('evidence_dashboard_test_user_ids', pg_temp.u(1)::text);
select pg_temp.check('test: someone else refused', (pg_temp.gate(pg_temp.u(2), 'bill', pg_temp.p(2, 'bill')) ->> 'reason') = 'off');
select pg_temp.check('test: listed person let through', (pg_temp.gate(pg_temp.u(1), 'bill', pg_temp.p(1, 'bill')) ->> 'ok')::boolean);
select pg_temp.sw('evidence_dashboard', 'on');

-- The new shape: bill and gscore_call
select pg_temp.check('new borrower: the exact shape (gscore_call added)', pg_temp.cards(pg_temp.u(3)) = jsonb_build_object(
  'on', true, 'month', to_char(date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month', 'YYYY-MM'),
  'pay_lands', null, 'sent_app', null, 'history', false, 'payslip', 'none',
  'bill', false, 'gscore', false, 'gscore_call', false, 'job', false, 'job_start', false, 'pay', false, 'hidden', '[]'::jsonb));

-- The path: their own folder, this card, a safe name
select pg_temp.check('someone else''s folder refused', (pg_temp.gate(pg_temp.u(2), 'bill', pg_temp.p(1, 'bill')) ->> 'reason') = 'bad_path');
select pg_temp.check('another card''s file refused', (pg_temp.gate(pg_temp.u(2), 'gscore', pg_temp.p(2, 'bill')) ->> 'reason') = 'bad_path');
select pg_temp.check('a climbing path refused', (pg_temp.gate(pg_temp.u(2), 'bill', pg_temp.u(2)::text || '/evidence/bill-../x.jpg') ->> 'reason') = 'bad_path');
select pg_temp.check('an odd extension refused', (pg_temp.gate(pg_temp.u(2), 'bill', pg_temp.u(2)::text || '/evidence/bill-ab.exe') ->> 'reason') = 'bad_path');
select pg_temp.check('null path refused', (pg_temp.gate(pg_temp.u(2), 'bill', null) ->> 'reason') = 'bad_path');
select pg_temp.check('unknown card refused', (pg_temp.gate(pg_temp.u(2), 'selfie', pg_temp.p(2, 'selfie')) ->> 'reason') = 'bad_card');
select pg_temp.check('no person refused', (pg_temp.gate(null, 'bill', pg_temp.p(2, 'bill')) ->> 'reason') = 'signed_out');
select pg_temp.check('a pdf bill let through', (pg_temp.gate(pg_temp.u(2), 'bill', pg_temp.u(2)::text || '/evidence/bill-abc.pdf') ->> 'ok')::boolean);

-- At most 6 reads per card per person per day; the other card has its own 6; tomorrow starts again
select pg_temp.gate(pg_temp.u(5), 'bill', pg_temp.p(5, 'bill', 'n' || n)) from generate_series(1, 6) n;
select pg_temp.check('6 bill reads counted', (select count(*) from public.evidence_card_attempts where user_id = pg_temp.u(5) and card = 'bill') = 6);
select pg_temp.check('the 7th bill read today refused', (pg_temp.gate(pg_temp.u(5), 'bill', pg_temp.p(5, 'bill', 'n7')) ->> 'reason') = 'limit');
select pg_temp.check('refused reads are not counted', (select count(*) from public.evidence_card_attempts where user_id = pg_temp.u(5)) = 6);
select pg_temp.check('the GScore has its own 6', (pg_temp.gate(pg_temp.u(5), 'gscore', pg_temp.p(5, 'gscore')) ->> 'ok')::boolean);
select pg_temp.check('someone else is not limited by them', (pg_temp.gate(pg_temp.u(6), 'bill', pg_temp.p(6, 'bill')) ->> 'ok')::boolean);
update public.evidence_card_attempts set created_at = created_at - interval '1 day' where user_id = pg_temp.u(5);
select pg_temp.check('a new day: let through again', (pg_temp.gate(pg_temp.u(5), 'bill', pg_temp.p(5, 'bill', 'n8')) ->> 'ok')::boolean);
select pg_temp.check('the gate returns the attempt id', jsonb_typeof(pg_temp.gate(pg_temp.u(6), 'gscore', pg_temp.p(6, 'gscore')) -> 'id') = 'number');

-- A bill read from the dashboard (written by the server: bills:bill) counts as a bill on file; an unreadable one does not
insert into public.borrower_evidence (user_id, claim, key, value, source)
values (pg_temp.u(7), 'bills', 'bills:bill', jsonb_build_object('status', 'read', 'readable', false, 'path', pg_temp.p(7, 'bill')), 'dashboard');
select pg_temp.check('an unreadable dashboard bill: not on file', not (pg_temp.cards(pg_temp.u(7)) ->> 'bill')::boolean);
update public.borrower_evidence set value = value || '{"readable": true, "amount_due": 1845.5, "biller": "Sample Electric Co"}'
 where user_id = pg_temp.u(7) and key = 'bills:bill';
select pg_temp.check('a readable dashboard bill: on file', (pg_temp.cards(pg_temp.u(7)) ->> 'bill')::boolean);
select pg_temp.check('the bill amount is never returned', position('1845' in pg_temp.cards(pg_temp.u(7))::text) = 0
  and position('Sample' in pg_temp.cards(pg_temp.u(7))::text) = 0);
-- A sign-up bill still counts
update public.pre_screenings set intake_reads = '{"bill": {"path": "t/intake-bill-1.jpg", "status": "read", "readable": true}}',
       intake = '{"bill": {"files": [{"path": "t/intake-bill-1.jpg"}]}}'
 where id = '00000000-0000-0000-0000-00000000bb08';
select pg_temp.check('a sign-up bill still on file', (pg_temp.cards(pg_temp.u(8)) ->> 'bill')::boolean);

-- "Show it to us in your call" (GScore): only after 3 screenshots that could not be read; never over a read GScore
select pg_temp.check('call too soon', (pg_temp.call(pg_temp.u(9)) ->> 'reason') = 'too_soon');
select pg_temp.gate(pg_temp.u(9), 'gscore', pg_temp.p(9, 'gscore', 'g' || n)) from generate_series(1, 3) n;
select pg_temp.check('reads not finished yet: still too soon', (pg_temp.call(pg_temp.u(9)) ->> 'reason') = 'too_soon');
update public.evidence_card_attempts set readable = false where user_id = pg_temp.u(9);
select pg_temp.check('after 3 unread: call saved', (pg_temp.call(pg_temp.u(9)) ->> 'ok')::boolean);
select pg_temp.check('call row: the sign-up shape, source dashboard', (select e.value = '{"status": "call", "shown_in_call_needed": true}'::jsonb
  and e.claim = 'debts' and e.source = 'dashboard' from public.borrower_evidence e where e.user_id = pg_temp.u(9) and e.key = 'debts:gscore'));
select pg_temp.check('the card hides (gscore_call), not done', (select (c ->> 'gscore_call')::boolean and not (c ->> 'gscore')::boolean
  from pg_temp.cards(pg_temp.u(9)) c));
-- A sign-up "I can't" does not hide the dashboard card (only the dashboard's own choice does)
insert into public.borrower_evidence (user_id, claim, key, value, source)
values (pg_temp.u(10), 'debts', 'debts:gscore', '{"status": "cant", "shown_in_call_needed": true}', 'signup');
select pg_temp.check('sign-up "I can''t": card still asks', not (pg_temp.cards(pg_temp.u(10)) ->> 'gscore_call')::boolean);
-- A GScore that was read is never overwritten by "in the call"
insert into public.borrower_evidence (user_id, claim, key, value, source)
values (pg_temp.u(11), 'debts', 'debts:gscore', '{"status": "read", "score": 712}', 'signup');
insert into public.evidence_card_attempts (user_id, card, path, readable)
select pg_temp.u(11), 'gscore', pg_temp.p(11, 'gscore', 'g' || n), false from generate_series(1, 3) n;
select pg_temp.check('call over a read GScore: ok, nothing changed', (pg_temp.call(pg_temp.u(11)) ->> 'ok')::boolean
  and (select value ->> 'status' = 'read' and source = 'signup' from public.borrower_evidence where user_id = pg_temp.u(11) and key = 'debts:gscore'));
select pg_temp.check('a read GScore: on file, number never returned', (pg_temp.cards(pg_temp.u(11)) ->> 'gscore')::boolean
  and position('712' in pg_temp.cards(pg_temp.u(11))::text) = 0);
-- A later read replaces "in the call" (the server's upsert): on file, no longer hidden
update public.borrower_evidence set value = '{"status": "read", "score": 640}', source = 'dashboard' where user_id = pg_temp.u(9) and key = 'debts:gscore';
select pg_temp.check('read after the call: on file, not hidden', (select (c ->> 'gscore')::boolean and not (c ->> 'gscore_call')::boolean
  from pg_temp.cards(pg_temp.u(9)) c));

-- Indonesia track: nothing new
select pg_temp.check('Indonesia: gate refuses', (pg_temp.gate(pg_temp.u(4), 'bill', pg_temp.p(4, 'bill')) ->> 'reason') = 'off');
select pg_temp.check('Indonesia: call refused', (pg_temp.call(pg_temp.u(4)) ->> 'reason') = 'off');
select pg_temp.check('Indonesia: cards off', pg_temp.cards(pg_temp.u(4)) = '{"on": false}'::jsonb);
select pg_temp.check('Indonesia: no attempt rows', not exists (select 1 from public.evidence_card_attempts where user_id = pg_temp.u(4)));

-- Grants: the borrower can only read the cards; the gate and the call are the server's alone
select pg_temp.check('authenticated cannot open the gate', not has_function_privilege('authenticated', 'public.evidence_card_begin(uuid, text, text)', 'execute'));
select pg_temp.check('anon cannot open the gate', not has_function_privilege('anon', 'public.evidence_card_begin(uuid, text, text)', 'execute'));
select pg_temp.check('authenticated cannot write the call', not has_function_privilege('authenticated', 'public.evidence_card_call(uuid)', 'execute'));
select pg_temp.check('anon cannot write the call', not has_function_privilege('anon', 'public.evidence_card_call(uuid)', 'execute'));
select pg_temp.check('service role can', has_function_privilege('service_role', 'public.evidence_card_begin(uuid, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.evidence_card_call(uuid)', 'execute'));
select pg_temp.check('borrowers cannot read attempts', not has_table_privilege('authenticated', 'public.evidence_card_attempts', 'select'));
select pg_temp.check('borrowers cannot write attempts', not has_table_privilege('authenticated', 'public.evidence_card_attempts', 'insert'));
select pg_temp.check('anon cannot read attempts', not has_table_privilege('anon', 'public.evidence_card_attempts', 'select'));
select pg_temp.check('cards still readable by borrowers', has_function_privilege('authenticated', 'public.evidence_dashboard_cards()', 'execute')
  and not has_function_privilege('anon', 'public.evidence_dashboard_cards()', 'execute'));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase (as supabase/tests/evidence_dashboard_cards.test.sql): roles with Supabase's DEFAULT grants,
-- auth.uid() from the JWT claim, the settings table, users (with market), and the columns used of pre_screenings,
-- income_documents and borrower_statements.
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
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$
  select coalesce(current_setting('test.admin', true), '') = 'on' $$;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key, market text);
insert into public.users (id, market)
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, case when n = 4 then 'ID' end from generate_series(1, 14) n;
create table public.pre_screenings (
  id uuid primary key, user_id uuid, status text not null default 'open', created_at timestamptz not null default now(),
  intake_flow boolean not null default true, intake jsonb, draft_intake jsonb not null default '{}'::jsonb, intake_reads jsonb);
revoke all on public.pre_screenings from anon, authenticated;
insert into public.pre_screenings (id, user_id, status, intake) values
  ('00000000-0000-0000-0000-00000000bb08', '00000000-0000-0000-0000-000000000008', 'approved', '{}');
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'pending',
  doc_type text, decision text, extracted jsonb, metrics jsonb, score integer, risk text, created_at timestamptz not null default now());
revoke all on public.income_documents from anon, authenticated;
create table public.borrower_statements (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'open', source_app text,
  days_covered smallint, bet_total_php integer not null default 0, submitted_at timestamptz, created_at timestamptz not null default now());
revoke all on public.borrower_statements from anon, authenticated;
\endif

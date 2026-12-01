-- Behaviour tests for migration 20261202070000_proof_required.sql (income proof mandatory at registration).
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb prooftest
--   psql -d prooftest -f supabase/tests/proof_required.test.sql                            -- part 1: stand-ins
--   psql -d prooftest -f supabase/migrations/20261130160500_statement_step.sql
--   psql -d prooftest -f supabase/migrations/20261130180500_statement_read_failed.sql
--   psql -d prooftest -f supabase/migrations/20261202070000_proof_required.sql
--   psql -d prooftest -f supabase/migrations/20261202070000_proof_required.sql             -- again: safe twice
--   psql -d prooftest -v run_tests=1 -f supabase/tests/proof_required.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, no names).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Sends a pre-screening the way pre_screening_submit does (a SECURITY DEFINER update of status) and says
-- what came back: 'sent' or the error as "message|detail|hint".
create or replace function pg_temp.send(p_id uuid) returns text language plpgsql as $$
begin
  perform public.stub_submit(p_id);
  return (select status from public.pre_screenings where id = p_id);
exception when others then
  declare d text; h text; begin
    get stacked diagnostics d = pg_exception_detail, h = pg_exception_hint;
    return sqlerrm || '|' || coalesce(d, '') || '|' || coalesce(h, '');
  end;
end $$;
create or replace function pg_temp.ps(n int, p_user uuid, p_reads jsonb default '{}', p_draft jsonb default '{}', p_intake boolean default true) returns uuid language sql as $$
  insert into public.pre_screenings (id, user_id, token, status, intake_flow, intake_reads, draft_intake)
  values (pg_temp.u(n), p_user, repeat(chr(96 + (n % 26) + 1), 30) || lpad(n::text, 2, '0'), 'open', p_intake, p_reads, p_draft)
  returning id $$;
create or replace function pg_temp.status_of(n int) returns jsonb language sql as $$
  select public.pre_screening_proof_status((select token from public.pre_screenings where id = pg_temp.u(n))) $$;

insert into public.users (id, market) values (pg_temp.u(1), 'PH'), (pg_temp.u(2), 'PH'), (pg_temp.u(3), 'PH'), (pg_temp.u(4), 'ID'), (pg_temp.u(5), 'PH'), (pg_temp.u(6), 'PH'), (pg_temp.u(7), 'PH'), (pg_temp.u(8), 'PH')
  on conflict (id) do update set market = excluded.market;
update public.telegram_bot_settings set value = 'on' where key = 'statement_required';

-- 1. Seeded on.
select pg_temp.check('proof_required is seeded on', (select value from public.telegram_bot_settings where key = 'proof_required') = 'on');

-- 2. No proof at all → refused with bad_docs / proof / no_proof; the row stays open.
select pg_temp.ps(201, pg_temp.u(1));
select pg_temp.check('no proof: the send is refused (bad_docs|proof|no_proof)', pg_temp.send(pg_temp.u(201)) = 'bad_docs|proof|no_proof', pg_temp.send(pg_temp.u(201)));
select pg_temp.check('no proof: the pre-screening stays open', (select status from public.pre_screenings where id = pg_temp.u(201)) = 'open');
select pg_temp.check('no proof: status none, required', (select s->>'status' = 'none' and (s->>'required')::boolean from (select pg_temp.status_of(201) s) x));

-- 3. A wrong document (proof card read not readable / doc_type other) is not proof.
select pg_temp.ps(202, pg_temp.u(2), '{"proof": {"status": "unreadable", "readable": false, "doc_type": "other"}, "gcash": {"status": "unreadable", "readable": false, "statement": "none"}}');
select pg_temp.check('wrong document on the proof card: refused', pg_temp.send(pg_temp.u(202)) like 'bad_docs|proof|no_proof');
update public.pre_screenings set intake_reads = '{"proof": {"status": "read", "readable": true, "doc_type": "other"}}' where id = pg_temp.u(202);
select pg_temp.check('readable but doc_type other (a bill, a photo): refused', pg_temp.send(pg_temp.u(202)) like 'bad_docs|proof|no_proof');

-- 4. A readable proof card read → sent.
update public.pre_screenings set intake_reads = '{"proof": {"status": "read", "readable": true, "doc_type": "payslip"}}' where id = pg_temp.u(202);
select pg_temp.check('readable payslip on the proof card: sent', pg_temp.send(pg_temp.u(202)) = 'sent');

-- 5. The statement step's read (saved as the GCash read, statement true) → sent.
select pg_temp.ps(203, pg_temp.u(3), '{"gcash": {"status": "read", "readable": true, "doc_type": "gcash_history", "statement": true}}');
select pg_temp.check('readable GCash history (statement step): readable', pg_temp.status_of(203)->>'status' = 'readable');
select pg_temp.check('readable GCash history: sent', pg_temp.send(pg_temp.u(203)) = 'sent');

-- 6. A submitted statement with days covered → readable; a no_statement mark is not.
select pg_temp.ps(205, pg_temp.u(5));
insert into public.borrower_statements (user_id, context, pre_screening_id, status, submitted_at) values (pg_temp.u(5), 'registration', pg_temp.u(205), 'no_statement', now());
select pg_temp.check('a no_statement mark is not proof', pg_temp.status_of(205)->>'status' = 'none');
insert into public.borrower_statements (user_id, context, pre_screening_id, status, submitted_at, days_covered) values (pg_temp.u(5), 'registration', pg_temp.u(205), 'complete', now(), 29);
select pg_temp.check('a complete statement with 29 days: readable, sent', pg_temp.status_of(205)->>'status' = 'readable' and pg_temp.send(pg_temp.u(205)) = 'sent');

-- 7. Messenger photo intake: pending → checking (refused); done + resend → unreadable; done + payslip → readable.
select pg_temp.ps(206, pg_temp.u(6));
insert into public.income_documents (id, user_id, status, note) values (pg_temp.u(601), pg_temp.u(6), 'pending', 'Sent on Messenger');
select pg_temp.check('Messenger photo still being read: checking', pg_temp.status_of(206)->>'status' = 'checking');
select pg_temp.check('checking: the send is refused (no proof yet)', pg_temp.send(pg_temp.u(206)) like 'bad_docs|proof|no_proof');
update public.income_documents set status = 'done', doc_type = 'other', verdict = 'resend' where id = pg_temp.u(601);
select pg_temp.check('Messenger photo that is not proof: unreadable', pg_temp.status_of(206)->>'status' = 'unreadable');
update public.income_documents set status = 'failed', doc_type = null, verdict = null where id = pg_temp.u(601);
select pg_temp.check('Messenger photo the AI could not read: unreadable', pg_temp.status_of(206)->>'status' = 'unreadable');
insert into public.income_documents (id, user_id, status, note, doc_type, verdict) values (pg_temp.u(602), pg_temp.u(6), 'done', 'Sent on Messenger', 'gcash_history', 'needs_review');
select pg_temp.check('Messenger GCash history read: readable, sent', pg_temp.status_of(206)->>'status' = 'readable' and pg_temp.send(pg_temp.u(206)) = 'sent');
-- An old document from before this pre-screening does not count.
select pg_temp.ps(207, pg_temp.u(7));
insert into public.income_documents (user_id, status, doc_type, created_at) values (pg_temp.u(7), 'done', 'payslip', now() - interval '20 days');
select pg_temp.check('a document from weeks before the pre-screening does not count', pg_temp.status_of(207)->>'status' = 'none');

-- 8. Exempt: Not yet, Indonesia, no signed-in owner, the old proof stage, switches off.
select pg_temp.ps(208, pg_temp.u(8), '{}', '{"notyet": "1"}');
select pg_temp.check('"Not yet" ends kindly without proof: sent', pg_temp.send(pg_temp.u(208)) = 'sent');
select pg_temp.ps(204, pg_temp.u(4));
select pg_temp.check('Indonesia (exempt from the statement): sent, not required', (pg_temp.status_of(204)->>'required')::boolean = false and pg_temp.send(pg_temp.u(204)) = 'sent');
select pg_temp.ps(209, null);
select pg_temp.check('no signed-in owner: not gated', pg_temp.send(pg_temp.u(209)) = 'sent');
select pg_temp.ps(210, pg_temp.u(1), '{}', '{}', false);
select pg_temp.check('old proof stage (intake_flow false): not gated', pg_temp.send(pg_temp.u(210)) = 'sent');
update public.telegram_bot_settings set value = 'off' where key = 'proof_required';
select pg_temp.ps(211, pg_temp.u(1));
select pg_temp.check('proof_required off: sent without proof (today)', (pg_temp.status_of(211)->>'required')::boolean = false and pg_temp.send(pg_temp.u(211)) = 'sent');
update public.telegram_bot_settings set value = 'on' where key = 'proof_required';
update public.telegram_bot_settings set value = 'off' where key = 'statement_required';
select pg_temp.ps(212, pg_temp.u(1));
select pg_temp.check('statement_required off: sent without proof (today)', pg_temp.send(pg_temp.u(212)) = 'sent');
update public.telegram_bot_settings set value = 'on' where key = 'statement_required';

-- 9. Other status moves are not touched (grading: sent → graded).
update public.pre_screenings set status = 'graded' where id = pg_temp.u(202);
select pg_temp.check('sent → graded is not gated', (select status from public.pre_screenings where id = pg_temp.u(202)) = 'graded');

-- 10. Fail open: a broken check never stops a sign-up.
alter function app_private.intake_not_yet(jsonb) rename to intake_not_yet_kept;
create function app_private.intake_not_yet(p jsonb) returns boolean language plpgsql as $$ begin raise exception 'boom'; end $$;
select pg_temp.ps(213, pg_temp.u(1));
select pg_temp.check('the check itself fails: the send goes through (fail open)', pg_temp.send(pg_temp.u(213)) = 'sent');
drop function app_private.intake_not_yet(jsonb);
alter function app_private.intake_not_yet_kept(jsonb) rename to intake_not_yet;

-- 11. my_statement_state says proof_required; borrowers can ask the status by link, not the private parts.
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
set role authenticated;
select pg_temp.check('my_statement_state: proof_required true', (public.my_statement_state()->>'proof_required')::boolean);
reset role;
update public.telegram_bot_settings set value = 'off' where key = 'proof_required';
set role authenticated;
select pg_temp.check('my_statement_state: proof_required false when off', (public.my_statement_state()->>'proof_required')::boolean = false);
reset role;
update public.telegram_bot_settings set value = 'on' where key = 'proof_required';
select set_config('test.tok', (select token from public.pre_screenings where id = pg_temp.u(201)), false);
set role anon;
select pg_temp.check('anon can ask the status by link', public.pre_screening_proof_status(current_setting('test.tok'))->>'status' = 'none');
reset role;
select pg_temp.check('private parts are not callable by borrowers',
  not has_function_privilege('authenticated', 'app_private.prescreen_proof(public.pre_screenings)', 'execute')
  and not has_function_privilege('anon', 'app_private.proof_required_for(uuid)', 'execute')
  and has_function_privilege('anon', 'public.pre_screening_proof_status(text)', 'execute'));
select pg_temp.check('every new function is SECURITY DEFINER with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 4
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('app_private', 'proof_required_for'), ('app_private', 'prescreen_proof'), ('app_private', 'pre_screenings_proof_gate'), ('public', 'pre_screening_proof_status'))));

select * from results where not ok;
select format('%s/%s passed', count(*) filter (where ok), count(*)) as summary from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
alter role service_role bypassrls; -- as on Supabase
create schema if not exists app_private;
create schema if not exists auth;
grant usage on schema public, auth to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table if not exists public.users (id uuid primary key);
alter table public.users add column if not exists market text;
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz not null default now(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''), status text not null default 'open');
alter table public.pre_screenings add column if not exists intake_reads jsonb;
alter table public.pre_screenings add column if not exists intake_flow boolean not null default false;
alter table public.pre_screenings add column if not exists draft_intake jsonb;
create table if not exists public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'pending', note text,
  doc_type text, verdict text, created_at timestamptz not null default now());
create table if not exists public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, created_at timestamptz not null default now());
create table if not exists public.telegram_bot_settings (key text primary key, value text);
create table if not exists public.test_admins (id uuid primary key);
create or replace function app_private.is_id_exempt(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_admins a where a.id = auth.uid()) $$;
-- (the income questions' "Not yet" rule, 20261129200000; here: draft_intake.notyet = "1")
create or replace function app_private.intake_not_yet(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p->>'notyet', '') = '1' $$;
-- pre_screening_submit's status update, as SECURITY DEFINER like the real one.
create or replace function public.stub_submit(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update public.pre_screenings set status = 'sent' where id = p_id and status = 'open' $$;
revoke all on public.pre_screenings, public.telegram_bot_settings, public.loans, public.users, public.test_admins, public.income_documents from anon, authenticated;
\endif

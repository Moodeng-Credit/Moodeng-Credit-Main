-- Behaviour tests for 20261207170000_evidence_dashboard_cards, on ONE throwaway database: this file's stand-ins (the
-- \else block), then 20261207100000_evidence_switches_and_record, then 20261207170000 (twice: it must be safe to
-- re-run), then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
-- Dates are worked out from today (the last full month in Asia/Manila), so the file passes on any day.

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
-- Day n of the last full month in Manila, as 'YYYY-MM-DD'.
create or replace function pg_temp.lm(n int) returns text language sql stable as $$
  select to_char((date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month')::date + (n - 1), 'YYYY-MM-DD') $$;
-- Call as a signed-in person (null = anonymous visitor), through the authenticated role.
create or replace function pg_temp.cards(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_dashboard_cards();
  reset role;
  return r;
end $$;
create or replace function pg_temp.not_now(p_as uuid, p_card text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_dashboard_not_now(p_card);
  reset role;
  return r;
end $$;
create or replace function pg_temp.payslip(p_user uuid, p_start text, p_end text, p_extra jsonb default '{}') returns void language sql as $$
  insert into public.income_documents (user_id, status, doc_type, extracted)
  values (p_user, 'done', 'payslip', jsonb_build_object('readable', true, 'doc_type', 'payslip', 'period_start', p_start, 'period_end', p_end) || p_extra) $$;

-- Switch off (the default): nothing at all
select pg_temp.check('off: nothing', pg_temp.cards(pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('signed out: nothing', pg_temp.cards(null) = '{"on": false}'::jsonb);
select pg_temp.check('off: not now refused', (pg_temp.not_now(pg_temp.u(1), 'history') ->> 'reason') = 'off');
select pg_temp.check('off: no snooze row', not exists (select 1 from public.evidence_card_snoozes));

-- Test mode: only the listed person
select pg_temp.sw('evidence_dashboard', 'test');
select pg_temp.sw('evidence_dashboard_test_user_ids', pg_temp.u(1)::text);
select pg_temp.check('test: someone else gets nothing', pg_temp.cards(pg_temp.u(2)) = '{"on": false}'::jsonb);
select pg_temp.check('test: listed person on', (pg_temp.cards(pg_temp.u(1)) ->> 'on')::boolean);
select pg_temp.sw('evidence_dashboard', 'on');

-- A brand-new borrower: nothing on file
select pg_temp.check('new borrower: the exact shape', pg_temp.cards(pg_temp.u(1)) = jsonb_build_object(
  'on', true, 'month', left(pg_temp.lm(1), 7), 'pay_lands', null, 'sent_app', null, 'history', false, 'payslip', 'none',
  'bill', false, 'gscore', false, 'job', false, 'job_start', false, 'pay', false, 'hidden', '[]'::jsonb));
select pg_temp.check('month = the last full month in Manila',
  (pg_temp.cards(pg_temp.u(1)) ->> 'month') = to_char(date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month', 'YYYY-MM'));

-- Where pay lands, and the app of what they sent
insert into public.borrower_evidence (user_id, claim, key, value) values (pg_temp.u(1), 'pay_lands', 'pay_lands:where', '{"where": "maya"}');
select pg_temp.check('pay lands from their answer', (pg_temp.cards(pg_temp.u(1)) ->> 'pay_lands') = 'maya');

-- History: a short one is not a month; a 28+ day one is; the newest one names the app
insert into public.borrower_statements (user_id, status, source_app, days_covered, submitted_at)
values (pg_temp.u(1), 'partial', 'gcash', 12, now() - interval '3 days');
select pg_temp.check('a 12-day statement: app known, no month yet',
  (pg_temp.cards(pg_temp.u(1)) ->> 'sent_app') = 'gcash' and not (pg_temp.cards(pg_temp.u(1)) ->> 'history')::boolean);
insert into public.income_documents (user_id, status, doc_type, extracted, created_at)
values (pg_temp.u(1), 'done', 'bank_statement', jsonb_build_object('readable', true, 'period_start', pg_temp.lm(1), 'period_end', pg_temp.lm(28)), now() - interval '1 day');
select pg_temp.check('a 28-day bank statement: a month on file, newest app = bank',
  (pg_temp.cards(pg_temp.u(1)) ->> 'history')::boolean and (pg_temp.cards(pg_temp.u(1)) ->> 'sent_app') = 'bank');

-- "On file" is not "it fits": betting in a full statement still counts as a month on file
insert into public.borrower_statements (user_id, status, source_app, days_covered, bet_total_php)
values (pg_temp.u(5), 'complete', 'gcash', 30, 4500);
select pg_temp.check('betting in it: still a month on file (an off claim is not missing)',
  (pg_temp.cards(pg_temp.u(5)) ->> 'history')::boolean);
select pg_temp.check('never returns betting, scores or decisions',
  not (pg_temp.cards(pg_temp.u(5)) ?| array['bet_total_php', 'score', 'risk', 'decision', 'flags', 'verdict']));

-- Unreadable, declined or unfinished documents are not on file
insert into public.income_documents (user_id, status, doc_type, extracted) values
  (pg_temp.u(2), 'done', 'gcash_history', jsonb_build_object('readable', false, 'period_start', pg_temp.lm(1), 'period_end', pg_temp.lm(30))),
  (pg_temp.u(2), 'pending', 'gcash_history', jsonb_build_object('readable', true, 'period_start', pg_temp.lm(1), 'period_end', pg_temp.lm(30)));
insert into public.income_documents (user_id, status, doc_type, decision, extracted) values
  (pg_temp.u(2), 'done', 'maya_history', 'declined', jsonb_build_object('readable', true, 'period_start', pg_temp.lm(1), 'period_end', pg_temp.lm(30)));
select pg_temp.check('unreadable / pending / declined: no history', not (pg_temp.cards(pg_temp.u(2)) ->> 'history')::boolean
  and pg_temp.cards(pg_temp.u(2)) -> 'sent_app' = 'null'::jsonb);

-- The sign-up GCash read counts, but only for the file the answer still points at
update public.pre_screenings set intake_reads = '{"gcash": {"path": "t/intake-gcash-1.jpg", "status": "read", "readable": true, "period_days": 31, "history": {"span_days": 30, "lines": 40}}}'
 where id = '00000000-0000-0000-0000-00000000bb03';
select pg_temp.check('a stale sign-up read (another file on the answer) does not count', not (pg_temp.cards(pg_temp.u(3)) ->> 'history')::boolean);
update public.pre_screenings set intake = intake || '{"gcash": {"files": [{"path": "t/intake-gcash-1.jpg"}]}}'
 where id = '00000000-0000-0000-0000-00000000bb03';
select pg_temp.check('sign-up GCash read: a month on file, app gcash',
  (pg_temp.cards(pg_temp.u(3)) ->> 'history')::boolean and (pg_temp.cards(pg_temp.u(3)) ->> 'sent_app') = 'gcash');

-- The sign-up proof card, when it is itself a history (Send your GCash history for {month}), counts too
insert into public.pre_screenings (id, user_id, status, draft_intake, intake_reads) values
  ('00000000-0000-0000-0000-00000000bb11', pg_temp.u(11), 'open', '{"work": "job", "proof": {"files": [{"path": "t/intake-proof-1.pdf"}]}}',
   '{"proof": {"path": "t/intake-proof-1.pdf", "status": "read", "readable": true, "doc_type": "maya_history", "monthly_php": 18000, "period_days": 30}}'),
  ('00000000-0000-0000-0000-00000000bb12', pg_temp.u(12), 'open', '{"work": "job", "proof": {"files": [{"path": "t/intake-proof-2.jpg"}]}}',
   '{"proof": {"path": "t/intake-proof-2.jpg", "status": "read", "readable": true, "doc_type": "payslip", "monthly_php": 18000, "period_days": 30}}'),
  ('00000000-0000-0000-0000-00000000bb13', pg_temp.u(13), 'open', '{"work": "job", "proof": {"files": [{"path": "t/intake-proof-3.jpg"}]}}',
   '{"proof": {"path": "t/intake-proof-3.jpg", "status": "read", "readable": true, "doc_type": "gcash_history", "monthly_php": 0, "history": {"span_days": 31}}}');
select pg_temp.check('a month-long proof history at sign-up: on file, its app named, answers from the draft',
  (select (c ->> 'history')::boolean and c ->> 'sent_app' = 'maya' and (c ->> 'job')::boolean from pg_temp.cards(pg_temp.u(11)) c));
select pg_temp.check('a monthly payslip on the proof card is not a history', not (pg_temp.cards(pg_temp.u(12)) ->> 'history')::boolean);
select pg_temp.check('a proof with no money in found is not a history', not (pg_temp.cards(pg_temp.u(13)) ->> 'history')::boolean);

-- A statement without an app: a month on file, the app left unknown (the card then says GCash)
insert into public.borrower_statements (user_id, status, source_app, days_covered) values (pg_temp.u(14), 'complete', null, 30);
select pg_temp.check('statement with no app: history, app unknown',
  (select (c ->> 'history')::boolean and c -> 'sent_app' = 'null'::jsonb from pg_temp.cards(pg_temp.u(14)) c));

-- Payslips for the last full month
select pg_temp.payslip(pg_temp.u(2), pg_temp.lm(1), pg_temp.lm(15));
select pg_temp.check('one half-month payslip = half', (pg_temp.cards(pg_temp.u(2)) ->> 'payslip') = 'half');
select pg_temp.payslip(pg_temp.u(2), pg_temp.lm(1), pg_temp.lm(15));
select pg_temp.check('the same half sent twice is still half', (pg_temp.cards(pg_temp.u(2)) ->> 'payslip') = 'half');
select pg_temp.payslip(pg_temp.u(2), pg_temp.lm(16), pg_temp.lm(28));
select pg_temp.check('both halves = full', (pg_temp.cards(pg_temp.u(2)) ->> 'payslip') = 'full');
-- A payslip from two months ago is not this month
insert into public.income_documents (user_id, status, doc_type, extracted)
values (pg_temp.u(6), 'done', 'payslip', jsonb_build_object('readable', true,
  'period_start', to_char((pg_temp.lm(1)::date - interval '1 month')::date, 'YYYY-MM-DD'),
  'period_end', to_char((pg_temp.lm(1)::date - interval '1 month')::date + 14, 'YYYY-MM-DD')));
select pg_temp.check('an older month: none', (pg_temp.cards(pg_temp.u(6)) ->> 'payslip') = 'none');
-- One document listing two payslips (the reader's slips list)
select pg_temp.payslip(pg_temp.u(7), pg_temp.lm(16), pg_temp.lm(30), jsonb_build_object('slips', jsonb_build_array(
  jsonb_build_object('period_start', pg_temp.lm(1), 'period_end', pg_temp.lm(15)),
  jsonb_build_object('period_start', pg_temp.lm(16), 'period_end', pg_temp.lm(28)))));
select pg_temp.check('two slips in one document = full', (pg_temp.cards(pg_temp.u(7)) ->> 'payslip') = 'full');
-- A monthly payslip
select pg_temp.payslip(pg_temp.u(8), pg_temp.lm(1), pg_temp.lm(28));
select pg_temp.check('a monthly payslip = full', (pg_temp.cards(pg_temp.u(8)) ->> 'payslip') = 'full');
-- The reader's added-up month
insert into public.income_documents (user_id, status, doc_type, extracted, metrics)
values (pg_temp.u(9), 'done', 'payslip', jsonb_build_object('readable', true, 'period_start', pg_temp.lm(16), 'period_end', pg_temp.lm(28)),
        '{"pay_month": {"status": "full", "count": 2}}');
select pg_temp.check('the reader added up a whole month = full', (pg_temp.cards(pg_temp.u(9)) ->> 'payslip') = 'full');
-- A slips value that is not a list, or holds junk, never breaks the read
select pg_temp.payslip(pg_temp.u(10), pg_temp.lm(1), pg_temp.lm(15), '{"slips": {"period_end": "x"}}');
select pg_temp.payslip(pg_temp.u(10), pg_temp.lm(1), pg_temp.lm(15), '{"slips": ["junk", 3]}');
select pg_temp.check('slips not a list: the document period is used', (pg_temp.cards(pg_temp.u(10)) ->> 'payslip') = 'half');
-- A broken date never breaks the read
select pg_temp.payslip(pg_temp.u(10), '2026-02-30', 'soon');
select pg_temp.check('a broken date: still answers', (pg_temp.cards(pg_temp.u(10)) ->> 'payslip') = 'half');

-- Bill and GScore
update public.pre_screenings set intake_reads = intake_reads || '{"bill": {"path": "t/intake-bill-1.jpg", "status": "read", "readable": true}}',
       intake = intake || '{"bill": {"files": [{"path": "t/intake-bill-1.jpg"}]}}'
 where id = '00000000-0000-0000-0000-00000000bb03';
select pg_temp.check('a bill read at sign-up', (pg_temp.cards(pg_temp.u(3)) ->> 'bill')::boolean);
select pg_temp.check('no bill for someone else', not (pg_temp.cards(pg_temp.u(1)) ->> 'bill')::boolean);
insert into public.borrower_evidence (user_id, claim, key, value) values (pg_temp.u(3), 'debts', 'debts:gscore', '{"status": "read", "score": 712}');
insert into public.borrower_evidence (user_id, claim, key, value) values (pg_temp.u(1), 'debts', 'debts:gscore', '{"status": "cant", "shown_in_call_needed": true}');
select pg_temp.check('a read GScore is on file', (pg_temp.cards(pg_temp.u(3)) ->> 'gscore')::boolean);
select pg_temp.check('the GScore number is never returned', position('712' in pg_temp.cards(pg_temp.u(3))::text) = 0);
select pg_temp.check('"I can''t" is not a GScore on file', not (pg_temp.cards(pg_temp.u(1)) ->> 'gscore')::boolean);

-- The plain-words list
insert into public.borrower_evidence (user_id, claim, key, value) values (pg_temp.u(3), 'job_start', 'job_start:band', '{"band": "gt12"}');
select pg_temp.check('job, start and pay from their answers', (select (c ->> 'job')::boolean and (c ->> 'job_start')::boolean and (c ->> 'pay')::boolean
  from pg_temp.cards(pg_temp.u(3)) c));
select pg_temp.check('a payslip alone: job and pay shown', (select (c ->> 'job')::boolean and (c ->> 'pay')::boolean and not (c ->> 'job_start')::boolean
  from pg_temp.cards(pg_temp.u(8)) c));

-- Not now: 7 days, per card, a fixed list
select pg_temp.check('not now saved', (pg_temp.not_now(pg_temp.u(1), 'history') ->> 'ok')::boolean);
select pg_temp.check('hidden lists it', pg_temp.cards(pg_temp.u(1)) -> 'hidden' = '["history"]'::jsonb);
select pg_temp.check('about 7 days', (select until between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute'
  from public.evidence_card_snoozes where user_id = pg_temp.u(1) and card = 'history'));
select pg_temp.check('again: one row', (pg_temp.not_now(pg_temp.u(1), 'history') ->> 'ok')::boolean
  and (select count(*) from public.evidence_card_snoozes where user_id = pg_temp.u(1)) = 1);
select pg_temp.check('unknown card refused', (pg_temp.not_now(pg_temp.u(1), 'selfie') ->> 'reason') = 'bad_card');
select pg_temp.check('null card refused', (pg_temp.not_now(pg_temp.u(1), null) ->> 'reason') = 'bad_card');
select pg_temp.check('signed out refused', (pg_temp.not_now(null, 'bill') ->> 'reason') = 'signed_out');
update public.evidence_card_snoozes set until = now() - interval '1 minute' where user_id = pg_temp.u(1);
select pg_temp.check('after 7 days it is back', pg_temp.cards(pg_temp.u(1)) -> 'hidden' = '[]'::jsonb);
select pg_temp.check('someone else''s not now is not mine', pg_temp.cards(pg_temp.u(2)) -> 'hidden' = '[]'::jsonb);

-- Indonesia track: nothing new
select pg_temp.check('Indonesia track: nothing', pg_temp.cards(pg_temp.u(4)) = '{"on": false}'::jsonb);
select pg_temp.check('Indonesia track: not now refused', (pg_temp.not_now(pg_temp.u(4), 'bill') ->> 'reason') = 'off');

-- Grants
select pg_temp.check('anon cannot read', not has_function_privilege('anon', 'public.evidence_dashboard_cards()', 'execute'));
select pg_temp.check('anon cannot snooze', not has_function_privilege('anon', 'public.evidence_dashboard_not_now(text)', 'execute'));
select pg_temp.check('authenticated can read', has_function_privilege('authenticated', 'public.evidence_dashboard_cards()', 'execute'));
select pg_temp.check('authenticated can snooze', has_function_privilege('authenticated', 'public.evidence_dashboard_not_now(text)', 'execute'));
select pg_temp.check('date helper hidden', not has_function_privilege('authenticated', 'app_private.evidence_try_date(text)', 'execute'));
select pg_temp.check('read helpers hidden', not has_function_privilege('authenticated', 'app_private.evidence_intake_read(jsonb, jsonb, text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.evidence_read_days(jsonb)', 'execute'));
select pg_temp.check('borrowers cannot read the snooze table', not has_table_privilege('authenticated', 'public.evidence_card_snoozes', 'select'));
select pg_temp.check('borrowers cannot write the snooze table', not has_table_privilege('authenticated', 'public.evidence_card_snoozes', 'insert'));
select pg_temp.check('evidence record untouched by not now', not exists (select 1 from public.borrower_evidence where key like '%snooze%' or key like '%not_now%'));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table, the
-- users table (with market), and the columns used here of pre_screenings, income_documents and borrower_statements.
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
insert into public.users (id, market)
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, case when n = 4 then 'ID' end from generate_series(1, 14) n;
create table public.pre_screenings (
  id uuid primary key, user_id uuid, status text not null default 'open', created_at timestamptz not null default now(),
  intake_flow boolean not null default true, intake jsonb, draft_intake jsonb not null default '{}'::jsonb, intake_reads jsonb);
revoke all on public.pre_screenings from anon, authenticated;
insert into public.pre_screenings (id, user_id, status, intake) values
  ('00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-000000000003', 'approved', '{"work": "job", "band": "b15_25"}');
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'pending',
  doc_type text, decision text, extracted jsonb, metrics jsonb, score integer, risk text, created_at timestamptz not null default now());
revoke all on public.income_documents from anon, authenticated;
create table public.borrower_statements (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'open', source_app text,
  days_covered smallint, bet_total_php integer not null default 0, submitted_at timestamptz, created_at timestamptz not null default now());
revoke all on public.borrower_statements from anon, authenticated;
\endif

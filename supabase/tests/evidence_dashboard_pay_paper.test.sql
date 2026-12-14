-- Behaviour tests for 20261214020000_evidence_dashboard_pay_paper, on ONE throwaway database: this file's stand-ins (the
-- \else block), then 20261207100000_evidence_switches_and_record, 20261207170000_evidence_dashboard_cards,
-- 20261207183000_evidence_dashboard_send, then 20261214020000 (twice: it must be safe to re-run), then this file with
-- -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
-- (evidence_dashboard_cards.test.sql and evidence_dashboard_send.test.sql still cover the rest; run on top of this
-- migration their only change is the new pay_paper key in each "exact shape" check.)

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
create or replace function pg_temp.doc(p_user uuid, p_type text, p_metrics jsonb default null, p_decision text default null,
                                       p_readable boolean default true, p_status text default 'done') returns void language sql as $$
  insert into public.income_documents (user_id, status, doc_type, decision, extracted, metrics)
  values (p_user, p_status, p_type, p_decision, jsonb_build_object('readable', p_readable, 'doc_type', p_type,
          'period_start', '2026-01-01', 'period_end', '2026-01-30'), p_metrics) $$;
create or replace function pg_temp.pp(p_as uuid) returns boolean language sql as $$
  select (pg_temp.cards(p_as) -> 'pay_paper') = 'true'::jsonb $$;

-- Switch off: nothing, as before
select pg_temp.check('off: nothing', pg_temp.cards(pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('off: not now refused', (pg_temp.not_now(pg_temp.u(1), 'pay_paper') ->> 'reason') = 'off');
select pg_temp.sw('evidence_dashboard', 'on');

-- The shape: one new key, the rest as 20261207183000
select pg_temp.check('new borrower: the exact shape (pay_paper added)', pg_temp.cards(pg_temp.u(1)) = jsonb_build_object(
  'on', true, 'month', to_char(date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month', 'YYYY-MM'),
  'pay_lands', null, 'sent_app', null, 'history', false, 'payslip', 'none', 'pay_paper', false,
  'bill', false, 'gscore', false, 'gscore_call', false, 'job', false, 'job_start', false, 'pay', false, 'hidden', '[]'::jsonb));

-- A history alone is not a pay paper (the borrower this was built for: one bank statement, nothing else)
select pg_temp.doc(pg_temp.u(2), 'bank_statement');
select pg_temp.check('bank statement only: history on file', (pg_temp.cards(pg_temp.u(2)) ->> 'history')::boolean);
select pg_temp.check('bank statement only: no pay paper', not pg_temp.pp(pg_temp.u(2)));
select pg_temp.doc(pg_temp.u(2), 'gcash_history');
select pg_temp.doc(pg_temp.u(2), 'other');
select pg_temp.check('more histories and an "other": still no pay paper', not pg_temp.pp(pg_temp.u(2)));

-- Each kind that says the pay
select pg_temp.doc(pg_temp.u(3), 'payslip');
select pg_temp.check('an old payslip (not last month): a pay paper, though payslip = none',
  pg_temp.pp(pg_temp.u(3)) and (pg_temp.cards(pg_temp.u(3)) ->> 'payslip') = 'none');
select pg_temp.doc(pg_temp.u(5), 'gig_earnings');
select pg_temp.doc(pg_temp.u(6), 'seller_payout');
select pg_temp.doc(pg_temp.u(7), 'freelance_earnings');
select pg_temp.doc(pg_temp.u(8), 'business_permit');
select pg_temp.doc(pg_temp.u(9), 'sss_contributions');
select pg_temp.check('platform earnings, seller payout, freelance earnings, permit, SSS: each a pay paper',
  pg_temp.pp(pg_temp.u(5)) and pg_temp.pp(pg_temp.u(6)) and pg_temp.pp(pg_temp.u(7)) and pg_temp.pp(pg_temp.u(8)) and pg_temp.pp(pg_temp.u(9)));

-- Not on file: declined, unreadable, not read yet
select pg_temp.doc(pg_temp.u(10), 'payslip', null, 'declined');
select pg_temp.doc(pg_temp.u(10), 'payslip', null, null, false);
select pg_temp.doc(pg_temp.u(10), 'payslip', null, null, true, 'pending');
select pg_temp.check('declined, unreadable or unread payslips: no pay paper', not pg_temp.pp(pg_temp.u(10)));

-- A pay paper found inside a history send (metrics.pay_papers): only a usable one
select pg_temp.doc(pg_temp.u(11), 'gcash_history',
  '{"pay_papers": [{"kind": "coe", "agreed": true, "name_matches": true, "amount": 18000, "per": "month", "currency": "PHP"}]}');
select pg_temp.check('a usable COE inside a history send: a pay paper', pg_temp.pp(pg_temp.u(11)));
select pg_temp.doc(pg_temp.u(12), 'gcash_history', '{"pay_papers": [
  {"kind": "coe", "agreed": false, "name_matches": true, "amount": 18000, "per": "month", "currency": "PHP"},
  {"kind": "contract", "agreed": true, "name_matches": false, "amount": 18000, "per": "month", "currency": "PHP"},
  {"kind": "salary_notice", "agreed": true, "name_matches": true, "amount": null, "per": "month", "currency": "PHP"},
  {"kind": "payslip", "agreed": true, "name_matches": true, "amount": 0, "per": "month", "currency": "PHP"},
  {"kind": "coe", "agreed": true, "name_matches": true, "amount": 18000, "per": null, "currency": "PHP"},
  {"kind": "receipt", "agreed": true, "name_matches": true, "amount": 18000, "per": "month", "currency": "PHP"}]}');
select pg_temp.check('reads disagree / not theirs / no figure / no period / not a pay paper kind: no pay paper', not pg_temp.pp(pg_temp.u(12)));
select pg_temp.doc(pg_temp.u(13), 'gcash_history', '{"pay_papers": "none"}');
select pg_temp.check('a malformed pay_papers value: no pay paper, still on', (pg_temp.cards(pg_temp.u(13)) ->> 'on')::boolean and not pg_temp.pp(pg_temp.u(13)));

-- A pay paper sent ALONE (a COE by itself: incomeDocs.ts paperAlonePatch saves doc_type other, readable true, the paper
-- in metrics.pay_papers). A row bounced as "not proof" (saved not readable) is still not on file.
select pg_temp.doc(pg_temp.u(15), 'other',
  '{"income_in": null, "monthly_in": 0, "pay_papers": [{"kind": "coe", "agreed": true, "name_matches": true, "amount": 18000, "per": "month", "currency": "PHP"}]}');
select pg_temp.check('a usable COE sent alone: a pay paper', pg_temp.pp(pg_temp.u(15)));
select pg_temp.check('a COE sent alone is not a history and not a payslip for the month',
  (pg_temp.cards(pg_temp.u(15)) ->> 'history') = 'false' and (pg_temp.cards(pg_temp.u(15)) ->> 'payslip') = 'none');
select pg_temp.doc(pg_temp.u(16), 'other',
  '{"pay_papers": [{"kind": "coe", "agreed": true, "name_matches": true, "amount": 18000, "per": "month", "currency": "PHP"}]}', null, false);
select pg_temp.doc(pg_temp.u(16), 'other', '{"pay_papers": [{"kind": "coe", "agreed": false, "name_matches": true, "amount": 18000, "per": "month", "currency": "PHP"}]}');
select pg_temp.doc(pg_temp.u(16), 'other');
select pg_temp.check('"other" bounced as not readable, with a paper that is not usable, or with none: no pay paper', not pg_temp.pp(pg_temp.u(16)));

-- The sign-up proof card read as a payslip
insert into public.pre_screenings (id, user_id, status, draft_intake, intake_reads) values
  ('00000000-0000-0000-0000-00000000cc14', pg_temp.u(14), 'open', '{"work": "job", "proof": {"files": [{"path": "t/intake-proof-1.jpg"}]}}',
   '{"proof": {"path": "t/intake-proof-1.jpg", "status": "read", "readable": true, "doc_type": "payslip", "monthly_php": 18000, "period_days": 30}}'),
  ('00000000-0000-0000-0000-00000000cc01', pg_temp.u(1), 'open', '{"work": "job", "proof": {"files": [{"path": "t/intake-proof-2.jpg"}]}}',
   '{"proof": {"path": "t/intake-proof-2.jpg", "status": "read", "readable": true, "doc_type": "gcash_history", "monthly_php": 18000, "period_days": 30}}');
select pg_temp.check('sign-up proof read as a payslip: a pay paper', pg_temp.pp(pg_temp.u(14)));
select pg_temp.check('sign-up proof read as a history: not a pay paper', not pg_temp.pp(pg_temp.u(1)));

-- Someone else's paper is not mine; Indonesia sees nothing
select pg_temp.check('someone else''s payslip is not mine', not pg_temp.pp(pg_temp.u(2)));
select pg_temp.doc(pg_temp.u(4), 'payslip');
select pg_temp.check('Indonesia track: nothing', pg_temp.cards(pg_temp.u(4)) = '{"on": false}'::jsonb);

-- "Not now" takes the new card (and still the old ones, and still refuses anything else)
select pg_temp.check('not now: pay_paper ok', (pg_temp.not_now(pg_temp.u(2), 'pay_paper') ->> 'ok')::boolean);
select pg_temp.check('hidden lists it', pg_temp.cards(pg_temp.u(2)) -> 'hidden' = '["pay_paper"]'::jsonb);
select pg_temp.check('not now: bill still ok', (pg_temp.not_now(pg_temp.u(2), 'bill') ->> 'ok')::boolean);
select pg_temp.check('not now: an unknown card refused', (pg_temp.not_now(pg_temp.u(2), 'selfie') ->> 'reason') = 'bad_card');
select pg_temp.check('signed out: refused', (pg_temp.not_now(null, 'pay_paper') ->> 'reason') = 'signed_out');
select pg_temp.check('the phone cannot read or write snoozes itself',
  not has_table_privilege('authenticated', 'public.evidence_card_snoozes', 'select')
  and not has_table_privilege('authenticated', 'public.evidence_card_snoozes', 'insert'));
select pg_temp.check('anon cannot call either function',
  not has_function_privilege('anon', 'public.evidence_dashboard_cards()', 'execute')
  and not has_function_privilege('anon', 'public.evidence_dashboard_not_now(text)', 'execute'));

select name, detail from results where not ok;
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
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, case when n = 4 then 'ID' end from generate_series(1, 16) n;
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

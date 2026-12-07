-- Behaviour tests for 20261207190000_evidence_followups_unsure ("Not sure" on the sender, cash-in and deduction
-- questions), on ONE throwaway database: this file's stand-ins (the \else block), then
-- 20261207100000_evidence_switches_and_record, 20261207120000_evidence_signup_save, 20261207150000_evidence_followups,
-- then 20261207190000 (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line
-- "N/N passed". Everyone here is made up.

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
create or replace function pg_temp.answer(p_as uuid, p_ask text, p_option text, p_text text default null, p_amount int default null)
returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_signup_answer(p_ask, p_option, p_text, p_amount);
  reset role;
  return r;
end $$;
create or replace function pg_temp.row_of(p_user uuid, p_key text) returns public.borrower_evidence language sql as $$
  select * from public.borrower_evidence where user_id = p_user and key = p_key $$;
create or replace function pg_temp.reason(p jsonb) returns text language sql as $$ select p ->> 'reason' $$;
create or replace function pg_temp.ok(p jsonb) returns boolean language sql as $$ select coalesce((p ->> 'ok')::boolean, false) $$;

-- Switch off: "Not sure" is refused like everything else
select pg_temp.check('off: refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'unsure')) = 'off');
select pg_temp.check('off: no row', not exists (select 1 from public.borrower_evidence));
select pg_temp.sw('evidence_signup', 'on');

-- "Not sure" on each of the three questions: saved with the read's own facts, under the same claim as before
select pg_temp.check('sender: not sure saved', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'unsure')));
select pg_temp.check('sender: not sure keeps the read''s facts, claim pay',
  (select r.claim = 'pay' and r.source = 'signup'
     and r.value = '{"ask": "proof:s0", "card": "proof", "kind": "sender", "option": "unsure", "php": 8400, "date": "2026-11-15",
                     "label": "Juan Dela Cruz", "path": "t/intake-proof-1.jpg"}'::jsonb
   from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r));
select pg_temp.check('cash in: not sure saved under pay', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'proof:c0', 'unsure'))
  and (select r.claim = 'pay' and r.value ->> 'option' = 'unsure' and r.value ->> 'date' = '2026-11-20'
       from pg_temp.row_of(pg_temp.u(1), 'income:cash_in:proof:0') r));
select pg_temp.check('deduction: not sure saved under debts with its label', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'proof:d0', 'unsure'))
  and (select r.claim = 'debts' and r.value ->> 'option' = 'unsure' and r.value ->> 'label' = 'SSS Loan'
       from pg_temp.row_of(pg_temp.u(1), 'debts:deduction:proof:0') r));
select pg_temp.check('lump: not sure still saved', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'extra:lump', 'unsure')));

-- No words and no amount with "Not sure"
select pg_temp.check('sender: words with not sure refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'unsure', 'my tita')) = 'bad_text');
select pg_temp.check('cash in: an amount with not sure refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:c0', 'unsure', null, 3000)) = 'bad_amount');
select pg_temp.check('deduction: an amount with not sure refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:d0', 'unsure', null, 1800)) = 'bad_amount');
select pg_temp.check('lump: an amount with not sure still refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'extra:lump', 'unsure', null, 900)) = 'bad_amount');
select pg_temp.check('a refused answer leaves the saved one', (select r.value ->> 'option' from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r) = 'unsure');

-- Only the existing id: no new spelling, no option of another question
select pg_temp.check('"not_sure" refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'not_sure')) = 'bad_option');
select pg_temp.check('"Not sure" (a label) refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:c0', 'Not sure')) = 'bad_option');

-- Everything the function took before, it takes the same way
select pg_temp.check('sender: employer still saved', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'employer'))
  and (select r.value ->> 'option' from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r) = 'employer');
select pg_temp.check('sender: "Something else" still keeps their words', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'other', 'My ninang'))
  and (select r.value ->> 'text' from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r) = 'My ninang');
select pg_temp.check('cash in: lent still moves it to debts', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'proof:c0', 'lent'))
  and (select r.claim from pg_temp.row_of(pg_temp.u(1), 'income:cash_in:proof:0') r) = 'debts');
select pg_temp.check('deduction: "Something else" still refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:d0', 'other', 'gone')) = 'bad_option');
select pg_temp.check('lump: a loan with its amount still saved', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'extra:lump', 'loan', null, 1500))
  and (select (r.value ->> 'each_payday')::int from pg_temp.row_of(pg_temp.u(1), 'debts:deduction_lump:extra') r) = 1500);
select pg_temp.check('an ask not on the read still refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s1', 'unsure')) = 'unknown_ask');
select pg_temp.check('Indonesia track still refused', pg_temp.reason(pg_temp.answer(pg_temp.u(4), 'proof:s0', 'unsure')) = 'off');

-- The GCash history sent at the statement step: answered like the GCash card's (same ask ids); a new history read
-- saved through intake_save_read clears those answers and nothing else
select pg_temp.check('statement history: not sure about a sender saved', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'gcash:s0', 'unsure'))
  and (select r.value ->> 'label' = 'Rosa Lim' and (r.value ->> 'php')::numeric = 6500 and r.value ->> 'path' = 't/intake-gcash-1.png'
       from pg_temp.row_of(pg_temp.u(1), 'income:sender:gcash:0') r));
select pg_temp.check('statement history: cash in saved', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'gcash:c0', 'savings')));
select pg_temp.check('statement history sent again: saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'gcash',
  '{"path": "t/intake-gcash-7.png", "status": "read", "readable": true, "statement": true, "asks": {"employer": null, "list": [
     {"id": "gcash:s0", "kind": "sender", "php": 9100, "date": "2026-12-01", "text": "Ben Torres"}]}}'));
select pg_temp.check('statement history sent again: its old answers are gone',
  not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(1) and key like any (array['income:sender:gcash:%', 'income:cash_in:gcash:%'])));
select pg_temp.check('statement history sent again: the proof''s answers stay',
  (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key like '%:proof:%') = 3);
select pg_temp.check('statement history sent again: the new ask has the new facts', pg_temp.ok(pg_temp.answer(pg_temp.u(1), 'gcash:s0', 'unsure'))
  and (select r.value ->> 'label' = 'Ben Torres' and (r.value ->> 'php')::numeric = 9100 from pg_temp.row_of(pg_temp.u(1), 'income:sender:gcash:0') r));
select pg_temp.check('statement history sent again: the old cash-in ask is gone', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'gcash:c0', 'unsure')) = 'unknown_ask');

-- Grants as before
select pg_temp.check('anon cannot answer', not has_function_privilege('anon', 'public.evidence_signup_answer(text, text, text, integer)', 'execute'));
select pg_temp.check('authenticated can answer', has_function_privilege('authenticated', 'public.evidence_signup_answer(text, text, text, integer)', 'execute'));
select pg_temp.check('still security definer with an empty search_path',
  (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.evidence_signup_answer(text, text, text, integer)'::regprocedure));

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
-- Maria Santos (u1): a payslip proof with a sender, a cash in and a loan deduction; her 30-day GCash history sent at
-- the statement step (statement: true) with a sender and a cash in; the other account's payslip with one lump.
insert into public.pre_screenings (id, user_id, status, created_at, intake_flow, intake_reads) values
  ('00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '1 hour', true,
   '{"proof": {"path": "t/intake-proof-1.jpg", "status": "read", "readable": true, "asks": {"employer": "ACME Trading", "list": [
       {"id": "proof:s0", "kind": "sender", "php": 8400, "date": "2026-11-15", "text": "Juan Dela Cruz"},
       {"id": "proof:c0", "kind": "cash_in", "php": 5000, "date": "2026-11-20", "text": null},
       {"id": "proof:d0", "kind": "deduct", "php": 1800, "date": null, "text": "SSS Loan"}]}},
     "gcash": {"path": "t/intake-gcash-1.png", "status": "read", "readable": true, "statement": true, "asks": {"employer": null, "list": [
       {"id": "gcash:s0", "kind": "sender", "php": 6500, "date": "2026-11-28", "text": "Rosa Lim"},
       {"id": "gcash:c0", "kind": "cash_in", "php": 3000, "date": "2026-11-09", "text": null}]}},
     "extra": {"path": "t/intake-extra-1.jpg", "status": "read", "readable": true, "asks": {"employer": null, "list": [
       {"id": "extra:lump", "kind": "lump", "php": 4000, "date": null, "text": null}]}}}');
\endif

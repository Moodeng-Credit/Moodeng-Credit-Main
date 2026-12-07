-- Behaviour tests for 20261207150000_evidence_followups, on ONE throwaway database: this file's stand-ins (the \else
-- block), then 20261207100000_evidence_switches_and_record, 20261207120000_evidence_signup_save, then 20261207150000
-- (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line "N/N passed".
-- Everyone here is made up.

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
-- Answer as a signed-in person (null = anonymous visitor), through the authenticated role.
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
create or replace function pg_temp.reason(p jsonb) returns text language sql as $$ select p ->> 'reason' $$;

-- Switch off (the default): nothing is written
select pg_temp.check('off: refused', pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family') = '{"ok": false, "reason": "off"}'::jsonb);
select pg_temp.check('off: no row', not exists (select 1 from public.borrower_evidence));
select pg_temp.check('signed out: refused', pg_temp.reason(pg_temp.answer(null, 'proof:s0', 'family')) = 'signed_out');

select pg_temp.sw('evidence_signup', 'on');

-- F-SENDER: the facts come from the saved read
select pg_temp.check('sender: saved', (pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family') ->> 'ok')::boolean);
select pg_temp.check('sender: key, claim, source and the read''s facts',
  (select r.claim = 'pay' and r.source = 'signup' and r.pre_screening_id = '00000000-0000-0000-0000-00000000aa02'::uuid
     and r.value = '{"ask": "proof:s0", "card": "proof", "kind": "sender", "option": "family", "php": 8400, "date": "2026-11-15",
                     "label": "Juan Dela Cruz", "path": "t/intake-proof-1.jpg"}'::jsonb
   from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r));
select pg_temp.check('sender: answered again = one row, the new answer',
  (pg_temp.answer(pg_temp.u(1), 'proof:s0', 'employer') ->> 'ok')::boolean
  and (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key = 'income:sender:proof:0') = 1
  and (select r.value ->> 'option' from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r) = 'employer');
select pg_temp.check('sender: "Something else" keeps their words',
  (pg_temp.answer(pg_temp.u(1), 'proof:s0', 'other', '  My cousin''s sari-sari store  ') ->> 'ok')::boolean
  and (select r.value ->> 'text' from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r) = 'My cousin''s sari-sari store');
select pg_temp.check('sender: "Something else" with no words refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'other', '   ')) = 'bad_text');
select pg_temp.check('sender: "Something else" over 80 characters refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'other', repeat('a', 81))) = 'bad_text');
select pg_temp.check('sender: 80 characters taken', (pg_temp.answer(pg_temp.u(1), 'proof:s0', 'other', repeat('a', 80)) ->> 'ok')::boolean);
select pg_temp.check('sender: words with a tap answer refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family', 'extra words')) = 'bad_text');
select pg_temp.check('sender: an option of another question refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'lent')) = 'bad_option');
select pg_temp.check('sender: no option refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', null)) = 'bad_option');
select pg_temp.check('sender: an amount refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family', null, 8400)) = 'bad_amount');

-- Asks that are not on THEIR saved read
select pg_temp.check('an ask id not on the read refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s1', 'family')) = 'unknown_ask');
select pg_temp.check('a made-up ask id refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:x9', 'family')) = 'unknown_ask');
select pg_temp.check('another card''s id refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'bill:s0', 'family')) = 'unknown_ask');
select pg_temp.check('a card with no asks refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'gcash:s0', 'family')) = 'unknown_ask');
select pg_temp.check('an ask whose kind does not match its id refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s2', 'family')) = 'unknown_ask');
select pg_temp.check('someone else''s ask refused', pg_temp.reason(pg_temp.answer(pg_temp.u(2), 'proof:s0', 'family')) = 'unknown_ask'
  and not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(2)));
select pg_temp.check('an old (sent) pre-screening''s asks are not used', pg_temp.reason(pg_temp.answer(pg_temp.u(5), 'proof:s0', 'family')) = 'unknown_ask');
select pg_temp.check('the sender facts are still the read''s',
  (select r.value ->> 'php' = '8400' and r.value ->> 'label' = 'Juan Dela Cruz' from pg_temp.row_of(pg_temp.u(1), 'income:sender:proof:0') r));

-- F-CASHIN: "Someone lent it to me" goes to the debts claim
select pg_temp.check('cash in: savings under pay', (pg_temp.answer(pg_temp.u(1), 'proof:c0', 'savings') ->> 'ok')::boolean
  and (select r.claim = 'pay' and r.value ->> 'date' = '2026-11-20' and r.value -> 'label' = 'null'::jsonb
       from pg_temp.row_of(pg_temp.u(1), 'income:cash_in:proof:0') r));
select pg_temp.check('cash in: lent moves it to debts', (pg_temp.answer(pg_temp.u(1), 'proof:c0', 'lent') ->> 'ok')::boolean
  and (select r.claim from pg_temp.row_of(pg_temp.u(1), 'income:cash_in:proof:0') r) = 'debts');
select pg_temp.check('cash in: a sender answer refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:c0', 'employer')) = 'bad_option');

-- F-DEDUCT
select pg_temp.check('deduction: saved under debts with its label', (pg_temp.answer(pg_temp.u(1), 'proof:d0', 'ongoing') ->> 'ok')::boolean
  and (select r.claim = 'debts' and r.value ->> 'label' = 'SSS Loan' and (r.value ->> 'php')::numeric = 1800
       from pg_temp.row_of(pg_temp.u(1), 'debts:deduction:proof:0') r));
select pg_temp.check('deduction: no "Something else"', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:d0', 'other', 'gone')) = 'bad_option');

-- F-DEDUCT-LUMP (on the other account's read)
select pg_temp.check('lump: a loan with its amount each payday', (pg_temp.answer(pg_temp.u(1), 'extra:lump', 'loan', null, 1500) ->> 'ok')::boolean
  and (select r.claim = 'debts' and (r.value ->> 'each_payday')::int = 1500 and (r.value ->> 'php')::numeric = 4000
       from pg_temp.row_of(pg_temp.u(1), 'debts:deduction_lump:extra') r));
select pg_temp.check('lump: a loan, amount not known', (pg_temp.answer(pg_temp.u(1), 'extra:lump', 'advance') ->> 'ok')::boolean
  and (select not (r.value ? 'each_payday') from pg_temp.row_of(pg_temp.u(1), 'debts:deduction_lump:extra') r));
select pg_temp.check('lump: an amount with "Tax, SSS" refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'extra:lump', 'tax', null, 1500)) = 'bad_amount');
select pg_temp.check('lump: a zero amount refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'extra:lump', 'loan', null, 0)) = 'bad_amount');
select pg_temp.check('lump: too big refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'extra:lump', 'loan', null, 10000000)) = 'bad_amount');
select pg_temp.check('lump: not sure saved', (pg_temp.answer(pg_temp.u(1), 'extra:lump', 'unsure') ->> 'ok')::boolean);

-- Test mode and the Indonesia track
select pg_temp.sw('evidence_signup', 'test');
select pg_temp.sw('evidence_signup_test_user_ids', pg_temp.u(3)::text);
select pg_temp.check('test mode: not listed refused', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family')) = 'off');
select pg_temp.sw('evidence_signup', 'on');
select pg_temp.check('Indonesia track refused', pg_temp.reason(pg_temp.answer(pg_temp.u(4), 'proof:s0', 'family')) = 'off'
  and not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(4)));

-- The paper start date: written by the server only
select pg_temp.check('a borrower cannot write job_start:paper', pg_temp.reason(pg_temp.save(pg_temp.u(1), 'job_start:paper', '{"date": "2020-01-01"}')) = 'bad_value'
  and not exists (select 1 from public.borrower_evidence where key = 'job_start:paper'));
insert into public.borrower_evidence (user_id, claim, key, value, source) values
  (pg_temp.u(1), 'job_start', 'job_start:paper', '{"date": "2025-02-01", "months": 22, "card": "proof", "path": "t/intake-proof-1.jpg"}', 'system'),
  (pg_temp.u(3), 'job_start', 'job_start:paper', '{"date": "2024-06-01", "months": 30, "card": "extra", "path": "t/intake-extra-1.jpg"}', 'system');
select pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family');
select pg_temp.answer(pg_temp.u(1), 'proof:c0', 'savings');
select pg_temp.answer(pg_temp.u(1), 'proof:d0', 'ongoing');
select pg_temp.answer(pg_temp.u(1), 'extra:lump', 'loan', null, 900);
select pg_temp.save(pg_temp.u(1), 'pay_lands:where', '{"where": "gcash"}');

-- A card read again clears that card's answers (and its paper date), nothing else
select pg_temp.check('a bill read: saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'bill', '{"path": "t/intake-bill-1.jpg"}'));
select pg_temp.check('a bill read clears nothing', (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1)) = 6);
select pg_temp.check('proof read again: saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'proof', '{"path": "t/intake-proof-2.jpg", "readable": true}'));
select pg_temp.check('proof read again: its follow-up answers are gone',
  not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(1) and key like any (array['income:%:proof:%', 'debts:deduction:proof:%', 'debts:deduction_lump:proof'])));
select pg_temp.check('proof read again: its paper date is gone', pg_temp.row_of(pg_temp.u(1), 'job_start:paper') is null
  and (select count(*) from public.borrower_evidence where key = 'job_start:paper' and user_id = pg_temp.u(1)) = 0);
select pg_temp.check('proof read again: the other account''s answer and the other answers stay',
  pg_temp.row_of(pg_temp.u(1), 'debts:deduction_lump:extra') is not null
  and (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key = 'debts:deduction_lump:extra') = 1
  and (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key = 'pay_lands:where') = 1);
select pg_temp.check('someone else''s paper date stays', (select count(*) from public.borrower_evidence where user_id = pg_temp.u(3) and key = 'job_start:paper') = 1);
select pg_temp.check('the new read has no asks: the old ask is refused now', pg_temp.reason(pg_temp.answer(pg_temp.u(1), 'proof:s0', 'family')) = 'unknown_ask');
select pg_temp.check('a failed read: saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'extra', '{"path": "t/intake-extra-2.jpg", "status": "failed"}'));
select pg_temp.check('a failed read clears too', not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(1) and key = 'debts:deduction_lump:extra'));
select pg_temp.check('a pre-screening with no user: saved', public.intake_save_read('00000000-0000-0000-0000-00000000aa09', 'proof', '{"path": "t/intake-proof-9.jpg"}'));
select pg_temp.check('a pre-screening with no user: nothing cleared', (select count(*) from public.borrower_evidence) = 2);
select pg_temp.check('not an intake pre-screening: not saved', not public.intake_save_read('00000000-0000-0000-0000-00000000aa08', 'proof', '{"path": "x"}'));
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'selfie', '{}');
  perform pg_temp.check('intake_save_read still refuses an unknown card', false);
exception when others then
  perform pg_temp.check('intake_save_read still refuses an unknown card', sqlerrm = 'bad_read');
end $$;
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000aa02', 'proof', jsonb_build_object('path', repeat('a', 8000)));
  perform pg_temp.check('intake_save_read still refuses a read over 8000', false);
exception when others then
  perform pg_temp.check('intake_save_read still refuses a read over 8000', sqlerrm = 'bad_read');
end $$;

-- Grants
select pg_temp.check('anon cannot answer', not has_function_privilege('anon', 'public.evidence_signup_answer(text, text, text, integer)', 'execute'));
select pg_temp.check('authenticated can answer', has_function_privilege('authenticated', 'public.evidence_signup_answer(text, text, text, integer)', 'execute'));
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
-- Maria Santos (u1): a payslip-and-history proof with three asks (one sender, one cash in, one loan deduction) and a
-- tampered ask whose kind does not match its id; the other account's payslip with one lump of deductions.
insert into public.pre_screenings (id, user_id, status, created_at, intake_flow, intake_reads) values
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '3 days', true, null),
  ('00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '1 hour', true,
   '{"proof": {"path": "t/intake-proof-1.jpg", "status": "read", "readable": true, "asks": {"employer": "ACME Trading", "list": [
       {"id": "proof:s0", "kind": "sender", "php": 8400, "date": "2026-11-15", "text": "Juan Dela Cruz"},
       {"id": "proof:c0", "kind": "cash_in", "php": 5000, "date": "2026-11-20", "text": null},
       {"id": "proof:d0", "kind": "deduct", "php": 1800, "date": null, "text": "SSS Loan"},
       {"id": "proof:s2", "kind": "cash_in", "php": 999, "date": "2026-11-21", "text": null}]}},
     "extra": {"path": "t/intake-extra-1.jpg", "status": "read", "readable": true, "asks": {"employer": null, "list": [
       {"id": "extra:lump", "kind": "lump", "php": 4000, "date": null, "text": null}]}}}'),
  ('00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-000000000002', 'open', now(), true, '{"proof": {"path": "t/intake-proof-3.jpg"}}'),
  ('00000000-0000-0000-0000-00000000aa04', '00000000-0000-0000-0000-000000000004', 'open', now(), true,
   '{"proof": {"path": "t/intake-proof-4.jpg", "asks": {"employer": null, "list": [{"id": "proof:s0", "kind": "sender", "php": 3000, "date": "2026-11-02", "text": "Budi"}]}}}'),
  ('00000000-0000-0000-0000-00000000aa05', '00000000-0000-0000-0000-000000000005', 'sent', now(), true,
   '{"proof": {"path": "t/intake-proof-5.jpg", "asks": {"employer": null, "list": [{"id": "proof:s0", "kind": "sender", "php": 3000, "date": "2026-11-02", "text": "Rosa Lim"}]}}}'),
  ('00000000-0000-0000-0000-00000000aa08', '00000000-0000-0000-0000-000000000003', 'open', now() - interval '9 days', false, null),
  ('00000000-0000-0000-0000-00000000aa09', null, 'open', now(), true, null);
\endif

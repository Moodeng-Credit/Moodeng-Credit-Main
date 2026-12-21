-- Behaviour tests for 20261214140000_raise_three_proofs, on ONE throwaway database:
--   1. supabase/tests/raise_needs_proof.test.sql (its stand-ins)   2. 20261214130000_raise_needs_proof.sql
--   3. this file (its extra stand-ins, the \else block)            4. 20261214140000, 20261214160000, 20261214170000,
--                                                                     20261214200000 (twice)
--   5. this file with -v run_tests=1.  Expected last line "N/N passed". Everyone here is made up.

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
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.parts(n int) returns jsonb language sql as $$ select app_private.raise_proof_parts(pg_temp.u(n)) $$;
create or replace function pg_temp.state(n int) returns text language sql as $$ select app_private.raise_proof_state(pg_temp.u(n)) $$;
create or replace function pg_temp.doc(n int, p_type text, p_status text default 'done') returns void language sql as $$
  insert into public.income_documents (user_id, status, doc_type) values (pg_temp.u(n), p_status, p_type) $$;
create or replace function pg_temp.mine(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.my_limit_claims();
  reset role;
  return r;
end $$;
create or replace function pg_temp.claim(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.claim_limit_increase();
  reset role;
  return r;
end $$;

select pg_temp.check('the switch was written three', (select value from public.telegram_bot_settings where key = 'raise_proof_need') = 'three');
select pg_temp.check('a borrower cannot call the inner functions',
  not has_function_privilege('authenticated', 'app_private.raise_proof_parts(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.raise_proof_parts_for_card(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.raise_proof_state(uuid)', 'execute'));

-- 1: nothing on file
select pg_temp.check('1 nothing: all three missing', pg_temp.parts(1) = '{"income": false, "history": false, "bill": false, "checking": false, "income_kind": "payslip", "history_sent": false, "history_days": null}'::jsonb, pg_temp.parts(1)::text);
select pg_temp.check('1 a raise waits', app_private.grant_raise_at(pg_temp.u(1), 2, 'step', null, now(), false) is not null and pg_temp.cs(1) = 15);
select pg_temp.check('1 the card gets the three parts', pg_temp.mine(pg_temp.u(1)) @> '{"total": 2, "proof": "send", "proof_parts": {"income": false, "history": false, "bill": false}}'::jsonb, pg_temp.mine(pg_temp.u(1))::text);
-- one at a time: a payslip alone is no longer enough
select pg_temp.doc(1, 'payslip');
select pg_temp.check('1 payslip: income only, still send', (pg_temp.parts(1) ->> 'income')::boolean and not (pg_temp.parts(1) ->> 'history')::boolean and pg_temp.state(1) = 'send');
select pg_temp.check('1 claim refused with the parts', pg_temp.claim(pg_temp.u(1)) @> '{"claimed": 0, "reason": "proof", "proof": "send", "remaining": 2, "proof_parts": {"income": true, "history": false, "bill": false}}'::jsonb
  and pg_temp.cs(1) = 15, pg_temp.claim(pg_temp.u(1))::text);
select pg_temp.doc(1, 'gcash_history', 'processing');
select pg_temp.check('1 a history being read: checking, not yet history', pg_temp.state(1) = 'checking' and not (pg_temp.parts(1) ->> 'history')::boolean and (pg_temp.mine(pg_temp.u(1)) ->> 'proof') = 'checking');
update public.income_documents set status = 'done' where user_id = pg_temp.u(1) and doc_type = 'gcash_history';
select pg_temp.check('1 a history with no dates read: not a month, sent, no days', not (pg_temp.parts(1) ->> 'history')::boolean and (pg_temp.parts(1) ->> 'history_sent')::boolean and pg_temp.parts(1) -> 'history_days' = 'null'::jsonb, pg_temp.parts(1)::text);
update public.income_documents set extracted = '{"period_start": "2026-11-01", "period_end": "2026-11-27"}' where user_id = pg_temp.u(1) and doc_type = 'gcash_history';
select pg_temp.check('1 27 days of history: not a month, and says 27', not (pg_temp.parts(1) ->> 'history')::boolean and (pg_temp.parts(1) ->> 'history_days')::int = 27 and pg_temp.claim(pg_temp.u(1)) -> 'proof_parts' ->> 'history_days' = '27');
update public.income_documents set extracted = '{"period_start": "2026-11-01", "period_end": "2026-11-28"}' where user_id = pg_temp.u(1) and doc_type = 'gcash_history';
select pg_temp.check('1 28 days of history: two of three', (pg_temp.parts(1) ->> 'history')::boolean and pg_temp.state(1) = 'send');
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'bills:bill', '{"readable": false}');
select pg_temp.check('1 an unreadable bill is no bill', not (pg_temp.parts(1) ->> 'bill')::boolean);
update public.borrower_evidence set value = '{"readable": true}' where user_id = pg_temp.u(1);
select pg_temp.check('1 all three: ok, no parts sent, the claim lands', pg_temp.state(1) = 'ok'
  and (pg_temp.mine(pg_temp.u(1)) ->> 'proof') = 'ok' and not (pg_temp.mine(pg_temp.u(1)) ? 'proof_parts')
  and pg_temp.claim(pg_temp.u(1)) @> '{"claimed": 2, "new_limit": 17}'::jsonb and pg_temp.cs(1) = 17);

-- 2: what does NOT count
select pg_temp.doc(2, 'other'); select pg_temp.doc(2, 'bill');
select pg_temp.check('2 an "other" paper and a bill sent as a document: nothing', not (pg_temp.parts(2) ->> 'income')::boolean and not (pg_temp.parts(2) ->> 'history')::boolean and not (pg_temp.parts(2) ->> 'bill')::boolean);
insert into public.income_documents (user_id, status, doc_type, verdict) values (pg_temp.u(2), 'done', 'payslip', 'resend');
insert into public.income_documents (user_id, status, doc_type, decision) values (pg_temp.u(2), 'done', 'bank_statement', 'declined');
insert into public.income_documents (user_id, status, doc_type, extracted) values (pg_temp.u(2), 'done', 'maya_history', '{"readable": "false"}');
insert into public.income_documents (user_id, status, doc_type, created_at) values (pg_temp.u(2), 'done', 'payslip', now() - interval '91 days');
insert into public.borrower_statements (user_id, status, days_covered, submitted_at) values (pg_temp.u(2), 'complete', 27, now());
select pg_temp.check('2 resend, declined, unreadable, 91 days old, a 27-day statement: nothing', not (pg_temp.parts(2) ->> 'income')::boolean and not (pg_temp.parts(2) ->> 'history')::boolean);
-- other ways in
update public.borrower_statements set days_covered = 28 where user_id = pg_temp.u(2);
select pg_temp.check('2 the longest one is reported', (pg_temp.parts(2) ->> 'history_days')::int = 28 and (pg_temp.parts(2) ->> 'history_sent')::boolean);
select pg_temp.check('2 a 28-day statement: history', (pg_temp.parts(2) ->> 'history')::boolean);
insert into public.income_documents (user_id, status, doc_type, metrics) values (pg_temp.u(2), 'done', 'other',
  '{"pay_papers": [{"agreed": true, "name_matches": true, "amount": 18000, "kind": "coe"}]}');
select pg_temp.check('2 a COE found inside a send: income', (pg_temp.parts(2) ->> 'income')::boolean);
insert into public.pre_screenings (id, user_id, intake_reads) values (gen_random_uuid(), pg_temp.u(2), '{"bill": {"readable": true}}');
select pg_temp.check('2 the sign-up bill: bill, so ok', (pg_temp.parts(2) ->> 'bill')::boolean and pg_temp.state(2) = 'ok');

-- 3: sign-up reads; freelance wording
insert into public.pre_screenings (id, user_id, intake_reads) values (gen_random_uuid(), pg_temp.u(3), '{"proof": {"doc_type": "payslip"}, "gcash": {"readable": true, "period_days": 10}}');
select pg_temp.check('3 a 10-day sign-up GCash read: not a month, says 10', not (pg_temp.parts(3) ->> 'history')::boolean and (pg_temp.parts(3) ->> 'history_days')::int = 10);
update public.pre_screenings set intake_reads = '{"proof": {"doc_type": "payslip"}, "gcash": {"readable": true, "history": {"span_days": 31}}}' where user_id = pg_temp.u(3);
select pg_temp.check('3 sign-up payslip and a 31-day GCash read: income and history', (pg_temp.parts(3) ->> 'income')::boolean and (pg_temp.parts(3) ->> 'history')::boolean and pg_temp.state(3) = 'send');
select pg_temp.check('3 freelance: an earnings screen', pg_temp.parts(3) ->> 'income_kind' = 'earnings');
update public.pre_screenings set created_at = now() - interval '91 days' where user_id = pg_temp.u(3);
select pg_temp.check('3 sign-up reads older than 90 days: gone', not (pg_temp.parts(3) ->> 'income')::boolean and not (pg_temp.parts(3) ->> 'history')::boolean);

-- 8: payslips from the older pre-screening (pre_screenings.payslip_month, 20261214200000)
insert into public.pre_screenings (id, user_id, payslip_month) values (gen_random_uuid(), pg_temp.u(8), '{"status": "full", "agreed": false, "gross": 45000, "net": 45000, "months": 1}');
select pg_temp.check('8 an older payslip month that did not agree: no income', not (pg_temp.parts(8) ->> 'income')::boolean);
update public.pre_screenings set payslip_month = '{"status": "full", "agreed": true, "gross": 45000, "net": 45000, "months": 1}' where user_id = pg_temp.u(8);
select pg_temp.check('8 an older payslip month that agreed: income only, still send', (pg_temp.parts(8) ->> 'income')::boolean and not (pg_temp.parts(8) ->> 'history')::boolean and not (pg_temp.parts(8) ->> 'bill')::boolean and pg_temp.state(8) = 'send', pg_temp.parts(8)::text);
update public.pre_screenings set created_at = now() - interval '91 days' where user_id = pg_temp.u(8);
select pg_temp.check('8 an older payslip month past 90 days: gone', not (pg_temp.parts(8) ->> 'income')::boolean);

-- 4: Indonesia stays exempt; 5: the switches
select pg_temp.check('4 Indonesia: ok with nothing', pg_temp.state(4) = 'ok');
select pg_temp.doc(5, 'payslip');
select pg_temp.check('5 three: a payslip alone is send', pg_temp.state(5) = 'send');
select pg_temp.sw('raise_proof_need', 'one');
select pg_temp.check('5 one: a payslip alone is ok again, and no parts for the card', pg_temp.state(5) = 'ok' and app_private.raise_proof_parts_for_card(pg_temp.u(5)) is null);
select pg_temp.check('5 one: nothing on file is send, with no parts', pg_temp.state(7) = 'send');
select pg_temp.sw('raise_proof_need', 'three');
select pg_temp.sw('raise_needs_proof', 'off');
select pg_temp.check('5 the proof rule off: ok', pg_temp.state(7) = 'ok');

-- 6: the bill send gate (public.evidence_card_begin)
select pg_temp.check('6 proof rule off, dashboard off: bill refused', (public.evidence_card_begin(pg_temp.u(7), 'bill', pg_temp.u(7)::text || '/evidence/bill-a1.jpg') ->> 'reason') = 'off');
select pg_temp.sw('raise_needs_proof', 'on');
select pg_temp.check('6 proof rule on: the bill send opens', (public.evidence_card_begin(pg_temp.u(7), 'bill', pg_temp.u(7)::text || '/evidence/bill-a1.jpg') ->> 'ok')::boolean);
select pg_temp.check('6 the GScore send stays behind the dashboard switch', (public.evidence_card_begin(pg_temp.u(7), 'gscore', pg_temp.u(7)::text || '/evidence/gscore-a1.jpg') ->> 'reason') = 'off');
select pg_temp.check('6 Indonesia: bill refused', (public.evidence_card_begin(pg_temp.u(4), 'bill', pg_temp.u(4)::text || '/evidence/bill-a1.jpg') ->> 'reason') = 'off');
select pg_temp.check('6 someone else''s folder: bad path', (public.evidence_card_begin(pg_temp.u(7), 'bill', pg_temp.u(1)::text || '/evidence/bill-a1.jpg') ->> 'reason') = 'bad_path');
select pg_temp.sw('evidence_dashboard', 'on');
select pg_temp.check('6 dashboard on: GScore opens', (public.evidence_card_begin(pg_temp.u(7), 'gscore', pg_temp.u(7)::text || '/evidence/gscore-a1.jpg') ->> 'ok')::boolean);

-- 7: a broken check answers ok (user 6's stand-in raises inside the 'one' rule; under 'three' a broken parts read)
select pg_temp.check('nobody: ok', pg_temp.state(null) = 'ok');

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
alter table public.users add column income_type text;
update public.users set income_type = 'freelance' where id = '00000000-0000-0000-0000-000000000003';
create table public.pre_screenings (
  id uuid primary key, user_id uuid, created_at timestamptz not null default now(),
  intake jsonb, draft_intake jsonb not null default '{}'::jsonb, intake_reads jsonb, payslip_month jsonb);
revoke all on public.pre_screenings from anon, authenticated;
create table public.borrower_evidence (
  id bigint generated always as identity primary key, user_id uuid not null, key text not null, value jsonb not null, source text,
  created_at timestamptz not null default now());
revoke all on public.borrower_evidence from anon, authenticated;
create table public.evidence_card_attempts (
  id bigint generated always as identity primary key, user_id uuid not null, card text not null, path text not null,
  created_at timestamptz not null default now());
revoke all on public.evidence_card_attempts from anon, authenticated;
create function app_private.evidence_intake_read(p_intake jsonb, p_reads jsonb, p_card text) returns jsonb language sql immutable as $$
  select case when jsonb_typeof(p_reads -> p_card) = 'object' then p_reads -> p_card end $$;
create function app_private.payslip_month_php(p_month jsonb) returns numeric language sql immutable as $$
  select case when p_month ->> 'agreed' = 'true' and (p_month ->> 'gross')::numeric > 0 then (p_month ->> 'gross')::numeric end $$;
create function app_private.evidence_try_date(p text) returns date language plpgsql immutable as $$
begin return p::date; exception when others then return null; end $$;
create function app_private.evidence_read_days(p_read jsonb) returns numeric language sql immutable as $$
  select coalesce((p_read ->> 'shown_days')::numeric, greatest(coalesce((p_read -> 'history' ->> 'span_days')::numeric, 0), coalesce((p_read ->> 'period_days')::numeric, 0))) $$;
create function app_private.evidence_switch_on(p_key text, p_user uuid) returns boolean language sql stable as $$
  select coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), '') = 'on' $$;
\endif

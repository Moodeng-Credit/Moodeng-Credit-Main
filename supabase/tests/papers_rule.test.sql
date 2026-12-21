-- Behaviour tests for 20261215220000_papers_rule, on ONE throwaway LOCAL database, in this order:
--   1. this file (stand-ins, the \else block; -v checkins=1 also makes builder A's public.loan_checkins)
--   2. the real helpers app_private.safe_num, counted_pay, payslip_month_php, evidence_try_date, evidence_intake_read,
--      evidence_read_days and the newest app_private.raise_proof_parts, copied out of their migrations as they are
--   3. 20261106120000's public.get_proof_request as it is, then this file with -v before=1 (keeps its answers)
--   4. 20261215170000_proof_guard, then 20261215220000_papers_rule TWICE (it must be safe to re-run)
--   5. this file with -v run_tests=1. Run it with and without -v checkins=1. Expected last line "N/N passed".
-- Everyone here is made up. Read-only count of who would be held: papers_rule_who_would_be_held.sql.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
-- Start over: both switches on, nobody has sent anything, no asks, no loans.
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.loans; delete from public.proof_requests where token not like 'before%'; delete from public.calls;
  delete from public.income_documents; delete from public.borrower_statements; delete from public.pre_screenings;
  delete from public.borrower_evidence; delete from public.pay_landings; delete from public.telegram_bot_settings where key = 'income_doc_passes';
  if to_regclass('public.loan_checkins') is not null then execute 'delete from public.loan_checkins'; end if;
  update public.users set is_test = false, market = null, income_type = null;
  perform pg_temp.sw('papers_rule', 'on');
  perform pg_temp.sw('proof_guard', '{"on": true}');
end $$;
-- A request (the BEFORE INSERT triggers run). Returns its on_hold_reason, or 'free'.
create or replace function pg_temp.ask_loan(p_user uuid, p_reason text default 'food for the family', p_n int default 200) returns text language plpgsql as $$
begin
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
  values (pg_temp.u(p_n), 'LOAN-' || p_n, p_user, 26, 'Requested', 'Unpaid', now(), p_reason);
  return coalesce((select on_hold_reason from public.loans where id = pg_temp.u(p_n)), 'free');
end $$;
-- A check-in row as builder A's save_loan_checkin keeps it (every key present). work: job | sell | family | none.
create or replace function pg_temp.checkin(p_work text, p_app jsonb default '{"used": "no", "total": null, "why": null, "gscore": null}') returns jsonb language sql as $$
  select jsonb_build_object('work', p_work,
    'jobstart', case when p_work in ('job', 'sell') then 'gt12' end,
    'worktime', case when p_work = 'job' then '{"type": "full", "days": 5, "hours": 8}'::jsonb end,
    'side', '{"has": "no", "from": [], "amount": null}'::jsonb, 'rent', '{"mode": "none", "amount": null}'::jsonb,
    'bills', '{"none": true, "amount": null}'::jsonb, 'debts', '{"has": "no", "who": [], "monthly": null, "late": null}'::jsonb,
    'app', p_app, 'payback', 'payday', 'backup', 'wait') $$;
-- What the rule asks of u(n) for this reason: the missing ids, in order ('-' = nothing).
create or replace function pg_temp.missing(n int, p_reason text default 'food') returns text language sql as $$
  select coalesce(string_agg(m->>'id', ',' order by o), '-') from jsonb_array_elements(app_private.missing_papers(pg_temp.u(n), p_reason)) with ordinality t(m, o) $$;
create or replace function pg_temp.asks() returns bigint language sql as $$ select count(*) from public.proof_requests where created_by = 'Papers rule' $$;
create or replace function pg_temp.sends() returns bigint language sql as $$ select count(*) from public.calls where key = 'proof_request_send' $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- Papers that cover everything for a job: a 30-day GCash history and a whole month of payslips.
create or replace function pg_temp.all_papers(n int) returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, extracted, metrics) values
    (pg_temp.u(n), 'gcash_history', '{"period_start": "2026-11-10", "period_end": "2026-12-10"}', '{}'),
    (pg_temp.u(n), 'payslip', '{"period_start": "2026-11-16", "period_end": "2026-11-30"}', '{"pay_month": {"status": "full", "count": 2}}') $$;
-- A sign-up with these answers (and reads) for u(n).
create or replace function pg_temp.signup(n int, p_intake jsonb, p_reads jsonb default '{}') returns uuid language sql as $$
  insert into public.pre_screenings (user_id, intake, intake_reads) values (case when n > 0 then pg_temp.u(n) end, p_intake, p_reads) returning id $$;

-- 1) Shape -----------------------------------------------------------------------------------------------------------
select pg_temp.check('ships switched off', (select value from public.telegram_bot_settings where key = 'papers_rule') = 'off');
select pg_temp.check('trigger sorts after the cap hold and before the proof hold',
  'zz_hold_request_over_cap' < 'zz_hold_request_papers' collate "C" and 'zz_hold_request_papers' < 'zz_hold_request_proof' collate "C");
select pg_temp.check('trigger is BEFORE INSERT, row level (from 20261215250000 also before an UPDATE of the hold)',
  (select tgtype in (1 | 2 | 4, 1 | 2 | 4 | 16) from pg_trigger where tgname = 'zz_hold_request_papers' and tgrelid = 'public.loans'::regclass));
select pg_temp.check('one ask at a time is locked per person', pg_get_functiondef('app_private.papers_ask(uuid, text, uuid)'::regprocedure) like '%pg_advisory_xact_lock%');

-- 2) Off = exactly as today ------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.sw('papers_rule', 'off');
select pg_temp.ask_loan(pg_temp.u(1)) as ignored \gset
alter table public.loans disable trigger zz_hold_request_papers;
select pg_temp.ask_loan(pg_temp.u(1), 'food for the family', 201) as ignored \gset
alter table public.loans enable trigger zz_hold_request_papers;
select pg_temp.check('off: the request row is the same as with no trigger at all',
  (select (to_jsonb(a) - 'id' - 'tracking_id' - 'created_at') = (to_jsonb(b) - 'id' - 'tracking_id' - 'created_at')
   from public.loans a, public.loans b where a.id = pg_temp.u(200) and b.id = pg_temp.u(201)));
select pg_temp.check('off: nothing asked, nothing sent', pg_temp.asks() = 0 and pg_temp.sends() = 0
  and (select count(*) from public.proof_requests where token not like 'before%') = 0);
select pg_temp.check('off: the request is not parked', (select on_hold_since is null and on_hold_reason is null from public.loans where id = pg_temp.u(200)));
delete from public.loans;
select pg_temp.sw('papers_rule', 'maybe');
select pg_temp.check('an odd value is off', pg_temp.ask_loan(pg_temp.u(1)) = 'free' and pg_temp.asks() = 0);
delete from public.loans; delete from public.telegram_bot_settings where key = 'papers_rule';
select pg_temp.check('no setting row is off', pg_temp.ask_loan(pg_temp.u(1)) = 'free' and pg_temp.asks() = 0);
select pg_temp.check('off: the pre-screening check says off and writes nothing',
  public.papers_for_prescreen(pg_temp.signup(1, '{}')) = '{"on": false}'::jsonb and pg_temp.asks() = 0);
select pg_temp.reset();
select pg_temp.sw('proof_guard', '{"on": false}');
select pg_temp.check('proof guard off: nothing asked', pg_temp.ask_loan(pg_temp.u(1)) = 'free' and pg_temp.asks() = 0 and pg_temp.sends() = 0);

-- 3) A request with papers missing -----------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.check('nothing on file: history and payslips', pg_temp.missing(1) = 'papers_history,papers_payslips', pg_temp.missing(1));
select pg_temp.check('the request is parked in the same insert', pg_temp.ask_loan(pg_temp.u(1)) = 'awaiting_proof');
select pg_temp.check('...one ask, by the Papers rule, sent the usual way', pg_temp.asks() = 1 and pg_temp.sends() = 1
  and (select string_agg(i->>'id', ',') = 'papers_history,papers_payslips' and bool_and(i->>'kind' = 'proof') and bool_and(length(i->>'hint') > 10)
       from public.proof_requests p, jsonb_array_elements(p.items) i where p.created_by = 'Papers rule'));
select pg_temp.check('...the ask keeps every paper it checked', (select jsonb_array_length(papers) = 2 and pre_screening_id is null from public.proof_requests where created_by = 'Papers rule'));
-- (Not a bill: from 20261215250000 a bill reason adds the bill to the same link.)
select pg_temp.check('a second request: not asked twice, still parked', pg_temp.ask_loan(pg_temp.u(1), 'food again', 201) = 'awaiting_proof' and pg_temp.asks() = 1 and pg_temp.sends() = 1);
update public.proof_requests set status = 'submitted', submitted_at = now() where created_by = 'Papers rule';
select pg_temp.check('sent, not reviewed: no new ask', pg_temp.ask_loan(pg_temp.u(1), 'food', 202) = 'awaiting_proof' and pg_temp.asks() = 1);
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, expires_at) values (pg_temp.u(1), '[{"id":"work","kind":"proof","label":"Work ID"}]', 'Emma', now() + interval '3 days');
select pg_temp.check('the team''s own open link stands: no second ask', pg_temp.ask_loan(pg_temp.u(1)) = 'awaiting_proof' and pg_temp.asks() = 0 and pg_temp.sends() = 0);
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, created_at, expires_at) values (pg_temp.u(1), '[]', 'Emma', now() - interval '20 days', now() - interval '6 days');
select pg_temp.check('an expired link does not stop a new ask', pg_temp.ask_loan(pg_temp.u(1)) = 'awaiting_proof' and pg_temp.asks() = 1);
select pg_temp.reset();
select pg_temp.all_papers(1);
select pg_temp.check('everything on file: nothing asked, not parked', pg_temp.missing(1) = '-' and pg_temp.ask_loan(pg_temp.u(1)) = 'free' and pg_temp.asks() = 0);

-- 4) Left alone ------------------------------------------------------------------------------------------------------
create temp table alone (name text, before_sql text, loan_sql text);
insert into alone values
  ('test account', 'update public.users set is_test = true where id = pg_temp.u(1)', null),
  ('Indonesian account', 'update public.users set market = ''ID'' where id = pg_temp.u(1)', null),
  ('a one-person pass that still runs', format('select pg_temp.sw(''income_doc_passes'', %L)',
     jsonb_build_array(jsonb_build_object('user', pg_temp.u(1), 'max_usd', 70, 'from', now() - interval '1 day', 'until', now() + interval '1 day'))::text), null),
  ('test loan', null, 'insert into public.loans (id, borrower_user_id, loan_amount, loan_status, repayment_status, reason, is_test) values (pg_temp.u(200), pg_temp.u(1), 26, ''Requested'', ''Unpaid'', ''food'', true)'),
  ('Indonesian loan', null, 'insert into public.loans (id, borrower_user_id, loan_amount, loan_status, repayment_status, reason, market) values (pg_temp.u(200), pg_temp.u(1), 26, ''Requested'', ''Unpaid'', ''food'', ''ID'')'),
  ('held for something else (cap, call)', null, 'insert into public.loans (id, borrower_user_id, loan_amount, loan_status, repayment_status, reason, on_hold_since, on_hold_reason) values (pg_temp.u(200), pg_temp.u(1), 26, ''Requested'', ''Unpaid'', ''food'', now(), ''over_cap'')'),
  ('a lender already on it', null, 'insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, loan_status, repayment_status, reason) values (pg_temp.u(200), pg_temp.u(1), pg_temp.u(9), 26, ''Requested'', ''Unpaid'', ''food'')'),
  ('not a request', null, 'insert into public.loans (id, borrower_user_id, loan_amount, loan_status, repayment_status, reason, funded_at) values (pg_temp.u(200), pg_temp.u(1), 26, ''Lent'', ''Unpaid'', ''food'', now())');
do $$
declare a record;
begin
  for a in select * from alone loop
    perform pg_temp.reset();
    if a.before_sql is not null then execute a.before_sql; end if;
    if a.loan_sql is not null then execute a.loan_sql; else perform pg_temp.ask_loan(pg_temp.u(1)); end if;
    perform pg_temp.check('left alone: ' || a.name, pg_temp.asks() = 0 and pg_temp.sends() = 0 and (select count(*) from public.loans) = 1);
  end loop;
end $$;
select pg_temp.reset();
select pg_temp.sw('income_doc_passes', jsonb_build_array(jsonb_build_object('user', pg_temp.u(1), 'max_usd', 70, 'from', now() - interval '3 days', 'until', now() - interval '1 day'))::text);
select pg_temp.check('a pass that ended: asked again', pg_temp.ask_loan(pg_temp.u(1)) = 'awaiting_proof' and pg_temp.asks() = 1);
select pg_temp.reset();
select pg_temp.sw('income_doc_passes', 'not json');
select pg_temp.check('a broken pass setting is no pass (and never blocks)', pg_temp.ask_loan(pg_temp.u(1)) = 'awaiting_proof' and pg_temp.asks() = 1);

-- 5) A failure never blocks a request, and never leaves half an ask ------------------------------------------------
select pg_temp.reset();
alter function app_private.proof_request_call(text, uuid) rename to proof_request_call_real;
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language plpgsql as $$
begin insert into public.calls values (p_key, p_id); raise exception 'pg_net is down'; end $$;
select pg_temp.check('the send fails: the request still goes in', pg_temp.ask_loan(pg_temp.u(1)) = 'free');
select pg_temp.check('...and the ask and its send are rolled back with the savepoint', pg_temp.asks() = 0 and (select count(*) from public.calls) = 0);
drop function app_private.proof_request_call(text, uuid);
alter function app_private.proof_request_call_real(text, uuid) rename to proof_request_call;
select pg_temp.reset();
alter table public.income_documents rename to income_documents_gone;
select pg_temp.check('the check itself fails: the request still goes in', pg_temp.ask_loan(pg_temp.u(1)) = 'free' and pg_temp.asks() = 0);
alter table public.income_documents_gone rename to income_documents;
select pg_temp.reset();
select pg_temp.check('the request itself fails after the ask', pg_temp.err($q$insert into public.loans (borrower_user_id, loan_amount, loan_status, repayment_status, reason) values (pg_temp.u(1), -5, 'Requested', 'Unpaid', 'food')$q$) like '%loans_amount_check%');
select pg_temp.check('...the ask and its send go with it', pg_temp.asks() = 0 and pg_temp.sends() = 0);

-- 6) Payslips: the whole month -----------------------------------------------------------------------------------------
create temp table slips (name text, setup text, want text);
insert into slips values
  ('a half (month worked out: part)', $q$insert into public.income_documents (user_id, doc_type, extracted, metrics) values (pg_temp.u(1), 'payslip', '{}', '{"pay_month": {"status": "part", "count": 1}}')$q$, 'papers_payslips'),
  ('a whole month worked out', $q$insert into public.income_documents (user_id, doc_type, extracted, metrics) values (pg_temp.u(1), 'payslip', '{}', '{"pay_month": {"status": "full", "count": 2}}')$q$, '-'),
  ('an older read of a half (1-15)', $q$insert into public.income_documents (user_id, doc_type, extracted) values (pg_temp.u(1), 'payslip', '{"period_start": "2026-11-01", "period_end": "2026-11-15"}')$q$, 'papers_payslips'),
  ('an older read of a monthly one (1-30)', $q$insert into public.income_documents (user_id, doc_type, extracted) values (pg_temp.u(1), 'payslip', '{"period_start": "2026-11-01", "period_end": "2026-11-30"}')$q$, '-'),
  ('a half the team approved', $q$insert into public.income_documents (user_id, doc_type, decision, extracted, metrics) values (pg_temp.u(1), 'payslip', 'approved', '{}', '{"pay_month": {"status": "part"}}')$q$, '-'),
  ('a whole month, declined', $q$insert into public.income_documents (user_id, doc_type, decision, extracted, metrics) values (pg_temp.u(1), 'payslip', 'declined', '{}', '{"pay_month": {"status": "full"}}')$q$, 'papers_payslips'),
  ('a whole month, 100 days ago', $q$insert into public.income_documents (user_id, doc_type, created_at, extracted, metrics) values (pg_temp.u(1), 'payslip', now() - interval '100 days', '{}', '{"pay_month": {"status": "full"}}')$q$, 'papers_payslips'),
  ('an agreed COE in a history send', $q$insert into public.income_documents (user_id, doc_type, extracted, metrics) values (pg_temp.u(1), 'other', '{}', '{"pay_papers": [{"kind": "coe", "agreed": true, "name_matches": true, "amount": 18000}]}')$q$, '-'),
  ('a COE whose name does not match', $q$insert into public.income_documents (user_id, doc_type, extracted, metrics) values (pg_temp.u(1), 'other', '{}', '{"pay_papers": [{"kind": "coe", "agreed": true, "name_matches": false, "amount": 18000}]}')$q$, 'papers_payslips'),
  ('pre-screening payslips that make a month', $q$insert into public.pre_screenings (user_id, payslip_month) values (pg_temp.u(1), '{"status": "full", "agreed": true, "net": 15000}')$q$, '-'),
  ('pre-screening payslips, half', $q$insert into public.pre_screenings (user_id, payslip_month) values (pg_temp.u(1), '{"status": "part", "agreed": true, "net": 7000}')$q$, 'papers_payslips'),
  ('sign-up proof card: both halves', $q$select pg_temp.signup(1, '{"proof": {"files": [{"path": "p/1.jpg"}]}}', '{"proof": {"status": "read", "readable": true, "path": "p/1.jpg", "pay_halves": {"full": true}}}')$q$, '-'),
  ('sign-up proof card: one half', $q$select pg_temp.signup(1, '{"proof": {"files": [{"path": "p/1.jpg"}]}}', '{"proof": {"status": "read", "readable": true, "path": "p/1.jpg", "pay_halves": {"full": false}}}')$q$, 'papers_payslips');
do $$
declare a record; got text;
begin
  for a in select * from slips loop
    perform pg_temp.reset();
    insert into public.income_documents (user_id, doc_type, extracted) values (pg_temp.u(1), 'gcash_history', '{"period_start": "2026-11-10", "period_end": "2026-12-10"}');
    execute a.setup;
    got := pg_temp.missing(1);
    perform pg_temp.check('payslips: ' || a.name, got = a.want, got);
  end loop;
end $$;

-- 7) What they do decides the income paper -----------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.signup(1, '{"work": "sell"}') as ignored \gset
select pg_temp.check('seller: asked for what they earn', (select x->>'label' from jsonb_array_elements(app_private.missing_papers(pg_temp.u(1), 'food')) x where x->>'id' = 'papers_payslips') = 'Proof of what you earn');
insert into public.income_documents (user_id, doc_type, extracted) values (pg_temp.u(1), 'seller_payout', '{}');
select pg_temp.check('seller: a payout screen is enough', pg_temp.missing(1) = 'papers_history');
select pg_temp.reset();
update public.users set income_type = 'freelance' where id = pg_temp.u(1);
select pg_temp.check('freelance (profile): asked for what they earn', (app_private.missing_papers(pg_temp.u(1), 'food') -> 1 ->> 'label') = 'Proof of what you earn');
select pg_temp.reset();
select pg_temp.signup(1, '{"work": "family"}') as ignored \gset
select pg_temp.check('family money: no pay paper, history still', pg_temp.missing(1) = 'papers_history');
select pg_temp.reset();
insert into public.borrower_statements (user_id, status, days_covered, submitted_at) values (pg_temp.u(1), 'complete', 30, now());
select pg_temp.check('a 30-day statement step is the history', pg_temp.missing(1) = 'papers_payslips');
delete from public.borrower_statements;
insert into public.borrower_statements (user_id, status, days_covered, submitted_at) values (pg_temp.u(1), 'complete', 20, now());
select pg_temp.check('a 20-day statement is not a month', pg_temp.missing(1) = 'papers_history,papers_payslips');

-- 8) The bill, only when the loan is for one --------------------------------------------------------------------------
-- 'School' alone is a bill (it is also the sign-up purpose "school", which asks for the bill: review item 5).
create temp table reasons (reason text, bill boolean);
insert into reasons values
  ('Pambayad sa kuryente namin', true), ('pay our Meralco bill', true), ('Bills', true), ('bills', true), ('renta sa bahay', true),
  ('Rent this month', true), ('tuition fee ng anak ko', true), ('School', true), ('enrollment ng kapatid', true), ('Water and internet', true),
  ('food for my parent', false), ('upang makabili ng gatas', false), ('transport to work', false), ('current needs', false), ('', false), (null, false);
select pg_temp.check('reason ' || coalesce(quote_literal(reason), 'null') || case when bill then ' is a bill' else ' is not' end,
  app_private.papers_reason_is_bill(reason) = bill) from reasons;
select pg_temp.reset();
select pg_temp.all_papers(1);
select pg_temp.check('a bill loan asks for the bill', pg_temp.missing(1, 'kuryente') = 'papers_bill');
insert into public.borrower_evidence (user_id, key, value, updated_at) values (pg_temp.u(1), 'bills:bill', '{"readable": true}', now() - interval '120 days');
select pg_temp.check('a bill from 4 months ago is not this bill', pg_temp.missing(1, 'kuryente') = 'papers_bill');
update public.borrower_evidence set updated_at = now();
select pg_temp.check('a bill sent this month is on file', pg_temp.missing(1, 'kuryente') = '-');
select pg_temp.reset();
select pg_temp.all_papers(1);
select pg_temp.signup(1, '{"bill": {"files": [{"path": "b/1.jpg"}]}}', '{"bill": {"status": "read", "readable": true, "path": "b/1.jpg"}}') as ignored \gset
select pg_temp.check('a bill read at sign-up is on file', pg_temp.missing(1, 'bills') = '-');

-- 9) GScore, only when they said they borrowed from an app -----------------------------------------------------------
select pg_temp.reset();
select pg_temp.all_papers(1);
select pg_temp.signup(1, '{"apphist": {"used": "no"}}') as ignored \gset
select pg_temp.check('never used an app: no GScore', pg_temp.missing(1) = '-');
delete from public.pre_screenings;
select pg_temp.signup(1, '{"apphist": {"used": "yes", "why": "limit", "gscore": null}}') as ignored \gset
select pg_temp.check('used an app, no score: GScore asked', pg_temp.missing(1) = 'papers_gscore');
delete from public.pre_screenings;
select pg_temp.signup(1, '{"apphist": {"used": "yes", "why": "limit", "gscore": 612}}') as ignored \gset
select pg_temp.check('used an app and typed the score: nothing', pg_temp.missing(1) = '-');
delete from public.pre_screenings;
select pg_temp.signup(1, '{"debts": {"has": "yes", "who": ["app"]}, "appdebt": {"total": 3000, "why": "limit"}}') as ignored \gset
select pg_temp.check('owes an app now: GScore asked', pg_temp.missing(1) = 'papers_gscore');
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'debts:gscore', '{"status": "read", "score": 640}');
select pg_temp.check('a GScore screenshot was read: nothing', pg_temp.missing(1) = '-');
delete from public.borrower_evidence;
delete from public.pre_screenings;
-- The GScore card itself is evidence ({status}, no files); its screenshot read is kept in intake_reads.gscore.
select pg_temp.signup(1, '{"debts": {"has": "yes", "who": ["app"]}, "gscore": {"status": "read"}}', '{"gscore": {"status": "read", "readable": true, "path": "g/1.jpg", "doc_type": "gscore"}}') as ignored \gset
select pg_temp.check('sign-up GScore screenshot read (intake_reads): nothing', pg_temp.missing(1) = '-');
\if :{?checkins}
select pg_temp.reset();
select pg_temp.all_papers(1);
insert into public.loan_checkins (user_id, answers) values (pg_temp.u(1), pg_temp.checkin('job', '{"used": "yes", "total": 0, "why": "options", "gscore": null}'));
select pg_temp.check('check-in (A): used an app, no score: GScore asked', pg_temp.missing(1) = 'papers_gscore');
insert into public.loan_checkins (user_id, answers, created_at) values (pg_temp.u(1), pg_temp.checkin('job', '{"used": "yes", "total": 0, "why": "options", "gscore": 700}'), now() + interval '1 second');
select pg_temp.check('check-in (A): newest has the score: nothing', pg_temp.missing(1) = '-');
-- The check-in is newer than the sign-up: it wins on "used a lending app"…
select pg_temp.reset();
select pg_temp.all_papers(1);
select pg_temp.signup(1, '{"work": "job", "apphist": {"used": "yes", "why": "limit", "gscore": null}}') as ignored \gset
select pg_temp.check('sign-up said used an app, no score: asked', pg_temp.missing(1) = 'papers_gscore');
insert into public.loan_checkins (user_id, answers, created_at) values (pg_temp.u(1), pg_temp.checkin('job', '{"used": "no", "total": null, "why": null, "gscore": null}'), now() + interval '1 second');
select pg_temp.check('check-in says no app since: not asked', pg_temp.missing(1) = '-');
insert into public.loan_checkins (user_id, answers, created_at) values (pg_temp.u(1),
  pg_temp.checkin('job', '{"used": "yes", "total": 2000, "why": null, "gscore": null}') || '{"debts": {"has": "yes", "who": ["app"], "monthly": 1000, "late": "no"}}', now() + interval '2 seconds');
select pg_temp.check('newer check-in owes an app: asked again', pg_temp.missing(1) = 'papers_gscore');
-- …and on what they do (ahead of sign-up and users.income_type).
select pg_temp.reset();
select pg_temp.signup(1, '{"work": "job"}') as ignored \gset
update public.users set income_type = 'employed' where id = pg_temp.u(1);
insert into public.loan_checkins (user_id, answers) values (pg_temp.u(1), pg_temp.checkin('sell'));
select pg_temp.check('sign-up job, check-in sell: asked what they earn',
  (select x->>'label' from jsonb_array_elements(app_private.missing_papers(pg_temp.u(1), 'food')) x where x->>'id' = 'papers_payslips') = 'Proof of what you earn');
insert into public.loan_checkins (user_id, answers, created_at) values (pg_temp.u(1), pg_temp.checkin('family'), now() + interval '1 second');
select pg_temp.check('check-in family money: no pay paper', pg_temp.missing(1) = 'papers_history');
select pg_temp.reset();
select pg_temp.signup(1, '{"work": "sell"}') as ignored \gset
update public.users set income_type = 'freelance' where id = pg_temp.u(1);
insert into public.loan_checkins (user_id, answers) values (pg_temp.u(1), pg_temp.checkin('job'));
select pg_temp.check('sign-up sell + freelance profile, check-in job: payslips', pg_temp.missing(1) = 'papers_history,papers_payslips'
  and (app_private.missing_papers(pg_temp.u(1), 'food') -> 1 ->> 'label') = 'Payslips for the whole month');
\else
select pg_temp.check('no check-in table yet: the rule still runs', pg_temp.missing(1) = '-' and to_regclass('public.loan_checkins') is null);
\endif

-- 10) Where the pay arrives, only when it did not land -----------------------------------------------------------------
select pg_temp.reset();
select pg_temp.all_papers(1);
insert into public.pay_landings (user_id, status, payslip_net, payday) values (pg_temp.u(1), 'unclear', 9000, null);
-- (From 20261215250000 'unclear' is asked when the payday is 3 to 60 days ago and no history covers it: no payday here.)
select pg_temp.check('unclear: not asked', pg_temp.missing(1) = '-');
update public.pay_landings set status = 'not_landed';
select pg_temp.check('not landed: asked where it arrives', pg_temp.missing(1) = 'papers_pay_lands');
select pg_temp.check('...for the team: the row as json', (app_private.pay_landing_for_team(pg_temp.u(1)))->>'status' = 'not_landed'
  and not (app_private.pay_landing_for_team(pg_temp.u(1)) ? 'user_id') and app_private.pay_landing_for_team(pg_temp.u(2)) is null);

-- 11) Reviewed fine = never asked again for 90 days ------------------------------------------------------------------
select pg_temp.reset();
-- (With a file for each: from 20261215250000 an item left empty is not a paper.)
insert into public.proof_requests (user_id, items, created_by, status, review, reviewed_at, files) values
  (pg_temp.u(1), '[{"id":"papers_history","kind":"proof","label":"h"},{"id":"papers_payslips","kind":"proof","label":"p"}]', 'Papers rule', 'reviewed', 'ok', now() - interval '10 days',
   '[{"item":"papers_history","path":"x/h.jpg"},{"item":"papers_payslips","path":"x/p.jpg"}]');
select pg_temp.check('sent on the link, reviewed fine: not asked again', pg_temp.missing(1) = '-' and pg_temp.ask_loan(pg_temp.u(1)) = 'free' and pg_temp.asks() = 1);
update public.proof_requests set reviewed_at = now() - interval '100 days' where user_id = pg_temp.u(1);
select pg_temp.check('...but after 90 days it is', pg_temp.missing(1) = 'papers_history,papers_payslips');
update public.proof_requests set reviewed_at = now(), items = '[{"id":"wallet","kind":"proof","label":"GCash or Maya history"}]', created_by = 'Emma',
  files = '[{"item":"wallet","path":"x/w.jpg"}]' where user_id = pg_temp.u(1);
select pg_temp.check('the team''s GCash link, reviewed fine, is the history', pg_temp.missing(1) = 'papers_payslips');
-- "Fund anyway" (proof guard): the team decided without the papers for THAT loan; the next request is asked (20261216170000).
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, status, expires_at, funded_anyway_loan, funded_anyway_at) values
  (pg_temp.u(1), '[{"id":"papers_history","kind":"proof","label":"h"}]', 'Papers rule', 'open', now() - interval '1 day', gen_random_uuid(), now() - interval '20 days');
select pg_temp.check('another loan was funded anyway (link since expired): the next request is asked', pg_temp.ask_loan(pg_temp.u(1)) = 'awaiting_proof' and pg_temp.asks() = 2);
update public.proof_requests set funded_anyway_loan = pg_temp.u(201) where funded_anyway_loan is not null;
select pg_temp.check('...the loan that was funded anyway is not', pg_temp.ask_loan(pg_temp.u(1), 'food', 201) = 'free' and pg_temp.asks() = 2);

-- 12) A new user's pre-screening --------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.signup(2, '{"work": "job", "purpose": {"v": "bills"}}') as ps \gset
select pg_temp.check('pre-screening: missing papers listed and asked once',
  (select r->'missing' = '["One month of GCash or bank history", "Payslips for the whole month", "The bill"]'::jsonb and (r->>'asked')::boolean
   from public.papers_for_prescreen(:'ps') r));
select pg_temp.check('...the link knows its pre-screening and is sent', (select count(*) from public.proof_requests where pre_screening_id = :'ps') = 1 and pg_temp.sends() = 1);
update public.proof_requests set status = 'reviewed', review = 'ask_again' where pre_screening_id = :'ps';
select pg_temp.check('...a second look: not asked again for this pre-screening',
  (select not (r->>'asked')::boolean and (r->>'asked_before')::boolean and jsonb_array_length(r->'missing') = 3 from public.papers_for_prescreen(:'ps') r) and pg_temp.asks() = 1);
select pg_temp.signup(0, '{"purpose": {"v": "food"}}') as nobody \gset
select pg_temp.check('pre-screening without an account: nothing sent', public.papers_for_prescreen(:'nobody') = '{"on": true, "missing": [], "no_account": true}'::jsonb and pg_temp.asks() = 1);
select pg_temp.reset();
select pg_temp.all_papers(3);
select pg_temp.signup(3, '{"purpose": {"v": "other", "other": "pambayad ng tubig"}}') as ps3 \gset
select pg_temp.check('pre-screening: "other" text about water asks the bill', (public.papers_for_prescreen(:'ps3'))->'missing' = '["The bill"]'::jsonb);
select pg_temp.reset();
select pg_temp.all_papers(3);
select pg_temp.signup(3, '{"purpose": {"v": "food"}}') as ps4 \gset
select pg_temp.check('pre-screening with every paper: nothing missing, nothing sent', public.papers_for_prescreen(:'ps4') = '{"on": true, "missing": []}'::jsonb and pg_temp.asks() = 0);
update public.users set market = 'ID' where id = pg_temp.u(2);
select pg_temp.signup(2, '{}') as ps5 \gset
select pg_temp.check('pre-screening, Indonesian account: nothing', public.papers_for_prescreen(:'ps5') = '{"on": true, "missing": []}'::jsonb and pg_temp.asks() = 0);

-- 13) The proof page -------------------------------------------------------------------------------------------------
select pg_temp.check('page: every other link answers exactly as before',
  (select bool_and(public.get_proof_request(b.token) = b.answer) and count(*) = 3 from public.before_answers b));
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, token, papers) values (pg_temp.u(1), '[{"id":"papers_payslips","kind":"proof","label":"Payslips for the whole month"}]', 'Papers rule', 'paperstoken000000000000',
  '[{"id":"papers_history","label":"One month of GCash or bank history","done":true},{"id":"papers_payslips","label":"Payslips for the whole month","done":false}]');
select pg_temp.check('page: a Papers rule link says so and ticks what is on file',
  (select r->>'papers_rule' = 'true' and r->'on_file' = '["One month of GCash or bank history"]'::jsonb and r->>'stage' = 'open'
   from public.get_proof_request('paperstoken000000000000') r));

-- 14) Who may call what ----------------------------------------------------------------------------------------------
select pg_temp.check('borrowers and visitors cannot call the rule',
  not has_function_privilege('anon', 'public.papers_for_prescreen(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.papers_for_prescreen(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.papers_for_prescreen(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.missing_papers(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.pay_landing_for_team(uuid)', 'execute'));
select pg_temp.check('pay_landings: service role only',
  not has_table_privilege('anon', 'public.pay_landings', 'select') and not has_table_privilege('authenticated', 'public.pay_landings', 'select')
  and has_table_privilege('service_role', 'public.pay_landings', 'insert') and (select relrowsecurity from pg_class where oid = 'public.pay_landings'::regclass));
select pg_temp.check('the page is still open to anyone with the link', has_function_privilege('anon', 'public.get_proof_request(text)', 'execute'));

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\elif :{?before}
-- The page's answers BEFORE the migration (20261106120000's get_proof_request): compared after it.
create table public.before_answers (token text, answer jsonb);
insert into public.before_answers select token, public.get_proof_request(token) from public.proof_requests where token like 'before%';
\else
-- Stand-ins: just the columns these functions touch, with live's types.
create extension if not exists pgcrypto;
create schema if not exists app_private; create schema if not exists auth;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, username text, display_name text, is_test boolean default false, loan_access_status text default 'approved',
  market text, video_call_starts_at timestamptz, income_type text);
create table public.video_call_no_shows (user_id uuid, kind text, recorded_at timestamptz default now(), active boolean default true);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now(), status text default 'done',
  doc_type text, decision text, verdict text, extracted jsonb default '{}', metrics jsonb default '{}');
create table public.messenger_attachments (user_id uuid, kind text, skipped text, sent_at timestamptz, created_at timestamptz default now());
create table public.borrower_statements (user_id uuid, status text, days_covered integer, submitted_at timestamptz, context text);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now(), intake jsonb, draft_intake jsonb,
  intake_reads jsonb, payslip_month jsonb);
create table public.borrower_evidence (user_id uuid, key text, value jsonb, updated_at timestamptz default now());
create table public.admin_users (user_id uuid, display_name text, active boolean);
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.loans (id uuid primary key default gen_random_uuid(), tracking_id text, borrower_user_id uuid, lender_user_id uuid,
  loan_amount numeric constraint loans_amount_check check (loan_amount > 0),
  total_repayment_amount numeric, due_date timestamptz, loan_status public.loan_status, repayment_status public.repayment_status, funded_at timestamptz,
  created_at timestamptz default now(), is_test boolean default false, market text, on_hold_since timestamptz, on_hold_reason text, reason text not null);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null, items jsonb not null, message text, status text not null default 'open', answers jsonb not null default '{}', files jsonb not null default '[]',
  created_by text, created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '14 days', sent_at timestamptz,
  sent_via text[], opened_at timestamptz, submitted_at timestamptz, submit_count integer not null default 0, review text, review_note text,
  reviewed_at timestamptz, reviewed_by text);
create table public.admin_audit_logs (id uuid default gen_random_uuid(), actor_user_id uuid, action text not null, target_table text, target_id uuid, target_user_id uuid,
  metadata jsonb not null, created_at timestamptz not null default now());
-- the team's cap override (20261116200000): one row per request, with a written reason
create table public.loan_cap_overrides (loan_id uuid primary key references public.loans(id) on delete cascade, reason text not null);
create table public.calls (key text, id uuid);
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_key, p_id) $$;
\if :{?checkins}
create table public.loan_checkins (id uuid primary key default gen_random_uuid(), user_id uuid not null, answers jsonb not null, same boolean not null default false, created_at timestamptz not null default now());
\endif
insert into public.users (id, username, display_name)
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'u' || n, 'Test Person' || n from generate_series(1, 9) n;
-- Three ordinary links (a team ask, a sent one, an expired one) for the page's before / after answers.
insert into public.proof_requests (user_id, items, message, created_by, token, status, answers, files, submitted_at, expires_at) values
  ('00000000-0000-0000-0000-000000000006', '[{"id":"work","kind":"proof","label":"Proof you work at your company"}]', 'Please send your ID', 'Emma', 'before000000000000000001', 'open', '{}', '[]', null, now() + interval '7 days'),
  ('00000000-0000-0000-0000-000000000007', '[{"id":"q","kind":"question","label":"Company?"}]', null, 'George', 'before000000000000000002', 'submitted', '{"q":{"text":"ABC"}}',
   '[{"item":"q","path":"x"}]', '2026-12-01 01:00Z', now() + interval '7 days'),
  ('00000000-0000-0000-0000-000000000008', '[]', null, null, 'before000000000000000003', 'open', '{}', '[]', null, now() - interval '1 day');
\endif

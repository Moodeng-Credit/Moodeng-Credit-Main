-- Behaviour tests for 20261215170000_proof_guard, on ONE throwaway LOCAL database: this file's stand-ins (the
-- \else block), then the migration and 20261216101000_proof_hold_late_papers (twice: safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up. Manila is UTC+8: 06:00Z = 14:00 there.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Start over: one borrower u(1), asked at p_asked, request made at p_loan (null = none).
create or replace function pg_temp.reset(p_asked timestamptz, p_loan timestamptz default null) returns void language plpgsql as $$
begin
  delete from public.proof_requests; delete from public.loans; delete from public.admin_audit_logs; delete from public.calls;
  delete from public.income_documents; delete from public.messenger_attachments; delete from public.borrower_statements; delete from public.video_call_no_shows;
  update public.users set video_call_starts_at = null;
  update public.users set is_test = false, loan_access_status = 'approved';
  update public.telegram_bot_settings set value = '{"on": true, "remind_h": 4, "last_h": 20, "remove_h": 24}' where key = 'proof_guard';
  insert into public.proof_requests (id, user_id, items, created_by, created_at, sent_at, expires_at)
  values (pg_temp.u(100), pg_temp.u(1), '[{"id":"work","kind":"proof","label":"Proof of work"}]', 'Emma', p_asked, p_asked, p_asked + interval '14 days');
  if p_loan is not null then
    insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at)
    values (pg_temp.u(200), 'LOAN-T', pg_temp.u(1), 26, 'Requested', 'Unpaid', p_loan);
    update public.loans set on_hold_since = p_loan where on_hold_reason = 'awaiting_proof';   -- parked at that time, not now
  end if;
end $$;
-- Run the sweep at a moment; 'remind', 'last_call,…' or '-'. A last reminder counts as delivered unless p_ok is false.
create or replace function pg_temp.sweep(p_at timestamptz, p_ok boolean default true, p_dry boolean default false) returns text language plpgsql as $$
declare r jsonb; s text;
begin
  r := public.proof_guard_sweep(p_dry, p_at);
  select string_agg(i->>'action', ',' order by i->>'action') into s from jsonb_array_elements(r->'items') i;
  if p_ok and not p_dry then update public.proof_requests set last_call_ok = true where last_call_at = p_at; end if;
  return coalesce(s, '-');
end $$;
create or replace function pg_temp.as_user(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', p::text, false) $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

insert into public.users (id, username) select pg_temp.u(n), 'u' || n from generate_series(1, 9) n;
insert into public.admin_users (user_id, display_name, active) values (pg_temp.u(9), 'George', true);

-- The switch
select pg_temp.check('ships switched off', (select value::jsonb->>'on' from public.telegram_bot_settings where key = 'proof_guard') = 'false');
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
update public.telegram_bot_settings set value = '{"on": false}' where key = 'proof_guard';
select pg_temp.check('off: nothing happens', pg_temp.sweep('2026-12-16 06:00Z') = '-');
select pg_temp.check('...the request is still there (1)', (select count(*) from public.loans) = 1);
update public.telegram_bot_settings set value = 'nonsense' where key = 'proof_guard';
select pg_temp.check('broken setting reads as off', pg_temp.sweep('2026-12-16 06:00Z') = '-');
select pg_temp.check('...the request is still there (2)', (select count(*) from public.loans) = 1);

-- The normal run: asked 14:00 Manila on the 14th, request made that morning
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
select pg_temp.check('3h59: nothing yet', pg_temp.sweep('2026-12-14 09:59Z') = '-');
select pg_temp.check('dry run shows the reminder', pg_temp.sweep('2026-12-14 10:00Z', true, true) = 'remind');
select pg_temp.check('dry run wrote nothing', (select reminded_at is null from public.proof_requests));
select pg_temp.check('4h: reminder', pg_temp.sweep('2026-12-14 10:00Z') = 'remind');
select pg_temp.check('reminder goes out once', pg_temp.sweep('2026-12-14 10:15Z') = '-');
select pg_temp.check('night: nothing', pg_temp.sweep('2026-12-14 20:00Z') = '-');
select pg_temp.check('20h: last reminder', pg_temp.sweep('2026-12-15 02:00Z') = 'last_call');
select pg_temp.check('last reminder goes out once', pg_temp.sweep('2026-12-15 02:15Z') = '-');
select pg_temp.check('23h59: still there', pg_temp.sweep('2026-12-15 05:59Z') = '-');
select pg_temp.check('...the request is still there (3)', (select count(*) from public.loans) = 1);
-- (What a step changed is checked in the NEXT statement: one statement only sees the rows from before it ran.)
select pg_temp.check('24h: removed', pg_temp.sweep('2026-12-15 06:00Z') = 'remove');
select pg_temp.check('...the request is really gone', (select count(*) from public.loans) = 0);
select pg_temp.check('removal is written down', (select count(*) from public.admin_audit_logs where action = 'loan_request_removed' and metadata->>'reason_code' = 'info_not_sent') = 1
  and (select removed_loan->>'tracking_id' = 'LOAN-T' and loan_removed_at is not null from public.proof_requests));
select pg_temp.check('the link still works a week after', (select status = 'open' and expires_at >= '2026-12-22 06:00Z' from public.proof_requests));
select pg_temp.check('nothing more after that', pg_temp.sweep('2026-12-15 06:15Z') = '-');
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at)
  values (pg_temp.u(201), 'LOAN-T2', pg_temp.u(1), 26, 'Requested', 'Unpaid', '2026-12-15 07:00Z');
update public.loans set on_hold_since = created_at where on_hold_reason = 'awaiting_proof';   -- parked at that time, not now
select pg_temp.check('a new request starts a new clock: not removed on sight', pg_temp.sweep('2026-12-15 07:15Z') = '-');
select pg_temp.check('...and gets its own reminder', pg_temp.sweep('2026-12-15 11:00Z') = 'remind');

-- An old open ask, a request made today
select pg_temp.reset('2026-12-05 06:00Z', '2026-12-14 06:00Z');
select pg_temp.check('old ask + new request: clock starts at the request', pg_temp.sweep('2026-12-14 07:00Z') = '-' and pg_temp.sweep('2026-12-14 10:00Z') = 'remind');

-- Never removed without a delivered last reminder, nor less than 3h after it
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
select pg_temp.check('sweep was down for days: last reminder first', pg_temp.sweep('2026-12-17 06:00Z') = 'last_call');
select pg_temp.check('...still there 2h59 later', pg_temp.sweep('2026-12-17 08:59Z') = '-');
select pg_temp.check('...removed 3h later', pg_temp.sweep('2026-12-17 09:00Z') = 'remove');
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
select pg_temp.check('last reminder reached nobody', pg_temp.sweep('2026-12-15 02:00Z', false) = 'last_call');
select pg_temp.check('...then it is never removed', pg_temp.sweep('2026-12-16 06:00Z', false) = '-');
select pg_temp.check('...the request is still there (4)', (select count(*) from public.loans) = 1);
-- Asked at 23:00 Manila: everything waits for the morning
select pg_temp.reset('2026-12-14 15:00Z', '2026-12-14 02:00Z');
select pg_temp.check('night ask: no 3 AM reminder', pg_temp.sweep('2026-12-14 19:00Z') = '-' and pg_temp.sweep('2026-12-14 23:59Z') = '-');
select pg_temp.check('night ask: 8 AM reminder', pg_temp.sweep('2026-12-15 00:00Z') = 'remind');
select pg_temp.check('night ask: last reminder 7 PM', pg_temp.sweep('2026-12-15 11:00Z') = 'last_call');
select pg_temp.check('night ask: not removed at 11 PM', pg_temp.sweep('2026-12-15 15:00Z') = '-');
select pg_temp.check('night ask: removed at 8 AM', pg_temp.sweep('2026-12-16 00:00Z') = 'remove');

-- They sent it
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
select pg_temp.sweep('2026-12-15 02:00Z');
update public.proof_requests set status = 'submitted', submitted_at = '2026-12-15 05:00Z';
select pg_temp.check('sent, not reviewed: never removed', pg_temp.sweep('2026-12-15 06:00Z') = '-');
select pg_temp.check('...the request is still there (5)', (select count(*) from public.loans) = 1);
update public.proof_requests set status = 'open', review = 'ask_again', reviewed_at = '2026-12-15 06:30Z', sent_at = '2026-12-15 06:30Z';
select pg_temp.check('"Ask again" restarts the clock', pg_temp.sweep('2026-12-15 06:45Z') = '-' and pg_temp.sweep('2026-12-15 10:30Z') = 'remind');
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
insert into public.proof_requests (user_id, items, status, created_at, sent_at, expires_at)
  values (pg_temp.u(1), '[]', 'submitted', '2026-12-14 06:01Z', '2026-12-14 06:01Z', '2026-12-28 06:01Z');
select pg_temp.check('answered a newer ask: the older open one does not count', pg_temp.sweep('2026-12-15 06:00Z') = '-');

-- Who is left alone
create temp table alone (name text, sql text);
insert into alone values
  ('test account', 'update public.users set is_test = true where id = pg_temp.u(1)'),
  ('turned down', 'update public.users set loan_access_status = ''rejected'' where id = pg_temp.u(1)'),
  ('test loan', 'update public.loans set is_test = true'),
  ('Indonesia', 'update public.loans set market = ''ID'''),
  ('pulled quietly', 'update public.loans set on_hold_reason = ''team_hidden'''),
  ('link expired', 'update public.proof_requests set expires_at = ''2026-12-14 08:00Z'''),
  ('reviewed', 'update public.proof_requests set status = ''reviewed'''),
  ('has a lender already', 'update public.loans set lender_user_id = pg_temp.u(9)'),
  ('request already expired', 'update public.loans set created_at = ''2026-12-01 02:00Z'''),
  ('team chose to fund anyway', 'update public.proof_requests set funded_anyway_loan = pg_temp.u(200)');
do $$
declare a record; got text;
begin
  for a in select * from alone loop
    perform pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
    execute a.sql;
    got := pg_temp.sweep('2026-12-14 10:00Z') || pg_temp.sweep('2026-12-15 02:00Z') || pg_temp.sweep('2026-12-15 06:00Z');
    perform pg_temp.check('left alone: ' || a.name, got = '---' and (select count(*) from public.loans) = 1, got);
  end loop;
end $$;

-- Funded without the info (the case that started this)
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
update public.loans set loan_status = 'Lent', funded_at = '2026-12-15 04:00Z', lender_user_id = pg_temp.u(9);
select pg_temp.check('funded anyway: no reminder before a day', pg_temp.sweep('2026-12-15 05:59Z') = '-');
select pg_temp.check('funded anyway: one reminder after a day', pg_temp.sweep('2026-12-15 06:00Z') = 'remind_funded');
select pg_temp.check('funded anyway: only one', pg_temp.sweep('2026-12-15 06:15Z') = '-');
select pg_temp.check('...the request is still there (6)', (select count(*) from public.loans) = 1);
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at)
  values (pg_temp.u(202), 'LOAN-T3', pg_temp.u(1), 30, 'Requested', 'Unpaid', '2026-12-16 02:00Z');
select pg_temp.check('funded once without it: their next request is not removed', pg_temp.sweep('2026-12-17 06:00Z') = '-');
select pg_temp.check('...the request is still there (7)', (select count(*) from public.loans) = 2);

-- Too many at once
select pg_temp.reset('2026-12-14 06:00Z');
delete from public.proof_requests;
insert into public.proof_requests (id, user_id, items, created_at, sent_at, expires_at, last_call_at, last_call_ok)
  select pg_temp.u(100 + n), pg_temp.u(n), '[]', '2026-12-14 06:00Z', '2026-12-14 06:00Z', '2026-12-28 06:00Z', '2026-12-15 02:00Z', true from generate_series(1, 6) n;
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at)
  select pg_temp.u(200 + n), pg_temp.u(n), 20, 'Requested', 'Unpaid', '2026-12-14 02:00Z' from generate_series(1, 6) n;
update public.loans set on_hold_since = created_at where on_hold_reason = 'awaiting_proof';   -- parked at that time, not now
select pg_temp.check('6 at once: none removed, the team is told',
  (public.proof_guard_sweep(false, '2026-12-15 06:00Z')->>'too_many') = '6' and (select count(*) from public.loans) = 6);
delete from public.loans where id = pg_temp.u(206);
select pg_temp.check('5 at once: all removed', pg_temp.sweep('2026-12-15 06:00Z') = 'remove,remove,remove,remove,remove');
select pg_temp.check('...all five really gone', (select count(*) from public.loans) = 0);

-- The Fund popup
select pg_temp.reset(now() - interval '1 hour', now() - interval '2 hours');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.check('popup: admins only', pg_temp.err('select public.proof_ask_for_loan(pg_temp.u(200))') = 'admins only'
  and pg_temp.err('select public.fund_without_proof(pg_temp.u(200), ''a good long reason'')') = 'admins only');
select pg_temp.as_user(pg_temp.u(9));
select pg_temp.check('popup: says what is missing', (select r->>'state' = 'open' and r->'labels'->>0 = 'Proof of work' and r->>'remove_at' is not null and r->'fund_anyway' = 'null'
  from public.proof_ask_for_loan(pg_temp.u(200)) r));
select pg_temp.check('popup: a reason is needed', pg_temp.err('select public.fund_without_proof(pg_temp.u(200), ''ok'')') like 'Write why%');
select pg_temp.check('popup: fund anyway is saved and posted', (select r->'fund_anyway'->>'by' = 'George' and r->>'remove_at' is null
  from public.fund_without_proof(pg_temp.u(200), 'Repaid two loans on time') r));
select pg_temp.check('...posted to the team and written down', (select count(*) from public.calls where key = 'proof_fund_anyway') = 1
  and (select count(*) from public.admin_audit_logs where action = 'fund_without_proof') = 1);
update public.proof_requests set status = 'submitted';
select pg_temp.check('popup: sent but not reviewed', (public.proof_ask_for_loan(pg_temp.u(200)))->>'state' = 'submitted');
update public.proof_requests set status = 'reviewed';
select pg_temp.check('popup: reviewed = nothing to say', public.proof_ask_for_loan(pg_temp.u(200)) is null);
delete from public.proof_requests;
select pg_temp.check('popup: never asked = nothing to say', public.proof_ask_for_loan(pg_temp.u(200)) is null);
delete from public.loans;
select pg_temp.check('popup: a removed request says gone', (public.proof_ask_for_loan(pg_temp.u(200)))->>'gone' = 'true'
  and pg_temp.err('select public.fund_without_proof(pg_temp.u(200), ''a good long reason'')') like 'This request is gone%');

-- Parked: a request never reaches the board while info is missing. (Holds read the real clock, so asks are made "now".)
create or replace function pg_temp.hold() returns text language sql as $$ select coalesce((select on_hold_reason || case when on_hold_since is null then ' (not held)' else '' end from public.loans where id = pg_temp.u(200)), 'free') $$;
create or replace function pg_temp.park(p_loan_first boolean default false) returns void language plpgsql as $$
begin
  perform pg_temp.reset(now() - interval '1 hour', null);
  if p_loan_first then delete from public.proof_requests; end if;
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at)
  values (pg_temp.u(200), 'LOAN-T', pg_temp.u(1), 26, 'Requested', 'Unpaid', now());
  if p_loan_first then
    insert into public.proof_requests (id, user_id, items, created_at, sent_at, expires_at)
    values (pg_temp.u(100), pg_temp.u(1), '[]', now(), now(), now() + interval '14 days');
  end if;
end $$;
select pg_temp.park();
select pg_temp.check('asked, then requests: parked', pg_temp.hold() = 'awaiting_proof', pg_temp.hold());
update public.proof_requests set status = 'submitted', submitted_at = now();
select pg_temp.check('sent, not reviewed: still parked', pg_temp.hold() = 'awaiting_proof');
update public.proof_requests set status = 'open', review = 'ask_again';
select pg_temp.check('asked again: still parked', pg_temp.hold() = 'awaiting_proof');
update public.proof_requests set status = 'reviewed', review = 'ok';
select pg_temp.check('looks good: back on the board', pg_temp.hold() = 'free', pg_temp.hold());
select pg_temp.check('...and the team is told, once', (select count(*) from public.calls where key = 'proof_back_on_board') = 1);
select pg_temp.park(true);
select pg_temp.check('requests, then asked: parked', pg_temp.hold() = 'awaiting_proof');
select pg_temp.as_user(pg_temp.u(9));
select public.fund_without_proof(pg_temp.u(200), 'Repaid two loans on time') is not null as ignored \gset
select pg_temp.check('fund anyway: not parked any more', pg_temp.hold() = 'free', pg_temp.hold());
select pg_temp.park();
update public.proof_requests set expires_at = now() - interval '1 minute';
select pg_temp.check('an expired link parks nobody', pg_temp.hold() = 'free');
select pg_temp.park();
update public.telegram_bot_settings set value = '{"on": false}' where key = 'proof_guard';
select public.proof_guard_sweep(false, now()) is not null as ignored \gset
select pg_temp.check('switched off: the next sweep puts it back', pg_temp.hold() = 'free');
update public.telegram_bot_settings set value = '{"on": true}' where key = 'proof_guard';
select public.proof_guard_sweep(true, now()) is not null as ignored \gset
select pg_temp.check('a dry run parks nobody', pg_temp.hold() = 'free');
select public.proof_guard_sweep(false, now()) is not null as ignored \gset
select pg_temp.check('switched on: the next sweep parks it', pg_temp.hold() = 'awaiting_proof');
select pg_temp.park();
update public.loans set on_hold_reason = 'no_show';
update public.proof_requests set status = 'reviewed';
select pg_temp.check('a hold for a missed call is never lifted', pg_temp.hold() = 'no_show');
select pg_temp.park();
update public.loans set on_hold_reason = 'awaiting_call';
update public.loans set on_hold_since = null, on_hold_reason = null;
select pg_temp.check('call done, info still missing: parked for the info', pg_temp.hold() = 'awaiting_proof');
-- They missed a call, booked again ('rebooked' lifts that hold), and the info is still missing
select pg_temp.park();
insert into public.video_call_no_shows values (pg_temp.u(1), 'no_show');
update public.users set video_call_starts_at = now() + interval '1 day';
update public.loans set on_hold_reason = 'no_show';
update public.loans set on_hold_since = null, on_hold_reason = 'rebooked';
select pg_temp.check('booked again, info missing: parked', pg_temp.hold() = 'awaiting_proof');
update public.proof_requests set status = 'reviewed';
select pg_temp.check('info OK: back as "rebooked", so a cancelled call still holds it', pg_temp.hold() = 'rebooked (not held)', pg_temp.hold());
select pg_temp.park();
insert into public.video_call_no_shows values (pg_temp.u(1), 'no_show');
update public.proof_requests set status = 'reviewed';
select pg_temp.check('info OK but they missed the call: held for the call', pg_temp.hold() = 'no_show', pg_temp.hold());
select pg_temp.check('...and nobody is told it is back', not exists (select 1 from public.calls where key = 'proof_back_on_board'));
select pg_temp.park();
update public.users set loan_access_status = 'rejected';
update public.proof_requests set expires_at = now() - interval '1 minute';
select pg_temp.check('turned down: never back on the board', pg_temp.hold() = 'awaiting_proof');
-- Funding clears the hold and lends in one update: it must not be parked again halfway
select pg_temp.park();
update public.loans set loan_status = 'Lent', funded_at = now(), on_hold_since = null, on_hold_reason = null;
select pg_temp.check('funding a parked request sticks', pg_temp.hold() = 'free' and (select loan_status = 'Lent' from public.loans));
select pg_temp.reset(now() - interval '1 hour', null);
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, funded_at, created_at) values (pg_temp.u(201), pg_temp.u(1), 'Lent', 'Paid', now() - interval '5 minutes', now());
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, created_at) values (pg_temp.u(200), pg_temp.u(1), 'Requested', 'Unpaid', now());
select pg_temp.check('funded since the ask: not parked', pg_temp.hold() = 'free');
-- 20261216101000: papers that came after that funding hold the next request; papers that were there before it don't.
update public.proof_requests set status = 'submitted', submitted_at = now() - interval '2 minutes';
select app_private.sync_proof_holds();
select pg_temp.check('papers came after the funding: the next request waits', pg_temp.hold() = 'awaiting_proof', pg_temp.hold());
update public.proof_requests set status = 'reviewed', review = 'ok';
select pg_temp.check('looked at: back on the board', pg_temp.hold() = 'free', pg_temp.hold());
update public.proof_requests set status = 'submitted', submitted_at = now() - interval '7 minutes';
select app_private.sync_proof_holds();
select pg_temp.check('papers were there when it was funded: not parked', pg_temp.hold() = 'free', pg_temp.hold());
select pg_temp.reset(now() - interval '1 hour', null);
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, created_at, market) values (pg_temp.u(200), pg_temp.u(1), 'Requested', 'Unpaid', now(), 'ID');
select pg_temp.check('Indonesia: not parked', pg_temp.hold() = 'free');
delete from public.loans; delete from public.proof_requests;
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, created_at) values (pg_temp.u(200), pg_temp.u(1), 'Requested', 'Unpaid', now());
select pg_temp.check('never asked: straight to the board', pg_temp.hold() = 'free');

-- Sent another way (documents page, Messenger): the team looks, the borrower is left alone
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
insert into public.income_documents values (pg_temp.u(1), '2026-12-14 07:00Z');
select pg_temp.check('sent elsewhere: the team is told', pg_temp.sweep('2026-12-14 07:15Z') = 'elsewhere');
select pg_temp.check('...once that day', pg_temp.sweep('2026-12-14 10:15Z') = '-');
select pg_temp.check('...and again the next day', pg_temp.sweep('2026-12-15 07:30Z') = 'elsewhere');
select pg_temp.check('...the request is never removed', pg_temp.sweep('2026-12-18 06:00Z') = 'elsewhere');
select pg_temp.check('...still there', (select count(*) from public.loans) = 1);
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
insert into public.income_documents values (pg_temp.u(1), '2026-12-14 05:00Z');
select pg_temp.check('sent before the ask: reminded as usual', pg_temp.sweep('2026-12-14 10:00Z') = 'remind');
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
insert into public.messenger_attachments values (pg_temp.u(1), 'image', 'not_relevant', '2026-12-14 07:00Z');
insert into public.borrower_statements values (pg_temp.u(1), '2026-12-14 07:00Z', 'loan_request');
-- 20261216170000: anything that came in counts, also what the sorter left out and the statement step of a request.
select pg_temp.check('a photo the sorter left out, the statement step', pg_temp.sweep('2026-12-14 10:00Z') = case when to_regprocedure('app_private.proof_came_in(uuid, uuid)') is null then 'remind' else 'elsewhere' end);
select pg_temp.reset('2026-12-14 06:00Z', '2026-12-14 02:00Z');
insert into public.messenger_attachments values (pg_temp.u(1), 'image', null, '2026-12-14 11:00Z');
select pg_temp.check('a Messenger photo counts', pg_temp.sweep('2026-12-14 11:15Z') = 'elsewhere');
select pg_temp.as_user(pg_temp.u(9));
select pg_temp.check('popup says so, with no removal time', (select (r->>'elsewhere')::boolean and r->>'remove_at' is null from public.proof_ask_for_loan(pg_temp.u(200)) r));

-- Sent on the link, nobody reviewed it: the team is told once a day
select pg_temp.park();
update public.proof_requests set status = 'submitted', submitted_at = '2026-12-14 06:00Z';
select pg_temp.check('3h59 unreviewed: nothing', pg_temp.sweep('2026-12-14 09:59Z') = '-');
select pg_temp.check('4h unreviewed: the team is told', pg_temp.sweep('2026-12-14 10:00Z') = 'review_due');
select pg_temp.check('...once that day', pg_temp.sweep('2026-12-14 12:00Z') = '-');
select pg_temp.check('...and the next day', pg_temp.sweep('2026-12-15 10:15Z') = 'review_due');

-- The borrower's own link
select pg_temp.reset(now() - interval '1 hour', null);
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.check('borrower gets their own open link', public.my_open_proof_token() = 'tok');
select pg_temp.as_user(pg_temp.u(2));
select pg_temp.check('nobody else does', public.my_open_proof_token() is null);
select pg_temp.as_user(pg_temp.u(1));
update public.proof_requests set status = 'submitted';
select pg_temp.check('no link once it is sent', public.my_open_proof_token() is null);

-- Who may call what
select pg_temp.check('only the server runs the sweep', has_function_privilege('service_role', 'public.proof_guard_sweep(boolean, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.proof_guard_sweep(boolean, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.proof_guard_sweep(boolean, timestamptz)', 'execute'));
select pg_temp.check('visitors get no link', not has_function_privilege('anon', 'public.my_open_proof_token()', 'execute'));
select pg_temp.check('visitors cannot read the popup', not has_function_privilege('anon', 'public.proof_ask_for_loan(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.fund_without_proof(uuid, text)', 'execute'));

select 'FAIL ' || name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\else
-- Stand-ins: just the columns these functions touch, with live's types.
create schema if not exists app_private; create schema if not exists auth;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, username text, is_test boolean default false, loan_access_status text, market text, video_call_starts_at timestamptz);
create table public.video_call_no_shows (user_id uuid, kind text, recorded_at timestamptz default now(), active boolean default true);
create table public.income_documents (user_id uuid, created_at timestamptz);
create table public.messenger_attachments (user_id uuid, kind text, skipped text, sent_at timestamptz, created_at timestamptz default now());
create table public.borrower_statements (user_id uuid, submitted_at timestamptz, context text);
create table public.admin_users (user_id uuid, display_name text, active boolean);
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.loans (id uuid primary key default gen_random_uuid(), tracking_id text, borrower_user_id uuid, lender_user_id uuid, loan_amount numeric,
  total_repayment_amount numeric, due_date timestamptz, loan_status public.loan_status, repayment_status public.repayment_status, funded_at timestamptz,
  created_at timestamptz, is_test boolean default false, market text, on_hold_since timestamptz, on_hold_reason text);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), token text default 'tok', user_id uuid, items jsonb, status text default 'open',
  created_by text, created_at timestamptz default now(), expires_at timestamptz, sent_at timestamptz, opened_at timestamptz, submitted_at timestamptz, review text, reviewed_at timestamptz);
create table public.admin_audit_logs (id uuid default gen_random_uuid(), actor_user_id uuid, action text not null, target_table text, target_id uuid, target_user_id uuid,
  metadata jsonb not null, created_at timestamptz not null default now());
create table public.calls (key text, id uuid);
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_key, p_id) $$;
\endif

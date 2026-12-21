-- Behaviour tests for 20261213220000_scorecards_due_and_risk_check_label, on ONE throwaway LOCAL database: this
-- file's stand-ins (the \else block), then the migration (twice: it must be safe to re-run), then this file with
-- -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Run one statement as a signed-in person (null = anonymous visitor). Returns 'ok', or the error's SQLSTATE.
create or replace function pg_temp.try(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text := 'ok';
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql;
  exception when others then
    r := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;
-- What the admin (u(9)) gets back for one person: the reason, '-' when not listed, '2+' when listed twice.
create or replace function pg_temp.why(p_user uuid) returns text language plpgsql as $$
declare r text; n int;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(9)::text, false);
  set role authenticated;
  select count(*), max(d.why) into n, r from public.admin_scorecards_due() d where d.user_id = p_user;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return case when n = 0 then '-' when n > 1 then '2+' else r end;
end $$;
-- How many people the admin gets back.
create or replace function pg_temp.listed() returns bigint language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(9)::text, false);
  set role authenticated;
  select count(*) into n from public.admin_scorecards_due();
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return n;
end $$;
-- Run p_sql, read u(1)'s reason, then undo p_sql (so every case starts from the same quiet state).
create or replace function pg_temp.after(p_sql text, p_user uuid default null) returns text language plpgsql as $$
declare got text;
begin
  begin
    execute p_sql;
    got := pg_temp.why(coalesce(p_user, pg_temp.u(1)));
    raise exception 'undo' using errcode = 'ZX999';
  exception when sqlstate 'ZX999' then
    null;
  end;
  return got;
end $$;

-- u(1): a borrower with stored numbers worked out a day ago. u(2): another borrower with stored numbers.
-- u(3): a borrower with NO stored numbers. u(8): signed in, not an admin. u(9): an admin.
insert into public.users (id, updated_at) values
  (pg_temp.u(1), now() - interval '10 days'), (pg_temp.u(2), now() - interval '10 days'),
  (pg_temp.u(3), now() - interval '10 days'), (pg_temp.u(8), now() - interval '10 days'), (pg_temp.u(9), now() - interval '10 days');
insert into public.admin_users (user_id) values (pg_temp.u(9));
insert into public.borrower_scorecards (user_id, computed_at) values
  (pg_temp.u(1), now() - interval '1 day'), (pg_temp.u(2), now() - interval '1 day');

-- A quiet history for u(1) (and some for u(3)): one row in every table, all older than the stored numbers, most
-- time columns left empty.
\set OLD '(now() - interval ''10 days'')'
\set NEW '(now() - interval ''1 hour'')'
insert into public.loans (id, borrower_user_id, created_at, updated_at, loan_status, repayment_status, due_date, repaid_at)
  values (gen_random_uuid(), pg_temp.u(1), :OLD, :OLD, 'Lent', 'Paid', :OLD, :OLD);
insert into public.call_screenings (user_id, created_at, updated_at) values (pg_temp.u(1), :OLD, :OLD);
insert into public.pre_screenings (user_id, created_at) values (pg_temp.u(1), :OLD);
insert into public.income_documents (user_id, created_at) values (pg_temp.u(1), :OLD);
insert into public.borrower_statements (user_id, created_at) values (pg_temp.u(1), :OLD);
insert into public.document_scans (user_id, created_at) values (pg_temp.u(1), :OLD);
insert into public.borrower_evidence (user_id, created_at, updated_at) values (pg_temp.u(1), :OLD, :OLD);
insert into public.proof_requests (user_id, created_at) values (pg_temp.u(1), :OLD);
insert into public.risk_verdicts (user_id, created_at) values (pg_temp.u(1), :OLD);
insert into public.linked_account_alerts (user_id, alerted_at) values (pg_temp.u(1), :OLD);
insert into public.kyc_identity_matches (user_a, user_b, created_at) values (pg_temp.u(1), pg_temp.u(3), :OLD);
insert into public.kyc_identities (user_id, fetched_at) values (pg_temp.u(1), :OLD);
insert into public.video_call_no_shows (user_id, recorded_at) values (pg_temp.u(1), :OLD);
insert into public.fraud_signal_alerts (subject_key, created_at) values (pg_temp.u(1)::text, :OLD);
-- u(3) has no stored numbers but lots of new activity: must never be listed.
insert into public.call_screenings (user_id, created_at, updated_at) values (pg_temp.u(3), :NEW, :NEW);
update public.users set updated_at = :NEW, video_call_starts_at = :NEW where id = pg_temp.u(3);

select pg_temp.check('quiet: u(1) not due', pg_temp.why(pg_temp.u(1)) = '-', pg_temp.why(pg_temp.u(1)));
select pg_temp.check('quiet: u(2) not due', pg_temp.why(pg_temp.u(2)) = '-', pg_temp.why(pg_temp.u(2)));
select pg_temp.check('no stored numbers: u(3) never listed', pg_temp.why(pg_temp.u(3)) = '-', pg_temp.why(pg_temp.u(3)));
select pg_temp.check('quiet: nobody listed at all', pg_temp.listed() = 0, pg_temp.listed()::text);

-- ── 'changed': one table and one time column at a time ──────────────────────────────────────────────────────
create temp table cases (name text, sql text);
insert into cases values
  ('users.updated_at', 'update public.users set updated_at = now() - interval ''1 hour'' where id = ''00000000-0000-0000-0000-000000000001'''),
  ('loans.created_at (a new loan)', 'insert into public.loans (borrower_user_id, created_at, loan_status, repayment_status) values (''00000000-0000-0000-0000-000000000001'', now() - interval ''1 hour'', ''Requested'', ''Unpaid'')'),
  ('loans.updated_at', 'update public.loans set updated_at = now() - interval ''1 hour'' where borrower_user_id = ''00000000-0000-0000-0000-000000000001''')
;
do $$
declare
  c text;
  t record;
begin
  -- Every listed time column: set it on u(1)'s existing row.
  for t in select * from (values
      ('call_screenings', 'created_at'), ('call_screenings', 'updated_at'),
      ('pre_screenings', 'created_at'), ('pre_screenings', 'sent_at'), ('pre_screenings', 'graded_at'),
      ('pre_screenings', 'team_decided_at'), ('pre_screenings', 'team_rejected_at'), ('pre_screenings', 'interview_at'),
      ('pre_screenings', 'intake_at'), ('pre_screenings', 'coe_read_at'), ('pre_screenings', 'ai_retried_at'),
      ('income_documents', 'created_at'), ('income_documents', 'analyzed_at'), ('income_documents', 'decided_at'),
      ('income_documents', 'answers_reviewed_at'),
      ('borrower_statements', 'created_at'), ('borrower_statements', 'started_at'), ('borrower_statements', 'submitted_at'),
      ('document_scans', 'created_at'),
      ('borrower_evidence', 'created_at'), ('borrower_evidence', 'updated_at'),
      ('proof_requests', 'created_at'), ('proof_requests', 'submitted_at'), ('proof_requests', 'reviewed_at'),
      ('risk_verdicts', 'created_at'),
      ('linked_account_alerts', 'alerted_at'), ('linked_account_alerts', 'auto_rejected_at'),
      ('linked_account_alerts', 'team_cleared_at'), ('linked_account_alerts', 'hold_at'), ('linked_account_alerts', 'hold_released_at'),
      ('kyc_identities', 'fetched_at'),
      ('video_call_no_shows', 'recorded_at')
    ) v(tbl, col)
  loop
    c := format('update public.%I set %I = now() - interval ''1 hour'' where user_id = %L', t.tbl, t.col, pg_temp.u(1));
    insert into cases values (t.tbl || '.' || t.col, c);
  end loop;
end $$;
insert into cases values
  ('kyc_identity_matches.created_at (as user_a)', 'insert into public.kyc_identity_matches (user_a, user_b, created_at) values (''00000000-0000-0000-0000-000000000001'', ''00000000-0000-0000-0000-000000000003'', now() - interval ''1 hour'')'),
  ('kyc_identity_matches.created_at (as user_b)', 'insert into public.kyc_identity_matches (user_a, user_b, created_at) values (''00000000-0000-0000-0000-000000000003'', ''00000000-0000-0000-0000-000000000001'', now() - interval ''1 hour'')'),
  ('fraud_signal_alerts.created_at', 'insert into public.fraud_signal_alerts (subject_key, created_at) values (''00000000-0000-0000-0000-000000000001'', now() - interval ''1 hour'')'),
  ('fraud_signal_alerts.reviewed_at', 'update public.fraud_signal_alerts set reviewed_at = now() - interval ''1 hour'' where subject_key = ''00000000-0000-0000-0000-000000000001''');

select pg_temp.check('changed: ' || c.name, pg_temp.after(c.sql) = 'changed', pg_temp.after(c.sql)) from cases c;
select pg_temp.check('every listed time column has its own case (39)', (select count(*) from cases) = 39, (select count(*) from cases)::text);
select pg_temp.check('after the change cases u(1) is quiet again', pg_temp.why(pg_temp.u(1)) = '-');

-- Not a change for u(1)
select pg_temp.check('a time from BEFORE the stored numbers is not a change',
  pg_temp.after('update public.pre_screenings set graded_at = now() - interval ''2 days''') = '-');
select pg_temp.check('another person''s new row is not a change for u(1)',
  pg_temp.after(format('insert into public.call_screenings (user_id, created_at, updated_at) values (%L, now(), now())', pg_temp.u(2))) = '-');
select pg_temp.check('a fraud alert about someone else is not a change for u(1)',
  pg_temp.after('insert into public.fraud_signal_alerts (subject_key, created_at) values (''0x-some-wallet'', now())') = '-');
select pg_temp.check('...but u(2) is listed for their own new row',
  pg_temp.after(format('insert into public.call_screenings (user_id, created_at, updated_at) values (%L, now(), now())', pg_temp.u(2)), pg_temp.u(2)) = 'changed');
select pg_temp.check('a row with every time column empty is not a change',
  pg_temp.after(format('insert into public.proof_requests (user_id) values (%L)', pg_temp.u(1))) = '-');

-- ── 'loan_due' ───────────────────────────────────────────────────────────────────────────────────────────────
-- A loan due two days ago (UTC date); in Manila it became overdue at the midnight after that date.
\set DUE '((now() at time zone ''UTC'')::date - 2)::timestamp at time zone ''UTC'''
\set MNL_DUE_AT '((((now() at time zone ''UTC'')::date - 2) + 1)::timestamp at time zone ''Asia/Manila'')'
\set LA_DUE_AT '((((now() at time zone ''UTC'')::date - 2) + 1)::timestamp at time zone ''America/Los_Angeles'')'
create or replace function pg_temp.loan(p_status text, p_repay text, p_zone text default 'Asia/Manila',
  p_refunded boolean default false, p_repaid boolean default false, p_due timestamptz default null) returns text language sql as $$
  select format('insert into public.loans (borrower_user_id, created_at, updated_at, loan_status, repayment_status, due_date, due_timezone, refunded_at, repaid_at)
                 values (%L, now() - interval ''20 days'', now() - interval ''20 days'', %L, %L, %L, %L, %L, %L)',
                pg_temp.u(1), p_status, p_repay,
                coalesce(p_due, ((now() at time zone 'UTC')::date - 2)::timestamp at time zone 'UTC'), p_zone,
                case when p_refunded then now() - interval '20 days' end, case when p_repaid then now() - interval '20 days' end) $$;
-- The stored numbers were worked out 2 hours before the Manila deadline: the deadline passed since.
create or replace function pg_temp.at_(p_at text) returns text language sql as $$
  select format('update public.borrower_scorecards set computed_at = %s where user_id = %L', p_at, pg_temp.u(1)) $$;

select pg_temp.check('loan_due: funded unpaid loan, Manila deadline passed after the numbers',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid')) = 'loan_due',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid')));
select pg_temp.check('loan_due: partly repaid counts as unpaid',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Partial')) = 'loan_due');
select pg_temp.check('loan_due: numbers worked out 2 hours AFTER the deadline: not listed',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' + interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid')) = '-');
select pg_temp.check('loan_due: worked out 30 minutes after the deadline: still listed (1 hour slack for the admin''s clock)',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' + interval ''30 minutes''') || ';' || pg_temp.loan('Lent', 'Unpaid')) = 'loan_due');
select pg_temp.check('loan_due: the borrower''s own time zone counts (Los Angeles deadline passed later than Manila''s)',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' + interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'America/Los_Angeles')) = 'loan_due');
select pg_temp.check('loan_due: ...and after the Los Angeles deadline it is not listed',
  pg_temp.after(pg_temp.at_(:'LA_DUE_AT' || ' + interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'America/Los_Angeles')) = '-');
select pg_temp.check('loan_due: a made-up time zone is read as Manila (and does not fail)',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'Not/AZone')) = 'loan_due'
  and pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' + interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'Not/AZone')) = '-');
select pg_temp.check('loan_due: UTC is not a borrower''s zone (read as Manila)',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' + interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'UTC')) = '-');
select pg_temp.check('loan_due: no time zone at all is read as Manila',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', null)) = 'loan_due');
select pg_temp.check('loan_due: paid loan not listed',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Paid')) = '-');
select pg_temp.check('loan_due: refunded loan not listed',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'Asia/Manila', true)) = '-');
select pg_temp.check('loan_due: repaid (repaid_at set) not listed',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid', 'Asia/Manila', false, true)) = '-');
select pg_temp.check('loan_due: a request (not funded) not listed',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Requested', 'Unpaid')) = '-');
select pg_temp.check('loan_due: a loan due in 3 days not listed',
  pg_temp.after(pg_temp.loan('Lent', 'Unpaid', 'Asia/Manila', false, false, now() + interval '3 days')) = '-');

-- ── 'call_time' ──────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('call_time: booked call time passed since the numbers',
  pg_temp.after(format('update public.users set video_call_starts_at = now() - interval ''1 hour'' where id = %L', pg_temp.u(1))) = 'call_time');
select pg_temp.check('call_time: a call still to come is not listed',
  pg_temp.after(format('update public.users set video_call_starts_at = now() + interval ''1 hour'' where id = %L', pg_temp.u(1))) = '-');
select pg_temp.check('call_time: a call time before the numbers is not listed',
  pg_temp.after(format('update public.users set video_call_starts_at = now() - interval ''2 days'' where id = %L', pg_temp.u(1))) = '-');

-- ── One row per person, first reason wins ────────────────────────────────────────────────────────────────────
select pg_temp.check('changed + loan_due + call_time: one row, changed',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid') || ';' ||
    format('update public.users set video_call_starts_at = now() - interval ''1 hour'', updated_at = now() where id = %L', pg_temp.u(1))) = 'changed');
select pg_temp.check('loan_due + call_time: one row, loan_due',
  pg_temp.after(pg_temp.at_(:'MNL_DUE_AT' || ' - interval ''2 hours''') || ';' || pg_temp.loan('Lent', 'Unpaid') || ';' || pg_temp.loan('Lent', 'Unpaid') || ';' ||
    format('update public.users set video_call_starts_at = now() - interval ''1 hour'' where id = %L', pg_temp.u(1))) = 'loan_due');
select pg_temp.check('many changed tables: still one row',
  pg_temp.after(format('update public.call_screenings set updated_at = now() where user_id = %1$L; update public.document_scans set created_at = now() where user_id = %1$L;
    insert into public.kyc_identity_matches (user_a, user_b, created_at) values (%1$L, %1$L, now())', pg_temp.u(1))) = 'changed');

-- ── Who may call it ──────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('signed in, not an admin: forbidden (42501)',
  pg_temp.try(pg_temp.u(8), 'select * from public.admin_scorecards_due()') = '42501');
select pg_temp.check('anon cannot run it at all',
  pg_temp.try(null, 'select * from public.admin_scorecards_due()') = '42501'
  and not has_function_privilege('anon', 'public.admin_scorecards_due()', 'execute'));
select pg_temp.check('an admin can',
  pg_temp.try(pg_temp.u(9), 'select * from public.admin_scorecards_due()') = 'ok'
  and has_function_privilege('authenticated', 'public.admin_scorecards_due()', 'execute'));
select pg_temp.check('admin_scorecards_due: security definer, stable, empty search_path',
  (select prosecdef and provolatile = 's' and proconfig = array['search_path=""'] from pg_proc where oid = 'public.admin_scorecards_due()'::regprocedure),
  (select provolatile::text || ' ' || coalesce(proconfig::text, '') from pg_proc where oid = 'public.admin_scorecards_due()'::regprocedure));

-- ── Risk score label ─────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('one trigger check on risk_scores, named risk_scores_trigger_check',
  (select count(*) = 1 and bool_and(conname = 'risk_scores_trigger_check') from pg_constraint
    where conrelid = 'public.risk_scores'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%daily_batch%'));
select pg_temp.check('the score range check is untouched',
  (select count(*) = 1 from pg_constraint where conrelid = 'public.risk_scores'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%score%100%'));
select pg_temp.check('risk_check is an allowed label',
  pg_temp.after(format('insert into public.risk_scores (user_id, score, band, trigger) values (%L, 5, %L, %L)', pg_temp.u(2), 'Low', 'risk_check')) = '-');
do $$ begin
  begin
    insert into public.risk_scores (user_id, score, band, trigger) values ('00000000-0000-0000-0000-000000000002', 5, 'Low', 'bogus');
    perform pg_temp.check('a made-up label is still rejected', false);
  exception when check_violation then
    perform pg_temp.check('a made-up label is still rejected', true);
  end;
  begin
    insert into public.risk_scores (user_id, score, band, trigger) values ('00000000-0000-0000-0000-000000000002', 5, 'Low', 'daily_batch');
    perform pg_temp.check('the old labels are still allowed', true);
  exception when check_violation then
    perform pg_temp.check('the old labels are still allowed', false);
  end;
end $$;
select pg_temp.check('rows labelled loan_request before the migration are now risk_check',
  (select count(*) from public.risk_scores where trigger = 'loan_request') = 0
  and (select count(*) from public.risk_scores where trigger = 'risk_check' and user_id = pg_temp.u(7)) = 2);
select pg_temp.check('other labels were left alone',
  (select count(*) from public.risk_scores where trigger = 'signup' and user_id = pg_temp.u(7)) = 1);

-- risk_check_input_for: no score yet → refreshes it, labelled risk_check; a fresh one is not refreshed again.
select pg_temp.check('risk_check_input_for returns the facts', (public.risk_check_input_for(pg_temp.u(5)) ->> 'facts_for') = pg_temp.u(5)::text);
select pg_temp.check('...and wrote one refreshed score, labelled risk_check',
  (select count(*) = 1 and bool_and(trigger = 'risk_check') from public.risk_scores where user_id = pg_temp.u(5)));
select public.risk_check_input_for(pg_temp.u(5));
select pg_temp.check('a score under 6 hours old is not refreshed again',
  (select count(*) from public.risk_scores where user_id = pg_temp.u(5)) = 1);
update public.risk_scores set computed_at = now() - interval '7 hours' where user_id = pg_temp.u(5);
select public.risk_check_input_for(pg_temp.u(5));
select pg_temp.check('a score over 6 hours old is refreshed, labelled risk_check',
  (select count(*) = 2 and bool_and(trigger = 'risk_check') from public.risk_scores where user_id = pg_temp.u(5)));
select pg_temp.check('risk_check_input_for: still ONE function (no second version with a new parameter)',
  (select count(*) from pg_proc where proname = 'risk_check_input_for' and pronamespace = 'public'::regnamespace) = 1);
select pg_temp.check('risk_check_input_for: volatile, security definer, empty search_path',
  (select prosecdef and provolatile = 'v' and proconfig = array['search_path=""'] from pg_proc where oid = 'public.risk_check_input_for(uuid)'::regprocedure));
select pg_temp.check('risk_check_input_for: service role only',
  has_function_privilege('service_role', 'public.risk_check_input_for(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.risk_check_input_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.risk_check_input_for(uuid)', 'execute'));

select name, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the admin check,
-- and each table with only the columns the migration uses. risk_scores keeps the ORIGINAL inline check (so the
-- migration's drop really finds it); compute_risk_score and app_private.risk_check_input are small stand-ins.
create extension if not exists pgcrypto;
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
grant usage on schema app_private to anon, authenticated, service_role;
create table public.users (id uuid primary key, updated_at timestamptz, video_call_starts_at timestamptz);
create table public.admin_users (user_id uuid primary key, active boolean not null default true);
revoke all on public.admin_users from anon, authenticated;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated;

create table public.borrower_scorecards (user_id uuid primary key references public.users(id) on delete cascade, computed_at timestamptz not null);
-- loan_status / repayment_status are enums, as in 20241209000000_initial_schema.
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, created_at timestamptz, updated_at timestamptz,
  loan_status public.loan_status default 'Requested', repayment_status public.repayment_status default 'Unpaid', due_date timestamptz,
  due_timezone text, refunded_at timestamptz, repaid_at timestamptz);
create table public.call_screenings (user_id uuid, created_at timestamptz, updated_at timestamptz);
create table public.pre_screenings (user_id uuid, created_at timestamptz, sent_at timestamptz, graded_at timestamptz, team_decided_at timestamptz,
  team_rejected_at timestamptz, interview_at timestamptz, intake_at timestamptz, coe_read_at timestamptz, ai_retried_at timestamptz);
create table public.income_documents (user_id uuid, created_at timestamptz, analyzed_at timestamptz, decided_at timestamptz, answers_reviewed_at timestamptz);
create table public.borrower_statements (user_id uuid, created_at timestamptz, started_at timestamptz, submitted_at timestamptz);
create table public.document_scans (user_id uuid, created_at timestamptz);
create table public.borrower_evidence (user_id uuid, created_at timestamptz, updated_at timestamptz);
create table public.proof_requests (user_id uuid, created_at timestamptz, submitted_at timestamptz, reviewed_at timestamptz);
create table public.risk_verdicts (user_id uuid, created_at timestamptz);
create table public.linked_account_alerts (user_id uuid, alerted_at timestamptz, auto_rejected_at timestamptz, team_cleared_at timestamptz,
  hold_at timestamptz, hold_released_at timestamptz);
create table public.kyc_identity_matches (user_a uuid, user_b uuid, created_at timestamptz);
create table public.kyc_identities (user_id uuid, fetched_at timestamptz);
create table public.video_call_no_shows (user_id uuid, recorded_at timestamptz);
create table public.fraud_signal_alerts (subject_key text, created_at timestamptz, reviewed_at timestamptz);

create table public.risk_scores (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL,
  score           integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  band            text    NOT NULL CHECK (band IN ('Low','Medium','High','Critical')),
  signal_breakdown jsonb  NOT NULL DEFAULT '{}'::jsonb,
  trigger         text    NOT NULL CHECK (trigger IN ('daily_batch','loan_request','repayment','point_event','manual','signup')),
  computed_at     timestamptz NOT NULL DEFAULT now()
);
-- u(7): rows the risk check wrote before this migration (labelled loan_request), and one signup row.
insert into public.risk_scores (user_id, score, band, trigger) values
  ('00000000-0000-0000-0000-000000000007', 10, 'Low', 'loan_request'),
  ('00000000-0000-0000-0000-000000000007', 12, 'Low', 'loan_request'),
  ('00000000-0000-0000-0000-000000000007', 12, 'Low', 'signup');
create or replace function public.compute_risk_score(p_user_id uuid) returns public.risk_scores language sql as $$
  insert into public.risk_scores (user_id, score, band, trigger) values (p_user_id, 10, 'Low', 'manual') returning * $$;
create or replace function app_private.risk_check_input(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('facts_for', p_user) $$;
-- The function as 20261213170000 left it (so the migration really replaces it).
create or replace function public.risk_check_input_for(p_user uuid) returns jsonb language plpgsql volatile security definer
set search_path to '' as $function$
declare v_id uuid;
begin
  if not exists (select 1 from public.risk_scores r where r.user_id = p_user and r.computed_at > now() - interval '6 hours') then
    begin
      select (public.compute_risk_score(p_user)).id into v_id;
      update public.risk_scores set trigger = 'loan_request' where id = v_id;
    exception when others then
      raise warning 'risk_check_input_for: score refresh failed for %: %', p_user, sqlerrm;
    end;
  end if;
  return app_private.risk_check_input(p_user);
end;
$function$;
\endif

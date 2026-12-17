-- Tests for 20261217220000_electric_bill_always.sql. supabase/tests/papers_last_check.sh electric builds the database
-- (every papers migration as live, then this one twice) and runs it. Everyone here is made up.
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create or replace function pg_temp.u(n int default 1) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.reset(p_since text default '2026-01-01T00:00:00Z') returns void language plpgsql as $$
begin
  delete from public.loans; delete from public.proof_requests; delete from public.paper_sends; delete from public.income_documents;
  delete from public.pre_screenings; delete from public.borrower_evidence; delete from public.evidence_card_attempts; delete from public.pay_landings;
  delete from public.paper_notes; delete from public.no_electric_bill_says; delete from public.loan_checkins; delete from public.document_scans;
  update public.users set is_test = false, market = null, income_type = null, loan_access_status = 'approved';
  perform pg_temp.sw('papers_rule', 'on'); perform pg_temp.sw('proof_guard', '{"on": true}'); perform pg_temp.sw('electric_bill_always', p_since);
  perform set_config('request.jwt.claim.sub', pg_temp.u()::text, false);
  -- the history and the payslips are in: only bills are left to ask
  insert into public.income_documents (user_id, doc_type, extracted) values
    (pg_temp.u(), 'gcash_history', jsonb_build_object('period_start', current_date - 35, 'period_end', current_date - 1));
  insert into public.income_documents (user_id, doc_type, extracted, metrics) values
    (pg_temp.u(), 'payslip', '{"period_start": "2026-11-16", "period_end": "2026-11-30"}', '{"pay_month": {"status": "full"}}');
end $$;
-- the bill rows only: "papers_bill:missing,papers_electric:done"
create or replace function pg_temp.st(p_reason text default 'food') returns text language sql as $$
  select string_agg(x->>'id' || ':' || (x->>'state') || coalesce(':' || (x->>'code'), '') || coalesce(' ' || (x->>'none'), ''), ',' order by o)
  from jsonb_array_elements(public.my_papers(p_reason)->'papers') with ordinality t(x, o) where x->>'id' in ('papers_bill', 'papers_electric') $$;
create or replace function pg_temp.bill(p_key text, p_path text, p_biller text default null, ago interval default '0') returns void language sql as $$
  insert into public.borrower_evidence (user_id, key, value, updated_at)
  values (pg_temp.u(), p_key, jsonb_build_object('readable', true, 'biller', p_biller, 'path', pg_temp.u()::text || '/evidence/' || p_path), now() - ago) $$;
create or replace function pg_temp.tried(p_path text, p_ok boolean, ago interval default '1 minute') returns void language sql as $$
  insert into public.evidence_card_attempts (user_id, card, path, readable, created_at) values (pg_temp.u(), 'bill', pg_temp.u()::text || '/evidence/' || p_path, p_ok, now() - ago) $$;
create or replace function pg_temp.ask_loan(p_n int, p_reason text default 'food', p_at timestamptz default now()) returns text language plpgsql as $$
begin
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
  values (pg_temp.u(p_n), 'LOAN-' || p_n, pg_temp.u(), 60, 'Requested', 'Unpaid', p_at, p_reason);
  return coalesce((select on_hold_reason from public.loans where id = pg_temp.u(p_n)), 'free');
end $$;
create or replace function pg_temp.asked() returns text language sql as $$
  select string_agg(i->>'id' || case when i->>'waiting' = 'true' then '(waiting)' else '' end, ',' order by i->>'id')
  from public.proof_requests p, jsonb_array_elements(p.items) i where p.status in ('open', 'submitted') $$;

-- Two days of the proof guard's own runs, hour by hour (it only acts in the daytime); its last message always got through.
create or replace function pg_temp.two_days() returns void language plpgsql as $$
begin
  for h in 1..49 loop
    perform public.proof_guard_sweep(false, now() + make_interval(hours => h));
    update public.proof_requests set last_call_ok = true where last_call_at is not null;
  end loop;
end $$;

do $t$
begin
  -- 1) who is asked
  perform pg_temp.reset('off');
  perform pg_temp.check('switch off: no row', pg_temp.st(), null);
  perform pg_temp.check('switch off: a bill loan is as before', pg_temp.st('school fees'), 'papers_bill:missing');
  perform pg_temp.check('switch off: a request goes out', pg_temp.ask_loan(201), 'free');
  perform pg_temp.reset('garbage'); perform pg_temp.check('a value we cannot read = off', pg_temp.st(), null);
  perform pg_temp.reset('2026-99-99T00:00:00Z'); perform pg_temp.check('a date that is none = off', pg_temp.st(), null);
  perform pg_temp.reset((now() + interval '1 hour')::text); perform pg_temp.check('a text date without the T = off', pg_temp.st(), null);
  perform pg_temp.reset(to_char(now() at time zone 'UTC' + interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')); perform pg_temp.check('not started yet', pg_temp.st(), null);
  perform pg_temp.reset();
  perform pg_temp.check('on: food asks for it', pg_temp.st(), 'papers_electric:missing offer');
  perform pg_temp.check('on: no reason typed yet', pg_temp.st(null), 'papers_electric:missing offer');
  perform pg_temp.check('on: school fees asks for both', pg_temp.st('school fees'), 'papers_bill:missing,papers_electric:missing offer');
  perform pg_temp.check('on: medicine asks for both', pg_temp.st('medicine'), 'papers_bill:missing,papers_electric:missing offer');
  update public.users set loan_access_status = 'none';
  perform pg_temp.check('not approved yet (sign-up): not asked', app_private.papers_check(pg_temp.u(), 'food')::text ~ 'electric' || '', 'false');
  update public.users set loan_access_status = 'approved', market = 'ID';
  perform pg_temp.check('Indonesia: the form is off', public.my_papers('food')->>'on', 'false');

  -- 2) what counts
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg');
  perform pg_temp.check('sent on its row, company unknown: done', pg_temp.st(), 'papers_electric:done');
  perform pg_temp.check('...it is not the school bill', pg_temp.st('school fees'), 'papers_bill:missing,papers_electric:done');
  perform pg_temp.check('...but it is the bill of a loan for the electric bill', pg_temp.st('pay my electric bill'), 'papers_bill:done,papers_electric:done');
  perform pg_temp.check('...and of one for "my bills"', pg_temp.st('To pay my bills'), 'papers_bill:done,papers_electric:done');
  perform pg_temp.check('...never the prescription', pg_temp.st('medicine'), 'papers_bill:missing,papers_electric:done');
  perform pg_temp.bill('bills:loan_bill', 'bill-2.jpg', 'Sample School');
  perform pg_temp.check('the school bill next to it: both done', pg_temp.st('school fees'), 'papers_bill:done,papers_electric:done');
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-1.jpg', 'MERALCO');
  perform pg_temp.check('a Meralco bill sent as "the bill" does for both', pg_temp.st('electricity'), 'papers_bill:done,papers_electric:done');
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-1.jpg', 'Converge ICT');
  perform pg_temp.check('a wifi bill is not it', pg_temp.st('wifi bill'), 'papers_bill:done,papers_electric:missing offer');
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'MERALCO', '91 days');
  perform pg_temp.check('91 days old: asked again', pg_temp.st(), 'papers_electric:missing offer');

  -- 3) each send
  perform pg_temp.reset(); perform pg_temp.tried('bill-elec-1.jpg', null);
  perform pg_temp.check('being read', pg_temp.st('school fees'), 'papers_bill:missing,papers_electric:reading');
  update public.evidence_card_attempts set created_at = now() - interval '4 minutes';
  perform pg_temp.check('too long: the team looks', pg_temp.st(), 'papers_electric:waiting_team');
  update public.evidence_card_attempts set readable = false;
  perform pg_temp.check('not readable: says so, and "I don''t have one" stays', pg_temp.st(), 'papers_electric:not_enough:unreadable offer');
  perform pg_temp.reset(); perform pg_temp.tried('bill-1.jpg', null);
  perform pg_temp.check('the school bill being read is only that', pg_temp.st('school fees'), 'papers_bill:reading,papers_electric:missing offer');
  perform pg_temp.reset(); perform pg_temp.tried('bill-med-1.jpg', null);
  perform pg_temp.check('the prescription being read is only that', pg_temp.st('medicine'), 'papers_bill:reading,papers_electric:missing offer');
  perform pg_temp.reset(); perform pg_temp.tried('bill-elec-1.jpg', null);
  perform pg_temp.check('the electric one is never the prescription', pg_temp.st('medicine'), 'papers_bill:missing,papers_electric:reading');

  -- 4) "I don't have one"
  perform pg_temp.reset();
  perform pg_temp.check('no words: not saved', public.say_no_electric_bill('  a ')->>'reason', 'say_how');
  perform pg_temp.check('...still missing', pg_temp.st(), 'papers_electric:missing offer');
  perform pg_temp.check('with how they pay: saved', public.say_no_electric_bill(E'I pay my\nlandlord 800')->>'ok', 'true');
  perform pg_temp.check('...a person decides', pg_temp.st(), 'papers_electric:waiting_team said');
  perform pg_temp.check('...the words are the note', (select paper || ': ' || note from public.paper_notes), 'papers_electric: I pay my landlord 800');
  perform pg_temp.check('...the request waits for the team, nothing asked of them', pg_temp.ask_loan(202) || ' ' || pg_temp.asked(), 'awaiting_proof papers_electric(waiting)');
  perform pg_temp.check('...nobody is told to send it', (select status from public.proof_requests), 'submitted');
  update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Emma';
  perform pg_temp.check('the team says fine: done', pg_temp.st(), 'papers_electric:done');
  perform app_private.sync_proof_holds(pg_temp.u());
  perform pg_temp.check('...and the request is back on the board', coalesce((select on_hold_reason from public.loans), 'free'), 'free');
  update public.no_electric_bill_says set said_at = now() - interval '91 days'; update public.proof_requests set reviewed_at = now() - interval '91 days';
  perform pg_temp.check('after 90 days it is asked again', pg_temp.st(), 'papers_electric:missing offer');
  perform pg_temp.reset(); perform public.say_no_electric_bill('Included in my rent');
  insert into public.proof_requests (user_id, items, status, review, reviewed_at, reviewed_by) values (pg_temp.u(), '[{"id": "papers_electric"}]', 'open', 'ask_again', now() + interval '1 second', 'Emma');
  perform pg_temp.check('the team asks again: not settled by the old words', pg_temp.st(), 'papers_electric:missing offer');
  perform pg_temp.reset('off'); perform pg_temp.check('switch off: cannot be said', public.say_no_electric_bill('Included in my rent')->>'reason', 'not_needed');
  perform set_config('request.jwt.claim.sub', '', false);
  perform pg_temp.check('signed out: nothing', public.say_no_electric_bill('Included in my rent')->>'reason', 'signed_out');

  -- 5) an old app sends without it, and links
  perform pg_temp.reset();
  perform pg_temp.check('sent without it: parked and asked for it alone', pg_temp.ask_loan(203) || ' ' || pg_temp.asked(), 'awaiting_proof papers_electric');
  update public.proof_requests set status = 'submitted', submitted_at = now(), files = '[{"item": "papers_electric", "path": "p/x.jpg"}]';
  perform pg_temp.check('sent on the link: waits for the team', pg_temp.st(), 'papers_electric:waiting_team');
  update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Emma';
  perform pg_temp.check('reviewed fine: done', pg_temp.st(), 'papers_electric:done');
  perform pg_temp.check('...and no school bill', pg_temp.st('school fees'), 'papers_bill:missing,papers_electric:done');
  perform pg_temp.reset(); perform pg_temp.ask_loan(204, 'school fees');
  perform pg_temp.check('school fees: asked for both, as two items', pg_temp.asked(), 'papers_bill,papers_electric');
  perform pg_temp.reset(); perform pg_temp.ask_loan(205, 'medicine');
  perform pg_temp.check('medicine: asked for both', pg_temp.asked(), 'papers_bill,papers_electric');
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg');
  perform pg_temp.check('with it: straight to the board', pg_temp.ask_loan(206), 'free');

  -- 6) a request that was open before it was switched on is left alone
  perform pg_temp.reset('off'); perform pg_temp.ask_loan(207, 'food', now() - interval '2 hours');
  perform pg_temp.sw('electric_bill_always', to_char(now() at time zone 'UTC' - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  perform app_private.sync_proof_holds(null);
  perform pg_temp.check('open before: no row, no hold, no link', coalesce(pg_temp.st(), '-') || ' ' || coalesce((select on_hold_reason from public.loans), 'free') || ' ' || (select count(*) from public.proof_requests), '- free 0');
  perform pg_temp.reset('off'); perform pg_temp.ask_loan(208, 'school fees', now() - interval '2 hours');
  perform pg_temp.check('one that waits for its school bill', pg_temp.asked(), 'papers_bill');
  perform pg_temp.sw('electric_bill_always', to_char(now() at time zone 'UTC' - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  perform app_private.sync_proof_holds(null);
  perform pg_temp.check('...is asked for nothing more', pg_temp.asked(), 'papers_bill');
  delete from public.loans; -- cancelled
  perform pg_temp.check('...their next request is asked', pg_temp.st(), 'papers_electric:missing offer');

  -- ...however old it is or gets: 8 days at the switch, and 6 days then but 8 now
  perform pg_temp.reset('off'); perform pg_temp.ask_loan(209, 'food', now() - interval '8 days');
  perform pg_temp.sw('electric_bill_always', to_char(now() at time zone 'UTC' - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  perform app_private.sync_proof_holds(null); perform public.proof_guard_sweep(false, now() + interval '25 hours');
  perform pg_temp.check('open for 8 days: left alone', coalesce(pg_temp.st(), '-') || ' ' || coalesce((select on_hold_reason from public.loans), 'free') || ' ' || (select count(*) from public.proof_requests), '- free 0');
  perform pg_temp.sw('electric_bill_always', to_char(now() at time zone 'UTC' - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  perform app_private.sync_proof_holds(null);
  perform pg_temp.check('turned 7 days after the switch: left alone', coalesce(pg_temp.st(), '-') || ' ' || coalesce((select on_hold_reason from public.loans), 'free') || ' ' || (select count(*) from public.proof_requests), '- free 0');

  -- 6b) the proof guard's clock (reminders 4h and 20h, removed at 24h)
  perform pg_temp.reset(); perform public.say_no_electric_bill('Included in my rent'); perform pg_temp.ask_loan(210);
  perform pg_temp.two_days();
  perform pg_temp.check('said they have none, nobody looked for 2 days: still there, never reminded',
    (select count(*) || ' ' || max(on_hold_reason) from public.loans) || ' ' || (select (reminded_at is null and last_call_at is null and loan_removed_at is null)::text from public.proof_requests), '1 awaiting_proof true');
  perform pg_temp.reset(); perform pg_temp.ask_loan(211);
  perform pg_temp.check('asked on the link, then says they have none...', public.say_no_electric_bill('Included in my rent')->>'ok', 'true');
  perform pg_temp.two_days();
  perform pg_temp.check('...waits for the team, not removed',
    (select count(*) from public.loans) || ' ' || (select status || ' ' || (reminded_at is null and loan_removed_at is null)::text from public.proof_requests), '1 submitted true');
  perform pg_temp.reset(); perform pg_temp.ask_loan(212); perform pg_temp.two_days();
  perform pg_temp.check('nothing at all sent: reminded and then removed, as with any paper',
    (select count(*) from public.loans) || ' ' || (select (reminded_at is not null and last_call_at is not null and loan_removed_at is not null)::text from public.proof_requests), '0 true');

  -- 6c) nobody without a request hears about it
  perform pg_temp.reset(); perform app_private.sync_proof_holds(null); perform public.proof_guard_sweep(false, now() + interval '25 hours');
  perform pg_temp.check('no request: no link', (select count(*)::text from public.proof_requests), '0');

  -- 7) for the team
  perform pg_temp.reset(); perform public.say_no_electric_bill('Included in my rent');
  perform pg_temp.check('the team sees the state and the day',
    (private.screening_papers_for_team(pg_temp.u())->'papers_states'->>'electric') || ' ' || (private.screening_papers_for_team(pg_temp.u())->>'no_electric_bill'),
    'waiting_team ' || to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD'));
  perform pg_temp.reset('off');
  perform pg_temp.check('switch off: no such state', coalesce(private.screening_papers_for_team(pg_temp.u())->'papers_states'->>'electric', '-'), '-');
end $t$;

-- The same names as billPhoto.ts, on real company names
select pg_temp.check('company ' || n, app_private.is_electric_company(n)::text, w::text) from (values
  ('Meralco', true), ('MERALCO', true), ('Visayan Electric', true), ('PELCO II', true), ('Davao Light and Power Co.', true), ('BATELEC I', true),
  ('Maynilad', false), ('Converge ICT Solutions Inc.', false), ('Sample Electric Store', false), ('Sample School', false), ('House', false), ('', false)) v(n, w);
select pg_temp.check('no company', app_private.is_electric_company(null)::text, 'false');
select pg_temp.check('rights ' || f, (has_function_privilege('anon', f, 'execute')::text || has_function_privilege('authenticated', f, 'execute')::text), w) from (values
  ('public.say_no_electric_bill(text)', 'falsetrue'), ('public.save_paper_note(text, text)', 'falsetrue'), ('app_private.electric_bill_asked(uuid)', 'falsefalse'), ('app_private.papers_check(uuid, text)', 'falsefalse')) v(f, w);

select 'FAIL ' || name || ' — ' || detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

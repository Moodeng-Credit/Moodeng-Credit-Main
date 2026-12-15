-- Tests for 20261215230000_papers_before_send.sql (and 20261215250000_papers_gaps.sql, section 9). Run on a throwaway local Postgres, in this order:
--   1. papers_rule.test.sql (its stand-ins, the \else block), then THIS file (more stand-ins, the \else block);
--   2. 20261215170000_proof_guard.sql, 20261215220000_papers_rule.sql, 20261102220000's submit_income_document,
--      then 20261215230000_papers_before_send.sql twice (it must be safe to re-run), 20261215240000_papers_wrong_photo.sql,
--      20261215250000_papers_gaps.sql twice;
--   3. this file with -v run_tests=1.
-- Made-up people only.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.loans; delete from public.proof_requests where token not like 'before%'; delete from public.calls;
  delete from public.paper_passes; delete from public.paper_sends; delete from public.income_documents; delete from public.borrower_statements; delete from public.pre_screenings;
  delete from public.borrower_evidence; delete from public.pay_landings; delete from public.evidence_card_attempts; delete from storage.objects;
  delete from public.telegram_bot_settings where key = 'income_doc_passes'; delete from public.paid_in_cash_says; delete from public.document_scans;
  if to_regclass('public.loan_checkins') is not null then execute 'delete from public.loan_checkins'; end if;
  update public.users set is_test = false, market = null, income_type = null;
  perform pg_temp.sw('papers_rule', 'on');
  perform pg_temp.sw('proof_guard', '{"on": true}');
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.ask_loan(p_user uuid, p_reason text default 'food for the family', p_n int default 200) returns text language plpgsql as $$
begin
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
  values (pg_temp.u(p_n), 'LOAN-' || p_n, p_user, 60, 'Requested', 'Unpaid', now(), p_reason);
  return coalesce((select on_hold_reason from public.loans where id = pg_temp.u(p_n)), 'free');
end $$;
-- A history read (done) for u(n) covering these days, sent `ago` ago.
create or replace function pg_temp.history(n int, p_start date, p_end date, ago interval default '1 hour') returns uuid language sql as $$
  insert into public.income_documents (user_id, doc_type, extracted, created_at)
  values (pg_temp.u(n), 'gcash_history', jsonb_build_object('period_start', p_start, 'period_end', p_end), now() - ago) returning id $$;
create or replace function pg_temp.payslips(n int) returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, extracted, metrics) values
    (pg_temp.u(n), 'payslip', '{"period_start": "2026-11-16", "period_end": "2026-11-30"}', '{"pay_month": {"status": "full", "count": 2}}') $$;
-- The signed-in borrower sends one paper from the form (a file in their folder first). Returns the send's id.
create or replace function pg_temp.send(n int, p_paper text) returns uuid language plpgsql as $$
declare v_path text := pg_temp.u(n)::text || '/' || gen_random_uuid()::text || '-shot.jpg';
begin
  insert into storage.objects (bucket_id, name) values ('income-docs', v_path);
  perform pg_temp.as_user(n);
  return public.submit_my_paper(p_paper, jsonb_build_array(jsonb_build_object('path', v_path, 'name', 'shot.jpg', 'mime', 'image/jpeg', 'size', 1000)), 60, 66);
end $$;
-- The form's view for u(n): "id:state[:code]" per paper, in order.
create or replace function pg_temp.states(n int, p_reason text default 'food') returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(n);
  r := public.my_papers(p_reason);
  if not (r->>'on')::boolean then return 'off'; end if;
  return (select string_agg(x->>'id' || ':' || (x->>'state') || coalesce(':' || (x->>'code'), ''), ',' order by o)
          from jsonb_array_elements(r->'papers') with ordinality t(x, o));
end $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

-- 1) Off, and who is never asked ----------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.sw('papers_rule', 'off');
select pg_temp.check('switch off: {on:false}, the form is as before', pg_temp.states(1) = 'off');
select pg_temp.reset();
select pg_temp.check('signed out: {on:false}', public.my_papers('food')->>'on' = 'false');
update public.users set is_test = true where id = pg_temp.u(1);
select pg_temp.check('a test account: off', pg_temp.states(1) = 'off');
update public.users set is_test = false, market = 'ID' where id = pg_temp.u(1);
select pg_temp.check('Indonesia: off', pg_temp.states(1) = 'off');
update public.users set market = null where id = pg_temp.u(1);
select pg_temp.sw('income_doc_passes', '[{"user": "00000000-0000-0000-0000-000000000001", "from": "2026-01-01", "until": "2099-01-01"}]');
select pg_temp.as_user(1);
select pg_temp.check('a one-person pass: off, and says so', public.my_papers('food') = '{"on": false, "pass": true}'::jsonb);
select pg_temp.reset();
select pg_temp.check('on: every paper with a state', pg_temp.states(1) = 'papers_history:missing,papers_payslips:missing');
select pg_temp.as_user(1);
select pg_temp.check('...and whether a request can wait for a person (proof guard on)', (public.my_papers('food')->>'park')::boolean);

-- 2) The real case: a returning borrower with a 91-day wallet history, no pay paper, asks for $60, types "Okay" -----------
select pg_temp.reset();
select pg_temp.history(1, current_date - 91, current_date - 1) as ignored \gset
select pg_temp.check('91 days long, sent today: history done, payslips missing: not sendable',
  pg_temp.states(1, 'pang-gastos') = 'papers_history:done,papers_payslips:missing');
delete from public.income_documents;
select pg_temp.history(1, current_date - 120, current_date - 30, '91 days') as ignored \gset
select pg_temp.check('sent 91 days ago: both missing: not sendable', pg_temp.states(1, 'pang-gastos') = 'papers_history:missing,papers_payslips:missing');
select pg_temp.check('there is no text way in: my_papers takes only the reason, a send needs a file',
  (select count(*) from pg_proc where proname = 'my_papers' and pronamespace = 'public'::regnamespace and pronargs = 1) = 1
  and pg_temp.err($q$select public.submit_my_paper('papers_payslips', '[]'::jsonb)$q$) = 'send 1 to 6 files');
delete from public.income_documents;
select pg_temp.history(1, current_date - 91, current_date - 1) as ignored \gset
select pg_temp.ask_loan(pg_temp.u(1), 'Okay') as held \gset
select pg_temp.check('...the old app sends it anyway: parked, and the link asks for the payslips only',
  :'held' = 'awaiting_proof'
  and (select items->0->>'id' = 'papers_payslips' and jsonb_array_length(items) = 1 and status = 'open' from public.proof_requests where created_by = 'Papers rule'));

-- 3) A history's 28 days must be inside the last 90 ------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.history(1, '2026-03-01', '2026-04-15') as ignored \gset
select pg_temp.check('a history sent today that covers March: not a month', pg_temp.states(1) = 'papers_history:missing,papers_payslips:done');
insert into public.income_documents (user_id, doc_type, extracted) values (pg_temp.u(1), 'gcash_history', '{"period_end": "2026-12-10"}'), (pg_temp.u(1), 'bank_statement', '{}');
select pg_temp.check('a history with no start date read: no days, not a month', pg_temp.states(1) = 'papers_history:missing,papers_payslips:done'
  and app_private.paper_days_in_window('{}'::jsonb, now()) is null);
select pg_temp.history(1, current_date - 40, current_date - 5) as ignored \gset
select pg_temp.check('one that covers the last weeks: done', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
delete from public.income_documents where doc_type = 'gcash_history';
insert into public.borrower_statements (user_id, status, days_covered, submitted_at) values (pg_temp.u(1), 'complete', 30, now());
select pg_temp.check('the statement step: as before', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');

-- 4) Each send's state ---------------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.send(1, 'papers_history') as h \gset
select pg_temp.check('a send goes through the /documents read (kyc-cross-check income_doc)',
  (select count(*) from public.calls where key = 'http' and id = :'h') = 1 and (select paper from public.paper_sends where doc_id = :'h') = 'papers_history');
update public.income_documents set status = 'pending' where id = :'h';
select pg_temp.check('being read: reading', pg_temp.states(1) = 'papers_history:reading,papers_payslips:missing');
update public.income_documents set created_at = now() - interval '4 minutes' where id = :'h';
select pg_temp.check('over 3 minutes: waiting for the team', pg_temp.states(1) = 'papers_history:waiting_team,papers_payslips:missing');
update public.income_documents set status = 'failed' where id = :'h';
select pg_temp.check('our read failed: waiting for the team', pg_temp.states(1) like 'papers_history:waiting_team,%');
update public.income_documents set status = 'done', verdict = 'resend', resend_reason = 'password_protected' where id = :'h';
select pg_temp.as_user(1);
select pg_temp.check('a locked PDF: says so, with their own send for the password box',
  pg_temp.states(1) like 'papers_history:not_enough:locked_pdf,%' and (public.my_papers('food')->'papers'->0->>'doc')::uuid = :'h');
update public.income_documents set password_at = now(), status = 'processing', verdict = null, resend_reason = null where id = :'h';
select pg_temp.check('...the password opened it: reading again (the 3 minutes start over)', pg_temp.states(1) like 'papers_history:reading,%');
update public.income_documents set status = 'done', doc_type = 'gcash_history', extracted = jsonb_build_object('period_start', current_date - 12, 'period_end', current_date - 1) where id = :'h';
select pg_temp.as_user(1);
select pg_temp.check('12 days: short, with the days',
  pg_temp.states(1) like 'papers_history:not_enough:short_history,%' and (public.my_papers('food')->'papers'->0->>'days')::int = 12);
update public.income_documents set extracted = '{"period_start": "2026-02-01", "period_end": "2026-03-31"}' where id = :'h';
select pg_temp.check('a month, but long ago: old', pg_temp.states(1) like 'papers_history:not_enough:old_history,%');
update public.income_documents set doc_type = 'payslip' where id = :'h';
select pg_temp.check('a payslip sent as the history: wrong paper', pg_temp.states(1) like 'papers_history:not_enough:wrong_paper,%');
update public.income_documents set doc_type = 'gcash_history', verdict = 'resend', resend_reason = 'old_document', extracted = '{"period_start": "2026-01-01", "period_end": "2026-02-01"}' where id = :'h';
select pg_temp.check('sent back by the read as old: old (not "unreadable")', pg_temp.states(1) like 'papers_history:not_enough:old_history,%');
update public.income_documents set resend_reason = 'not_financial' where id = :'h';
select pg_temp.check('sent back as not a money paper: wrong paper', pg_temp.states(1) like 'papers_history:not_enough:wrong_paper,%');
update public.income_documents set resend_reason = 'scanned_pdf' where id = :'h';
select pg_temp.check('sent back as a scan we cannot read: unreadable', pg_temp.states(1) like 'papers_history:not_enough:unreadable,%');
update public.income_documents set verdict = 'needs_review', resend_reason = null, extracted = jsonb_build_object('period_start', current_date - 12, 'period_end', current_date - 1) where id = :'h';
select pg_temp.check('a short history (the read says needs_review): short, with its days', pg_temp.states(1) like 'papers_history:not_enough:short_history,%');
update public.income_documents set verdict = null, doc_type = 'gcash_history', extracted = '{"readable": false}' where id = :'h';
select pg_temp.check('could not be read: unreadable', pg_temp.states(1) like 'papers_history:not_enough:unreadable,%');
update public.income_documents set extracted = jsonb_build_object('period_start', current_date - 35, 'period_end', current_date - 1) where id = :'h';
select pg_temp.check('a month: done (papers_check itself turns it)', pg_temp.states(1) like 'papers_history:done,%');
select pg_temp.send(1, 'papers_payslips') as p \gset
update public.income_documents set status = 'done', doc_type = 'payslip', metrics = '{"pay_month": {"status": "part", "count": 1}}' where id = :'p';
select pg_temp.check('one half of the month (pay_month part, as incomeDocs.ts writes it): half_month', pg_temp.states(1) = 'papers_history:done,papers_payslips:not_enough:half_month');
update public.income_documents set metrics = '{"pay_month": {"status": "full"}}' where id = :'p';
select pg_temp.check('the whole month: done', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.income_documents set decision = 'declined', metrics = '{}' where id = :'p';
select pg_temp.check('the team turned that send down: wrong paper (never why)', pg_temp.states(1) = 'papers_history:done,papers_payslips:not_enough:wrong_paper');

-- Where the pay arrives: waits for the landing to be worked out again after the read.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.payslips(1);
insert into public.pay_landings (user_id, status, payslip_net, payday, checked_at) values (pg_temp.u(1), 'not_landed', 9000, '2026-11-30', now() - interval '1 hour');
select pg_temp.send(1, 'papers_pay_lands') as l \gset
update public.income_documents set status = 'done', doc_type = 'bank_statement', extracted = '{}' where id = :'l';
select pg_temp.check('pay landing not worked out again yet: reading', pg_temp.states(1) like '%papers_pay_lands:reading');
update public.pay_landings set checked_at = now() + interval '1 second';
select pg_temp.check('worked out, still not there: wrong paper', pg_temp.states(1) like '%papers_pay_lands:not_enough:wrong_paper');
update public.pay_landings set status = 'landed';
select pg_temp.check('it landed: the paper is no longer asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');

-- Bill and GScore: the read attempts.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.payslips(1);
select pg_temp.check('a bill reason adds the bill; the reason decides', pg_temp.states(1, 'Meralco bill') = 'papers_history:done,papers_payslips:done,papers_bill:missing'
  and pg_temp.states(1, 'food') = 'papers_history:done,papers_payslips:done');
insert into public.evidence_card_attempts (user_id, card, path) values (pg_temp.u(1), 'bill', 'x');
select pg_temp.check('the bill is being read', pg_temp.states(1, 'Meralco bill') like '%papers_bill:reading');
update public.evidence_card_attempts set readable = false;
select pg_temp.check('the bill could not be read', pg_temp.states(1, 'Meralco bill') like '%papers_bill:not_enough:unreadable');
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'bills:bill', '{"readable": true}');
select pg_temp.check('the bill was read: done', pg_temp.states(1, 'Meralco bill') like '%papers_bill:done');

-- Their own words on the form for "where your pay arrives" (no "I don't have this" there); the /proof link keeps its own.
insert into public.pay_landings (user_id, status, payslip_net, payday, checked_at) values (pg_temp.u(1), 'not_landed', 9000, '2026-11-30', now());
select pg_temp.as_user(1);
select pg_temp.check('pay landing hint: no button the form does not have',
  (select x->>'hint' from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = 'papers_pay_lands') = 'The history of the account your pay goes into, showing your last payday'
  and (select x->>'hint' from jsonb_array_elements(app_private.papers_check(pg_temp.u(1), 'food')) x where x->>'id' = 'papers_pay_lands') like '%I don’t have this%');

-- Funded without the papers in the last 90 days ("Fund anyway"): the backstop does not ask them, nor does the form.
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, status, funded_anyway_loan, funded_anyway_at)
  values (pg_temp.u(1), '[]', 'Papers rule', 'submitted', gen_random_uuid(), now() - interval '10 days');
select pg_temp.check('funded anyway 10 days ago: off', pg_temp.states(1) = 'off');
update public.proof_requests set funded_anyway_at = now() - interval '100 days' where user_id = pg_temp.u(1);
select pg_temp.check('...100 days ago: asked again', pg_temp.states(1) = 'papers_history:missing,papers_payslips:missing');

-- Nothing the team wrote reaches the borrower.
select pg_temp.reset();
select pg_temp.send(1, 'papers_history') as h \gset
update public.income_documents set status = 'done', decision = 'declined', decision_reason = 'looks edited', verdict = 'resend', resend_reason = 'secret note' where id = :'h';
select pg_temp.as_user(1);
select pg_temp.check('only id, label, hint, done, state, code, days, doc',
  not exists (select 1 from jsonb_array_elements(public.my_papers('food')->'papers') x, jsonb_object_keys(x) k
              where k not in ('id', 'label', 'hint', 'done', 'state', 'code', 'days', 'doc'))
  and public.my_papers('food')::text not like '%edited%' and public.my_papers('food')::text not like '%secret%');
select pg_temp.check('someone else''s send is never theirs', pg_temp.states(2) = 'papers_history:missing,papers_payslips:missing');

-- 5) The backstop: no second link for what the form collected ---------------------------------------------------------------
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.payslips(1);
select pg_temp.ask_loan(pg_temp.u(1)) as held \gset
select pg_temp.check('the form collected everything: free, no link', :'held' = 'free'
  and (select count(*) from public.proof_requests where token not like 'before%') = 0);
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.send(1, 'papers_payslips') as p \gset
update public.income_documents set status = 'pending' where id = :'p';
select pg_temp.ask_loan(pg_temp.u(1)) as held \gset
select pg_temp.check('the payslips are still being read: parked for a person, no link, nobody messaged',
  :'held' = 'awaiting_proof'
  and (select status = 'submitted' and items->0->>'id' = 'papers_payslips' from public.proof_requests where created_by = 'Papers rule')
  and (select count(*) from public.calls where key = 'proof_request_send') = 0);
select pg_temp.check('...the team is reminded by the proof guard (a submitted ask on a parked request)',
  exists (select 1 from app_private.proof_guard_rows(now() + interval '1 day') r where r.kind = 'review'));
select pg_temp.reset();
select pg_temp.send(1, 'papers_history') as h \gset
update public.income_documents set status = 'pending' where id = :'h';
select pg_temp.ask_loan(pg_temp.u(1)) as held \gset
select pg_temp.check('history being read, payslips never sent: the link asks for the payslips only',
  :'held' = 'awaiting_proof'
  and (select items = '[{"id": "papers_payslips", "kind": "proof", "label": "Payslips for the whole month", "hint": "Paid twice a month? Send both payslips. A COE with your pay also works"}]'::jsonb
       from public.proof_requests where created_by = 'Papers rule')
  and (select count(*) from public.calls where key = 'proof_request_send') = 1);
select pg_temp.reset();
select pg_temp.send(1, 'papers_history') as h \gset
update public.income_documents set status = 'done', doc_type = 'gcash_history', extracted = jsonb_build_object('period_start', current_date - 12, 'period_end', current_date - 1) where id = :'h';
select pg_temp.ask_loan(pg_temp.u(1)) as held \gset
select pg_temp.check('a send that was not enough is asked again on the link', :'held' = 'awaiting_proof'
  and (select jsonb_array_length(items) = 2 from public.proof_requests where created_by = 'Papers rule'));

-- 6) The bill and GScore read gate ------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.check('papers rule on: the form may send the bill and GScore',
  (public.evidence_card_begin(pg_temp.u(1), 'gscore', pg_temp.u(1)::text || '/evidence/gscore-abc.jpg')->>'ok')::boolean);
select pg_temp.sw('papers_rule', 'off');
select pg_temp.check('off: as before (evidence_dashboard decides)',
  public.evidence_card_begin(pg_temp.u(1), 'gscore', pg_temp.u(1)::text || '/evidence/gscore-abd.jpg')->>'reason' = 'off');

-- 7) Who may call what --------------------------------------------------------------------------------------------------------
select pg_temp.check('borrowers call my_papers and submit_my_paper; visitors cannot',
  has_function_privilege('authenticated', 'public.my_papers(text)', 'execute') and not has_function_privilege('anon', 'public.my_papers(text)', 'execute')
  and has_function_privilege('authenticated', 'public.submit_my_paper(text, jsonb, numeric, numeric)', 'execute')
  and not has_function_privilege('anon', 'public.submit_my_paper(text, jsonb, numeric, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paper_states(uuid, text)', 'execute'));
select pg_temp.check('paper_sends: no borrower access, RLS on',
  not has_table_privilege('authenticated', 'public.paper_sends', 'select') and (select relrowsecurity from pg_class where oid = 'public.paper_sends'::regclass));
select pg_temp.check('evidence_card_begin: still service role only',
  not has_function_privilege('authenticated', 'public.evidence_card_begin(uuid, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.evidence_card_begin(uuid, text, text)', 'execute'));
select pg_temp.reset();
-- 8) The team's pass, and a history with no money in it --------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.send(1, 'papers_history') as h \gset
update public.income_documents set status = 'done', doc_type = 'gcash_history', verdict = 'resend', resend_reason = 'no_income',
  extracted = jsonb_build_object('period_start', current_date - 29, 'period_end', current_date) where id = :'h';
select pg_temp.check('a real history with no money coming in says so, not "wrong paper"', pg_temp.states(1) like 'papers_history:not_enough:no_money,%', pg_temp.states(1));
-- A random photo is saved as failed + resend (not_financial): it must not let the request go out.
select pg_temp.reset();
select pg_temp.send(1, 'papers_history') as h \gset
update public.income_documents set status = 'failed', doc_type = 'other', verdict = 'resend', resend_reason = 'not_financial' where id = :'h';
select pg_temp.check('a random photo: wrong paper, never "our team will check it"', pg_temp.states(1) like 'papers_history:not_enough:wrong_paper,%', pg_temp.states(1));
update public.income_documents set doc_type = null, verdict = 'needs_review', resend_reason = null where id = :'h';
select pg_temp.check('our own failed read still waits for the team', pg_temp.states(1) like 'papers_history:waiting_team,%', pg_temp.states(1));
select pg_temp.reset();
select set_config('test.admin', 'off', false);
select pg_temp.check('only an admin gives a pass', pg_temp.err(format('select public.papers_pass_set(%L, %L)', pg_temp.u(1), 'paid in cash')) = 'Admins only'
  and pg_temp.err(format('select public.papers_pass_get(%L)', pg_temp.u(1))) = 'Admins only');
select set_config('test.admin', 'on', false);
select pg_temp.check('a pass needs a reason', pg_temp.err(format('select public.papers_pass_set(%L, %L)', pg_temp.u(1), '  ')) = 'a reason is needed');
select public.papers_pass_set(pg_temp.u(1), 'paid in cash') as p \gset
select pg_temp.check('the pass shows its reason', :'p'::jsonb->'pass'->>'reason' = 'paid in cash' and (:'p'::jsonb->>'rule_on')::boolean);
select pg_temp.check('with a pass the form asks nothing; someone else is still asked', pg_temp.states(1) = 'off' and pg_temp.states(2) <> 'off');
select pg_temp.check('with a pass the request is not held', pg_temp.ask_loan(pg_temp.u(1)) = 'free');
select pg_temp.check('a pass does not touch the $60 income steps', not exists (select 1 from public.telegram_bot_settings where key = 'income_doc_passes'));
update public.loans set funded_at = now() + interval '1 second';
select pg_temp.check('one loan funded: the pass is used up', pg_temp.states(1) <> 'off');
delete from public.loans;
select public.papers_pass_set(pg_temp.u(1), null) is not null as t \gset
select pg_temp.check('taken back: asked again', pg_temp.states(1) <> 'off');
select public.papers_pass_set(pg_temp.u(1), 'paid in cash') is not null as t \gset
update public.paper_passes set ends_at = now() - interval '1 minute' where cancelled_at is null;
select pg_temp.check('7 days over: asked again', pg_temp.states(1) <> 'off');
select pg_temp.check('paper_passes: no borrower access, RLS on', not has_table_privilege('authenticated', 'public.paper_passes', 'select')
  and not has_function_privilege('anon', 'public.papers_pass_set(uuid, text)', 'execute')
  and (select relrowsecurity from pg_class where oid = 'public.paper_passes'::regclass));
select pg_temp.reset();
select pg_temp.check('a paper that is not a form paper is refused', pg_temp.err($q$select pg_temp.send(1, 'work_id')$q$) = 'unknown paper');

-- 9) The three gaps (20261215250000) ------------------------------------------------------------------------------------------
-- (0) Papers sent on a TEAM proof link. A link for u(n): status, review, items, the items with a FILE, typed answers.
create or replace function pg_temp.link(n int, p_status text, p_review text, p_items text[], p_files text[], p_answers jsonb default '{}',
                                        p_ago interval default '2 days') returns uuid language sql as $$
  insert into public.proof_requests (user_id, items, created_by, status, review, answers, files, created_at, submitted_at, reviewed_at)
  values (pg_temp.u(n), (select jsonb_agg(jsonb_build_object('id', i, 'kind', 'proof', 'label', i)) from unnest(p_items) i), 'Emma', p_status,
          p_review, p_answers,
          coalesce((select jsonb_agg(jsonb_build_object('item', f, 'path', pg_temp.u(n)::text || '/proof/' || f || '-1.jpg', 'name', 'x.jpg')) from unnest(p_files) f), '[]'),
          now() - p_ago, now() - p_ago, case when p_status = 'reviewed' then now() - p_ago end)
  returning id $$;
-- The AI read of one item's file on that link.
create or replace function pg_temp.scan(n int, p_link uuid, p_item text, p_type text, p_extracted jsonb) returns void language sql as $$
  insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, extracted)
  values (pg_temp.u(n), 'proof_request', p_link::text, array[pg_temp.u(n)::text || '/proof/' || p_item || '-1.jpg'], p_type, true, p_extracted) $$;
create or replace function pg_temp.slip(p_start date, p_end date, p_net numeric default 9000) returns jsonb language sql as $$
  select jsonb_build_object('doc_type', 'payslip', 'period_start', p_start, 'period_end', p_end,
    'payslip', jsonb_build_object('employer', 'Sample Foods Inc', 'gross_pay', p_net + 1000, 'net_pay', p_net)) $$;
select pg_temp.reset();
insert into public.pre_screenings (user_id, intake) values (pg_temp.u(1), '{"work": "job", "apphist": {"used": "yes"}}');
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bank', 'cf_payslips', 'cf_bills', 'cf_gscore'], array['cf_bank', 'cf_payslips', 'cf_bills', 'cf_gscore']) as ignored \gset
select pg_temp.check('team link cf_bank / cf_payslips / cf_bills / cf_gscore reviewed fine, files sent: all done',
  pg_temp.states(1, 'Meralco bill') = 'papers_history:done,papers_payslips:done,papers_bill:done,papers_gscore:done',
  pg_temp.states(1, 'Meralco bill'));
select pg_temp.ask_loan(pg_temp.u(1), 'Meralco bill', 301) as held \gset
select pg_temp.check('...the request goes out, no new link', :'held' = 'free' and not exists (select 1 from public.proof_requests where created_by = 'Papers rule'));
select pg_temp.reset();
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bank', 'cf_payslips'], array['cf_bank'], '{"cf_payslips": {"text": "I will send next week"}}') as ignored \gset
select pg_temp.check('reviewed fine, but payslips only typed (no file): payslips still missing',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:missing');
select pg_temp.reset();
select pg_temp.link(1, 'reviewed', 'ok', array['work'], array['work']) as ignored \gset
select pg_temp.check('"work" reviewed fine is not the whole month by itself', pg_temp.states(1) = 'papers_history:missing,papers_payslips:missing');
-- Sent, nobody reviewed yet.
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.link(1, 'submitted', null, array['cf_bank', 'cf_bills'], array['cf_bank'], '{"cf_bills": {"text": "My name is on it"}}') as l \gset
select pg_temp.check('unreviewed link with a history file: waiting for the team, never missing', pg_temp.states(1, 'Meralco bill') like 'papers_history:waiting_team,%');
select pg_temp.check('...the bill with only "My name is on it" typed and no file: still missing', pg_temp.states(1, 'Meralco bill') like '%papers_bill:missing');
select pg_temp.as_user(1);
select pg_temp.check('...for a food loan the form can send (it will wait for the team)', not exists (
  select 1 from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'state' not in ('done', 'waiting_team')));
select pg_temp.ask_loan(pg_temp.u(1), 'food', 302) as held \gset
select pg_temp.check('...a request (food) is parked on that link, no second link', :'held' = 'awaiting_proof'
  and not exists (select 1 from public.proof_requests where created_by = 'Papers rule'));
select pg_temp.scan(1, :'l'::uuid, 'cf_bank', 'gcash_history', jsonb_build_object('period_start', current_date - 12, 'period_end', current_date - 1)) as ignored \gset
select pg_temp.check('...its read shows 12 days: the one thing to fix', pg_temp.states(1) like 'papers_history:not_enough:short_history,%');
update public.document_scans set extracted = jsonb_build_object('period_start', current_date - 35, 'period_end', current_date - 1);
select pg_temp.check('...35 days read: the history is done', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
-- The team sends it back the real way (review_proof_request: open again, reviewed_at set).
update public.proof_requests set status = 'open', review = 'ask_again', reviewed_at = now(), expires_at = now() + interval '7 days' where id = :'l';
select pg_temp.check('...a link the team sent back does not count', pg_temp.states(1) = 'papers_history:missing,papers_payslips:done');
-- (review item 3) They send it again: only the new send's read counts, and a good one is not called a fault.
update public.proof_requests set status = 'submitted', submitted_at = now() + interval '1 second' where id = :'l';
select pg_temp.check('...sent again, the old read only: waiting for the team, no fault named', pg_temp.states(1) = 'papers_history:waiting_team,papers_payslips:done',
  pg_temp.states(1));
update public.document_scans set created_at = now() + interval '2 seconds';
select pg_temp.check('...the new send read as 35 days: done', pg_temp.states(1) = 'papers_history:done,papers_payslips:done', pg_temp.states(1));
-- Payslips on a link.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.link(1, 'submitted', null, array['cf_payslips'], array['cf_payslips']) as l \gset
select pg_temp.scan(1, :'l'::uuid, 'cf_payslips', 'payslip', pg_temp.slip('2026-11-16', '2026-12-15')) as ignored \gset
select pg_temp.check('real case: one payslip 16 Nov to 15 Dec on an unreviewed link: payslips done', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.document_scans set extracted = pg_temp.slip('2026-12-01', '2026-12-15');
select pg_temp.check('one half on the link: the other half asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:not_enough:half_month');
insert into public.income_documents (user_id, doc_type, extracted, metrics) values (pg_temp.u(1), 'payslip', pg_temp.slip('2026-11-16', '2026-11-30'), '{"pay_month": {"status": "part"}}');
select pg_temp.check('the other half sent on /documents: together a month', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
delete from public.income_documents where doc_type = 'payslip';
update public.document_scans set extracted = jsonb_build_object('doc_type', 'payslip', 'slips', jsonb_build_array(
  jsonb_build_object('period_start', '2026-12-01', 'period_end', '2026-12-15', 'net_pay', 9000, 'employer', 'Sample Foods'),
  jsonb_build_object('period_start', '2026-11-16', 'period_end', '2026-11-30', 'net_pay', 9000, 'employer', 'Sample Foods')));
select pg_temp.check('two halves in one file: a month', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.document_scans set extracted = pg_temp.slip(current_date - 110, current_date - 80);
select pg_temp.check('a whole month ending 80 days ago (too old): not this month’s pay', pg_temp.states(1) like 'papers_history:done,papers_payslips:%'
  and pg_temp.states(1) <> 'papers_history:done,papers_payslips:done', pg_temp.states(1));
update public.document_scans set extracted = pg_temp.slip(current_date - 70, current_date - 41);
select pg_temp.check('...ending 41 days ago: still counts', pg_temp.states(1) = 'papers_history:done,papers_payslips:done', pg_temp.states(1));
delete from public.document_scans;
delete from public.proof_requests where id = :'l';
select pg_temp.link(1, 'submitted', null, array['work'], array['work']) as l \gset
select pg_temp.check('"work" with no read yet: not a payslip send (missing)', pg_temp.states(1) = 'papers_history:done,papers_payslips:missing');
select pg_temp.scan(1, :'l'::uuid, 'work', 'payslip', pg_temp.slip('2026-12-01', '2026-12-15')) as ignored \gset
insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, extracted)
  values (pg_temp.u(1), 'proof_request', :'l', array['elsewhere'], 'payslip', true, pg_temp.slip('2026-11-16', '2026-11-30'));
select pg_temp.check('two halves across two scans (one read from "work"): a month', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
-- The sign-up path follows the same result.
select pg_temp.reset();
insert into public.pre_screenings (id, user_id, intake) values (pg_temp.u(901), pg_temp.u(1), '{"work": "job"}');
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bank'], array['cf_bank']) as ignored \gset
select pg_temp.link(1, 'reviewed', 'ok', array['cf_payslips'], array['cf_payslips'], '{}', '3 days') as ignored \gset
select pg_temp.check('pre-screening: nothing missing when the team link has both', public.papers_for_prescreen(pg_temp.u(901))->'missing' = '[]'::jsonb);

-- (a) Lending apps in their own history. A history line u(n) sent: description, printed text.
create or replace function pg_temp.line(n int, p_desc text, p_ago interval default '1 hour') returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, extracted, created_at)
  values (pg_temp.u(n), 'gcash_history', jsonb_build_object('period_start', current_date - 35, 'period_end', current_date - 1,
    'transactions', jsonb_build_array(jsonb_build_object('date', current_date - 3, 'page', 1, 'amount', -500, 'balance', 100,
      'description', p_desc, 'source_text', p_desc || ' 500.00'))), now() - p_ago) $$;
create or replace function pg_temp.said_no(n int) returns void language plpgsql as $$
begin
  insert into public.pre_screenings (user_id, intake) values (pg_temp.u(n), '{"apphist": {"used": "no"}}');
  if to_regclass('public.loan_checkins') is not null then
    execute 'insert into public.loan_checkins (user_id, answers) values ($1, $2)' using pg_temp.u(n), '{"work": "job", "app": {"used": "no"}}'::jsonb;
  end if;
end $$;
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.said_no(1);
select pg_temp.line(1, 'Payment to Atome PH');
select pg_temp.check('an Atome line asks for the GScore although they said no',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:done,papers_gscore:missing'
  and app_private.lending_apps_seen(pg_temp.u(1)) = '{Atome}');
select pg_temp.as_user(1);
select pg_temp.check('...with the same neutral words (nothing about what we saw)',
  (select x->>'label' || ' / ' || (x->>'hint') from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = 'papers_gscore')
  = 'Your GScore / A screenshot of the GScore screen in your GCash app');
delete from public.income_documents where doc_type = 'gcash_history';
select pg_temp.line(1, 'Italian Bistro, Natalia store, credit to account, Loan payment, Moodeng repayment, Cash-in');
select pg_temp.check('"Italian", "credit to account", a bare "loan" and Moodeng are not lending apps',
  app_private.lending_apps_seen(pg_temp.u(1)) = '{}' and pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
delete from public.income_documents where doc_type = 'gcash_history';
select pg_temp.line(1, 'GLoan disbursement');
select pg_temp.line(1, 'Home  Credit installment');
select pg_temp.line(1, 'Payment to GCredit');
select pg_temp.check('several apps, each named once, in list order (and "Home  Credit" with two spaces)',
  app_private.lending_apps_seen(pg_temp.u(1)) = '{GLoan,GCredit,"Home Credit"}');
delete from public.income_documents where doc_type = 'gcash_history';
select pg_temp.line(1, 'Payment to Atome PH', '91 days');
select pg_temp.check('a line sent 91 days ago does not count', app_private.lending_apps_seen(pg_temp.u(1)) = '{}');
update public.income_documents set created_at = now(), decision = 'declined' where doc_type = 'gcash_history';
select pg_temp.check('a declined history does not count', app_private.lending_apps_seen(pg_temp.u(1)) = '{}');
insert into public.borrower_statements (user_id, status, days_covered, submitted_at, lender_names) values (pg_temp.u(1), 'complete', 30, now(), '{Tala,Zuki}');
update public.pre_screenings set intake_reads = '{"gcash": {"history": {"bet": {"lenders": ["Digido", "loan"]}}}}' where user_id = pg_temp.u(1);
-- Tala is also a first name: with no line to look at (these keep only names), it is not counted (review item 6).
select pg_temp.check('the statement step and sign-up read names count only when on our list, Tala only with loan words',
  app_private.lending_apps_seen(pg_temp.u(1)) = '{Digido}');
-- (review item 6) Names that are also people, banks or shops count only with a loan word on the same line.
delete from public.borrower_statements; update public.pre_screenings set intake_reads = null where user_id = pg_temp.u(1);
delete from public.income_documents where doc_type = 'gcash_history';
select pg_temp.line(1, 'Send Money to TALA REYES'); select pg_temp.line(1, 'Transfer to Tonik savings');
select pg_temp.line(1, 'Our Lady of Peace OLP Hospital'); select pg_temp.line(1, 'Payment to SLOAN TRADING');
select pg_temp.line(1, 'Mabilis Cash Padala Center');
select pg_temp.check('a person called Tala, the Tonik bank, OLP hospital, Sloan Trading, Mabilis Cash Padala: none',
  app_private.lending_apps_seen(pg_temp.u(1)) = '{}', app_private.lending_apps_seen(pg_temp.u(1))::text);
select pg_temp.line(1, 'TALA loan repayment'); select pg_temp.line(1, 'Tonik Quick Loan');
select pg_temp.line(1, 'Online Loans Pilipinas'); select pg_temp.line(1, 'GCash G-Loan repayment');
select pg_temp.line(1, 'Peso Loan'); select pg_temp.line(1, 'Una Cash'); select pg_temp.line(1, 'Ok Peso');
select pg_temp.check('with loan words they do; G-Loan, Peso Loan, Una Cash, Ok Peso always',
  app_private.lending_apps_seen(pg_temp.u(1)) = '{GLoan,Tala,PesoLoan,OLP,Tonik,UnaCash,OKPeso}', app_private.lending_apps_seen(pg_temp.u(1))::text);
-- Broken values: never an error, never a hold.
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
insert into public.income_documents (user_id, doc_type, extracted) values
  (pg_temp.u(1), 'gcash_history', '{"transactions": "GLoan"}'), (pg_temp.u(1), 'gcash_history', '{"transactions": [1, null, "GLoan", {"description": 5}]}'),
  (pg_temp.u(1), 'bank_statement', '{"transactions": {"description": "GLoan"}}');
insert into public.pre_screenings (user_id, intake_reads) values (pg_temp.u(1), '"oops"'), (pg_temp.u(1), '{"gcash": [1], "proof": {"history": {"bet": {"lenders": {"a": 1}}}}}');
select pg_temp.check('a broken transactions value: no error, no app, nobody held',
  pg_temp.err($q$select app_private.lending_apps_seen(pg_temp.u(1))$q$) = 'ok'
  and app_private.lending_apps_seen(pg_temp.u(1)) = '{}'
  and pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
select pg_temp.ask_loan(pg_temp.u(1), 'food', 291) as held \gset
select pg_temp.check('...and the request goes out', :'held' = 'free');
-- Everything in (a GScore on file too): still sendable, even with an app in the history.
select pg_temp.reset();
select pg_temp.payslips(1);
insert into public.pre_screenings (user_id, intake) values (pg_temp.u(1), '{"apphist": {"used": "no", "gscore": 640}}');
select pg_temp.line(1, 'GGives payment');
select pg_temp.check('everything in (GScore on file): sendable', pg_temp.states(1) = 'papers_history:done,papers_payslips:done,papers_gscore:done');
select pg_temp.ask_loan(pg_temp.u(1), 'food', 292) as held \gset
select pg_temp.check('...and the request goes out', :'held' = 'free');
select pg_temp.check('team: apps_seen and no cash day', private.screening_papers_for_team(pg_temp.u(1))->'apps_seen' = '["GGives"]'::jsonb
  and private.screening_papers_for_team(pg_temp.u(1))->'paid_in_cash' = 'null'::jsonb);

-- (b) Medicine, hospital and fees. The shared examples (src/test/fixtures/papersBillReasons.json), the same list vitest reads.
\set bill_examples `cat src/test/fixtures/papersBillReasons.json`
create temp table bill_examples as select :'bill_examples'::jsonb as j;
select pg_temp.check('every medical example is a medical bill',
  (select bool_and(app_private.papers_reason_is_bill(r) and app_private.papers_reason_is_medical(r)) from bill_examples, jsonb_array_elements_text(j->'medical') r),
  (select string_agg(r, ' | ') from bill_examples, jsonb_array_elements_text(j->'medical') r where not (app_private.papers_reason_is_bill(r) and app_private.papers_reason_is_medical(r))));
select pg_temp.check('every bill example is a bill, not medical',
  (select bool_and(app_private.papers_reason_is_bill(r) and not app_private.papers_reason_is_medical(r)) from bill_examples, jsonb_array_elements_text(j->'bill') r),
  (select string_agg(r, ' | ') from bill_examples, jsonb_array_elements_text(j->'bill') r where not (app_private.papers_reason_is_bill(r) and not app_private.papers_reason_is_medical(r))));
select pg_temp.check('no not-a-bill example is a bill (school allowance, fare, Italian…)',
  (select not bool_or(app_private.papers_reason_is_bill(r)) from bill_examples, jsonb_array_elements_text(j->'not_bill') r),
  (select string_agg(r, ' | ') from bill_examples, jsonb_array_elements_text(j->'not_bill') r where app_private.papers_reason_is_bill(r)));
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.as_user(1);
select pg_temp.check('a medicine loan: the prescription or hospital bill, marked medical',
  (select x->>'label' || ' / ' || (x->>'hint') || ' / ' || (x->>'kind') from jsonb_array_elements(public.my_papers('Medicine for my mother')->'papers') x where x->>'id' = 'papers_bill')
  = 'The prescription or hospital bill / A photo of what this loan will pay for / medical');
select pg_temp.check('a Meralco loan: the bill as before, no kind',
  (select x->>'label' || coalesce(x->>'kind', '') from jsonb_array_elements(public.my_papers('Meralco bill')->'papers') x where x->>'id' = 'papers_bill') = 'The bill');
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'bills:bill', '{"readable": true}');
select pg_temp.check('an electricity bill on file does not count for medicine', pg_temp.states(1, 'Medicine for my mother') like '%papers_bill:missing'
  and pg_temp.states(1, 'Meralco bill') like '%papers_bill:done');
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'need:loan_paper', '{"readable": true, "kind": "prescription"}');
select pg_temp.check('the prescription read: done (and the team sees it)', pg_temp.states(1, 'Medicine for my mother') like '%papers_bill:done'
  and (private.screening_papers_for_team(pg_temp.u(1))->>'medical_paper')::boolean);
delete from public.borrower_evidence where key = 'bills:bill';
select pg_temp.check('...and the medical paper never counts as their bill for a Meralco or fee loan',
  pg_temp.states(1, 'Meralco bill') like '%papers_bill:missing' and pg_temp.states(1, 'Passport fee') like '%papers_bill:missing');

-- (c) Paid in cash.
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select public.say_paid_in_cash() as tap \gset
select pg_temp.check('signed out: refused, nothing saved', :'tap'::jsonb = '{"ok": false, "reason": "signed_out"}'::jsonb
  and not exists (select 1 from public.paid_in_cash_says));
select pg_temp.as_user(1);
select public.say_paid_in_cash() as tap \gset
select pg_temp.check('no pay landing worked out (no pay row): no effect, nothing saved', :'tap'::jsonb->>'reason' = 'not_needed'
  and not exists (select 1 from public.paid_in_cash_says));
insert into public.pay_landings (user_id, status, payslip_net, payday, checked_at) values (pg_temp.u(1), 'landed', 9000, '2026-11-30', now());
select public.say_paid_in_cash() as tap \gset
select pg_temp.check('their pay landed: no effect, nothing saved', :'tap'::jsonb->>'reason' = 'not_needed' and not exists (select 1 from public.paid_in_cash_says));
update public.pay_landings set status = 'not_landed';
select pg_temp.check('before the tap: the pay row is missing, not sendable', pg_temp.states(1) = 'papers_history:done,papers_payslips:done,papers_pay_lands:missing');
select pg_temp.as_user(1);
select public.say_paid_in_cash() as tap \gset
select pg_temp.check('the tap: ok, saved for them only', :'tap'::jsonb = '{"ok": true}'::jsonb
  and (select count(*) = 1 and bool_and(user_id = pg_temp.u(1)) from public.paid_in_cash_says));
select pg_temp.check('...the pay row waits for the team', pg_temp.states(1) = 'papers_history:done,papers_payslips:done,papers_pay_lands:waiting_team');
select pg_temp.check('...the team sees the day (Manila)', private.screening_papers_for_team(pg_temp.u(1))->>'paid_in_cash' = to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD'));
select pg_temp.ask_loan(pg_temp.u(1), 'food', 293) as held \gset
select pg_temp.check('...the request is parked for a person, no link sent', :'held' = 'awaiting_proof'
  and (select status = 'submitted' and items->0->>'id' = 'papers_pay_lands' from public.proof_requests where created_by = 'Papers rule')
  and not exists (select 1 from public.calls where key = 'proof_request_send'));
update public.paid_in_cash_says set said_at = now() - interval '91 days';
select pg_temp.check('after 90 days it no longer counts', pg_temp.states(1) like '%papers_pay_lands:missing');
-- Never unlocks a missing history.
select pg_temp.reset();
select pg_temp.payslips(1);
insert into public.pay_landings (user_id, status, payslip_net, payday, checked_at) values (pg_temp.u(1), 'not_landed', 9000, '2026-11-30', now());
select pg_temp.as_user(1);
select public.say_paid_in_cash() as ignored \gset
select pg_temp.check('cash said, no history: the history is still missing, not sendable',
  pg_temp.states(1) = 'papers_history:missing,papers_payslips:done,papers_pay_lands:waiting_team');
select pg_temp.ask_loan(pg_temp.u(1), 'food', 294) as held \gset
select pg_temp.check('...the request gets a link asking for the history only', :'held' = 'awaiting_proof'
  and (select status = 'open' and jsonb_array_length(items) = 1 and items->0->>'id' = 'papers_history' from public.proof_requests where created_by = 'Papers rule'));
select pg_temp.check('say_paid_in_cash: borrowers only, not anon; the table is closed',
  has_function_privilege('authenticated', 'public.say_paid_in_cash()', 'execute')
  and not has_function_privilege('anon', 'public.say_paid_in_cash()', 'execute')
  and not has_table_privilege('authenticated', 'public.paid_in_cash_says', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.paid_in_cash_says'::regclass)
  and not has_function_privilege('authenticated', 'app_private.lending_apps_seen(uuid)', 'execute'));

-- (3b) A pay landing we cannot settle ('unclear') is asked, with its dates.
select pg_temp.reset();
select pg_temp.history(1, current_date - 40, current_date - 12) as ignored \gset
select pg_temp.payslips(1);
create or replace function pg_temp.manila(n int) returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date - n $$;
insert into public.pay_landings (user_id, status, payslip_net, payday, checked_at) values (pg_temp.u(1), 'unclear', 9000, pg_temp.manila(10), now() - interval '1 hour');
select pg_temp.check('unclear, payday 10 days ago, the history stops before it: asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done,papers_pay_lands:missing',
  pg_temp.states(1));
select pg_temp.as_user(1);
select pg_temp.check('...the hint names the dates (form)',
  (select x->>'hint' from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = 'papers_pay_lands')
    = 'The history of the account your pay goes into, from ' || to_char(pg_temp.manila(10), 'FMDD Mon') || ' to today',
  (select x->>'hint' from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = 'papers_pay_lands'));
select pg_temp.check('...and the /proof link keeps "I don’t have this"',
  (select x->>'hint' from jsonb_array_elements(app_private.papers_check(pg_temp.u(1), 'food')) x where x->>'id' = 'papers_pay_lands') like 'The history of the account your pay goes into, from % to today. Paid in cash? Tap “I don’t have this”%');
select pg_temp.ask_loan(pg_temp.u(1), 'food', 303) as held \gset
select pg_temp.check('...a request is held for it (papers_ask asks it)', :'held' <> 'free'
  and exists (select 1 from public.proof_requests r, jsonb_array_elements(r.items) i where r.created_by = 'Papers rule' and i->>'id' = 'papers_pay_lands'), :'held');
delete from public.proof_requests; delete from public.loans;
update public.pay_landings set payday = pg_temp.manila(2);
select pg_temp.check('payday 2 days ago: too soon, not asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.pay_landings set payday = pg_temp.manila(61);
select pg_temp.check('payday 61 days ago (an old row): not asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.pay_landings set payday = pg_temp.manila(60);
select pg_temp.check('payday 60 days ago: asked', pg_temp.states(1) like '%papers_pay_lands:missing');
update public.pay_landings set payday = pg_temp.manila(10);
select pg_temp.as_user(1);
select public.say_paid_in_cash()->>'ok' as cash \gset
select pg_temp.check('"I’m paid in cash" works on this row: waiting for the team', :'cash' = 'true' and pg_temp.states(1) like '%papers_pay_lands:waiting_team');
delete from public.paid_in_cash_says;
-- They send a history that stops before payday + 7: too old for this one.
select pg_temp.send(1, 'papers_pay_lands') as l \gset
update public.income_documents set status = 'done', doc_type = 'gcash_history',
  extracted = jsonb_build_object('period_start', pg_temp.manila(30), 'period_end', pg_temp.manila(9)) where id = :'l';
update public.pay_landings set checked_at = now() + interval '1 second';
select pg_temp.check('a history that stops 1 day after payday: old_history', pg_temp.states(1) like '%papers_pay_lands:not_enough:old_history', pg_temp.states(1));
-- The right dates: being read until the pay landing is worked out again (never free in between), then gone.
update public.pay_landings set checked_at = now() - interval '1 hour';
update public.income_documents set extracted = jsonb_build_object('period_start', pg_temp.manila(30), 'period_end', pg_temp.manila(0)),
  created_at = now() - interval '1 minute' where id = :'l';
select pg_temp.check('the right dates sent, landing not worked out again yet: being read, not free', pg_temp.states(1) like '%papers_pay_lands:reading', pg_temp.states(1));
select pg_temp.ask_loan(pg_temp.u(1), 'food', 304) as held \gset
select pg_temp.check('...a request then waits (not let out on a history that may not hold the pay)', :'held' <> 'free', :'held');
delete from public.proof_requests; delete from public.loans;
update public.pay_landings set checked_at = now();
select pg_temp.check('...worked out again, still unclear (no pay to see by +3): no longer asked, the same day', pg_temp.states(1) = 'papers_history:done,papers_payslips:done', pg_temp.states(1));
update public.pay_landings set status = 'not_landed';
select pg_temp.check('...worked out again as not landed: asked as before', pg_temp.states(1) like '%papers_pay_lands:not_enough:wrong_paper', pg_temp.states(1));
update public.pay_landings set status = 'unclear';
delete from public.income_documents where id = :'l';
insert into public.document_scans (user_id, origin, doc_type, extracted, created_at) values (pg_temp.u(1), 'statement', 'bank_statement',
  jsonb_build_object('period_start', pg_temp.manila(20), 'period_end', pg_temp.manila(5)), now() - interval '1 hour');
-- (review item 8) The same days as payLanding.ts: payday to payday + 7. A history ending payday + 5 is not enough here
-- either, so it can never fall between the two.
select pg_temp.check('a statement-step read ending payday + 5: still asked', pg_temp.states(1) like '%papers_pay_lands:missing', pg_temp.states(1));
update public.document_scans set extracted = jsonb_build_object('period_start', pg_temp.manila(20), 'period_end', pg_temp.manila(3));
select pg_temp.check('a statement-step read covering payday to payday + 7: not asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.pay_landings set payday = pg_temp.manila(4);
update public.document_scans set extracted = jsonb_build_object('period_start', pg_temp.manila(20), 'period_end', pg_temp.manila(0));
select pg_temp.check('payday 4 days ago, a history to today: covered (today comes before payday + 7)', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.pay_landings set payday = pg_temp.manila(10);
delete from public.document_scans;
insert into public.borrower_statements (user_id, status, days_covered, submitted_at, date_from, date_to) values (pg_temp.u(1), 'partial', 10, now() - interval '1 hour', pg_temp.manila(15), pg_temp.manila(3));
select pg_temp.check('a finished statement covering those days: not asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
delete from public.borrower_statements;
-- Bank A payslip, only a bank B history covers payday (payLanding.ts says unclear): asked, not let through.
select pg_temp.history(1, pg_temp.manila(30), pg_temp.manila(1), '2 hours') as ignored \gset
select pg_temp.check('a covering history without the bank named: not asked', pg_temp.states(1) = 'papers_history:done,papers_payslips:done');
update public.pay_landings set detail = 'The payslip says it is paid to BDO; the history around payday is GCash. Ask for their BDO history.';
select pg_temp.check('payslip paid to BDO, only a GCash history covers payday: asked', pg_temp.states(1) like '%papers_pay_lands:missing', pg_temp.states(1));
update public.pay_landings set status = 'no_history', detail = null;
select pg_temp.as_user(1);
select pg_temp.check('other statuses are not asked, and "paid in cash" saves nothing',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:done' and public.say_paid_in_cash()->>'reason' = 'not_needed'
  and not exists (select 1 from public.paid_in_cash_says));
select pg_temp.check('pay_lands_from is not for borrowers', not has_function_privilege('authenticated', 'app_private.pay_lands_from(uuid)', 'execute'));


-- 10) The review's findings (20261215250000, second pass) ------------------------------------------------------------------
-- (1) An older unreviewed link next to a newer reviewed one: the paper on the older link waits for the team (never asked
-- again) and the request is PARKED for the team (it used to go out).
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.link(1, 'submitted', null, array['cf_payslips'], array['cf_payslips'], '{}', '5 days') as ignored \gset
select pg_temp.link(1, 'reviewed', 'ok', array['q_company'], array[]::text[], '{"q_company": {"text": "Sample Foods"}}', '1 day') as ignored \gset
select pg_temp.check('older unreviewed link + newer reviewed one: the payslips wait for the team',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:waiting_team', pg_temp.states(1));
select pg_temp.ask_loan(pg_temp.u(1), 'food', 401) as held \gset
select pg_temp.check('...the request is parked on a new "sent" link (nothing asked of them)', :'held' = 'awaiting_proof'
  and (select status = 'submitted' and items @> '[{"id": "papers_payslips"}]' from public.proof_requests where created_by = 'Papers rule')
  and not exists (select 1 from public.calls where key = 'proof_request_send'), :'held');
-- "Paid in cash" with an older unreviewed link (S11b): parked too.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
select pg_temp.payslips(1);
insert into public.pay_landings (user_id, status, payday, checked_at) values (pg_temp.u(1), 'not_landed', current_date - 10, now());
select pg_temp.link(1, 'submitted', null, array['work'], array['work'], '{}', '6 days') as ignored \gset
select pg_temp.link(1, 'reviewed', 'ok', array['q_job'], array[]::text[], '{"q_job": {"text": "Cook"}}', '1 day') as ignored \gset
select pg_temp.as_user(1);
select public.say_paid_in_cash()->>'ok' as cash \gset
select pg_temp.ask_loan(pg_temp.u(1), 'food', 402) as held \gset
select pg_temp.check('"paid in cash" with an older unreviewed link: parked', :'cash' = 'true' and :'held' = 'awaiting_proof', :'held');
-- A newer link the guard really parks on (open, not answered): papers_ask stands down, the request is parked on it.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
insert into public.proof_requests (user_id, items, created_by, status, created_at) values (pg_temp.u(1), '[{"id": "q_x", "kind": "question"}]', 'Emma', 'open', now() - interval '1 hour');
select pg_temp.ask_loan(pg_temp.u(1), 'food', 403) as held \gset
select pg_temp.check('newest link open: parked on it, no second link', :'held' = 'awaiting_proof'
  and not exists (select 1 from public.proof_requests where created_by = 'Papers rule'), :'held');
-- ...and when the team reviews THAT link fine, the papers rule asks for the payslips before the guard lets it out.
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now() where created_by = 'Emma';
select pg_temp.check('...reviewed fine while the payslips are missing: still parked, the payslips asked on a new link',
  (select on_hold_reason from public.loans where id = pg_temp.u(403)) = 'awaiting_proof'
  and (select status = 'open' and items @> '[{"id": "papers_payslips"}]' from public.proof_requests where created_by = 'Papers rule')
  and not exists (select 1 from public.calls where key = 'proof_back_on_board'),
  (select on_hold_reason from public.loans where id = pg_temp.u(403)));
-- The papers rule's own "sent" link reviewed fine by the team: the papers it held are done, the request goes back.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date - 1) as ignored \gset
select pg_temp.link(1, 'submitted', null, array['cf_payslips'], array['cf_payslips'], '{}', '5 days') as ignored \gset
select pg_temp.link(1, 'reviewed', 'ok', array['q_company'], array[]::text[], '{"q_company": {"text": "Sample Foods"}}', '1 day') as ignored \gset
select pg_temp.ask_loan(pg_temp.u(1), 'food', 404) as held \gset
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now() where created_by = 'Papers rule';
select pg_temp.check('...the team ticks the papers rule''s waiting link: done, back on the board',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:done'
  and (select on_hold_reason from public.loans where id = pg_temp.u(404)) is null, pg_temp.states(1));

-- (1) Property: for many mixes of older / newer links, their states, reviews, files and "paid in cash", a request is
-- never let out while a paper is not done; and when it is parked, a link it is parked on exists.
create or replace function pg_temp.mix(p_seed int) returns text language plpgsql as $$
declare
  st text[] := array['none', 'open', 'open_expired', 'submitted', 'reviewed_ok', 'sent_back', 'resent'];
  it text[] := array['cf_payslips', 'cf_bank', 'work', 'q_job', 'remittance', 'p_ab12cd', 'papers_payslips'];
  a int; b int; ia int; ib int; v_files boolean; v_cash boolean; v_hist boolean; v_slips boolean;
  v_hold text; v_rows jsonb; v_free boolean;
begin
  perform pg_temp.reset();
  a := 1 + (p_seed % 7); b := 1 + ((p_seed / 7) % 7); ia := 1 + ((p_seed / 49) % 7); ib := 1 + ((p_seed / 343) % 7);
  v_files := (p_seed / 2401) % 2 = 0; v_cash := (p_seed / 4802) % 2 = 0;
  v_hist := abs(hashint4(p_seed)) % 3 <> 0; v_slips := abs(hashint4(p_seed + 7)) % 4 <> 0;
  if v_hist then perform pg_temp.history(1, current_date - 35, current_date); end if;
  if v_slips then perform pg_temp.payslips(1); end if;
  if v_cash then
    insert into public.pay_landings (user_id, status, payday, checked_at) values (pg_temp.u(1), 'not_landed', current_date - 10, now());
    perform pg_temp.as_user(1); perform public.say_paid_in_cash();
  end if;
  for i in 1 .. 2 loop
    continue when (case i when 1 then st[a] else st[b] end) = 'none';
    insert into public.proof_requests (user_id, items, created_by, status, review, files, answers, created_at, sent_at, submitted_at, reviewed_at, expires_at)
    select pg_temp.u(1), jsonb_build_array(jsonb_build_object('id', x.item, 'kind', 'proof', 'label', x.item)), 'Emma',
           case x.s when 'open' then 'open' when 'open_expired' then 'open' when 'sent_back' then 'open' when 'reviewed_ok' then 'reviewed' else 'submitted' end,
           case x.s when 'reviewed_ok' then 'ok' when 'sent_back' then 'ask_again' when 'resent' then 'ask_again' end,
           case when v_files and x.s not in ('open', 'open_expired') then jsonb_build_array(jsonb_build_object('item', x.item, 'path', 'tok/' || i || '.jpg')) else '[]'::jsonb end,
           case when not v_files and x.s not in ('open', 'open_expired') then jsonb_build_object(x.item, jsonb_build_object('text', 'typed')) else '{}'::jsonb end,
           now() - x.ago, now() - x.ago,
           case when x.s in ('submitted', 'reviewed_ok', 'resent') then now() - x.ago + interval '1 hour' end,
           case when x.s in ('reviewed_ok', 'sent_back', 'resent') then now() - x.ago + interval '30 minutes' end,
           case when x.s = 'open_expired' then now() - interval '1 hour' else now() + interval '7 days' end
    from (select case i when 1 then st[a] else st[b] end as s, case i when 1 then it[ia] else it[ib] end as item,
                 case i when 1 then interval '6 days' else interval '2 days' end as ago) x;
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
  v_hold := pg_temp.ask_loan(pg_temp.u(1), 'food', 500);
  perform pg_temp.as_user(1);
  v_rows := public.my_papers('food')->'papers';
  v_free := v_hold = 'free';
  if v_free and exists (select 1 from jsonb_array_elements(v_rows) x where x->>'state' <> 'done') then
    return 'LET OUT with ' || (select string_agg(x->>'id' || ':' || (x->>'state'), ',') from jsonb_array_elements(v_rows) x where x->>'state' <> 'done')
           || ' links ' || st[a] || '/' || it[ia] || ' + ' || st[b] || '/' || it[ib] || ' files=' || v_files || ' cash=' || v_cash;
  end if;
  if not v_free and not app_private.papers_link_parks(pg_temp.u(1)) then
    return 'PARKED with no link to park on: ' || st[a] || '/' || it[ia] || ' + ' || st[b] || '/' || it[ib];
  end if;
  return null;
end $$;
select coalesce(string_agg(r, ' || '), '') as mix_fail, count(r) as mix_fails from (
  select pg_temp.mix(g) as r from generate_series(0, 9603, 5) g) t \gset
select pg_temp.check('property: ~1900 mixes of old/new links, states, reviews, files, typed text and paid in cash: never free unless every row is done',
  :'mix_fails' = 0, left(:'mix_fail', 600));

-- (2) A history sent on a team link waits until the pay landing is worked out again with it (S4).
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.history(1, current_date - 35, current_date - 30, '3 days') as ignored \gset
insert into public.pay_landings (user_id, status, payday, checked_at) values (pg_temp.u(1), 'unclear', pg_temp.manila(10), now() - interval '3 days');
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bank'], array['cf_bank'], '{}', '1 day') as l \gset
select pg_temp.scan(1, :'l'::uuid, 'cf_bank', 'bank_statement', jsonb_build_object('period_start', current_date - 40, 'period_end', current_date)) as ignored \gset
select pg_temp.check('a team-link history newer than the landing: "where your pay arrives" waits for the team',
  pg_temp.states(1) like '%papers_pay_lands:waiting_team', pg_temp.states(1));
update public.proof_requests set status = 'submitted', review = null, reviewed_at = null;
select pg_temp.check('...the same before it is reviewed', pg_temp.states(1) like '%papers_pay_lands:waiting_team', pg_temp.states(1));
update public.pay_landings set checked_at = now() + interval '1 second';
select pg_temp.check('...worked out again with it (still unclear): the link history covers payday, not asked',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:done', pg_temp.states(1));

-- ...no read of it at all (document_scans off, or the copy read failed): still waiting for a person, never asked
-- again; the papers rule's "sent" link holds it, and the team ticking that link settles it (a person's decision).
select pg_temp.reset();
select pg_temp.payslips(1);
select pg_temp.history(1, current_date - 35, current_date - 30, '3 days') as ignored \gset
insert into public.pay_landings (user_id, status, payday, checked_at) values (pg_temp.u(1), 'unclear', pg_temp.manila(10), now() - interval '3 days');
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bank'], array['cf_bank'], '{}', '1 day') as ignored \gset
select pg_temp.check('a team-link history with no read: "where your pay arrives" waits for the team',
  pg_temp.states(1) like '%papers_pay_lands:waiting_team', pg_temp.states(1));
select pg_temp.ask_loan(pg_temp.u(1), 'food', 405) as held \gset
select pg_temp.check('...the request is parked on the papers rule''s "sent" link, marked waiting', :'held' = 'awaiting_proof'
  and (select status = 'submitted' and items @> '[{"id": "papers_pay_lands", "waiting": true}]' from public.proof_requests where created_by = 'Papers rule'), :'held');
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now() where created_by = 'Papers rule';
select pg_temp.check('...the team ticks it: done, back on the board',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:done,papers_pay_lands:done'
  and (select on_hold_reason from public.loans where id = pg_temp.u(405)) is null, pg_temp.states(1));
-- (7) A team link reviewed fine with an item left empty (no file, nothing typed): not that paper.
select pg_temp.reset();
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bank', 'cf_payslips'], array['cf_bank']) as ignored \gset
select pg_temp.check('cf_bank with a file, cf_payslips left empty, reviewed fine: history done, payslips missing',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:missing', pg_temp.states(1));
update public.proof_requests set created_by = 'Papers rule';
select pg_temp.check('...the same on the papers rule''s own asking link (not a "sent" one)',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:missing', pg_temp.states(1));

-- (3) Faults only when the read shows them (S9c, S9d).
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
select pg_temp.link(1, 'submitted', null, array['cf_payslips'], array['cf_payslips']) as l \gset
select pg_temp.scan(1, :'l'::uuid, 'cf_payslips', 'payslip', '{"currency": "PHP", "period_start": "2026-08-01", "period_end": "2026-08-31", "payslip": {"net_pay": 18000}}') as ignored \gset
select pg_temp.check('a whole August payslip (over 75 days old): waiting for the team, never "one half"',
  pg_temp.states(1) = 'papers_history:done,papers_payslips:waiting_team', pg_temp.states(1));
update public.document_scans set extracted = jsonb_build_object('currency', 'USD', 'period_start', current_date - 30, 'period_end', current_date - 1, 'payslip', '{"net_pay": 900}'::jsonb);
select pg_temp.check('a dollar payslip (abroad): waiting for the team', pg_temp.states(1) = 'papers_history:done,papers_payslips:waiting_team', pg_temp.states(1));
update public.document_scans set extracted = jsonb_build_object('currency', 'PHP', 'period_start', current_date - 15, 'period_end', current_date - 1, 'payslip', '{"net_pay": 9000}'::jsonb);
select pg_temp.check('a recent peso half-month: the one thing to fix is the other half', pg_temp.states(1) = 'papers_history:done,papers_payslips:not_enough:half_month', pg_temp.states(1));

-- (7) remittance and the team's own p_… items with a file: waiting for the team, never asked blindly, never "done".
select pg_temp.reset();
select pg_temp.link(1, 'submitted', null, array['p_ab12cd'], array['p_ab12cd']) as ignored \gset
select pg_temp.check('a p_… item with a file, sent: history and payslips wait for the team',
  pg_temp.states(1) = 'papers_history:waiting_team,papers_payslips:waiting_team', pg_temp.states(1));
select pg_temp.reset();
select pg_temp.link(1, 'reviewed', 'ok', array['remittance'], array['remittance']) as l \gset
select pg_temp.check('remittance with a file, reviewed fine: waiting for the team, not done',
  pg_temp.states(1) = 'papers_history:waiting_team,papers_payslips:waiting_team', pg_temp.states(1));
select pg_temp.scan(1, :'l'::uuid, 'remittance', 'other', '{"readable": true}') as ignored \gset
select pg_temp.check('...its read says it is neither: asked', pg_temp.states(1) = 'papers_history:missing,papers_payslips:missing', pg_temp.states(1));
select pg_temp.reset();
select pg_temp.link(1, 'reviewed', 'ok', array['remittance'], array[]::text[], '{"remittance": {"text": "sent by my sister"}}') as l \gset
select pg_temp.check('remittance typed only: asked', pg_temp.states(1) = 'papers_history:missing,papers_payslips:missing', pg_temp.states(1));

-- (10) Reviewed fine with typed text only: not done. "I can't get this" ticked ok by the team: a person's decision, done.
select pg_temp.reset();
select pg_temp.link(1, 'reviewed', 'ok', array['wallet', 'papers_payslips'], array[]::text[],
  '{"wallet": {"text": "my gcash is 0917"}, "papers_payslips": {"text": "I can''t get it from HR", "missing": true}}') as ignored \gset
select pg_temp.check('wallet typed only: missing; payslips "I can''t get this" ticked ok: done',
  pg_temp.states(1) = 'papers_history:missing,papers_payslips:done', pg_temp.states(1));

-- (10) The electricity bill and the medical paper never stand in for each other (S12).
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
update public.users set income_type = 'none' where id = pg_temp.u(1);
insert into public.evidence_card_attempts (user_id, card, path, readable, created_at) values (pg_temp.u(1), 'bill', pg_temp.u(1)::text || '/evidence/bill-a1.jpg', true, now() - interval '10 minutes');
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'bills:bill', '{"status": "read", "readable": true}');
select pg_temp.check('an electricity bill read 10 minutes ago, then "gamot ni lola": the prescription is missing',
  pg_temp.states(1, 'gamot ni lola') = 'papers_history:done,papers_bill:missing', pg_temp.states(1, 'gamot ni lola'));
select pg_temp.check('...and for a Meralco bill loan it is done', pg_temp.states(1, 'Meralco bill') = 'papers_history:done,papers_bill:done');
delete from public.evidence_card_attempts; delete from public.borrower_evidence;
insert into public.evidence_card_attempts (user_id, card, path, readable, created_at) values (pg_temp.u(1), 'bill', pg_temp.u(1)::text || '/evidence/bill-med-a1.jpg', null, now() - interval '1 minute');
select pg_temp.check('a prescription being read: the medical row is reading, the Meralco row missing',
  pg_temp.states(1, 'gamot ni lola') = 'papers_history:done,papers_bill:reading' and pg_temp.states(1, 'Meralco bill') = 'papers_history:done,papers_bill:missing',
  pg_temp.states(1, 'gamot ni lola') || ' / ' || pg_temp.states(1, 'Meralco bill'));
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
update public.users set income_type = 'none' where id = pg_temp.u(1);
select pg_temp.link(1, 'reviewed', 'ok', array['cf_bills'], array['cf_bills']) as ignored \gset
select pg_temp.check('a team link''s bills reviewed fine: the bill, never the prescription',
  pg_temp.states(1, 'Meralco bill') = 'papers_history:done,papers_bill:done' and pg_temp.states(1, 'gamot ni lola') = 'papers_history:done,papers_bill:missing');

-- (5) and (10) The sign-up purpose "school" asks for the bill; a paper that waits is "waiting", not "missing".
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
insert into public.pre_screenings (id, user_id, intake) values (pg_temp.u(500), pg_temp.u(1), '{"purpose": {"v": "school"}, "work": "family"}');
select public.papers_for_prescreen(pg_temp.u(500)) as pf \gset
select pg_temp.check('sign-up purpose "school": the bill is asked', (:'pf'::jsonb)->'missing' = '["The bill"]', :'pf');
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
insert into public.pre_screenings (id, user_id, intake) values (pg_temp.u(501), pg_temp.u(1), '{"purpose": {"v": "health"}, "work": "family"}');
select public.papers_for_prescreen(pg_temp.u(501)) as pf \gset
select pg_temp.check('sign-up purpose "health": the prescription is asked', (:'pf'::jsonb)->'missing' = '["The prescription or hospital bill"]', :'pf');
select pg_temp.reset();
insert into public.pre_screenings (id, user_id, intake) values (pg_temp.u(502), pg_temp.u(1), '{"purpose": {"v": "food"}, "work": "family"}');
select pg_temp.link(1, 'submitted', null, array['cf_bank'], array['cf_bank']) as ignored \gset
select public.papers_for_prescreen(pg_temp.u(502)) as pf \gset
select pg_temp.check('a history on an unreviewed link: "waiting", not "missing"',
  (:'pf'::jsonb)->'missing' = '[]' and (:'pf'::jsonb)->'waiting' = '["One month of GCash or bank history"]', :'pf');

-- (9) Emma's list shows what the form shows.
select pg_temp.reset();
select pg_temp.history(1, current_date - 35, current_date) as ignored \gset
select pg_temp.link(1, 'submitted', null, array['cf_payslips'], array['cf_payslips']) as ignored \gset
select private.screening_papers_for_team(pg_temp.u(1)) as team \gset
select pg_temp.check('Emma''s list: history done, payslips waiting for the team (as the form)',
  (:'team'::jsonb)->'history' = 'true' and (:'team'::jsonb)->'pay_paper' = 'false'
  and (:'team'::jsonb)->'papers_states' @> '{"history": "done", "payslips": "waiting_team", "bill": "missing", "medical": "missing"}', :'team');

-- Speed: my_papers on a person with 8 histories of 500 lines, others' 20 000 links and 50 000 reads (the reviewer's).
select pg_temp.reset();
insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, extracted, created_at)
select gen_random_uuid(), 'proof_request', gen_random_uuid()::text, array['x/' || g], 'bank_statement', true,
       jsonb_build_object('period_start', '2026-11-01', 'period_end', '2026-12-01', 'pad', repeat('x', 3000)), now() - (g % 80) * interval '1 day'
from generate_series(1, 50000) g;
insert into public.proof_requests (user_id, items, status, files, created_at)
select gen_random_uuid(), '[{"id": "cf_bank"}]', 'submitted', '[{"item": "cf_bank", "path": "p/x"}]', now() from generate_series(1, 20000);
insert into public.income_documents (user_id, doc_type, extracted, created_at)
select pg_temp.u(1), 'gcash_history', jsonb_build_object('period_start', current_date - 40, 'period_end', current_date,
  'transactions', (select jsonb_agg(jsonb_build_object('date', current_date - (i % 40), 'description', 'Send money to Juana Dela Cruz ref ' || i,
                                                       'source_text', 'GCash transfer ' || i || ' to 0917xxxx', 'amount', 100)) from generate_series(1, 500) i)),
  now() - g * interval '1 day'
from generate_series(1, 8) g;
analyze;
select pg_temp.as_user(1);
select public.my_papers('food') is not null as warm \gset
select clock_timestamp() as t0 \gset
select public.my_papers('food') is not null as warm \gset
select public.my_papers('food') is not null as warm \gset
select public.my_papers('food') is not null as warm \gset
select (extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000 / 3)::int as ms \gset
select pg_temp.check('my_papers under 30 ms on the reviewer''s data', :ms < 30, :ms || ' ms');
delete from public.document_scans; delete from public.proof_requests where token not like 'before%'; delete from public.income_documents;

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- More stand-ins (after papers_rule.test.sql's): what the /documents send and the bill / GScore gate touch.
alter table public.income_documents add column if not exists files jsonb, add column if not exists note text,
  add column if not exists requested_amount numeric, add column if not exists requested_repay numeric, add column if not exists resend_reason text,
  add column if not exists password_at timestamptz, add column if not exists decision_reason text;
create schema if not exists private;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), 'off') = 'on' $$;
create schema if not exists storage; create schema if not exists net; create schema if not exists vault;
create table storage.objects (bucket_id text, name text);
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://local'), ('ADMIN_API_TOKEN', 'x');
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$
  insert into public.calls values ('http', (body->>'income_doc')::uuid) returning 1::bigint $$;
create table public.evidence_card_attempts (id bigint generated always as identity primary key, user_id uuid not null, card text not null,
  path text not null, readable boolean, created_at timestamptz not null default now());
create function app_private.evidence_switch_on(p_key text, p_user uuid) returns boolean language sql stable as $$ select false $$;
-- 20261215250000: the statement step's lender names, the AI reads of link files (document_scans).
create table public.document_scans (id uuid primary key default gen_random_uuid(), user_id uuid, pre_screening_id uuid, origin text not null,
  slot text, paths text[] not null default '{}', doc_type text, readable boolean, extracted jsonb not null default '{}', created_at timestamptz not null default now());
-- The real indexes on the tables these functions read (20261106120000, 20261102120000, 20261207110000): the speed
-- check runs on them.
create index if not exists document_scans_user_idx on public.document_scans (user_id, created_at desc);
create index if not exists proof_requests_user_idx on public.proof_requests (user_id, created_at desc);
create index if not exists income_documents_user_idx on public.income_documents (user_id, created_at desc);
alter table public.borrower_statements add column if not exists lender_names text[] not null default '{}',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists date_from date, add column if not exists date_to date;
\endif

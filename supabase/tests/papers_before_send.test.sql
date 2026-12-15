-- Tests for 20261215230000_papers_before_send.sql. Run on a throwaway local Postgres, in this order:
--   1. papers_rule.test.sql (its stand-ins, the \else block), then THIS file (more stand-ins, the \else block);
--   2. 20261215170000_proof_guard.sql, 20261215220000_papers_rule.sql, 20261102220000's submit_income_document,
--      then 20261215230000_papers_before_send.sql twice (it must be safe to re-run), 20261215240000_papers_wrong_photo.sql;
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
  delete from public.telegram_bot_settings where key = 'income_doc_passes';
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
\endif

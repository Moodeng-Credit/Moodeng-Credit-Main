-- Tests for 20261218120000_paper_checks.sql. supabase/tests/papers_last_check.sh checks builds the database and runs it.
-- Everyone here is made up.
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create or replace function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.loans; delete from public.proof_requests; delete from public.paper_sends; delete from public.income_documents; delete from public.document_scans;
  delete from public.borrower_evidence; delete from public.evidence_card_attempts; delete from public.pay_landings; delete from public.borrower_statements;
  delete from public.telegram_bot_settings where key = 'paper_checks';
  update public.users set is_test = false, market = null, income_type = null, loan_access_status = 'approved';
  perform pg_temp.sw('papers_rule', 'on'); perform pg_temp.sw('proof_guard', '{"on": true}');
  perform set_config('request.jwt.claim.sub', pg_temp.u()::text, false);
end $$;
create or replace function pg_temp.holds(variadic p text[] default '{}') returns jsonb language sql as $$ select jsonb_build_object('v', 1, 'hold', to_jsonb(p)) $$;
create or replace function pg_temp.doc(p_type text, p_checks jsonb, p_decision text default null, p_by text default null) returns uuid language sql as $$
  insert into public.income_documents (user_id, status, doc_type, created_at, decision, decided_by, verdict, extracted, metrics, doc_checks)
  values (pg_temp.u(), 'done', p_type, now(), p_decision, p_by, 'needs_review',
    jsonb_build_object('readable', true, 'period_start', current_date - 32, 'period_end', current_date - 1),
    case when p_type = 'payslip' then '{"pay_month": {"status": "full"}}'::jsonb else '{}'::jsonb end, p_checks) returning id $$;
create or replace function pg_temp.st(p_paper text, p_reason text default 'food') returns text language sql as $$
  select (x->>'state') || coalesce(' ' || (x->>'code'), '') from jsonb_array_elements(app_private.paper_states(pg_temp.u(), p_reason)) x where x->>'id' = p_paper $$;

do $t$
declare v uuid;
begin
  -- 1) off (no row): exactly as before
  perform pg_temp.reset(); v := pg_temp.doc('payslip', pg_temp.holds('name_other'));
  perform pg_temp.check('off: a failed check holds nothing', pg_temp.st('papers_payslips'), 'done');
  perform pg_temp.check('...the dry run says who it would be', (select string_agg(paper, ',') from app_private.paper_checks_dry_run() d where d.user_id = pg_temp.u()), 'papers_payslips');
  perform pg_temp.check('...and leaves the switch as it was', pg_temp.st('papers_payslips'), 'done');

  -- 2) on
  perform pg_temp.sw('paper_checks', 'on');
  perform pg_temp.check('on: it waits for the team', pg_temp.st('papers_payslips'), 'waiting_team');
  perform pg_temp.check('...the borrower is not told which check', (select (x ? 'hold' or x ? 'checks')::text from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = 'papers_payslips'), 'false');
  update public.income_documents set decision = 'approved', decided_by = 'auto (AI lend)';
  perform pg_temp.check('approved by itself: still waits', pg_temp.st('papers_payslips'), 'waiting_team');
  update public.income_documents set decided_by = 'Emma';
  perform pg_temp.check('approved by a person: done', pg_temp.st('papers_payslips'), 'done');
  perform pg_temp.reset(); perform pg_temp.sw('paper_checks', 'on');
  perform pg_temp.doc('payslip', pg_temp.holds('old')); perform pg_temp.doc('payslip', pg_temp.holds());
  perform pg_temp.check('a good one next to a bad one: done', pg_temp.st('papers_payslips'), 'done');
  perform pg_temp.reset(); perform pg_temp.sw('paper_checks', 'on');
  perform pg_temp.doc('payslip', null);
  perform pg_temp.check('read before the checks: done', pg_temp.st('papers_payslips'), 'done');
  perform pg_temp.check('a paper never sent stays missing', pg_temp.st('papers_history'), 'missing');

  -- 3) a history: held is never "too old"
  v := pg_temp.doc('gcash_history', pg_temp.holds('edited'));
  insert into public.paper_sends (user_id, paper, doc_id) values (pg_temp.u(), 'papers_history', v);
  perform pg_temp.check('a changed history waits for the team', pg_temp.st('papers_history'), 'waiting_team');
  perform pg_temp.check('...off again: done', (select pg_temp.st('papers_history') from (select pg_temp.sw('paper_checks', 'off')) s), 'done');

  -- 4) a payslip on a proof link, and a bill: by their copies
  perform pg_temp.reset(); perform pg_temp.sw('paper_checks', 'on');
  insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, created_at, doc_checks, extracted)
  values (pg_temp.u(), 'proof_request', gen_random_uuid()::text, '{a/work/1.jpg}', 'payslip', true, now(), pg_temp.holds('no_name'),
    jsonb_build_object('period_start', current_date - 32, 'period_end', current_date - 2, 'currency', 'PHP', 'payslip', jsonb_build_object('gross_pay', 20000, 'net_pay', 15000)));
  perform pg_temp.check('a payslip with no name on a link waits', pg_temp.st('papers_payslips'), 'waiting_team');
  update public.document_scans set doc_checks = pg_temp.holds();
  perform pg_temp.check('...with a name: done', pg_temp.st('papers_payslips'), 'done');
  insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(), 'need:loan_paper', '{"readable": true, "path": "u/evidence/bill-med-1.jpg", "name_is": "other", "name": "Rosa Sample"}');
  insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, created_at, extracted) values (pg_temp.u(), 'income_doc', 'dashboard_bill', '{u/evidence/bill-med-1.jpg}', 'other', true, now(), '{}');
  perform pg_temp.check('a prescription: done', pg_temp.st('papers_bill', 'medicine'), 'done');
  perform pg_temp.check('...for a family member: asked who', (select x->'whose'->>'name' from jsonb_array_elements(public.my_papers('medicine')->'papers') x where x->>'id' = 'papers_bill'), 'Rosa Sample');
  perform pg_temp.check('...the answer is saved', public.say_bill_name('need:loan_paper', 'parent')->>'ok', 'true');
  perform pg_temp.check('...and kept on the paper', (select value->'whose'->>'who' from public.borrower_evidence), 'parent');
  update public.document_scans set doc_checks = pg_temp.holds('reused') where slot = 'dashboard_bill';
  perform pg_temp.check('...another account sent the same file: waits', pg_temp.st('papers_bill', 'medicine'), 'waiting_team');

  -- 5) the copy's checks, and the list for the team
  select id into v from public.document_scans where doc_type = 'payslip';
  perform public.document_scan_checked(v, pg_temp.holds('old'), 'LINA S VILLAR', '{"says": "theirs"}');
  perform pg_temp.check('the second read puts the name right', (select extracted->>'holder_name' || ' ' || (extracted->'name_read'->>'says') || ' ' || (extracted->>'currency') from public.document_scans where id = v), 'LINA S VILLAR theirs PHP');
  perform public.document_scan_checked(v, pg_temp.holds('old'));
  perform pg_temp.check('...and stays', (select extracted->>'holder_name' from public.document_scans where id = v), 'LINA S VILLAR');
  perform pg_temp.check('the team sees both failed papers', (select string_agg(x->>'type', ',' order by x->>'type') from jsonb_array_elements(app_private.paper_check_list(pg_temp.u())) x), 'other,payslip');
  perform pg_temp.sw('paper_checks', 'off');
  perform pg_temp.check('...also while nothing is held', jsonb_array_length(app_private.paper_check_list(pg_temp.u()))::text, '2');
end $t$;

select 'FAIL ' || name || ': ' || detail from results where not ok;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
\endif

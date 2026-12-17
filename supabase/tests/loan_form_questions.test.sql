-- Tests for 20261217160000_loan_form_questions.sql. supabase/tests/papers_last_check.sh loan_form builds the database
-- (every papers migration as live, then this one twice) and runs it. Everyone here is made up.
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create or replace function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create or replace function pg_temp.reset(p_work text default 'full-time') returns void language plpgsql as $$
begin
  delete from public.paper_sends; delete from public.income_documents; delete from public.proof_requests; delete from public.pay_landings;
  delete from public.pre_screenings; delete from public.loan_checkins; delete from public.document_scans; delete from public.borrower_statements;
  update public.users set is_test = false, market = null, income_type = p_work, preferred_locale = null where id = pg_temp.u();
  insert into public.telegram_bot_settings (key, value) values ('papers_rule', 'on'), ('proof_guard', '{"on": true}') on conflict (key) do update set value = excluded.value;
  perform set_config('request.jwt.claim.sub', pg_temp.u()::text, false);
end $$;
-- One send from the form: payments on these days ago, amounts 400 (or p_amount).
create or replace function pg_temp.sent(p_type text, p_days int[], p_q jsonb default null, p_set jsonb default '{}', p_paper text default 'papers_payslips', ago interval default '10 minutes', p_amount numeric default 400) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.income_documents (user_id, doc_type, status, verdict, decision, decided_by, questions, metrics, extracted, created_at)
  values (pg_temp.u(), p_type, coalesce(p_set->>'status', 'done'), coalesce(p_set->>'verdict', 'needs_review'), p_set->>'decision', p_set->>'decided_by', p_q, coalesce(p_set->'metrics', '{}'),
    jsonb_build_object('transactions', (select coalesce(jsonb_agg(jsonb_build_object('date', ((now() at time zone 'Asia/Manila')::date - x)::text, 'amount', p_amount)), '[]'::jsonb) from unnest(p_days) x)),
    now() - ago) returning id into v;
  if p_paper is not null then insert into public.paper_sends (doc_id, user_id, paper, created_at) values (v, pg_temp.u(), p_paper, now() - ago); end if;
  return v;
end $$;
create or replace function pg_temp.row(p_paper text default 'papers_payslips') returns jsonb language sql as $$
  select x from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = p_paper $$;
create or replace function pg_temp.st(p_paper text default 'papers_payslips') returns text language sql as $$
  select (r->>'state') || coalesce(':' || (r->>'code'), '') || coalesce(' ask ' || (select string_agg(q->>'id', ',') from jsonb_array_elements(r->'ask'->'open') q) || '/' || (r->'ask'->>'total'), '')
         || case when r->'checking' = 'true'::jsonb then ' checking' else '' end from pg_temp.row(p_paper) r $$;
create or replace function pg_temp.qs(variadic p text[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', split_part(x, ':', 1), 'kind', split_part(x, ':', 2), 'en', 'Question ' || x, 'local', 'Tanong ' || x, 'team', 't') order by o) from unnest(p) with ordinality t(x, o) $$;

\if :{?run_tests}
do $t$
declare a uuid; b uuid; n int;
begin
  -- one payment in two weeks (the borrower this was found with): more payments, and both questions
  perform pg_temp.reset();
  a := pg_temp.sent('freelance_earnings', array[16], pg_temp.qs('q1:file', 'q2:text'));
  perform pg_temp.check('one payment is not a month of pay', pg_temp.st(), 'not_enough:short_earnings ask q1,q2/2');
  perform pg_temp.check('days of one payment', app_private.earnings_paid_days(pg_temp.u())::text, '0');
  n := public.answer_my_paper_question(a, 'q2', 'One client');
  perform pg_temp.check('one answer, one left', n::text || ' ' || pg_temp.st(), '1 not_enough:short_earnings ask q1/2');
  n := public.answer_my_paper_question(a, 'q1', 'I started last month');
  perform pg_temp.check('all answered: a person decides', n::text || ' ' || pg_temp.st(), '0 waiting_team');

  -- how many days of pay
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[3, 33]);
  perform pg_temp.check('two monthly payments', pg_temp.st(), 'done');
  perform pg_temp.reset(); a := pg_temp.sent('gig_earnings', array[2, 9, 16, 23, 30]);
  perform pg_temp.check('five weekly payments are one month', pg_temp.st(), 'not_enough:short_earnings');
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[2, 9, 16, 23]); b := pg_temp.sent('freelance_earnings', array[23, 30, 37, 44, 51], ago => '1 hour');
  perform pg_temp.check('two sends count together', app_private.earnings_paid_days(pg_temp.u())::text || ' ' || pg_temp.st(), '56 done');
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[1, 2]);
  perform pg_temp.check('two payments a day apart', pg_temp.st(), 'not_enough:short_earnings');
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[70, 100, 130]);
  perform pg_temp.check('old payments only', pg_temp.st(), 'not_enough:short_earnings');
  perform pg_temp.reset(); a := pg_temp.sent('seller_payout', array[3, 33, 63], p_amount => -400);
  perform pg_temp.check('money out is not pay', pg_temp.st(), 'not_enough:short_earnings');
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[3, 33, 63], p_set => '{"verdict": "resend"}');
  perform pg_temp.check('one to send again does not count', app_private.earnings_paid_days(pg_temp.u())::text, '0');
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[3, 33, 63], p_set => '{"decision": "declined"}');
  perform pg_temp.check('a declined one does not count', pg_temp.st(), 'not_enough:wrong_paper');

  -- approved: by a person yes, by itself no
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[5], p_set => '{"decision": "approved", "decided_by": "@team"}');
  perform pg_temp.check('a person approved it', pg_temp.st(), 'done');
  perform pg_temp.reset(); a := pg_temp.sent('freelance_earnings', array[5], p_set => '{"decision": "approved", "decided_by": "auto (AI lean lend)"}');
  perform pg_temp.check('approved by itself is not two months', pg_temp.st(), 'not_enough:short_earnings');

  -- everyone else as before
  perform pg_temp.reset(); a := pg_temp.sent('gcash_history', array[3, 33]);
  perform pg_temp.check('a GCash history is still not a payslip', pg_temp.st(), 'not_enough:wrong_paper');
  perform pg_temp.reset('freelance'); a := pg_temp.sent('freelance_earnings', array[5]);
  perform pg_temp.check('freelancers: any earnings paper, as before', (pg_temp.row()->>'label') || ' ' || pg_temp.st(), 'Proof of what you earn done');

  -- questions on a ticked paper
  perform pg_temp.reset(); a := pg_temp.sent('payslip', array[]::int[], pg_temp.qs('p0:file', 'p1:text', 'p2:photo', 'p3:file'), '{"verdict": "looks_good", "metrics": {"pay_month": {"status": "full"}}}');
  perform pg_temp.check('payslip ticked, two questions (not the ones with their own row)', pg_temp.st(), 'done ask p1,p2/2');
  n := public.answer_my_paper_question(a, 'p1', 'No');
  perform pg_temp.check('still open ones stay open', (select jsonb_array_length(answers)::text from public.income_documents where id = a), '1');
  n := public.answer_my_paper_question(a, 'p2', 'I don’t have this');
  perform pg_temp.check('the ones never shown are marked as not their words', (select count(*)::text from public.income_documents d, jsonb_array_elements(d.answers) x where d.id = a and x->>'a' like '[Not the borrower''s words%'), '2');
  perform pg_temp.check('the last answer closes the rest', n::text || ' ' || pg_temp.st() || ' ' || (select jsonb_array_length(answers)::text from public.income_documents where id = a), '0 done 4');
  update public.income_documents set answers = '[]', decision = 'approved', decided_by = 'auto ($1 step)' where id = a;
  perform pg_temp.check('approved by itself: still asked', pg_temp.st(), 'done ask p1,p2/2');
  update public.income_documents set decided_by = '@team' where id = a;
  perform pg_temp.check('a person decided: not asked', pg_temp.st(), 'done');
  perform pg_temp.check('a person decided: no answer saved', public.answer_my_paper_question(a, 'p1', 'No')::text, '-1');

  -- a newer send for a ticked paper
  perform pg_temp.reset(); a := pg_temp.sent('payslip', array[]::int[], pg_temp.qs('p1:text'), '{"metrics": {"pay_month": {"status": "full"}}}', ago => '1 hour');
  b := pg_temp.sent('payslip', array[]::int[], null, '{"status": "processing"}', ago => '20 seconds');
  perform pg_temp.check('newer one being read', pg_temp.st(), 'done checking');
  update public.income_documents set created_at = now() - interval '10 minutes' where id = b;
  perform pg_temp.check('a read that takes too long never holds them', pg_temp.st(), 'done');
  update public.income_documents set status = 'done', questions = pg_temp.qs('q1:text') where id = b;
  perform pg_temp.check('the newest send is the one asked about', (pg_temp.row()->'ask'->>'doc' = b::text)::text, 'true');

  -- language, other senders, other people, the guard
  perform pg_temp.check('English by default', pg_temp.row()->'ask'->'open'->0->>'q', 'Question q1:text');
  update public.users set preferred_locale = 'fil' where id = pg_temp.u();
  perform pg_temp.check('Taglish', pg_temp.row()->'ask'->'open'->0->>'q', 'Tanong q1:text');
  perform pg_temp.check('paper_states knows nothing of questions', (app_private.paper_states(pg_temp.u(), 'food')::text like '%ask%')::text, 'false');
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  perform pg_temp.check('not their paper', public.answer_my_paper_question(b, 'q1', 'x')::text, '-1');

  -- a request that goes out anyway (an old screen): parked as before; with every question answered nothing is asked, a person looks
  perform pg_temp.reset(); delete from public.loans;
  a := pg_temp.sent('gcash_history', array[]::int[], p_paper => 'papers_history');
  update public.income_documents set extracted = jsonb_build_object('period_start', (now())::date - 40, 'period_end', (now())::date) where id = a;
  b := pg_temp.sent('freelance_earnings', array[16], pg_temp.qs('q1:file', 'q2:text'));
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
    values ('00000000-0000-0000-0000-000000000901', 'LOAN-901', pg_temp.u(), 60, 'Requested', 'Unpaid', now(), 'food');
  perform pg_temp.check('too few payments, not answered: parked, the pay paper is asked', (select string_agg(l.on_hold_reason, ',') from public.loans l) || ' ' || (select p.status || ' ' || string_agg((i->>'id') || coalesce(':' || (i->>'waiting'), ''), ',') from public.proof_requests p, jsonb_array_elements(p.items) i group by p.id), 'awaiting_proof open papers_payslips');
  perform pg_temp.reset(); delete from public.loans;
  a := pg_temp.sent('gcash_history', array[]::int[], p_paper => 'papers_history');
  update public.income_documents set extracted = jsonb_build_object('period_start', (now())::date - 40, 'period_end', (now())::date) where id = a;
  b := pg_temp.sent('freelance_earnings', array[16], pg_temp.qs('q1:file', 'q2:text'));
  n := public.answer_my_paper_question(b, 'q1', 'I started last month'); n := public.answer_my_paper_question(b, 'q2', 'One client');
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
    values ('00000000-0000-0000-0000-000000000902', 'LOAN-902', pg_temp.u(), 60, 'Requested', 'Unpaid', now(), 'food');
  perform pg_temp.check('answered: waits for a person, nothing asked of them', (select string_agg(l.on_hold_reason, ',') from public.loans l) || ' ' || (select p.status || ' ' || string_agg((i->>'id') || coalesce(':' || (i->>'waiting'), ''), ',') from public.proof_requests p, jsonb_array_elements(p.items) i group by p.id), 'awaiting_proof submitted papers_payslips:true');
  delete from public.loans;

  -- 20261217170000: the questions wherever the paper came from
  perform pg_temp.reset(); a := pg_temp.sent('gcash_history', array[3], pg_temp.qs('p4:file', 'q1:text'), p_paper => null, ago => '1 hour');
  perform pg_temp.check('a paper from another form: every question', (select string_agg(q->>'id', ',') || ' paper=' || coalesce(r->>'paper', '-') || ' ' || (r->>'total')
    from (select public.my_paper_questions() r) x, jsonb_array_elements(r->'open') q group by r), 'p4,q1 paper=- 2');
  b := pg_temp.sent('payslip', array[]::int[], pg_temp.qs('p0:file', 'p1:text'));
  perform pg_temp.check('the newest first; the loan form ones without its own rows', (select (r->>'doc' = b::text)::text || (r->'open'->0->>'id') || (r->>'total') || (r->>'paper') from (select public.my_paper_questions() r) x), 'truep11papers_payslips');
  n := public.answer_my_paper_question(b, 'p1', 'No');
  perform pg_temp.check('then the other one', (public.my_paper_questions()->>'doc' = a::text)::text, 'true');
  update public.users set loan_access_status = 'rejected' where id = pg_temp.u();
  perform pg_temp.check('turned down: asked nothing', public.my_paper_questions()::text, null);
  update public.users set loan_access_status = null where id = pg_temp.u();
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
    values ('00000000-0000-0000-0000-000000000903', 'LOAN-903', pg_temp.u(), 60, 'Lent', 'Unpaid', now(), 'food');
  perform pg_temp.check('a loan is out: asked nothing', public.my_paper_questions()::text, null);
  delete from public.loans;
  perform pg_temp.check('no loan out: asked again', (public.my_paper_questions() is not null)::text, 'true');
  update public.income_documents set decision = 'approved', decided_by = '@team' where id = a;
  perform pg_temp.check('a person decided: asked nothing', public.my_paper_questions()::text, null);
  update public.income_documents set decision = null, created_at = now() - interval '15 days' where id = a;
  perform pg_temp.check('two weeks old: asked nothing', public.my_paper_questions()::text, null);
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' | ' || detail end from results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

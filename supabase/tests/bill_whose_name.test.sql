-- Tests for 20261218020000_bill_whose_name.sql. supabase/tests/papers_last_check.sh billname builds the database and runs it.
-- Everyone here is made up.
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create or replace function pg_temp.u(n int default 1) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.loans; delete from public.proof_requests; delete from public.paper_sends; delete from public.income_documents;
  delete from public.borrower_evidence; delete from public.evidence_card_attempts; delete from public.pay_landings; delete from public.loan_checkins;
  delete from public.no_electric_bill_says; delete from public.bill_names; delete from public.telegram_bot_settings where key = 'bill_whose_name';
  update public.users set is_test = false, market = null, income_type = null, loan_access_status = 'approved';
  perform pg_temp.sw('papers_rule', 'on'); perform pg_temp.sw('proof_guard', '{"on": true}'); perform pg_temp.sw('electric_bill_always', '2026-01-01T00:00:00Z');
  perform set_config('request.jwt.claim.sub', pg_temp.u()::text, false);
end $$;
create or replace function pg_temp.bill(p_key text, p_path text, p_is text, p_name text default null, ago interval default '0') returns void language sql as $$
  insert into public.borrower_evidence (user_id, key, value, updated_at)
  values (pg_temp.u(), p_key, jsonb_build_object('readable', true, 'name', p_name, 'name_is', p_is, 'path', pg_temp.u()::text || '/evidence/' || p_path), now() - ago)
  on conflict (user_id, key) do update set value = excluded.value, updated_at = excluded.updated_at $$;
-- "papers_electric=open Lorna Cruz" for each row with a question, open or answered
create or replace function pg_temp.q(p_reason text default 'food') returns text language sql as $$
  select string_agg(x->>'id' || '=' || coalesce(x->'whose'->>'who', 'open') || coalesce(' ' || (x->'whose'->>'name'), '') || coalesce(' (' || (x->'whose'->>'words') || ')', ''), ',' order by o)
  from jsonb_array_elements(public.my_papers(p_reason)->'papers') with ordinality t(x, o) where x ? 'whose' $$;
create or replace function pg_temp.say(p_key text, p_who text, p_name text default null, p_words text default null) returns text language sql as $$
  select coalesce(r->>'reason', r->>'ok') from public.say_bill_name(p_key, p_who, p_name, p_words) r $$;

do $t$
declare v_before timestamptz;
begin
  -- 1) who is asked
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'own', 'Andres Sample Reyes');
  perform pg_temp.check('their own name: nothing asked', pg_temp.q(), null);
  perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', null, 'Lorna Cruz');
  perform pg_temp.check('a bill read before this: nothing asked', pg_temp.q(), null);
  perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'other', 'Lorna Cruz');
  perform pg_temp.check('another name: asked', pg_temp.q(), 'papers_electric=open Lorna Cruz');
  perform pg_temp.sw('bill_whose_name', 'off'); perform pg_temp.check('switched off: nothing asked', pg_temp.q(), null);
  perform pg_temp.sw('bill_whose_name', 'on'); perform pg_temp.check('on again', pg_temp.q(), 'papers_electric=open Lorna Cruz');
  perform pg_temp.check('the papers themselves are the same', (select jsonb_agg(x - 'whose')::text from jsonb_array_elements(public.my_papers('food')->'papers') x),
    (app_private.paper_states(pg_temp.u(), 'food'))::text);
  perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'none', null);
  perform pg_temp.check('no name read: asked, no name shown', pg_temp.q(), 'papers_electric=open');
  perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'other', 'Lorna Cruz', '91 days');
  perform pg_temp.check('an old bill: the row asks for a new one, not a name', pg_temp.q(), null);

  -- 2) the answer
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'other', 'Lorna Cruz', '3 days');
  select updated_at into v_before from public.borrower_evidence;
  perform pg_temp.check('landlord: saved', pg_temp.say('bills:bill', 'landlord', 'Somebody Typed'), 'true');
  perform pg_temp.check('...shown, with the name on the bill', pg_temp.q(), 'papers_electric=landlord Lorna Cruz');
  perform pg_temp.check('...on the bill, where the team looks', (select (value->'whose')::text from public.borrower_evidence), '{"who": "landlord", "name": "Lorna Cruz"}');
  perform pg_temp.check('...the bill is not a day younger', (select (updated_at = v_before)::text from public.borrower_evidence), 'true');
  perform pg_temp.bill('bills:bill', 'bill-elec-2.jpg', 'other', 'LORNA  CRUZ.');
  perform pg_temp.check('next bill, same name: not asked again', pg_temp.q(), 'papers_electric=landlord LORNA  CRUZ.');
  perform pg_temp.bill('bills:bill', 'bill-elec-3.jpg', 'other', 'Pedro Cruz');
  perform pg_temp.check('another name after that: asked', pg_temp.q(), 'papers_electric=open Pedro Cruz');
  perform pg_temp.check('someone else needs words', pg_temp.say('bills:bill', 'other'), 'say_who');
  perform pg_temp.check('...with them: saved', pg_temp.say('bills:bill', 'other', null, E' my\n aunt '), 'true');
  perform pg_temp.check('...shown', pg_temp.q(), 'papers_electric=other Pedro Cruz (my aunt)');
  perform pg_temp.check('changed to their parent: the words go', pg_temp.say('bills:bill', 'parent') || ' ' || pg_temp.q(), 'true papers_electric=parent Pedro Cruz');
  perform pg_temp.check('not an answer we know', pg_temp.say('bills:bill', 'boss'), 'bad_answer');
  perform pg_temp.check('not a bill', pg_temp.say('debts:gscore', 'parent'), 'not_needed');

  -- 3) a name we could not read
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'none', 'Residential');
  perform pg_temp.check('needs the name', pg_temp.say('bills:bill', 'parent'), 'say_name');
  perform pg_temp.check('with it: saved', pg_temp.say('bills:bill', 'parent', 'Rosa Cruz') || ' ' || pg_temp.q(), 'true papers_electric=parent Rosa Cruz');
  perform pg_temp.bill('bills:bill', 'bill-elec-2.jpg', 'none', null);
  perform pg_temp.check('another unread one is a new question', pg_temp.q(), 'papers_electric=open');
  perform pg_temp.check('it is me: no name needed', pg_temp.say('bills:bill', 'me') || ' ' || pg_temp.q(), 'true papers_electric=me');

  -- 4) two bills
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'other', 'Lorna Cruz'); perform pg_temp.bill('bills:loan_bill', 'bill-2.jpg', 'other', 'Pedro Cruz');
  perform pg_temp.check('each its own question', pg_temp.q('school fees'), 'papers_bill=open Pedro Cruz,papers_electric=open Lorna Cruz');
  perform pg_temp.bill('bills:loan_bill', 'bill-2.jpg', 'other', 'Lorna Cruz'); perform pg_temp.say('bills:bill', 'landlord');
  perform pg_temp.check('the same name on both: answered once', pg_temp.q('school fees'), 'papers_bill=landlord Lorna Cruz,papers_electric=landlord Lorna Cruz');
  perform pg_temp.reset(); perform pg_temp.bill('bills:bill', 'bill-elec-1.jpg', 'other', 'Lorna Cruz');
  perform pg_temp.check('one bill for both rows: asked once', pg_temp.q('pay my electric bill'), 'papers_bill=open Lorna Cruz');
  perform pg_temp.bill('need:loan_paper', 'bill-med-1.jpg', 'other', 'Rosa Cruz');
  perform pg_temp.check('a prescription is never asked about, the electric bill is', pg_temp.q('medicine'), 'papers_electric=open Lorna Cruz');

  -- 5) it never holds anything back on the server
  insert into public.income_documents (user_id, doc_type, extracted) values
    (pg_temp.u(), 'gcash_history', jsonb_build_object('period_start', current_date - 35, 'period_end', current_date - 1));
  insert into public.income_documents (user_id, doc_type, extracted, metrics) values
    (pg_temp.u(), 'payslip', '{"period_start": "2026-11-16", "period_end": "2026-11-30"}', '{"pay_month": {"status": "full"}}');
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
  values (pg_temp.u(301), 'LOAN-301', pg_temp.u(), 60, 'Requested', 'Unpaid', now(), 'food');
  perform pg_temp.check('sent by an old app with the question open: straight to the board',
    (select coalesce(on_hold_reason, 'free') from public.loans) || ' ' || (select count(*) from public.proof_requests), 'free 0');

  -- 6) only their own
  perform set_config('request.jwt.claim.sub', pg_temp.u(2)::text, false);
  perform pg_temp.check('somebody else cannot answer it', pg_temp.say('bills:bill', 'parent'), 'not_needed');
  perform set_config('request.jwt.claim.sub', '', false);
  perform pg_temp.check('signed out', pg_temp.say('bills:bill', 'parent'), 'signed_out');
end $t$;
select pg_temp.check('rights ' || f, has_function_privilege('anon', f, 'execute')::text || has_function_privilege('authenticated', f, 'execute')::text, w) from (values
  ('public.say_bill_name(text, text, text, text)', 'falsetrue'), ('public.my_papers(text)', 'falsetrue'),
  ('app_private.papers_with_names(uuid, jsonb)', 'falsefalse'), ('app_private.bill_name_known()', 'falsefalse')) v(f, w);
select pg_temp.check('nobody reads the names from the app', (has_table_privilege('authenticated', 'public.bill_names', 'select') or has_table_privilege('anon', 'public.bill_names', 'select'))::text, 'false');
select 'FAIL ' || name || ' — ' || detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

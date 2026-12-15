-- Tests for 20261216170000_papers_last_check.sql: one section per fix. supabase/tests/papers_last_check.sh last_check builds
-- the database (the papers migrations as live, then this one twice) and runs it; NEW=0 runs it on what was live before
-- (the sections then fail: that is the bug each one shows). Everyone here is made up.
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.loan_sick_answers; delete from public.loans; delete from public.proof_requests; delete from public.calls;
  delete from public.paper_passes; delete from public.paper_sends; delete from public.income_documents; delete from public.borrower_statements;
  delete from public.pre_screenings; delete from public.borrower_evidence; delete from public.pay_landings; delete from public.evidence_card_attempts;
  delete from public.paid_in_cash_says; delete from public.document_scans; delete from public.messenger_attachments; delete from public.loan_checkins;
  delete from public.locked_pdfs; delete from public.admin_audit_logs;
  update public.users set is_test = false, market = null, income_type = null;
  perform pg_temp.sw('papers_rule', 'on');
  perform pg_temp.sw('proof_guard', '{"on": true}');
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
-- A request made `ago` ago. Returns its hold, or 'free'.
create or replace function pg_temp.held(p_n int) returns text language sql as $$
  select case when count(*) = 0 then 'gone' else coalesce(max(on_hold_reason), 'free') end from public.loans where id = pg_temp.u(p_n) $$;
create or replace function pg_temp.ask_loan(p_user int, p_n int, p_reason text default 'food for the family', ago interval default '0') returns text language plpgsql as $$
begin
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
  values (pg_temp.u(p_n), 'LOAN-' || p_n, pg_temp.u(p_user), 60, 'Requested', 'Unpaid', now() - ago, p_reason);
  return pg_temp.held(p_n);
end $$;
-- A paper sent from the loan form, already read. p_extra: verdict, resend_reason, decision, decided_by, metrics, period in days.
create or replace function pg_temp.paper(n int, p_paper text, p_type text, ago interval default '1 hour', p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.income_documents (user_id, doc_type, status, verdict, resend_reason, decision, decided_by, metrics, extracted, created_at)
  values (pg_temp.u(n), p_type, 'done', p_extra->>'verdict', p_extra->>'resend_reason', p_extra->>'decision', p_extra->>'decided_by', coalesce(p_extra->'metrics', '{}'),
    jsonb_build_object('period_start', (now() - ago)::date - coalesce((p_extra->>'days')::int, 40), 'period_end', (now() - ago)::date), now() - ago) returning id into v;
  insert into public.paper_sends (doc_id, user_id, paper, created_at) values (v, pg_temp.u(n), p_paper, now() - ago);
  return v;
end $$;
create or replace function pg_temp.states(n int, p_reason text default 'food') returns text language sql as $$
  select string_agg(x->>'id' || ':' || (x->>'state') || coalesce(':' || (x->>'code'), ''), ',' order by o)
  from jsonb_array_elements(app_private.paper_states(pg_temp.u(n), p_reason)) with ordinality t(x, o) $$;
create or replace function pg_temp.form(n int, p_reason text default 'food') returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(n);
  r := public.my_papers(p_reason);
  if not (r->>'on')::boolean then return 'off'; end if;
  return (select string_agg(x->>'id' || ':' || (x->>'state'), ',' order by o) from jsonb_array_elements(r->'papers') with ordinality t(x, o));
end $$;
create or replace function pg_temp.link(n int) returns public.proof_requests language sql as $$
  select * from public.proof_requests where user_id = pg_temp.u(n) order by coalesce(sent_at, created_at) desc, created_at desc limit 1 $$;
create or replace function pg_temp.items(n int) returns text language sql as $$
  select coalesce(string_agg(i->>'id', ',' order by o), '-') from jsonb_array_elements((pg_temp.link(n)).items) with ordinality t(i, o) $$;
create or replace function pg_temp.msgs() returns bigint language sql as $$ select count(*) from public.calls where key = 'proof_request_send' $$;
create or replace function pg_temp.links(n int) returns bigint language sql as $$ select count(*) from public.proof_requests where user_id = pg_temp.u(n) $$;
-- The link was sent `ago` ago.
create or replace function pg_temp.sent_ago(n int, ago interval) returns void language sql as $$
  update public.proof_requests set sent_at = now() - ago, created_at = now() - ago, opened_at = null where id = (pg_temp.link(n)).id $$;
-- One sweep now: "action|what it names". A last reminder counts as delivered.
create or replace function pg_temp.sweep() returns text language plpgsql as $$
declare r jsonb; s text;
begin
  r := public.proof_guard_sweep(false, now());
  select string_agg(i->>'action' || '|' || coalesce((select string_agg(x->>'id', '+') from jsonb_array_elements(i->'items') x), ''), ',' order by i->>'action') into s
  from jsonb_array_elements(r->'items') i;
  update public.proof_requests set last_call_ok = true where last_call_at = now();
  return coalesce(s, '-');
end $$;
-- Run some SQL; 'ok' or the error.
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- The quiet hours are tested in proof_guard.test.sql; here any hour is a good one.
create or replace function app_private.proof_guard_daytime(p timestamptz) returns timestamptz language sql stable set search_path = '' as $$ select p $$;
insert into public.admin_users (user_id, display_name, active) values (pg_temp.u(9), 'George', true);

-- 1) Half the papers no longer stop the clock --------------------------------------------------------------------------
-- Asked for the history and the payslips 30 h ago; the history came from the website 21 h ago.
select pg_temp.reset();
select pg_temp.ask_loan(1, 100, 'food', '30 hours') as ignored \gset
select pg_temp.sent_ago(1, '30 hours');
select pg_temp.paper(1, 'papers_history', 'gcash_history', '21 hours') as ignored \gset
select pg_temp.check('1 a paper in, another missing: the team hears once, with only the missing one', pg_temp.sweep() = 'elsewhere|papers_payslips');
select pg_temp.sweep() as s \gset
select pg_temp.check('1 ...then the last reminder 20 h after they sent, about the missing one', :'s' = 'last_call|papers_payslips', :'s');
update public.proof_requests set last_call_at = now() - interval '4 hours';
select pg_temp.check('1 ...not removed yet: 24 h from the last send, not from the ask', pg_temp.sweep() = '-' and pg_temp.held(100) = 'awaiting_proof');
update public.income_documents set created_at = now() - interval '25 hours';
update public.paper_sends set created_at = now() - interval '25 hours';
select pg_temp.sweep() as s \gset
select pg_temp.check('1 ...24 h after the last send: removed, naming the missing one', :'s' = 'remove|papers_payslips' and pg_temp.held(100) = 'gone', :'s');
-- A send 3 h ago: nobody who is busy sending is chased or removed.
select pg_temp.reset();
select pg_temp.ask_loan(1, 101, 'food', '30 hours') as ignored \gset
select pg_temp.sent_ago(1, '30 hours');
update public.proof_requests set reminded_at = now() - interval '26 hours', last_call_at = now() - interval '10 hours', last_call_ok = true;
select pg_temp.paper(1, 'papers_history', 'gcash_history', '3 hours') as ignored \gset
select pg_temp.sweep() as s \gset
select pg_temp.check('1 sent 3 h ago, after the last reminder: not removed, only the team hears', :'s' = 'elsewhere|papers_payslips' and pg_temp.held(101) = 'awaiting_proof', :'s');
select pg_temp.check('1 ...and nothing more until 4 h after that send', pg_temp.sweep() = '-');
update public.income_documents set created_at = now() - interval '5 hours';
select pg_temp.sweep() as s \gset
select pg_temp.check('1 ...then the first reminder again', :'s' = 'remind|papers_payslips', :'s');
-- The bill or the GScore from the form counts as a send too.
select pg_temp.reset();
select pg_temp.ask_loan(1, 102, 'pay my rent', '30 hours') as ignored \gset
select pg_temp.sent_ago(1, '30 hours');
update public.proof_requests set reminded_at = now() - interval '26 hours', last_call_at = now() - interval '10 hours', last_call_ok = true;
insert into public.evidence_card_attempts (user_id, card, path, readable, created_at) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', true, now() - interval '1 hour');
select pg_temp.sweep() as s \gset
select pg_temp.check('1 a bill sent an hour ago from the form: not removed', pg_temp.held(102) = 'awaiting_proof' and :'s' not like '%remove%', :'s');
-- Everything asked waits for the team: as before, the clock is stopped (the team's own link; the rule's own one is settled).
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, created_at, sent_at) values (pg_temp.u(1),
  '[{"id":"cf_bank","kind":"proof","label":"GCash history"},{"id":"cf_payslips","kind":"proof","label":"Payslips"}]', 'Emma', now() - interval '30 hours', now() - interval '30 hours');
select pg_temp.ask_loan(1, 103, 'food', '30 hours') as ignored \gset
select pg_temp.paper(1, 'papers_history', 'gcash_history', '28 hours') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'coe', '28 hours', '{"verdict":"needs_review"}') as ignored \gset
select pg_temp.sweep() as s \gset
select pg_temp.check('1 everything in or with the team: the team hears, no reminder, no removal',
  :'s' like 'elsewhere|%' and pg_temp.sweep() = '-' and pg_temp.held(103) = 'awaiting_proof', :'s');
-- A link the rule knows nothing about: as before, anything that came in stops it.
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, created_at, sent_at) values (pg_temp.u(1), '[{"id":"job","kind":"proof","label":"Your company ID"}]', 'Emma', now() - interval '30 hours', now() - interval '30 hours');
select pg_temp.ask_loan(1, 104, 'food', '30 hours') as ignored \gset
insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '28 hours');
select pg_temp.sweep() as s \gset
select pg_temp.check('1 a team link with none of the papers: a photo in Messenger stops it, as before', :'s' = 'elsewhere|job' and pg_temp.sweep() = '-', :'s');
-- The papers rule off: exactly as before.
select pg_temp.reset();
select pg_temp.ask_loan(1, 105, 'food', '30 hours') as ignored \gset
select pg_temp.sent_ago(1, '30 hours');
select pg_temp.paper(1, 'papers_history', 'gcash_history', '28 hours') as ignored \gset
select pg_temp.sw('papers_rule', 'off');
select pg_temp.check('1 papers rule off: a send stops the clock, as before', pg_temp.sweep() like 'elsewhere|%' and pg_temp.sweep() = '-');
-- The check failing never removes anybody.
select pg_temp.reset();
select pg_temp.ask_loan(1, 106, 'food', '30 hours') as ignored \gset
select pg_temp.sent_ago(1, '30 hours');
select pg_temp.paper(1, 'papers_history', 'gcash_history', '28 hours') as ignored \gset
update public.proof_requests set last_call_at = now() - interval '5 hours', last_call_ok = true;
begin;
create or replace function app_private.paper_states(p_user uuid, p_reason text) returns jsonb language plpgsql stable security definer set search_path = '' as $$ begin raise exception 'broken'; end $$;
select pg_temp.sweep() as s \gset
select pg_temp.held(106) as h \gset
rollback;
select pg_temp.check('1 the papers check breaks: the clock stops, nobody is removed', :'s' like 'elsewhere|%' and :'h' = 'awaiting_proof', :'s');
-- The Fund popup.
select pg_temp.reset();
select pg_temp.ask_loan(1, 107, 'food', '5 hours') as ignored \gset
select pg_temp.sent_ago(1, '5 hours');
select pg_temp.paper(1, 'papers_history', 'gcash_history', '2 hours') as ignored \gset
select pg_temp.as_user(9);
select public.proof_ask_for_loan(pg_temp.u(107)) as pop \gset
select pg_temp.check('1 popup: names only what is missing, and what is in', :'pop'::jsonb->'labels' = '["Payslips for the whole month"]' and :'pop'::jsonb->'in' = '["One month of GCash or bank history"]'
  and (:'pop'::jsonb->>'elsewhere')::boolean and :'pop'::jsonb->>'remove_at' is not null, :'pop');
-- Funded anyway: the one reminder goes out about the missing one, a day after the last send.
select pg_temp.reset();
select pg_temp.ask_loan(1, 108, 'food', '40 hours') as ignored \gset
select pg_temp.sent_ago(1, '40 hours');
update public.loans set loan_status = 'Lent', funded_at = now() - interval '39 hours', lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null;
select pg_temp.paper(1, 'papers_history', 'gcash_history', '20 hours') as ignored \gset
select pg_temp.check('1 funded, one of two in 20 h ago: not yet', pg_temp.sweep() = '-');
update public.income_documents set created_at = now() - interval '25 hours';
select pg_temp.sweep() as s \gset
select pg_temp.check('1 ...a day after the last send: one reminder, about the missing one', :'s' = 'remind_funded|papers_payslips' and pg_temp.sweep() = '-', :'s');

-- 2) Our failed read waits for the team and is not a try -----------------------------------------------------------------
select pg_temp.reset();
select pg_temp.check('2 our failure can be kept', pg_temp.try($q$insert into public.evidence_card_attempts (user_id, card, path, failed) values (pg_temp.u(1), 'gscore', 'x/evidence/gscore-1.jpg', true)$q$) = 'ok');
insert into public.pre_screenings (user_id, intake) values (pg_temp.u(1), '{"work":"job","apphist":{"used":"yes"}}');
select pg_temp.check('2 the GScore we could not read: with the team, at once', pg_temp.states(1) like '%papers_gscore:waiting_team%', pg_temp.states(1));
insert into public.evidence_card_attempts (user_id, card, path, readable) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', false);
select pg_temp.check('2 a photo nobody can read: as before', pg_temp.states(1, 'pay my rent') like '%papers_bill:not_enough:unreadable%', pg_temp.states(1, 'pay my rent'));
select pg_temp.try($q$insert into public.evidence_card_attempts (user_id, card, path, failed) values (pg_temp.u(1), 'bill', 'x/evidence/bill-med-1.jpg', true)$q$) as ignored \gset
select pg_temp.check('2 the prescription we could not read: with the team', pg_temp.states(1, 'medicine for my mother') like '%papers_bill:waiting_team%', pg_temp.states(1, 'medicine for my mother'));
-- 6 tries a day: 6 of our failures and 2 reads that never answered leave all 6.
select pg_temp.reset();
select pg_temp.try($q$insert into public.evidence_card_attempts (user_id, card, path, failed) select pg_temp.u(2), 'bill', 'x' || g, true from generate_series(1, 6) g$q$) as ignored \gset
insert into public.evidence_card_attempts (user_id, card, path, created_at) select pg_temp.u(2), 'bill', 'y' || g, greatest(now() - interval '4 minutes', date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila') from generate_series(1, 2) g;
create or replace function pg_temp.tries(n int, p_readable boolean) returns int language plpgsql as $$
declare r jsonb; k int := 0;
begin
  loop
    r := public.evidence_card_begin(pg_temp.u(n), 'bill', pg_temp.u(n)::text || '/evidence/bill-' || gen_random_uuid()::text || '.jpg');
    exit when not (r->>'ok')::boolean or k > 30;
    update public.evidence_card_attempts set readable = p_readable where id = (r->>'id')::bigint;
    k := k + 1;
  end loop;
  return k;
end $$;
select pg_temp.tries(2, false) as k \gset
select pg_temp.check('2 our failures leave them their 6 tries', :'k' = '6', :'k');
select pg_temp.check('2 ...and 6 bad photos are still the most', (select count(*) from public.evidence_card_attempts where user_id = pg_temp.u(2) and readable = false) = 6);
select pg_temp.try($q$insert into public.evidence_card_attempts (user_id, card, path, failed) select pg_temp.u(3), 'bill', 'x' || g, true from generate_series(1, 20) g$q$) as ignored \gset
select pg_temp.check('2 20 sends a day in all', public.evidence_card_begin(pg_temp.u(3), 'bill', pg_temp.u(3)::text || '/evidence/bill-z.jpg')->>'reason' = 'limit');
-- End to end: the request waits for a person, they look, it goes on the board.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
select pg_temp.try($q$insert into public.evidence_card_attempts (user_id, card, path, failed) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', true)$q$) as ignored \gset
select pg_temp.ask_loan(1, 120, 'pay my rent') as h \gset
select pg_temp.check('2 the request waits for a person, the borrower is not messaged', :'h' = 'awaiting_proof' and (pg_temp.link(1)).status = 'submitted' and pg_temp.items(1) = 'papers_bill' and pg_temp.msgs() = 0,
  :'h' || ' ' || pg_temp.items(1) || ' ' || pg_temp.msgs());
select pg_temp.check('2 ...the team can open the file from that link', (pg_temp.link(1)).papers @> '[{"id":"papers_bill","file":"x/evidence/bill-1.jpg"}]', (pg_temp.link(1)).papers::text);
select pg_temp.as_user(9);
select public.review_proof_request((pg_temp.link(1)).id, 'ok');
select pg_temp.check('2 ...a person says it looks good: free, and stays free', pg_temp.held(120) = 'free');
select app_private.sync_proof_holds();
select pg_temp.check('2 ...also after the next sweep', pg_temp.held(120) = 'free');

-- 3) A sales record waits for the team ------------------------------------------------------------------------------------
select pg_temp.reset();
insert into public.loan_checkins (user_id, answers) values (pg_temp.u(1), '{"work":"sell"}');
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'other', '1 hour', '{"verdict":"needs_review"}') as doc \gset
select pg_temp.check('3 sells, a sales record a person must see: with the team', pg_temp.states(1) = 'papers_history:done,papers_payslips:waiting_team', pg_temp.states(1));
select pg_temp.ask_loan(1, 130) as h \gset
select pg_temp.check('3 ...the request waits for a person, never goes through by itself', :'h' = 'awaiting_proof' and (pg_temp.link(1)).status = 'submitted' and pg_temp.msgs() = 0);
update public.income_documents set decision = 'approved', decided_by = 'auto (AI lend)' where id = :'doc';
select pg_temp.check('3 ...an automatic approval would prove nothing', pg_temp.states(1) not like '%papers_payslips:done%', pg_temp.states(1));
update public.income_documents set decided_by = 'Emma' where id = :'doc';
select app_private.sync_proof_holds();
select pg_temp.check('3 ...a person approves it: done, and the request is free', pg_temp.states(1) = 'papers_history:done,papers_payslips:done' and pg_temp.held(130) = 'free', pg_temp.states(1));
update public.income_documents set decision = null, decided_by = null, verdict = 'resend', resend_reason = 'not_financial' where id = :'doc';
select pg_temp.check('3 a selfie from someone who sells: sent back, as before', pg_temp.states(1) = 'papers_history:done,papers_payslips:not_enough:wrong_paper', pg_temp.states(1));
update public.income_documents set verdict = 'needs_review', resend_reason = null where id = :'doc';
update public.loan_checkins set answers = '{"work":"job"}';
select pg_temp.check('3 someone with a job: an odd paper is still not a payslip', pg_temp.states(1) = 'papers_history:done,papers_payslips:not_enough:wrong_paper', pg_temp.states(1));
create or replace function pg_temp.sells(n int) returns text language plpgsql as $$
declare b boolean; begin execute 'select public.papers_sells($1)' into b using pg_temp.u(n); return b::text; exception when others then return sqlerrm; end $$;
select pg_temp.check('3 who sells: the check-in says so, a job does not', pg_temp.sells(1) = 'false', pg_temp.sells(1));
update public.loan_checkins set answers = '{"work":"sell"}';
select pg_temp.check('3 ...sells', pg_temp.sells(1) = 'true', pg_temp.sells(1));
select pg_temp.sw('papers_rule', 'off');
select pg_temp.check('3 ...rule off: nobody is asked for sales records, so as before', pg_temp.sells(1) = 'false', pg_temp.sells(1));

-- 5) Our own waiting link opens again when its paper is not enough -------------------------------------------------------
select pg_temp.reset();
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
select pg_temp.paper(1, 'papers_history', 'gcash_history', '10 minutes', '{"days":9,"verdict":"needs_review"}') as doc \gset
update public.income_documents set status = 'processing', doc_type = null, extracted = '{}' where id = :'doc';
select pg_temp.ask_loan(1, 150) as h \gset
select pg_temp.check('5 a read that takes long: waits on our own link, no message', :'h' = 'awaiting_proof' and (pg_temp.link(1)).status = 'submitted' and pg_temp.msgs() = 0);
update public.proof_requests set sent_at = now() - interval '30 hours', submitted_at = now() - interval '30 hours', created_at = now() - interval '30 hours';
update public.income_documents set status = 'done', doc_type = 'gcash_history', extracted = jsonb_build_object('period_start', current_date - 9, 'period_end', current_date) where id = :'doc';
select app_private.sync_proof_holds();
select pg_temp.check('5 ...the read says 10 days only: the link opens, the history is asked', (pg_temp.link(1)).status = 'open' and pg_temp.items(1) = 'papers_history' and pg_temp.held(150) = 'awaiting_proof' and pg_temp.links(1) = 1,
  (pg_temp.link(1)).status || ' ' || pg_temp.items(1));
select pg_temp.check('5 ...they are told once', pg_temp.msgs() = 1, pg_temp.msgs()::text);
select pg_temp.check('5 ...the hours start now, not 30 h ago', (pg_temp.link(1)).sent_at > now() - interval '1 minute' and pg_temp.sweep() = '-' and pg_temp.held(150) = 'awaiting_proof');
select app_private.sync_proof_holds();
select pg_temp.check('5 ...and not told again at the next sweep', pg_temp.msgs() = 1 and pg_temp.links(1) = 1);
-- A link they sent themselves is the team's to look at: not opened by the rule.
select pg_temp.reset();
select pg_temp.ask_loan(1, 151) as ignored \gset
update public.proof_requests set status = 'submitted', submitted_at = now(), files = '[{"item":"papers_history","path":"t/a.jpg"},{"item":"papers_payslips","path":"t/b.jpg"}]';
select app_private.sync_proof_holds();
select pg_temp.check('5 a link with their files stays with the team', (pg_temp.link(1)).status = 'submitted' and pg_temp.msgs() = 1);

-- 6) "Emergency" + "A bill that can't wait" is for a bill -----------------------------------------------------------------
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
select pg_temp.ask_loan(1, 160, 'Emergency') as h \gset
select pg_temp.check('6 "Emergency" alone asks no bill', :'h' = 'free');
insert into public.loan_sick_answers (loan_id, user_id, what_happened) values (pg_temp.u(160), pg_temp.u(1), 'bill');
select pg_temp.check('6 "A bill that can''t wait": the bill is asked, the request waits', pg_temp.held(160) = 'awaiting_proof' and pg_temp.items(1) = 'papers_bill' and pg_temp.msgs() = 1, pg_temp.held(160));
select app_private.sync_proof_holds(); select app_private.sync_proof_holds();
select pg_temp.check('6 ...and the sweep does not undo it', pg_temp.held(160) = 'awaiting_proof' and pg_temp.msgs() = 1);
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'bills:bill', '{"readable":true}');
select app_private.sync_proof_holds();
select pg_temp.check('6 ...the bill comes: free', pg_temp.held(160) = 'free');
select pg_temp.check('6 the form: the same words ask the bill, not the prescription', pg_temp.form(1, 'Emergency / a bill that can''t wait') = 'papers_history:done,papers_payslips:done,papers_bill:done'
  and not app_private.papers_reason_is_medical('Emergency / a bill that can''t wait'));
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
select pg_temp.ask_loan(1, 161, 'Emergency') as ignored \gset
insert into public.loan_sick_answers (loan_id, user_id, what_happened) values (pg_temp.u(161), pg_temp.u(1), 'accident');
select pg_temp.check('6 any other answer asks no bill', pg_temp.held(161) = 'free' and pg_temp.links(1) = 0);

-- 7) "Fund anyway" is for that one loan -----------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.ask_loan(1, 170, 'pay my rent', '2 hours') as h \gset
select pg_temp.as_user(9);
select public.fund_without_proof(pg_temp.u(170), 'Repaid two loans on time') is not null as ignored \gset
select app_private.sync_proof_holds(); select pg_temp.sweep() as ignored \gset
select pg_temp.check('7 loan A funded anyway, still waiting: free', :'h' = 'awaiting_proof' and pg_temp.held(170) = 'free' and pg_temp.msgs() = 1);
update public.loans set reason = 'pay my rent and the water bill', loan_amount = 40, on_hold_since = now(), on_hold_reason = 'over_cap' where id = pg_temp.u(170);
update public.loans set on_hold_since = null, on_hold_reason = null where id = pg_temp.u(170);
select app_private.sync_proof_holds();
select pg_temp.check('7 ...edited, held for something else and freed: still free, not asked', pg_temp.held(170) = 'free' and pg_temp.msgs() = 1);
-- A second request while A waits: the rule's, and A stays free although a newer link holds B.
select pg_temp.check('7 loan B next to it waits for the papers', pg_temp.ask_loan(1, 171, 'food') = 'awaiting_proof' and pg_temp.held(170) = 'free');
select app_private.sync_proof_holds();
select pg_temp.check('7 ...B is not asked for A''s bill', pg_temp.items(1) = 'papers_history,papers_payslips', pg_temp.items(1));
select pg_temp.as_user(9);
select public.fund_without_proof(pg_temp.u(171), 'Knows the family well') is not null as ignored \gset
select app_private.sync_proof_holds(); select pg_temp.sweep() as ignored \gset
select pg_temp.check('7 "Fund anyway" on B too: both free', pg_temp.held(170) = 'free' and pg_temp.held(171) = 'free', pg_temp.held(170) || ' ' || pg_temp.held(171));
select pg_temp.as_user(9);
select pg_temp.check('7 ...the popup of A does not stop the team again', public.proof_ask_for_loan(pg_temp.u(170)) is null or public.proof_ask_for_loan(pg_temp.u(170))->'fund_anyway' <> 'null', public.proof_ask_for_loan(pg_temp.u(170))::text);
-- A newer link for B must not park A.
select pg_temp.reset();
select pg_temp.ask_loan(1, 172, 'food', '2 hours') as ignored \gset
select pg_temp.as_user(9);
select public.fund_without_proof(pg_temp.u(172), 'Repaid two loans on time') is not null as ignored \gset
insert into public.proof_requests (user_id, items, created_by, sent_at) values (pg_temp.u(1), '[{"id":"cf_bank","kind":"proof","label":"GCash history"}]', 'Emma', now() + interval '1 second');
select app_private.sync_proof_holds();
select pg_temp.check('7 a newer link does not park loan A', pg_temp.held(172) = 'free', pg_temp.held(172));
-- A is funded; the next request 1 day and 80 days later.
create or replace function pg_temp.next_loan(ago interval, p_papers boolean) returns text language plpgsql as $$
declare h text;
begin
  perform pg_temp.reset();
  perform pg_temp.ask_loan(1, 173, 'food');
  perform pg_temp.as_user(9);
  perform public.fund_without_proof(pg_temp.u(173), 'Repaid two loans on time');
  update public.proof_requests set funded_anyway_at = now() - ago;
  update public.loans set loan_status = 'Lent', repayment_status = 'Paid', created_at = now() - ago - interval '1 hour', funded_at = now() - ago, lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null;
  update public.proof_requests set created_at = now() - ago - interval '1 hour', expires_at = now() - ago + interval '14 days';
  if p_papers then
    perform pg_temp.paper(1, 'papers_history', 'gcash_history', '1 hour');
    perform pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}');
  end if;
  delete from public.calls;
  h := pg_temp.form(1);
  return h || ' / ' || pg_temp.ask_loan(1, 174) || ' / ' || pg_temp.msgs() || ' told';
end $$;
select pg_temp.next_loan('1 day', false) as n1 \gset
select pg_temp.check('7 loan B a day later: the form asks, the request waits, they are told', :'n1' = 'papers_history:missing,papers_payslips:missing / awaiting_proof / 1 told', :'n1');
select pg_temp.next_loan('80 days', false) as n80 \gset
select pg_temp.check('7 loan B 80 days later: the same', :'n80' = 'papers_history:missing,papers_payslips:missing / awaiting_proof / 1 told', :'n80');
select pg_temp.next_loan('1 day', true) as nall \gset
select pg_temp.check('7 everything in: loan B goes out with no ask', :'nall' = 'papers_history:done,papers_payslips:done / free / 0 told', :'nall');
-- The team's pass keeps its own rule.
select pg_temp.reset();
insert into public.paper_passes (user_id, given_by, reason, ends_at) values (pg_temp.u(1), pg_temp.u(9), 'No payslips at her job', now() + interval '7 days');
select pg_temp.check('7 the pass is as before', pg_temp.ask_loan(1, 175) = 'free' and pg_temp.form(1) = 'off');

-- 8) The payday moved ------------------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
insert into public.pay_landings (user_id, status, payday) values (pg_temp.u(1), 'unclear', null);
select pg_temp.ask_loan(1, 180) as h \gset
update public.pay_landings set payday = (now() at time zone 'Asia/Manila')::date - 50 where user_id = pg_temp.u(1);
select pg_temp.check('8 a payday we can now ask about: asked', :'h' = 'free' and pg_temp.held(180) = 'awaiting_proof' and pg_temp.items(1) = 'papers_pay_lands', :'h' || ' ' || pg_temp.held(180));

-- 9) Paid in cash, on the link -----------------------------------------------------------------------------------------------
select pg_temp.check('9 the link says what to do when paid in cash', (pg_temp.link(1)).items->0->>'hint' like '%from % to today. Paid in cash? Tap “I don’t have this” and tell us', (pg_temp.link(1)).items->0->>'hint');
select pg_temp.as_user(1);
select pg_temp.check('9 ...the form does not (it has its own button)', (select x->>'hint' not like '%Paid in cash%' from jsonb_array_elements(public.my_papers('food')->'papers') x where x->>'id' = 'papers_pay_lands'));
select (pg_temp.link(1)).items->0->>'hint' as before_hint \gset
update public.pay_landings set payday = (now() at time zone 'Asia/Manila')::date - 45 where user_id = pg_temp.u(1);
select pg_temp.check('8 the payday moves again: the open link asks from the new day, no second message', (pg_temp.link(1)).items->0->>'hint' <> :'before_hint' and pg_temp.msgs() = 1 and pg_temp.links(1) = 1,
  (pg_temp.link(1)).items->0->>'hint');

-- Who may call what
select pg_temp.check('the new functions are not for borrowers', pg_temp.sells(1) in ('true', 'false') and not has_function_privilege('authenticated', 'public.papers_sells(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.papers_sells(uuid)', 'execute') and has_function_privilege('service_role', 'public.papers_sells(uuid)', 'execute'));

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

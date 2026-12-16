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
  delete from public.telegram_bot_settings where key = 'proof_guard_many_at';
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
  update public.loans set on_hold_since = created_at where id = pg_temp.u(p_n) and on_hold_reason = 'awaiting_proof';   -- parked when it was made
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

-- 1) Once anything came in, the sweep does nothing towards them -----------------------------------------------------------
-- The sweep every 15 minutes from now on for p_hours, every last reminder delivered: "action@hours from now". The whole 48
-- hours of every situation, next to what was live before: papers_last_check.sh compare.
create or replace function pg_temp.steps(p_hours int) returns text language plpgsql as $$
declare t timestamptz; i jsonb; s text := '';
begin
  for k in 0..p_hours * 4 loop
    t := now() + k * interval '15 minutes';
    for i in select * from jsonb_array_elements(public.proof_guard_sweep(false, t)->'items') loop
      s := s || case when s = '' then '' else ' ' end || (i->>'action') || '@' || round(k / 4.0, 2)::float8;
    end loop;
    update public.proof_requests set last_call_ok = true where last_call_at = t;
  end loop;
  return coalesce(nullif(s, ''), '-');
end $$;
create or replace function pg_temp.team_link(ago interval) returns void language sql as $$
  insert into public.proof_requests (user_id, items, created_by, created_at, sent_at) values (pg_temp.u(1),
    '[{"id":"cf_bank","kind":"proof","label":"GCash history"},{"id":"cf_payslips","kind":"proof","label":"Payslips"}]', 'Emma', now() - ago, now() - ago) $$;
-- Asked 30 h ago, both reminders went out: without a send the next sweep removes the request.
create or replace function pg_temp.due(p_loan int, p_reason text default 'food') returns void language plpgsql as $$
begin
  perform pg_temp.reset();
  perform pg_temp.ask_loan(1, p_loan, p_reason, '30 hours');
  perform pg_temp.sent_ago(1, '30 hours');
  update public.proof_requests set reminded_at = now() - interval '26 hours', last_call_at = now() - interval '10 hours', last_call_ok = true;
end $$;
select pg_temp.due(100);
select pg_temp.check('1 nothing came: removed, as before', pg_temp.sweep() = 'remove|papers_history+papers_payslips' and pg_temp.held(100) = 'gone');
create or replace function pg_temp.after(p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.due(110);
  execute p_sql;
  return pg_temp.steps(30) || ' ' || pg_temp.held(110);
end $$;
create or replace function pg_temp.docs(p_rest text) returns text language sql as $$
  select 'insert into public.income_documents (user_id, created_at, doc_type, status, verdict, note, metrics) values (pg_temp.u(1), now() - interval ''10 minutes'', ' || p_rest || ')' $$;
select pg_temp.check('1 ' || n || ': no reminder, no removal, the team hears once a day', pg_temp.after(q) = 'elsewhere@0 elsewhere@24 awaiting_proof', pg_temp.after(q))
from (values
  ('a good history, the payslips still missing', $q$select pg_temp.paper(1, 'papers_history', 'gcash_history', '10 minutes')$q$),
  ('a paper sent back by the AI', pg_temp.docs($q$'payslip', 'done', 'resend', null, null$q$)),
  ('half a month of payslips', pg_temp.docs($q$'payslip', 'done', 'looks_good', null, '{"pay_month":{"status":"part"}}'$q$)),
  ('a paper not read yet', pg_temp.docs($q$null, 'pending', null, null, null$q$)),
  ('the website link (moodeng.app/send)', pg_temp.docs($q$null, 'pending', null, 'Sent on the website link', null$q$)),
  ('one upload with two kinds of paper in it', pg_temp.docs($q$'gcash_history', 'done', 'looks_good', null, '{}'$q$)),
  ('a photo in Messenger', $q$insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '10 minutes')$q$),
  ('a photo the sorter left out', $q$insert into public.messenger_attachments (user_id, kind, sent_at, skipped) values (pg_temp.u(1), 'image', now() - interval '10 minutes', 'not_relevant')$q$),
  ('a video in Messenger', $q$insert into public.messenger_attachments (user_id, kind, sent_at, skipped) values (pg_temp.u(1), 'video', now() - interval '10 minutes', 'video_not_stored')$q$),
  ('the statement step of a request', $q$insert into public.borrower_statements (user_id, submitted_at, status, context) values (pg_temp.u(1), now() - interval '10 minutes', 'alternative', 'loan_request')$q$),
  ('a PDF opened with their password', $q$insert into public.locked_pdfs (bucket, path, user_id, opened_at, opened_how) values ('proof-requests', 'x', pg_temp.u(1), now() - interval '10 minutes', 'chat')$q$),
  ('a bill photo nobody can read', $q$insert into public.evidence_card_attempts (user_id, card, path, readable, created_at) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', false, now() - interval '10 minutes')$q$),
  ('a rent photo we failed to read', $q$insert into public.evidence_card_attempts (user_id, card, path, failed, created_at) values (pg_temp.u(1), 'rent', 'x/evidence/rent-1.jpg', true, now() - interval '10 minutes')$q$),
  ('their other open link', $q$insert into public.proof_requests (user_id, items, created_by, created_at, sent_at, status, submitted_at, files)
     values (pg_temp.u(1), '[{"id":"cf_bank","kind":"proof","label":"GCash history"}]', 'Emma', now() - interval '5 days', now() - interval '5 days', 'submitted', now() - interval '10 minutes', '[{"item":"cf_bank","path":"a"}]')$q$),
  ('a person approved a paper sent before the ask', $q$insert into public.income_documents (user_id, created_at, doc_type, verdict, decision, decided_by, decided_at)
     values (pg_temp.u(1), now() - interval '40 hours', 'coe', 'needs_review', 'approved', 'Emma', now() - interval '10 minutes')$q$)
) t(n, q);
select pg_temp.check('1 ' || n || ': not something they sent, as before', pg_temp.after(q) = 'remove@0 gone', pg_temp.after(q))
from (values
  ('"I''m paid in cash"', $q$insert into public.paid_in_cash_says (user_id, said_at) values (pg_temp.u(1), now() - interval '10 minutes')$q$),
  ('the AI approved a paper sent before the ask', $q$insert into public.income_documents (user_id, created_at, doc_type, verdict, decision, decided_by, decided_at)
     values (pg_temp.u(1), now() - interval '40 hours', 'coe', 'needs_review', 'approved', 'auto (AI lend)', now() - interval '10 minutes')$q$)
) t(n, q);
-- They sent something, then make a second request: the link goes out again for its bill, and neither is removed.
select pg_temp.due(112);
select pg_temp.paper(1, 'papers_payslips', 'coe', '20 hours', '{"verdict":"needs_review"}') as ignored \gset
select pg_temp.ask_loan(1, 113, 'pay my rent', '12 hours') as h \gset
update public.proof_requests set sent_at = now() - interval '12 hours';
select pg_temp.steps(30) as s \gset
select pg_temp.check('1 a COE waits for us, then one more request: both are quiet', :'h' = 'awaiting_proof' and :'s' = 'elsewhere@0 elsewhere@24' and pg_temp.held(112) = 'awaiting_proof' and pg_temp.held(113) = 'awaiting_proof', :'s');
-- The link going out again by itself does not hide what came before; the team's own new link is a new ask.
select pg_temp.due(111);
select pg_temp.paper(1, 'papers_history', 'gcash_history', '20 hours') as ignored \gset
update public.proof_requests set sent_at = now() - interval '19 hours';
select pg_temp.steps(30) as s \gset
select pg_temp.check('1 sent again by itself after they sent: still quiet', :'s' = 'elsewhere@0 elsewhere@24', :'s');
insert into public.proof_requests (user_id, items, created_by) values (pg_temp.u(1), '[{"id":"job","kind":"proof","label":"Your company ID"}]', 'Emma');
select pg_temp.steps(30) as s \gset
select pg_temp.check('1 a new link of the team: its own 4 / 20 / 24 hours', :'s' = 'remind@4 last_call@20 remove@24', :'s');

-- 1b) Who starts the hours ------------------------------------------------------------------------------------------------
-- "Ask again": from that tap, also before the message went out.
select pg_temp.due(120);
update public.proof_requests set status = 'submitted', submitted_at = now() - interval '9 hours', files = '[{"item":"papers_history","path":"x/1.jpg"}]';
select pg_temp.as_user(9);
select public.review_proof_request((pg_temp.link(1)).id, 'ask_again', 'The payslip is cut off');
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b asked again: the full 4 / 20 / 24 hours from that tap', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.held(120) = 'gone', :'s');
-- ... but not while a paper they sent before it was not read yet, or is read only now.
select pg_temp.due(121);
insert into public.income_documents (user_id, created_at, doc_type, status) values (pg_temp.u(1), now() - interval '10 minutes', null, 'processing');
select pg_temp.as_user(9);
select public.review_proof_request((pg_temp.link(1)).id, 'ask_again', 'The payslip is cut off');
update public.proof_requests set reviewed_at = now() - interval '5 minutes', sent_at = now() - interval '5 minutes';
select pg_temp.steps(2) as s1 \gset
update public.income_documents set status = 'done', doc_type = 'payslip', verdict = 'looks_good', analyzed_at = now();
select pg_temp.steps(23) as s2 \gset
select pg_temp.check('1b a paper still being read at that tap: quiet, also once it is read', :'s1' = 'elsewhere@0' and :'s2' = '-', :'s1' || ' ' || :'s2');

-- A person declines what they sent: asked again at once, full hours from then.
create or replace function pg_temp.declined(p_sql text, p_by text default 'Emma') returns text language plpgsql as $$
begin
  perform pg_temp.due(122);
  perform pg_temp.paper(1, 'papers_history', 'gcash_history', '9 hours');
  execute p_sql;
  perform pg_temp.sweep();
  update public.income_documents set decision = 'declined', decided_by = p_by, decided_at = now() where doc_type = 'coe';
  return pg_temp.steps(30) || ' ' || pg_temp.held(122);
end $$;
create or replace function pg_temp.coe(p_more text default '') returns text language sql as $$
  select 'insert into public.income_documents (user_id, created_at, doc_type, verdict, note) values (pg_temp.u(1), now() - interval ''8 hours'', ''coe'', ''needs_review'', ''Sent on Messenger'')' || p_more $$;
select pg_temp.check('1b ' || n || ': the full 4 / 20 / 24 hours from that moment', pg_temp.declined(q) = 'remind@4 last_call@20 remove@24 gone', pg_temp.declined(q))
from (values
  ('a COE from the form declined', $q$select pg_temp.paper(1, 'papers_payslips', 'coe', '8 hours', '{"verdict":"needs_review"}')$q$),
  ('a COE on /documents declined', pg_temp.coe()),
  ('a COE from Messenger declined', pg_temp.coe($q$; insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '8 hours 1 minute')$q$))) t(n, q);
select pg_temp.check('1b a COE declined, ' || n || ': quiet', pg_temp.declined(pg_temp.coe(q), who) = 'elsewhere@24 awaiting_proof', pg_temp.declined(pg_temp.coe(q), who))
from (values
  ('a remittance waits for the team', $q$; insert into public.income_documents (user_id, created_at, doc_type, verdict) values (pg_temp.u(1), now() - interval '7 hours', 'remittance', 'needs_review')$q$, 'Emma'),
  ('a photo in Messenger nobody looked at', $q$; insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '5 hours')$q$, 'Emma'),
  ('another link of theirs waits', $q$; insert into public.proof_requests (user_id, items, created_by, created_at, sent_at, status, submitted_at, files)
     values (pg_temp.u(1), '[{"id":"job","kind":"proof","label":"Work ID"}]', 'Emma', now() - interval '5 days', now() - interval '5 days', 'submitted', now() - interval '7 hours', '[{"item":"job","path":"a"}]')$q$, 'Emma'),
  ('by the AI, not by a person', '', 'auto (gambling)')) t(n, q, who);
-- On our own waiting link: the decline opens it, they are told once.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history', '40 hours') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'coe', '40 hours', '{"verdict":"needs_review"}') as doc \gset
select pg_temp.ask_loan(1, 123, 'food', '39 hours') as ignored \gset
select pg_temp.check('1b (all in and with the team: our own waiting link)', (pg_temp.link(1)).status = 'submitted' and pg_temp.msgs() = 0);
update public.income_documents set decision = 'declined', decided_by = 'Emma', decided_at = now() where id = :'doc';
select pg_temp.check('1b ...declined: the link opens at once, told once', (pg_temp.link(1)).status = 'open' and pg_temp.items(1) = 'papers_payslips' and pg_temp.msgs() = 1);
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b ...and the full hours follow', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.msgs() = 1, :'s');
-- A decline from before this file: nothing starts.
select pg_temp.due(124);
alter table public.income_documents disable trigger proof_after_decline;
insert into public.income_documents (user_id, created_at, doc_type, verdict, decision, decided_by, decided_at) values (pg_temp.u(1), now() - interval '25 hours', 'coe', 'needs_review', 'declined', 'Emma', now() - interval '24 hours');
alter table public.income_documents enable trigger proof_after_decline;
select pg_temp.steps(20) as s \gset
select pg_temp.check('1b declined before this went live: quiet, as it was', :'s' = 'elsewhere@0', :'s');
-- Parked only now (it was held for a call before): the hours start when the guard parked it.
select pg_temp.due(125);
update public.loans set on_hold_since = now() - interval '29 hours', on_hold_reason = 'no_show';
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b held for a call: the guard leaves it alone', :'s' = '-' and pg_temp.held(125) = 'no_show', :'s');
update public.loans set on_hold_since = null, on_hold_reason = null;
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b ...free again and parked for the papers: the full hours from now', :'s' = 'remind@4 last_call@20 remove@24', :'s');

-- 1c) Our own change of mind asks once and never removes ---------------------------------------------------------------------
-- (Our own waiting link that opens again: section 5.) The payday read says "not landed" when the request is on the board.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history', '11 hours') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '11 hours', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
select pg_temp.ask_loan(1, 130, 'food', '10 hours') as h \gset
insert into public.pay_landings (user_id, status, payday) values (pg_temp.u(1), 'not_landed', (now() at time zone 'Asia/Manila')::date - 5);
select pg_temp.check('1c on the board, the payday read later: asked once, parked', :'h' = 'free' and pg_temp.held(130) = 'awaiting_proof' and pg_temp.items(1) = 'papers_pay_lands' and pg_temp.msgs() = 1, pg_temp.held(130));
select public.proof_guard_sweep(true, now())->'items'->0 as i \gset
select pg_temp.as_user(9);
select pg_temp.check('1c ...and the team is not told that they sent something', (:'i'::jsonb->>'ours')::boolean and (public.proof_ask_for_loan(pg_temp.u(130))->>'ours')::boolean, :'i');
update public.proof_requests set sent_at = now() + interval '1 second';
select pg_temp.steps(40) as s \gset
select pg_temp.check('1c ...the team hears, no reminder, no removal', :'s' = 'elsewhere@0 elsewhere@24' and pg_temp.held(130) = 'awaiting_proof' and pg_temp.msgs() = 1, :'s');
-- A paper added to the link while it is parked.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_payslips', 'payslip', '31 hours', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
select pg_temp.ask_loan(1, 131, 'food', '30 hours') as ignored \gset
select pg_temp.sent_ago(1, '30 hours');
update public.proof_requests set reminded_at = now() - interval '26 hours', last_call_at = now() - interval '10 hours', last_call_ok = true;
update public.income_documents set verdict = 'resend', resend_reason = 'blurry', metrics = '{}';
select pg_temp.steps(30) as s \gset
select pg_temp.check('1c a paper we had counted as in turns out not to be: asked once, never removed', :'s' = 'elsewhere@0 elsewhere@24' and pg_temp.items(1) = 'papers_history,papers_payslips' and pg_temp.msgs() = 2, :'s' || ' ' || pg_temp.msgs());
-- The bill of "A bill that can't wait" is their own answer: a new ask with its full hours, never a last reminder at once.
select pg_temp.due(132, 'Emergency');
insert into public.loan_sick_answers (loan_id, user_id, what_happened) values (pg_temp.u(132), pg_temp.u(1), 'bill');
select pg_temp.steps(30) as s \gset
select pg_temp.check('1c a bill added to a parked request: the full 4 / 20 / 24 hours', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.msgs() = 2, :'s' || ' ' || pg_temp.msgs());
select pg_temp.due(133, 'Emergency');
select pg_temp.paper(1, 'papers_history', 'gcash_history', '3 hours') as ignored \gset
insert into public.loan_sick_answers (loan_id, user_id, what_happened) values (pg_temp.u(133), pg_temp.u(1), 'bill');
select pg_temp.steps(30) as s \gset
select pg_temp.check('1c ...they had sent something: quiet', :'s' = 'elsewhere@0 elsewhere@24' and pg_temp.held(133) = 'awaiting_proof', :'s');

-- A photo of it came with the request, and our read says later that nobody can read it: asked once, quiet, also when that
-- photo is days old.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history', '1 hour') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
insert into public.evidence_card_attempts (user_id, card, path, readable, created_at) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', null, now() - interval '1 minute');
select pg_temp.ask_loan(1, 134, 'Emergency') as ignored \gset
insert into public.loan_sick_answers (loan_id, user_id, what_happened) values (pg_temp.u(134), pg_temp.u(1), 'bill');
update public.evidence_card_attempts set readable = false;
select app_private.sync_proof_holds();
update public.evidence_card_attempts set created_at = now() - interval '2 days';
update public.loans set created_at = now() - interval '47 hours';
select app_private.sync_proof_holds();
select pg_temp.steps(30) as s \gset
select pg_temp.check('1c ...a bad photo of the bill, sent before: asked, never removed', pg_temp.items(1) = 'papers_bill' and :'s' = 'elsewhere@0 elsewhere@24' and pg_temp.held(134) = 'awaiting_proof', :'s' || ' ' || pg_temp.items(1));
-- They change what the loan is for while it waits: the bill is theirs to send, with its full hours, as before.
select pg_temp.due(135);
update public.loans set reason = 'pay my rent';
select app_private.sync_proof_holds();
select pg_temp.steps(30) as s \gset
select pg_temp.check('1c ...the reason changed to a bill: the full hours from then', :'s' = 'remind@4 last_call@20 remove@24', :'s');

-- 1d) Only a request the guard holds --------------------------------------------------------------------------------------------
-- A funded anyway with a team link open, then B: on the board, so it is left alone (the review's finding 1).
create or replace function pg_temp.b_after_a(p_rule text, p_pass boolean, p_items jsonb) returns text language plpgsql as $$
begin
  perform pg_temp.reset();
  perform pg_temp.paper(1, 'papers_history', 'gcash_history', '5 days');
  perform pg_temp.paper(1, 'papers_payslips', 'payslip', '5 days', '{"metrics":{"pay_month":{"status":"full"}}}');
  perform pg_temp.sw('papers_rule', p_rule);
  insert into public.proof_requests (user_id, items, created_by, created_at, sent_at) values (pg_temp.u(1), p_items, 'Emma', now() - interval '3 days', now() - interval '3 days');
  perform pg_temp.ask_loan(1, 140, 'food', '2 days');
  perform pg_temp.as_user(9);
  perform public.fund_without_proof(pg_temp.u(140), 'Repaid two loans on time');
  update public.loans set loan_status = 'Lent', funded_at = now() - interval '40 hours', lender_user_id = pg_temp.u(9) where id = pg_temp.u(140);
  if p_pass then insert into public.paper_passes (user_id, given_by, reason, ends_at) values (pg_temp.u(1), pg_temp.u(9), 'No payslips at her job', now() + interval '7 days'); end if;
  return pg_temp.ask_loan(1, 141, 'food', '1 second') || ' ' || pg_temp.steps(30) || ' ' || pg_temp.held(141);
end $$;
select pg_temp.check('1d loan B on the board, ' || n || ': no reminder, no removal', pg_temp.b_after_a(r, p, i) = 'free - free', pg_temp.b_after_a(r, p, i))
from (values ('a team question', 'on', false, '[{"id":"q_1","kind":"question","label":"Who is your boss?"}]'::jsonb), ('a pass', 'on', true, '[{"id":"cf_payslips","kind":"proof","label":"Payslips"}]'),
  ('the papers rule off', 'off', false, '[{"id":"cf_payslips","kind":"proof","label":"Payslips"}]')) t(n, r, p, i);

-- "More than 5 at once, none removed": once a day.
select pg_temp.reset();
select public.proof_guard_sweep(false, now()) as none \gset
select pg_temp.check('1d nobody waiting: no error, nothing blocked', :'none'::jsonb->'items' = '[]' and :'none'::jsonb->>'too_many' is null, :'none');
insert into public.users (id) select pg_temp.u(n) from generate_series(501, 507) n on conflict do nothing;
select count(pg_temp.ask_loan(n, 1000 + n, 'food', '50 hours')) as ignored from generate_series(501, 507) n \gset
update public.proof_requests set sent_at = now() - interval '50 hours', created_at = now() - interval '50 hours', last_call_at = now() - interval '10 hours', last_call_ok = true;
select public.proof_guard_sweep(true, now())->>'too_many' as dry \gset
select string_agg(coalesce(public.proof_guard_sweep(false, now() + h * interval '1 hour')->>'too_many', '-'), ' ' order by h) as many from (values (0), (0.25), (12), (23.75), (24), (24.25), (48)) t(h) \gset
select pg_temp.check('1d more than 5 removals: none, and the team hears once a day', :'dry' = '7' and :'many' = '7 - - - 7 - 7' and (select count(*) from public.loans) = 7, :'dry' || ' / ' || :'many');

-- 1e) What the team is told -----------------------------------------------------------------------------------------------------
select pg_temp.due(150);
select pg_temp.paper(1, 'papers_history', 'gcash_history', '2 hours') as ignored \gset
select public.proof_guard_sweep(true, now())->'items'->0 as i \gset
select pg_temp.check('1e the note: what our system cannot find, apart from what we asked', :'i'::jsonb->'team_view' = '{"in":["One month of GCash or bank history"],"unsure":[],"missing":["Payslips for the whole month"]}'
  and jsonb_array_length(:'i'::jsonb->'items') = 2, :'i');
select pg_temp.as_user(9);
select public.proof_ask_for_loan(pg_temp.u(150)) as pop \gset
select pg_temp.check('1e ...they did send something', :'i'::jsonb->>'ours' = 'false' and :'pop'::jsonb->>'ours' = 'false');
select pg_temp.check('1e the Fund popup: the same, and no removal date', :'pop'::jsonb->'team_view' = :'i'::jsonb->'team_view' and (:'pop'::jsonb->>'elsewhere')::boolean and :'pop'::jsonb->>'remove_at' is null
  and jsonb_array_length(:'pop'::jsonb->'labels') = 2, :'pop');
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, created_at, sent_at) values (pg_temp.u(1),
  '[{"id":"cf_bank","kind":"proof","label":"GCash history"},{"id":"job","kind":"proof","label":"Your company ID"}]', 'Emma', now() - interval '5 hours', now() - interval '5 hours');
select pg_temp.ask_loan(1, 151, 'food', '5 hours') as ignored \gset
select pg_temp.as_user(9);
select public.proof_ask_for_loan(pg_temp.u(151)) as pop \gset
select pg_temp.check('1e nothing came: the popup has the removal date', not (:'pop'::jsonb->>'elsewhere')::boolean and :'pop'::jsonb->>'remove_at' is not null, :'pop');
select pg_temp.paper(1, 'papers_history', 'gcash_history', '2 hours') as ignored \gset
select public.proof_ask_for_loan(pg_temp.u(151))->'team_view' as v \gset
select pg_temp.check('1e the team''s own question: our system cannot tell', :'v'::jsonb = '{"in":["GCash history"],"unsure":["Your company ID"],"missing":[]}', :'v');
-- The view breaks, or the papers rule is off: no view, and still nobody is removed.
begin;
create or replace function app_private.paper_states(p_user uuid, p_reason text) returns jsonb language plpgsql stable security definer set search_path = '' as $$ begin raise exception 'broken'; end $$;
select coalesce(public.proof_ask_for_loan(pg_temp.u(151))->>'team_view', 'none') || ' ' || pg_temp.steps(30) as s \gset
rollback;
select pg_temp.check('1e the papers check breaks: no view, quiet', :'s' = 'none elsewhere@0 elsewhere@24', :'s');
select pg_temp.sw('papers_rule', 'off');
select public.proof_guard_sweep(true, now())->'items'->0 as i \gset
select pg_temp.check('1e papers rule off: something came in, no view', :'i'::jsonb->>'action' = 'elsewhere' and :'i'::jsonb->>'team_view' is null, :'i');
-- Funded while the link was open (no "Fund anyway"): the one reminder as before, and not once something came in.
select pg_temp.due(152);
update public.loans set loan_status = 'Lent', funded_at = now() - interval '29 hours', lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null;
update public.proof_requests set reminded_at = null;
begin;
select pg_temp.sweep() || ' ' || pg_temp.sweep() as s \gset
rollback;
select pg_temp.check('1e funded: one reminder, as before', :'s' = 'remind_funded|papers_history+papers_payslips -', :'s');
insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'video', now() - interval '20 hours');
select pg_temp.check('1e ...not once something came in', pg_temp.sweep() = '-');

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
update public.income_documents set status = 'done', doc_type = 'gcash_history', verdict = 'looks_good', extracted = jsonb_build_object('period_start', current_date - 9, 'period_end', current_date) where id = :'doc';
select app_private.sync_proof_holds();
select pg_temp.check('5 ...the read says 10 days only: the link opens, the history is asked', (pg_temp.link(1)).status = 'open' and pg_temp.items(1) = 'papers_history' and pg_temp.held(150) = 'awaiting_proof' and pg_temp.links(1) = 1,
  (pg_temp.link(1)).status || ' ' || pg_temp.items(1));
select pg_temp.check('5 ...they are told once', pg_temp.msgs() = 1, pg_temp.msgs()::text);
select pg_temp.steps(40) as s \gset
select pg_temp.check('5 ...it was our read that changed: the team hears, no reminder, no removal, not told again', :'s' = 'elsewhere@0 elsewhere@24' and pg_temp.held(150) = 'awaiting_proof' and pg_temp.msgs() = 1 and pg_temp.links(1) = 1, :'s');
-- A link they sent themselves is the team's to look at: not opened by the rule.
select pg_temp.reset();
select pg_temp.ask_loan(1, 151) as ignored \gset
update public.proof_requests set status = 'submitted', submitted_at = now(), files = '[{"item":"papers_history","path":"t/a.jpg"},{"item":"papers_payslips","path":"t/b.jpg"}]';
select app_private.sync_proof_holds();
select pg_temp.check('5 a link with their files stays with the team', (pg_temp.link(1)).status = 'submitted' and pg_temp.msgs() = 1);

-- 2b) The team's page and "Ask again" (the review) ------------------------------------------------------------------------------
create or replace function pg_temp.bill(n int) returns text language sql as $$
  select coalesce(string_agg(concat_ws(':', x->>'state', x->>'file'), ','), '-') from jsonb_array_elements((pg_temp.link(n)).papers) x where x->>'id' = 'papers_bill' $$;
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '1 hour', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
insert into public.evidence_card_attempts (user_id, card, path, created_at) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', now() - interval '1 minute');
select pg_temp.ask_loan(1, 1200, 'pay my electric bill') as h \gset
select pg_temp.check('7r the bill is still being read when they ask', (pg_temp.link(1)).status = 'submitted' and pg_temp.bill(1) = 'reading', pg_temp.bill(1));
update public.evidence_card_attempts set failed = true;
select app_private.sync_proof_holds();
select pg_temp.check('7r ...then our read fails: the team''s page has the file to open', pg_temp.bill(1) = 'waiting_team:x/evidence/bill-1.jpg', pg_temp.bill(1));
select pg_temp.as_user(9);
select public.review_proof_request((pg_temp.link(1)).id, 'ask_again', 'We cannot read the bill');
select pg_temp.check('8r "Ask again" on it: the bill is missing, it waits for nobody', pg_temp.states(1, 'pay my electric bill') like '%papers_bill:missing', pg_temp.states(1, 'pay my electric bill'));
insert into public.evidence_card_attempts (user_id, card, path, failed) values (pg_temp.u(1), 'bill', 'x/evidence/bill-2.jpg', true);
update public.evidence_card_attempts set created_at = now() + interval '1 second' where path like '%bill-2%';
select pg_temp.check('8r ...a new one we cannot read waits again', pg_temp.states(1, 'pay my electric bill') like '%papers_bill:waiting_team', pg_temp.states(1, 'pay my electric bill'));
-- The same for a paper on the form (a COE), and the other papers stay as they are.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'coe', '1 hour', '{"verdict":"needs_review"}') as ignored \gset
select pg_temp.ask_loan(1, 1201) as h \gset
select pg_temp.states(1) as before \gset
select pg_temp.as_user(9);
select public.review_proof_request((pg_temp.link(1)).id, 'ask_again', 'Send the payslips, not the COE');
select pg_temp.check('8r a COE, asked again: missing', :'before' = 'papers_history:done,papers_payslips:waiting_team' and pg_temp.states(1) = 'papers_history:done,papers_payslips:missing', :'before' || ' > ' || pg_temp.states(1));
-- A failed bill on an open link, then a good one: no old file left on the team's page.
select pg_temp.reset();
select pg_temp.paper(1, 'papers_history', 'gcash_history') as ignored \gset
insert into public.evidence_card_attempts (user_id, card, path, failed, created_at) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', true, now() - interval '10 minutes');
select pg_temp.ask_loan(1, 1202, 'pay my electric bill') as h \gset
select pg_temp.bill(1) as before \gset
insert into public.evidence_card_attempts (user_id, card, path, readable) values (pg_temp.u(1), 'bill', 'x/evidence/bill-2.jpg', true);
insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(1), 'bills:bill', '{"readable":true}');
select app_private.sync_proof_holds();
select pg_temp.check('7r a good bill after a failed one: done, no file left', :'before' = 'waiting_team:x/evidence/bill-1.jpg' and pg_temp.bill(1) = 'done' and (pg_temp.link(1)).status = 'open', :'before' || ' > ' || pg_temp.bill(1));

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

-- "Fund anyway" on loan A, A is funded: A is never asked about again (the review).
select pg_temp.reset();
select pg_temp.ask_loan(1, 1300, 'food', '40 hours') as ignored \gset
select pg_temp.sent_ago(1, '40 hours');
select pg_temp.as_user(9);
select public.fund_without_proof(pg_temp.u(1300), 'Repaid two loans on time') is not null as ignored \gset
update public.loans set loan_status = 'Lent', funded_at = now() - interval '39 hours', lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null;
select pg_temp.steps(30) as s \gset
select pg_temp.check('10 funded anyway: no "please still send it" for that loan', :'s' = '-', :'s');
-- B asked while A waits: its own hours. A is funded then: B is asked once more, and never removed for that.
select pg_temp.reset();
select pg_temp.ask_loan(1, 1301, 'food') as ignored \gset
select pg_temp.as_user(9);
select public.fund_without_proof(pg_temp.u(1301), 'Repaid two loans on time') is not null as ignored \gset
select pg_temp.ask_loan(1, 1302, 'food') as ignored \gset
begin;
select pg_temp.steps(30) || ' ' || pg_temp.held(1302) || ' ' || pg_temp.held(1301) as s \gset
rollback;
select pg_temp.check('10 ...loan B keeps its own hours, and nothing is said about A', :'s' = 'remind@4 last_call@20 remove@24 gone free', :'s');
update public.loans set loan_status = 'Lent', funded_at = now(), lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null where id = pg_temp.u(1301);
select pg_temp.steps(30) as s \gset
select pg_temp.check('10 ...A funded while B waits: B is asked again, not removed', pg_temp.held(1302) = 'awaiting_proof' and pg_temp.msgs() = 2 and :'s' = 'elsewhere@0 elsewhere@24', :'s' || ' ' || pg_temp.msgs());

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

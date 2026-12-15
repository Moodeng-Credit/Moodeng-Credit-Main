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
  perform pg_temp.sw('papers_last_check_at', '2026-01-01');   -- released long ago; section 1b has the day itself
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
select pg_temp.as_user(9);
select pg_temp.check('13 popup: only the team''s own questions, something came in: we cannot tell', public.proof_ask_for_loan(pg_temp.u(104))->'unsure' = '["Your company ID"]', public.proof_ask_for_loan(pg_temp.u(104))::text);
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
select pg_temp.reset();
insert into public.proof_requests (user_id, items, created_by, created_at, sent_at) values (pg_temp.u(1),
  '[{"id":"cf_bank","kind":"proof","label":"GCash history"},{"id":"job","kind":"proof","label":"Your company ID"}]', 'Emma', now() - interval '5 hours', now() - interval '5 hours');
select pg_temp.ask_loan(1, 109, 'food', '5 hours') as ignored \gset
select pg_temp.paper(1, 'papers_history', 'gcash_history', '2 hours') as ignored \gset
select pg_temp.as_user(9);
select public.proof_ask_for_loan(pg_temp.u(109)) as pop \gset
select pg_temp.check('13 popup: the team''s own question is apart, nothing is called missing', :'pop'::jsonb->'in' = '["GCash history"]' and :'pop'::jsonb->'unsure' = '["Your company ID"]', :'pop');
-- Funded: the one reminder goes out about the missing one, a day after the last send.
select pg_temp.reset();
select pg_temp.ask_loan(1, 108, 'food', '40 hours') as ignored \gset
select pg_temp.sent_ago(1, '40 hours');
update public.loans set loan_status = 'Lent', funded_at = now() - interval '39 hours', lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null;
select pg_temp.paper(1, 'papers_history', 'gcash_history', '20 hours') as ignored \gset
select pg_temp.check('1 funded, one of two in 20 h ago: not yet', pg_temp.sweep() = '-');
update public.income_documents set created_at = now() - interval '25 hours';
select pg_temp.sweep() as s \gset
select pg_temp.check('1 ...a day after the last send: one reminder, about the missing one', :'s' = 'remind_funded|papers_payslips' and pg_temp.sweep() = '-', :'s');

-- 1b) Who is never removed, and when the hours start again (the review) ------------------------------------------------------
-- The sweep every 15 minutes from now on for p_hours, every last reminder delivered: "action@hours from now".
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
-- Asked 50 h ago (reminded and last-called then), a good history in 40 h ago, the team told 39 h ago: what each case starts from.
create or replace function pg_temp.parked(p_loan int) returns void language plpgsql as $$
begin
  perform pg_temp.reset();
  perform pg_temp.ask_loan(1, p_loan, 'food', '50 hours');
  perform pg_temp.sent_ago(1, '50 hours');
  perform pg_temp.paper(1, 'papers_history', 'gcash_history', '40 hours');
  update public.proof_requests set reminded_at = now() - interval '46 hours', last_call_at = now() - interval '41 hours', last_call_ok = true, team_told_at = now() - interval '39 hours';
end $$;

-- The day this goes live.
select pg_temp.parked(1100);
select pg_temp.sw('papers_last_check_at', now()::text);
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b release day, the clock had stopped: the full 4 / 20 / 24 hours from now', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.held(1100) = 'gone', :'s');
select pg_temp.check('1b the moment is kept by the file itself', (select value::timestamptz <= now() from public.telegram_bot_settings where key = 'papers_last_check_at'));
-- Nothing sent at all; and one the old rule left alone because another loan was funded anyway after the ask.
select pg_temp.reset();
select pg_temp.ask_loan(1, 1105, 'food', '72 hours') as ignored \gset
select pg_temp.sent_ago(1, '72 hours');
update public.proof_requests set reminded_at = now() - interval '68 hours', last_call_at = now() - interval '50 hours', last_call_ok = true;
select pg_temp.sw('papers_last_check_at', now()::text);
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b release day, nothing sent: the full 4 / 20 / 24 hours too', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.held(1105) = 'gone', :'s');
select pg_temp.reset();
select pg_temp.ask_loan(1, 1103, 'food', '73 hours') as ignored \gset
select pg_temp.ask_loan(1, 1104, 'food', '72 hours') as ignored \gset
update public.loans set loan_status = 'Lent', funded_at = now() - interval '59 hours', lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null where id = pg_temp.u(1103);
alter table public.proof_requests disable trigger proof_request_syncs_holds;
update public.proof_requests set reminded_at = now() - interval '68 hours', last_call_at = now() - interval '50 hours', last_call_ok = true, funded_anyway_loan = pg_temp.u(1103), funded_anyway_at = now() - interval '60 hours',
  sent_at = now() - interval '72 hours', created_at = now() - interval '72 hours', items = (select jsonb_agg(i - 'added_at') from jsonb_array_elements(items) i);
alter table public.proof_requests enable trigger proof_request_syncs_holds;
select pg_temp.check('1b (asked 72 h ago, as it was)', pg_temp.held(1104) = 'awaiting_proof' and (pg_temp.link(1)).sent_at < now() - interval '71 hours');
select pg_temp.sw('papers_last_check_at', now()::text);
select pg_temp.steps(30) as s \gset
select pg_temp.check('1b release day, nothing sent, another loan funded anyway: the full 4 / 20 / 24 hours too', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.held(1104) = 'gone', :'s');
select pg_temp.parked(1101);
select pg_temp.sw('papers_last_check_at', (now() - interval '1 minute')::text);
select pg_temp.check('1b ...and the first sweep says nothing', pg_temp.sweep() = '-');
-- "Emergency" + a bill, saved before: the bill joins the ask at the first look, its hours start then.
select pg_temp.reset();
select pg_temp.ask_loan(1, 1102, 'Emergency expenses this week at home', '72 hours') as ignored \gset
select pg_temp.sent_ago(1, '72 hours');
update public.proof_requests set reminded_at = now() - interval '68 hours', last_call_at = now() - interval '50 hours', last_call_ok = true;
select pg_temp.paper(1, 'papers_history', 'gcash_history', '30 hours') as ignored \gset
select pg_temp.paper(1, 'papers_payslips', 'payslip', '30 hours', '{"metrics":{"pay_month":{"status":"full"}}}') as ignored \gset
alter table public.loan_sick_answers disable trigger papers_after_what_happened;
insert into public.loan_sick_answers (loan_id, user_id, what_happened) values (pg_temp.u(1102), pg_temp.u(1), 'bill');
alter table public.loan_sick_answers enable trigger papers_after_what_happened;
delete from public.calls;
select pg_temp.steps(30) as s \gset
select pg_temp.check('9r the bill is asked first, and its own 4 / 20 / 24 hours follow', :'s' = 'elsewhere@0 remind@4 last_call@20 remove@24' and pg_temp.msgs() = 1, :'s' || ' msgs ' || pg_temp.msgs());

-- Undecided by us: nobody is removed. Each row: what came in 28 h ago next to the good history.
create or replace function pg_temp.undecided(p_sql text) returns text language plpgsql as $$
declare s text;
begin
  perform pg_temp.parked(1110);
  update public.proof_requests set reminded_at = null, last_call_at = null, team_told_at = now();
  execute p_sql;
  s := pg_temp.steps(23);
  return s || ' ' || pg_temp.held(1110);
end $$;
create or replace function pg_temp.docs(p_rest text) returns text language sql as $$
  select 'insert into public.income_documents (user_id, created_at, doc_type, status, verdict, note, metrics) values (pg_temp.u(1), now() - interval ''28 hours'', ' || p_rest || ')' $$;
select pg_temp.check('1b on /documents, ' || n || ': waits for us, not removed', pg_temp.undecided(q) = '- awaiting_proof', pg_temp.undecided(q))
from (values
  ('not read yet', pg_temp.docs($q$null, 'pending', null, null, null$q$)),
  ('being read', pg_temp.docs($q$null, 'processing', null, null, null$q$)),
  ('the read failed', pg_temp.docs($q$null, 'failed', null, null, null$q$)),
  ('no AI key', pg_temp.docs($q$null, 'skipped', null, null, null$q$)),
  ('needs_review', pg_temp.docs($q$'payslip', 'done', 'needs_review', null, '{"pay_month":{"status":"part"}}'$q$)),
  ('a COE that looks good', pg_temp.docs($q$'coe', 'done', 'looks_good', null, null$q$)),
  ('a payslip with no month worked out', pg_temp.docs($q$'payslip', 'done', 'looks_good', null, '{}'$q$)),
  ('photos in Messenger', $q$insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '28 hours')$q$),
  ('a PDF opened with their password', $q$insert into public.locked_pdfs (bucket, path, user_id, opened_at, opened_how) values ('proof-requests', 'x', pg_temp.u(1), now() - interval '28 hours', 'chat')$q$),
  ('a history alone with no read', $q$insert into public.borrower_statements (user_id, submitted_at, status) values (pg_temp.u(1), now() - interval '28 hours', 'no_statement')$q$),
  ('a bill we failed to read', $q$insert into public.evidence_card_attempts (user_id, card, path, failed, created_at) values (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', true, now() - interval '28 hours')$q$)
) t(n, q);
-- Judged: the clock goes on (24 h from the last thing, long past the last reminder's 3 h).
select pg_temp.check('1b judged, ' || n || ': the clock goes on', pg_temp.undecided(q) = 'last_call@0 remove@3 gone', pg_temp.undecided(q))
from (values
  ('told to send again', pg_temp.docs($q$'payslip', 'done', 'resend', null, null$q$)),
  ('half a month that looks good', pg_temp.docs($q$'payslip', 'done', 'looks_good', null, '{"pay_month":{"status":"part"}}'$q$)),
  ('a photo the sorter called not relevant', $q$insert into public.messenger_attachments (user_id, kind, sent_at, skipped) values (pg_temp.u(1), 'image', now() - interval '28 hours', 'not_relevant')$q$),
  ('a Messenger photo read as a paper and sent back', pg_temp.docs($q$'other', 'done', 'resend', 'Sent on Messenger', null$q$)
     || $q$; insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '28 hours 1 minute')$q$),
  ('a bill we failed to read, then a good one', $q$insert into public.evidence_card_attempts (user_id, card, path, failed, readable, created_at) values
     (pg_temp.u(1), 'bill', 'x/evidence/bill-1.jpg', true, null, now() - interval '29 hours'), (pg_temp.u(1), 'bill', 'x/evidence/bill-2.jpg', false, true, now() - interval '28 hours')$q$)
) t(n, q);
-- An old ask, an old paper nobody decided.
select pg_temp.reset();
select pg_temp.team_link('20 days');
select pg_temp.ask_loan(1, 1111, 'food', '2 days') as ignored \gset
insert into public.income_documents (user_id, created_at, doc_type, verdict) values (pg_temp.u(1), now() - interval '16 days', 'coe', 'needs_review');
update public.proof_requests set team_told_at = now(), expires_at = now() + interval '7 days';
select pg_temp.steps(23) as s \gset
select pg_temp.check('1b asked 20 days ago, a paper of 16 days ago still undecided: not removed', :'s' = '-', :'s');

-- The team says no, or asks again: the hours start at that moment, old reminders do not count.
select pg_temp.parked(1120);
select pg_temp.paper(1, 'papers_payslips', 'coe', '40 hours', '{"verdict":"needs_review"}') as doc \gset
update public.proof_requests set created_by = 'Emma';
select pg_temp.check('4 all in and with the team: only the team hears', pg_temp.sweep() like 'elsewhere|%' and pg_temp.sweep() = '-');
update public.income_documents set decision = 'declined', decided_by = 'Emma', decided_at = now() where id = :'doc';
select pg_temp.steps(30) as s \gset
select pg_temp.check('4 declined: the full 4 / 20 / 24 hours from that moment', :'s' = 'remind@4 last_call@20 remove@24', :'s');
-- A paper that came in Messenger, declined: its photo does not hold the clock for ever.
select pg_temp.parked(1121);
insert into public.income_documents (user_id, created_at, doc_type, verdict, note, decision, decided_by, decided_at) values (pg_temp.u(1), now() - interval '28 hours', 'coe', 'needs_review', 'Sent on Messenger', 'declined', 'Emma', now());
insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '28 hours 30 seconds');
select pg_temp.sweep() as ignored \gset
select pg_temp.steps(30) as s \gset
select pg_temp.check('4 the same for one sent in Messenger', :'s' = 'remind@4 last_call@20 remove@24', :'s');
-- Sent on the link, the team asks again two days later.
select pg_temp.reset();
select pg_temp.team_link('50 hours');
select pg_temp.ask_loan(1, 1122, 'food', '50 hours') as ignored \gset
update public.proof_requests set reminded_at = now() - interval '46 hours', last_call_at = now() - interval '41 hours', last_call_ok = true, status = 'submitted', submitted_at = now() - interval '40 hours',
  files = '[{"item":"cf_bank","path":"x/1.jpg"},{"item":"cf_payslips","path":"x/2.jpg"}]';
insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(1), 'image', now() - interval '30 hours');
select pg_temp.as_user(9);
select public.review_proof_request((pg_temp.link(1)).id, 'ask_again', 'The payslip is cut off');
select pg_temp.steps(30) as s \gset
select pg_temp.check('4 asked again: the full 4 / 20 / 24 hours from that tap, and what came before was looked at', :'s' = 'remind@4 last_call@20 remove@24', :'s');

-- One look at everybody per sweep, then one per person.
select pg_temp.reset();
select public.proof_guard_sweep(false, now()) as none \gset
select pg_temp.check('5r nobody waiting: no error, nothing blocked', :'none'::jsonb->'items' = '[]' and :'none'::jsonb->>'too_many' is null, :'none');
insert into public.users (id) select pg_temp.u(n) from generate_series(501, 507) n on conflict do nothing;
select count(pg_temp.ask_loan(n, 1000 + n, 'food', '50 hours')) as ignored from generate_series(501, 507) n \gset
update public.proof_requests set sent_at = now() - interval '50 hours', created_at = now() - interval '50 hours', last_call_at = now() - interval '10 hours', last_call_ok = true;
select public.proof_guard_sweep(true, now()) as dry \gset
select public.proof_guard_sweep(false, now()) as many \gset
select pg_temp.check('5r more than 5 removals: none, and the number is said', :'many'::jsonb->>'too_many' = '7' and :'many'::jsonb->'items' = '[]' and :'dry'::jsonb->>'too_many' = '7'
  and (select count(*) from public.loans) = 7, :'many');
select pg_temp.check('5r the rows can be asked for one person', (select count(*) = 1 and bool_and(user_id = pg_temp.u(503)) from app_private.proof_guard_rows(now(), pg_temp.u(503))));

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
select pg_temp.check('5 ...the hours start now, not 30 h ago', (pg_temp.link(1)).sent_at > now() - interval '1 minute' and pg_temp.sweep() = '-' and pg_temp.held(150) = 'awaiting_proof');
select app_private.sync_proof_holds();
select pg_temp.check('5 ...and not told again at the next sweep', pg_temp.msgs() = 1 and pg_temp.links(1) = 1);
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
-- B asked after it, A funded only now: B still follows its own 4 / 20 / 24 hours.
select pg_temp.reset();
select pg_temp.ask_loan(1, 1301, 'food') as ignored \gset
select pg_temp.as_user(9);
select public.fund_without_proof(pg_temp.u(1301), 'Repaid two loans on time') is not null as ignored \gset
select pg_temp.ask_loan(1, 1302, 'food') as ignored \gset
update public.loans set loan_status = 'Lent', funded_at = now() + interval '1 hour', lender_user_id = pg_temp.u(9), on_hold_since = null, on_hold_reason = null where id = pg_temp.u(1301);
select pg_temp.steps(30) as s \gset
select pg_temp.check('10 ...loan B keeps its own hours, and nothing is said about A', :'s' = 'remind@4 last_call@20 remove@24' and pg_temp.held(1302) = 'gone' and pg_temp.held(1301) = 'free', :'s' || ' ' || pg_temp.held(1302));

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

-- Tests for 20261219000000_papers_forgotten.sql. Run with: supabase/tests/papers_last_check.sh forgotten  (made-up people only)
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.admin(yes boolean) returns void language sql as $$ select set_config('test.admin', case when yes then 'on' else '' end, false) $$;
create or replace function pg_temp.sends() returns bigint language sql as $$ select count(*) from public.calls where key = 'proof_request_send' $$;
-- A parked $60 request, sent 3 days ago, with a person's link that asked for one thing.
create or replace function pg_temp.reset(p_reason text default 'medicine for my mother', p_status text default 'submitted', p_item text default 'work') returns void language plpgsql as $$
begin
  delete from public.loans; delete from public.proof_requests; delete from public.calls; delete from public.paper_passes; delete from public.paper_sends;
  delete from public.income_documents; delete from public.borrower_evidence; delete from public.evidence_card_attempts;
  perform pg_temp.sw('papers_rule', 'off'); perform pg_temp.sw('proof_guard', '{"on": true}');
  update public.users set is_test = false, market = null, income_type = null, loan_access_status = 'approved';
  -- sent before the link: nothing came in since
  insert into public.income_documents (user_id, doc_type, extracted, created_at)
  values (pg_temp.u(1), 'gcash_history', jsonb_build_object('period_start', current_date - 40, 'period_end', current_date - 5), now() - interval '4 days');
  insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, created_at, reason)
  values (pg_temp.u(200), 'LOAN-200', pg_temp.u(1), 60, 'Requested', 'Unpaid', now() - interval '3 days', p_reason);
  insert into public.proof_requests (id, token, user_id, items, created_by, status, answers, created_at, sent_at, submitted_at)
  values (pg_temp.u(300), 'person-link', pg_temp.u(1), jsonb_build_array(jsonb_build_object('id', p_item, 'kind', 'proof', 'label', 'Your latest payslip')), 'Emma', p_status,
          case when p_status = 'submitted' then '{"work": {"missing": true, "text": "Our company does not give that"}}'::jsonb else '{}'::jsonb end,
          now() - interval '2 days', now() - interval '2 days', case when p_status = 'submitted' then now() - interval '1 day' end);
  perform pg_temp.sw('papers_rule', 'on');
  delete from public.calls;
  perform pg_temp.admin(true);
end $$;

-- Day or night must not decide these tests; the real hours are checked on their own below.
create temp table hours as select pg_get_functiondef('app_private.proof_guard_daytime(timestamptz)'::regprocedure) as def;
create or replace function app_private.proof_guard_daytime(p timestamptz) returns timestamptz language sql stable as $$ select p $$;
create or replace function pg_temp.look() returns void language sql as $$ select app_private.sync_proof_holds() $$;
create or replace function pg_temp.asked(p_id uuid) returns text language sql as $$
  select string_agg(i->>'id', ',' order by o) from public.proof_requests p, jsonb_array_elements(p.items) with ordinality t(i, o) where p.id = p_id $$;
create or replace function pg_temp.newest() returns public.proof_requests language sql as $$
  select * from public.proof_requests order by coalesce(sent_at, created_at) desc, created_at desc limit 1 $$;

select pg_temp.reset(); select pg_temp.sw('papers_forgotten', 'off'); select pg_temp.look();
select pg_temp.check('switch off: quiet, as before', pg_temp.sends() = 0 and (select count(*) from public.proof_requests) = 1);

-- They sent the link back, nobody looked.
select pg_temp.sw('papers_forgotten', 'on'); select pg_temp.look();
select pg_temp.check('sent back: one new link with everything missing, told once',
  pg_temp.sends() = 1 and (select count(*) from public.proof_requests) = 2 and pg_temp.asked((pg_temp.newest()).id) = 'papers_payslips,papers_bill', pg_temp.asked((pg_temp.newest()).id));
select pg_temp.check('in the words of the papers rule, next to the link they sent',
  (pg_temp.newest()).created_by = 'Papers rule' and (pg_temp.newest()).next_to = pg_temp.u(300) and (select status = 'submitted' and review is null from public.proof_requests where id = pg_temp.u(300)));
select pg_temp.look(); select pg_temp.look();
select pg_temp.check('looked at again: no second message, no third link', pg_temp.sends() = 1 and (select count(*) from public.proof_requests) = 2);
select pg_temp.check('never removed while nobody looked at what they sent',
  (select count(*) from app_private.proof_guard_rows(now() + interval '3 days') g where g.action in ('remove', 'remind', 'last_call')) = 0
  and (select g.remove_at is null from app_private.proof_guard_rows(now()) g where g.kind = 'request'));
select pg_temp.check('the team is told instead', (select g.action = 'elsewhere' from app_private.proof_guard_rows(now()) g where g.kind = 'request'));
-- Our ask is settled (here: the team says it is fine): the request must not slip onto the board past the link nobody looked at.
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Emma' where id = (pg_temp.newest()).id;
select pg_temp.check('settled: the request waits on their first link again', (pg_temp.newest()).id = pg_temp.u(300)
  and (select on_hold_reason = 'awaiting_proof' from public.loans));
select pg_temp.check('...and nothing more was sent', pg_temp.sends() = 1);
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Emma' where id = pg_temp.u(300);
select pg_temp.check('both looked at: back on the board', (select on_hold_since is null from public.loans));

-- Papers come in by themselves: the rule's link closes, theirs still waits.
select pg_temp.reset('food'); select pg_temp.look();
select pg_temp.check('food: only the payslips', pg_temp.asked((pg_temp.newest()).id) = 'papers_payslips' and pg_temp.sends() = 1);
insert into public.paper_passes (user_id, reason, ends_at) values (pg_temp.u(1), 'checked by hand', now() + interval '7 days');
select pg_temp.look();
select pg_temp.check('the rule''s ask closed by itself: still parked on the link nobody looked at',
  (select status = 'reviewed' from public.proof_requests where created_by = 'Papers rule') and (pg_temp.newest()).id = pg_temp.u(300) and (select on_hold_reason = 'awaiting_proof' from public.loans));

-- Their link is still open.
select pg_temp.reset('food', 'open', 'id_work'); select pg_temp.look();
select pg_temp.check('still open: the paper goes on that link, no second one',
  (select count(*) from public.proof_requests) = 1 and pg_temp.sends() = 1 and pg_temp.asked(pg_temp.u(300)) = 'id_work,papers_payslips', pg_temp.asked(pg_temp.u(300)));
select pg_temp.check('told only about the new one', (select count(*) = 1 from public.proof_requests p, jsonb_array_elements(p.items) i where (i->>'added_at')::timestamptz >= p.sent_at)
  and (pg_temp.newest()).next_to is null);
select pg_temp.look();
select pg_temp.check('once', pg_temp.sends() = 1);
select pg_temp.check('the 24 hours start again from the new ask, with the usual reminders',
  (select g.remove_at between now() + interval '23 hours' and now() + interval '25 hours' from app_private.proof_guard_rows(now()) g where g.kind = 'request')
  and (select g.action = 'remind' from app_private.proof_guard_rows(now() + interval '5 hours') g where g.kind = 'request'),
  (select jsonb_agg(g)::text from app_private.proof_guard_rows(now() + interval '5 hours') g));
select pg_temp.reset('food', 'open', 'wallet');
update public.proof_requests set review = 'ask_again', review_note = 'Show the dates.', reviewed_at = now() - interval '2 hours';
select pg_temp.look();
select pg_temp.check('asked again before: the note keeps the earlier ask and names the new paper',
  (pg_temp.newest()).review_note = 'Show the dates. Please send: Payslips for the whole month.' and pg_temp.sends() = 1, (pg_temp.newest()).review_note);

-- When it stays quiet.
select pg_temp.reset('food', 'open', 'cf_payslips'); select pg_temp.look();
select pg_temp.check('that link already asks for it: quiet', pg_temp.sends() = 0 and pg_temp.asked(pg_temp.u(300)) = 'cf_payslips');
select pg_temp.reset('food', 'submitted', 'cf_payslips');
update public.proof_requests set answers = '{"cf_payslips": {"missing": true, "text": "Paid in cash"}}'; select pg_temp.look();
select pg_temp.check('"I can''t get this": a person decides, quiet', pg_temp.sends() = 0 and (select count(*) from public.proof_requests) = 1);
select pg_temp.reset('food'); update public.proof_requests set submitted_at = now() - interval '30 minutes'; select pg_temp.look();
select pg_temp.check('sent back half an hour ago: not yet', pg_temp.sends() = 0);
select pg_temp.reset('food', 'open', 'id_work'); update public.proof_requests set sent_at = now() - interval '30 minutes'; select pg_temp.look();
select pg_temp.check('the team asked half an hour ago: not yet', pg_temp.sends() = 0);
select pg_temp.reset('food');
insert into public.paper_passes (user_id, reason, ends_at) values (pg_temp.u(1), 'checked by hand', now() + interval '7 days'); select pg_temp.look();
select pg_temp.check('a pass: quiet', pg_temp.sends() = 0);
select pg_temp.reset('food'); update public.users set market = 'ID'; select pg_temp.look();
select pg_temp.check('Indonesia: quiet', pg_temp.sends() = 0);
select pg_temp.reset('food'); update public.users set loan_access_status = 'rejected'; select pg_temp.look();
select pg_temp.check('rejected: quiet', pg_temp.sends() = 0);

-- The button's link, next to one nobody looked at.
select pg_temp.reset(); select public.admin_ask_papers(pg_temp.u(1)) as r \gset
select pg_temp.check('the button: next to their link too', (pg_temp.newest()).next_to = pg_temp.u(300));
select pg_temp.look();
select pg_temp.check('the button was tapped: the app does not ask again', pg_temp.sends() = 1);
select pg_temp.reset(); select public.admin_ask_papers(pg_temp.u(1), array['papers_bill']) as r \gset
select pg_temp.check('only the bill, and their first link still waits for us: not removed', (:'r'::jsonb->'remove_at') = 'null'::jsonb, :'r');

-- The hours.
do $$ begin execute (select def from hours); end $$;
select pg_temp.reset('food');
-- tomorrow at this time in Manila
create or replace function pg_temp.due(p text) returns boolean language sql as $$
  select app_private.papers_forgotten(r, app_private.paper_states(pg_temp.u(1), 'food'), ((now() at time zone 'Asia/Manila')::date + 1 + p::time) at time zone 'Asia/Manila')
  from public.proof_requests r $$;
select pg_temp.check('8:00 to 21:00 in Manila only', pg_temp.due('08:00') and pg_temp.due('20:59') and not pg_temp.due('21:00') and not pg_temp.due('07:59'));

select case when ok then 'ok' else 'FAIL' end || ' ' || name || coalesce(' | ' || case when not ok then detail end, '') from results where not ok;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;

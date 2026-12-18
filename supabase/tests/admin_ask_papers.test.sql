-- Tests for 20261218230000_admin_ask_papers.sql. Run with: supabase/tests/papers_last_check.sh ask_papers  (made-up people only)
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
  insert into public.income_documents (user_id, doc_type, extracted)
  values (pg_temp.u(1), 'gcash_history', jsonb_build_object('period_start', current_date - 40, 'period_end', current_date - 1));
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

select pg_temp.reset();
select pg_temp.check('the hole: parked, two papers missing, and the papers rule asks for nothing',
  (select on_hold_reason = 'awaiting_proof' from public.loans) and pg_temp.sends() = 0
  and (select string_agg(x->>'id' || ':' || (x->>'state'), ',') from jsonb_array_elements(app_private.paper_states(pg_temp.u(1), 'medicine for my mother')) x)
      = 'papers_history:done,papers_payslips:missing,papers_bill:missing');
select pg_temp.admin(false);
select pg_temp.check('admins only', pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001')$q$) = 'admins only' and pg_temp.sends() = 0);
select pg_temp.admin(true);
select public.admin_ask_papers(pg_temp.u(1), null, '  A payslip is fine, no COE needed. ') as r \gset
select pg_temp.check('sent back already: one new link with both papers, told once',
  (select count(*) from public.proof_requests) = 2 and pg_temp.sends() = 1 and (:'r'::jsonb->>'same_link') = 'false'
  and (select string_agg(i->>'id', ',' order by o) from public.proof_requests p, jsonb_array_elements(p.items) with ordinality t(i, o) where p.id = (:'r'::jsonb->>'id')::uuid) = 'papers_payslips,papers_bill', :'r');
select pg_temp.check('the medical bill stays the medical bill, every item is a known paper, the note is kept',
  (select bool_and(app_private.paper_of_item(i) is not null) and bool_or(app_private.paper_of_item(i) = 'papers_bill_medical') and bool_and(p.message = 'A payslip is fine, no COE needed.')
   from public.proof_requests p, jsonb_array_elements(p.items) i where p.id = (:'r'::jsonb->>'id')::uuid));
select pg_temp.check('named in the message: every item is newer than the last send (addedSince)',
  (select bool_and((i->>'added_at')::timestamptz >= p.sent_at) from public.proof_requests p, jsonb_array_elements(p.items) i where p.id = (:'r'::jsonb->>'id')::uuid));
select pg_temp.check('the earlier answer is not marked as looked at', (select status = 'submitted' and review is null from public.proof_requests where id = pg_temp.u(300)));
select pg_temp.check('still parked, not removed for being slow', (select on_hold_reason = 'awaiting_proof' from public.loans) and (:'r'::jsonb->'remove_at') = 'null'::jsonb, :'r');
select pg_temp.check('...also two days later', (select count(*) from app_private.proof_guard_rows(now() + interval '2 days') g where g.action = 'remove') = 0);
select pg_temp.check('asked again at once: refused, nothing sent',
  pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001')$q$) = 'we asked them for this less than an hour ago'
  and pg_temp.sends() = 1 and (select count(*) from public.proof_requests) = 2);
update public.proof_requests set sent_at = now() - interval '5 hours' where id <> pg_temp.u(300);
select public.admin_ask_papers(pg_temp.u(1)) as r2 \gset
select pg_temp.check('five hours later: the same link, told again, no third link',
  (:'r2'::jsonb->>'id') = (:'r'::jsonb->>'id') and pg_temp.sends() = 2 and (select count(*) from public.proof_requests) = 2
  and (select jsonb_array_length(items) = 2 from public.proof_requests where id = (:'r'::jsonb->>'id')::uuid));

select pg_temp.reset();
select public.admin_ask_papers(pg_temp.u(1), array['papers_bill', 'papers_history']) as r \gset
select pg_temp.check('only the ticked papers, and never one that is done',
  (select string_agg(i->>'id', ',') from public.proof_requests p, jsonb_array_elements(p.items) i where p.id = (:'r'::jsonb->>'id')::uuid) = 'papers_bill');
select pg_temp.check('only a done one ticked: nothing to ask', (select pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001', array['papers_history'])$q$)) = 'nothing is missing any more: tap Refresh');

select pg_temp.reset('food', 'open', 'id_work');
select public.admin_ask_papers(pg_temp.u(1)) as r \gset
select pg_temp.check('a link is still open: the paper goes on it, what it asked stays, no second link',
  (:'r'::jsonb->>'same_link') = 'true' and (select count(*) from public.proof_requests) = 1 and pg_temp.sends() = 1
  and (select string_agg(i->>'id', ',' order by o) from public.proof_requests p, jsonb_array_elements(p.items) with ordinality t(i, o)) = 'id_work,papers_payslips');

select pg_temp.reset('food', 'open', 'wallet');
update public.proof_requests set review = 'ask_again', review_note = 'Show the dates.', reviewed_at = now() - interval '2 hours';
select public.admin_ask_papers(pg_temp.u(1)) as r \gset
select pg_temp.check('asked again before: the note names the new paper too',
  (select review_note = 'Show the dates. Please send: Payslips for the whole month.' and review = 'ask_again' from public.proof_requests), (select review_note from public.proof_requests));

-- With a note, as the page sends it: what we asked before is still wanted, so it stays readable.
select pg_temp.reset('food', 'open', 'wallet');
update public.proof_requests set review = 'ask_again', review_note = 'Show the dates.', reviewed_at = now() - interval '2 hours';
select public.admin_ask_papers(pg_temp.u(1), null, 'No COE needed.') as r \gset
select pg_temp.check('asked again before, now with a note: the earlier ask is still on it',
  (select review_note = 'Show the dates. No COE needed. Please send: Payslips for the whole month.' from public.proof_requests), (select review_note from public.proof_requests));
update public.proof_requests set sent_at = now() - interval '3 hours', items = (select jsonb_agg(i - 'added_at') from jsonb_array_elements(items) i);
select public.admin_ask_papers(pg_temp.u(1), null, 'No COE needed.') as r \gset
select pg_temp.check('the same ask a second time: said once, the earlier ask stays',
  (select review_note = 'Show the dates. No COE needed. Please send: Payslips for the whole month.' from public.proof_requests), (select review_note from public.proof_requests));
update public.proof_requests set review_note = repeat('x', 490), sent_at = now() - interval '3 hours';
select public.admin_ask_papers(pg_temp.u(1), null, 'No COE needed.') as r \gset
select pg_temp.check('a long earlier ask never pushes the new paper off',
  (select length(review_note) <= 500 and review_note like '%x No COE needed. Please send: Payslips for the whole month.' from public.proof_requests), (select review_note from public.proof_requests));

select pg_temp.reset();
update public.users set loan_access_status = 'rejected';
select pg_temp.check('rejected: never asked', pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001')$q$) like 'not approved%');
update public.users set loan_access_status = 'approved';
update public.loans set on_hold_reason = 'awaiting_call', on_hold_since = now();
select pg_temp.check('waiting for something else (a call): not asked', pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001')$q$) = 'their request is not waiting for papers');
delete from public.loans;
select pg_temp.check('no request: not asked', pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001')$q$) = 'their request is not waiting for papers');
select pg_temp.reset(); select pg_temp.sw('papers_rule', 'off');
select pg_temp.check('rule off: not asked', pg_temp.err($q$select public.admin_ask_papers('00000000-0000-0000-0000-000000000001')$q$) = 'the papers rule is off' and pg_temp.sends() = 0);

select case when ok then 'ok' else 'FAIL' end || ' ' || name || coalesce(' | ' || case when not ok then detail end, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

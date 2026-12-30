-- Checks for 20261230150000_web_pay_ask_pdf (run by web_pay_ask_pdf.sh). Made-up people and papers only.
\if :{?stand_ins}
alter table public.users add column is_test boolean, add column loan_access_status text, add column blocked_for_good_at timestamptz, add column ghosted_at timestamptz, add column account_status text default 'active';
alter table public.income_documents add column files jsonb, add column extracted jsonb;
create table public.locked_pdfs (user_id uuid, opened_at timestamptz, found_at timestamptz default now());
create table if not exists public.telegram_bot_settings (key text primary key, value text);
drop function app_private.papers_link_parks(uuid);
drop function app_private.paper_link_state(uuid, text, boolean);
create or replace function app_private.paper_span_days(jsonb, timestamptz) returns integer language sql stable as $$ select 14 $$;
-- One month of history: the setting t.month says it is there.
create or replace function app_private.papers_history_ok(uuid) returns boolean language sql stable as $$ select coalesce(current_setting('t.month', true), '') = 'yes' $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000501'::uuid $$;
create function pg_temp.d(n int) returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date - n $$;
insert into public.users (id, market, messenger_psid) values (pg_temp.u(), 'PH', 'chat-1');
insert into public.telegram_bot_settings values ('web_pay_ask', 'on') on conflict (key) do update set value = 'on';
select set_config('t.clock', 'day', false) \g /dev/null
create function pg_temp.fresh() returns void language sql as $$
  delete from public.income_documents; delete from public.document_scans; delete from public.proof_requests; delete from public.locked_pdfs; delete from public.loans;
  delete from public.messenger_attachments; delete from public.messenger_contacts; delete from public.calls; delete from public.rule $$;
create function pg_temp.item(p_from int default 10, p_to int default 5) returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('id', 'web_pay_pdf', 'kind', 'proof', 'label', 'Your GCash history as a PDF, last 30 days', 'hint', 'H', 'run', jsonb_build_object('from', pg_temp.d(p_from), 'to', pg_temp.d(p_to)))) $$;
create function pg_temp.ask() returns uuid language sql as $$ select public.start_web_pay_proof(pg_temp.u(), pg_temp.item()) $$;
create function pg_temp.stop() returns text language sql stable as $$ select public.web_pay_ask_stop(pg_temp.u(), pg_temp.d(10), pg_temp.d(5)) $$;
create function pg_temp.read(p_from int default 29, p_to int default 0, p_line text default 'Payment to Sample Store') returns jsonb language sql stable as $$
  select jsonb_build_object('readable', true, 'doc_type', 'gcash_history', 'period_start', pg_temp.d(p_from), 'period_end', pg_temp.d(p_to), 'transactions', jsonb_build_array(jsonb_build_object('date', pg_temp.d(7), 'description', p_line))) $$;
create function pg_temp.paper(p_read jsonb, p_mime text default 'application/pdf', p_type text default 'gcash_history', p_decision text default null, p_status text default 'done') returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, status, decision, files, extracted, created_at)
  values (pg_temp.u(), p_type, p_status, p_decision, jsonb_build_array(jsonb_build_object('path', 'a', 'mime', p_mime)), p_read, now() - interval '20 hours') $$;

-- ── asked once, with the row as it should be ──
select pg_temp.fresh();
select pg_temp.is_(pg_temp.stop(), null, 'nothing held, nothing asked: may be asked');
select pg_temp.ask() \g /dev/null
select pg_temp.ok((select count(*) = 1 and bool_and(created_by = 'Web Pay check' and items = pg_temp.item() and status = 'open') from public.proof_requests), 'one link, with the row and the days it is about');
select pg_temp.is_((select string_agg(key, ',') from public.calls), 'proof_request_send', 'it is sent once');
select pg_temp.ok(pg_temp.ask() is null and (select count(*) from public.proof_requests) = 1, 'not a second time');
update public.proof_requests set status = 'reviewed', review = 'ok', created_at = now() - interval '59 days', sent_at = now() - interval '59 days';
select pg_temp.ok(pg_temp.ask() is null, 'nor within 60 days');
update public.proof_requests set created_at = now() - interval '61 days', sent_at = now() - interval '61 days';
select pg_temp.ok(pg_temp.ask() is not null, 'after that it can be');
select pg_temp.fresh();
select pg_temp.ok(public.start_web_pay_proof(pg_temp.u(), '[{"id": "web_pay_screen", "kind": "proof", "label": "Screenshot of one Web Pay payment"}]') is null, 'the old ask of a function not uploaded yet: nothing goes out');
select pg_temp.ok(public.start_web_pay_proof(pg_temp.u(), pg_temp.item() #- '{0,run}') is null, 'without its days: nothing goes out');
update public.telegram_bot_settings set value = 'off' where key = 'web_pay_ask';
select pg_temp.ok(pg_temp.ask() is null, 'switched off: nothing');
update public.telegram_bot_settings set value = 'on' where key = 'web_pay_ask';
insert into public.loans (borrower_user_id, loan_status) values (pg_temp.u(), 'Requested');
select pg_temp.ok(pg_temp.ask() is null, 'a loan request waits: nothing');

-- ── the PDF we hold ──
create function pg_temp.held(p_read jsonb, p_mime text default 'application/pdf', p_type text default 'gcash_history', p_decision text default null, p_status text default 'done') returns text language plpgsql as $$
begin perform pg_temp.fresh(); perform pg_temp.paper(p_read, p_mime, p_type, p_decision, p_status); return coalesce(pg_temp.stop(), 'ask'); end $$;
select pg_temp.is_(pg_temp.held(pg_temp.read()), 'pdf', 'a GCash PDF with those days: not asked');
select pg_temp.ok(pg_temp.ask() is null, 'and no link is made');
select pg_temp.is_(pg_temp.held(pg_temp.read(), 'image/jpeg'), 'ask', 'screenshots of those days: asked');
select pg_temp.is_(pg_temp.held(pg_temp.read(29, 6)), 'ask', 'a PDF that stops a day early: asked');
select pg_temp.is_(pg_temp.held(pg_temp.read(9, 0)), 'ask', 'one that starts a day late: asked');
select pg_temp.is_(pg_temp.held(pg_temp.read(29, 0, 'Online Payment - Web Pay')), 'ask', 'a PDF made of screenshots: the names are still not there');
select pg_temp.is_(pg_temp.held(pg_temp.read(), 'application/pdf', 'bank_statement'), 'ask', 'a bank''s PDF is not GCash''s');
select pg_temp.is_(pg_temp.held(pg_temp.read(), 'application/pdf', 'gcash_history', 'declined'), 'ask', 'one we turned down does not count');
select pg_temp.is_(pg_temp.held(pg_temp.read() || '{"readable": false}'), 'ask', 'nor one we could not read');
create function pg_temp.scan(p_origin text, p_path text, p_mime text default null) returns text language plpgsql as $$
begin
  perform pg_temp.fresh();
  insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type) values (pg_temp.u(), p_origin, '00000000-0000-4000-8000-0000000005a1', array[p_path], true, pg_temp.read(), 'gcash_history');
  if p_mime is not null then insert into public.proof_requests (id, user_id, status, created_by, files, review) values ('00000000-0000-4000-8000-0000000005a1', pg_temp.u(), 'reviewed', 'Sample', jsonb_build_array(jsonb_build_object('item', 'wallet', 'path', p_path, 'mime', p_mime)), 'ok'); end if;
  return coalesce(pg_temp.stop(), 'ask');
end $$;
select pg_temp.is_(concat_ws(' ', pg_temp.scan('statement', 'x/statement-1.pdf'), pg_temp.scan('statement', 'x/statement-1.jpg'), pg_temp.scan('proof_request', 't/wallet/history', 'application/pdf'), pg_temp.scan('proof_request', 't/wallet/history', 'image/png')),
  'pdf ask pdf ask', 'sign-up, statement and link files: by the ending of the path, or the type the link kept');
select pg_temp.is_(pg_temp.scan('income_doc', 'x/a.pdf'), 'ask', 'the copy of a paper sent as proof: that paper''s own row decides');

-- ── the other stops ──
select pg_temp.fresh(); insert into public.locked_pdfs (user_id) values (pg_temp.u());
select pg_temp.is_(pg_temp.stop(), 'locked', 'a PDF waits for its password');
update public.locked_pdfs set found_at = now() - interval '15 days';
select pg_temp.is_(pg_temp.stop(), null, 'two weeks later it no longer holds the ask');
select pg_temp.fresh(); select pg_temp.paper(null, 'image/jpeg', null, null, 'pending'); update public.income_documents set created_at = now() - interval '1 hour';
select pg_temp.is_(pg_temp.stop(), 'unread', 'a file is not read yet');
select pg_temp.fresh(); insert into public.messenger_contacts values ('chat-1', now() - interval '1 hour');
select pg_temp.is_(pg_temp.stop(), 'team', 'the team is in the chat');
select pg_temp.fresh(); select set_config('t.clock', 'night', false) \g /dev/null
select pg_temp.is_(pg_temp.stop(), 'night', 'at night');
select set_config('t.clock', 'day', false) \g /dev/null
insert into public.proof_requests (user_id, items, status, review, reviewed_by, created_by, sent_at, sent_via, created_at)
select pg_temp.u(), '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'reviewed', 'ok', 'Sample', 'Sample', now() - make_interval(hours => n), '{push}', now() - make_interval(hours => n) from generate_series(1, 2) n;
select pg_temp.is_(pg_temp.stop(), null, 'asked for a history twice today: may be asked');
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, created_at) values (pg_temp.u(), '[{"id": "cf_bank", "kind": "proof", "label": "Bank"}]', 'reviewed', 'Sample', now() - interval '3 hours', '{push}', now() - interval '3 hours');
select pg_temp.is_(pg_temp.stop(), 'asked_3', 'three times: not a fourth');

-- ── what the new row does elsewhere ──
select pg_temp.fresh(); select pg_temp.ask() \g /dev/null
select pg_temp.ok((select count(*) = 1 and bool_and(paper = 'papers_history' and by = 'app') from app_private.paper_asks(pg_temp.u())), 'this ask counts as one for the history');
select pg_temp.is_(app_private.ask_key(pg_temp.item() -> 0), app_private.ask_key('{"id": "wallet", "kind": "proof", "label": "GCash or Maya history"}'), 'the team''s link form knows it as the history');
select pg_temp.is_(app_private.ask_history_days('web_pay_pdf', 'x', now())::text, '27', 'a locked PDF on it is settled by a month, as on the other history rows');
create function pg_temp.sent(p_status text, p_answers jsonb default '{}', p_files boolean default true) returns text language plpgsql as $$
begin
  update public.proof_requests set status = p_status, review = case when p_status = 'reviewed' then 'ok' end, reviewed_by = 'Sample', reviewed_at = now(), submitted_at = now() - interval '1 hour', answers = p_answers,
    files = case when p_files then jsonb_build_array(jsonb_build_object('item', 'web_pay_pdf', 'path', 'f1', 'mime', 'application/pdf')) else '[]' end;
  return coalesce(app_private.paper_link_state(pg_temp.u(), 'papers_history') ->> 'state', '-'); end $$;
select pg_temp.is_(pg_temp.sent('submitted'), 'waiting_team', 'a file on it, not read: the loan form knows it is here');
select pg_temp.is_(pg_temp.sent('submitted', '{"web_pay_pdf": {"missing": true, "text": "no email"}}', false), '-', '"I can''t get the PDF" is not "I have no history"');
select pg_temp.is_(pg_temp.sent('reviewed'), '-', 'looked at: from then on its days count, not the link');
select pg_temp.ok(app_private.paper_link_ok(pg_temp.u()) = '{}', '"looks good" on it is not a month of history');
update public.proof_requests set items = '[{"id": "wallet", "kind": "proof", "label": "G"}]', files = '[{"item": "wallet", "path": "f1"}]';
select pg_temp.ok(app_private.paper_link_ok(pg_temp.u()) = '{papers_history}', 'on the team''s own history row it is, as before');

-- ── the link's own mark ──
create function pg_temp.mark(p_item text, p_pdf boolean) returns text language plpgsql as $$
declare v uuid; v_items jsonb;
begin
  perform pg_temp.fresh(); v := pg_temp.ask();
  v_items := (select items from public.proof_requests where id = v);
  if p_item <> 'web_pay_pdf' then v_items := jsonb_set(v_items, '{0,id}', to_jsonb(p_item)); end if;
  update public.proof_requests set items = v_items, status = 'submitted', submitted_at = now() - interval '1 hour', files = jsonb_build_array(jsonb_build_object('item', p_item, 'path', 'f1.pdf', 'mime', 'application/pdf')),
    ai_read = jsonb_build_object('at', now(), 'worry', 'none', 'marks', jsonb_build_array(jsonb_build_object('item', p_item, 'mark', 'ok'))) where id = v;
  insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type) values (pg_temp.u(), 'proof_request', v::text, '{f1.pdf}', true, pg_temp.read(case when p_pdf then 12 else 3 end, 0), 'gcash_history');
  return app_private.link_mark(v) ->> 'mark';
end $$;
select pg_temp.is_(pg_temp.mark('web_pay_pdf', true), 'clean', 'the PDF shows those days: done, also with less than a month');
select pg_temp.is_(pg_temp.mark('web_pay_pdf', false), 'person', 'it does not: a person looks, the app does not ask again');
select pg_temp.is_(pg_temp.mark('wallet', false), 'missing', 'the team''s own history row: as before');
select set_config('t.month', 'yes', false) \g /dev/null
select pg_temp.is_(pg_temp.mark('web_pay_pdf', false), 'person', 'a whole month in screenshots does not settle it either');
select set_config('t.month', '', false) \g /dev/null

-- ── the PDF by another door ──
select pg_temp.fresh(); select pg_temp.ask() \g /dev/null
select pg_temp.is_(app_private.web_pay_settle()::text, '0', 'no PDF yet: the link stays open');
select pg_temp.paper(pg_temp.read(), 'image/jpeg'); select pg_temp.is_(app_private.web_pay_settle()::text, '0', 'screenshots do not close it');
select pg_temp.paper(pg_temp.read()); select pg_temp.is_(app_private.web_pay_settle()::text, '1', 'the PDF on the documents page closes it');
select pg_temp.ok((select status = 'reviewed' and review = 'ok' and reviewed_by = 'Web Pay check' from public.proof_requests) and (select count(*) from public.calls) = 1, 'and nothing is sent');
select pg_temp.fresh(); select pg_temp.ask() \g /dev/null
update public.proof_requests set items = items || '[{"id": "papers_bill", "kind": "proof", "label": "The bill"}]'; select pg_temp.paper(pg_temp.read());
select pg_temp.is_(app_private.web_pay_settle()::text, '0', 'another paper on the link: it stays open for that');
insert into public.proof_requests (user_id, items, status, created_by) values (pg_temp.u(), pg_temp.item(), 'open', 'Sample');
select pg_temp.is_(app_private.web_pay_settle()::text, '0', 'only our own links');

-- ── the papers rule looks past it ──
select pg_temp.fresh(); select pg_temp.ask() \g /dev/null
select pg_temp.ok(not app_private.papers_link_parks(pg_temp.u()), 'this link holds no request');
insert into public.rule (user_id, papers) values (pg_temp.u(), '[{"id": "papers_history", "label": "One month of GCash or bank history", "done": false, "state": "missing"}]');
create or replace function app_private.paper_states(p uuid, r text) returns jsonb language sql stable as $$ select x.papers from public.rule x where x.user_id = p $$;
select pg_temp.ok(app_private.papers_ask(pg_temp.u(), '') is not null, 'a loan request without a history: the papers rule asks');
select pg_temp.ok((select count(*) = 1 from public.proof_requests where created_by = 'Papers rule' and status = 'open' and items -> 0 ->> 'id' = 'papers_history')
  and (select items = pg_temp.item() from public.proof_requests where created_by = 'Web Pay check'), 'on its own link, which holds the request; this one is left as it is');
select pg_temp.ok(app_private.papers_link_parks(pg_temp.u()), 'and that one does hold it');
select pg_temp.ok(app_private.papers_ask(pg_temp.u(), '') is not null and (select count(*) from public.proof_requests) = 2, 'a second look makes no third link');

select pg_temp.ok(not has_function_privilege('authenticated', 'public.web_pay_ask_stop(uuid, date, date)', 'execute') and not has_function_privilege('anon', 'public.start_web_pay_proof(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.web_pay_ask_stop(uuid, date, date)', 'execute') and has_function_privilege('service_role', 'public.start_web_pay_proof(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.web_pay_settle()', 'execute'), 'only the server');
\endif

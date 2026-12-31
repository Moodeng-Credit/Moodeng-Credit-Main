-- Run with links_nobody_looked.sh. Made-up people only. Every line must begin with "ok".
create function pg_temp.want(p_name text, p_got text, p_want text) returns text language plpgsql as $$ begin
  if p_got is distinct from p_want then raise exception 'FAILED: % · got %, want %', p_name, coalesce(p_got, 'null'), coalesce(p_want, 'null'); end if;
  return 'ok - ' || p_name; end $$;
create function pg_temp.mark(n int) returns text language sql as $$ select (j ->> 'mark') || coalesce(': ' || (j ->> 'why'), '') from (select app_private.link_mark(pg_temp.u(3000 + n)) j) x $$;
-- a link the read found fine, sent 2 hours ago; `p_scan` = its file has a copy with fine checks
create function pg_temp.linked(n int, p_scan boolean) returns void language sql as $$
  select pg_temp.asks(n);
  update public.proof_requests set ai_read = ai_read || '{"marks": [{"item": "papers_payslips", "mark": "ok"}]}',
    files = jsonb_build_array(jsonb_build_object('item', 'papers_payslips', 'path', 'l' || n || '/1.jpg', 'name', 'slip ' || n || '.jpg', 'mime', 'image/jpeg')) where id = pg_temp.u(3000 + n);
  insert into public.document_scans (id, user_id, origin, slot, paths, readable, doc_checks)
  select pg_temp.u(9000 + n), pg_temp.u(n), 'proof_request', pg_temp.u(3000 + n)::text, array['l' || n || '/1.jpg'], true, '{"v": 1, "hold": []}' where p_scan $$;

-- ── a file nobody looked at ──
select pg_temp.linked(1, false);
select pg_temp.want('a link from before this rule stays as it was', pg_temp.mark(1), 'clean');
select pg_temp.want('and nothing is tried for it', public.link_files_due()::text, '[]');
update public.telegram_bot_settings set value = '2020-01-01T00:00:00Z' where key = 'link_files_from';
select pg_temp.want('from now on: a person, with the name of the file', pg_temp.mark(1), 'person: nobody looked at slip 1.jpg yet: we could not make our copy of it');
select pg_temp.want('the hold of the request does not lift', left(pg_temp.last(1), 32), 'us: Nobody looked at slip 1.jpg ');
select pg_temp.want('nothing closes', app_private.links_mark_themselves() ->> 'closed', '0');
-- our count of the payslips would call them missing: never while we did not look
create or replace function app_private.paper_slips_full(p uuid) returns boolean language sql as 'select false';
create or replace function app_private.paper_link_state(p uuid, k text) returns jsonb language sql as $$ select '{"state": "not_enough"}'::jsonb $$;
select pg_temp.want('they are not asked for what they sent', left(pg_temp.mark(1), 6), 'person');
create or replace function app_private.paper_slips_full(p uuid) returns boolean language sql as 'select true';
select pg_temp.want('it is its turn', (public.link_files_due() -> 0 ->> 'id'), pg_temp.u(3001)::text);
select pg_temp.want('the first try', public.link_files_try(pg_temp.u(3001))::text, '1');
select pg_temp.want('not again at once', public.link_files_try(pg_temp.u(3001))::text, null);
select pg_temp.want('nor by the sweep', public.link_files_due()::text, '[]');
update app_private.link_copy_tries set at = now() - interval '2 hours';
select pg_temp.want('two hours later', public.link_files_try(pg_temp.u(3001))::text, '2');
update app_private.link_copy_tries set tries = 4, at = now() - interval '2 days';
select pg_temp.want('four and no more', public.link_files_due()::text || ' ' || (public.link_files_due(pg_temp.u(3001)) -> 0 ->> 'due'), '[] false');
update public.proof_requests set submit_count = 2 where id = pg_temp.u(3001);
select pg_temp.want('files sent since are a new start', public.link_files_due() -> 0 ->> 'tries', '0');
select pg_temp.want('a kind nobody can open: no more tries', public.link_files_try(pg_temp.u(3001), true)::text, '4');
-- the same file was sent before: its copy has the path of then
insert into public.document_scans (id, user_id, origin, slot, paths, readable, doc_checks) values (pg_temp.u(9001), pg_temp.u(1), 'proof_request', 'an older link', '{old/1.jpg}', true, '{"v": 1, "hold": []}');
select public.link_files_copied(pg_temp.u(3001), '{l1/1.jpg}', pg_temp.u(9001));
select pg_temp.want('the copy of then counts', pg_temp.mark(1), 'clean');
update public.document_scans set doc_checks = '{"v": 1, "hold": [], "not_looked": {"line": "🔎 Not looked at: words (1.jpg)."}}' where id = pg_temp.u(9001);
select pg_temp.want('and so does what is open on it', pg_temp.mark(1), 'person: Not looked at: words (1.jpg).');
select pg_temp.linked(2, false);
update public.proof_requests set files = '[{"item": "papers_payslips", "path": "l2/a.mp4", "mime": "video/mp4"}]' where id = pg_temp.u(3002);
select pg_temp.want('a video is no paper', pg_temp.mark(2), 'clean');
update public.proof_requests set files = '[{"item": "papers_payslips", "path": "l2/a.jpg", "mime": "image/jpeg"}]' where id = pg_temp.u(3002);
update public.telegram_bot_settings set value = 'off' where key = 'document_scans';
select pg_temp.want('no copies are made at all: as before', pg_temp.mark(2), 'clean');
update public.telegram_bot_settings set value = 'on' where key = 'document_scans';
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_by = 'Emma' where id = pg_temp.u(3002);
select pg_temp.want('a link somebody closed is over', coalesce(app_private.papers_not_looked(pg_temp.u(2)), '-') || public.link_files_due(pg_temp.u(3002))::text, '-[]');

-- ── a sign on a file ──
select pg_temp.linked(10, true);
select pg_temp.want('a clean file', pg_temp.mark(10), 'clean');
create function pg_temp.sign(p jsonb) returns text language sql as $$ update public.document_scans set doc_checks = '{"v": 1}'::jsonb || p where id = pg_temp.u(9010); select pg_temp.mark(10) $$;
select pg_temp.want('edited', pg_temp.sign('{"hold": ["edited"], "made_with": "saved by Photoshop"}'), 'person: Look at slip 10.jpg: the file itself says: saved by Photoshop');
select pg_temp.want('the request stays on hold', pg_temp.last(10), 'us: Look at slip 10.jpg: the file itself says: saved by Photoshop');
select pg_temp.want('a date that can''t be', pg_temp.sign('{"hold": ["made_up"], "made_up": ["A date that does not exist: Nov 31."]}'), 'person: Look at slip 10.jpg: A date that does not exist: Nov 31.');
select pg_temp.want('another account', pg_temp.sign('{"hold": ["reused"]}'), 'person: Look at slip 10.jpg: another account sent the same file');
select pg_temp.want('a sign that is only told holds nothing', pg_temp.sign('{"hold": [], "made_with": "saved by an app"}'), 'clean');
select pg_temp.want('a name that is spelled another way has its own rule', pg_temp.sign('{"hold": ["name_unsure"]}'), 'clean');
update public.document_scans set extracted = '{"visual_anomalies": ["Row 4: the amount is in another font"]}' where id = pg_temp.u(9010);
select pg_temp.want('what our reader saw on the copy', pg_temp.sign('{"hold": []}'), 'person: Look at slip 10.jpg: it looks changed: Row 4: the amount is in another font');
select pg_temp.want('and the request waits', left(pg_temp.last(10), 40), 'us: Look at slip 10.jpg: it looks change');
update public.document_scans set extracted = '{"visual_anomalies": []}' where id = pg_temp.u(9010);
select pg_temp.want('a balance that does not follow', pg_temp.sign('{"hold": [], "numbers": ["2 of 30 balances do not follow (T4, T9)."]}'), 'person: Look at slip 10.jpg: 2 of 30 balances do not follow (T4, T9).');
select pg_temp.want('nothing seen, nothing off', pg_temp.sign('{"hold": [], "numbers": []}'), 'clean');
update public.telegram_bot_settings set value = 'off' where key = 'paper_checks';
select pg_temp.want('the switch off holds nothing', pg_temp.sign('{"hold": ["reused"]}'), 'clean');
update public.telegram_bot_settings set value = 'on' where key = 'paper_checks';
select pg_temp.want('nothing was turned down', (select count(*)::text from public.users where loan_access_status = 'rejected'), '0');

-- ── a look for changed numbers without an answer (20261231230000) ──
select pg_temp.somebody(20);
select pg_temp.want('all clean', pg_temp.clean(20), 'clean');
insert into public.income_documents (user_id, created_at, status, flags) values (pg_temp.u(20), now() - interval '3 hours', 'done', '[{"code": "numbers_not_checked", "detail": "Not looked at for numbers"}]');
select pg_temp.want('not while that look is open', pg_temp.clean(20), 'no: Not looked at for numbers');

-- ── why ──
insert into public.users (id, username) values (pg_temp.u(50), 'sample50');
insert into public.send_links (token, user_id) values ('tok', pg_temp.u(50));
insert into public.income_documents (id, user_id, created_at, status, verdict, files) values (pg_temp.u(5000), pg_temp.u(50), now(), 'done', 'resend', jsonb_build_array(jsonb_build_object('path', pg_temp.u(50)::text || '/link-tok/1.jpg', 'mime', 'image/jpeg')));
select set_config('test.uid', pg_temp.u(50)::text, false);
create function pg_temp.why(p_reason text, p_type text, p jsonb, p_more text default null) returns text language plpgsql as $$ declare a text; b text; r text; begin
  update public.income_documents set resend_reason = p_reason, doc_type = p_type, extracted = p, decision = p_more where id = pg_temp.u(5000);
  select d.why, d.reason into a, r from public.get_my_income_document() d; b := public.get_send_link('tok') -> 'last' ->> 'why';
  if a is distinct from b then raise exception 'the two pages do not agree: %, %', a, b; end if;
  return coalesce(r, '-') || '/' || coalesce(a, '-'); end $$;
select pg_temp.want('a statement page without its list', pg_temp.why('no_income', 'bank_statement', '{"transactions": [], "period_start": "2026-11-01", "period_end": "2026-11-30", "opening_balance": 10, "closing_balance": 20}'), 'no_income/no_rows');
select pg_temp.want('an account without money coming in', pg_temp.why('no_income', 'gcash_history', '{"transactions": [{"amount": -5}], "period_start": "2026-11-01", "period_end": "2026-11-30"}'), 'no_income/-');
select pg_temp.want('covered', pg_temp.why('unreadable', 'payslip', '{"readable": false, "net_pay_hidden": true}'), 'unreadable/covered');
select pg_temp.want('a tiny copy', pg_temp.why('unreadable', 'payslip', '{"readable": false, "low_res": true}'), 'unreadable/low_res');
select pg_temp.want('blurred', pg_temp.why('unreadable', 'gcash_history', '{"readable": false, "unreadable_reason": "too blurry to read"}'), 'unreadable/blur');
select pg_temp.want('a file', pg_temp.why('unsupported_file', null, null), 'unsupported_file/file');
select pg_temp.want('no word for the others', pg_temp.why('not_financial', 'other', '{"unreadable_reason": "Selfie of a person"}') || pg_temp.why('garbled_print', 'payslip', '{}'), 'not_financial/-garbled_print/-');
select pg_temp.want('a person said yes: nothing', pg_temp.why('no_income', 'bank_statement', '{"transactions": [], "period_start": "2026-11-01", "period_end": "2026-11-30"}', 'approved'), '-/-');
update public.income_documents set decision = null, resend_reason = 'unreadable', extracted = '{"net_pay_hidden": true}', status = 'processing';
select pg_temp.want('being read again: nothing', public.get_send_link('tok') -> 'last' ->> 'why', null);
select pg_temp.want('who may ask', concat_ws(' ', has_function_privilege('authenticated', 'public.get_my_income_document()', 'execute'), has_function_privilege('anon', 'public.get_send_link(text)', 'execute'),
  has_function_privilege('anon', 'app_private.refused_why(uuid)', 'execute'), has_function_privilege('authenticated', 'public.link_files_due(uuid)', 'execute'), has_function_privilege('authenticated', 'public.link_files_copied(uuid, text[], uuid)', 'execute')), 't t f f f');

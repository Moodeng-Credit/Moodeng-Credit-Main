-- Run with no_answer_is_not_clean.sh. Made-up people only. Every line must begin with "ok".
create function pg_temp.want(p_name text, p_got text, p_want text) returns text language plpgsql as $$ begin
  if p_got is distinct from p_want then raise exception 'FAILED: % · got %, want %', p_name, coalesce(p_got, 'null'), coalesce(p_want, 'null'); end if;
  return 'ok - ' || p_name; end $$;
create function pg_temp.open(p_what text) returns jsonb language sql as $$
  select jsonb_build_object('v', 1, 'hold', '[]'::jsonb, 'not_looked', jsonb_build_object('codes', '["sample_not_checked"]'::jsonb, 'line', '🔎 Not looked at: ' || p_what)) $$;
create function pg_temp.mark(n int) returns text language sql as $$ select (j ->> 'mark') || coalesce(': ' || (j ->> 'why'), '') from (select app_private.link_mark(pg_temp.u(3000 + n)) j) x $$;

-- ── all clean, a loan without a call ──
select pg_temp.somebody(1);
select pg_temp.want('everything in, nothing open', pg_temp.clean(1), 'clean');
insert into public.document_scans (id, user_id, origin, slot, readable, doc_checks) values (pg_temp.u(9001), pg_temp.u(1), 'income_doc', 'dashboard_bill', true, pg_temp.open('words (bill.jpg).'));
select pg_temp.want('a bill nobody looked at', pg_temp.clean(1), 'no: Not looked at: words (bill.jpg).');
select pg_temp.want('the board does not offer them', (select count(*)::text from unnest(public.admin_clean_for_loan(array[pg_temp.u(1)]))), '0');
update public.document_scans set doc_checks = '{"v": 1, "hold": []}' where id = pg_temp.u(9001);
select pg_temp.want('the later look had its answer', pg_temp.clean(1), 'clean');
update public.document_scans set doc_checks = '{"v": 1, "hold": ["sample"], "late_find": true}' where id = pg_temp.u(9001);
select pg_temp.want('the later look found something', pg_temp.clean(1), 'no: Our later look at a paper found something: look at it');
update public.document_scans set doc_checks = null where id = pg_temp.u(9001);
select pg_temp.want('a copy from before the checks: as it was', pg_temp.clean(1), 'clean');

select pg_temp.somebody(2);
update public.pre_screenings set grade = '{"not_looked": {"line": "🔎 Not looked at: words (slip.jpg)."}}' where user_id = pg_temp.u(2);
select pg_temp.want('the sign-up grade has something open', pg_temp.clean(2), 'no: Not looked at: words (slip.jpg).');
update public.pre_screenings set grade = '{}' where user_id = pg_temp.u(2);
select pg_temp.want('and then not', pg_temp.clean(2), 'clean');
insert into public.income_documents (user_id, created_at, status, flags) values (pg_temp.u(2), now() - interval '3 hours', 'done', '[{"code": "other_accounts_not_checked", "detail": "Not checked whether"}]');
select pg_temp.want('a proof of income whose question to our database failed', pg_temp.clean(2), 'no: Not checked whether');
update public.income_documents set verdict = 'resend' where user_id = pg_temp.u(2);
select pg_temp.want('one that was refused counts nowhere', pg_temp.clean(2), 'clean');
update public.income_documents set verdict = null, decision = 'approved' where user_id = pg_temp.u(2);
select pg_temp.want('one a person said yes to is settled', pg_temp.clean(2), 'clean');
select pg_temp.want('somebody else is not touched', app_private.papers_not_looked(pg_temp.u(1)), null);

-- the automatic check held them with that line: the checklist has words for it
select pg_temp.somebody(3);
update public.pre_screenings set auto_check = auto_check || '{"flags": ["🔎 Not looked at: words (a.jpg)."]}' where user_id = pg_temp.u(3);
select pg_temp.want('its words on the checklist', pg_temp.clean(3), 'no: To look at: a paper our check gave no answer about');

-- ── a link that closes by itself ──
create function pg_temp.linked(n int) returns void language sql as $$
  select pg_temp.asks(n);
  update public.proof_requests set ai_read = ai_read || '{"marks": [{"item": "papers_payslips", "mark": "ok"}]}' where id = pg_temp.u(3000 + n);
  insert into public.document_scans (id, user_id, origin, slot, paths, readable, doc_checks) values (pg_temp.u(9000 + n), pg_temp.u(n), 'proof_request', pg_temp.u(3000 + n)::text, '{x/1.jpg}', true, '{"v": 1, "hold": []}') $$;
select pg_temp.linked(10);
select pg_temp.want('a clean link', pg_temp.mark(10), 'clean');
select pg_temp.want('and the request that waits for it', pg_temp.last(10), 'clean');
update public.document_scans set doc_checks = pg_temp.open('words (1.jpg).') where id = pg_temp.u(9010);
select pg_temp.want('a look without an answer: a person', pg_temp.mark(10), 'person: Not looked at: words (1.jpg).');
select pg_temp.want('the last check does not lift the hold', pg_temp.last(10), 'us: Not looked at: words (1.jpg).');
select pg_temp.want('nothing closes', app_private.links_mark_themselves() ->> 'closed', '0');
update public.document_scans set doc_checks = null where id = pg_temp.u(9010);
select pg_temp.want('checks that were never saved: the same', pg_temp.mark(10), 'person: A paper was not looked at by our checks: please open it');
select pg_temp.linked(11);
update public.document_scans set doc_checks = pg_temp.open('words (1.jpg).') where id = pg_temp.u(9011);
update public.document_scans set doc_checks = '{"v": 1, "hold": []}' where id = pg_temp.u(9010);
select pg_temp.want('the other link of somebody else stays open, this one is clean again', pg_temp.mark(10) || ' / ' || left(pg_temp.mark(11), 6), 'clean / person');
select pg_temp.want('now it closes', app_private.links_mark_themselves() ->> 'closed', '1');
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_by = 'Papers read clean', reviewed_at = now() where id = pg_temp.u(3011);
select pg_temp.want('closed by the app is no look by a person', left(app_private.papers_not_looked(pg_temp.u(11)), 13), 'Not looked at');
update public.proof_requests set reviewed_by = 'Emma', reviewed_at = now() + interval '1 second' where id = pg_temp.u(3011);
select pg_temp.want('a person said it is fine', app_private.papers_not_looked(pg_temp.u(11)), null);
-- a paper from before our yes is settled
select pg_temp.linked(12);
insert into public.document_scans (user_id, origin, readable, doc_checks, created_at) values (pg_temp.u(12), 'statement', true, pg_temp.open('words (old.jpg).'), now() - interval '5 days');
select pg_temp.want('open since before we said yes to them', pg_temp.last(12), 'clean');

-- ── a picture that is no paper ──
create function pg_temp.kinds(p_want text, variadic p text[]) returns setof text language plpgsql as $$ declare r text; begin
  foreach r in array p loop return next pg_temp.want(coalesce(p_want, 'null') || ': ' || r, app_private.read_kind(r), p_want); end loop; end $$;
select pg_temp.kinds('photo', 'Selfie-style picture of a person (blurry head and shoulders), no document and no text', 'Avatar or user profile illustration, not a financial document', 'Blurry photo of a room, no paper in it', 'Blank white picture, nothing on it', 'A dog on a sofa', 'Photo of a small store, not proof of income');
select pg_temp.kinds(null, 'A person holding a company ID card', 'A selfie, with a receipt on the table', 'Too blurry to read', 'Photo of a payslip on a table, too blurry', 'Person''s bank statement, blurred', 'Blank payslip form', 'A blurry picture of numbers', 'Error page', null);
select pg_temp.kinds('home_screen', 'GCash home screen, ₱0 balance');
select pg_temp.kinds('receipt', 'A sales receipt from a shop');
select pg_temp.kinds('id_card', 'Company employee ID card (Sample Foods, Juana Sample, Cashier), no pay or money received shown');
select pg_temp.want('no one but the server may ask', has_function_privilege('authenticated', 'app_private.papers_not_looked(uuid, uuid)', 'execute')::text, 'false');

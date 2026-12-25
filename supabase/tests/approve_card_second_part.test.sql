-- Tests for 20261225221000_approve_card_second_part.sql. supabase/tests/approve_card_second_part.sh runs it.
-- Everyone here is made up.
\if :{?stand_ins}
do $r$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if; end $r$;
alter table public.borrower_statements add column page_capped boolean;
create table public.admin_audit_logs (id uuid primary key default gen_random_uuid(), actor_user_id uuid, action text not null, target_table text, target_id uuid,
  target_user_id uuid, metadata jsonb not null default '{}', created_at timestamptz not null default now());
create table public.telegram_bot_settings (key text primary key, value text);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, intake jsonb, income_files jsonb, intake_reads jsonb, grade jsonb,
  created_at timestamptz not null default now(), sent_at timestamptz, graded_at timestamptz, files_removed_at timestamptz);
-- What admin_request_approve touches: the parts of the live functions that matter here.
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-0000-0000-000000000009'::uuid $$;
create table public.users (id uuid primary key, loan_access_status text, blocked_for_good_at timestamptz);
create table public.loan_request_drafts (user_id uuid, reason text, sent_at timestamptz, updated_at timestamptz);
create table public.admin_users (user_id uuid, display_name text, active boolean);
insert into public.admin_users values ('00000000-0000-0000-0000-000000000009', 'Team member', true);
alter table public.loans add column loan_status text, add column on_hold_reason text, add column on_hold_since timestamptz, add column reason text,
  add column created_at timestamptz default now(), add column funded_at timestamptz;
alter table public.request_declines add column mode text, add column approved_note text, add column facts jsonb default '{}';
alter table public.proof_requests add column status text, add column token text default 'tok', add column created_by text, add column review_note text,
  add column expires_at timestamptz default now(), add column created_at timestamptz not null default now();
alter table public.paper_passes add column reason text, add column ends_at timestamptz, alter column created_at set default now();
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select private.current_user_is_admin() $$;
create function app_private.proof_request_call(k text, i uuid) returns void language sql as $$ $$;
create function app_private.papers_recheck(l public.loans) returns void language sql as $$ $$;
create function public.papers_pass_get(p uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function app_private.papers_rule_on() returns boolean language sql as $$ select true $$;
create function app_private.papers_pass(p uuid) returns boolean language sql as $$ select exists (select 1 from public.paper_passes x where x.user_id = p and x.cancelled_at is null) $$;
create function app_private.paper_states(p uuid, r text) returns jsonb language sql as $$ select coalesce(current_setting('test.papers', true), '[]')::jsonb $$;
create function app_private.link_asks(i jsonb, w text) returns boolean language sql as $$ select false $$;
-- As papers_settle_links: with a pass, the papers rule closes its own link.
create function app_private.sync_proof_holds(p uuid) returns void language sql as $$
  update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Papers pass'
   where user_id = p and status in ('open', 'submitted') and created_by = 'Papers rule' and app_private.papers_pass(p) $$;
create function private.announce_loan_request(l uuid, b boolean) returns void language sql as $$ $$;
create function public.papers_pass_set(p_user uuid, p_reason text) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.review_proof_request(p_id uuid, p_review text, p_note text default null) returns void language sql as $$ $$;
create function public.admin_request_approve(p_user uuid, p_reason text) returns jsonb language sql as $$ select '{}'::jsonb $$;
\endif
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got jsonb, p_want jsonb) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got::text, 'null') || ', want ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.lines() returns jsonb language sql as
  $$ select coalesce(jsonb_agg(x - 'sent_at' - 'doc'), '[]') from jsonb_array_elements(app_private.paper_not_checked(pg_temp.u())) x $$;
create function pg_temp.n() returns jsonb language sql as $$ select to_jsonb(jsonb_array_length(pg_temp.lines())) $$;
insert into public.users values (pg_temp.u(), 'approved');
insert into public.telegram_bot_settings values ('paper_retry', 'on');

do $t$
declare
  v_doc uuid := '00000000-0000-0000-0000-0000000000d1';
  v_pdf jsonb := '[{"path": "u/statement-1.pdf", "mime": "application/pdf"}]';
  v_capped jsonb := '[{"paper": "statement", "app": "maya", "pages_unread": true}]';
  v_two jsonb := '{"gcash": {"files": [{"path": "s/a.jpg", "mime": "image/jpeg"}, {"path": "s/b.jpg", "mime": "image/jpeg"}, {"path": "s/c.pdf", "mime": "application/pdf"}]}}';
begin
  -- 1) a long PDF whose last pages nobody read. The search over the whole text came on a fixed day, so this one row is
  --    dated just before it: from 2027-03 on it is outside the 90 days and the check is left out.
  if now() < '2027-03-01' then
    insert into public.borrower_statements (user_id, source_app, files, page_capped, submitted_at) values (pg_temp.u(), 'maya', v_pdf, true, '2026-12-13 20:00+07');
    perform pg_temp.check('a long PDF from before the search over the whole text', pg_temp.lines(), v_capped);
    update public.borrower_statements set page_capped = false;
    perform pg_temp.check('...every page was read', pg_temp.lines(), '[]');
    delete from public.borrower_statements;
  end if;
  insert into public.borrower_statements (user_id, source_app, files, page_capped, submitted_at) values (pg_temp.u(), 'maya', v_pdf, true, greatest(now() - interval '5 days', '2026-12-14'));
  perform pg_temp.check('a newer long PDF: its text was searched', pg_temp.lines(), '[]');
  update public.borrower_statements set files = '[{"path": "u/statement-1.pdf", "mime": "application/pdf", "names_unchecked": true}]';
  perform pg_temp.check('...the search could not open it', pg_temp.lines(), v_capped);
  update public.borrower_statements set files = '[{"path": "u/statement-1.pdf", "mime": "application/pdf", "names_unchecked": true, "gambling": {"ok": true}}]';
  perform pg_temp.check('...its page photos were all read for betting', pg_temp.lines(), '[]');
  delete from public.borrower_statements;

  -- 2) a photo from the sign-up interview
  insert into public.pre_screenings (user_id, sent_at, graded_at, intake, grade, intake_reads) values (pg_temp.u(), now() - interval '20 days', now() - interval '20 days', v_two, '{}', '{"gcash": {"history": {"bet": {"count": 0}}}}');
  perform pg_temp.check('two interview photos, no betting check at all', pg_temp.lines(), '[{"paper": "interview", "photos": 2, "rows_checked": true}]');
  update public.pre_screenings set intake_reads = null;
  perform pg_temp.check('...and the rows were not compared with our list either', pg_temp.lines(), '[{"paper": "interview", "photos": 2}]');
  insert into public.borrower_statements (user_id, source_app, files, submitted_at) values (pg_temp.u(), 'maya', '[{"path": "s/a.jpg", "mime": "image/jpeg", "gambling": {"ok": true}}]', now() - interval '19 days');
  perform pg_temp.check('...one is in a statement: only the other', pg_temp.lines(), '[{"paper": "interview", "photos": 1}]');
  delete from public.borrower_statements;
  update public.pre_screenings set grade = '{"gambling": {"count": 0, "error": "2 of 2 not read"}}';
  perform pg_temp.check('...the check failed', pg_temp.lines()->0->'photos', '2');
  update public.pre_screenings set grade = '{"gambling": {"count": 0, "error": "2 of 2 not read"}, "gambling_backup": {"history": {"ok": true}}}';
  perform pg_temp.check('...the backup reader read them', pg_temp.lines(), '[]');
  update public.pre_screenings set grade = '{"gambling": {"count": 0}}';
  perform pg_temp.check('...the check finished', pg_temp.lines(), '[]');
  update public.pre_screenings set grade = '{"gambling": {"count": 3, "error": "1 of 2 not read"}}';
  perform pg_temp.check('...it found betting: other rules speak', pg_temp.lines(), '[]');
  update public.pre_screenings set grade = '{"gambling": {"count": 0}, "late_papers": {"files": [{"path": "s/late.jpg", "ok": false}]}}', income_files = '[{"kind": "gcash", "path": "s/late.jpg", "mime": "image/jpeg"}, {"kind": "bill", "path": "s/bill.jpg", "mime": "image/jpeg"}]';
  perform pg_temp.check('a history photo sent after the interview, not read', pg_temp.lines()->0->'photos', '1');
  update public.pre_screenings set grade = '{"gambling": {"count": 0}, "late_papers": {"files": [{"path": "s/late.jpg", "ok": true}]}}';
  perform pg_temp.check('...read', pg_temp.lines(), '[]');
  update public.pre_screenings set grade = '{"gambling": {"count": 0}}', intake_reads = '{"gcash": {"history": {"bet": {"count": 0}}}}',
         income_files = jsonb_build_array(jsonb_build_object('kind', 'gcash', 'path', 's/late.jpg', 'mime', 'image/jpeg', 'added_at', now() - interval '3 days'));
  perform pg_temp.check('a photo sent after the interview that nobody read yet: the history check from before it does not count', pg_temp.lines(), '[{"paper": "interview", "photos": 1}]');
  update public.pre_screenings set grade = '{"gambling": {"count": 0}, "late_papers": {"files": [{"path": "s/late.jpg", "ok": true}]}}';
  perform pg_temp.check('...read since', pg_temp.lines(), '[]');
  delete from public.pre_screenings;

  -- 3) a proof of income still being read, or stuck
  insert into public.income_documents (user_id, status, doc_type, created_at, read_retry_at) values (pg_temp.u(), 'processing', null, now() - interval '2 hours', now());
  perform pg_temp.check('a read that was stopped, waiting for its next try', pg_temp.lines(), '[{"paper": "income", "unread": true, "auto": true, "state": "stopped"}]');
  update public.telegram_bot_settings set value = 'off';
  perform pg_temp.check('...the retry is off: nobody tries it again', pg_temp.lines()->0->'auto', 'false');
  update public.telegram_bot_settings set value = 'on';
  update public.income_documents set read_retry_at = null;
  perform pg_temp.check('...stuck: nobody tries it again', pg_temp.lines(), '[{"paper": "income", "unread": true, "auto": false, "state": "stopped"}]');
  update public.income_documents set status = 'pending', created_at = now() - interval '1 minute';
  perform pg_temp.check('just sent: being read', pg_temp.lines(), '[{"paper": "income", "unread": true, "auto": false, "state": "reading"}]');
  update public.income_documents set decision = 'declined', decided_by = 'Team member';
  perform pg_temp.check('...a person decided', pg_temp.lines(), '[]');
  update public.income_documents set decision = null, status = 'failed', error = 'read failed: 500';
  perform pg_temp.check('a failed read says what it said before', pg_temp.lines(), '[{"paper": "income", "unread": true, "auto": false}]');
  delete from public.income_documents;

  -- 4) a link answered again after a find the team was told about
  insert into public.proof_requests (user_id, submitted_at, items, files, status, bet_find) values (pg_temp.u(), now() - interval '1 hour', '[{"id": "wallet", "label": "GCash or Maya history"}]',
    '[{"item": "wallet", "path": "a"}]', 'submitted', jsonb_build_object('at', now() - interval '2 days', 'told_at', now() - interval '2 days', 'counts', true, 'names', '[{"name": "Lucky Spin"}]'::jsonb));
  perform pg_temp.check('new files after a find that was told: not read yet', pg_temp.lines(), '[{"paper": "link", "asked": "GCash or Maya history", "history_files": 1}]');
  update public.proof_requests set bet_find = bet_find || jsonb_build_object('maybe', '["Perya Go"]'::jsonb);
  perform pg_temp.check('...a name seen before that is still said', pg_temp.lines(), '[{"paper": "link", "asked": "GCash or Maya history", "history_files": 1, "gambling_ai": ["Perya Go"]}]');
  update public.proof_requests set bet_find = bet_find - 'maybe';
  update public.proof_requests set bet_find = bet_find || jsonb_build_object('read_at', now());
  perform pg_temp.check('...read since: the same find as before', pg_temp.lines(), '[]');
  update public.proof_requests set bet_find = (bet_find - 'read_at') || jsonb_build_object('at', now() - interval '50 minutes', 'told_at', now() - interval '49 minutes');
  perform pg_temp.check('...or a new find was written since', pg_temp.lines(), '[]');
  update public.proof_requests set bet_find = jsonb_build_object('at', now() - interval '70 minutes', 'told_at', now() - interval '50 minutes', 'counts', true, 'names', '[]'::jsonb);
  perform pg_temp.check('...the team was told after they sent it, but the read began before: not certain, so said', pg_temp.lines()->0->'history_files', '1');
  delete from public.proof_requests;

  -- the late reads (20261225220000), and histories from before the betting check
  insert into public.income_documents (id, user_id, status, doc_type, created_at, files) values (v_doc, pg_temp.u(), 'done', 'gcash_history', now() - interval '30 days', '[{"path": "u/1.pdf", "mime": "application/pdf"}]');
  perform pg_temp.check('an old history that is only a PDF: nobody searched it', pg_temp.lines(),
    '[{"paper": "income", "type": "gcash_history", "notes": [{"code": "gambling_not_checked", "detail": "Nobody has checked this history for betting. Please open it and look."}]}]');
  update public.income_documents set checks = '[{"key": "gambling", "status": "pass"}]';
  perform pg_temp.check('...one with a betting check was searched', pg_temp.lines(), '[]');
  update public.income_documents set doc_type = 'payslip', checks = null;
  perform pg_temp.check('...a payslip is no money history', pg_temp.lines(), '[]');
  update public.income_documents set doc_type = 'gcash_history', files = '[{"path": "u/1.pdf", "mime": "application/pdf"}, {"path": "u/2.jpg", "mime": "image/jpeg"}]';
  perform pg_temp.check('an old history with a PDF and a photo', pg_temp.lines()->0->'notes'->0->'detail', '"Nobody has checked this history for betting. Please open it and look."');
  insert into app_private.late_photo_checks (paper, paper_id, user_id, tries, tried_at, marks) values ('income', v_doc, pg_temp.u(), 1, now() - interval '1 day', '{"u/2.jpg": {"ok": true}}');
  perform pg_temp.check('...only its photo was read late: the PDF is still open', pg_temp.lines()->0->'notes'->0->'detail', '"Its photos were checked for betting, the other files were not. Please open them and look."');
  update public.income_documents set checks = '[{"key": "gambling", "status": "pass"}]';
  perform pg_temp.check('...also when it was checked before scans were read', pg_temp.n(), '1');
  update public.income_documents set files = '[{"path": "u/2.jpg", "mime": "image/jpeg"}]', checks = null;
  perform pg_temp.check('only a photo, and it was read late: nothing left', pg_temp.lines(), '[]');
  update app_private.late_photo_checks set marks = '{"u/2.jpg": {"ok": true, "names": ["Lucky Spin"]}}';
  perform pg_temp.check('...a name on it is said', pg_temp.lines()->0->'notes', '[{"code": "gambling_maybe", "detail": "May be betting, please look: Lucky Spin."}]');
  delete from public.income_documents; delete from app_private.late_photo_checks;

  insert into public.proof_requests (id, user_id, submitted_at, items, files, status, bet_find) values (v_doc, pg_temp.u(), now() - interval '2 days', '[{"id": "wallet", "label": "Maya history"}]',
    '[{"item": "wallet", "path": "tok/1.jpg", "mime": "image/jpeg"}]', 'submitted', jsonb_build_object('at', now() - interval '4 days', 'told_at', now() - interval '4 days', 'maybe', '["Perya Go"]'::jsonb));
  insert into app_private.late_photo_checks (paper, paper_id, user_id, tries, tried_at, marks) values ('link', v_doc, pg_temp.u(), 1, now() - interval '1 day', '{"tok/1.jpg": {"ok": true, "ai": ["Perya Go"]}}');
  perform pg_temp.check('a find that was told, answered again, every photo read late: the name is still said, and nothing is "not checked"', pg_temp.lines(),
    '[{"paper": "link", "asked": "Maya history", "gambling_ai": ["Perya Go"]}]');
  update public.proof_requests set bet_find = null;
  update app_private.late_photo_checks set marks = '{"tok/1.jpg": {"ok": true}}';
  perform pg_temp.check('...a link whose photos were all read late, nothing on them', pg_temp.lines(), '[]');
  update public.proof_requests set files = files || '[{"item": "wallet", "path": "tok/2.pdf", "mime": "application/pdf"}]';
  perform pg_temp.check('...with a PDF next to them', pg_temp.lines(), '[{"paper": "link", "asked": "Maya history", "history_files": 1}]');
  delete from public.proof_requests; delete from app_private.late_photo_checks;
end $t$;

-- Approve, "Allow one loan" and "Looks good": one statement each, so each has its own time like on live
set test.admin = 'on';
insert into public.loans (borrower_user_id, loan_status, on_hold_reason) values (pg_temp.u(), 'Requested', 'awaiting_proof');
insert into public.borrower_statements (user_id, source_app, files, submitted_at, photo_check_tries) values (pg_temp.u(), 'maya', '[{"path": "u/statement-1.jpg", "mime": "image/jpeg"}]', now() - interval '1 day', 4);
insert into public.proof_requests (user_id, submitted_at, items, files, status) values (pg_temp.u(), now() - interval '2 hours', '[{"id": "wallet", "label": "GCash or Maya history"}]', '[{"item": "wallet", "path": "a"}]', 'submitted');
select pg_temp.check('before: a history and a link', pg_temp.n(), '2');
-- The old page: no time with it.
select public.admin_request_approve(pg_temp.u(), 'looked at them');
select pg_temp.check('approved from a page that did not have the warnings: both still said', pg_temp.n(), '2');
select pg_temp.check('...saved with who and why, and that nothing was seen', (select jsonb_agg(jsonb_build_array(actor_user_id, target_table, metadata)) from public.admin_audit_logs),
  '[["00000000-0000-0000-0000-000000000009", "loans", {"reason": "looked at them"}]]');
-- The warnings were read an hour ago; the link came 2 hours ago, a second one half an hour ago.
update public.proof_requests set status = 'submitted', review = null;
insert into public.proof_requests (user_id, submitted_at, items, files, status) values (pg_temp.u(), now() - interval '30 minutes', '[{"id": "wallet", "label": "Maya history"}]', '[{"item": "wallet", "path": "b"}]', 'submitted');
select public.admin_request_approve(pg_temp.u(), 'looked at them', now() - interval '1 hour');
select pg_temp.check('approved with all papers in (no pass): what was on the screen is settled, what came after is not', pg_temp.lines(),
  '[{"paper": "link", "asked": "Maya history", "history_files": 1}]');
select pg_temp.check('...no pass was given', (select to_jsonb(count(*)) from public.paper_passes), '0');
delete from public.admin_audit_logs;
delete from public.proof_requests;
-- A pass comes with it: Approve speaks for that pass.
set test.papers = '[{"id": "papers_bill", "state": "missing"}]';
update public.borrower_statements set submitted_at = now() - interval '30 minutes';
select public.admin_request_approve(pg_temp.u(), 'paid in cash', now() - interval '1 hour');
select pg_temp.check('a history that came after the warnings were read, approved with a pass: still said', pg_temp.n(), '1');
update public.borrower_statements set submitted_at = now() - interval '1 day';
select pg_temp.check('...one from before: settled', pg_temp.lines(), '[]');
update public.paper_passes set cancelled_at = now();
select pg_temp.check('...the pass was taken back: said again', pg_temp.n(), '1');
delete from public.paper_passes;
delete from public.admin_audit_logs;
select public.admin_request_approve(pg_temp.u(), 'clock ahead', now() + interval '1 day');
select pg_temp.check('a time ahead of ours becomes the time of the tap', (select to_jsonb((metadata->>'seen_at')::timestamptz = created_at) from public.admin_audit_logs), 'true');
delete from public.paper_passes;
update public.admin_audit_logs set created_at = now() - interval '4 days', metadata = metadata || jsonb_build_object('seen_at', now() - interval '4 days');
update public.borrower_statements set submitted_at = now() - interval '5 days';
select pg_temp.check('an approval from before the warning was live: still said', pg_temp.n(), '1');
select pg_temp.check('one function each, not two', (select to_jsonb(count(*)) from pg_proc where proname in ('admin_request_approve', 'papers_pass_set', 'review_proof_request')), '3');

-- The papers rule's own link: a pass closes it as 'Papers pass', and the tap behind it was a person's.
delete from public.admin_audit_logs; delete from public.borrower_statements; delete from public.proof_requests;
insert into public.proof_requests (user_id, submitted_at, items, files, status, created_by) values (pg_temp.u(), now() - interval '2 hours', '[{"id": "papers_history", "label": "GCash history"}]', '[{"item": "papers_history", "path": "c"}]', 'submitted', 'Papers rule');
select public.admin_request_approve(pg_temp.u(), 'paid in cash', now() - interval '1 hour');
select pg_temp.check('Approve with a pass closes the papers rule''s link as "Papers pass"', (select to_jsonb(reviewed_by) from public.proof_requests), '"Papers pass"');
select pg_temp.check('...and settles its line', pg_temp.lines(), '[]');
select pg_temp.check('...one row for one tap', (select jsonb_agg(action) from public.admin_audit_logs), '["request_approved"]');
update public.proof_requests set submitted_at = now() - interval '30 minutes';
select pg_temp.check('...not when it came after the warnings were read', pg_temp.n(), '1');
delete from public.admin_audit_logs;
update public.proof_requests set submitted_at = now() - interval '2 hours';
select pg_temp.check('...nor when the rule closed it by itself', pg_temp.n(), '1');

-- "Allow one loan" and "Looks good" send the time too.
delete from public.paper_passes; delete from public.proof_requests;
insert into public.borrower_statements (user_id, source_app, files, submitted_at, photo_check_tries) values (pg_temp.u(), 'maya', '[{"path": "u/statement-1.jpg", "mime": "image/jpeg"}]', now() - interval '30 minutes', 4);
select public.papers_pass_set(pg_temp.u(), 'paid in cash');
select pg_temp.check('"Allow one loan" without a time settles nothing', pg_temp.n(), '1');
select public.papers_pass_set(pg_temp.u(), 'paid in cash', now() - interval '1 hour');
select pg_temp.check('...nor what came after the warnings were read', pg_temp.n(), '1');
select public.papers_pass_set(pg_temp.u(), 'paid in cash', now() - interval '10 minutes');
select pg_temp.check('...what was on the screen is settled', pg_temp.lines(), '[]');
select pg_temp.check('...saved with who and why', (select jsonb_agg(distinct jsonb_build_array(actor_user_id, action, metadata->'reason')) from public.admin_audit_logs), '[["00000000-0000-0000-0000-000000000009", "papers_pass_given", "paid in cash"]]');
select public.papers_pass_set(pg_temp.u(), null);
select pg_temp.check('...taken back: said again', pg_temp.n(), '1');
delete from public.admin_audit_logs; delete from public.borrower_statements;
insert into public.proof_requests (id, user_id, submitted_at, items, files, status) values ('00000000-0000-0000-0000-0000000000e1', pg_temp.u(), now() - interval '30 minutes', '[{"id": "wallet", "label": "Maya history"}]', '[{"item": "wallet", "path": "b"}]', 'submitted');
insert into public.borrower_statements (user_id, source_app, files, submitted_at, photo_check_tries) values (pg_temp.u(), 'maya', '[{"path": "u/statement-1.jpg", "mime": "image/jpeg"}]', now() - interval '1 day', 4);
select public.review_proof_request('00000000-0000-0000-0000-0000000000e1', 'ok');
select pg_temp.check('"Looks good" without a time settles nothing', pg_temp.n(), '2');
select public.review_proof_request('00000000-0000-0000-0000-0000000000e1', 'ok', null, now() - interval '1 hour');
select pg_temp.check('...nor files that came after the warnings were read', pg_temp.n(), '2');
select public.review_proof_request('00000000-0000-0000-0000-0000000000e1', 'ok', null, now() - interval '10 minutes');
select pg_temp.check('...what was on the screen is settled, on this link only', (select jsonb_agg(x->'paper') from jsonb_array_elements(pg_temp.lines()) x), '["statement"]');
select public.review_proof_request('00000000-0000-0000-0000-0000000000e1', 'ask_again', 'one more photo');
select pg_temp.check('"Ask again" settles it until they answer, and writes no row', jsonb_build_array(pg_temp.n(), (select count(*) from public.admin_audit_logs)), '[1, 3]');
select pg_temp.check('who may call them', (select jsonb_agg(distinct r.r order by r.r) from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r(r)
  where p.proname in ('admin_request_approve', 'papers_pass_set', 'review_proof_request') and has_function_privilege(r.r, p.oid, 'execute')), '["authenticated", "service_role"]');
select pg_temp.check('the answer says when it was read', to_jsonb(jsonb_typeof(public.admin_paper_checks(array[pg_temp.u()])->'at')), '"string"');
select pg_temp.check('...and the rest is there as before', (select jsonb_agg(k order by k) from jsonb_object_keys(public.admin_paper_checks(array[pg_temp.u()])) k), '["at", "not_checked", "on", "people"]');
select case when ok then null else 'FAILED: ' || name || ' (' || detail || ')' end from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
\endif

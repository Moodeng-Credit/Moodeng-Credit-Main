-- Tests for 20261225216000_approve_card_not_checked.sql. supabase/tests/approve_card_not_checked.sh runs it.
-- Everyone here is made up. The statements hold the same files as src/test/paperCheckLines.test.ts, so SQL's counting and
-- photoGambling.bettingView's are checked against the same numbers.
\if :{?stand_ins}
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema app_private; create schema private;
create function private.current_user_is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = 'on' $$;
create function app_private.paper_checks_on() returns boolean language sql stable as $$ select true $$;
create function app_private.paper_check_list(p_user uuid) returns jsonb language sql stable as
  $$ select case when p_user = '00000000-0000-0000-0000-000000000001' then '[{"type": "payslip"}]'::jsonb else '[]'::jsonb end $$;
create table public.borrower_statements (id uuid primary key default gen_random_uuid(), user_id uuid, status text not null default 'complete', source_app text, files jsonb, bet_names text[],
  created_at timestamptz not null default now(), submitted_at timestamptz, photo_check_tries smallint not null default 0, photo_check_at timestamptz);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, status text, error text, doc_type text, flags jsonb,
  verdict text, decision text, decided_by text, file_hashes text[], read_retry_at timestamptz, files jsonb, checks jsonb, extracted jsonb,
  decided_at timestamptz, created_at timestamptz not null default now());
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, items jsonb, files jsonb, bet_find jsonb, submitted_at timestamptz,
  review text, reviewed_by text, reviewed_at timestamptz);
create table public.paper_passes (user_id uuid, given_by uuid, created_at timestamptz, cancelled_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid);
create table public.request_declines (loan_id uuid, approved_at timestamptz, approved_by uuid);
\endif
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got jsonb, p_want jsonb) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got::text, 'null') || ', want ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.photo(n int, p_extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('path', 'u/statement-' || n || '.jpg', 'mime', 'image/jpeg') || p_extra $$;
create function pg_temp.st(p_files jsonb, p_sent timestamptz default now(), p_tries int default 0, p_bets text[] default '{}', p_app text default 'maya') returns void language sql as $$
  delete from public.borrower_statements;
  insert into public.borrower_statements (user_id, source_app, files, bet_names, created_at, submitted_at, photo_check_tries) values (pg_temp.u(1), p_app, p_files, p_bets, p_sent, p_sent, p_tries) $$;
-- The lines without their dates and ids.
create function pg_temp.lines() returns jsonb language sql as
  $$ select coalesce(jsonb_agg(x - 'sent_at' - 'doc'), '[]') from jsonb_array_elements(app_private.paper_not_checked(pg_temp.u(1))) x $$;
create function pg_temp.doc(p jsonb, p_age interval default '1 day') returns void language sql as $$
  insert into public.income_documents (user_id, status, error, doc_type, flags, verdict, decision, decided_by, file_hashes, read_retry_at, files, checks, extracted, created_at)
  select pg_temp.u(1), coalesce(r.status, 'done'), r.error, r.doc_type, r.flags, coalesce(r.verdict, 'needs_review'), r.decision, r.decided_by, r.file_hashes, r.read_retry_at, r.files, r.checks, r.extracted, now() - p_age
    from jsonb_populate_record(null::public.income_documents, p) r $$;

do $t$
declare v_open jsonb := '[{"code": "low_pay", "detail": "x"}, {"code": "gambling_not_checked", "detail": "Please look."}]';
        v_line jsonb := '[{"paper": "income", "type": "gcash_history", "notes": [{"code": "gambling_not_checked", "detail": "Please look."}]}]';
begin
  -- 1) a money history: the numbers of paperCheckLines.test.ts
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1), pg_temp.photo(2), pg_temp.photo(3), pg_temp.photo(4), pg_temp.photo(5), pg_temp.photo(6), pg_temp.photo(7)));
  perform pg_temp.check('seven photos nobody read', pg_temp.lines(), '[{"paper": "statement", "app": "maya", "gambling_photos": 7, "gambling_unchecked": 7, "auto": true}]');
  update public.borrower_statements set status = 'open';
  perform pg_temp.check('...not sent yet: the late read leaves it alone', pg_temp.lines(), '[{"paper": "statement", "app": "maya", "gambling_photos": 7, "gambling_unchecked": 7, "auto": false, "unsent": true}]');
  update public.borrower_statements set status = 'complete', photo_check_tries = 4;
  perform pg_temp.check('...four tries used: nobody reads them by itself', pg_temp.lines()->0->'auto', 'false');
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1)), now() - interval '61 days');
  perform pg_temp.check('...older than 60 days: the same', pg_temp.lines()->0->'auto', 'false');
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1)), now() - interval '91 days');
  perform pg_temp.check('...older than 90 days: no line', pg_temp.lines(), '[]');
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1, '{"gambling": {"ok": true}}'), pg_temp.photo(2, '{"gambling": {"ok": true, "names": ["Lucky Spin"], "ai": ["Perya Go"]}}'), pg_temp.photo(3)), p_app => 'gcash');
  perform pg_temp.check('a late read found names', pg_temp.lines(),
    '[{"paper": "statement", "app": "gcash", "gambling_photos": 3, "gambling_unchecked": 1, "gambling_ai": ["Lucky Spin", "Perya Go"], "auto": true}]');
  update public.borrower_statements set bet_names = '{Lucky Spin,Perya Go}';
  perform pg_temp.check('...already known as betting: not said as "may be"', pg_temp.lines()->0->'gambling_ai', null);
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1, '{"gambling": {"ok": true}}'), pg_temp.photo(2, '{"gambling": {"ok": true}}')));
  perform pg_temp.check('every photo read: no line', pg_temp.lines(), '[]');
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1, '{"problem": "wrong_doc"}'), pg_temp.photo(2, '{"problem": "upload_failed"}'), pg_temp.photo(3, '{"problem": "unreadable"}'), pg_temp.photo(4)));
  perform pg_temp.check('files that are no photos of the history do not count', pg_temp.lines(), '[{"paper": "statement", "app": "maya", "gambling_photos": 1, "gambling_unchecked": 1, "auto": true}]');
  perform pg_temp.st('[{"path": "u/statement-1.pdf", "mime": "application/pdf"}]');
  perform pg_temp.check('a PDF read by its text has no mark: no line', pg_temp.lines(), '[]');
  perform pg_temp.st('[{"path": "u/statement-1.pdf", "mime": "application/pdf", "gambling": {"ok": false}}]');
  perform pg_temp.check('a scanned PDF that was not read: a person looks', pg_temp.lines(), '[{"paper": "statement", "app": "maya", "gambling_photos": 1, "gambling_unchecked": 1, "auto": false}]');
  perform pg_temp.st(null);
  perform pg_temp.check('no files', pg_temp.lines(), '[]');
  delete from public.borrower_statements;

  -- 2) a proof of income
  perform pg_temp.doc(jsonb_build_object('doc_type', 'gcash_history', 'flags', v_open, 'file_hashes', '{a,b}'));
  perform pg_temp.check('its photos were not read for betting', pg_temp.lines(), v_line);
  update public.income_documents set decision = 'approved', decided_by = 'auto (AI lend)';
  perform pg_temp.check('...approved by itself: still said', pg_temp.lines(), v_line);
  update public.income_documents set decided_by = 'Team member', decided_at = now() - interval '4 days';
  perform pg_temp.check('...approved by a person before this warning was live: still said', pg_temp.lines(), v_line);
  update public.income_documents set decided_at = now() - interval '1 day';
  perform pg_temp.check('...approved after it: they were told', pg_temp.lines(), '[]');
  update public.income_documents set decision = 'declined', decided_at = now() - interval '4 days';
  perform pg_temp.check('...turned down before it: does not count', pg_temp.lines(), '[]');
  update public.income_documents set decision = 'approved', verdict = 'resend';
  perform pg_temp.check('...approved before it and sent back: does not count', pg_temp.lines(), '[]');
  update public.income_documents set verdict = 'needs_review', doc_type = 'payslip';
  perform pg_temp.check('...a payslip approved before it stays settled', pg_temp.lines(), '[]');
  update public.income_documents set doc_type = 'gcash_history', flags = flags || '[{"code": "gambling_maybe", "detail": "May be betting: X"}]';
  perform pg_temp.check('...a find they decided on is not said again, the unread photos are', pg_temp.lines(), v_line);
  update public.income_documents set flags = v_open, decision = null, decided_by = null, decided_at = null, verdict = 'resend';
  perform pg_temp.check('...sent back: does not count', pg_temp.lines(), '[]');
  update public.income_documents set verdict = 'needs_review';
  perform pg_temp.doc('{"doc_type": "gcash_history", "flags": [], "file_hashes": "{b}"}', '1 hour');
  perform pg_temp.check('...one of its two files sent again and read: the other is still open', pg_temp.lines(), v_line);
  update public.income_documents set file_hashes = '{a,b,c}' where flags = '[]';
  perform pg_temp.check('...both sent again and read: the newer send counts', pg_temp.lines(), '[]');
  update public.income_documents set verdict = 'resend' where flags = '[]';
  perform pg_temp.check('...but that one was sent back: still open', pg_temp.lines(), v_line);
  update public.income_documents set verdict = 'needs_review', decision = 'declined', decided_by = 'Team member' where flags = '[]';
  perform pg_temp.check('...or turned down: still open', pg_temp.lines(), v_line);

  -- a find stays until a person decides on that paper, also on one saved as failed or sent back
  delete from public.income_documents;
  perform pg_temp.doc('{"status": "failed", "error": "garbled print", "doc_type": "gcash_history", "flags": [{"code": "gambling_maybe", "detail": "May be betting: X"}]}');
  perform pg_temp.check('a garbled history that may show betting', pg_temp.lines()->0->'notes'->0->'code', '"gambling_maybe"');
  update public.income_documents set verdict = 'resend', file_hashes = '{a}';
  perform pg_temp.doc('{"doc_type": "payslip", "flags": [], "file_hashes": "{a}"}', '1 hour');
  perform pg_temp.check('...sent back and sent again: still said', pg_temp.lines()->0->'notes'->0->'code', '"gambling_maybe"');
  update public.income_documents set decision = 'declined', decided_by = 'Team member' where status = 'failed';
  perform pg_temp.check('...a person decided on it', pg_temp.lines(), '[]');

  -- a history read before the photo check existed (photosLeftUnchecked)
  delete from public.income_documents;
  perform pg_temp.doc('{"doc_type": "bank_statement", "flags": [], "files": [{"path": "u/a.JPG"}], "checks": [{"key": "gambling", "status": "pass"}]}', '50 days');
  perform pg_temp.check('an old history with photos and no flag', pg_temp.lines(), '[{"paper": "income", "type": "bank_statement", "notes": [{"code": "gambling_not_checked", "detail": "Nobody has checked these photos for betting. Please look at them yourself."}]}]');
  update public.income_documents set decision = 'approved', decided_by = 'Team member', decided_at = now() - interval '4 days';
  perform pg_temp.check('...approved before this warning was live: still said', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.income_documents set decided_at = now() - interval '1 day';
  perform pg_temp.check('...approved after it', pg_temp.lines(), '[]');
  update public.income_documents set decision = null, decided_by = null, decided_at = null;
  update public.income_documents set checks = '[{"key": "gambling", "status": "pass", "photos": "checked"}]';
  perform pg_temp.check('...its photos were read', pg_temp.lines(), '[]');
  update public.income_documents set checks = null, files = '[{"path": "u/a.pdf", "mime": "application/pdf"}]';
  perform pg_temp.check('...a PDF, read by its text', pg_temp.lines(), '[]');
  update public.income_documents set files = '[{"path": "u/a", "mime": "image/png"}]', doc_type = 'payslip';
  perform pg_temp.check('...a payslip has no betting to look for', pg_temp.lines(), '[]');
  update public.income_documents set extracted = '{"transactions": [{"a": 1}]}';
  perform pg_temp.check('...with rows of a history on it', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.income_documents set flags = '[{"code": "gambling", "detail": "x"}]';
  perform pg_temp.check('...betting was found: other rules speak', pg_temp.lines(), '[]');

  -- 3) not read at all
  delete from public.income_documents;
  perform pg_temp.doc('{"status": "failed", "error": "read failed: 429"}');
  perform pg_temp.check('our AI could not read it', pg_temp.lines(), '[{"paper": "income", "unread": true, "auto": false}]');
  update public.income_documents set read_retry_at = now();
  perform pg_temp.check('...it is tried again', pg_temp.lines()->0->'auto', 'true');
  update public.income_documents set decision = 'approved', decided_by = 'Team member';
  perform pg_temp.check('...a person decided', pg_temp.lines(), '[]');
  update public.income_documents set decision = null, error = 'no files';
  perform pg_temp.check('not our failure', pg_temp.lines(), '[]');
  update public.income_documents set error = 'download failed';
  perform pg_temp.doc('{"doc_type": "payslip", "flags": []}', '1 hour');
  perform pg_temp.check('a newer, other paper was read: this one is still not read', pg_temp.lines()->0->'unread', 'true');
  update public.income_documents set file_hashes = '{a}';
  perform pg_temp.check('...the same file was read: no line', pg_temp.lines(), '[]');

  -- 4) a history on a proof link
  delete from public.income_documents;
  insert into public.proof_requests (user_id, submitted_at, items, files) values (pg_temp.u(1), now() - interval '2 days',
    '[{"id": "wallet", "label": "GCash or Maya history"}, {"id": "x1", "label": "Your GCash GScore"}, {"id": "bet_business", "label": "Transactions"}]',
    '[{"item": "wallet", "path": "a"}, {"item": "wallet", "path": "b"}, {"item": "x1", "path": "c"}, {"item": "bet_business", "path": "d"}]');
  perform pg_temp.check('nobody read it for betting', pg_temp.lines(), '[{"paper": "link", "asked": "GCash or Maya history", "history_files": 2}]');
  update public.proof_requests set bet_find = jsonb_build_object('at', now() - interval '3 days', 'counts', false, 'names', '[]'::jsonb);
  perform pg_temp.check('...only the send before it was read', pg_temp.lines()->0->'history_files', '2');
  update public.proof_requests set bet_find = bet_find || jsonb_build_object('at', now() - interval '1 day');
  perform pg_temp.check('...read, nothing on it', pg_temp.lines(), '[]');
  update public.proof_requests set bet_find = bet_find || '{"unread": "a file is too big", "maybe": ["Perya Go"], "names": [{"name": "Lucky Spin", "count": 2}]}';
  perform pg_temp.check('...in part, with names to look at', pg_temp.lines(), '[{"paper": "link", "asked": "GCash or Maya history", "part": "a file is too big", "gambling_ai": ["Lucky Spin", "Perya Go"]}]');
  update public.proof_requests set review = 'ok', reviewed_by = 'Papers rule', reviewed_at = now();
  perform pg_temp.check('...passed by a rule: nobody looked', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.proof_requests set reviewed_by = 'Team member';
  perform pg_temp.check('...a person looked', pg_temp.lines(), '[]');
  update public.proof_requests set submitted_at = now() - interval '6 days', bet_find = bet_find || jsonb_build_object('at', now() - interval '5 days'), reviewed_at = now() - interval '4 days';
  perform pg_temp.check('..."Looks good" from before this warning was live: still said', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.proof_requests set reviewed_at = now();
  update public.proof_requests set submitted_at = now() + interval '1 minute';
  perform pg_temp.check('...and it was sent again after that', pg_temp.lines()->0->'history_files', '2');
  delete from public.proof_requests;

  -- 5) a statement line ends with a person's approval after it was sent, after the last late read, and after this
  --    warning was live (3 days ago here)
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1)), now() - interval '5 days', 4);
  insert into public.paper_passes values (pg_temp.u(1), pg_temp.u(9), now() - interval '6 days', null);
  perform pg_temp.check('approved before it was sent: still said', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.paper_passes set created_at = now() - interval '4 days';
  perform pg_temp.check('approved after it was sent, before this warning was live: still said', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.paper_passes set created_at = now() - interval '1 day';
  perform pg_temp.check('approved with this warning on the screen', pg_temp.lines(), '[]');
  update public.borrower_statements set photo_check_at = now() - interval '1 day 2 minutes';
  perform pg_temp.check('...a late read was still saving: said again', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.borrower_statements set photo_check_at = now() - interval '2 days', status = 'open';
  perform pg_temp.check('...not sent yet, photos can be added: said', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.borrower_statements set status = 'partial';
  update public.paper_passes set cancelled_at = now() - interval '1 hour';
  perform pg_temp.check('...the approval was taken back', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.paper_passes set cancelled_at = null, given_by = null;
  perform pg_temp.check('...a pass no person gave', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  insert into public.proof_requests (user_id, submitted_at, items, files, review, reviewed_by, reviewed_at) values (pg_temp.u(1), now() - interval '2 days',
    '[{"id": "visa", "label": "Your work visa"}]', '[{"item": "visa", "path": "a"}]', 'ok', 'Team member', now());
  perform pg_temp.check('..."Looks good" on their visa link says nothing about it', pg_temp.lines()->0->'paper', '"statement"');
  delete from public.proof_requests;
  insert into public.loans (borrower_user_id) values (pg_temp.u(1));
  insert into public.request_declines select id, now() - interval '4 days', pg_temp.u(9) from public.loans;
  perform pg_temp.check('...a held request approved before this warning was live', to_jsonb(jsonb_array_length(pg_temp.lines())), '1');
  update public.request_declines set approved_at = now() - interval '1 day';
  perform pg_temp.check('...a held request a person approved', pg_temp.lines(), '[]');

  -- 6) what the page asks for
  delete from public.income_documents;
  perform pg_temp.st(jsonb_build_array(pg_temp.photo(1)));
  perform set_config('test.admin', 'on', true);
  perform pg_temp.check('"on" and "people" as before', public.admin_paper_checks(array[pg_temp.u(1), pg_temp.u(2)]) - 'not_checked',
    jsonb_build_object('on', true, 'people', jsonb_build_object(pg_temp.u(1), '[{"type": "payslip"}]'::jsonb)));
  perform pg_temp.check('only people with something open', (select jsonb_agg(k) from jsonb_object_keys(public.admin_paper_checks(array[pg_temp.u(1), pg_temp.u(2)])->'not_checked') k), jsonb_build_array(pg_temp.u(1)));
  perform pg_temp.check('nobody asked about', public.admin_paper_checks(null), '{"on": true, "people": {}, "not_checked": {}}');
  perform set_config('test.admin', 'off', true);
  begin
    perform public.admin_paper_checks(array[pg_temp.u(1)]);
    perform pg_temp.check('not an admin', '"answered"', '"refused"');
  exception when insufficient_privilege then perform pg_temp.check('not an admin', '"refused"', '"refused"');
  end;
  perform pg_temp.check('the borrower cannot call the part behind it', to_jsonb(has_function_privilege('authenticated', 'app_private.paper_not_checked(uuid)', 'execute')), 'false');
end $t$;

select 'FAIL ' || name || ': ' || detail from results where not ok;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
\endif

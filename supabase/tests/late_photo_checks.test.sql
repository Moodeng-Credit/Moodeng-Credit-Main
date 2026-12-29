-- Tests for 20261225220000_late_photo_checks.sql. supabase/tests/late_photo_checks.sh runs it. Everyone here is made up.
\if :{?stand_ins}
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private;
-- As on live: what is made in public is open to everyone until it is closed.
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create table public.users (id uuid primary key, loan_access_status text, blocked_for_good_at timestamptz);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, status text, doc_type text, flags jsonb, verdict text,
  decision text, decided_by text, decided_at timestamptz, file_hashes text[], read_retry_at timestamptz, files jsonb, checks jsonb, extracted jsonb, created_at timestamptz not null default now());
create table public.proof_requests (id uuid primary key default gen_random_uuid(), token text, user_id uuid, items jsonb, files jsonb, bet_find jsonb, status text,
  submitted_at timestamptz, created_at timestamptz not null default now(), review text, reviewed_by text, reviewed_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, funded_at timestamptz, created_at timestamptz not null default now());
create table public.loan_request_drafts (user_id uuid primary key, sent_at timestamptz, updated_at timestamptz);
-- Stand-ins for the two functions 20261227150000 changes: only the pieces it looks for. What they say is tested in betting_counted_again.sh.
create function app_private.paper_not_checked(p uuid) returns jsonb language plpgsql as $$ begin /* then nullif(coalesce(l.found -> 'names', '[]'::jsonb) || coalesce(l.found -> 'ai', '[]'::jsonb), '[]'::jsonb) end as names */ /* select 'gambling_maybe', 'May be betting, please look: ' || (select string_agg(n.name, ', ') from jsonb_array_elements_text(l.names) n(name)) || '.', 1000
         where l.names is not null */ return null; end $$;
create function app_private.open_issues(p uuid, l boolean) returns jsonb language plpgsql as $$ begin /* from app_private.betting_finds(p_user, v_since) x left join */ return null; end $$;
\endif
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got jsonb, p_want jsonb) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got::text, 'null') || ', want ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.pic(n int) returns jsonb language sql as $$ select jsonb_build_object('path', pg_temp.u(1) || '/p' || n || '.jpg', 'mime', 'image/jpeg', 'name', 'p.jpg') $$;
create function pg_temp.doc(p jsonb default '{}', p_age interval default '1 day') returns uuid language sql as $$
  insert into public.income_documents (user_id, status, doc_type, flags, verdict, decision, decided_by, file_hashes, read_retry_at, files, checks, extracted, created_at)
  select coalesce(r.user_id, pg_temp.u(1)), coalesce(r.status, 'done'), coalesce(r.doc_type, 'gcash_history'), r.flags, coalesce(r.verdict, 'needs_review'), r.decision, r.decided_by, r.file_hashes,
         r.read_retry_at, coalesce(r.files, jsonb_build_array(pg_temp.pic(1), pg_temp.pic(2))), r.checks, r.extracted, now() - p_age
    from jsonb_populate_record(null::public.income_documents, p) r returning id $$;
create function pg_temp.link(p jsonb default '{}') returns uuid language sql as $$
  insert into public.proof_requests (token, user_id, items, files, bet_find, status, submitted_at, created_at, review, reviewed_by, reviewed_at)
  select 'tok', pg_temp.u(1), coalesce(r.items, '[{"id": "wallet", "label": "Your GCash history"}, {"id": "p1", "label": "A photo of your shop"}, {"id": "bet_business", "label": "GCash history of who paid you"}]'),
         coalesce(r.files, '[{"item": "wallet", "path": "tok/wallet/1.jpg", "mime": "image/jpeg"}, {"item": "p1", "path": "tok/p1/2.jpg", "mime": "image/jpeg"}, {"item": "bet_business", "path": "tok/bet_business/3.jpg", "mime": "image/jpeg"}]'),
         r.bet_find, coalesce(r.status, 'submitted'), case when p ? 'submitted_at' then r.submitted_at else now() - interval '2 days' end, now() - interval '3 days', r.review, r.reviewed_by, r.reviewed_at
    from jsonb_populate_record(null::public.proof_requests, p) r returning id $$;
create function pg_temp.one(p_id uuid, variadic p_keys text[]) returns jsonb language sql as $$
  select (select jsonb_object_agg(k, to_jsonb(x) -> k) from unnest(p_keys) k) from app_private.late_photo_papers() x where x.paper_id = p_id $$;
create function pg_temp.queued(p_id uuid) returns jsonb language sql as $$ select to_jsonb(public.late_photo_papers() @> jsonb_build_array(jsonb_build_object('paper_id', p_id))) $$;
create function pg_temp.read(p_paper text, p_id uuid, p_marks jsonb, p_tries int default 1) returns void language sql as $$
  select public.late_photo_claim(p_paper, p_id, pg_temp.u(1), (select tried_at from app_private.late_photo_checks where paper = p_paper and paper_id = p_id), p_tries);
  select public.late_photo_marks(p_paper, p_id, p_marks);
  select public.late_photo_done(p_paper, p_id, (select tried_at from app_private.late_photo_checks where paper = p_paper and paper_id = p_id), false); $$;

insert into public.users (id) select pg_temp.u(n) from generate_series(1, 5) n;
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(2);
update public.users set blocked_for_good_at = now() where id = pg_temp.u(3);

do $t$
declare d uuid; e uuid; l uuid; s timestamptz; s2 timestamptz; v_before jsonb;
        ok1 jsonb := jsonb_build_object(pg_temp.u(1) || '/p1.jpg', '{"ok": true}'::jsonb);
        ok2 jsonb := jsonb_build_object(pg_temp.u(1) || '/p2.jpg', '{"ok": true}'::jsonb);
begin
  -- 1) which proofs of income
  d := pg_temp.doc();
  perform pg_temp.check('a history whose photos nobody read', pg_temp.one(d, 'paper', 'kind', 'open', 'clean', 'skip', 'auto', 'tries', 'waiting', 'found', 'told'),
    '{"paper": "income", "kind": "gcash_history", "open": 2, "clean": false, "skip": null, "auto": true, "tries": 0, "waiting": false, "found": null, "told": false}');
  perform pg_temp.check('...is in the queue', pg_temp.queued(d), 'true');
  d := pg_temp.doc('{"checks": [{"key": "gambling", "status": "pass", "photos": "checked"}]}');
  perform pg_temp.check('photos our own check read: nothing to do', pg_temp.one(d, 'open'), null);
  d := pg_temp.doc('{"checks": [{"key": "gambling", "photos": "not_checked"}], "flags": [{"code": "gambling_not_checked", "detail": "Please look."}]}');
  perform pg_temp.check('a check that failed', pg_temp.one(d, 'open', 'auto'), '{"open": 2, "auto": true}');
  d := pg_temp.doc('{"flags": [{"code": "gambling", "detail": "Lucky Reels 4"}]}');
  perform pg_temp.check('betting found in the rows, photos not read: it can be a part of it', pg_temp.one(d, 'open', 'auto'), '{"open": 2, "auto": true}');
  d := pg_temp.doc('{"flags": [{"code": "gambling", "detail": "Lucky Reels 4"}], "checks": [{"key": "gambling", "photos": "checked"}]}');
  perform pg_temp.check('...the photos were read too: nothing to do', pg_temp.one(d, 'open'), null);
  d := pg_temp.doc('{"doc_type": "payslip"}');
  perform pg_temp.check('a payslip is no money history', pg_temp.one(d, 'open'), null);
  d := pg_temp.doc('{"doc_type": "remittance", "extracted": {"transactions": [{"a": 1}]}}');
  perform pg_temp.check('...a paper with rows on it is', pg_temp.one(d, 'open'), '{"open": 2}');
  d := pg_temp.doc('{"files": [{"path": "x.pdf", "mime": "application/pdf"}]}');
  perform pg_temp.check('a PDF has no photo', pg_temp.one(d, 'open'), null);
  d := pg_temp.doc('{"files": [{"path": "a/b.PNG", "mime": ""}]}');
  perform pg_temp.check('a picture known by its name only', pg_temp.one(d, 'open', 'photos'), '{"open": 1, "photos": [{"path": "a/b.PNG", "mime": "image/jpeg"}]}');

  -- 2) left alone
  perform pg_temp.check('declined', pg_temp.one(pg_temp.doc('{"decision": "declined", "decided_by": "Team"}'), 'skip', 'auto'), '{"skip": "turned down", "auto": false}');
  perform pg_temp.check('turned down by the betting rule, the account is open: read', pg_temp.one(pg_temp.doc('{"decision": "declined", "decided_by": "auto (gambling)"}'), 'skip', 'auto'), '{"skip": null, "auto": true}');
  perform pg_temp.check('...and the account is closed', pg_temp.one(pg_temp.doc(jsonb_build_object('decision', 'declined', 'decided_by', 'auto (gambling)', 'user_id', pg_temp.u(2))), 'skip', 'auto'), '{"skip": "account closed", "auto": false}');
  perform pg_temp.check('sent back', pg_temp.one(pg_temp.doc('{"verdict": "resend"}'), 'skip', 'auto'), '{"skip": "sent back", "auto": false}');
  perform pg_temp.check('still being read', pg_temp.one(pg_temp.doc('{"status": "pending"}'), 'skip'), '{"skip": "our reader still has it"}');
  perform pg_temp.check('waits for another read of the whole paper', pg_temp.one(pg_temp.doc(jsonb_build_object('read_retry_at', now())), 'skip'), '{"skip": "our reader still has it"}');
  perform pg_temp.check('61 days old', pg_temp.one(pg_temp.doc('{}', '61 days'), 'skip', 'auto'), '{"skip": "too old", "auto": false}');
  perform pg_temp.check('91 days old: not even listed', pg_temp.one(pg_temp.doc('{}', '91 days'), 'skip'), null);
  perform pg_temp.check('a closed account', pg_temp.one(pg_temp.doc(jsonb_build_object('user_id', pg_temp.u(2))), 'skip', 'auto'), '{"skip": "account closed", "auto": false}');
  d := pg_temp.doc(jsonb_build_object('user_id', pg_temp.u(3)));
  perform pg_temp.check('...blocked for good', pg_temp.one(d, 'skip', 'auto'), '{"skip": "account closed", "auto": false}');
  perform pg_temp.check('...is not in the queue', pg_temp.queued(d), 'false');
  perform pg_temp.check('approved is read all the same', pg_temp.one(pg_temp.doc('{"decision": "approved", "decided_by": "Team"}'), 'skip', 'auto'), '{"skip": null, "auto": true}');
  d := pg_temp.doc('{"file_hashes": ["h1", "h2"]}');
  e := pg_temp.doc('{"file_hashes": ["h1", "h2", "h3"]}', '1 hour');
  perform pg_temp.check('sent again in a newer paper: only the newer one is read', jsonb_build_array(pg_temp.one(d, 'skip'), pg_temp.one(e, 'skip')), '[{"skip": "sent again"}, {"skip": null}]');

  -- 3) proof links
  l := pg_temp.link();
  perform pg_temp.check('a link nobody read: its history photo only', pg_temp.one(l, 'paper', 'kind', 'open', 'folder', 'photos', 'skip', 'auto'),
    '{"paper": "link", "kind": "Your GCash history", "open": 1, "folder": "tok", "photos": [{"path": "tok/wallet/1.jpg", "mime": "image/jpeg"}], "skip": null, "auto": true}');
  perform pg_temp.check('a link that was read', pg_temp.one(pg_temp.link(jsonb_build_object('bet_find', jsonb_build_object('at', now(), 'names', '[]'::jsonb))), 'open'), null);
  perform pg_temp.check('a link read in part', pg_temp.one(pg_temp.link(jsonb_build_object('bet_find', jsonb_build_object('at', now(), 'unread', 'a file could not be read line by line'))), 'open'), '{"open": 1}');
  perform pg_temp.check('...sent again after it was read', pg_temp.one(pg_temp.link(jsonb_build_object('bet_find', jsonb_build_object('at', now() - interval '5 days'))), 'open'), '{"open": 1}');
  perform pg_temp.check('...sent again after a find the team was told about', pg_temp.one(pg_temp.link(jsonb_build_object('bet_find', jsonb_build_object('at', now() - interval '6 days', 'told_at', now() - interval '5 days'))), 'open'), '{"open": 1}');
  perform pg_temp.check('...the team was told after that send, but the read may have begun before it', pg_temp.one(pg_temp.link(jsonb_build_object('bet_find', jsonb_build_object('at', now() - interval '6 days', 'told_at', now()))), 'open'), '{"open": 1}');
  perform pg_temp.check('...or it was read after that send', pg_temp.one(pg_temp.link(jsonb_build_object('bet_find', jsonb_build_object('at', now() - interval '6 days', 'told_at', now() - interval '5 days', 'read_at', now()))), 'open'), null);
  perform pg_temp.check('not sent yet', pg_temp.one(pg_temp.link('{"submitted_at": null, "status": "open"}'), 'skip', 'auto'), '{"skip": "not sent yet", "auto": false}');
  perform pg_temp.check('a person sent it back', pg_temp.one(pg_temp.link(jsonb_build_object('review', 'ask_again', 'reviewed_by', 'Team', 'reviewed_at', now())), 'skip', 'auto'), '{"skip": "sent back", "auto": false}');
  perform pg_temp.check('...and they sent it again', pg_temp.one(pg_temp.link(jsonb_build_object('review', 'ask_again', 'reviewed_at', now() - interval '3 days')), 'skip', 'auto'), '{"skip": null, "auto": true}');
  perform pg_temp.check('a GScore screen is no history', pg_temp.one(pg_temp.link('{"items": [{"id": "wallet2", "label": "Your GCash GScore"}], "files": [{"item": "wallet2", "path": "tok/1.jpg", "mime": "image/jpeg"}]}'), 'open'), null);

  -- 4) a request or a loan form open
  insert into public.users (id) values (pg_temp.u(6)), (pg_temp.u(7)), (pg_temp.u(8));
  insert into public.loans (borrower_user_id, loan_status, funded_at) values (pg_temp.u(6), 'Requested', null), (pg_temp.u(8), 'Lent', now());
  insert into public.loan_request_drafts (user_id, updated_at) values (pg_temp.u(7), now() - interval '1 day'), (pg_temp.u(8), now() - interval '1 day');
  perform pg_temp.check('a request, a form, and a form a loan came after', (select jsonb_agg(pg_temp.one(pg_temp.doc(jsonb_build_object('user_id', pg_temp.u(n))), 'waiting') -> 'waiting' order by n) from generate_series(6, 8) n), '[true, true, false]');

  -- 5) one run at a time, tries, marks
  d := pg_temp.doc();
  s := public.late_photo_claim('income', d, pg_temp.u(1), null, 1);
  perform pg_temp.check('the first run has it, the second leaves', jsonb_build_array(s is not null, public.late_photo_claim('income', d, pg_temp.u(1), null, 1) is null), '[true, true]');
  perform pg_temp.check('...also one that saw the first run start', to_jsonb(public.late_photo_claim('income', d, pg_temp.u(1), s, 2) is null), 'true');
  perform pg_temp.check('the try is counted before the read', pg_temp.one(d, 'tries'), '{"tries": 1}');
  perform pg_temp.check('one mark is written', to_jsonb(public.late_photo_marks('income', d, ok1)), '1');
  perform pg_temp.check('...a run that is killed here keeps it', pg_temp.one(d, 'open', 'clean'), '{"open": 1, "clean": false}');
  perform pg_temp.check('a photo that was read is never changed', to_jsonb(public.late_photo_marks('income', d, jsonb_build_object(pg_temp.u(1) || '/p1.jpg', '{"ok": false}'::jsonb))), '0');
  perform pg_temp.check('what is no mark is not written', to_jsonb(public.late_photo_marks('income', d, '{"x": {"ok": "yes"}, "y": 1}')), '0');
  perform pg_temp.check('a photo that could not be read is still open', jsonb_build_array(public.late_photo_marks('income', d, jsonb_build_object(pg_temp.u(1) || '/p2.jpg', '{"ok": false}'::jsonb)), pg_temp.one(d, 'open', 'clean', 'auto')),
    '[1, {"open": 1, "clean": false, "auto": true}]');
  perform pg_temp.check('only the run that has it ends it', to_jsonb(public.late_photo_done('income', d, s - interval '1 second', true)), null);
  perform pg_temp.check('our AI was down: the try is given back', jsonb_build_array(public.late_photo_done('income', d, s, true), pg_temp.one(d, 'tries')), '[true, {"tries": 0}]');
  s2 := public.late_photo_claim('income', d, pg_temp.u(1), s, 1);
  perform pg_temp.check('free again: the next run gets it', to_jsonb(s2 is not null), 'true');
  update app_private.late_photo_checks set busy_until = now() - interval '1 second', tries = 4 where paper_id = d;
  perform pg_temp.check('a run that was killed blocks nobody for long', to_jsonb(public.late_photo_claim('income', d, pg_temp.u(1), s2, 4) is not null), 'true');
  perform pg_temp.check('four tries used: a person looks', jsonb_build_array(pg_temp.one(d, 'auto', 'open'), pg_temp.queued(d)), '[{"auto": false, "open": 1}, false]');
  perform public.late_photo_marks('income', d, ok2);
  perform pg_temp.check('every photo read, nothing found: clean', pg_temp.one(d, 'open', 'clean', 'found', 'auto'), '{"open": 0, "clean": true, "found": null, "auto": false}');

  -- 6) a find
  d := pg_temp.doc('{"flags": [{"code": "gambling_maybe", "detail": "May be betting, not on our list: Perya Go. Please look."}]}');
  perform pg_temp.read('income', d, ok1 || jsonb_build_object(pg_temp.u(1) || '/p2.jpg', '{"ok": true, "names": ["Lucky Reels"], "ai": ["Perya Go", "Spin Hall"]}'::jsonb));
  perform pg_temp.check('a find: only what the paper did not say before', pg_temp.one(d, 'clean', 'found', 'told'), '{"clean": true, "found": {"names": ["Lucky Reels"], "ai": ["Spin Hall"]}, "told": false}');
  perform pg_temp.check('...waits to be told', pg_temp.queued(d), 'true');
  perform pg_temp.check('one caller may post it', jsonb_build_array(public.late_photo_told('income', d, true, '{Lucky Reels,Spin Hall}'), public.late_photo_told('income', d, true, '{Lucky Reels,Spin Hall}')), '[true, null]');
  perform pg_temp.check('...then it is out of the queue and still found', jsonb_build_array(pg_temp.queued(d), pg_temp.one(d, 'told', 'found') -> 'told', pg_temp.one(d, 'found') -> 'found' -> 'names'), '[false, true, ["Lucky Reels"]]');
  perform public.late_photo_told('income', d, false, '{Lucky Reels,Spin Hall}');
  perform pg_temp.check('the post did not go out: put back', pg_temp.queued(d), 'true');
  l := pg_temp.link('{"files": [{"item": "wallet", "path": "tok/1.jpg", "mime": "image/jpeg"}, {"item": "wallet", "path": "tok/2.pdf", "mime": "application/pdf"}]}');
  perform pg_temp.read('link', l, '{"tok/1.jpg": {"ok": true}}');
  perform pg_temp.check('a PDF nobody read is left: not clean', pg_temp.one(l, 'open', 'others', 'clean'), '{"open": 0, "others": 1, "clean": false}');
  update public.proof_requests set submitted_at = now(), files = files || '[{"item": "wallet", "path": "tok/9.jpg", "mime": "image/jpeg"}]' where id = l;
  update app_private.late_photo_checks set tried_at = now() - interval '1 day', tries = 4 where paper_id = l;
  perform pg_temp.check('sent again with a new photo: tries start over', pg_temp.one(l, 'open', 'tries', 'auto'), '{"open": 1, "tries": 0, "auto": true}');

  l := pg_temp.link('{"files": [{"item": "wallet", "path": "tok/1.jpg", "mime": "image/jpeg"}]}');
  perform pg_temp.read('link', l, '{"tok/1.jpg": {"ok": true, "names": ["Lucky Reels"]}}');
  perform public.late_photo_told('link', l, true, '{Lucky Reels}');
  update public.proof_requests set submitted_at = now() + interval '1 minute', files = files || '[{"item": "wallet", "path": "tok/2.pdf", "mime": "application/pdf"}]' where id = l;
  perform pg_temp.check('told, then sent again with only a PDF: found, told, and no place in the sweep', jsonb_build_array(pg_temp.one(l, 'told', 'open', 'found'), pg_temp.queued(l)), '[{"told": true, "open": 0, "found": {"names": ["Lucky Reels"]}}, false]');
  update public.proof_requests set files = files || '[{"item": "wallet", "path": "tok/3.jpg", "mime": "image/jpeg"}]' where id = l;
  perform pg_temp.read('link', l, '{"tok/3.jpg": {"ok": true, "names": ["Spin Hall"]}}');
  perform pg_temp.check('...a new photo with a new name: that one is still to be told', pg_temp.one(l, 'told', 'told_names'), '{"told": false, "told_names": ["Lucky Reels"]}');
  d := pg_temp.doc(jsonb_build_object('files', jsonb_build_array(pg_temp.pic(1), '{"path": "a/x.pdf", "mime": "application/pdf"}'::jsonb)), '30 days');
  perform pg_temp.read('income', d, ok1);
  perform pg_temp.check('an old paper with a PDF next to the photo: read, and not clean', pg_temp.one(d, 'open', 'others', 'clean'), '{"open": 0, "others": 1, "clean": false}');

  -- 6b) the amount: news from 500 pesos more than the paper says, told once, and again only when it is 500 more than that
  d := pg_temp.doc('{"flags": [{"code": "gambling", "detail": "1 line (Lucky Reels 8). PHP 1,200 out."}]}');
  perform pg_temp.read('income', d, ok1 || jsonb_build_object(pg_temp.u(1) || '/p2.jpg', '{"ok": true, "names": ["Lucky Reels"], "bets": [{"n": "Lucky Reels", "a": 9000}]}'::jsonb));
  perform pg_temp.check('the betting rows stay on the mark', pg_temp.one(d, 'photos') -> 'photos' -> 1 -> 'gambling' -> 'bets', '[{"a": 9000, "n": "Lucky Reels"}]');
  perform public.late_photo_told('income', d, true, '{Lucky Reels}');
  perform pg_temp.check('what the paper says', pg_temp.one(d, 'counted', 'bet', 'bet_news', 'auto'), '{"counted": 1200, "bet": null, "bet_news": false, "auto": false}');
  perform pg_temp.check('no amount is no amount', to_jsonb(public.late_photo_bet('income', d, '{"open": 2}')), null);
  perform public.late_photo_bet('income', d, '{"php": 1650, "open": 0, "names": ["Lucky Reels"]}');
  perform pg_temp.check('450 more is no news', pg_temp.one(d, 'bet', 'bet_news', 'auto'), '{"bet": null, "bet_news": false, "auto": false}');
  perform public.late_photo_bet('income', d, '{"php": 9000, "open": 0, "names": ["Lucky Reels"]}');
  perform pg_temp.check('much more is, also after the names were told', jsonb_build_array(pg_temp.one(d, 'bet_news', 'found', 'open'), pg_temp.queued(d)), '[{"bet_news": true, "found": null, "open": 0}, true]');
  perform pg_temp.check('one caller may post it', jsonb_build_array(public.late_photo_told('income', d, true, '{}', 9000), public.late_photo_told('income', d, true, '{}', 9000), public.late_photo_told('income', d, true, '{Lucky Reels}')), '[true, null, null]');
  perform pg_temp.check('...then it is out of the queue, and the amount stays', jsonb_build_array(pg_temp.queued(d), pg_temp.one(d, 'bet') -> 'bet' -> 'php'), '[false, 9000]');
  perform public.late_photo_told('income', d, false, '{}', 9000);
  perform pg_temp.check('the post did not go out: put back', pg_temp.queued(d), 'true');
  perform public.late_photo_told('income', d, true, '{}', 9000);
  perform public.late_photo_bet('income', d, '{"php": 9400, "open": 0, "names": ["Lucky Reels"]}');
  perform pg_temp.check('400 more than they were told: no second post', pg_temp.one(d, 'bet_news'), '{"bet_news": false}');
  perform pg_temp.check('a flag with the amount as a number', pg_temp.one(pg_temp.doc('{"flags": [{"code": "gambling", "detail": "PHP 5 out", "bet": {"php": 720.5, "open": 0}}]}'), 'counted'), '{"counted": 720.5}');

  -- 7) the paper itself never changes
  d := pg_temp.doc('{"decision": "approved", "decided_by": "Team"}');
  l := pg_temp.link(); insert into public.loans (borrower_user_id, loan_status) values (pg_temp.u(1), 'Requested');
  select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by x.id) from public.income_documents x), (select jsonb_agg(to_jsonb(x) order by x.id) from public.proof_requests x),
                           (select jsonb_agg(to_jsonb(x) order by x.id) from public.users x), (select jsonb_agg(to_jsonb(x) order by x.id) from public.loans x)) into v_before;
  perform pg_temp.read('income', d, jsonb_build_object(pg_temp.u(1) || '/p1.jpg', '{"ok": true, "names": ["Lucky Reels"]}'::jsonb));
  perform pg_temp.read('link', l, '{"tok/wallet/1.jpg": {"ok": true, "names": ["Lucky Reels"]}}');
  perform public.late_photo_told('income', d, true, '{Lucky Reels}'); perform public.late_photo_told('link', l, true, '{Lucky Reels}');
  perform pg_temp.check('a find changes no paper, no account and no loan', jsonb_build_array((select jsonb_agg(to_jsonb(x) order by x.id) from public.income_documents x), (select jsonb_agg(to_jsonb(x) order by x.id) from public.proof_requests x),
                           (select jsonb_agg(to_jsonb(x) order by x.id) from public.users x), (select jsonb_agg(to_jsonb(x) order by x.id) from public.loans x)), v_before);
end $t$;

-- 8) who may call what
select pg_temp.check('only the service role', jsonb_agg(f.p order by f.p), '["late_photo_bet service_role", "late_photo_claim service_role", "late_photo_done service_role", "late_photo_marks service_role", "late_photo_papers service_role", "late_photo_told service_role"]')
  from (select p.proname || ' ' || r.r as p from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r(r)
         where p.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and p.proname like 'late_photo%' and has_function_privilege(r.r, p.oid, 'execute')) f;
select pg_temp.check('nobody may touch the table itself', to_jsonb(bool_or(has_table_privilege(r.r, 'app_private.late_photo_checks', 'select,insert,update,delete'))), 'false') from unnest(array['anon', 'authenticated', 'service_role']) r(r);
select pg_temp.check('every function has an empty search path', to_jsonb(count(*)), '0') from pg_proc p where p.proname like 'late_photo%' and not coalesce(p.proconfig, '{}') @> array['search_path=""'];

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || detail end from results;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some tests failed'; end if; end $$;
\endif

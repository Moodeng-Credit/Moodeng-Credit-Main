-- Checks for 20261231110000_link_names_missing_days (run by link_names_missing_days.sh). Made-up people and papers only.
\if :{?stand_ins}
alter table public.users add column if not exists is_test boolean, add column if not exists loan_access_status text, add column if not exists blocked_for_good_at timestamptz;
alter table public.proof_requests add column if not exists app_asks int not null default 0, add column if not exists app_ask_skip int, add column if not exists submit_count int not null default 0;
create table if not exists public.telegram_bot_settings (key text primary key, value text);
create function app_private.web_pay_link_done(uuid, jsonb) returns boolean language sql stable as $$ select true $$;

create function public.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000d01'::uuid $$;
create function public.l() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000da1'::uuid $$;
create function public.d(n int) returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date - n $$;
create function public.ago(h numeric) returns timestamptz language sql stable as $$ select now() - make_interval(mins => (h * 60)::int) $$;
insert into public.users (id, market) values (public.u(), 'PH'), ('00000000-0000-4000-8000-000000000d02', 'PH');
create table public.res (phase text, story text, got jsonb, primary key (phase, story));

create function public.start(p_item text default 'papers_history', p_label text default 'One month') returns void language sql as $$
  delete from public.income_documents; delete from public.paper_sends; delete from public.document_scans where user_id = public.u();
  delete from public.proof_requests where user_id = public.u(); delete from public.rule where user_id = public.u();
  insert into public.rule values (public.u(), false, jsonb_build_array(jsonb_build_object('id', p_item, 'label', p_label, 'done', false)), null);
  insert into public.proof_requests (id, user_id, items, files, status, created_by, sent_at, created_at)
  values (public.l(), public.u(), jsonb_build_array(jsonb_build_object('id', p_item, 'kind', 'proof', 'label', p_label)), '[]', 'open', 'Sample', now() - interval '9 days', now() - interval '9 days') $$;
create function public.hist(a int, z int) returns jsonb language sql stable as $$ select jsonb_build_object('doc_type', 'gcash_history', 'period_start', public.d(a), 'period_end', public.d(z)) $$;
create function public.slip(a int, z int) returns jsonb language sql stable as $$
  select jsonb_build_object('doc_type', 'payslip', 'currency', 'PHP', 'slips', jsonb_build_array(jsonb_build_object('period_start', public.d(a), 'period_end', public.d(z), 'net_pay', 5000 + a, 'employer', 'Sample Trading'))) $$;
-- One send on the link, `p_h` hours ago: these files, and one read of `p_read` files a minute later (as copyProofFiles does it). No read = null.
create function public.send(p_files text[], p_h numeric, p_doc jsonb, p_read text[] default null, p_ok boolean default true) returns void language sql as $$
  update public.proof_requests q set files = q.files || (select jsonb_agg(jsonb_build_object('item', q.items -> 0 ->> 'id', 'path', p)) from unnest(p_files) p),
         status = 'submitted', submitted_at = public.ago(p_h), submit_count = submit_count + 1,
         ai_read = jsonb_build_object('at', now(), 'worry', 'none', 'marks', jsonb_build_array(jsonb_build_object('item', q.items -> 0 ->> 'id', 'mark', 'ok')))
   where q.id = public.l();
  insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type, created_at)
  select public.u(), 'proof_request', public.l()::text, coalesce(p_read, p_files), p_ok, p_doc, p_doc ->> 'doc_type', public.ago(p_h) + interval '1 second' where p_doc is not null $$;
create function public.again(p_h numeric, p_by text default 'Papers ask again') returns void language sql as $$
  update public.proof_requests set review = 'ask_again', reviewed_by = p_by, reviewed_at = public.ago(p_h), status = 'open', app_asks = app_asks + (p_by like 'Papers %')::int where id = public.l() $$;
-- What everybody sees now.
create function public.look(p_phase text, p_story text) returns void language plpgsql as $$
declare
  v_item text := (select items -> 0 ->> 'id' from public.proof_requests where id = public.l());
  s jsonb := app_private.paper_link_state(public.u(), v_item);
  n jsonb := (select x from jsonb_array_elements(app_private.still_needed(public.u()) -> 'papers') x where x ->> 'id' = v_item);
  m jsonb := app_private.link_mark(public.l());
begin
  insert into public.res values (p_phase, p_story, jsonb_build_object('link', concat_ws(' ', s ->> 'state', s ->> 'code', s ->> 'days'), 'mark', concat_ws(' ', m ->> 'mark', m ->> 'code'),
    'row', concat_ws(' ', n ->> 'state', n ->> 'code'), 'done', n -> 'done', 'missing', n -> 'missing', 'saw', n -> 'saw', 'wait', n -> 'wait',
    'asks', app_private.links_ask_missing(true) -> 'would' @> jsonb_build_array(jsonb_build_object('id', public.l()))));
end $$;
create function public.play(p text) returns void language plpgsql as $$
begin
  -- a link with two files; the app asks again; a third that still leaves days missing. The older files are not in the new read.
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 24)); perform public.send('{b.jpg}', 99, public.hist(23, 18));
  perform public.look(p, 'first send'); perform public.again(98); perform public.look(p, 'open');
  perform public.send('{c.jpg}', 2, public.hist(17, 10)); perform public.look(p, 'short');
  -- the app asks again, the last days come
  perform public.again(1.5); perform public.send('{d.jpg}', 1, public.hist(9, 0)); perform public.look(p, 'complete');
  -- as most re-sends are read: all files of the link in one read
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 24)); perform public.again(98); perform public.send('{c.jpg}', 2, public.hist(29, 10), '{a.jpg,c.jpg}'); perform public.look(p, 'one read');
  -- the new file has no read yet
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 18)); perform public.again(98); perform public.send('{c.jpg}', 0.017, null); perform public.look(p, 'just sent');
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 18)); perform public.again(98); perform public.send('{c.jpg}', 1, null); perform public.look(p, 'unread');
  -- one new file read, the other not
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 18)); perform public.again(98); perform public.send('{c.jpg,d.jpg}', 1, public.hist(17, 10), '{c.jpg}'); perform public.look(p, 'one unread');
  -- an older file nobody ever read
  perform public.start(); perform public.send('{a.jpg,b.jpg}', 100, public.hist(29, 24), '{b.jpg}'); perform public.again(98); perform public.send('{c.jpg}', 1, public.hist(17, 10)); perform public.look(p, 'older never read');
  -- a person asked again: what was before does not count
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 18)); perform public.again(98, 'Sample'); perform public.send('{c.jpg}', 2, public.hist(12, 0)); perform public.look(p, 'a person asked');
  -- a blurred photo, answered with a good one of the whole month, or of a part
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 0), null, false); perform public.again(98); perform public.send('{c.jpg}', 2, public.hist(29, 0)); perform public.look(p, 'blurred then whole');
  -- another paper
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 18)); perform public.again(98); perform public.send('{c.jpg}', 2, '{"doc_type": "payslip"}'); perform public.look(p, 'another paper');
  -- nothing new, only a word with it
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 18)); perform public.again(98);
  update public.proof_requests set status = 'submitted', submitted_at = public.ago(2), submit_count = 2 where id = public.l(); perform public.look(p, 'nothing new');
  -- three asks in 24 hours
  perform public.start(); update public.proof_requests set sent_at = public.ago(9), created_at = public.ago(20) where id = public.l();
  perform public.send('{a.jpg}', 19, public.hist(29, 24)); perform public.again(12);
  insert into public.proof_requests (id, user_id, items, status, created_by, sent_at, created_at) values ('00000000-0000-4000-8000-000000000da2', public.u(), '[{"id": "papers_history", "kind": "proof", "label": "One month"}]', 'open', 'Sample', public.ago(6), public.ago(6));
  perform public.send('{c.jpg}', 2, public.hist(17, 10)); perform public.look(p, 'asked three times');
  -- payslips: two halves on the link, the older one sent again or its other half
  perform public.start('papers_payslips', 'Payslips for the whole month'); perform public.send('{a.jpg}', 100, public.slip(19, 5)); perform public.again(98); perform public.send('{c.jpg}', 2, public.slip(19, 5)); perform public.look(p, 'same half');
  perform public.start('papers_payslips', 'Payslips for the whole month'); perform public.send('{a.jpg}', 100, public.slip(19, 5)); perform public.again(98); perform public.send('{c.jpg}', 2, public.slip(34, 20)); perform public.look(p, 'other half');
  -- a bill: one file replaced
  perform public.start('papers_bill', 'A bill'); perform public.send('{a.jpg}', 100, '{"doc_type": "other"}'); perform public.again(98); perform public.send('{c.jpg}', 2, '{"doc_type": "other"}'); perform public.look(p, 'bill');
  -- the last one stays there while the migration runs
  perform public.start(); perform public.send('{a.jpg}', 100, public.hist(29, 24)); perform public.again(98); perform public.send('{c.jpg}', 2, public.hist(17, 10));
end $$;
\endif

\if :{?play}
-- before the stories run a second time: what the migration did to the two links that were there
insert into public.res select 'migrated', q.user_id::text, jsonb_build_object('skip', q.app_ask_skip, 'sends', q.submit_count, 'mark', app_private.link_mark(q.id) ->> 'mark') from public.proof_requests q where :'play' = 'now';
select public.play(:'play') \g /dev/null
-- somebody else, on a first send: the app would ask before and after
insert into public.proof_requests (id, user_id, items, files, status, created_by, sent_at, created_at, submitted_at, submit_count, ai_read)
select '00000000-0000-4000-8000-000000000db1', '00000000-0000-4000-8000-000000000d02', items, '[{"item": "papers_history", "path": "z.jpg"}]', 'submitted', 'Sample', now() - interval '3 days', now() - interval '3 days', now() - interval '1 hour', 1, ai_read
  from public.proof_requests where id = public.l() on conflict do nothing;
insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type) select '00000000-0000-4000-8000-000000000d02', 'proof_request', '00000000-0000-4000-8000-000000000db1', '{z.jpg}', true, public.hist(12, 0), 'gcash_history' where :'play' = 'was';
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.g(p_phase text, p_story text) returns text language sql stable as $$ select concat_ws(' | ', got ->> 'link', got ->> 'mark', case when (got ->> 'asks')::boolean then 'asks' else 'quiet' end) from public.res where phase = p_phase and story = p_story $$;
create function pg_temp.both(p_story text, p_was text, p_now text, p_what text) returns text language plpgsql as $$
begin perform pg_temp.is_(pg_temp.g('was', p_story), p_was, p_what || ', before'); return pg_temp.is_(pg_temp.g('now', p_story), p_now, p_what); end $$;
create function pg_temp.f(p_story text, p_field text) returns text language sql stable as $$ select got ->> p_field from public.res where phase = 'now' and story = p_story $$;
create function pg_temp.range(a int, b int) returns text language sql stable as $$ select jsonb_build_array(jsonb_build_object('from', public.d(a), 'to', public.d(b)))::text $$;

-- ── the gap ──
select pg_temp.both('short', 'waiting_team | person | quiet', 'not_enough short_history 8 | missing history | asks', 'days still missing after the re-send: the app asks, not a person');
select pg_temp.is_(pg_temp.f('short', 'missing'), pg_temp.range(39, 30), 'the one list names the days, of the month that ends on the newest day we have');
select pg_temp.is_((pg_temp.f('short', 'saw')::jsonb)::text, jsonb_build_object('as', 'photos', 'provider', 'gcash', 'from', public.d(17), 'to', public.d(10), 'adds_up', true)::text, 'and what we saw, as on the form');
select pg_temp.is_(pg_temp.f('short', 'row'), 'not_enough short_history', 'the list says the same');
select pg_temp.is_(pg_temp.f('complete', 'mark') || ' ' || pg_temp.f('complete', 'done'), 'clean true', 'the last days came: done, and the mark is clean, so the link closes by itself');

-- ── the new file has no read ──
select pg_temp.both('just sent', 'waiting_team | person | quiet', 'reading | wait | quiet', 'sent a minute ago: being read');
select pg_temp.both('unread', 'waiting_team | person | quiet', 'waiting_team | person | quiet', 'an hour without a read: a person');
select pg_temp.is_(pg_temp.f('unread', 'wait'), null, 'a link never waits for Claude''s batch');
select pg_temp.is_(pg_temp.g('now', 'one unread'), 'waiting_team | person | quiet', 'one of two new files unread: nothing is asked, the days may be in it');
select pg_temp.both('older never read', 'waiting_team | person | quiet', 'waiting_team | person | quiet', 'an older file we never read: a person, as before');

-- ── the same fault ──
select pg_temp.both('a person asked', 'waiting_team | person | quiet', 'not_enough short_history 13 | missing history | asks', 'after a person''s ask too');
select pg_temp.is_(pg_temp.f('a person asked', 'missing'), pg_temp.range(29, 13), 'and what the person sent back does not count');
select pg_temp.both('blurred then whole', 'waiting_team | missing unreadable | asks', 'not_enough old_history | clean | quiet', 'a blurred photo answered with a good one is not asked for again');
select pg_temp.both('another paper', 'waiting_team | person | quiet', 'not_enough wrong_paper | missing history | asks', 'another paper came back: still missing');
select pg_temp.both('same half', 'waiting_team | person | quiet', 'not_enough half_month | missing payslips | asks', 'payslips: the same half again');
select pg_temp.is_(pg_temp.f('other half', 'mark'), 'clean', 'payslips: the other half makes the month');

-- ── nothing changes ──
select pg_temp.both('first send', pg_temp.g('now', 'first send'), pg_temp.g('was', 'first send'), 'a first send');
select pg_temp.both('nothing new', 'waiting_team | person | quiet', 'waiting_team | person | quiet', 'sent again with no new file: a person');
select pg_temp.both('one read', 'not_enough short_history 20 | missing history | asks', 'not_enough short_history 20 | missing history | asks', 'all files in one read worked before');
select pg_temp.is_((select jsonb_typeof(got -> 'saw') from public.res where phase = 'was' and story = 'one read') || ' ' || (pg_temp.f('one read', 'saw')::jsonb ->> 'from'), 'null ' || public.d(29), 'only what we saw is new there');
select pg_temp.both('bill', 'waiting_team | clean | quiet', 'waiting_team | clean | quiet', 'a bill replaced');
select pg_temp.is_(pg_temp.g('now', 'asked three times'), 'not_enough short_history 8 | person history | quiet', 'three asks in 24 hours: a person');

-- ── nobody is written to when it is put in ──
select pg_temp.is_((select concat_ws(' ', got ->> 'skip', got ->> 'sends', got ->> 'mark') from public.res where phase = 'migrated' and story = public.u()::text), '2 2 missing', 'a link that is missing only from now on: left to a person for this send, also after a second run');
select pg_temp.is_((select concat_ws(' ', coalesce(got ->> 'skip', 'none'), got ->> 'sends', got ->> 'mark') from public.res where phase = 'migrated' and story <> public.u()::text), 'none 1 missing', 'one the app was going to ask about anyway: not touched');
select pg_temp.is_(has_function_privilege('authenticated', 'app_private.link_files_now(uuid, text)', 'execute')::text, 'false', 'only the server');
\endif

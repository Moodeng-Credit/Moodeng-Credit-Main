-- Checks for 20261230220000_ask_again_keeps_days (run by ask_again_keeps_days.sh). Made-up people and papers only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000601'::uuid $$;
create function pg_temp.l() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000006a1'::uuid $$;
create function pg_temp.d(n int) returns text language sql stable as $$ select ((now() at time zone 'Asia/Manila')::date - n)::text $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
-- A link with one history file on it, sent `p_h` hours ago and read a minute later.
create function pg_temp.file(p_path text, p_from int, p_to int, p_h numeric, p_more jsonb default '{}') returns void language sql as $$
  insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type, created_at, doc_checks)
  values (pg_temp.u(), 'proof_request', pg_temp.l()::text, array[p_path], coalesce((p_more ->> 'readable')::boolean, true),
          jsonb_build_object('doc_type', 'gcash_history', 'period_start', pg_temp.d(p_from), 'period_end', pg_temp.d(p_to)), 'gcash_history', now() - make_interval(mins => (p_h * 60)::int - 1), p_more -> 'checks');
  update public.proof_requests set files = coalesce(files, '[]') || jsonb_build_array(jsonb_build_object('item', 'papers_history', 'path', p_path)), status = 'submitted', submitted_at = now() - make_interval(mins => (p_h * 60)::int) where id = pg_temp.l() $$;
create function pg_temp.start(p_more jsonb default '{}') returns void language sql as $$
  delete from public.income_documents; delete from public.paper_sends; delete from public.document_scans; delete from public.proof_requests; delete from public.rule;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}, {"id": "papers_pay_lands", "label": "L", "done": false}]', null);
  insert into public.proof_requests (id, user_id, items, status, created_by, sent_at, created_at) values (pg_temp.l(), pg_temp.u(), '[{"id": "papers_history", "kind": "proof", "label": "One month"}]', 'open', 'Sample', now() - interval '3 days', now() - interval '3 days');
  select pg_temp.file('f1', 29, 18, 48, p_more) $$;
-- as link_ask_again_by_app (by = 'Papers ask again') and review_proof_request (a person's name)
create function pg_temp.again(p_by text, p_h numeric) returns void language sql as $$
  update public.proof_requests set review = 'ask_again', reviewed_by = p_by, reviewed_at = now() - make_interval(mins => (p_h * 60)::int), status = 'open' where id = pg_temp.l() $$;
create function pg_temp.days() returns int language sql stable as $$ select count(distinct l.day)::int from app_private.history_days_list(pg_temp.u()) l $$;
create function pg_temp.need() returns jsonb language sql stable as $$ select x from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
create function pg_temp.range(a int, b int) returns jsonb language sql stable as $$ select jsonb_build_array(jsonb_build_object('from', pg_temp.d(a), 'to', pg_temp.d(b))) $$;
create function pg_temp.before() returns int language sql stable as $$ select count(*)::int from app_private.history_files_before(pg_temp.u()) $$;

-- ── the app asked again ──
select pg_temp.start();
select pg_temp.is_(pg_temp.days()::text, '12', 'a 12-day history on a link counts');
select pg_temp.again('Papers ask again', 40);
select pg_temp.is_(pg_temp.days()::text, '12', 'the app asked again: its 12 days still count');
select pg_temp.is_(pg_temp.before()::text, '0', 'before, they were gone');
select pg_temp.ok(pg_temp.need() -> 'have' = pg_temp.range(29, 18) and pg_temp.need() -> 'missing' = pg_temp.range(17, 0), 'the list asks only for the days really missing');
select pg_temp.ok((select x -> 'window' -> 'seen' = pg_temp.range(29, 18) from jsonb_array_elements(public.my_papers_for('', 10) -> 'papers') x where x ->> 'id' = 'papers_history'), 'and so does the loan form');
select pg_temp.ok((select person_asked_again_at is null from public.proof_requests), 'the app is not a person');
select pg_temp.file('f2', 17, 0, 2);
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()) and (pg_temp.need() ->> 'done')::boolean, 'the other days on the same link: the month is there');
select pg_temp.is_(pg_temp.before()::text, '1', 'before, only the second file counted');
-- the rest on the loan form instead
select pg_temp.start(); select pg_temp.again('Papers ask again', 40);
insert into public.income_documents (id, user_id, doc_type, status, extracted, created_at) values ('00000000-0000-4000-8000-0000000006d1', pg_temp.u(), 'gcash_history', 'done', jsonb_build_object('period_start', pg_temp.d(12), 'period_end', pg_temp.d(0)), now() - interval '1 hour');
insert into public.paper_sends values ('00000000-0000-4000-8000-0000000006d1', pg_temp.u(), 'papers_history', now() - interval '1 hour');
select pg_temp.ok(pg_temp.need() -> 'missing' = pg_temp.range(17, 13) and (pg_temp.need() -> 'saw' ->> 'adds_up')::boolean and pg_temp.need() -> 'saw' ->> 'from' = pg_temp.d(12), 'a file on the form next to it: only the hole in the middle is missing');
-- twice
select pg_temp.start(); select pg_temp.again('Papers ask again', 40); select pg_temp.file('f2', 17, 10, 30); select pg_temp.again('Papers ask again', 20);
select pg_temp.is_(pg_temp.days()::text, '20', 'asked again twice by the app: both files count');

-- ── a person asked again ──
select pg_temp.start(); select pg_temp.again('Sample', 40);
select pg_temp.is_(pg_temp.days()::text, '0', 'a person asked again: its days do not count, as today');
select pg_temp.ok((select person_asked_again_at = reviewed_at from public.proof_requests), 'and we keep when');
select pg_temp.file('f2', 17, 5, 30);
select pg_temp.is_(pg_temp.days()::text, '13', 'what came after that does');
select pg_temp.again('Papers ask again', 20);
select pg_temp.is_(pg_temp.days()::text, '13', 'then the app asks again: what the person sent back does not come back');
select pg_temp.start(); select pg_temp.again('Papers ask again', 40); select pg_temp.file('f2', 17, 5, 30); select pg_temp.again('Sample', 20);
select pg_temp.is_(pg_temp.days()::text, '0', 'the app first, then a person: nothing before the person counts');
update public.proof_requests set review = 'ok', status = 'reviewed', reviewed_at = now(), reviewed_by = 'Sample';
select pg_temp.is_(pg_temp.days()::text, '25', '"looks good" in the end: all of it counts, as today');
select pg_temp.start(); select pg_temp.again(null, 40);
select pg_temp.is_(pg_temp.days()::text, '0', 'nobody''s name on it: as a person');

-- ── never counted ──
select pg_temp.start('{"checks": {"held": "yes"}}'); select pg_temp.again('Papers ask again', 40);
select pg_temp.is_(pg_temp.days()::text, '0', 'a held file never counts');
select pg_temp.start('{"readable": false}'); select pg_temp.again('Papers ask again', 40);
select pg_temp.is_(pg_temp.days()::text, '0', 'nor one we could not read');

-- ── the link's own state is what it was ──
select pg_temp.start();
insert into public.pay_landings (user_id, status, checked_at) values (pg_temp.u(), 'unclear', now() - interval '60 hours');
create function pg_temp.lands() returns text language sql stable as $$ select x ->> 'state' from jsonb_array_elements(app_private.paper_states(pg_temp.u(), '')) x where x ->> 'id' = 'papers_pay_lands' $$;
select pg_temp.is_(app_private.paper_link_state(pg_temp.u(), 'papers_history') ->> 'code', 'short_history', 'sent: the link says what is wrong');
select pg_temp.is_(pg_temp.lands(), 'waiting_team', 'where the pay arrives waits for the new file');
select pg_temp.again('Papers ask again', 40);
select pg_temp.ok(app_private.paper_link_state(pg_temp.u(), 'papers_history') is null and app_private.link_mark(pg_temp.l()) is null, 'asked again: the link is open, it has no state and no mark');
select pg_temp.is_(pg_temp.lands(), 'missing', 'and where the pay arrives waits for nothing');
select pg_temp.ok((select count(*) from app_private.paper_link_scans(pg_temp.u())) = 0 and (select count(*) from app_private.paper_link_scans_days(pg_temp.u())) = 1, 'paper_link_scans leaves it out as before; only the count of days has it');
select pg_temp.file('f2', 10, 5, 1);
select pg_temp.is_(app_private.paper_link_state(pg_temp.u(), 'papers_history') ->> 'state', 'waiting_team', 'sent again: the link waits for us, as today');
update public.proof_requests set ai_read = jsonb_build_object('at', now(), 'worry', 'none', 'marks', '[{"item": "papers_history", "mark": "ok"}]'::jsonb);
select pg_temp.is_(app_private.link_mark(pg_temp.l()) ->> 'mark', 'person', 'its mark: a person looks, as today');
select pg_temp.file('f3', 17, 0, 0.5);
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'the last days: with the first file the month is complete');

select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.paper_link_scans_days(uuid)', 'execute') and (select count(*) from pg_trigger where tgname = 'person_asked_again') = 1, 'only the server, and one trigger');
\endif

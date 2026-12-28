-- Tests for 20261227235500_last_check.sql (a loan request that waits on papers they sent back).
-- Run with supabase/tests/last_check.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.look(n int) returns text language sql as $$
  select (j ->> 'state') || coalesce(': ' || (j ->> 'why'), '') || case when j ? 'needs_check' then ' (check)' else '' end from (select public.last_check(pg_temp.u(2000 + n)) as j) x $$;
-- Somebody approved, whose request waits, with one link sent back 2 hours ago and read an hour ago.
create function pg_temp.good(n int, p_papers text[] default array['history=done', 'payslips=waiting_team']) returns void language sql as $$
  insert into public.users (id, username, loan_access_status, loan_access_approved_at, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path, is_didit)
  values (pg_temp.u(n), 'sample' || n, 'approved', now() - interval '1 day', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true, 'ACTIVE');
  insert into public.pre_screenings (id, user_id, name, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'Sample ' || n, 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', '{}', 90,
          '{"purpose": {"v": "school"}}', '{"holds": []}', jsonb_build_object('flags', '[]'::jsonb, 'at', now() - interval '1 hour'));
  insert into public.test_papers (user_id, papers)
  select pg_temp.u(n), jsonb_agg(jsonb_build_object('id', 'papers_' || split_part(p, '=', 1), 'state', split_part(p, '=', 2), 'label', split_part(p, '=', 1)) order by o)
    from unnest(p_papers) with ordinality t(p, o);
  insert into public.test_facts values (pg_temp.u(n), '{"errors": []}');
  insert into public.proof_requests (id, user_id, status, items, answers, files, created_by, created_at, sent_at, submitted_at, submit_count, ai_read)
  values (pg_temp.u(3000 + n), pg_temp.u(n), 'submitted', '[{"id": "papers_payslips", "kind": "proof", "label": "Your payslips"}]', '{}', '[{"item": "papers_payslips", "path": "x/1.jpg"}]',
          'Papers rule', now() - interval '3 hours', now() - interval '3 hours', now() - interval '2 hours', 1, jsonb_build_object('at', now() - interval '1 hour', 'worry', 'none', 'lines', '[]'::jsonb, 'checks', '[]'::jsonb));
  insert into public.loans (id, borrower_user_id, loan_status, loan_amount, created_at, on_hold_since, on_hold_reason)
  values (pg_temp.u(2000 + n), pg_temp.u(n), 'Requested', 10, now() - interval '3 hours', now(), 'awaiting_proof') $$;
create function pg_temp.link(n int, p jsonb) returns void language sql as $$
  update public.proof_requests q set items = coalesce(p -> 'items', q.items), answers = coalesce(p -> 'answers', q.answers), files = coalesce(p -> 'files', q.files),
    ai_read = coalesce(p -> 'ai_read', q.ai_read), ai_ask = coalesce(p -> 'ai_ask', q.ai_ask) where q.id = pg_temp.u(3000 + n) $$;

select pg_temp.good(1);
select pg_temp.is('1 all in, read, nothing open', pg_temp.look(1), 'clean');

-- ── Which request ──
select pg_temp.good(2);
update public.loans set on_hold_reason = 'awaiting_call' where id = pg_temp.u(2002);
select pg_temp.is('2 waits for something else', left(pg_temp.look(2), 4), 'none');
update public.loans set on_hold_reason = 'awaiting_proof', funded_at = now() where id = pg_temp.u(2002);
select pg_temp.is('2 funded', left(pg_temp.look(2), 4), 'none');
select pg_temp.good(3);
update public.users set loan_access_status = 'none' where id = pg_temp.u(3);
select pg_temp.is('3 no yes from us', left(pg_temp.look(3), 4), 'none');
select pg_temp.good(4);
update public.proof_requests set status = 'open' where user_id = pg_temp.u(4);
select pg_temp.is('4 not sent back', left(pg_temp.look(4), 6), 'theirs');
select pg_temp.good(5);
insert into public.linked_account_alerts (user_id, hold_at) values (pg_temp.u(5), now());
select pg_temp.is('5 one borrower per home', left(pg_temp.look(5), 2), 'us');

-- ── What they sent ──
select pg_temp.good(10);
select pg_temp.link(10, '{"ai_ask": {"for": 1, "list": [{"id": "ai1", "q": "Which bank?"}], "answers": []}}');
select pg_temp.is('10 a question of ours', pg_temp.look(10), 'theirs: our questions about what they sent');
select pg_temp.link(10, jsonb_build_object('ai_ask', jsonb_build_object('for', 1, 'list', '[{"id": "ai1"}]'::jsonb, 'done_at', now() - interval '30 minutes')));
select pg_temp.is('10 answered, not read again', pg_temp.look(10), 'us: our AI could not read what they sent');
select pg_temp.link(10, jsonb_build_object('ai_ask', jsonb_build_object('for', 1, 'list', '[{"id": "ai1"}]'::jsonb, 'done_at', now() - interval '61 minutes')));
select pg_temp.is('10 answered and read', pg_temp.look(10), 'clean');
select pg_temp.good(11);
update public.proof_requests set submitted_at = now() where user_id = pg_temp.u(11);
select pg_temp.is('11 being read', left(pg_temp.look(11), 4), 'wait');
select pg_temp.good(12);
update public.proof_requests set ai_read = null where user_id = pg_temp.u(12);
select pg_temp.is('12 never read', left(pg_temp.look(12), 2), 'us');
select pg_temp.good(13);
select pg_temp.link(13, jsonb_build_object('ai_read', jsonb_build_object('at', now(), 'unchecked', true)));
select pg_temp.is('13 numbers not checked', left(pg_temp.look(13), 2), 'us');
select pg_temp.good(14);
select pg_temp.link(14, jsonb_build_object('ai_read', jsonb_build_object('at', now() - interval '1 hour', 'checks', '[{"tone": "good", "text": "Pay landed"}, {"tone": "warn", "text": "The net pay does not fit"}]'::jsonb)));
select pg_temp.is('14 our code found something', pg_temp.look(14), 'us: The net pay does not fit');
select pg_temp.good(15);
select pg_temp.link(15, jsonb_build_object('ai_read', jsonb_build_object('at', now() - interval '1 hour', 'lines', '["One file is locked with a password"]'::jsonb)));
select pg_temp.is('15 a locked PDF', left(pg_temp.look(15), 6), 'theirs');
select pg_temp.good(16);
select pg_temp.link(16, '{"answers": {"papers_payslips": {"missing": true, "text": "HR is closed"}}, "files": []}');
select pg_temp.is('16 they can''t send it', (pg_temp.look(16) like 'us: %They wrote: “HR is closed”')::text, 'true');
select pg_temp.good(17);
select pg_temp.link(17, '{"items": [{"id": "papers_payslips", "label": "Your payslips"}, {"id": "p1", "label": "Your work ID"}], "answers": {"p1": {"missing": true, "text": "lost it"}}}');
select pg_temp.is('17 something asked by hand they can''t send', pg_temp.look(17), 'us: Your work ID: they can’t send it. They wrote: “lost it”');
select pg_temp.good(18);
select pg_temp.link(18, '{"items": [{"id": "bet_explain", "kind": "question", "label": "About some payments"}], "answers": {"bet_explain": {"text": "a game"}}, "files": []}');
select pg_temp.is('18 their word about betting', left(pg_temp.look(18), 2), 'us');

-- ── Their papers ──
select pg_temp.good(20, array['history=missing', 'payslips=waiting_team']);
select pg_temp.is('20 one is missing', left(pg_temp.look(20), 6), 'theirs');
select pg_temp.good(21, array['history=reading', 'payslips=waiting_team']);
select pg_temp.is('21 one is being read', left(pg_temp.look(21), 4), 'wait');
select pg_temp.good(22, array['history=waiting_team', 'payslips=waiting_team']);
select pg_temp.is('22 waits for a look, and it is not on this link', left(pg_temp.look(22), 11), 'us: history');
select pg_temp.good(23, array['history=done', 'payslips=done']);
select pg_temp.is('23 all done', pg_temp.look(23), 'clean');
select pg_temp.good(24);
insert into public.test_unchecked values (pg_temp.u(24));
select pg_temp.is('24 nobody checked it for betting', left(pg_temp.look(24), 2), 'us');

-- ── Warnings ──
select pg_temp.good(30);
update public.pre_screenings set intake_result = '{"holds": ["unproven"]}' where user_id = pg_temp.u(30);
select pg_temp.is('30 a person has said yes with it in front of them', pg_temp.look(30), 'clean');
update public.test_facts set f = jsonb_build_object('errors', '[]'::jsonb, 'pay', jsonb_build_object('payslip', jsonb_build_object('wrong', true, 'sent', now()))) where user_id = pg_temp.u(30);
select pg_temp.is('30 new since that yes', pg_temp.look(30), 'us: Pay: something on a payslip does not add up');
select pg_temp.good(31);
insert into public.test_issues values (pg_temp.u(31), '[{"key": "unanswered", "text": "1 question not answered"}, {"key": "pay_not_found", "text": "Pay not proven."}]');
select pg_temp.is('31 one of our other checks', pg_temp.look(31), 'us: Pay not proven.');
update public.test_issues set j = '[{"key": "unanswered", "text": "1 question not answered"}]' where user_id = pg_temp.u(31);
select pg_temp.is('31 an old question goes to the look at the words', (public.last_check(pg_temp.u(2031)) ->> 'state') || '/' || (public.last_check(pg_temp.u(2031)) ->> 'asked'), 'clean/1 question not answered');
select pg_temp.good(32);
insert into public.income_documents (user_id, created_at) values (pg_temp.u(32), now() - interval '5 minutes');
select pg_temp.is('32 a paper after our check for warnings', right(pg_temp.look(32), 7), '(check)');
select pg_temp.good(33);
update public.pre_screenings set auto_check = jsonb_build_object('flags', '["linked to an account we blocked"]'::jsonb, 'at', now()) where user_id = pg_temp.u(33);
select pg_temp.is('33 it found something', left(pg_temp.look(33), 2), 'us');
select pg_temp.good(34);
delete from public.pre_screenings where user_id = pg_temp.u(34);
select pg_temp.is('34 from before the interviews', pg_temp.look(34), 'clean');
select pg_temp.good(35);
update public.test_facts set f = '{"errors": ["finds"]}' where user_id = pg_temp.u(35);
select pg_temp.is('35 a read that broke is not "nothing found"', left(pg_temp.look(35), 2), 'us');
select pg_temp.good(36);
update public.test_papers set papers = '[]' where user_id = pg_temp.u(36);
select pg_temp.is('36 no list of papers', left(pg_temp.look(36), 2), 'us');
select pg_temp.good(37);
update public.users set is_didit = 'INACTIVE' where id = pg_temp.u(37);
select pg_temp.is('37 ID not checked', pg_temp.look(37), 'us: their ID is not checked yet');

-- ── Betting ──
select pg_temp.good(40);
update public.test_facts set f = '{"errors": [], "finds": {"betting": [{"php": 190}]}}' where user_id = pg_temp.u(40);
select pg_temp.is('40 seen, and no step of ours for it', left(pg_temp.look(40), 11), 'us: betting');
insert into public.test_gate values (pg_temp.u(40), '{"stage": "explain", "php": 190, "open": 0}');
select pg_temp.is('40 a little: asked by itself when the hold lifts', pg_temp.look(40), 'clean');
update public.test_gate set j = '{"stage": "explain", "php": 190, "open": 2}' where user_id = pg_temp.u(40);
select pg_temp.is('40 an amount nobody could read', left(pg_temp.look(40), 11), 'us: betting');
update public.test_gate set j = '{"stage": "explain", "php": 1000, "open": 0}' where user_id = pg_temp.u(40);
select pg_temp.is('40 not a little', left(pg_temp.look(40), 11), 'us: betting');
update public.test_gate set j = '{"stage": "over", "php": 9000, "open": 0}' where user_id = pg_temp.u(40);
select pg_temp.is('40 far too much', left(pg_temp.look(40), 11), 'us: betting');

-- ── Closing it ──
create function pg_temp.clear(n int, p_mark text default null) returns text language sql as $$
  select (j ->> 'cleared') || '/' || coalesce(j ->> 'hold', '-') from (select public.last_check_clear(pg_temp.u(2000 + n), coalesce(p_mark, public.last_check(pg_temp.u(2000 + n)) ->> 'mark'), 'has another loan') as j) x $$;
select pg_temp.is('50 switched off', pg_temp.clear(1), 'false/-');
select pg_temp.is('50 the sweep, switched off', public.last_check_due()::text, '{}');
insert into public.telegram_bot_settings values ('last_check', 'on');
select pg_temp.is('51 about an older send', pg_temp.clear(1, 'older'), 'false/-');
select pg_temp.is('52 not clean', pg_temp.clear(14), 'false/-');
select pg_temp.is('53 clean', pg_temp.clear(1), 'true/-');
select pg_temp.is('53 the link', (select status || '/' || review || '/' || reviewed_by || '/' || review_note from public.proof_requests where user_id = pg_temp.u(1)), 'reviewed/ok/Papers last check/has another loan');
select pg_temp.is('53 twice', pg_temp.clear(1), 'false/-');

-- ── What was found stays, and the team is told once ──
create function pg_temp.seen(n int, p_state text, p_key text, p_why text, p_tell boolean default true) returns text language sql as $$
  select public.last_check_seen(pg_temp.u(2000 + n), pg_temp.u(3000 + n), p_state, p_key, p_why, public.last_check(pg_temp.u(2000 + n)) ->> 'mark', p_tell)::text $$;
select pg_temp.is('60 told', pg_temp.seen(23, 'us', 'words', 'another name on the payslip'), 'true');
select pg_temp.is('60 told once', pg_temp.seen(23, 'us', 'words', 'another name on the payslip'), 'false');
select pg_temp.is('60 a second look does not wash it away', pg_temp.look(23), 'us: another name on the payslip');
update public.proof_requests set submit_count = 2, submitted_at = now() - interval '90 minutes' where user_id = pg_temp.u(23);
select pg_temp.is('60 they sent again: looked at anew', pg_temp.look(23), 'clean');
select pg_temp.is('60 the same words about a new send are told', pg_temp.seen(23, 'us', 'words', 'another name on the payslip'), 'true');
select pg_temp.is('61 nothing to tell', pg_temp.seen(20, 'theirs', null, 'history: not here yet', false), 'false');

-- ── The sweep ──
delete from public.loans where id not in (select pg_temp.u(2000 + n) from unnest(array[14, 20, 21, 4]) n);
select pg_temp.is('70 sent back and not looked at', (select string_agg(right(x::text, 2), ' ' order by x) from unnest(public.last_check_due()) x), '14 21');
update app_private.last_checks set checked_at = now() - interval '11 minutes';
select pg_temp.is('70 again after 10 minutes', (select string_agg(right(x::text, 2), ' ' order by x) from unnest(public.last_check_due()) x), '14 20 21');
update app_private.last_checks set tries = 4;
select pg_temp.is('70 tried often', (select string_agg(right(x::text, 2), ' ' order by x) from unnest(public.last_check_due()) x), '14 21');
update app_private.last_checks set checked_at = now() - interval '4 hours';
select pg_temp.is('70 later', (select string_agg(right(x::text, 2), ' ' order by x) from unnest(public.last_check_due()) x), '14 20 21');

-- ── Looked at the moment it comes in ──
delete from public.test_calls;
select pg_temp.good(80);
select pg_temp.is('80 a new request with papers sent back', (select string_agg(k || right(id::text, 2), ' ') from public.test_calls), 'last_check80');
update public.loans set on_hold_since = now() + interval '1 second' where id = pg_temp.u(2080);
select pg_temp.is('80 still held: not again', (select count(*)::text from public.test_calls), '1');
select pg_temp.good(81);
update public.proof_requests set status = 'open' where user_id = pg_temp.u(81);
delete from public.test_calls;
update public.loans set on_hold_since = null, on_hold_reason = null where id = pg_temp.u(2081);
update public.loans set on_hold_since = now(), on_hold_reason = 'awaiting_proof' where id = pg_temp.u(2081);
select pg_temp.is('81 not sent back yet', (select count(*)::text from public.test_calls), '0');
update public.telegram_bot_settings set value = 'off' where key = 'last_check';
select pg_temp.good(82);
select pg_temp.is('82 switched off', (select count(*)::text from public.test_calls), '0');

-- ── Who may ask ──
select pg_temp.is('90 only our server', (select string_agg(distinct has_function_privilege(r, f, 'execute')::text, ' ')
  from unnest(array['anon', 'authenticated']) r, unnest(array['public.last_check(uuid)', 'public.last_check_clear(uuid, text, text)', 'public.last_check_seen(uuid, uuid, text, text, text, text, boolean)', 'public.last_check_due()', 'app_private.last_check(uuid)']) f), 'false');
-- "Papers last check" is nobody looking at betting: what was found on the link still counts, until a person says OK.
select pg_temp.good(91);
insert into public.test_bets values (pg_temp.u(91), now() - interval '1 hour', 190);
create function pg_temp.finds(n int) returns text language sql as $$ select count(*)::text from app_private.betting_finds(pg_temp.u(n), now() - interval '9 days') $$;
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Papers last check' where user_id = pg_temp.u(91);
select pg_temp.is('91 closed by the last check: the betting still counts', pg_temp.finds(91), '1');
insert into public.test_late values (pg_temp.u(91), 'link', pg_temp.u(3091), 190);
select pg_temp.is('91 also what a later look finds', (select count(*)::text from app_private.late_bets(pg_temp.u(91))), '1');
update public.proof_requests set reviewed_by = 'Rosa' where user_id = pg_temp.u(91);
select pg_temp.is('91 a person looked', pg_temp.finds(91), '0');

select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of the tests this stands on ──
alter table public.loans add column if not exists lender_user_id uuid, add column if not exists market text;
alter table public.proof_requests add column if not exists answers jsonb, add column if not exists files jsonb, add column if not exists ai_read jsonb, add column if not exists ai_ask jsonb,
  add column if not exists submit_count int default 1, add column if not exists review text, add column if not exists reviewed_by text, add column if not exists review_note text;
create table public.test_gate (user_id uuid, j jsonb);
create table public.test_calls (k text, id uuid);
create function app_private.bet_gate_state(p uuid) returns jsonb language sql stable as $$ select coalesce((select j from public.test_gate where user_id = p), '{"stage": "none"}'::jsonb) $$;
create function app_private.small_bets_under() returns numeric language sql stable as $$ select 1000::numeric $$;
create function app_private.proof_request_call(k text, p uuid) returns void language sql as $$ insert into public.test_calls values (k, p) $$;
-- With the line of the live one about who looked at the link.
create or replace function app_private.betting_finds(p_user uuid, p_since timestamptz) returns table(src text, at timestamptz, php numeric, open integer, names text[])
language plpgsql stable as $$ begin
  if exists (select 1 from public.test_left l where l.user_id = p_user and l.words = 'break') then raise exception 'broken'; end if;
  return query select 'proof link'::text, b.at, b.php, 0, '{}'::text[] from public.test_bets b where b.user_id = p_user and b.at >= p_since
     and not exists (select 1 from public.proof_requests q where q.user_id = p_user and q.review = 'ok' and coalesce(q.reviewed_by, '') <> 'Papers pass' and q.reviewed_at > b.at); end $$;
create or replace function app_private.late_bets(p_user uuid) returns table(paper text, paper_id uuid, php numeric, counted numeric, names text[])
language sql stable as $$ select l.paper, l.paper_id, l.php, null::numeric, '{}'::text[] from public.test_late l where l.user_id = p_user
  and not exists (select 1 from public.proof_requests r where l.paper = 'link' and r.id = l.paper_id and r.review = 'ok' and coalesce(r.reviewed_by, '') <> 'Papers pass') $$;
create or replace function app_private.betting_left_out(p_user uuid) returns text
language sql stable as $$ select l.words from public.test_left l where l.user_id = p_user and l.words <> 'break'
  and not exists (select 1 from public.proof_requests q where false and coalesce(q.reviewed_by, '') <> 'Papers pass') limit 1 $$;
-- As live: a link that is OK lifts the hold.
create function public.test_lift() returns trigger language plpgsql as $$ begin
  update public.loans set on_hold_since = null, on_hold_reason = null where borrower_user_id = new.user_id and on_hold_reason = 'awaiting_proof'; return null; end $$;
create trigger test_lift after update on public.proof_requests for each row when (new.status = 'reviewed' and old.status <> 'reviewed') execute function public.test_lift();
\endif

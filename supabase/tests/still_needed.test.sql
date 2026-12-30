-- Checks for 20261230010000_still_needed and 20261230020000_asks_counted_exactly (run by still_needed.sh). Made-up people and papers only.
-- The papers rule itself is a stand-in here: its answers come from the table "rule".
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema app_private; create schema private;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
create function private.current_user_is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('t.admin', true), '') = 'yes' $$;
create table public.users (id uuid primary key, market text);
create table public.loans (borrower_user_id uuid, reason text, loan_status text, funded_at timestamptz, is_test boolean, created_at timestamptz default now());
create table public.loan_request_drafts (user_id uuid, reason text, sent_at timestamptz, updated_at timestamptz default now());
create table public.pre_screenings (user_id uuid, intake jsonb, draft_intake jsonb, sent_at timestamptz);
create table public.pay_landings (user_id uuid, status text);
create table public.document_scans (user_id uuid, origin text, slot text, paths text[], readable boolean, extracted jsonb);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, doc_type text, questions jsonb, questions_asked_at timestamptz);
-- sent_via: as after a real send. A test that needs a row nothing went out for gives null.
create table public.proof_requests (id uuid primary key, user_id uuid, items jsonb, answers jsonb, files jsonb, status text default 'open', created_by text, sent_at timestamptz,
  created_at timestamptz default now(), sent_via text[] default '{push,Messenger}',
  submitted_at timestamptz, review text, reviewed_at timestamptz, reviewed_by text, ai_read jsonb, ai_ask jsonb, declined_at timestamptz, expires_at timestamptz default now() + interval '7 days');
create table public.rule (user_id uuid, pass boolean default false, papers jsonb, seen jsonb);
create function app_private.papers_rule_on() returns boolean language sql stable as $$ select true $$;
create function app_private.papers_pass(p uuid) returns boolean language sql stable as $$ select coalesce((select r.pass from public.rule r where r.user_id = p), false) $$;
create function app_private.papers_check(p uuid, text) returns jsonb language sql stable as $$ select r.papers from public.rule r where r.user_id = p $$;
create function app_private.history_two_months_seen(p uuid) returns jsonb language sql stable as $$ select r.seen from public.rule r where r.user_id = p $$;
create table public.days (user_id uuid, kind text, until date, day date);
create function app_private.history_days_list(p uuid) returns table (kind text, until date, day date) language sql stable as $$ select d.kind, d.until, d.day from public.days d where d.user_id = p $$;
create function app_private.papers_history_ok(uuid) returns boolean language sql stable as $$ select false $$;
create function app_private.is_earnings_paper(p text) returns boolean language sql immutable as $$ select coalesce(p in ('freelance_earnings', 'gig_earnings', 'seller_payout'), false) $$;
create function app_private.paper_slips_full(uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.paper_link_state(uuid, text, boolean default false) returns jsonb language sql stable as $$ select case when $2 = 'papers_history' then '{"state": "not_enough"}'::jsonb end $$;
create function app_private.prescreen_reason(jsonb) returns text language sql immutable as $$ select '' $$;
-- The loan form's list: the rule's papers, each with a state. Here: "done", else the state the table "rule" gives, else the link's, else "missing".
create function app_private.paper_states(p uuid, r text) returns jsonb language sql stable as $$
  select jsonb_agg(x || jsonb_build_object('done', coalesce((x ->> 'done')::boolean, false), 'state',
           case when coalesce((x ->> 'done')::boolean, false) then 'done'
                else coalesce(x ->> 'state', app_private.paper_link_state(p, x ->> 'id', x ->> 'kind' is not distinct from 'medical') ->> 'state', 'missing') end) order by o)
    from jsonb_array_elements(app_private.papers_check(p, r)) with ordinality t(x, o) $$;
create function app_private.stage_ts(p text) returns timestamptz language plpgsql stable as $$ begin return p::timestamptz; exception when others then return null; end $$;
-- As live on 2026-12-29.
create function app_private.paper_of_item(i jsonb) returns text language sql immutable set search_path = '' as $$
  select case
           when i->>'id' in ('papers_history', 'cf_bank', 'wallet') then 'papers_history'
           when i->>'id' in ('papers_payslips', 'cf_payslips') then 'papers_payslips'
           when i->>'id' = 'papers_bill' and (i->>'paper_kind' = 'medical' or i->>'kind' = 'medical'
                                              or i->>'label' = 'The prescription or hospital bill') then 'papers_bill_medical'
           when i->>'id' in ('papers_bill', 'cf_bills') then 'papers_bill'
           when i->>'id' = 'papers_electric' then 'papers_electric'
           when i->>'id' in ('papers_gscore', 'cf_gscore') then 'papers_gscore'
           when i->>'id' = 'papers_pay_lands' then 'papers_pay_lands' end;
$$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.d(n int) returns text language sql stable as $$ select ((now() at time zone 'Asia/Manila')::date - n)::text $$;

insert into public.users select ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'PH' from generate_series(1, 6) n;
insert into public.users select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'PH' from generate_series(10, 17) n;
-- 1: asked for the history by a link, twice by the AI on it (one round is in "past"), and by a team member's own link.
insert into public.rule values ('00000000-0000-4000-8000-000000000001', false,
  jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'Two months', 'done', false, 'from', pg_temp.d(61)),
                    jsonb_build_object('id', 'papers_payslips', 'label', 'Payslips', 'done', true),
                    jsonb_build_object('id', 'papers_bill', 'kind', 'medical', 'label', 'The prescription or hospital bill', 'done', false)),
  jsonb_build_object('seen', jsonb_build_array(jsonb_build_object('from', pg_temp.d(70), 'to', pg_temp.d(50)), jsonb_build_object('from', pg_temp.d(20), 'to', pg_temp.d(5)))));
insert into public.proof_requests (id, user_id, items, files, status, created_by, sent_at, submitted_at, ai_read, ai_ask) values
 ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001',
  '[{"id": "papers_history", "kind": "proof", "label": "Two months"}, {"id": "q", "kind": "question", "label": "Why?"}]', '[]', 'submitted', 'Papers rule', now() - interval '3 hours', now() - interval '1 hour',
  jsonb_build_object('at', now(), 'marks', '[{"item": "papers_history", "mark": "missing"}, {"item": "q", "mark": "ok"}]'::jsonb),
  jsonb_build_object('at', now() - interval '2 hours', 'list', '[{"id": "q1", "en": "Second?", "item": "papers_history"}]'::jsonb,
    'past', jsonb_build_array(jsonb_build_object('at', now() - interval '150 minutes', 'list', '[{"id": "q1", "en": "First?", "item": "papers_history"}, {"id": "q2", "en": "Other?", "item": "gone"}]'::jsonb),
                              jsonb_build_object('at', now() - interval '3 days', 'list', '[{"id": "q1", "en": "Old", "item": "papers_history"}]'::jsonb))));
insert into public.proof_requests (id, user_id, items, status, created_by, sent_at) values
 ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001',
  '[{"id": "wallet", "kind": "proof", "label": "GCash"}, {"id": "papers_bill", "kind": "proof", "label": "The prescription or hospital bill"}]', 'open', 'A team member', now() - interval '30 minutes');
insert into public.income_documents (user_id, doc_type, questions, questions_asked_at) values
 ('00000000-0000-4000-8000-000000000001', 'payslip', '[{"id": "q1", "en": "Slip?"}]', now() - interval '4 hours'),
 ('00000000-0000-4000-8000-000000000001', 'other', '[{"id": "q1", "en": "What is it?"}]', now() - interval '4 hours'),
 ('00000000-0000-4000-8000-000000000001', 'payslip', '[{"id": "q1", "en": "Old"}]', now() - interval '2 days');
-- 3 days of GCash and 1 of the bank: the rule counts the GCash.
insert into public.days select '00000000-0000-4000-8000-000000000001', 'gcash_history', pg_temp.d(5)::date, pg_temp.d(n)::date from generate_series(5, 7) n;
insert into public.days values ('00000000-0000-4000-8000-000000000001', 'bank_statement', pg_temp.d(5)::date, pg_temp.d(9)::date);
create temp table s as select app_private.still_needed('00000000-0000-4000-8000-000000000001') as j;
select pg_temp.ok((select array_agg(k order by k) from s, jsonb_object_keys(j) k) = array['asked_24h', 'asks', 'open_links', 'papers'], 'the four keys');
select pg_temp.ok((select array_agg(k order by k) from s, jsonb_object_keys(j -> 'papers' -> 0) k) = array['account', 'asked', 'done', 'have', 'id', 'kind', 'label', 'last_asked_at', 'missing', 'state'], 'the keys of a paper');
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'account' from s) = 'gcash' and (select j -> 'papers' -> 1 -> 'account' from s) = 'null', 'the account with the most days, only on the history');
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'asked' from s) = '4', 'the history: two links and two AI questions = 4, the old round and the question about something else are not in it');
select pg_temp.ok((select j -> 'papers' -> 0 -> 'missing' from s) = jsonb_build_array(jsonb_build_object('from', pg_temp.d(49), 'to', pg_temp.d(21)), jsonb_build_object('from', pg_temp.d(4), 'to', pg_temp.d(0))),
  'missing = the days between what we have, up to today');
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'state' from s) = 'not_enough', 'the state of paper_link_state');
select pg_temp.ok((select j -> 'papers' -> 1 ->> 'asked' from s) = '1' and (select j -> 'papers' -> 1 -> 'missing' from s) = '[]', 'payslips: the question on the payslip, no days');
select pg_temp.ok((select j -> 'papers' -> 2 ->> 'asked' from s) = '1', 'the medical bill finds its own ask');
select pg_temp.ok((select (j ->> 'asked_24h')::int = 5 and jsonb_array_length(j -> 'asks') = 8 and j ->> 'open_links' = '2' from s), '8 lines asked in 5 moments (a link with two papers, a round of two questions and one run of questions on two files count once each), both links open');
select pg_temp.ok((select j -> 'asks' -> 0 ->> 'by' from s) = 'team', 'newest first');

-- the stop
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000a1') = '{"mark": "person", "code": "read", "enough": true, "why": "asked for this 3 times in a day already, and still missing: Two months"}', 'asked 4 times: a person decides, and what is missing stays');
update public.proof_requests set sent_at = now() - interval '2 days', ai_ask = null where id = '00000000-0000-4000-8000-0000000000a1';
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000a1') ->> 'mark' = 'missing', 'asked once today: still missing');

-- 2: asked again by the app, and by a person; one month, nothing sent yet
insert into public.rule values ('00000000-0000-4000-8000-000000000002', false, '[{"id": "papers_history", "label": "One month", "done": false}]', null);
insert into public.proof_requests (id, user_id, items, created_by, sent_at, review, reviewed_at, reviewed_by) values
 ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000002', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'Papers rule', now() - interval '2 days', 'ask_again', now() - interval '1 hour', 'Papers ask again'),
 ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000002', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'A team member', now() - interval '2 days', 'ask_again', now() - interval '2 hours', 'A team member'),
 ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000002', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'Papers rule', now() - interval '2 days', 'ok', now() - interval '2 hours', 'Papers read clean');
select pg_temp.ok((select array_agg(a.by order by a.at) from app_private.paper_asks('00000000-0000-4000-8000-000000000002') a) = array['team', 'app'], 'ask again: by the app and by a person, a clean read is no ask');
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000002') -> 'papers' -> 0 -> 'missing' = '[]', 'one month: it must be in one file, so no days are named');

-- 3: a pass = nothing needed. 4: nobody we know anything about.
insert into public.rule values ('00000000-0000-4000-8000-000000000003', true, '[{"id": "papers_history", "done": false}]', null);
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000003') -> 'papers' = '[]', 'a pass: no papers');
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000004') = '{"papers": [], "asks": [], "asked_24h": 0, "open_links": 0}', 'nothing known: empty, same shape');

-- 5: one message with three questions about the history is ONE ask: with the link itself that is 2, the app goes on.
insert into public.rule values ('00000000-0000-4000-8000-000000000005', false, '[{"id": "papers_history", "label": "Two months", "done": false}]', null);
insert into public.proof_requests (id, user_id, items, files, status, created_by, sent_at, submitted_at, ai_read, ai_ask) values
 ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-000000000005', '[{"id": "papers_history", "kind": "proof", "label": "Two months"}]', '[]', 'submitted', 'Papers rule',
  now() - interval '3 hours', now() - interval '1 hour', jsonb_build_object('at', now(), 'marks', '[{"item": "papers_history", "mark": "missing"}]'::jsonb),
  jsonb_build_object('at', now() - interval '2 hours', 'list', '[{"id": "q1", "en": "A?", "item": "papers_history"}, {"id": "q2", "en": "B?", "item": "papers_history"}, {"id": "q3", "en": "C?", "item": "papers_history"}]'::jsonb));
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000005') -> 'papers' -> 0 ->> 'asked' = '2', 'three questions in one message = one ask');
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000c1') ->> 'mark' = 'missing', 'asked twice: the app still asks');
-- As it really goes: the send follows the "Ask again" by seconds and writes over the time of the first send.
update public.proof_requests set review = 'ask_again', reviewed_at = now() - interval '90 minutes', reviewed_by = 'Papers ask again',
  sent_at = now() - interval '90 minutes' + interval '2 seconds', created_at = now() - interval '3 hours' where id = '00000000-0000-4000-8000-0000000000c1';
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000c1') ->> 'mark' = 'person', 'a third ask the same day: a person decides');

-- 6: everything is here but today: nothing is missing that they could send.
insert into public.rule values ('00000000-0000-4000-8000-000000000006', false, jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'Two months', 'done', false, 'from', pg_temp.d(61))),
  jsonb_build_object('seen', jsonb_build_array(jsonb_build_object('from', pg_temp.d(61), 'to', pg_temp.d(1)))));
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000006') -> 'papers' -> 0 -> 'missing' = '[]', 'only today is not shown: not asked for');

-- ── 20261230020000: the asks as they happened ──
-- 10: "Ask again", and 3 seconds later its send: one ask. The link's first send, 5 hours ago, was written over: its start stands for it.
insert into public.proof_requests (id, user_id, items, status, created_by, created_at, sent_at, review, reviewed_at, reviewed_by) values
 ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000010', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'open', 'Papers rule',
  now() - interval '3 days', now() - interval '1 hour' + interval '3 seconds', 'ask_again', now() - interval '1 hour', 'Papers ask again');
select pg_temp.ok((select count(distinct (a.ref, a.at)) = 1 and min(a.by) = 'app' from app_private.paper_asks('00000000-0000-4000-8000-000000000010') a), 'an "Ask again" and its send are one ask');
update public.proof_requests set created_at = now() - interval '5 hours' where id = '00000000-0000-4000-8000-0000000000d1';
select pg_temp.ok((select count(distinct (a.ref, a.at)) = 2 from app_private.paper_asks('00000000-0000-4000-8000-000000000010') a), 'the first send of that link, today, is the second');

-- 11: nothing went out = no ask. The rule's row for the team (no channel), and sent_at moved on a link they already sent on.
--     Links of the Web Pay check and the agent check are the app's.
insert into public.proof_requests (id, user_id, items, status, created_by, created_at, sent_at, submitted_at, sent_via) values
 ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000011', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'submitted', 'Papers rule', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour', null),
 ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-000000000011', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'submitted', 'A team member', now() - interval '3 days', now() - interval '1 hour', now() - interval '2 hours', '{push}'),
 ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-000000000011', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'open', 'Web Pay check', now() - interval '3 hours', now() - interval '3 hours', null, '{push}'),
 ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-000000000011', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'open', 'Agent check', now() - interval '4 hours', now() - interval '4 hours', null, '{Messenger}');
select pg_temp.ok((select array_agg(a.by || ' ' || right(a.ref::text, 2) order by a.at) from app_private.paper_asks('00000000-0000-4000-8000-000000000011') a) = array['app e4', 'app e3'],
  'no message = no ask; the Web Pay and the agent check are the app');
update public.proof_requests set created_at = now() - interval '5 hours' where id = '00000000-0000-4000-8000-0000000000e2';
select pg_temp.ok((select array_agg(a.by || ' ' || right(a.ref::text, 2) order by a.at) from app_private.paper_asks('00000000-0000-4000-8000-000000000011') a) = array['team e2', 'app e4', 'app e3'],
  'a moved link that started today: its start is the one ask');

-- 12: one run of questions over four files, minutes apart, is one ask (the same words once); two hours later is another.
insert into public.income_documents (user_id, doc_type, questions, questions_asked_at) values
 ('00000000-0000-4000-8000-000000000012', 'gcash_history', '[{"id": "q1", "en": "Same?"}]', now() - interval '5 hours'),
 ('00000000-0000-4000-8000-000000000012', 'gcash_history', '[{"id": "q1", "en": "Same?"}]', now() - interval '5 hours' + interval '1 minute'),
 ('00000000-0000-4000-8000-000000000012', 'bank_statement', '[{"id": "q1", "en": "Same?"}]', now() - interval '5 hours' + interval '2 minutes'),
 ('00000000-0000-4000-8000-000000000012', 'gcash_history', '[{"id": "q1", "en": "Other?"}]', now() - interval '5 hours' + interval '3 minutes'),
 ('00000000-0000-4000-8000-000000000012', 'gcash_history', '[{"id": "q1", "en": "Later?"}]', now() - interval '2 hours');
select pg_temp.ok((select count(distinct (a.ref, a.at)) = 2 and count(*) = 3 and bool_and(a.paper = 'papers_history') from app_private.paper_asks('00000000-0000-4000-8000-000000000012') a),
  'four files in one run = one ask, a later run = the second');

-- 13: the stop does not end by the clock. Sent 30 hours ago after three asks: nothing was asked in the last day, and it is still a person's.
insert into public.rule values ('00000000-0000-4000-8000-000000000013', false, '[{"id": "papers_history", "label": "Two months", "done": false}]', null);
insert into public.proof_requests (id, user_id, items, files, status, created_by, created_at, sent_at, submitted_at, ai_read, ai_ask) values
 ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-000000000013', '[{"id": "papers_history", "kind": "proof", "label": "Two months"}]', '[]', 'submitted', 'Papers rule',
  now() - interval '40 hours', now() - interval '36 hours', now() - interval '30 hours', jsonb_build_object('at', now(), 'marks', '[{"item": "papers_history", "mark": "missing"}]'::jsonb),
  jsonb_build_object('at', now() - interval '33 hours', 'list', '[{"id": "q1", "en": "B?", "item": "papers_history"}]'::jsonb,
    'past', jsonb_build_array(jsonb_build_object('at', now() - interval '35 hours', 'list', '[{"id": "q1", "en": "A?", "item": "papers_history"}]'::jsonb))));
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000013') -> 'papers' -> 0 ->> 'asked' = '0', 'nothing asked in the last 24 hours');
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000f1') = '{"mark": "person", "code": "read", "enough": true, "why": "asked for this 3 times in a day already, and still missing: Two months"}',
  'asked 3 times before they sent: a person decides, also a day later');

-- 14: the read calls every paper right and only our own count finds the history short: the stop still says what is missing.
insert into public.rule values ('00000000-0000-4000-8000-000000000014', false, '[{"id": "papers_history", "label": "Two months", "done": false}]', null);
insert into public.proof_requests (id, user_id, items, files, status, created_by, sent_at, submitted_at, ai_read, ai_ask) values
 ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-000000000014', '[{"id": "papers_history", "kind": "proof", "label": "Two months"}]', '[{"item": "papers_history", "path": "p/one.jpg"}]', 'submitted', 'Papers rule',
  now() - interval '3 hours', now() - interval '1 hour', jsonb_build_object('at', now(), 'marks', '[{"item": "papers_history", "mark": "ok"}]'::jsonb), null);
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000f2') = '{"mark": "missing", "code": "history", "why": "the history is not the whole last month"}', 'asked once: missing, as before');
insert into public.proof_requests (id, user_id, items, status, created_by, sent_at) values
 ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-000000000014', '[{"id": "cf_bank", "kind": "proof", "label": "Bank"}]', 'open', 'A team member', now() - interval '2 hours'),
 ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-000000000014', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'open', 'A team member', now() - interval '90 minutes');
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000f2') = '{"mark": "person", "code": "history", "enough": true, "why": "asked for this 3 times in a day already, and still missing: the history is not the whole last month"}',
  'asked 3 times: a person decides, and the team still reads that the history is short');

-- 15: the stop counts the paper that is missing, not every paper of the link. The history was asked 3 times and is
--     right; the GScore is missing and was asked once.
insert into public.proof_requests (id, user_id, items, files, status, created_by, sent_at, submitted_at, ai_read) values
 ('00000000-0000-4000-8000-0000000000f5', '00000000-0000-4000-8000-000000000015', '[{"id": "papers_history", "kind": "proof", "label": "Two months"}, {"id": "papers_gscore", "kind": "proof", "label": "GScore"}]', '[]', 'submitted', 'Papers rule',
  now() - interval '3 hours', now() - interval '1 hour', jsonb_build_object('at', now(), 'marks', '[{"item": "papers_history", "mark": "ok"}, {"item": "papers_gscore", "mark": "missing"}]'::jsonb));
insert into public.proof_requests (id, user_id, items, status, created_by, sent_at) values
 ('00000000-0000-4000-8000-0000000000f6', '00000000-0000-4000-8000-000000000015', '[{"id": "cf_bank", "kind": "proof", "label": "Bank"}]', 'open', 'A team member', now() - interval '2 hours'),
 ('00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-000000000015', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'open', 'A team member', now() - interval '90 minutes');
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000f5') = '{"mark": "missing", "code": "read", "why": "something missing: GScore"}',
  'the history was asked 3 times, the GScore once: the app still asks for the GScore');
-- A question item (no paper of the rule) is missing: no stop, whatever was asked.
update public.proof_requests set items = '[{"id": "papers_history", "kind": "proof", "label": "Two months"}, {"id": "q", "kind": "question", "label": "Why?"}]',
  ai_read = jsonb_build_object('at', now(), 'marks', '[{"item": "papers_history", "mark": "ok"}, {"item": "q", "mark": "missing"}]'::jsonb) where id = '00000000-0000-4000-8000-0000000000f5';
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000f5') ->> 'mark' = 'missing', 'a question nobody answered: no stop');

-- 16: a question the writer tied to no item carries its own paper; an earnings paper counts for the payslips row.
insert into public.proof_requests (id, user_id, items, status, created_by, sent_at, submitted_at, ai_ask) values
 ('00000000-0000-4000-8000-0000000000f8', '00000000-0000-4000-8000-000000000016', '[{"id": "papers_payslips", "kind": "proof", "label": "Payslips"}]', 'submitted', 'Papers rule', now() - interval '3 days', now() - interval '2 hours',
  jsonb_build_object('at', now() - interval '1 hour', 'list', '[{"id": "q1", "en": "Please send your history.", "item": null, "paper": "papers_history"}]'::jsonb));
insert into public.income_documents (user_id, doc_type, questions, questions_asked_at) values
 ('00000000-0000-4000-8000-000000000016', 'freelance_earnings', '[{"id": "q1", "en": "More proof of pay?"}]', now() - interval '3 hours');
select pg_temp.ok((select array_agg(a.paper order by a.at) from app_private.paper_asks('00000000-0000-4000-8000-000000000016') a) = array['papers_payslips', 'papers_history'],
  'earnings paper = the payslips row; a question with its own paper counts for it');

-- 17: what they did on the loan form is in the list ("I have no electric bill" waits for a person), the medical bill
--     says so, and a link a person asked again is still open.
insert into public.rule values ('00000000-0000-4000-8000-000000000017', false,
  '[{"id": "papers_electric", "label": "Electric bill", "done": false, "state": "waiting_team"}, {"id": "papers_bill", "kind": "medical", "label": "The prescription or hospital bill", "done": false}]', null);
insert into public.proof_requests (id, user_id, items, status, created_by, created_at, sent_at, submitted_at, review, reviewed_at, reviewed_by) values
 ('00000000-0000-4000-8000-0000000000f9', '00000000-0000-4000-8000-000000000017', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'submitted', 'A team member',
  now() - interval '2 days', now() - interval '3 hours', now() - interval '1 hour', 'ask_again', now() - interval '3 hours' - interval '2 seconds', 'A team member');
create temp table s17 as select app_private.still_needed('00000000-0000-4000-8000-000000000017') as j;
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'state' = 'waiting_team' and j -> 'papers' -> 0 -> 'kind' = 'null' and j -> 'papers' -> 1 ->> 'kind' = 'medical'
  and j -> 'papers' -> 1 ->> 'state' = 'missing' and j ->> 'open_links' = '1' from s17), 'the form''s state, the kind, and a link a person asked again counts as open');

-- who may read it
select pg_temp.ok(has_function_privilege('service_role', 'public.still_needed_for(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.still_needed_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_still_needed(uuid)', 'execute') and not has_function_privilege('authenticated', 'app_private.still_needed(uuid)', 'execute'), 'grants');
do $$ begin perform public.admin_still_needed('00000000-0000-4000-8000-000000000001'); raise exception 'FAILED: not an admin got in'; exception when insufficient_privilege then null; end $$;
set t.admin = 'yes';
select pg_temp.ok(public.admin_still_needed('00000000-0000-4000-8000-000000000001') is not null, 'an admin reads it, others do not');
\endif

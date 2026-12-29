-- Checks for 20261230010000_still_needed (run by still_needed.sh). Made-up people and papers only.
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
create table public.proof_requests (id uuid primary key, user_id uuid, items jsonb, answers jsonb, files jsonb, status text default 'open', created_by text, sent_at timestamptz,
  submitted_at timestamptz, review text, reviewed_at timestamptz, reviewed_by text, ai_read jsonb, ai_ask jsonb, declined_at timestamptz, expires_at timestamptz default now() + interval '7 days');
create table public.rule (user_id uuid, pass boolean default false, papers jsonb, seen jsonb);
create function app_private.papers_rule_on() returns boolean language sql stable as $$ select true $$;
create function app_private.papers_pass(p uuid) returns boolean language sql stable as $$ select coalesce((select r.pass from public.rule r where r.user_id = p), false) $$;
create function app_private.papers_check(p uuid, text) returns jsonb language sql stable as $$ select r.papers from public.rule r where r.user_id = p $$;
create function app_private.history_two_months_seen(p uuid) returns jsonb language sql stable as $$ select r.seen from public.rule r where r.user_id = p $$;
create table public.days (user_id uuid, kind text, until date, day date);
create function app_private.history_days_list(p uuid) returns table (kind text, until date, day date) language sql stable as $$ select d.kind, d.until, d.day from public.days d where d.user_id = p $$;
create function app_private.papers_history_ok(uuid) returns boolean language sql stable as $$ select false $$;
create function app_private.paper_slips_full(uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.paper_link_state(uuid, text, boolean default false) returns jsonb language sql stable as $$ select case when $2 = 'papers_history' then '{"state": "not_enough"}'::jsonb end $$;
create function app_private.prescreen_reason(jsonb) returns text language sql immutable as $$ select '' $$;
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
select pg_temp.ok((select array_agg(k order by k) from s, jsonb_object_keys(j -> 'papers' -> 0) k) = array['account', 'asked', 'done', 'have', 'id', 'label', 'last_asked_at', 'missing', 'state'], 'the keys of a paper');
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'account' from s) = 'gcash' and (select j -> 'papers' -> 1 -> 'account' from s) = 'null', 'the account with the most days, only on the history');
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'asked' from s) = '4', 'the history: two links and two AI questions = 4, the old round and the question about something else are not in it');
select pg_temp.ok((select j -> 'papers' -> 0 -> 'missing' from s) = jsonb_build_array(jsonb_build_object('from', pg_temp.d(49), 'to', pg_temp.d(21)), jsonb_build_object('from', pg_temp.d(4), 'to', pg_temp.d(0))),
  'missing = the days between what we have, up to today');
select pg_temp.ok((select j -> 'papers' -> 0 ->> 'state' from s) = 'not_enough', 'the state of paper_link_state');
select pg_temp.ok((select j -> 'papers' -> 1 ->> 'asked' from s) = '1' and (select j -> 'papers' -> 1 -> 'missing' from s) = '[]', 'payslips: the question on the payslip, no days');
select pg_temp.ok((select j -> 'papers' -> 2 ->> 'asked' from s) = '1', 'the medical bill finds its own ask');
select pg_temp.ok((select (j ->> 'asked_24h')::int = 6 and jsonb_array_length(j -> 'asks') = 8 and j ->> 'open_links' = '2' from s), '8 lines asked in 6 moments (a link with two papers and a round of two questions count once each), both links open');
select pg_temp.ok((select j -> 'asks' -> 0 ->> 'by' from s) = 'team', 'newest first');

-- the stop
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000a1') = '{"mark": "person", "why": "asked for this 3 times in a day already: a person decides"}', 'asked 4 times: a person decides');
update public.proof_requests set sent_at = now() - interval '2 days', ai_ask = null where id = '00000000-0000-4000-8000-0000000000a1';
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000a1') ->> 'mark' = 'missing', 'asked once today: still missing');

-- 2: asked again by the app, and by a person; one month, nothing sent yet
insert into public.rule values ('00000000-0000-4000-8000-000000000002', false, '[{"id": "papers_history", "label": "One month", "done": false}]', null);
insert into public.proof_requests (id, user_id, items, created_by, sent_at, review, reviewed_at, reviewed_by) values
 ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000002', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'Papers rule', now() - interval '2 days', 'ask_again', now() - interval '1 hour', 'Papers ask again'),
 ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000002', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'A team member', now() - interval '2 days', 'ask_again', now() - interval '2 hours', 'A team member'),
 ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000002', '[{"id": "wallet", "kind": "proof", "label": "GCash"}]', 'Papers rule', now() - interval '2 days', 'ok', now() - interval '2 hours', 'Papers read clean');
select pg_temp.ok((select array_agg(a.by order by a.at) from app_private.paper_asks('00000000-0000-4000-8000-000000000002') a) = array['team', 'app'], 'ask again: by the app and by a person, a clean read is no ask');
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000002') -> 'papers' -> 0 -> 'missing' = jsonb_build_array(jsonb_build_object('from', pg_temp.d(29), 'to', pg_temp.d(0))), 'one month: the last 30 days');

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
update public.proof_requests set review = 'ask_again', reviewed_at = now() - interval '90 minutes', reviewed_by = 'Papers ask again' where id = '00000000-0000-4000-8000-0000000000c1';
select pg_temp.ok(app_private.link_mark('00000000-0000-4000-8000-0000000000c1') ->> 'mark' = 'person', 'a third ask the same day: a person decides');

-- 6: everything is here but today: nothing is missing that they could send.
insert into public.rule values ('00000000-0000-4000-8000-000000000006', false, jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'Two months', 'done', false, 'from', pg_temp.d(61))),
  jsonb_build_object('seen', jsonb_build_array(jsonb_build_object('from', pg_temp.d(61), 'to', pg_temp.d(1)))));
select pg_temp.ok(app_private.still_needed('00000000-0000-4000-8000-000000000006') -> 'papers' -> 0 -> 'missing' = '[]', 'only today is not shown: not asked for');

-- who may read it
select pg_temp.ok(has_function_privilege('service_role', 'public.still_needed_for(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.still_needed_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_still_needed(uuid)', 'execute') and not has_function_privilege('authenticated', 'app_private.still_needed(uuid)', 'execute'), 'grants');
do $$ begin perform public.admin_still_needed('00000000-0000-4000-8000-000000000001'); raise exception 'FAILED: not an admin got in'; exception when insufficient_privilege then null; end $$;
set t.admin = 'yes';
select pg_temp.ok(public.admin_still_needed('00000000-0000-4000-8000-000000000001') is not null, 'an admin reads it, others do not');
\endif

-- Checks for 20261230064000_papers_rule_stops (run by papers_rule_stops.sh, after the stand-ins of still_needed.test.sql
-- and the two migrations it tests). Made-up people and papers only. The papers rule's list is the stand-in table "rule".
\if :{?stand_ins}
alter table public.users add column messenger_psid text;
create table public.messenger_contacts (contact_id text primary key, team_typed_at timestamptz);
create table public.messenger_attachments (user_id uuid, skipped text, sent_at timestamptz, created_at timestamptz default now());
create table public.evidence_card_attempts (user_id uuid, created_at timestamptz default now());
create table public.borrower_statements (user_id uuid, submitted_at timestamptz);
alter table public.income_documents add column status text default 'done', add column decision text, add column verdict text,
  add column read_retry_at timestamptz, add column metrics jsonb, add column answers jsonb, add column created_at timestamptz default now();
alter table public.document_scans add column doc_type text, add column created_at timestamptz default now();
alter table public.pre_screenings add column id uuid, add column asks jsonb default '{}';
alter table public.loans add column on_hold_reason text;
-- A link as the rule makes it: its own id, nothing sent yet.
alter table public.proof_requests alter column id set default gen_random_uuid(), alter column sent_via drop default,
  alter column files set default '[]', alter column answers set default '{}',
  add column papers jsonb, add column pre_screening_id uuid, add column told_papers text[] default '{}', add column next_to uuid,
  add column funded_anyway_loan uuid, add column review_note text;
-- What would have gone to the server function, in order.
create table public.calls (seq serial, key text, id uuid);
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language plpgsql as $$
begin
  insert into public.calls (key, id) values (p_key, p_id);
  -- as proofRequests.ts sendProofRequest: the send leaves its time and its channels
  if p_key = 'proof_request_send' then update public.proof_requests set sent_at = now(), sent_via = '{push}' where id = p_id; end if;
end $$;
-- The clock of the test: "day" or "night" by the setting t.clock; without it, the live text of 2026-12-30.
create function app_private.proof_guard_daytime(p timestamptz) returns timestamptz language sql stable as $$
  select case
    when current_setting('t.clock', true) = 'day' then p
    when current_setting('t.clock', true) = 'night' then p + interval '1 hour'
    when extract(hour from p at time zone 'Asia/Manila') < 8
      then (date_trunc('day', p at time zone 'Asia/Manila') + interval '8 hours') at time zone 'Asia/Manila'
    when extract(hour from p at time zone 'Asia/Manila') >= 21
      then (date_trunc('day', p at time zone 'Asia/Manila') + interval '32 hours') at time zone 'Asia/Manila'
    else p
  end $$;
-- Their newest link holds the request: not reviewed, and not an open one that ran out (proof_link_holds without the funding).
create function app_private.papers_link_parks(p_user uuid) returns boolean language sql stable as $$
  select coalesce((select n.status <> 'reviewed' and not (n.status = 'open' and n.expires_at <= now())
                     from public.proof_requests n where n.user_id = p_user
                    order by coalesce(n.sent_at, n.created_at) desc, n.created_at desc limit 1), false) $$;
create function app_private.papers_forgotten(n public.proof_requests, p_papers jsonb, p_now timestamptz) returns boolean language sql stable as $$ select false $$;
-- As live on 2026-12-30.
create function app_private.papers_own_link(p public.proof_requests) returns boolean language sql stable set search_path = '' as $$
  select p.created_by is not distinct from 'Papers rule' and p.review is null and p.status in ('open', 'submitted')
    and coalesce(p.files, '[]'::jsonb) = '[]'::jsonb and coalesce(p.answers, '{}'::jsonb) = '{}'::jsonb
    and jsonb_typeof(p.items) = 'array'
    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
                    where coalesce(i->>'id', '') not like 'papers\_%' or (p.status = 'submitted' and i->>'waiting' is distinct from 'true'));
$$;
create function app_private.papers_items(p_papers jsonb, p_states text[], p_waiting boolean default false) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', coalesce(x->>'link_hint', x->>'hint'),
                                                                  'paper_kind', x->>'kind', 'waiting', case when p_waiting then true end)) order by o), '[]'::jsonb)
  from jsonb_array_elements(p_papers) with ordinality t(x, o) where x->>'state' = any(p_states);
$$;
create function app_private.papers_item_fresh(p_item jsonb, p_now jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select p_item || coalesce((select jsonb_build_object('hint', x->'hint') from jsonb_array_elements(p_now) x
                             where p_item->>'id' like 'papers\_%' and x->>'id' = p_item->>'id' and x->>'hint' is not null
                               and app_private.paper_of_item(x) = app_private.paper_of_item(p_item) limit 1), '{}'::jsonb);
$$;
-- The look of a sign-up, as 20261226000000 without the people it leaves out.
create function public.papers_look(p_pre_screening uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('on', true,
    'missing', coalesce(jsonb_agg(x -> 'label' order by o) filter (where x ->> 'state' in ('missing', 'not_enough')), '[]'::jsonb),
    'waiting', coalesce(jsonb_agg(x -> 'label' order by o) filter (where x ->> 'state' in ('reading', 'waiting_team')), '[]'::jsonb),
    'asked_before', exists (select 1 from public.proof_requests q where q.pre_screening_id = p_pre_screening))
  from public.pre_screenings s cross join lateral jsonb_array_elements(app_private.paper_states(s.user_id, '')) with ordinality t(x, o)
  where s.id = p_pre_screening $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u(k int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000001' || lpad(k::text, 2, '0'))::uuid $$;
create function pg_temp.links(k int) returns bigint language sql stable as $$ select count(*) from public.proof_requests q where q.user_id = pg_temp.u(k) $$;
create function pg_temp.calls(k int) returns text[] language sql stable as $$
  select coalesce(array_agg(c.key order by c.seq), '{}') from public.calls c join public.proof_requests q on q.id = c.id where q.user_id = pg_temp.u(k) $$;
-- their newest link
create function pg_temp.link(k int) returns public.proof_requests language sql stable as $$
  select q from public.proof_requests q where q.user_id = pg_temp.u(k) order by coalesce(q.sent_at, q.created_at) desc, q.created_at desc limit 1 $$;
create function pg_temp.rule(k int, p_papers jsonb) returns void language sql as $$
  delete from public.rule where user_id = pg_temp.u(k); insert into public.rule (user_id, papers) values (pg_temp.u(k), p_papers) $$;
-- One look of the rule. What it answered is read in the NEXT statement (a check in the same statement would not see its rows).
create temp table answer (id uuid);
create function pg_temp.ask(k int, p_pre uuid default null) returns void language sql as $$
  delete from answer; insert into answer select app_private.papers_ask(pg_temp.u(k), '', p_pre) $$;
create function pg_temp.answered() returns uuid language sql stable as $$ select id from answer $$;
create function pg_temp.ids(q public.proof_requests) returns text[] language sql stable as $$
  select array_agg(i ->> 'id' order by o) from jsonb_array_elements(q.items) with ordinality t(i, o) $$;
insert into public.users (id, market, messenger_psid) select pg_temp.u(k), 'PH', 'chat' || k from generate_series(1, 30) k;
\set HISTORY '{"id": "papers_history", "label": "One month of GCash or bank history", "hint": "The last 30 days", "state": "missing"}'
\set PAYSLIPS '{"id": "papers_payslips", "label": "Payslips for the whole month", "hint": "Paid twice a month? Send both payslips. A COE with your pay also works", "state": "missing"}'
\set BILL '{"id": "papers_bill", "label": "The bill", "hint": "A photo of the bill this loan will pay", "state": "missing"}'
set t.clock = 'day';

-- ── as before: daytime, nothing unread, nobody of the team in the chat ──
-- 1: two papers missing: one link, sent once.
select pg_temp.rule(1, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
select pg_temp.ask(1);
select pg_temp.ok(pg_temp.answered() = (pg_temp.link(1)).id and (pg_temp.link(1)).status = 'open' and jsonb_array_length((pg_temp.link(1)).items) = 2 and pg_temp.calls(1) = array['proof_request_send'],
  'missing papers: one open link with both, sent once');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(1)) is null, 'nothing stops the ask');
select pg_temp.ask(1);
select pg_temp.ok(pg_temp.links(1) = 1 and pg_temp.calls(1) = array['proof_request_send'], 'a second look: the same link, no second message');

-- ── a file of theirs is not read yet ──
-- 2: a photo waits for the reader (the "waits for Claude" line: failed, with a time to try again).
select pg_temp.rule(2, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
insert into public.income_documents (user_id, status, read_retry_at, created_at) values (pg_temp.u(2), 'failed', now() + interval '1 hour', now() - interval '40 minutes');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(2)) = 'unread', 'a file waits to be read');
select pg_temp.ask(2);
select pg_temp.ok(pg_temp.answered() = (pg_temp.link(2)).id and (pg_temp.link(2)).status = 'submitted' and (pg_temp.link(2)).sent_via is null and pg_temp.calls(2) = '{}',
  'the rule files its own link: nothing sent to them, the team is not told');
select pg_temp.ok((select bool_and(i ->> 'waiting' = 'true' and i ->> 'later' = 'unread') and count(*) = 2 from jsonb_array_elements((pg_temp.link(2)).items) i), 'both rows wait, marked later');
select pg_temp.ok(app_private.papers_own_link(pg_temp.link(2)) and app_private.papers_link_parks(pg_temp.u(2)), 'it is the rule''s own link and it holds the request');
select pg_temp.ok((select count(*) from app_private.paper_asks(pg_temp.u(2))) = 0, 'not counted as an ask');
select pg_temp.ask(2);
select pg_temp.ok(pg_temp.answered() is null and pg_temp.links(2) = 1 and pg_temp.calls(2) = '{}', 'still unread: nothing changes');
-- read: the history is here now, the payslips are still missing
update public.income_documents set status = 'done', read_retry_at = null where user_id = pg_temp.u(2);
select pg_temp.rule(2, jsonb_build_array(:'HISTORY'::jsonb || '{"state": "done", "done": true}', :'PAYSLIPS'::jsonb));
select pg_temp.ask(2);
select pg_temp.ok(pg_temp.answered() = (pg_temp.link(2)).id and pg_temp.links(2) = 1, 'read: the same link is opened');
select pg_temp.ok((pg_temp.link(2)).status = 'open' and (pg_temp.link(2)).submitted_at is null and pg_temp.calls(2) = array['proof_request_send'], 'open and sent now');
select pg_temp.ok((select count(*) = 1 and bool_and(i ->> 'id' = 'papers_payslips' and not i ? 'waiting' and not i ? 'later' and i ? 'added_at') from jsonb_array_elements((pg_temp.link(2)).items) i),
  'only the paper still missing is on it, with no mark left');
select pg_temp.ok((select count(distinct (a.ref, a.at)) from app_private.paper_asks(pg_temp.u(2)) a) = 1, 'one ask, counted at the real send');
-- 3: what counts as "not read yet"
insert into public.income_documents (user_id, status, read_retry_at, created_at) values (pg_temp.u(3), 'failed', now(), now() - interval '13 hours');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(3)) is null, '13 hours old: not waited for');
insert into public.income_documents (user_id, status, created_at) values (pg_temp.u(3), 'pending', now() - interval '1 minute');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(3)) = 'unread', 'a file being read');
update public.income_documents set status = 'failed' where user_id = pg_temp.u(3) and status = 'pending';
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(3)) is null, 'given up (failed, no time to try again): not waited for');
update public.income_documents set status = 'pending', decision = 'approved' where user_id = pg_temp.u(3) and created_at > now() - interval '1 hour';
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(3)) is null, 'a person decided it already');
-- 4: files coming in on Messenger right now; one that was left out (not a paper) does not count.
insert into public.messenger_attachments (user_id, skipped, sent_at) values (pg_temp.u(4), 'not_relevant', now() - interval '2 minutes');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(4)) is null, 'a photo we left out');
insert into public.messenger_attachments (user_id, sent_at) values (pg_temp.u(4), now() - interval '5 minutes');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(4)) = 'unread', 'a file sent in the chat 5 minutes ago');
update public.messenger_attachments set sent_at = now() - interval '20 minutes' where user_id = pg_temp.u(4);
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(4)) is null, '20 minutes ago: not waited for');

-- ── the team is writing with them, or it is night ──
-- 5: a person of the team wrote 30 minutes ago.
select pg_temp.rule(5, jsonb_build_array(:'PAYSLIPS'::jsonb));
insert into public.messenger_contacts values ('chat5', now() - interval '30 minutes');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(5)) = 'team', 'the team is in the chat');
select pg_temp.ask(5);
select pg_temp.ok((pg_temp.link(5)).status = 'submitted' and (pg_temp.link(5)).items -> 0 ->> 'later' = 'team' and pg_temp.calls(5) = '{}', 'filed, nothing sent');
update public.messenger_contacts set team_typed_at = now() - interval '3 hours' where contact_id = 'chat5';
select pg_temp.ask(5);
select pg_temp.ok(pg_temp.links(5) = 1 and (pg_temp.link(5)).status = 'open' and pg_temp.calls(5) = array['proof_request_send'], 'two hours after their last message: opened and sent');
-- 6: night. An open link they already have gets no new paper and no message; what we have is kept up to date.
select pg_temp.rule(6, jsonb_build_array(:'HISTORY'::jsonb));
select pg_temp.ask(6);
select pg_temp.rule(6, jsonb_build_array(:'HISTORY'::jsonb, :'BILL'::jsonb));
set t.clock = 'night';
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(6)) = 'night', 'night');
select pg_temp.ask(6);
select pg_temp.ok(pg_temp.answered() is null and pg_temp.links(6) = 1 and jsonb_array_length((pg_temp.link(6)).items) = 1 and pg_temp.calls(6) = array['proof_request_send'], 'night: the link they have is left as it is');
select pg_temp.ok(jsonb_array_length((pg_temp.link(6)).papers) = 2, 'what we have is kept up to date on it');
set t.clock = 'day';
select pg_temp.ask(6);
select pg_temp.ok(jsonb_array_length((pg_temp.link(6)).items) = 2 and pg_temp.calls(6) = array['proof_request_send', 'proof_request_send'], 'morning: the bill is added and they are told');
-- the real hours: 8:00 to 20:59 in Manila
reset t.clock;
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(1), '2026-12-29 21:32+08') = 'night' and app_private.papers_ask_wait(pg_temp.u(1), '2026-12-30 00:01+08') = 'night'
  and app_private.papers_ask_wait(pg_temp.u(1), '2026-12-30 07:59+08') = 'night', '21:32, 00:01 and 7:59 in Manila: night');
select pg_temp.ok(app_private.papers_ask_wait(pg_temp.u(1), '2026-12-30 08:00+08') is null and app_private.papers_ask_wait(pg_temp.u(1), '2026-12-30 20:59+08') is null, '8:00 and 20:59: day');
-- 7: night, and their only link ran out, so nothing holds the request: the rule files its own.
select pg_temp.rule(7, jsonb_build_array(:'HISTORY'::jsonb));
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, expires_at) values
  (pg_temp.u(7), '[{"id": "work", "kind": "proof", "label": "Proof of work"}]', 'open', 'A team member', now() - interval '8 days', '{push}', now() - interval '1 day');
set t.clock = 'night';
select pg_temp.ask(7);
select pg_temp.ok(pg_temp.answered() is not null and pg_temp.links(7) = 2 and app_private.papers_link_parks(pg_temp.u(7)) and pg_temp.calls(7) = '{}', 'night, nothing holds the request: filed, held, nothing sent');
set t.clock = 'day';

-- ── asked for 3 times already ──
-- 8: the history was asked for by three links today (two of the team) and they sent nothing since.
select pg_temp.rule(8, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, review, reviewed_at, reviewed_by) values
  (pg_temp.u(8), '[{"id": "wallet", "kind": "proof", "label": "GCash history"}]', 'reviewed', 'A team member', now() - interval '5 hours', '{push}', 'ok', now() - interval '4 hours', 'Papers rule'),
  (pg_temp.u(8), '[{"id": "cf_bank", "kind": "proof", "label": "Bank history"}]', 'reviewed', 'A team member', now() - interval '3 hours', '{push}', 'ok', now() - interval '2 hours', 'Papers rule'),
  (pg_temp.u(8), '[{"id": "papers_history", "kind": "proof", "label": "One month of GCash or bank history"}]', 'reviewed', 'Papers rule', now() - interval '1 hour', '{push}', 'ok', now() - interval '30 minutes', 'Papers rule');
select pg_temp.ask(8);
select pg_temp.ok(pg_temp.links(8) = 4 and (select count(*) = 1 and bool_and(i ->> 'id' = 'papers_payslips') from jsonb_array_elements((pg_temp.link(8)).items) i) and pg_temp.calls(8) = array['proof_request_send'],
  'a link with the payslips only: the history is not asked a fourth time');
-- the payslips come in: only the history is left, asked enough. The rule's open link is filed for a person.
select pg_temp.rule(8, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb || '{"state": "done", "done": true}'));
select pg_temp.ask(8);
select pg_temp.ok(pg_temp.answered() = (pg_temp.link(8)).id and pg_temp.links(8) = 4 and (pg_temp.link(8)).status = 'submitted' and pg_temp.calls(8) = array['proof_request_send', 'papers_waiting'],
  'the same link, filed for a person, the team is told');
select pg_temp.ok((select count(*) = 1 and bool_and(i ->> 'id' = 'papers_history' and i ->> 'waiting' = 'true' and i ->> 'enough' = 'true') from jsonb_array_elements((pg_temp.link(8)).items) i), 'the history waits for a person, marked enough');
select pg_temp.ask(8);
select pg_temp.ok(pg_temp.answered() is null and pg_temp.calls(8) = array['proof_request_send', 'papers_waiting'], 'the next look: nothing more');
-- they send something: the count runs from one day before their send, so this paper is still stopped
insert into public.income_documents (user_id, status, created_at) values (pg_temp.u(8), 'done', now() - interval '1 minute');
select pg_temp.ok(app_private.papers_last_send(pg_temp.u(8)) > now() - interval '5 minutes', 'their newest send');
select pg_temp.ask(8);
select pg_temp.ok(pg_temp.answered() is null and (pg_temp.link(8)).status = 'submitted', 'asked 3 times in the day before their send: still a person');
-- 9: asked for 3 times, and its row is on a link of the rule that is still open, next to a paper that may be asked:
-- the row stays where they have it, the new paper is added, they are told about the new one only.
select pg_temp.rule(9, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
select pg_temp.ask(9);
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, review, reviewed_at, reviewed_by) values
  (pg_temp.u(9), '[{"id": "wallet", "kind": "proof", "label": "GCash history"}]', 'reviewed', 'A team member', now() - interval '5 hours', '{push}', 'ok', now() - interval '4 hours', 'Papers rule'),
  (pg_temp.u(9), '[{"id": "cf_bank", "kind": "proof", "label": "Bank history"}]', 'reviewed', 'A team member', now() - interval '3 hours', '{push}', 'ok', now() - interval '2 hours', 'Papers rule');
select pg_temp.rule(9, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb, :'BILL'::jsonb));
select pg_temp.ask(9);
select pg_temp.ok((select array_agg(i ->> 'id' order by o) from jsonb_array_elements((pg_temp.link(9)).items) with ordinality t(i, o)) = array['papers_history', 'papers_payslips', 'papers_bill'],
  'the history row stays on the link they have, the bill is added');
select pg_temp.ok((select bool_and((i ? 'added_at') = (i ->> 'id' = 'papers_bill')) from jsonb_array_elements((pg_temp.link(9)).items) i) and pg_temp.calls(9) = array['proof_request_send', 'proof_request_send'], 'only the bill is new');
-- 15: the third ask is the rule's own link, still open with that paper on it: it stays open, so they can answer it.
select pg_temp.rule(15, jsonb_build_array(:'HISTORY'::jsonb));
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, review, reviewed_at, reviewed_by) values
  (pg_temp.u(15), '[{"id": "wallet", "kind": "proof", "label": "GCash history"}]', 'reviewed', 'A team member', now() - interval '5 hours', '{push}', 'ok', now() - interval '4 hours', 'Papers rule'),
  (pg_temp.u(15), '[{"id": "cf_bank", "kind": "proof", "label": "Bank history"}]', 'reviewed', 'A team member', now() - interval '3 hours', '{push}', 'ok', now() - interval '2 hours', 'Papers rule');
select pg_temp.ask(15);
select pg_temp.ok((pg_temp.link(15)).status = 'open' and pg_temp.calls(15) = array['proof_request_send'], 'asked twice before: the rule asks the third time');
select pg_temp.ask(15);
select pg_temp.ok(pg_temp.answered() is null and (pg_temp.link(15)).status = 'open' and jsonb_array_length((pg_temp.link(15)).items) = 1 and pg_temp.calls(15) = array['proof_request_send'],
  'three asks now, its own among them: that link stays open with the paper on it, nothing more is sent');
-- 16: night: the payslips wait for later, next to the history they were asked for 3 times. In the morning the payslips are
-- here: only the history is left, so the link the rule kept is given to a person now, once.
select pg_temp.rule(16, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
insert into public.proof_requests (user_id, items, status, created_by, created_at, sent_at, sent_via, review, reviewed_at, reviewed_by)
  select pg_temp.u(16), '[{"id": "wallet", "kind": "proof", "label": "GCash history"}]', 'reviewed', 'A team member', now() - k * interval '1 hour', now() - k * interval '1 hour', '{push}', 'ok', now() - interval '30 minutes', 'Papers rule'
    from generate_series(1, 3) k;
set t.clock = 'night';
select pg_temp.ask(16);
set t.clock = 'day';
select pg_temp.ok((select array_agg(coalesce(i ->> 'later', 'enough') order by o) from jsonb_array_elements((pg_temp.link(16)).items) with ordinality t(i, o)) = array['night', 'enough'] and pg_temp.calls(16) = '{}',
  'night: one paper kept for later, one asked 3 times, nobody told yet');
select pg_temp.rule(16, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb || '{"state": "done", "done": true}'));
select pg_temp.ask(16);
select pg_temp.ok(pg_temp.answered() = (pg_temp.link(16)).id and (pg_temp.link(16)).status = 'submitted' and jsonb_array_length((pg_temp.link(16)).items) = 1
  and not (pg_temp.link(16)).items -> 0 ? 'later' and pg_temp.calls(16) = array['papers_waiting'], 'the paper kept for later came in: the team is told about the one asked 3 times');
select pg_temp.ask(16);
select pg_temp.ok(pg_temp.answered() is null and pg_temp.calls(16) = array['papers_waiting'], 'told once');
-- 17: the same link with two papers on it; the payslips come in another way: their row goes, silently.
select pg_temp.rule(17, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, review, reviewed_at, reviewed_by) values
  (pg_temp.u(17), '[{"id": "wallet", "kind": "proof", "label": "GCash history"}]', 'reviewed', 'A team member', now() - interval '5 hours', '{push}', 'ok', now() - interval '4 hours', 'Papers rule'),
  (pg_temp.u(17), '[{"id": "cf_bank", "kind": "proof", "label": "Bank history"}]', 'reviewed', 'A team member', now() - interval '3 hours', '{push}', 'ok', now() - interval '2 hours', 'Papers rule');
select pg_temp.ask(17);
create temp table was as select (pg_temp.link(17)).sent_at as at;
select pg_temp.rule(17, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb || '{"state": "done", "done": true}'));
select pg_temp.ask(17);
select pg_temp.ok((pg_temp.link(17)).status = 'open' and pg_temp.ids(pg_temp.link(17)) = array['papers_history'] and (pg_temp.link(17)).papers -> 1 ->> 'state' = 'done'
  and (pg_temp.link(17)).sent_at = (select at from was) and pg_temp.calls(17) = array['proof_request_send'],
  'three asks, then a paper on that link comes in: it is off the link, nothing is sent, no time moves');

-- ── a wait, and they have an open link ──
-- 18: a file is unread, and a paper of their open link came in another way: off the link now, not when the wait is over.
select pg_temp.rule(18, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
select pg_temp.ask(18);
insert into public.income_documents (user_id, status, created_at) values (pg_temp.u(18), 'pending', now() - interval '10 minutes');
select pg_temp.rule(18, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb || '{"state": "done", "done": true}'));
select pg_temp.ask(18);
select pg_temp.ok(pg_temp.links(18) = 1 and (pg_temp.link(18)).status = 'open' and pg_temp.ids(pg_temp.link(18)) = array['papers_history'] and (pg_temp.link(18)).papers -> 1 ->> 'state' = 'done'
  and pg_temp.calls(18) = array['proof_request_send'], 'waiting: a paper we hold is off their open link, nothing is sent');
-- all they were asked for is here, and another paper is missing: no empty link, it is kept for later and not counted as an ask
select pg_temp.rule(18, jsonb_build_array(:'HISTORY'::jsonb || '{"state": "done", "done": true}', :'BILL'::jsonb));
select pg_temp.ask(18);
select pg_temp.ok(pg_temp.links(18) = 1 and (pg_temp.link(18)).status = 'submitted' and pg_temp.ids(pg_temp.link(18)) = array['papers_bill'] and (pg_temp.link(18)).items -> 0 ->> 'later' = 'unread'
  and app_private.papers_link_parks(pg_temp.u(18)) and pg_temp.calls(18) = array['proof_request_send'], 'waiting, and nothing on their link is wanted any more: the same link is kept for later');
select pg_temp.ok(not exists (select 1 from app_private.paper_asks(pg_temp.u(18)) a where a.paper = 'papers_bill'), 'the paper kept for later is no ask yet');
update public.income_documents set status = 'done' where user_id = pg_temp.u(18);
select pg_temp.ask(18);
select pg_temp.ok(pg_temp.links(18) = 1 and (pg_temp.link(18)).status = 'open' and pg_temp.ids(pg_temp.link(18)) = array['papers_bill'] and pg_temp.calls(18) = array['proof_request_send', 'proof_request_send'],
  'read: that link is opened and they are told about the new paper');
-- 19: night; their open link is not their newest one (a newer link of the team was reviewed), so it does not hold the request.
select pg_temp.rule(19, jsonb_build_array(:'HISTORY'::jsonb));
select pg_temp.ask(19);
update public.proof_requests set sent_at = now() - interval '6 hours', created_at = now() - interval '6 hours' where user_id = pg_temp.u(19);
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, review, reviewed_at, reviewed_by) values
  (pg_temp.u(19), '[{"id": "work", "kind": "proof", "label": "Proof of work"}]', 'reviewed', 'A team member', now() - interval '2 hours', '{push}', 'ok', now() - interval '1 hour', 'A team member');
select pg_temp.ok(not app_private.papers_link_parks(pg_temp.u(19)), 'nothing holds the request');
set t.clock = 'night';
select pg_temp.ask(19);
set t.clock = 'day';
select pg_temp.ok(pg_temp.answered() is null and pg_temp.links(19) = 2 and (pg_temp.link(19)).status = 'open' and pg_temp.ids(pg_temp.link(19)) = array['papers_history']
  and app_private.papers_link_parks(pg_temp.u(19)) and pg_temp.calls(19) = array['proof_request_send'], 'night: the open link holds the request, no second link, nothing sent');
select pg_temp.ask(19);
select pg_temp.ok(pg_temp.links(19) = 2 and pg_temp.calls(19) = array['proof_request_send'], 'morning: they were told already, no second message');
select pg_temp.ok((select count(distinct (a.ref, a.at)) from app_private.paper_asks(pg_temp.u(19)) a where a.paper = 'papers_history') = 1, 'one ask');
select pg_temp.rule(19, jsonb_build_array(:'HISTORY'::jsonb, :'BILL'::jsonb));
select pg_temp.ask(19);
select pg_temp.ok(pg_temp.links(19) = 2 and pg_temp.ids(pg_temp.link(19)) = array['papers_history', 'papers_bill'] and (select array_agg(i ? 'added_at' order by o) from jsonb_array_elements((pg_temp.link(19)).items) with ordinality t(i, o)) = array[false, true]
  and pg_temp.calls(19) = array['proof_request_send', 'proof_request_send'], 'a new paper is added to that link and only that one is told');
-- 23: the same at night, but they were funded anyway on that link: a later request is asked anew, so a link is filed.
select pg_temp.rule(23, jsonb_build_array(:'HISTORY'::jsonb));
select pg_temp.ask(23);
update public.proof_requests set sent_at = now() - interval '6 hours', created_at = now() - interval '6 hours', funded_anyway_loan = gen_random_uuid() where user_id = pg_temp.u(23);
insert into public.proof_requests (user_id, items, status, created_by, sent_at, sent_via, review, reviewed_at, reviewed_by) values
  (pg_temp.u(23), '[{"id": "work", "kind": "proof", "label": "Proof of work"}]', 'reviewed', 'A team member', now() - interval '2 hours', '{push}', 'ok', now() - interval '1 hour', 'A team member');
set t.clock = 'night';
select pg_temp.ask(23);
set t.clock = 'day';
select pg_temp.ask(23);
select pg_temp.ok(pg_temp.links(23) = 3 and pg_temp.calls(23) = array['proof_request_send', 'proof_request_send'], 'funded anyway before: the later request is asked in the morning, once');
-- 10: asks of an earlier request do not stop a new one.
select pg_temp.rule(10, jsonb_build_array(:'HISTORY'::jsonb));
insert into public.proof_requests (user_id, items, status, created_by, created_at, sent_at, sent_via, review, reviewed_at, reviewed_by)
  select pg_temp.u(10), '[{"id": "wallet", "kind": "proof", "label": "GCash history"}]', 'reviewed', 'A team member', now() - interval '10 days', now() - interval '9 days' - k * interval '1 hour', '{push}', 'ok', now() - interval '9 days', 'Papers rule'
    from generate_series(1, 3) k;
select pg_temp.ok(app_private.papers_last_send(pg_temp.u(10)) between now() - interval '7 days 1 minute' and now() - interval '7 days' + interval '1 minute', 'never sent anything: the count goes back a week and a day, no further');
select pg_temp.ask(10);
select pg_temp.ok((pg_temp.link(10)).status = 'open' and pg_temp.calls(10) = array['proof_request_send'], 'asked 3 times 9 days ago: asked as anyone');
-- a link the rule only filed is no send of theirs; a link they sent files on is
select pg_temp.ok(app_private.papers_last_send(pg_temp.u(7)) < now() - interval '6 days', 'the rule''s filed link is not their send');
update public.proof_requests set submitted_at = now() - interval '2 hours', files = '[{"item": "papers_history", "path": "a/b.jpg"}]' where id = (pg_temp.link(10)).id;
select pg_temp.ok(app_private.papers_last_send(pg_temp.u(10)) between now() - interval '121 minutes' and now() - interval '119 minutes', 'a link they sent files on');

-- ── half of the payslips ──
-- 11: their newest payslip is half a month and says which one is missing.
select pg_temp.rule(11, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
insert into public.income_documents (user_id, doc_type, status, metrics, questions, created_at) values
  (pg_temp.u(11), 'payslip', 'done', '{"pay_month": {"status": "part", "count": 1}}',
   '[{"id": "p0", "en": "We have your payslip for Dec 16–31. We still need the one for Dec 1–15. No payslip for those days? Just tell us why."}, {"id": "p1", "en": "Is this your newest payslip?"}]', now() - interval '2 hours');
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(11)) = 'We have your payslip for Dec 16–31. We still need the one for Dec 1–15. No payslip for those days? Just tell us why.', 'the words of the payslip itself');
select pg_temp.ask(11);
select pg_temp.ok((select i ->> 'hint' from jsonb_array_elements((pg_temp.link(11)).items) i where i ->> 'id' = 'papers_payslips') = app_private.payslip_half_words(pg_temp.u(11))
  and (select i ->> 'label' from jsonb_array_elements((pg_temp.link(11)).items) i where i ->> 'id' = 'papers_payslips') = 'Payslips for the whole month', 'the row says which payslip we have and which one is missing; its name stays');
select pg_temp.ok((select i ->> 'hint' from jsonb_array_elements((pg_temp.link(11)).items) i where i ->> 'id' = 'papers_history') = 'The last 30 days', 'the other row keeps its own words');
-- a newer payslip with other days: the row on the link they have follows, with no second message
insert into public.income_documents (user_id, doc_type, status, metrics, questions, created_at) values
  (pg_temp.u(11), 'payslip', 'done', '{"pay_month": {"status": "part", "count": 1}}',
   '[{"id": "p0", "en": "We have your payslips for Dec 11–15 and Dec 16–31. If you are paid twice a month, please send the other payslip too, so we can count your full month."}]', now() - interval '1 minute');
select pg_temp.ask(11);
select pg_temp.ok((select i ->> 'hint' from jsonb_array_elements((pg_temp.link(11)).items) i where i ->> 'id' = 'papers_payslips') like 'We have your payslips for Dec 11–15 and Dec 16–31. If you are paid twice a month%'
  and pg_temp.calls(11) = array['proof_request_send'], 'the newest payslip''s words, with no second message');
-- 12: when the words are not used
insert into public.income_documents (user_id, doc_type, status, metrics, questions, created_at) values
  (pg_temp.u(12), 'payslip', 'done', '{"pay_month": {"status": "part", "count": 1}}', '[{"id": "p0", "en": "Got your payslip. If you are paid twice a month, please send the other payslip too, so we can count your full month."}]', now() - interval '2 hours');
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) is null, 'no days in it: the rule''s own words stay');
update public.income_documents set questions = '[{"id": "p0", "en": "We already have your payslip for Nov 21–Dec 5, so please don’t send it again. We still need the one for Nov 6–20. No payslip for those days? Just tell us why."}]' where user_id = pg_temp.u(12);
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) like 'We already have your payslip for Nov 21–Dec 5, so please don’t send it again.%', 'sent twice: the "already" sentence');
update public.income_documents set answers = '[{"id": "p0", "a": "I am paid once a month"}]' where user_id = pg_temp.u(12);
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) is null, 'they answered it: the team has it');
update public.income_documents set answers = null, metrics = '{"pay_month": {"status": "full", "count": 2}}' where user_id = pg_temp.u(12);
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) is null, 'a whole month');
update public.income_documents set metrics = '{"pay_month": {"status": "part", "count": 1}}' where user_id = pg_temp.u(12);
insert into public.document_scans (user_id, origin, doc_type) values (pg_temp.u(12), 'proof_request', 'payslip');
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) is null, 'a payslip came on a link since');
delete from public.document_scans where user_id = pg_temp.u(12);
update public.income_documents set created_at = now() - interval '15 days' where user_id = pg_temp.u(12);
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) is null, 'older than two weeks');
update public.income_documents set created_at = now() - interval '1 hour', questions = '[{"id": "p0", "en": "We have your payslip for Dec 1–15. We still need the one for Dec 16–31. No payslip for those days? Just tell us why. And one thing more."}]' where user_id = pg_temp.u(12);
select pg_temp.ok(app_private.payslip_half_words(pg_temp.u(12)) is null, 'only the two sentences we know');
-- 13: an earnings row is never given payslip words
select pg_temp.rule(13, jsonb_build_array('{"id": "papers_payslips", "label": "Proof of what you earn", "hint": "Your earnings or payout screen", "state": "missing"}'::jsonb));
insert into public.income_documents (user_id, doc_type, status, metrics, questions, created_at) values
  (pg_temp.u(13), 'payslip', 'done', '{"pay_month": {"status": "part", "count": 1}}', '[{"id": "p0", "en": "We have your payslip for Dec 16–31. We still need the one for Dec 1–15. No payslip for those days? Just tell us why."}]', now() - interval '2 hours');
select pg_temp.ask(13);
select pg_temp.ok((pg_temp.link(13)).items -> 0 ->> 'hint' = 'Your earnings or payout screen', 'the earnings row keeps its words');

-- ── "Looks good" on a link the rule only kept for later ──
select pg_temp.rule(14, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb || '{"state": "waiting_team"}'));
set t.clock = 'night';
select pg_temp.ask(14);
set t.clock = 'day';
select pg_temp.ok((select array_agg(coalesce(i ->> 'later', 'sent') order by o) from jsonb_array_elements((pg_temp.link(14)).items) with ordinality t(i, o)) = array['night', 'sent'] and pg_temp.calls(14) = '{}',
  'one row kept for later, one they sent; no post to the team while it is only kept');
select pg_temp.ok(app_private.paper_link_ok(pg_temp.u(14)) = '{}', 'nothing reviewed yet');
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'A team member' where user_id = pg_temp.u(14);
select pg_temp.ok(app_private.paper_link_ok(pg_temp.u(14)) = array['papers_payslips'], 'a tap on "Looks good": the paper they sent counts, the one we never got does not');
-- a paper asked 3 times is a person's decision: "Looks good" settles it
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'A team member' where id = (pg_temp.link(8)).id;
select pg_temp.ok('papers_history' = any(app_private.paper_link_ok(pg_temp.u(8))), 'asked 3 times, a person says it is fine: settled');

-- ── a sign-up ──
-- 20: a file unread: no link, the mark for the sweep, and an answer that keeps the team's card quiet and stops the automatic yes.
select pg_temp.rule(20, jsonb_build_array(:'HISTORY'::jsonb, :'PAYSLIPS'::jsonb));
insert into public.pre_screenings (id, user_id, intake) values ('00000000-0000-4000-8000-0000000002a0', pg_temp.u(20), '{}');
insert into public.income_documents (user_id, status, created_at) values (pg_temp.u(20), 'pending', now() - interval '10 minutes');
create temp table a as select public.papers_for_prescreen('00000000-0000-4000-8000-0000000002a0') as j;
select pg_temp.ok((select j ->> 'later' = 'unread' and j ->> 'asked' = 'false' and j ->> 'asked_before' = 'true' and jsonb_array_length(j -> 'missing') = 2 and j -> 'proof_id' = 'null' from a), 'kept for later: still missing, nothing asked');
select pg_temp.ok(pg_temp.links(20) = 0, 'no link');
select pg_temp.ok((select asks -> '_papers_morning' from public.pre_screenings where id = '00000000-0000-4000-8000-0000000002a0') = '["One month of GCash or bank history", "Payslips for the whole month"]', 'the mark the sweep reads');
-- the sweep takes the mark off and asks again: still unread, so it is set again
update public.pre_screenings set asks = '{"other": 1}' where id = '00000000-0000-4000-8000-0000000002a0';
do $$ begin perform public.papers_for_prescreen('00000000-0000-4000-8000-0000000002a0'); end $$;
select pg_temp.ok((select asks ? '_papers_morning' and asks ? 'other' from public.pre_screenings where id = '00000000-0000-4000-8000-0000000002a0'), 'set again, the other marks stay');
-- read: asked now, as before
update public.income_documents set status = 'done' where user_id = pg_temp.u(20);
update public.pre_screenings set asks = '{}' where id = '00000000-0000-4000-8000-0000000002a0';
drop table a; create temp table a as select public.papers_for_prescreen('00000000-0000-4000-8000-0000000002a0') as j;
select pg_temp.ok((select j ->> 'asked' = 'true' and j ->> 'asked_before' = 'false' and not j ? 'later' from a) and (pg_temp.link(20)).pre_screening_id = '00000000-0000-4000-8000-0000000002a0'
  and pg_temp.calls(20) = array['proof_request_send'], 'read: one link, sent');
select pg_temp.ok((select asks from public.pre_screenings where id = '00000000-0000-4000-8000-0000000002a0') = '{}', 'no mark');
drop table a; create temp table a as select public.papers_for_prescreen('00000000-0000-4000-8000-0000000002a0') as j;
select pg_temp.ok((select j ->> 'asked' = 'false' and j ->> 'asked_before' = 'true' from a) and pg_temp.calls(20) = array['proof_request_send'], 'once per sign-up, as before');
-- 21: night, and nothing missing but a paper they sent that waits: filed and told as before (the wait is only for asks).
select pg_temp.rule(21, jsonb_build_array(:'HISTORY'::jsonb || '{"state": "waiting_team"}'));
insert into public.pre_screenings (id, user_id, intake) values ('00000000-0000-4000-8000-0000000002a1', pg_temp.u(21), '{}');
set t.clock = 'night';
do $$ begin perform public.papers_for_prescreen('00000000-0000-4000-8000-0000000002a1'); end $$;
set t.clock = 'day';
select pg_temp.ok((pg_temp.link(21)).status = 'submitted' and pg_temp.calls(21) = array['papers_waiting'] and not (pg_temp.link(21)).items -> 0 ? 'later', 'a paper they sent waits for a person: filed and told as before, at any hour');
-- 22: the rule itself, called for a sign-up at night: nothing (there is no request to hold).
select pg_temp.rule(22, jsonb_build_array(:'HISTORY'::jsonb));
set t.clock = 'night';
select pg_temp.ask(22, '00000000-0000-4000-8000-0000000002a2');
set t.clock = 'day';
select pg_temp.ok(pg_temp.answered() is null and pg_temp.links(22) = 0, 'a sign-up at night: no link');

-- ── who may call ──
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.papers_ask_wait(uuid, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'app_private.papers_last_send(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.payslip_half_words(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paper_link_ok(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.papers_ask(uuid, text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.papers_for_prescreen(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.papers_for_prescreen(uuid)', 'execute'), 'only the server');
\endif

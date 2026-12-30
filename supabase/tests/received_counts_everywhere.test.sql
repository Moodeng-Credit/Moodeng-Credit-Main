-- Checks for 20261230080000_received_counts_everywhere (run by received_counts_everywhere.sh). Made-up people and papers only.
-- paper_states and still_needed are the real ones; the rule's list, a team link's state and the days of a history are stand-ins.
\if :{?stand_ins}
-- The stand-in of still_needed.test.sql: the real one takes its place.
drop function app_private.paper_states(uuid, text);
alter table public.income_documents add column status text not null default 'pending', add column files jsonb default '[{"path": "a"}]', add column note text,
  add column verdict text, add column resend_reason text, add column decision text, add column extracted jsonb, add column metrics jsonb,
  add column answers jsonb, add column error text, add column read_retry_at timestamptz, add column password_at timestamptz, add column created_at timestamptz default now();
alter table public.pay_landings add column checked_at timestamptz, add column payday date;
create table public.paper_sends (doc_id uuid primary key, user_id uuid, paper text, created_at timestamptz default now());
create table public.messenger_attachments (id uuid primary key default gen_random_uuid(), user_id uuid, kind text default 'image', category text, skipped text, sent_at timestamptz, created_at timestamptz default now());
create table public.paid_in_cash_says (user_id uuid, said_at timestamptz);
create table public.no_electric_bill_says (user_id uuid, said_at timestamptz);
create table public.other_proofs (user_id uuid, paper text, doc_id uuid, sent_at timestamptz);
create table public.evidence_card_attempts (user_id uuid, card text, path text, readable boolean, failed boolean default false, created_at timestamptz default now());
-- a team link's word for a paper
create table public.link_says (user_id uuid, paper text, says jsonb);
create or replace function app_private.paper_link_state(p_user uuid, p_paper text, p_medical boolean default false) returns jsonb language sql stable as $$
  select l.says from public.link_says l where l.user_id = p_user and l.paper = p_paper $$;
create function app_private.paper_link_scans(uuid) returns table (s_slot text, s_paths text[], s_type text, s_extracted jsonb, s_created timestamptz) language sql stable as $$
  select null::text, null::text[], null::text, null::jsonb, null::timestamptz where false $$;
create function app_private.papers_held_only(uuid, text) returns text[] language sql stable as $$ select '{}'::text[] $$;
-- asked only where a test says so
create table public.cash_ask (user_id uuid);
create function app_private.cash_screenshot_ask(p uuid, date default null) returns text language sql stable as $$ select 'A screenshot'::text from public.cash_ask c where c.user_id = p $$;
create function app_private.paper_span_days(jsonb, timestamptz) returns integer language sql stable as $$ select ($1 ->> 'days')::int $$;
create function app_private.history_two_months(uuid) returns boolean language sql stable as $$ select false $$;
create function app_private.history_days_together(uuid) returns integer language sql stable as $$ select 0 $$;
create function app_private.paper_periods(jsonb) returns table (day_from date, day_to date) language sql stable as $$ select null::date, null::date where false $$;
create function app_private.pay_history_covers(date, date, date, date) returns boolean language sql immutable as $$ select false $$;
create function app_private.paper_form_questions(jsonb, jsonb) returns table (q jsonb, answered boolean, ord bigint) language sql immutable as $$ select null::jsonb, null::boolean, null::bigint where false $$;
create function app_private.history_batch(uuid, uuid, text, text) returns table (state text, code text, doc uuid) language sql stable as $$ select $3, $4, $2 $$;
-- As live on 2026-12-30 (20261216170000).
create function app_private.paper_asked_again(p_user uuid, p_paper jsonb) returns timestamptz language sql stable set search_path = '' as $$
  select coalesce(max(p.reviewed_at), '-infinity'::timestamptz) from public.proof_requests p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  where p.user_id = p_user and p.review = 'ask_again' and app_private.paper_of_item(i) = app_private.paper_of_item(p_paper);
$$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000201'::uuid $$;
-- A new day for the one person of this test: six papers wanted, nothing sent.
create function pg_temp.fresh(p_done text default '') returns void language sql as $$
  delete from public.income_documents; delete from public.paper_sends; delete from public.messenger_attachments; delete from public.proof_requests;
  delete from public.link_says; delete from public.other_proofs; delete from public.pay_landings; delete from public.rule; delete from public.evidence_card_attempts;
  delete from public.cash_ask; delete from public.paid_in_cash_says;
  insert into public.rule values (pg_temp.u(), false,
    (select jsonb_agg(jsonb_build_object('id', i, 'label', i, 'done', i = p_done) order by o)
       from unnest(array['papers_history', 'papers_payslips', 'papers_pay_lands', 'papers_bill', 'papers_electric', 'papers_gscore']) with ordinality t(i, o)), null) $$;
insert into public.users values (pg_temp.u(), 'PH');
create function pg_temp.doc(p_ago interval, p_note text default null, p_status text default 'pending') returns void language sql as $$
  insert into public.income_documents (user_id, created_at, note, status) values (pg_temp.u(), now() - p_ago, p_note, p_status) $$;
create function pg_temp.chat(p_ago interval, p_category text, p_skipped text default null) returns void language sql as $$
  insert into public.messenger_attachments (user_id, sent_at, category, skipped) values (pg_temp.u(), now() - p_ago, p_category, p_skipped) $$;
create function pg_temp.form(p_ago interval, p_paper text, p_status text default 'pending') returns uuid language sql as $$
  with d as (insert into public.income_documents (user_id, created_at, status) values (pg_temp.u(), now() - p_ago, p_status) returning id, created_at)
  insert into public.paper_sends select d.id, pg_temp.u(), p_paper, d.created_at from d returning doc_id $$;
create function pg_temp.p(p_paper text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x where x ->> 'id' = p_paper $$;
create function pg_temp.s(p_paper text) returns text language sql stable as $$ select concat_ws('/', coalesce(x ->> 'state', 'done'), x ->> 'wait', case when x -> 'received' ->> 'unsure' = 'true' then 'unsure' end) from pg_temp.p(p_paper) x $$;
-- history, payslips, pay lands: "reading waiting_team/claude missing/unsure"
create function pg_temp.three() returns text language sql stable as $$
  select concat_ws(' ', pg_temp.s('papers_history'), pg_temp.s('papers_payslips'), pg_temp.s('papers_pay_lands')) $$;
create function pg_temp.is_three(p_want text, p_what text) returns text language plpgsql as $$
begin if pg_temp.three() is distinct from p_want then raise exception 'FAILED: % (%)', p_what, pg_temp.three(); end if; return 'ok - ' || p_what; end $$;

select pg_temp.fresh();
select pg_temp.is_three('missing missing missing', 'nothing sent: all missing');
select pg_temp.ok(not pg_temp.p('papers_history') ?| array['wait', 'code', 'received'], 'nothing sent: none of the new fields');

-- The Documents page, the send link: no kind kept
select pg_temp.doc('1 minute');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', 'a file of an unknown kind: all three stay missing, and say so');
select pg_temp.ok(pg_temp.p('papers_history') -> 'received' ->> 'door' = 'documents' and (pg_temp.p('papers_history') -> 'received' ->> 'files')::int = 1
                  and pg_temp.p('papers_history') -> 'received' ? 'at', 'the row says which file, from which door');
select pg_temp.ok(pg_temp.s('papers_bill') = 'missing' and pg_temp.s('papers_electric') = 'missing' and pg_temp.s('papers_gscore') = 'missing', 'the bill, electric and GScore rows are not touched');
select pg_temp.fresh(); select pg_temp.doc('4 minutes', 'Sent on the website link');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', 'the send link with no paper: the same');
select pg_temp.ok(not pg_temp.p('papers_history') ? 'wait', 'and it is nobody''s turn');
select pg_temp.fresh(); select pg_temp.doc('23 hours', null, 'processing');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', '23 hours old: still marked');
select pg_temp.fresh(); select pg_temp.doc('25 hours');
select pg_temp.is_three('missing missing missing', 'older than 24 hours: holds nothing');

-- The Documents page keeps what they picked
select pg_temp.fresh(); select pg_temp.doc('1 hour', 'I have a job · Payslip — for November');
select pg_temp.is_three('missing waiting_team/claude missing', 'picked "Payslip": only the payslips');
select pg_temp.fresh(); select pg_temp.doc('1 hour', 'I have a job · GCash or Maya history');
select pg_temp.is_three('waiting_team/claude missing waiting_team/claude', 'picked "GCash or Maya history": the history and where the pay lands');
select pg_temp.fresh(); select pg_temp.doc('1 hour', 'I run a store or business · Business permit');
select pg_temp.is_three('missing missing missing', 'picked "Business permit": holds nothing');
select pg_temp.fresh(); select pg_temp.doc('1 hour', 'Instead of Payslips for the whole month: a letter');
select pg_temp.is_three('missing missing missing', '"Send something else" holds no other paper');
select pg_temp.fresh(); select pg_temp.doc('1 hour', 'my papers');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', 'only their own words: may be any of the three');

-- The read failed, was declined, or was skipped
select pg_temp.fresh(); select pg_temp.doc('1 hour', 'I have a job · Payslip', 'failed');
select pg_temp.is_three('missing waiting_team missing', 'our read failed for good: waits for a person');
update public.income_documents set read_retry_at = now() + interval '1 hour';
select pg_temp.is_three('missing waiting_team/claude missing', 'our read failed and is tried again: our turn');
update public.income_documents set verdict = 'resend', read_retry_at = null;
select pg_temp.is_three('missing missing missing', 'failed with "send it again": that is an answer, holds nothing');
select pg_temp.fresh(); select pg_temp.doc('1 hour'); update public.income_documents set decision = 'declined';
select pg_temp.is_three('missing missing missing', 'declined: holds nothing');
select pg_temp.fresh(); select pg_temp.doc('1 hour', null, 'skipped'); select pg_temp.doc('1 hour', null, 'done');
select pg_temp.is_three('missing missing missing', 'skipped, or read: holds nothing');

-- A photo in the chat, no paper made from it
select pg_temp.fresh(); select pg_temp.chat('1 minute', 'money_history');
select pg_temp.is_three('reading missing reading', 'a money history in the chat: the history and where the pay lands');
select pg_temp.ok(pg_temp.p('papers_history') -> 'received' ->> 'door' = 'messenger', 'its door is the chat');
select pg_temp.fresh(); select pg_temp.chat('10 minutes', 'money_history') from generate_series(1, 2);
select pg_temp.is_three('waiting_team/claude missing waiting_team/claude', 'the same after 3 minutes');
select pg_temp.ok((pg_temp.p('papers_history') -> 'received' ->> 'files')::int = 2, 'two photos of one message are one send');
select pg_temp.fresh(); select pg_temp.chat('10 minutes', 'payslip');
select pg_temp.is_three('missing waiting_team/claude missing', 'a payslip in the chat: only the payslips');
select pg_temp.fresh(); select pg_temp.chat('1 minute', c) from unnest(array['bill', 'id', 'payment_proof', 'wallet_screen', 'remittance', 'screenshot', 'document', 'work_or_business', 'person_photo', 'meme_or_sticker', 'other_photo']) c;
select pg_temp.is_three('missing missing missing', 'a bill, an ID, a receipt or a selfie in the chat holds nothing');
select pg_temp.fresh(); select pg_temp.chat('1 minute', 'money_history', 'not_relevant'); select pg_temp.chat('31 minutes', 'money_history');
insert into public.messenger_attachments (user_id, kind, sent_at) values (pg_temp.u(), 'video', now());
select pg_temp.is_three('missing missing missing', 'a chat photo not kept, one older than 30 minutes, a video: nothing');
select pg_temp.fresh(); select pg_temp.chat('10 minutes', 'unchecked');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', 'a chat photo nobody could name yet: may be any of the three');

-- The paper made from chat photos: what it is comes from the photos sent around then
select pg_temp.fresh(); select pg_temp.doc('2 hours', 'Sent on Messenger'); select pg_temp.chat('121 minutes', 'money_history');
select pg_temp.is_three('waiting_team/claude missing waiting_team/claude', 'a paper from the chat, its photo is a history');
select pg_temp.ok(pg_temp.p('papers_history') -> 'received' ->> 'door' = 'messenger_file', 'its door is the file from the chat');
select pg_temp.fresh(); select pg_temp.doc('2 hours', 'Sent on Messenger · unasked'); select pg_temp.chat('121 minutes', 'bill'); select pg_temp.chat('121 minutes', 'other_photo', 'not_relevant');
select pg_temp.is_three('missing missing missing', 'a paper from the chat, its photos are a bill and a selfie: holds nothing');
select pg_temp.fresh(); select pg_temp.doc('2 hours', 'Sent on Messenger'); select pg_temp.chat('121 minutes', 'file');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', 'a PDF from the chat: may be any of the three');
select pg_temp.fresh(); select pg_temp.doc('2 hours', 'Sent on Messenger'); select pg_temp.chat('121 minutes', 'payslip'); select pg_temp.chat('119 minutes', 'money_history');
select pg_temp.is_three('missing/unsure missing/unsure missing/unsure', 'a payslip and a history in one paper from the chat: may be either');

-- A chat photo speaks for itself only until a paper is made from it
select pg_temp.fresh(); select pg_temp.chat('10 minutes', 'money_history'); select pg_temp.doc('9 minutes', 'Sent on Messenger');
select pg_temp.is_three('waiting_team/claude missing waiting_team/claude', 'its paper is not read yet: held');
select pg_temp.ok(pg_temp.p('papers_history') -> 'received' ->> 'door' = 'messenger_file', 'by the paper, not the photo');
update public.income_documents set status = 'done', verdict = 'resend';
select pg_temp.is_three('missing missing missing', 'its paper was read: the photo holds nothing any more');
select pg_temp.fresh(); select pg_temp.chat('10 minutes', 'money_history'); select pg_temp.doc('12 minutes', 'Sent on Messenger', 'done'); select pg_temp.doc('5 minutes', null, 'done');
select pg_temp.is_three('waiting_team/claude missing waiting_team/claude', 'an older paper from the chat, or one from another door, does not speak for it');

-- "Paid in cash", and one screenshot is asked for
select pg_temp.fresh(); insert into public.cash_ask values (pg_temp.u()); insert into public.paid_in_cash_says values (pg_temp.u(), now() - interval '1 hour');
select pg_temp.doc('2 hours', 'Something else · Bank statement');
select pg_temp.is_three('waiting_team/claude missing missing', 'a history from before the tap is not the screenshot; it still holds the history');
select pg_temp.doc('30 minutes', 'Something else · Bank statement');
select pg_temp.is_three('waiting_team/claude missing waiting_team/claude', 'a history from after the tap holds it');

-- The newest file that fits says whose turn it is
select pg_temp.fresh(); select pg_temp.doc('5 hours', null, 'failed'); select pg_temp.doc('1 hour', 'I have a job · Payslip');
select pg_temp.is_three('missing/unsure waiting_team/claude missing/unsure', 'the file we know holds its paper, the other two may be the older one');
select pg_temp.doc('1 minute');
select pg_temp.is_three('missing/unsure waiting_team/claude missing/unsure', 'a newer file of an unknown kind does not take its place');
select pg_temp.ok(pg_temp.p('papers_history') -> 'received' ->> 'ref' = (select id::text from public.income_documents order by created_at desc limit 1), 'the newest one is named');

-- What the form says already stays
select pg_temp.fresh('papers_history'); select pg_temp.doc('1 minute');
select pg_temp.is_three('done missing/unsure missing/unsure', 'done stays done');
select pg_temp.fresh(); insert into public.link_says values (pg_temp.u(), 'papers_history', '{"state": "not_enough", "code": "short_history"}'); select pg_temp.doc('1 minute');
select pg_temp.is_three('not_enough missing/unsure missing/unsure', 'not enough on a link stays not enough');
select pg_temp.ok(pg_temp.p('papers_history') ->> 'code' = 'short_history' and not pg_temp.p('papers_history') ? 'received', 'and the list now says the one thing to fix');
select pg_temp.fresh(); select pg_temp.form('2 hours', 'papers_history', 'done'); update public.income_documents set verdict = 'resend', resend_reason = 'cut_off'; select pg_temp.doc('1 minute');
select pg_temp.is_three('not_enough missing/unsure missing/unsure', 'not enough on the form stays not enough');
select pg_temp.fresh(); insert into public.link_says values (pg_temp.u(), 'papers_payslips', '{"state": "waiting_team"}'); select pg_temp.doc('1 minute');
select pg_temp.ok(pg_temp.s('papers_payslips') = 'waiting_team' and not pg_temp.p('papers_payslips') ? 'received', 'waiting for the team on a link stays so');

-- Asked again after the file came
select pg_temp.fresh(); select pg_temp.doc('2 hours', 'Something else · Bank statement');
insert into public.proof_requests (id, user_id, items, review, reviewed_at, status) values (gen_random_uuid(), pg_temp.u(), '[{"id": "papers_history"}]', 'ask_again', now() - interval '1 hour', 'open');
select pg_temp.is_three('missing missing waiting_team/claude', 'sent before we last asked again for the history: holds it no longer');
select pg_temp.doc('90 minutes');
select pg_temp.is_three('missing missing/unsure waiting_team/claude', 'a file of an unknown kind from before it: not marked either');
select pg_temp.doc('30 minutes', 'Something else · Bank statement');
select pg_temp.is_three('waiting_team/claude missing/unsure waiting_team/claude', 'sent after it: holds it');

-- A send on the form
select pg_temp.fresh(); select pg_temp.form('1 hour', 'papers_history');
select pg_temp.is_three('waiting_team missing waiting_team/claude', 'a history sent on the form, not read yet: also where the pay lands');
select pg_temp.fresh(); select pg_temp.form('1 hour', 'papers_payslips');
select pg_temp.is_three('missing waiting_team missing', 'payslips sent on the form hold only the payslips');

-- Its own row is word for word what it was, in every state of the send
create temp table cases as
  select s.status, v.verdict, v.reason, d.decision, r.retry, e.err, t.typ, p.paper, a.ago
    from unnest(array['pending', 'processing', 'done', 'failed', 'skipped']) s(status)
   cross join (values (null, null), ('resend', 'password_protected'), ('resend', 'cut_off'), ('needs_review', null)) v(verdict, reason)
   cross join unnest(array[null, 'declined', 'approved']) d(decision)
   cross join unnest(array[false, true]) r(retry)
   cross join unnest(array[null, 'AI: 529 waits for Claude']) e(err)
   cross join unnest(array['gcash_history', 'payslip', 'other']) t(typ)
   cross join unnest(array['papers_history', 'papers_payslips', 'papers_pay_lands']) p(paper)
   cross join unnest(array['1 minute', '2 hours', '23 hours', '2 days', '15 days']::interval[]) a(ago);
create function pg_temp.differ() returns table (n int, bad int, example text) language plpgsql as $$
declare c record; v_doc uuid; b jsonb; a jsonb;
begin
  n := 0; bad := 0;
  for c in select * from cases loop
    perform pg_temp.fresh();
    v_doc := pg_temp.form(c.ago, c.paper, c.status);
    update public.income_documents set verdict = c.verdict, resend_reason = c.reason, decision = c.decision, doc_type = c.typ, extracted = '{"days": 10}',
      read_retry_at = case when c.retry then now() end, error = c.err where id = v_doc;
    select x into b from jsonb_array_elements(app_private.paper_states_before(pg_temp.u(), '')) x where x ->> 'id' = c.paper;
    select x into a from jsonb_array_elements(app_private.paper_states(pg_temp.u(), '')) x where x ->> 'id' = c.paper;
    n := n + 1;
    if a is distinct from b then bad := bad + 1; example := concat(c, ' ', b, ' -> ', a); end if;
  end loop;
  return next;
end $$;
create temp table compared as select * from pg_temp.differ();
select pg_temp.ok(bad = 0 and n = 10800, 'a send on the form: its own row is as before in ' || n || ' cases ' || coalesce(example, '')) from compared;
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.papers_received(uuid, int)', 'execute')
                  and not has_function_privilege('anon', 'app_private.papers_received(uuid, int)', 'execute'), 'only the server');
\endif

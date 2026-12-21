-- Behaviour tests for migration 20261130120500_data_first_capture.sql: why-now modes + quick question,
-- repay source, proof freshness, the loan_behaviour view and its admin export.
--
-- Run against a THROWAWAY Postgres database only (never production). Part 1 creates minimal stand-ins
-- for the Supabase pieces (roles with Supabase's default grants, auth.uid(), private.current_user_is_admin(),
-- the tables the view reads) and copies of the real timing helpers (is_usable_timezone, loan_day_end,
-- loan_reward_from_at), then apply 20261129210000_repeat_loan_observe.sql and this migration:
--
--   psql -d t -f supabase/tests/data_first_capture.test.sql
--   psql -d t -f supabase/migrations/20261129210000_repeat_loan_observe.sql
--   psql -d t -f supabase/migrations/20261130120500_data_first_capture.sql
--   psql -d t -v run_tests=1 -f supabase/tests/data_first_capture.test.sql
--
-- Expected final line: "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create temp table tries (name text, failed boolean, err text, val text);
grant all on tries to authenticated, anon;
create or replace function pg_temp.try(p_name text, p_user uuid, p_sql text, p_role text default 'authenticated') returns void language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v;
    reset role;
    insert into tries values (p_name, false, null, v);
  exception when others then
    reset role;
    insert into tries values (p_name, true, sqlerrm, null);
  end;
  perform pg_temp.as_user(null);
end $$;
create or replace function pg_temp.val(p_name text) returns text language sql as $$ select coalesce(val, 'ERR: ' || err) from tries where name = p_name $$;
-- the follow-up is a stand-in that records calls (pg_net is not here)
create table public.followup_calls (loan_id uuid);
create or replace function private.why_now_followup(p_loan_id uuid) returns void language plpgsql security definer set search_path to '' as $$
begin insert into public.followup_calls (loan_id) values (p_loan_id); end $$;

-- u1: first-timer (one open request l1, nothing funded)
-- u2: funded before (l2 repaid 20 days ago on time), now asking (l3)
-- u3: repaid 3h ago (l4), asking (l5, l6 later)
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, created_at, funded_at, due_date, repaid_at, updated_at, loan_amount, total_repayment_amount) values
  (pg_temp.l(1), pg_temp.u(1), 'Requested', null, now(), null, null, null, now(), 15, 16.5),
  (pg_temp.l(2), pg_temp.u(2), 'Lent', 'Paid', now() - interval '52 days', now() - interval '50 days', now() - interval '20 days', now() - interval '21 days', now() - interval '21 days', 20, 22),
  (pg_temp.l(3), pg_temp.u(2), 'Requested', null, now(), null, null, null, now(), 20, 22),
  (pg_temp.l(4), pg_temp.u(3), 'Lent', 'Paid', now() - interval '12 days', now() - interval '10 days', now() + interval '20 days', now() - interval '3 hours', now() - interval '3 hours', 25, 27.5),
  (pg_temp.l(5), pg_temp.u(3), 'Requested', null, now() - interval '1 hour', null, null, null, now(), 25, 27.5),
  (pg_temp.l(6), pg_temp.u(3), 'Requested', null, now(), null, null, null, now(), 25, 27.5);

-- ── why_now_card_info: modes ───────────────────────────────────────────────────────────────────────────
begin;
select pg_temp.try('info: off (missing) u3', pg_temp.u(3), $q$select public.why_now_card_info()::text$q$);
commit;
insert into public.telegram_bot_settings (key, value) values ('why_now_card', 'on');
begin;
select pg_temp.try('info: legacy on u3', pg_temp.u(3), $q$select public.why_now_card_info()::text$q$);
select pg_temp.try('state: legacy on u3', pg_temp.u(3), $q$select public.why_now_card_state()::text$q$);
select pg_temp.try('info: legacy on u2 (repaid 21 days ago)', pg_temp.u(2), $q$select public.why_now_card_info()::text$q$);
commit;
update public.telegram_bot_settings set value = ' Recent ' where key = 'why_now_card';
begin;
select pg_temp.try('info: recent u3', pg_temp.u(3), $q$select public.why_now_card_info()::text$q$);
select pg_temp.try('info: recent u2', pg_temp.u(2), $q$select public.why_now_card_info()::text$q$);
select pg_temp.try('info: recent u1', pg_temp.u(1), $q$select public.why_now_card_info()::text$q$);
commit;
update public.telegram_bot_settings set value = 'always' where key = 'why_now_card';
begin;
select pg_temp.try('info: always u2', pg_temp.u(2), $q$select public.why_now_card_info()::text$q$);
select pg_temp.try('state: always u2', pg_temp.u(2), $q$select public.why_now_card_state()::text$q$);
select pg_temp.try('info: always u1 (first loan)', pg_temp.u(1), $q$select public.why_now_card_info()::text$q$);
select pg_temp.try('info: anon', null, $q$select public.why_now_card_info()::text$q$, 'anon');
commit;
update public.telegram_bot_settings set value = 'sometimes' where key = 'why_now_card';
begin;
select pg_temp.try('info: odd value', pg_temp.u(3), $q$select public.why_now_card_info()::text$q$);
commit;
insert into results select 'off: hidden, no question', pg_temp.val('info: off (missing) u3')::jsonb = '{"show": false, "question": null, "mode": "off"}', pg_temp.val('info: off (missing) u3');
insert into results select 'legacy on: shown (48h), NO quick question', pg_temp.val('info: legacy on u3')::jsonb = '{"show": true, "question": null, "mode": "legacy"}', pg_temp.val('info: legacy on u3');
insert into results select 'legacy on: why_now_card_state unchanged (true)', pg_temp.val('state: legacy on u3') = 'true', pg_temp.val('state: legacy on u3');
insert into results select 'legacy on: 21 days ago = hidden', (pg_temp.val('info: legacy on u2 (repaid 21 days ago)')::jsonb ->> 'show') = 'false', pg_temp.val('info: legacy on u2 (repaid 21 days ago)');
insert into results select 'recent: within 48h shown with the first question', pg_temp.val('info: recent u3')::jsonb = '{"show": true, "question": "repay_plan", "mode": "recent"}', pg_temp.val('info: recent u3');
insert into results select 'recent: 21 days ago hidden', pg_temp.val('info: recent u2')::jsonb = '{"show": false, "question": null, "mode": "recent"}', pg_temp.val('info: recent u2');
insert into results select 'recent: first-timer hidden', (pg_temp.val('info: recent u1')::jsonb ->> 'show') = 'false', pg_temp.val('info: recent u1');
insert into results select 'always: any request after a funded loan, with a question', pg_temp.val('info: always u2')::jsonb = '{"show": true, "question": "repay_plan", "mode": "always"}', pg_temp.val('info: always u2');
insert into results select 'always: why_now_card_state follows (true)', pg_temp.val('state: always u2') = 'true', pg_temp.val('state: always u2');
insert into results select 'always: first loan never asked', (pg_temp.val('info: always u1 (first loan)')::jsonb ->> 'show') = 'false', pg_temp.val('info: always u1 (first loan)');
insert into results select 'info: anon refused', (select failed and err ilike '%permission denied%' from tries where name = 'info: anon'), pg_temp.val('info: anon');
insert into results select 'odd switch value = off', (pg_temp.val('info: odd value')::jsonb ->> 'mode') = 'off' and (pg_temp.val('info: odd value')::jsonb ->> 'show') = 'false', pg_temp.val('info: odd value');

-- ── save_loan_request_context with the quick question ──────────────────────────────────────────────────
truncate tries;
update public.telegram_bot_settings set value = 'always' where key = 'why_now_card';
begin;
select pg_temp.try('save: old 4-arg call still works', pg_temp.u(2), $q$select public.save_loan_request_context(p_loan_id => '11111111-0000-0000-0000-000000000003', p_category => 'bills_due', p_note => null, p_photo_path => null)::text$q$);
select pg_temp.try('save: unknown question', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', null, null, 'favourite_colour', 'blue')::text$q$);
select pg_temp.try('save: answer not of that question', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', null, null, 'repay_plan', 'this_week')::text$q$);
select pg_temp.try('save: question without answer', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', null, null, 'repay_plan', null)::text$q$);
select pg_temp.try('save: other user', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', null, null, 'repay_plan', 'salary')::text$q$);
select pg_temp.try('save: u3 first quick answer', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', null, null, 'repay_plan', 'salary')::text$q$);
select pg_temp.try('save: second call cannot change the quick answer', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'bills_due', null, null, 'repay_plan', 'family')::text$q$);
select pg_temp.try('info: after answering, the next question', pg_temp.u(3), $q$select public.why_now_card_info()::text$q$);
commit;
-- a later request (its own transaction, so its created_at is later)
begin;
select pg_temp.try('save: same question twice in a row refused', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000006', 'emergency', null, null, 'repay_plan', 'salary')::text$q$);
select pg_temp.try('save: rather_not is stored as such', pg_temp.u(3), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000006', 'keep_building', null, null, 'what_changed', 'rather_not')::text$q$);
commit;
-- (one psql/PGlite script can run as one transaction, so now() is the same everywhere: set the order by hand)
update public.loan_request_context set created_at = now() - interval '50 minutes' where loan_id = pg_temp.l(5);
update public.loan_request_context set created_at = now() - interval '10 minutes' where loan_id = pg_temp.l(6);
insert into results select 'old 4-argument call saves (no quick answer)', not failed and (select quick_question is null and quick_answer is null and category = 'bills_due' from public.loan_request_context where loan_id = pg_temp.l(3)), coalesce(err, val) from tries where name = 'save: old 4-arg call still works';
insert into results select name, failed and err ilike '%quick%', err from tries where name in ('save: unknown question', 'save: answer not of that question', 'save: question without answer', 'save: same question twice in a row refused');
insert into results select name, failed and err ilike '%not your request%', err from tries where name = 'save: other user';
insert into results select 'quick answer saved with the reason', (select quick_question = 'repay_plan' and quick_answer = 'salary' and category = 'emergency' from public.loan_request_context where loan_id = pg_temp.l(5)), null;
insert into results select 'one answer per request (quick answer and reason kept)', (select quick_answer = 'salary' and category = 'emergency' from public.loan_request_context where loan_id = pg_temp.l(5)), null;
insert into results select 'rotation: next question after repay_plan is what_changed', (pg_temp.val('info: after answering, the next question')::jsonb ->> 'question') = 'what_changed', pg_temp.val('info: after answering, the next question');
insert into results select '"I''d rather not" stored as rather_not', (select quick_question = 'what_changed' and quick_answer = 'rather_not' from public.loan_request_context where loan_id = pg_temp.l(6)), null;
insert into results select 'follow-up posted once per first answer in recent/always modes', (select count(*) from public.followup_calls where loan_id in (pg_temp.l(3), pg_temp.l(5), pg_temp.l(6))) = 3 and (select count(*) from public.followup_calls where loan_id = pg_temp.l(5)) = 1, (select string_agg(loan_id::text, ',') from public.followup_calls);
-- rotation wraps around the pool (5 questions)
insert into results select 'rotation wraps: dependents -> repay_plan', (
  select bool_and(ok) from (
    select private.next_quick_question(pg_temp.u(3)) = 'next_payday' as ok
    union all select (private.quick_pool())[(array_position(private.quick_pool(), 'dependents') % 5) + 1] = 'repay_plan'
  ) t), null;
insert into results select 'the save RPC is the only 6-argument one (the 4-argument one is gone)',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_loan_request_context') = 1
  and (select pronargs from pg_proc where proname = 'save_loan_request_context') = 6, null;

-- ── save_repay_source ──────────────────────────────────────────────────────────────────────────────────
-- l4 (u3): funded 10 days ago, due in 20 days, repaid 3h ago = before its 2nd half (early).
-- l2 (u2): repaid 21 days ago and in its 2nd half = not early.
-- l7 (u3): funded 20 days ago, due in 2 days, repaid 1h ago = 2nd half (late in the loan) = not early.
-- l8 (u3): early but only partly paid.
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, created_at, funded_at, due_date, repaid_at, updated_at, loan_amount, total_repayment_amount) values
  (pg_temp.l(7), pg_temp.u(3), 'Lent', 'Paid', now() - interval '21 days', now() - interval '20 days', now() + interval '2 days', now() - interval '1 hour', now(), 10, 11),
  (pg_temp.l(8), pg_temp.u(3), 'Lent', 'Partial', now() - interval '6 days', now() - interval '5 days', now() + interval '25 days', null, now(), 10, 11);
truncate tries;
begin;
select pg_temp.try('source: switch off', pg_temp.u(3), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'salary')::text$q$);
commit;
insert into public.telegram_bot_settings (key, value) values ('repay_source_card', 'on');
begin;
select pg_temp.try('source: state on', pg_temp.u(3), $q$select public.repay_source_card_state()::text$q$);
select pg_temp.try('source: other user', pg_temp.u(2), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'salary')::text$q$);
select pg_temp.try('source: no user', null, $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'salary')::text$q$);
select pg_temp.try('source: anon', null, $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'salary')::text$q$, 'anon');
select pg_temp.try('source: unknown answer', pg_temp.u(3), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'lottery')::text$q$);
select pg_temp.try('source: 2nd half repayment', pg_temp.u(3), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000007', 'salary')::text$q$);
select pg_temp.try('source: old repayment (21 days)', pg_temp.u(2), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000002', 'salary')::text$q$);
select pg_temp.try('source: not fully paid', pg_temp.u(3), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000008', 'salary')::text$q$);
select pg_temp.try('source: owner, early', pg_temp.u(3), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'borrowed_elsewhere')::text$q$);
select pg_temp.try('source: second answer', pg_temp.u(3), $q$select public.save_repay_source('11111111-0000-0000-0000-000000000004', 'salary')::text$q$);
select pg_temp.try('source: borrower cannot read the table', pg_temp.u(3), $q$select count(*)::text from public.repay_sources$q$);
select pg_temp.try('source: borrower cannot insert directly', pg_temp.u(3), $q$insert into public.repay_sources (loan_id, user_id, source) values ('11111111-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000003', 'other') returning 'x'$q$);
commit;
insert into results select 'switch off: nothing saved (false, no error)', not failed and val = 'false' and pg_temp.val('source: owner, early') = 'true', coalesce(err, val) from tries where name = 'source: switch off';
insert into results select 'repay_source_card_state on', pg_temp.val('source: state on') = 'true', pg_temp.val('source: state on');
insert into results select name, failed and err ilike '%not your loan%', err from tries where name = 'source: other user';
insert into results select name, failed and err ilike '%sign in%', err from tries where name = 'source: no user';
insert into results select name, failed and err ilike '%permission denied%', err from tries where name in ('source: anon', 'source: borrower cannot read the table', 'source: borrower cannot insert directly');
insert into results select name, failed and err ilike '%unknown answer%', err from tries where name = 'source: unknown answer';
insert into results select name, failed and err ilike '%not an early repayment%', err from tries where name in ('source: 2nd half repayment', 'source: old repayment (21 days)', 'source: not fully paid');
insert into results select 'owner saves once for an early repayment', pg_temp.val('source: owner, early') = 'true' and (select source from public.repay_sources where loan_id = pg_temp.l(4)) = 'borrowed_elsewhere', pg_temp.val('source: owner, early');
insert into results select 'one answer per loan: second = false, first kept', pg_temp.val('source: second answer') = 'false' and (select source from public.repay_sources where loan_id = pg_temp.l(4)) = 'borrowed_elsewhere', pg_temp.val('source: second answer');

-- ── income_refresh_state ───────────────────────────────────────────────────────────────────────────────
insert into public.income_documents (user_id, status, verdict, decision, created_at) values
  (pg_temp.u(1), 'done', 'looks_good', 'approved', now() - interval '70 days'),   -- u1: old approved
  (pg_temp.u(2), 'done', 'looks_good', 'approved', now() - interval '70 days'),   -- u2: old approved, a new one being read
  (pg_temp.u(2), 'processing', null, null, now() - interval '1 hour'),
  (pg_temp.u(3), 'done', 'looks_good', null, now() - interval '10 days'),         -- u3: AI-read 10 days ago
  (pg_temp.u(4), 'done', 'looks_good', 'approved', now() - interval '90 days'),   -- u4: old approved, newer declined
  (pg_temp.u(4), 'done', 'resend', 'declined', now() - interval '2 days'),
  (pg_temp.u(6), 'done', 'looks_good', 'approved', now() - interval '80 days'),   -- u6: old approved, newer AI read FAILED
  (pg_temp.u(6), 'failed', null, null, now() - interval '1 day'),
  (pg_temp.u(7), 'done', 'looks_good', 'approved', now() - interval '80 days'),   -- u7: old approved, newer sent back (resend)
  (pg_temp.u(7), 'done', 'resend', null, now() - interval '1 day');
truncate tries;
begin;
select pg_temp.try('fresh: off', pg_temp.u(1), $q$select public.income_refresh_state()::text$q$);
commit;
insert into public.telegram_bot_settings (key, value) values ('income_refresh_days', '60');
begin;
select pg_temp.try('fresh: u1 old approved', pg_temp.u(1), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: u2 newer being read', pg_temp.u(2), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: u3 recent AI read', pg_temp.u(3), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: u4 newer declined', pg_temp.u(4), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: u5 no proof', pg_temp.u(5), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: u6 newer failed read', pg_temp.u(6), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: u7 newer sent back', pg_temp.u(7), $q$select (public.income_refresh_state() ->> 'stale')$q$);
select pg_temp.try('fresh: anon', null, $q$select public.income_refresh_state()::text$q$, 'anon');
commit;
update public.telegram_bot_settings set value = 'sixty' where key = 'income_refresh_days';
begin;
select pg_temp.try('fresh: junk value', pg_temp.u(1), $q$select public.income_refresh_state()::text$q$);
commit;
insert into results select 'freshness off by default', (pg_temp.val('fresh: off')::jsonb ->> 'stale') = 'false' and (pg_temp.val('fresh: off')::jsonb ->> 'days') = '0', pg_temp.val('fresh: off');
insert into results select 'approved proof 70 days old (N=60) is stale', pg_temp.val('fresh: u1 old approved') = 'true', pg_temp.val('fresh: u1 old approved');
insert into results select 'a newer proof being read clears it (no loop after uploading)', pg_temp.val('fresh: u2 newer being read') = 'false', pg_temp.val('fresh: u2 newer being read');
insert into results select 'AI-read 10 days ago is fresh', pg_temp.val('fresh: u3 recent AI read') = 'false', pg_temp.val('fresh: u3 recent AI read');
insert into results select 'a newer declined send does not clear it', pg_temp.val('fresh: u4 newer declined') = 'true', pg_temp.val('fresh: u4 newer declined');
insert into results select 'a newer send whose AI read failed still clears it (never trapped)', pg_temp.val('fresh: u6 newer failed read') = 'false', pg_temp.val('fresh: u6 newer failed read');
insert into results select 'a newer send that was sent back (resend) does not clear it', pg_temp.val('fresh: u7 newer sent back') = 'true', pg_temp.val('fresh: u7 newer sent back');
insert into results select 'no proof at all: not stale (the usual ask covers it)', pg_temp.val('fresh: u5 no proof') = 'false', pg_temp.val('fresh: u5 no proof');
insert into results select 'freshness: anon refused', (select failed and err ilike '%permission denied%' from tries where name = 'fresh: anon'), pg_temp.val('fresh: anon');
insert into results select 'junk days value = off', (pg_temp.val('fresh: junk value')::jsonb ->> 'stale') = 'false', pg_temp.val('fresh: junk value');

-- ── loan_behaviour: seeded signals, row shape, no personal fields, admin-only ───────────────────────────
-- l4 (u3): funded 10d ago at a known instant, repaid 3h ago. Next request l5 was 1h ago (2h after repaying).
insert into public.repay_payment_facts (loan_id, method, sender, closed_loan) values (pg_temp.l(4), 'base', 'unknown', false);
insert into public.repay_payment_facts (loan_id, method, sender, closed_loan, created_at) values (pg_temp.l(4), 'wallet', 'instant_wallet', true, now() + interval '1 second');
insert into public.loan_notifications (loan_id, user_id, notification_type, email_sent_at) values
  (pg_temp.l(4), pg_temp.u(3), 'outstanding', now() - interval '1 day'),
  (pg_temp.l(4), pg_temp.u(3), 'funded', now() - interval '10 days'),
  (pg_temp.l(4), pg_temp.u(3), 'overdue', now() + interval '1 day');
insert into public.messenger_reminder_sends (loan_id, user_id, status, sent_at) values
  (pg_temp.l(4), pg_temp.u(3), 'sent', now() - interval '2 days'), (pg_temp.l(4), pg_temp.u(3), 'failed', now() - interval '2 days');
insert into public.game_lucky_tries (user_id, try_day) values (pg_temp.u(3), (now() at time zone 'Asia/Manila')::date - 2);
insert into public.chomp_sessions (user_id, started_at) values (pg_temp.u(3), now() - interval '2 days'), (pg_temp.u(3), now() - interval '5 days'), (pg_temp.u(3), now() - interval '40 days');
insert into public.auth_device_log (user_id, device_hash, seen_on) values
  (pg_temp.u(3), 'a', (now() at time zone 'Asia/Manila')::date - 1), (pg_temp.u(3), 'b', (now() at time zone 'Asia/Manila')::date - 1),
  (pg_temp.u(3), 'a', (now() at time zone 'Asia/Manila')::date - 4), (pg_temp.u(3), 'a', (now() at time zone 'Asia/Manila')::date - 60);
insert into public.pace_level_history (user_id, from_level, to_level, created_at) values
  (pg_temp.u(3), 0, 1, now() - interval '9 days'), (pg_temp.u(3), 1, 2, now() - interval '30 minutes');
insert into public.repeat_autofund_verdicts (loan_id, user_id, mode, eligible, reasons) values (pg_temp.l(5), pg_temp.u(3), 'observe', false, '["asked within 24h of repaying early"]');
insert into public.repay_check_ins (user_id, loan_id, answer) values (pg_temp.u(3), pg_temp.l(4), 2);
insert into public.borrower_limit_ceilings (user_id, group_id) values (pg_temp.u(3), 'g3');
-- l9 (u2): late by 3 days; l10 (u1): overdue and unpaid; l11: refunded
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, created_at, funded_at, due_date, repaid_at, updated_at, refunded_at, loan_amount, total_repayment_amount) values
  (pg_temp.l(9), pg_temp.u(2), 'Lent', 'Paid', now() - interval '45 days', now() - interval '44 days', date_trunc('day', now() - interval '14 days'), date_trunc('day', now() - interval '14 days') + interval '3 days' + interval '2 hours', now(), null, 10, 11),
  (pg_temp.l(10), pg_temp.u(1), 'Lent', 'Unpaid', now() - interval '40 days', now() - interval '39 days', now() - interval '9 days', null, now(), null, 10, 11),
  (pg_temp.l(11), pg_temp.u(1), 'Lent', 'Unpaid', now() - interval '3 days', now() - interval '3 days', now() + interval '27 days', null, now(), now(), 10, 11);

truncate tries;
begin;
select pg_temp.try('view: borrower cannot read', pg_temp.u(3), $q$select count(*)::text from public.loan_behaviour$q$);
select pg_temp.try('view: anon cannot read', null, $q$select count(*)::text from public.loan_behaviour$q$, 'anon');
select pg_temp.try('export: borrower refused', pg_temp.u(3), $q$select public.admin_loan_behaviour(current_date - 400, current_date + 1)::text$q$);
select pg_temp.try('export: anon refused', null, $q$select public.admin_loan_behaviour(current_date - 400, current_date + 1)::text$q$, 'anon');
select pg_temp.try('export: admin', pg_temp.u(99), $q$select public.admin_loan_behaviour(current_date - 400, current_date + 1)::text$q$);
select pg_temp.try('export: admin, bad range', pg_temp.u(99), $q$select public.admin_loan_behaviour(current_date, current_date - 1)::text$q$);
select pg_temp.try('export: admin, empty range', pg_temp.u(99), $q$select public.admin_loan_behaviour(date '2001-01-01', date '2001-01-31')::text$q$);
select pg_temp.try('signals: admin sees quick answers + repay sources', pg_temp.u(99), $q$select public.admin_user_auto_signals('00000000-0000-0000-0000-000000000003')::text$q$);
commit;
insert into results select name, failed and err ilike '%permission denied%', err from tries where name in ('view: borrower cannot read', 'view: anon cannot read', 'export: anon refused');
insert into results select name, failed and err ilike '%admins only%', err from tries where name = 'export: borrower refused';
insert into results select name, failed and err ilike '%date range%', err from tries where name = 'export: admin, bad range';
insert into results select 'empty range: 0 rows', (pg_temp.val('export: admin, empty range')::jsonb ->> 'count') = '0' and jsonb_array_length(pg_temp.val('export: admin, empty range')::jsonb -> 'rows') = 0, pg_temp.val('export: admin, empty range');
insert into results select 'export: one row per loan, not truncated',
  (pg_temp.val('export: admin')::jsonb ->> 'count')::int = (select count(*) from public.loans)
  and jsonb_array_length(pg_temp.val('export: admin')::jsonb -> 'rows') = (select count(*) from public.loans)
  and (pg_temp.val('export: admin')::jsonb ->> 'truncated') = 'false', left(pg_temp.val('export: admin'), 300);
insert into results select 'admin signals carry quick answers and repay sources',
  (pg_temp.val('signals: admin sees quick answers + repay sources')::jsonb -> 'repay_sources' -> 0 ->> 'source') = 'borrowed_elsewhere'
  and exists (select 1 from jsonb_array_elements(pg_temp.val('signals: admin sees quick answers + repay sources')::jsonb -> 'why_now') w where w ->> 'quick_answer' = 'salary'),
  pg_temp.val('signals: admin sees quick answers + repay sources');

-- Exact column list, and no personal / free-text field.
insert into results select 'view columns are exactly the documented list', (
  select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'loan_behaviour'
) = 'loan_id,user_id,is_test,requested_at,funded_at,repaid_at,due_date,loan_amount,total_repayment_amount,limit_when_requested,tier_when_requested,group_now,pace_level_at_request,auto_approve_eligible,auto_approve_reasons,why_now_category,why_now_has_note,why_now_has_photo,quick_question,quick_answer,repay_source,check_in_answer,hours_fund_to_repay,hours_repay_to_next_request,request_hour_local,request_weekday_local,repay_hour_local,repay_weekday_local,repay_sender,repay_method,reminders_before_paid,game_days_in_loan,days_active_in_loan,answer_changes_vs_previous,lessons_attempts,lessons_first_try_passes,learning_wrong_picks,discount_amount,discount_state,discount_earned,outcome,late_days',
  (select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'loan_behaviour');
insert into results select 'no personal or free-text field in the view', not exists (
  select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loan_behaviour'
    and (column_name ~* '(name|phone|email|wallet|address|raw_text|photo_path|psid|facebook|device_hash|ip_hash)'
         or column_name in ('note', 'reason', 'why_now_note', 'tracking_id'))
), null;

-- Row values (as the admin export returns them).
create temp table b as select * from jsonb_to_recordset((pg_temp.val('export: admin')::jsonb -> 'rows')) as x(
  loan_id uuid, user_id uuid, hours_fund_to_repay numeric, hours_repay_to_next_request numeric, repay_hour_local int, repay_weekday_local int,
  request_hour_local int, request_weekday_local int, repay_sender text, repay_method text, reminders_before_paid int, game_days_in_loan int,
  days_active_in_loan int, pace_level_at_request int, group_now text, repay_source text, check_in_answer int, outcome text, late_days int,
  quick_question text, quick_answer text, why_now_category text, why_now_has_note boolean, answer_changes_vs_previous int,
  auto_approve_eligible boolean, lessons_attempts int);
insert into results select 'l4: hours funding -> repayment', (select abs(b.hours_fund_to_repay - extract(epoch from (l.repaid_at - l.funded_at)) / 3600) < 0.06 and b.hours_fund_to_repay between 236 and 238 from b join public.loans l on l.id = b.loan_id where b.loan_id = pg_temp.l(4)), (select hours_fund_to_repay::text from b where loan_id = pg_temp.l(4));
insert into results select 'l4: hours repayment -> next request = 2.0', (select hours_repay_to_next_request = 2.0 from b where loan_id = pg_temp.l(4)), (select hours_repay_to_next_request::text from b where loan_id = pg_temp.l(4));
insert into results select 'l4: repay hour/weekday in Manila (UTC+8)', (select b.repay_hour_local = extract(hour from (l.repaid_at + interval '8 hours') at time zone 'UTC')::int and b.repay_weekday_local = extract(isodow from (l.repaid_at + interval '8 hours') at time zone 'UTC')::int from b join public.loans l on l.id = b.loan_id where b.loan_id = pg_temp.l(4)), null;
insert into results select 'l4: sender = the LAST payment (instant wallet)', (select repay_sender = 'instant_wallet' and repay_method = 'wallet' from b where loan_id = pg_temp.l(4)), null;
insert into results select 'l4: 2 reminders before paying (email outstanding + 1 Messenger sent; not funded, not after, not failed)', (select reminders_before_paid = 2 from b where loan_id = pg_temp.l(4)), (select reminders_before_paid::text from b where loan_id = pg_temp.l(4));
insert into results select 'l4: 2 game days inside the loan (lucky try + chomp same day = 1, chomp 5d = 1, 40d ago = 0)', (select game_days_in_loan = 2 from b where loan_id = pg_temp.l(4)), (select game_days_in_loan::text from b where loan_id = pg_temp.l(4));
insert into results select 'l4: 2 active days (2 devices same day = 1; 60 days ago = 0)', (select days_active_in_loan = 2 from b where loan_id = pg_temp.l(4)), (select days_active_in_loan::text from b where loan_id = pg_temp.l(4));
insert into results select 'l4: early repay source + check-in answer + group now + on time', (select repay_source = 'borrowed_elsewhere' and check_in_answer = 2 and group_now = 'g3' and outcome = 'on_time' and late_days = 0 from b where loan_id = pg_temp.l(4)), null;
insert into results select 'l5: pace level at request = 1 (the later change does not count), verdict carried', (select pace_level_at_request = 1 and auto_approve_eligible = false from b where loan_id = pg_temp.l(5)), (select pace_level_at_request::text from b where loan_id = pg_temp.l(5));
insert into results select 'l5: first quick answer, l6: reason changed = 1 change', (select answer_changes_vs_previous is null from b where loan_id = pg_temp.l(5)) and (select answer_changes_vs_previous = 1 from b where loan_id = pg_temp.l(6)), (select string_agg(coalesce(answer_changes_vs_previous::text, 'null'), ',') from b where loan_id in (pg_temp.l(5), pg_temp.l(6)));
insert into results select 'l9: late by 3 days', (select outcome = 'late' and late_days = 3 from b where loan_id = pg_temp.l(9)), (select outcome || ' ' || late_days from b where loan_id = pg_temp.l(9));
insert into results select 'l10: unpaid after its due day', (select outcome = 'unpaid' and late_days >= 8 from b where loan_id = pg_temp.l(10)), (select outcome || ' ' || late_days from b where loan_id = pg_temp.l(10));
insert into results select 'l11: refunded; l1: not funded; l8: open', (select outcome from b where loan_id = pg_temp.l(11)) = 'refunded' and (select outcome from b where loan_id = pg_temp.l(1)) = 'not_funded' and (select outcome from b where loan_id = pg_temp.l(8)) = 'open', null;
insert into results select 'unpaid loans: no repay-time signals', (select reminders_before_paid is null and hours_fund_to_repay is null and repay_hour_local is null from b where loan_id = pg_temp.l(10)), null;
insert into results select 'lessons columns are NULL while the Base lessons attempts table does not exist', (select bool_and(lessons_attempts is null) from b), null;

-- The tier at request time comes from the ladder's TEAM-ONLY table public.loan_request_tiers (its insert
-- trigger writes it; never a column on public.loans, which borrowers read); group_now stays. The table is
-- looked up by name at run time, so the view also works on a database without the ladder.
insert into results select 'public.loans has no tier column; without the ladder''s tier table the view column reads NULL',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loans' and column_name ~* 'tier')
  and (to_regclass('public.loan_request_tiers') is not null or (select bool_and(tier_when_requested is null) from public.loan_behaviour)), null;
-- A stand-in with the ladder's shape (20261129100000), created here unless the ladder already made it.
create table if not exists public.loan_request_tiers (
  loan_id uuid primary key, user_id uuid not null, tier integer not null check (tier between 1 and 5), created_at timestamptz not null default now());
alter table public.loan_request_tiers enable row level security;
revoke all on public.loan_request_tiers from public, anon, authenticated;
insert into public.loan_request_tiers (loan_id, user_id, tier) select l.id, l.borrower_user_id, 3 from public.loans l where l.id = pg_temp.l(4)
on conflict (loan_id) do update set tier = 3;
delete from public.loan_request_tiers where loan_id = pg_temp.l(5);
insert into results select 'tier_when_requested = the row in the team-only tier table, NULL when the loan has none; group_now kept',
  (select tier_when_requested = 3 and group_now = 'g3' from public.loan_behaviour where loan_id = pg_temp.l(4))
  and (select tier_when_requested is null from public.loan_behaviour where loan_id = pg_temp.l(5)),
  (select tier_when_requested::text from public.loan_behaviour where loan_id = pg_temp.l(4));

-- Base lessons (20261130110000) lands later or earlier: the columns fill as soon as the table exists, with
-- no change to the view. Stand-in table with the columns the signals read.
create table if not exists public.base_lesson_attempts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null, shown_at text not null default 'cashout',
  status text not null default 'started', replay boolean not null default false, started_at timestamptz not null default now(),
  wrong_picks integer not null default 0, check_tries integer not null default 0);
insert into public.base_lesson_attempts (user_id, kind, shown_at, status, replay, started_at, wrong_picks, check_tries) values
  (pg_temp.u(3), 'lesson', 'cashout', 'finished', false, now() - interval '9 days', 0, 1),       -- first-try pass
  (pg_temp.u(3), 'lesson', 'cashout', 'finished', false, now() - interval '8 days', 2, 2),       -- passed on the 2nd try, 2 wrong
  (pg_temp.u(3), 'pinball', 'cashout', 'abandoned', false, now() - interval '8 days', 3, 0),     -- game, 3 wrong
  (pg_temp.u(3), 'pinball', 'cashout', 'finished', true, now() - interval '7 days', 5, 0),       -- replay for fun: left out
  (pg_temp.u(3), 'lesson', 'cashout', 'finished', false, now() - interval '40 days', 0, 1),      -- before this loan was requested
  (pg_temp.u(3), 'basket', 'cashout', 'finished', false, now() - interval '1 hour', 1, 0);       -- after this loan was repaid
insert into results select 'lessons columns fill from base_lesson_attempts inside the loan (no replays): 3 attempts, 1 first-try pass, 5 wrong picks',
  (select lessons_attempts = 3 and lessons_first_try_passes = 1 and learning_wrong_picks = 5 from public.loan_behaviour where loan_id = pg_temp.l(4)),
  (select lessons_attempts || '/' || lessons_first_try_passes || '/' || learning_wrong_picks from public.loan_behaviour where loan_id = pg_temp.l(4));
insert into results select 'a loan with no attempts in it reads 0, not NULL, once the table exists',
  (select lessons_attempts = 0 and lessons_first_try_passes = 0 and learning_wrong_picks = 0 from public.loan_behaviour where loan_id = pg_temp.l(10)),
  (select lessons_attempts::text from public.loan_behaviour where loan_id = pg_temp.l(10));
-- Fee discount (20261130090000) lands later or earlier: NULL without its tables, values once they exist.
insert into results select 'discount columns are NULL while the fee discount tables do not exist',
  (select bool_and(discount_amount is null and discount_state is null and discount_earned is null) from public.loan_behaviour), null;
create table if not exists public.fee_discount_credits (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, earned_loan_id uuid not null unique, amount numeric(12, 6) not null,
  expires_at timestamptz not null default now() + interval '60 days');
create table if not exists public.fee_discount_uses (
  id uuid primary key default gen_random_uuid(), credit_id uuid not null, user_id uuid not null, loan_id uuid unique,
  amount numeric(12, 6) not null, state text not null);
-- l2 (u2, repaid on time) earned one; it was attached to their next request l3; l4's was given back unused.
insert into public.fee_discount_credits (id, user_id, earned_loan_id, amount) values
  ('22222222-0000-0000-0000-000000000001', pg_temp.u(2), pg_temp.l(2), 1);
insert into public.fee_discount_uses (credit_id, user_id, loan_id, amount, state) values
  ('22222222-0000-0000-0000-000000000001', pg_temp.u(2), pg_temp.l(3), 1, 'attached'),
  ('22222222-0000-0000-0000-000000000001', pg_temp.u(3), pg_temp.l(4), 1, 'released'),
  ('22222222-0000-0000-0000-000000000001', pg_temp.u(2), null, 1, 'held');   -- only a hold: on no loan
insert into results select 'discount at request: l3 carries $1 attached, l4 $1 released, a loan without one NULL',
  (select discount_amount = 1 and discount_state = 'attached' from public.loan_behaviour where loan_id = pg_temp.l(3))
  and (select discount_amount = 1 and discount_state = 'released' from public.loan_behaviour where loan_id = pg_temp.l(4))
  and (select discount_amount is null and discount_state is null from public.loan_behaviour where loan_id = pg_temp.l(10)),
  (select string_agg(coalesce(discount_amount::text, 'null') || ':' || coalesce(discount_state, 'null'), ',' order by loan_id) from public.loan_behaviour where loan_id in (pg_temp.l(3), pg_temp.l(4), pg_temp.l(10)));
insert into results select 'discount earned: yes on the loan whose repayment earned it (l2), no (not NULL) on the others',
  (select discount_earned from public.loan_behaviour where loan_id = pg_temp.l(2))
  and (select bool_and(discount_earned = false) from public.loan_behaviour where loan_id <> pg_temp.l(2)), null;
insert into results select 'the view is still one row per loan with the discount tables in place',
  (select count(*) from public.loan_behaviour) = (select count(*) from public.loans), null;
select pg_temp.try('export: admin again', pg_temp.u(99), $q$select public.admin_loan_behaviour(current_date - 400, current_date + 1)::text$q$);
insert into results select 'the admin export carries the same lesson, tier and discount values',
  (select (r ->> 'lessons_attempts')::int = 3 and (r ->> 'tier_when_requested')::int = 3 and (r ->> 'discount_amount')::numeric = 1 and r ->> 'discount_state' = 'released' and (r ->> 'discount_earned') = 'false'
   from jsonb_array_elements(pg_temp.val('export: admin again')::jsonb -> 'rows') r where (r ->> 'loan_id')::uuid = pg_temp.l(4)),
  null;

-- ── Housekeeping ───────────────────────────────────────────────────────────────────────────────────────
insert into results select 'every new public function has search_path set to empty',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('save_loan_request_context', 'why_now_card_state', 'why_now_card_info', 'admin_user_auto_signals',
                                                           'save_repay_source', 'repay_source_card_state', 'income_refresh_state', 'admin_loan_behaviour')
                and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))), null;
insert into results select 'private helpers not executable by borrowers',
  not has_function_privilege('authenticated', 'private.next_quick_question(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.why_now_mode()', 'execute'), null;
insert into results select 'payment facts hidden from borrowers', not has_table_privilege('authenticated', 'public.repay_payment_facts', 'select'), null;
insert into results select 'no trigger on loans was added', not exists (select 1 from pg_trigger where tgrelid = 'public.loans'::regclass and not tgisinternal), null;

select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists private;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$
  select auth.uid() = '00000000-0000-0000-0000-000000000099'::uuid $$;
grant usage on schema private to anon, authenticated;
grant execute on function private.current_user_is_admin() to anon, authenticated;
create schema if not exists app_private;
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.loans (
  id uuid primary key, borrower_user_id uuid, loan_status text, repayment_status public.repayment_status,
  created_at timestamptz not null default now(), funded_at timestamptz, due_date timestamptz, due_timezone text,
  repaid_at timestamptz, updated_at timestamptz default now(), refunded_at timestamptz, is_test boolean default false,
  loan_amount numeric, total_repayment_amount numeric, limit_when_requested numeric, repayment_schedule_late_at timestamptz,
  reason text, borrower_wallet text
);
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'pending',
  verdict text, decision text, created_at timestamptz not null default now()
);
create table public.borrower_limit_ceilings (user_id uuid primary key, ceiling_usd numeric default 35, group_id text);
create table public.pace_level_history (id uuid primary key default gen_random_uuid(), user_id uuid not null, from_level integer not null, to_level integer not null, reason text, created_at timestamptz not null default now());
create table public.game_lucky_tries (id uuid primary key default gen_random_uuid(), user_id uuid not null, try_day date not null, created_at timestamptz not null default now(), unique (user_id, try_day));
create table public.chomp_sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null, started_at timestamptz not null default now());
create table public.pace_quest_completions (id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz not null default now());
create table public.pace_quiz_attempts (id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz not null default now());
create table public.auth_device_log (user_id uuid not null, device_hash text not null, seen_on date not null default current_date, primary key (user_id, device_hash, seen_on));
create table public.loan_notifications (id uuid primary key default gen_random_uuid(), loan_id uuid not null, user_id uuid not null, notification_type text not null, email_sent_at timestamptz default now());
create table public.messenger_reminder_sends (id bigserial primary key, loan_id uuid not null, user_id uuid not null, status text not null default 'sending', sent_at timestamptz);
-- Copies of the real timing helpers (20261117090000, 20261116120000, 20261118170000).
create or replace function app_private.is_usable_timezone(p_zone text) returns boolean language plpgsql stable set search_path to '' as $$
begin
  if p_zone is null
     or p_zone ~* '^(utc|gmt|etc/|zulu|universal|uct|posix|right/|factory|localtime|systemv/)'
     or p_zone !~ '^[A-Za-z]+/[A-Za-z0-9_+\-/]+$' then
    return false;
  end if;
  perform now() at time zone p_zone;
  return true;
exception when others then
  return false;
end;
$$;
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql stable set search_path to '' as $$
  select (p_day + 1)::timestamp
    at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end);
$$;
create or replace function app_private.loan_reward_from_at(p_loan public.loans) returns timestamptz language sql stable set search_path to '' as $function$
  with z as (
    select case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end as zone,
      coalesce(p_loan.funded_at, p_loan.created_at) as funded,
      app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone) as final_due
  ),
  h as (
    select z.*, z.funded + (z.final_due - z.funded) / 2 as halfway from z
  )
  select greatest(((h.halfway at time zone h.zone)::date)::timestamp at time zone h.zone, h.funded + interval '48 hours') from h;
$function$;
\endif

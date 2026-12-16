-- Tests for 20261215260000_signup_no_papers.sql (and the "does not ask again" part of 20261215205000_returning_card.sql).
-- Run on a throwaway local Postgres, in this order:
--   1. this file (the stand-ins, the \else block);
--   2. 20261215205000_returning_card.sql, then 20261215260000_signup_no_papers.sql and 20261215280000_signup_no_papers_fixes.sql,
--      and 20261216115000_no_papers_answers_dont_count.sql, each twice (they must be safe to re-run);
--   3. this file with -v run_tests=1.
-- Made-up people only.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
-- The rule, switched on `ago` ago. The trigger never takes a typed on_since, so the test steps around it.
create or replace function pg_temp.on_since(ago interval, extra jsonb default '{}'::jsonb) returns void language plpgsql as $$
begin
  alter table public.telegram_bot_settings disable trigger signup_no_papers_switch_stamp;
  perform pg_temp.sw('signup_no_papers', (jsonb_build_object('on', true, 'remind_days', jsonb_build_array(2, 5), 'reject_days', 7,
                                                             'on_since', now() - ago) || extra)::text);
  alter table public.telegram_bot_settings enable trigger signup_no_papers_switch_stamp;
end $$;
create or replace function pg_temp.daytime(p_on boolean) returns void language plpgsql as $$
begin
  execute format('create or replace function app_private.no_papers_daytime(p_now timestamptz default now()) returns boolean language sql stable set search_path = '''' as $f$ select %s $f$', case when p_on then 'true' else 'false' end);
end $$;
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.signup_no_papers_steps; delete from public.loans; delete from public.proof_requests; delete from public.paper_passes;
  delete from public.income_documents; delete from public.borrower_statements; delete from public.borrower_evidence; delete from public.evidence_card_attempts;
  delete from public.paper_sends; delete from public.messenger_attachments; delete from public.messenger_contact_events; delete from public.messenger_contacts;
  delete from public.messenger_inbound; delete from public.messenger_meta_links; delete from public.linked_account_alerts; delete from public.loan_access_requests;
  delete from public.call_events; delete from public.pre_screenings; delete from public.loan_checkins; delete from storage.objects; delete from public.users;
  delete from public.telegram_bot_settings where key in ('income_doc_passes', 'returning_card_home', 'returning_card');
  perform pg_temp.sw('signup_no_papers', '{"on": false, "remind_days": [2, 5], "reject_days": 7}');
  perform pg_temp.daytime(true);
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
-- A new sign-up who started pre-screening `ago` ago and never sent anything.
create or replace function pg_temp.person(n int, ago interval default '10 days') returns uuid language plpgsql as $$
begin
  insert into public.users (id, username, display_name, created_at, loan_access_status, messenger_psid)
  values (pg_temp.u(n), 'maria' || n, 'Maria Santos', now() - ago, 'none', 'contact-' || n);
  insert into public.pre_screenings (user_id, created_at, token, status, name) values (pg_temp.u(n), now() - ago, 'tok' || n, 'open', 'Maria');
  return pg_temp.u(n);
end $$;
create or replace function pg_temp.verdict(n int) returns text language sql as $$
  select coalesce(r->>'verdict', '?') || coalesce(':' || (r->>'why'), '') from (select app_private.no_papers_state(pg_temp.u(n), app_private.no_papers_switch(), now()) r) x $$;
-- The day 5 reminder (and day 2), sent `ago` ago with these channels, for the person's current clock; deadline yesterday.
create or replace function pg_temp.reminded(n int, ago interval, ways text[] default array['Messenger']) returns void language plpgsql as $$
declare v_clock timestamptz := app_private.no_papers_clock(pg_temp.u(n), app_private.no_papers_switch());
begin
  insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result)
  values (pg_temp.u(n), 'day2', v_clock, now() - ago - interval '3 days', array['Messenger'], now() - ago - interval '3 days', 'sent');
  insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, deadline, ways, sent_at, result)
  values (pg_temp.u(n), 'day5', v_clock, now() - ago, ((now() at time zone 'Asia/Manila')::date - 1), ways,
          case when cardinality(ways) > 0 then now() - ago end, case when cardinality(ways) > 0 then 'sent' else 'unreached' end);
end $$;
create or replace function pg_temp.status(n int) returns text language sql as $$
  select loan_access_status || coalesce(':' || loan_access_reject_reason, '') from public.users where id = pg_temp.u(n) $$;
-- One run as the server makes it (signupNoPapers.ts): the void step first, then the sweep. Dry: the sweep alone.
create or replace function pg_temp.sweep(p_dry boolean) returns jsonb language plpgsql as $$
declare n integer := 0;
begin
  if not p_dry then n := public.signup_no_papers_void(); end if;
  return public.signup_no_papers_sweep(p_dry) || case when n > 0 then jsonb_build_object('restarted', n) else '{}' end;
end $$;
create or replace function pg_temp.items(r jsonb) returns text language sql as $$
  select coalesce(string_agg(right(x->>'user_id', 2) || ':' || (x->>'step'), ',' order by x->>'user_id'), '') from jsonb_array_elements(r->'items') x $$;
create or replace function pg_temp.rejects(r jsonb) returns text language sql as $$
  select coalesce(string_agg(right(x #>> '{}', 2), ',' order by x #>> '{}'), '') from jsonb_array_elements(r->'rejects') x $$;
-- A person due to be turned down: started 20 days ago, switch on 20 days, both reminders sent, the deadline over.
create or replace function pg_temp.due(n int) returns void language plpgsql as $$
begin
  perform pg_temp.person(n, '20 days');
  perform pg_temp.reminded(n, '30 hours');
end $$;

-- 1) The switch --------------------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.due(1);
select pg_temp.check('switch off: nobody is due, nothing is claimed, the turn-down says off',
  pg_temp.verdict(1) = 'skip:switch_off' and pg_temp.sweep(false) = '{"on": false, "items": [], "rejects": [], "check_whatsapp": []}'::jsonb
  and public.signup_no_papers_reject(pg_temp.u(1)) = 'off' and pg_temp.status(1) = 'none'
  and (select count(*) from public.signup_no_papers_steps) = 2);
update public.telegram_bot_settings set value = '{"on": true, "remind_days": [2, 5], "reject_days": 7, "on_since": "2020-01-01T00:00:00Z"}' where key = 'signup_no_papers';
select pg_temp.check('turned on: the database stamps on_since = now, a typed one is never kept',
  ((select value::jsonb->>'on_since' from public.telegram_bot_settings where key = 'signup_no_papers')::timestamptz) > now() - interval '1 minute');
select pg_temp.check('...so turning it on turns NOBODY down that day (even with old reminders on file)',
  pg_temp.verdict(1) like 'wait:%' and pg_temp.rejects(pg_temp.sweep(true)) = '' and public.signup_no_papers_reject(pg_temp.u(1)) like 'not_yet'
  and pg_temp.status(1) = 'none');
select pg_temp.check('...nor reminds anyone that day', pg_temp.items(pg_temp.sweep(false)) = '' and (select count(*) from public.signup_no_papers_steps) = 2);
update public.telegram_bot_settings set value = '{"on": true, "remind_days": [3, 5], "reject_days": 7}' where key = 'signup_no_papers';
select pg_temp.check('an edit while on keeps the first on_since',
  ((select value::jsonb->>'on_since' from public.telegram_bot_settings where key = 'signup_no_papers')::timestamptz) > now() - interval '1 minute'
  and (select value::jsonb->'remind_days' from public.telegram_bot_settings where key = 'signup_no_papers') = '[3, 5]'::jsonb);
update public.telegram_bot_settings set value = '{"on": false}' where key = 'signup_no_papers';
select pg_temp.check('off drops on_since', (select value::jsonb from public.telegram_bot_settings where key = 'signup_no_papers') = '{"on": false}'::jsonb);
select pg_temp.on_since('20 days', '{"remind_days": [5, 5]}');
select pg_temp.check('days out of order: off', app_private.no_papers_switch() is null);
select pg_temp.on_since('20 days', '{"reject_days": 5}');
select pg_temp.check('turn-down on the day 5 reminder''s day: off', app_private.no_papers_switch() is null);
select pg_temp.sw('signup_no_papers', 'not json');
select pg_temp.check('not JSON: off', app_private.no_papers_switch() is null);

-- 2) The turn-down, when everything says so -----------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(1);
select pg_temp.check('due: the sweep lists them for the turn-down', pg_temp.verdict(1) = 'reject' and pg_temp.rejects(pg_temp.sweep(true)) = '01');
select public.signup_no_papers_reject(pg_temp.u(1)) as r \gset
select pg_temp.check('...and the turn-down goes through: rejected, reason no_papers, recorded',
  :'r' = 'rejected' and pg_temp.status(1) = 'rejected:no_papers'
  and (select count(*) from public.signup_no_papers_steps where step = 'reject' and result = 'flipped') = 1);
select pg_temp.check('...never twice', public.signup_no_papers_reject(pg_temp.u(1)) = 'decided' and pg_temp.verdict(1) = 'skip:decided');

-- 3) Papers, from anywhere, readable or not: never turned down ----------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(n) from generate_series(1, 12) n;
insert into public.evidence_card_attempts (user_id, card, path, readable) values (pg_temp.u(1), 'bill', 'x', false);
insert into public.income_documents (user_id, status, verdict) values (pg_temp.u(2), 'failed', 'resend');
insert into public.borrower_statements (user_id, status) values (pg_temp.u(3), 'open');
insert into public.messenger_attachments (contact_id, user_id, kind, sent_at) values ('contact-4', null, 'image', now() - interval '40 days');
insert into storage.objects (bucket_id, name) values ('income-docs', pg_temp.u(5)::text || '/statement-abc.jpg');
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tok6/intake-gcash-1.jpg');
update public.pre_screenings set draft_intake = '{"gcash": {"files": [{"path": "tok7/intake-gcash-1.jpg"}]}}' where user_id = pg_temp.u(7);
update public.pre_screenings set intake_reads = '{"proof": {"readable": false}}' where user_id = pg_temp.u(8);
insert into public.proof_requests (user_id, items, status, files, created_at) values (pg_temp.u(9), '[]', 'reviewed', '[{"path": "p"}]', now() - interval '30 days');
insert into public.borrower_evidence (user_id, key) values (pg_temp.u(10), 'bills:bill');
update public.pre_screenings set intake_reads = '{"rules": {"history30": true}}' where user_id = pg_temp.u(11);
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tok12/work_q1-abc.webm');
select pg_temp.check('one unreadable photo (a dashboard card): never', pg_temp.verdict(1) = 'skip:sent_papers');
select pg_temp.check('a failed read on /documents: never', pg_temp.verdict(2) = 'skip:sent_papers');
select pg_temp.check('a statement started: never', pg_temp.verdict(3) = 'skip:sent_papers');
select pg_temp.check('a Messenger photo not linked to the account (contact id only): never', pg_temp.verdict(4) = 'skip:sent_papers');
select pg_temp.check('only the file in their folder: never', pg_temp.verdict(5) = 'skip:sent_papers');
select pg_temp.check('only the file in the pre-screening folder: never', pg_temp.verdict(6) = 'skip:sent_papers');
select pg_temp.check('a file on a sign-up card, not sent yet: never', pg_temp.verdict(7) = 'skip:sent_papers');
select pg_temp.check('an unreadable pre-screening read: never', pg_temp.verdict(8) = 'skip:sent_papers');
select pg_temp.check('files on an old proof link: never', pg_temp.verdict(9) = 'skip:sent_papers');
select pg_temp.check('dashboard evidence: never', pg_temp.verdict(10) = 'skip:sent_papers');
select pg_temp.check('the history-30 stamp alone is not a paper', pg_temp.verdict(11) = 'reject');
select pg_temp.check('an answer video is not a paper', pg_temp.verdict(12) = 'reject');
select pg_temp.check('the sweep turns down only those two', pg_temp.rejects(pg_temp.sweep(true)) = '11,12');
select pg_temp.check('...and the turn-down itself refuses the others',
  public.signup_no_papers_reject(pg_temp.u(1)) = 'sent_papers' and pg_temp.status(1) = 'none');

-- 4) Talking to us moves the clock ----------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(1); select pg_temp.due(2); select pg_temp.due(3); select pg_temp.due(4);
insert into public.messenger_contact_events (user_id, contact_id, kind, occurred_at) values (null, 'contact-1', 'message', now() - interval '1 day');
update public.pre_screenings set draft_at = now() - interval '1 day' where user_id = pg_temp.u(2);
insert into public.messenger_inbound (mid, psid, created_at) values ('mid-000003', '99999', now() - interval '1 day');
insert into public.messenger_meta_links (user_id, meta_psid) values (pg_temp.u(3), '99999');
insert into public.linked_account_alerts (user_id, team_cleared_at) values (pg_temp.u(4), now() - interval '1 day');
select pg_temp.check('wrote to us yesterday (Messenger): not turned down, the old reminders no longer count',
  pg_temp.verdict(1) = 'wait:not_yet' and public.signup_no_papers_reject(pg_temp.u(1)) = 'not_yet' and pg_temp.status(1) like 'none%');
select pg_temp.check('answered a question yesterday: not turned down', pg_temp.verdict(2) = 'wait:not_yet');
select pg_temp.check('wrote through our own Messenger app yesterday: not turned down', pg_temp.verdict(3) = 'wait:not_yet');
select pg_temp.check('the team''s /reopen yesterday: not turned down', pg_temp.verdict(4) = 'wait:not_yet');

-- 5) What protects them -------------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(n) from generate_series(1, 14) n;
update public.users set video_call_booking_uid = 'cal-1', video_call_starts_at = now() + interval '2 days' where id = pg_temp.u(1);
update public.users set video_call_outcome = 'attended' where id = pg_temp.u(2);
update public.users set video_call_starts_at = now() - interval '6 days' where id = pg_temp.u(3);
insert into public.proof_requests (user_id, items, status) values (pg_temp.u(4), '[]', 'open');
insert into public.loans (borrower_user_id, loan_status, repayment_status, created_at) values (pg_temp.u(5), 'Requested', 'Unpaid', now() - interval '60 days');
insert into public.paper_passes (user_id, reason, ends_at, cancelled_at) values (pg_temp.u(6), 'team said so', now() - interval '1 day', null);
select pg_temp.sw('income_doc_passes', '[{"user": "' || pg_temp.u(7) || '", "from": "2026-01-01", "until": "2026-01-02"}]');
insert into public.loan_access_requests (user_id, channel, status, created_at) values (pg_temp.u(8), 'messenger', 'pending', now() - interval '30 days');
update public.pre_screenings set status = 'graded', sent_at = now() - interval '21 days' where user_id = pg_temp.u(9);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(10);
update public.users set is_test = true where id = pg_temp.u(11);
update public.users set market = 'ID' where id = pg_temp.u(12);
insert into public.call_events (user_id, kind, recorded_at) values (pg_temp.u(13), 'unconfirmed', now() - interval '3 days');
insert into public.linked_account_alerts (user_id, hold_at) values (pg_temp.u(14), now() - interval '30 days');
select pg_temp.check('a call booked', pg_temp.verdict(1) = 'skip:call');
select pg_temp.check('a call done', pg_temp.verdict(2) = 'skip:call');
select pg_temp.check('a call 6 days ago', pg_temp.verdict(3) = 'skip:call');
select pg_temp.check('a proof link open', pg_temp.verdict(4) = 'skip:proof_link');
select pg_temp.check('a past loan (any loan, ever)', pg_temp.verdict(5) = 'skip:had_a_loan');
select pg_temp.check('a pass (even an ended one)', pg_temp.verdict(6) = 'skip:pass');
select pg_temp.check('a one-person pass in the setting', pg_temp.verdict(7) = 'skip:pass');
select pg_temp.check('a request waiting on the team', pg_temp.verdict(8) = 'skip:call_or_request');
select pg_temp.check('a finished pre-screening nobody decided', pg_temp.verdict(9) = 'skip:waiting_on_team');
select pg_temp.check('approved', pg_temp.verdict(10) = 'skip:decided');
select pg_temp.check('a test account', pg_temp.verdict(11) = 'skip:test');
select pg_temp.check('Indonesia', pg_temp.verdict(12) = 'skip:indonesia');
select pg_temp.check('a call slot let go 3 days ago', pg_temp.verdict(13) = 'skip:call');
select pg_temp.check('a linked-home hold', pg_temp.verdict(14) = 'skip:linked_hold');
select pg_temp.check('none of them is listed or turned down',
  pg_temp.rejects(pg_temp.sweep(true)) = '' and (select count(*) from generate_series(1, 14) n where public.signup_no_papers_reject(pg_temp.u(n)) = 'rejected') = 0
  and (select count(*) from public.users where loan_access_status = 'rejected') = 0);
update public.pre_screenings set followup_sent_at = now() - interval '21 days' + interval '1 hour' where user_id = pg_temp.u(9);
select pg_temp.check('...a follow-up we asked and they never answered: theirs again', pg_temp.verdict(9) = 'reject');
select pg_temp.on_since('20 days', jsonb_build_object('paused_until', now() + interval '2 days'));
select pg_temp.check('new users paused (paused_until in the switch): nobody',
  pg_temp.verdict(9) = 'skip:new_users_paused' and (pg_temp.sweep(false)->>'paused')::boolean);
select pg_temp.on_since('20 days', jsonb_build_object('paused_until', now() - interval '1 day'));
select pg_temp.check('...the pause ended yesterday: the clock starts again from its end', pg_temp.verdict(9) = 'wait:not_yet');

-- 6) The day 5 reminder must really have gone out, a day before ---------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '20 days'); select pg_temp.reminded(1, '30 hours', array[]::text[]);
select pg_temp.person(2, '20 days'); select pg_temp.reminded(2, '20 hours');
select pg_temp.person(3, '20 days'); select pg_temp.reminded(3, '30 hours');
update public.signup_no_papers_steps set deadline = (now() at time zone 'Asia/Manila')::date where user_id = pg_temp.u(3) and step = 'day5';
select pg_temp.check('day 5 failed on every channel: never turned down', pg_temp.verdict(1) = 'wait:day5_not_delivered'
  and public.signup_no_papers_reject(pg_temp.u(1)) = 'day5_not_delivered');
select pg_temp.check('day 5 went out 20 hours ago: not yet', pg_temp.verdict(2) = 'wait:after_day5' and public.signup_no_papers_reject(pg_temp.u(2)) = 'after_day5');
select pg_temp.check('the date it promised is today: not yet', pg_temp.verdict(3) = 'wait:after_day5');
select pg_temp.check('none rejected', (select count(*) from public.users where loan_access_status = 'rejected') = 0);

-- 7) An upload between the check and the turn-down stops it --------------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(1); select pg_temp.due(2);
select pg_temp.check('both listed', pg_temp.rejects(pg_temp.sweep(false)) = '01,02');
insert into public.income_documents (user_id, status) values (pg_temp.u(1), 'pending');
select pg_temp.check('a photo landed after the sweep: the turn-down checks again and stops',
  public.signup_no_papers_reject(pg_temp.u(1)) = 'sent_papers' and pg_temp.status(1) = 'none');
-- The same, landing WHILE the turn-down is being written (a trigger stands in for the upload).
create or replace function pg_temp.upload_now() returns trigger language plpgsql as $$
begin insert into public.evidence_card_attempts (user_id, card, path) values (new.id, 'bill', 'y'); return new; end $$;
create trigger zz_upload_now after update of loan_access_status on public.users for each row execute function pg_temp.upload_now();
select public.signup_no_papers_reject(pg_temp.u(2)) as r2 \gset
select pg_temp.check('a photo landing as it is written: the last look undoes it all',
  :'r2' = 'papers_arrived' and pg_temp.status(2) = 'none'
  and (select count(*) from public.evidence_card_attempts) = 0 and (select count(*) from public.signup_no_papers_steps where step = 'reject') = 0);
drop trigger zz_upload_now on public.users;

-- 8) Reminders: day 2, then day 5, one each, never twice, never at night, never on a day we already messaged ---------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '3 days');
select pg_temp.person(2, '1 day');
select pg_temp.person(3, '3 days');
update public.users set prescreen_start_nudged_at = now() where id = pg_temp.u(3);
select pg_temp.check('day 2: due for the one 3 days in, not the one 1 day in, not the one nudged today',
  pg_temp.items(pg_temp.sweep(true)) = '01:day2' and pg_temp.verdict(3) = 'wait:messaged_today');
select pg_temp.check('a dry run writes nothing', (select count(*) from public.signup_no_papers_steps) = 0);
select pg_temp.daytime(false);
select pg_temp.check('night: nothing is claimed or sent, the turn-down says night',
  (pg_temp.sweep(false)->>'night')::boolean and pg_temp.items(pg_temp.sweep(false)) = '' and (select count(*) from public.signup_no_papers_steps) = 0
  and public.signup_no_papers_reject(pg_temp.u(1)) = 'night');
select pg_temp.daytime(true);
select pg_temp.sweep(false) as first \gset
select pg_temp.check('two runs at once: the first claims it, the second gets nothing',
  pg_temp.items(:'first'::jsonb) = '01:day2' and pg_temp.items(pg_temp.sweep(false)) = ''
  and (select count(*) from public.signup_no_papers_steps where user_id = pg_temp.u(1)) = 1);
select pg_temp.check('...and a claimed reminder is not "sent" until a channel takes it',
  (select sent_at is null and ways is null from public.signup_no_papers_steps where user_id = pg_temp.u(1)));
update public.pre_screenings set created_at = now() - interval '6 days' where user_id = pg_temp.u(1);
update public.signup_no_papers_steps set claimed_at = now() - interval '3 days', ways = array['Messenger'], sent_at = now() - interval '3 days',
  clock_at = (select max(created_at) from public.pre_screenings where user_id = pg_temp.u(1)) where user_id = pg_temp.u(1);
select pg_temp.check('day 5, with the date from SQL: weekday and day agree',
  (select x->>'step' = 'day5'
      and x->>'deadline_en' = to_char((x->>'deadline')::date, 'FMDay, FMMonth FMDD')
      -- clock + 7 is tomorrow, but the date is never under 2 days after the day 5 send (round 2: no short week)
      and (x->>'deadline')::date = ((now() + interval '2 days') at time zone 'Asia/Manila')::date
      and x->>'deadline_fil' like '%, % ' || extract(day from (x->>'deadline')::date)::int
   from jsonb_array_elements(pg_temp.sweep(true)->'items') x where x->>'user_id' = pg_temp.u(1)::text));
select pg_temp.check('a Filipino weekday is a real one', app_private.no_papers_manila_day('2026-12-18', 'fil') = 'Biyernes, Disyembre 18'
  and app_private.no_papers_manila_day('2026-12-18', 'en') = 'Friday, December 18');
update public.signup_no_papers_steps set claimed_at = now() - interval '10 hours' where user_id = pg_temp.u(1);
select pg_temp.check('day 5 never within a day of day 2', pg_temp.verdict(1) = 'wait:messaged_today' or pg_temp.verdict(1) = 'wait:not_yet');

-- 9) At most 10 turn-downs a run --------------------------------------------------------------------------------------------
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(n) from generate_series(1, 13) n;
select pg_temp.check('the sweep lists at most 10', jsonb_array_length(pg_temp.sweep(true)->'rejects') = 10);
select pg_temp.check('...and the turn-down stops at 10 an hour',
  (select count(*) from generate_series(1, 13) n where public.signup_no_papers_reject(pg_temp.u(n)) = 'rejected') = 10
  and public.signup_no_papers_reject(pg_temp.u(13)) in ('cap', 'decided'));
select pg_temp.sw('signup_no_papers', '{"on": false}');
select pg_temp.check('the switch off before the turn-down: nothing', public.signup_no_papers_reject(pg_temp.u(12)) = 'off');
select pg_temp.on_since('20 days');
select pg_temp.check('a dry run writes nothing',
  (pg_temp.sweep(true)->>'on')::boolean and (select count(*) from public.signup_no_papers_steps where step <> 'reject') = 26);
select pg_temp.sw('signup_no_papers', '{"on": false}');
select pg_temp.check('...(switch off) the preview says so and writes nothing',
  (pg_temp.sweep(true)->>'preview')::boolean and (select count(*) from public.signup_no_papers_steps) = 36);

-- 10) Who can call what ------------------------------------------------------------------------------------------------------
select pg_temp.check('the sweep and the turn-down: service role only',
  not has_function_privilege('authenticated', 'public.signup_no_papers_sweep(boolean)', 'execute')
  and not has_function_privilege('anon', 'public.signup_no_papers_reject(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.signup_no_papers_reject(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.signup_no_papers_reject(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.no_papers_state(uuid, jsonb, timestamptz)', 'execute'));
select pg_temp.check('the home card: signed-in people only', has_function_privilege('authenticated', 'public.home_checkin_card()', 'execute')
  and not has_function_privilege('anon', 'public.home_checkin_card()', 'execute'));

-- 11) B. The home card ----------------------------------------------------------------------------------------------------
select pg_temp.reset();
insert into public.users (id, username, loan_access_status) values (pg_temp.u(1), 'ana', 'approved'), (pg_temp.u(2), 'ben', 'approved');
insert into public.loans (borrower_user_id, loan_status, repayment_status, funded_at, due_date) values (pg_temp.u(1), 'Lent', 'Unpaid', now() - interval '3 days', now() + interval '10 days');
insert into public.pre_screenings (user_id, token, name, intake) values (pg_temp.u(1), 'tokA', 'Ana', '{"work": "job", "rent": {"mode": "pay", "amount": 3500}, "band": "b10"}');
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
select pg_temp.check('switch missing: no card', public.home_checkin_card() = '{"show": false}'::jsonb);
select pg_temp.sw('returning_card_home', 'off');
select pg_temp.check('switch off: no card', public.home_checkin_card() = '{"show": false}'::jsonb);
select pg_temp.sw('returning_card_home', 'on');
select pg_temp.check('on: approved, a loan open, never answered: the card, with what they said at sign-up (and nothing else)',
  public.home_checkin_card() = '{"show": true, "known": {"work": "job", "rent": {"mode": "pay", "amount": 3500}}}'::jsonb);
select pg_temp.sw('returning_card_home', '["' || pg_temp.u(2) || '"]');
select pg_temp.check('a list without them: no card', public.home_checkin_card() = '{"show": false}'::jsonb);
select pg_temp.sw('returning_card_home', '["' || pg_temp.u(1) || '"]');
select pg_temp.check('a list with them: the card', (public.home_checkin_card()->>'show')::boolean);
select pg_temp.sw('returning_card_home', '{"on": true}');
select pg_temp.check('anything else: off', public.home_checkin_card() = '{"show": false}'::jsonb);
select pg_temp.sw('returning_card_home', 'on');
update public.loans set due_date = now() - interval '2 hours';
select pg_temp.check('late (locked to /repay): no card', public.home_checkin_card() = '{"show": false}'::jsonb);
update public.loans set due_date = now() + interval '3 hours';
select pg_temp.check('due later today: the card (the dashboard puts it under the loan)', (public.home_checkin_card()->>'show')::boolean);
update public.users set is_test = true where id = pg_temp.u(1);
select pg_temp.check('a test account: no card', public.home_checkin_card() = '{"show": false}'::jsonb);
update public.users set is_test = false, market = 'ID' where id = pg_temp.u(1);
select pg_temp.check('Indonesia: no card', public.home_checkin_card() = '{"show": false}'::jsonb);
update public.users set market = null, loan_access_status = 'none' where id = pg_temp.u(1);
select pg_temp.check('not approved: no card', public.home_checkin_card() = '{"show": false}'::jsonb);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(1);
select set_config('request.jwt.claim.sub', pg_temp.u(2)::text, false);
insert into public.pre_screenings (user_id, token, name, intake) values (pg_temp.u(2), 'tokB', 'Ben', '{"work": "sell"}');
select pg_temp.check('answered the sign-up cards and never funded: no card (as the loan form)', public.home_checkin_card() = '{"show": false}'::jsonb);
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
select pg_temp.sw('returning_card', 'on');
select pg_temp.check('the loan form would ask in full now', public.loan_checkin_state()->>'mode' = 'full');
select public.save_loan_checkin('{"work": "none", "side": {"has": "no", "from": []}, "rent": {"mode": "none"}, "bills": {"none": true},
     "debts": {"has": "no", "who": []}, "app": {"used": "no"}, "payback": "family", "backup": "family"}'::jsonb, false) as saved \gset
select pg_temp.check('finishing saves once through save_loan_checkin',
  :'saved' and (select count(*) from public.loan_checkins where user_id = pg_temp.u(1)) = 1);
select pg_temp.check('...the card is gone', public.home_checkin_card() = '{"show": false}'::jsonb);
select pg_temp.check('...and the loan form does not ask again', public.loan_checkin_state()->>'mode' = 'none');
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: no card', public.home_checkin_card() = '{"show": false}'::jsonb);


-- ══ Fixes after review (20261215280000) ═══════════════════════════════════════════════════════════════════════
-- R1) A warning only counts while they stayed eligible without a break.
select pg_temp.reset();
select pg_temp.on_since('60 days');
select pg_temp.due(n) from generate_series(1, 11) n;
select public.signup_no_papers_reject(pg_temp.u(n)) from generate_series(1, 10) n;
update public.signup_no_papers_steps set claimed_at = now() - interval '31 days' where step = 'reject';
-- "For now" ran out: the retry job puts them back to none (nothing else written).
update public.users set loan_access_status = 'none' where id in (select pg_temp.u(n) from generate_series(1, 10) n);
update public.users set created_at = now() - interval '400 days' where id = pg_temp.u(11);
select pg_temp.check('R1 turned down by this rule, back to none: a fresh clock, not turned down again',
  pg_temp.verdict(1) = 'wait:not_yet' and public.signup_no_papers_reject(pg_temp.u(1)) = 'not_yet' and pg_temp.status(1) like 'none%');
select pg_temp.check('R1 ...and they never fill the 10-a-run list: the one really due is listed',
  pg_temp.rejects(pg_temp.sweep(true)) = '11' and pg_temp.verdict(11) = 'reject');
update public.signup_no_papers_restarts set restart_at = now() - interval '3 days' where user_id = pg_temp.u(1);
select pg_temp.sweep(false) as r1 \gset
select pg_temp.check('R1 ...two days on, a fresh day 2 reminder (no unique-key clash)',
  pg_temp.items(:'r1'::jsonb) like '%01:day2%');

select pg_temp.reset();
select pg_temp.on_since('60 days');
select pg_temp.person(5, '60 days');
select pg_temp.reminded(5, '36 days');
update public.users set loan_access_status = 'rejected', loan_access_reject_reason = null where id = pg_temp.u(5);
update public.users set loan_access_status = 'none' where id = pg_temp.u(5);
select pg_temp.check('R1 the team turned them down, "For now" ran out: the old day 5 no longer counts',
  pg_temp.verdict(5) = 'wait:not_yet' and public.signup_no_papers_reject(pg_temp.u(5)) = 'not_yet' and pg_temp.status(5) = 'none');
select pg_temp.sweep(false);
select pg_temp.check('R1 ...and the next run marks the old reminders void', (select count(*) from public.signup_no_papers_steps where user_id = pg_temp.u(5) and voided_at is null) = 0);

select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(3);
select pg_temp.check('R1 before a pause: due', pg_temp.verdict(3) = 'reject');
update public.telegram_bot_settings set value = (value::jsonb || jsonb_build_object('paused_until', now() + interval '3 days'))::text where key = 'signup_no_papers';
select pg_temp.check('R1 paused: nobody', pg_temp.verdict(3) = 'skip:new_users_paused');
update public.telegram_bot_settings set value = (value::jsonb - 'paused_until')::text where key = 'signup_no_papers';
select pg_temp.check('R1 pause removed early: the clock restarts, not turned down',
  pg_temp.verdict(3) = 'wait:not_yet' and public.signup_no_papers_reject(pg_temp.u(3)) = 'not_yet');
update public.telegram_bot_settings set value = (value::jsonb || '{"pause_changed_at": "2020-01-01T00:00:00Z"}')::text where key = 'signup_no_papers';
select pg_temp.check('R1 a typed pause_changed_at is never kept',
  (select (value::jsonb->>'pause_changed_at')::timestamptz > now() - interval '1 minute' from public.telegram_bot_settings where key = 'signup_no_papers'));

select pg_temp.reset();
select pg_temp.on_since('30 days');
select pg_temp.person(6, '30 days');
select pg_temp.reminded(6, '9 days');
insert into public.call_events (user_id, kind, recorded_at, call_at) values (pg_temp.u(6), 'booked', now() - interval '8 days', now() - interval '7 days 1 hour');
update public.users set video_call_starts_at = now() - interval '7 days 1 hour' where id = pg_temp.u(6);
select pg_temp.check('R1 7 days after a booked call: a fresh cycle, not turned down',
  pg_temp.verdict(6) = 'day2' and public.signup_no_papers_reject(pg_temp.u(6)) = 'day2');

-- A skip with no time of its own (our read failed for a while): the run voids the cycle.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(7); select pg_temp.due(8);
update public.pre_screenings set status = 'failed' where user_id in (pg_temp.u(7), pg_temp.u(8));
select pg_temp.daytime(false);
select pg_temp.sweep(false) as night \gset
select pg_temp.daytime(true);
update public.pre_screenings set status = 'open' where user_id in (pg_temp.u(7), pg_temp.u(8));
select pg_temp.check('R1 a break seen by a run (even at night) voids the cycle: not turned down after',
  (:'night'::jsonb ->> 'restarted')::int = 2 and pg_temp.verdict(7) = 'wait:not_yet' and public.signup_no_papers_reject(pg_temp.u(8)) = 'not_yet');
select pg_temp.check('R1 ...why is saved', (select why from public.signup_no_papers_restarts where user_id = pg_temp.u(7)) = 'skip:waiting_on_team');

select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(9);
update public.signup_no_papers_steps set deadline = (now() at time zone 'Asia/Manila')::date - 4 where user_id = pg_temp.u(9) and step = 'day5';
select pg_temp.check('R1 backstop: a day 5 deadline 4 days gone does not count', pg_temp.verdict(9) = 'wait:stale_warning'
  and public.signup_no_papers_reject(pg_temp.u(9)) = 'stale_warning');
select pg_temp.sweep(false);
select pg_temp.check('R1 ...the run starts the cycle again', pg_temp.verdict(9) = 'wait:not_yet'
  and (select why from public.signup_no_papers_restarts where user_id = pg_temp.u(9)) = 'stale_warning');

select pg_temp.reset();
select pg_temp.person(10);
alter table public.signup_no_papers_restarts rename to signup_no_papers_restarts_gone;
update public.users set loan_access_status = 'approved' where id = pg_temp.u(10);
alter table public.signup_no_papers_restarts_gone rename to signup_no_papers_restarts;
select pg_temp.check('R1 the status trigger never fails the user''s own update', pg_temp.status(10) = 'approved');

-- The status trigger under the app's own roles (no USAGE on app_private for them): the update lands, the restart
-- is written. As the borrower (authenticated) and as the server (service_role).
select pg_temp.reset();
select pg_temp.person(11); select pg_temp.person(12);
grant usage on schema public to authenticated, service_role;
grant select, update on public.users to authenticated, service_role;
set role authenticated;
update public.users set loan_access_status = 'pending' where id = pg_temp.u(11);
reset role;
set role service_role;
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(12);
reset role;
revoke select, update on public.users from authenticated, service_role;
select pg_temp.check('R1 the status trigger works for the borrower''s and the server''s own updates',
  pg_temp.status(11) = 'pending' and pg_temp.status(12) = 'rejected'
  and (select count(*) from public.signup_no_papers_restarts where user_id in (pg_temp.u(11), pg_temp.u(12)) and why = 'status_changed') = 2
  and not has_schema_privilege('authenticated', 'app_private', 'usage'));

-- R2) A COE (or any file) in the pre-screening folder counts; answer clips and photos do not.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(n) from generate_series(1, 7) n;
update public.pre_screenings set draft_answers = '{"coe": {"q": "coe", "doc": "tok1/coe-1111.pdf"}}' where user_id = pg_temp.u(1);
update public.pre_screenings set answers = '[{"q": "coe", "doc": "tok2/coe-2222.pdf"}]' where user_id = pg_temp.u(2);
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tok3/coe-3333.jpg');
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tok4/work_q1-aaaa.webm'), ('pre-screenings', 'tok4/work_q1-aaaa.wav'),
  ('pre-screenings', 'tok4/interview-job-bbbb.mp4'), ('pre-screenings', 'tok4/selfie-cccc.jpg');
update public.pre_screenings set draft_answers = '{"selfie": {"q": "selfie", "photo": "tok4/selfie-cccc.jpg"}}' where user_id = pg_temp.u(4);
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tok5/job_photo1-dddd.jpg');
update public.pre_screenings set followup_answers = '[{"q": "f1", "doc": "tok6/f1-eeee.pdf"}]' where user_id = pg_temp.u(6);
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tok70/coe-ffff.pdf');
select pg_temp.check('R2 a draft COE answer counts', pg_temp.verdict(1) = 'skip:sent_papers' and public.signup_no_papers_reject(pg_temp.u(1)) = 'sent_papers');
select pg_temp.check('R2 a sent COE answer counts', pg_temp.verdict(2) = 'skip:sent_papers');
select pg_temp.check('R2 a COE file alone in the folder counts', pg_temp.verdict(3) = 'skip:sent_papers');
select pg_temp.check('R2 answer video, audio, interview clip and a saved selfie do not', pg_temp.verdict(4) = 'reject');
select pg_temp.check('R2 a photo not saved as an answer counts (safe side)', pg_temp.verdict(5) = 'skip:sent_papers');
select pg_temp.check('R2 a document follow-up answer counts', pg_temp.verdict(6) = 'skip:sent_papers');
select pg_temp.check('R2 another token''s folder (tok70 vs tok7) is not theirs', pg_temp.verdict(7) = 'reject');

-- R4) The turn-down is told once: flipped → telling (one claim) → told.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(1); select pg_temp.due(2);
select public.signup_no_papers_reject(pg_temp.u(1)), public.signup_no_papers_reject(pg_temp.u(2));
select pg_temp.check('R4 saved as flipped', (select count(*) from public.signup_no_papers_steps where step = 'reject' and result = 'flipped') = 2);
select public.signup_no_papers_claim_untold(pg_temp.u(1)) as c1 \gset
select pg_temp.check('R4 one claim for one person, with what we need to tell them',
  jsonb_array_length(:'c1'::jsonb) = 1 and (:'c1'::jsonb -> 0 ->> 'username') = 'maria1'
  and jsonb_array_length(public.signup_no_papers_claim_untold(pg_temp.u(1))) = 0);
select pg_temp.daytime(false);
select pg_temp.check('R4 never at night', jsonb_array_length(public.signup_no_papers_claim_untold(null)) = 0);
select pg_temp.daytime(true);
select pg_temp.check('R4 a later run picks up the one left untold, once',
  jsonb_array_length(public.signup_no_papers_claim_untold(null)) = 1 and jsonb_array_length(public.signup_no_papers_claim_untold(null)) = 0);
select public.signup_no_papers_told((:'c1'::jsonb -> 0 ->> 'step_id')::uuid, array['push', 'WhatsApp']) as t1 \gset
select public.signup_no_papers_told((:'c1'::jsonb -> 0 ->> 'step_id')::uuid, array['push']) is null as t2 \gset
select pg_temp.check('R4 told, with the channels, once',
  :'t1' and :'t2'
  and (select result = 'told' and ways = array['push', 'WhatsApp'] and sent_at is not null from public.signup_no_papers_steps where id = (:'c1'::jsonb -> 0 ->> 'step_id')::uuid));
update public.signup_no_papers_steps set result = 'telling', telling_at = now() - interval '2 hours', team_told_at = null
 where user_id = pg_temp.u(2) and step = 'reject';
select public.signup_no_papers_stuck_telling() as st1 \gset
select pg_temp.check('R4 one left telling for 2 hours: listed for the team once, never claimed to resend',
  jsonb_array_length(:'st1'::jsonb) = 1 and (:'st1'::jsonb -> 0 ->> 'username') = 'maria2'
  and jsonb_array_length(public.signup_no_papers_stuck_telling()) = 0
  and jsonb_array_length(public.signup_no_papers_claim_untold(null)) = 0);
select pg_temp.check('R4 the told functions: service role only',
  not has_function_privilege('authenticated', 'public.signup_no_papers_claim_untold(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.signup_no_papers_told(uuid, text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.signup_no_papers_stuck_telling()', 'execute'));

-- R6) A day 5 warning that went out on WhatsApp or email AT ALL, alone or with others, never leads to a turn-down
--     (20261216170000: they may have answered where we cannot see it); the team hears once.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '20 days'); select pg_temp.reminded(1, '30 hours', array['WhatsApp']);
select pg_temp.person(2, '20 days'); select pg_temp.reminded(2, '30 hours', array['WhatsApp', 'push']);
select pg_temp.person(3, '20 days'); select pg_temp.reminded(3, '30 hours', array['Messenger', 'email']);
select pg_temp.person(4, '20 days'); select pg_temp.reminded(4, '30 hours', array['Messenger', 'push']);
select pg_temp.check('R6 WhatsApp only: wait, and the turn-down refuses', pg_temp.verdict(1) = 'wait:whatsapp_only'
  and public.signup_no_papers_reject(pg_temp.u(1)) = 'whatsapp_only' and pg_temp.status(1) = 'none');
select pg_temp.check('R6 WhatsApp and push: a person decides too', pg_temp.verdict(2) = 'wait:whatsapp_only'
  and public.signup_no_papers_reject(pg_temp.u(2)) = 'whatsapp_only' and pg_temp.status(2) = 'none', pg_temp.verdict(2));
select pg_temp.check('R6 Messenger and email: a person decides', pg_temp.verdict(3) = 'wait:whatsapp_only', pg_temp.verdict(3));
select pg_temp.check('R6 Messenger and push: due', pg_temp.verdict(4) = 'reject', pg_temp.verdict(4));
select pg_temp.sweep(false) as w1 \gset
select pg_temp.check('R6 the team is told once',
  (select string_agg(x ->> 'username', ',' order by x ->> 'username') from jsonb_array_elements(:'w1'::jsonb -> 'check_whatsapp') x) = 'maria1,maria2,maria3'
  and jsonb_array_length(pg_temp.sweep(false) -> 'check_whatsapp') = 0);

-- R7) The cap is counted under a lock (the two-session race is in supabase/tests/signup_no_papers_cap_race.sh).
select pg_temp.check('R7 the turn-down takes the lock',
  (select prosrc like '%pg_advisory_xact_lock(hashtext(''signup_no_papers_reject''))%' from pg_proc where proname = 'signup_no_papers_reject'));

-- R9) The team marked the pre-screening good (book your call): not this rule's.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(1);
update public.pre_screenings set team_decision = 'good', team_decided_at = now() - interval '19 days' where user_id = pg_temp.u(1);
select pg_temp.check('R9 told to book: skipped', pg_temp.verdict(1) = 'skip:told_to_book' and public.signup_no_papers_reject(pg_temp.u(1)) = 'told_to_book');

-- R10) Never a short week: spaced by what was delivered, not only by the clock (round 2).
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '10 days');   -- a long break: their clock is 10 days old, nothing sent yet
select pg_temp.check('R10 back after a long break: day 2 first', pg_temp.items(pg_temp.sweep(false)) = '01:day2');
update public.signup_no_papers_steps set ways = array['Messenger'], sent_at = now(), result = 'sent' where user_id = pg_temp.u(1);
update public.signup_no_papers_steps set claimed_at = now() - interval '2 days 23 hours', sent_at = now() - interval '2 days 23 hours' where user_id = pg_temp.u(1);
select pg_temp.check('R10 day 2 delivered 2 days 23 hours ago: no day 5 yet (the clock alone would allow it)',
  pg_temp.verdict(1) = 'wait:not_yet' and pg_temp.items(pg_temp.sweep(true)) = '');
update public.signup_no_papers_steps set claimed_at = now() - interval '3 days 1 hour', sent_at = now() - interval '3 days 1 hour' where user_id = pg_temp.u(1);
select pg_temp.sweep(false) as r10 \gset
select pg_temp.check('R10 3 days after the delivered day 2: day 5, promising a date 2+ days after it is sent',
  pg_temp.items(:'r10'::jsonb) = '01:day5'
  and (:'r10'::jsonb -> 'items' -> 0 ->> 'deadline')::date = ((now() + interval '2 days') at time zone 'Asia/Manila')::date);
update public.signup_no_papers_steps set ways = array['Messenger'], sent_at = now(), result = 'sent' where user_id = pg_temp.u(1) and step = 'day5';
select pg_temp.check('R10 the turn-down waits for that date',
  pg_temp.verdict(1) = 'wait:after_day5' and public.signup_no_papers_reject(pg_temp.u(1)) <> 'rejected' and pg_temp.status(1) = 'none');
select pg_temp.check('R10 earliest turn-down (the day after the date) is 5+ days after the delivered day 2',
  (select (d5.deadline + 1) - (d2.sent_at at time zone 'Asia/Manila')::date >= 5
     from public.signup_no_papers_steps d2 join public.signup_no_papers_steps d5 on d5.user_id = d2.user_id and d5.step = 'day5'
    where d2.user_id = pg_temp.u(1) and d2.step = 'day2'));

-- R11) A day 2 reminder that reached no channel: no day 5, no turn-down.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(2, '10 days');
insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result)
values (pg_temp.u(2), 'day2', app_private.no_papers_clock(pg_temp.u(2), app_private.no_papers_switch()), now() - interval '6 days', '{}', null, 'unreached');
select pg_temp.check('R11 day 2 undelivered: wait, no day 5 listed, the turn-down refuses',
  pg_temp.verdict(2) = 'wait:day2_not_delivered' and pg_temp.items(pg_temp.sweep(true)) = ''
  and public.signup_no_papers_reject(pg_temp.u(2)) <> 'rejected' and pg_temp.status(2) = 'none');

-- R12) At most 2 cycles per person; then the team line once; /reopen gives a fresh allowance.
select pg_temp.reset();
select pg_temp.on_since('40 days');
select pg_temp.person(3, '30 days');
-- Two earlier cycles (one reached nobody: it still counts), both ended by a restart.
insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result, voided_at) values
  (pg_temp.u(3), 'day2', now() - interval '30 days', now() - interval '27 days', array['Messenger'], now() - interval '27 days', 'sent', now() - interval '20 days'),
  (pg_temp.u(3), 'day2', now() - interval '20 days', now() - interval '17 days', '{}', null, 'unreached', now() - interval '10 days');
insert into public.signup_no_papers_restarts (user_id, restart_at, why) values (pg_temp.u(3), now() - interval '10 days', 'test');
select pg_temp.check('R12 two cycles used: no third day 2, wait reminded_twice',
  pg_temp.verdict(3) = 'wait:reminded_twice' and pg_temp.items(pg_temp.sweep(true)) = '');
select pg_temp.sweep(false) as t1 \gset
select pg_temp.sweep(false) as t2 \gset
select pg_temp.check('R12 the team line appears once',
  jsonb_array_length(:'t1'::jsonb -> 'reminded_twice') = 1 and (:'t1'::jsonb -> 'reminded_twice' -> 0 ->> 'username') = 'maria3'
  and jsonb_array_length(:'t2'::jsonb -> 'reminded_twice') = 0);
update public.signup_no_papers_restarts set restart_at = now() - interval '5 days' where user_id = pg_temp.u(3);
select pg_temp.sweep(false) as t3 \gset
select pg_temp.check('R12 a later restart: still no third cycle, no second team line, no turn-down',
  pg_temp.items(:'t3'::jsonb) = '' and jsonb_array_length(:'t3'::jsonb -> 'reminded_twice') = 0
  and (select count(*) from public.signup_no_papers_steps where user_id = pg_temp.u(3) and step = 'day2') = 2
  and public.signup_no_papers_reject(pg_temp.u(3)) <> 'rejected' and pg_temp.status(3) = 'none');
insert into public.linked_account_alerts (user_id, team_cleared_at) values (pg_temp.u(3), now() - interval '3 days');
select pg_temp.check('R12 the team''s /reopen: a fresh allowance (day 2 again)',
  pg_temp.verdict(3) = 'day2' and pg_temp.items(pg_temp.sweep(false)) = '03:day2');
update public.signup_no_papers_steps set claimed_at = now() - interval '3 days', sent_at = now() - interval '3 days', ways = array['Messenger']
 where user_id = pg_temp.u(3) and step = 'day2' and voided_at is null;
update public.signup_no_papers_restarts set restart_at = now() - interval '2 days 1 hour' where user_id = pg_temp.u(3);
select pg_temp.check('R12 after /reopen the count starts again: 1 of 2 used, so one more cycle may start',
  pg_temp.verdict(3) = 'day2' and pg_temp.items(pg_temp.sweep(false)) = '03:day2');
update public.signup_no_papers_restarts set restart_at = now() - interval '1 hour' where user_id = pg_temp.u(3);
update public.signup_no_papers_steps set claimed_at = now() - interval '2 days', result = 'unreached' where user_id = pg_temp.u(3) and claimed_at > now() - interval '1 minute' and step = 'day2';
select pg_temp.check('R12 ...and after those 2, none again', pg_temp.verdict(3) = 'wait:reminded_twice');

-- R13) A run that died: a reminder claimed over an hour ago with no result and no channel saved.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '10 days'); select pg_temp.person(2, '10 days'); select pg_temp.person(3, '10 days');
select pg_temp.check('R13 three day 2 reminders claimed', pg_temp.items(pg_temp.sweep(false)) = '01:day2,02:day2,03:day2');
update public.signup_no_papers_steps set claimed_at = now() - interval '50 minutes' where user_id = pg_temp.u(1);
update public.signup_no_papers_steps set claimed_at = now() - interval '70 minutes' where user_id <> pg_temp.u(1);
-- Person 3: Messenger took it and that was saved, then the run died before the end.
update public.signup_no_papers_steps set ways = array['Messenger'], sent_at = now() - interval '70 minutes' where user_id = pg_temp.u(3);
select pg_temp.check('R13 found: only the one over an hour old that nobody knows about',
  pg_temp.verdict(2) = 'wait:claim_lost' and pg_temp.verdict(1) <> 'wait:claim_lost' and pg_temp.verdict(3) <> 'wait:claim_lost');
select pg_temp.sweep(false) as r13 \gset
select pg_temp.check('R13 its cycle starts again, with no second message now; the others stay',
  (:'r13'::jsonb ->> 'restarted')::int = 1 and pg_temp.items(:'r13'::jsonb) = '' and pg_temp.verdict(2) in ('wait:not_yet', 'wait:messaged_today')
  and (select void_why from public.signup_no_papers_steps where user_id = pg_temp.u(2)) = 'lost'
  and (select count(*) from public.signup_no_papers_steps where user_id in (pg_temp.u(1), pg_temp.u(3)) and voided_at is not null) = 0);
-- Two more dead runs, 3 days apart each: still a first cycle.
update public.signup_no_papers_restarts set restart_at = now() - interval '6 days'; update public.signup_no_papers_steps set claimed_at = claimed_at - interval '8 days' where user_id = pg_temp.u(2);
insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at) values (pg_temp.u(2), 'day2', app_private.no_papers_clock(pg_temp.u(2), app_private.no_papers_switch()), now() - interval '4 days');
select pg_temp.sweep(false);
update public.signup_no_papers_restarts set restart_at = now() - interval '3 days' where why = 'lost' and restart_at > now() - interval '1 minute';
select pg_temp.check('R13 crashes use up none of the 2 cycles', pg_temp.verdict(2) = 'day2'
  and (select count(*) from public.signup_no_papers_steps where user_id = pg_temp.u(2) and void_why = 'lost') = 2);

-- R13b) The same for a day 5 claim: the whole cycle starts again and does not count.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(4, '10 days'); select pg_temp.reminded(4, '2 hours');
update public.signup_no_papers_steps set ways = null, sent_at = null, result = null, deadline = current_date + 2 where step = 'day5';
select pg_temp.sweep(false) as r13b \gset
select pg_temp.check('R13 a lost day 5: starts again, never turned down on it', (:'r13b'::jsonb ->> 'restarted')::int = 1 and pg_temp.verdict(4) in ('wait:not_yet', 'wait:messaged_today')
  and (select count(*) from public.signup_no_papers_steps where user_id = pg_temp.u(4) and void_why = 'lost') = 2);

-- R14) The sweep itself locks nothing a status change needs (two sessions: signup_no_papers_approve_race.sh), and the
-- trigger only adds a row.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(5);
update public.pre_screenings set status = 'failed' where user_id = pg_temp.u(5);
select public.signup_no_papers_sweep(false);
select pg_temp.check('R14 the sweep alone restarts nobody', (select count(*) from public.signup_no_papers_restarts) = 0);
select public.signup_no_papers_void() as r14 \gset
select pg_temp.check('R14 the void step does', :'r14' = '1' and (select count(*) from public.signup_no_papers_restarts) = 1);
update public.users set loan_access_status = 'pending' where id = pg_temp.u(5);
update public.users set loan_access_status = 'none' where id = pg_temp.u(5);
select pg_temp.check('R14 each status change adds a row, none is changed', (select count(*) from public.signup_no_papers_restarts where user_id = pg_temp.u(5)) = 3);
select pg_temp.check('R14 the trigger gives up after 0.2 s at most', (select proconfig::text like '%lock_timeout=200ms%' from pg_proc where proname = 'no_papers_status_restart'));
select pg_temp.check('R14 the void step: service role only', has_function_privilege('service_role', 'public.signup_no_papers_void()', 'execute')
  and not has_function_privilege('authenticated', 'public.signup_no_papers_void()', 'execute') and not has_function_privilege('anon', 'public.signup_no_papers_void()', 'execute'));

-- R15) One message a day, the turn-down included.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(1); select pg_temp.due(2);
update public.users set prescreen_start_nudged_at = now() where id = pg_temp.u(1);
update public.pre_screenings set book_nudged_at = now() where user_id = pg_temp.u(2);
select pg_temp.check('R15 nudged today: the turn-down waits', pg_temp.verdict(1) = 'wait:messaged_today' and pg_temp.verdict(2) = 'wait:messaged_today'
  and pg_temp.rejects(pg_temp.sweep(true)) = '' and public.signup_no_papers_reject(pg_temp.u(1)) = 'messaged_today' and pg_temp.status(1) = 'none');
update public.users set prescreen_start_nudged_at = now() - interval '1 day' where id = pg_temp.u(1);
select pg_temp.check('R15 ...the next day it goes through', pg_temp.verdict(1) = 'reject' and public.signup_no_papers_reject(pg_temp.u(1)) = 'rejected');

-- R16) A pause, or the switch off and on, uses up none of the 2 cycles.
select pg_temp.reset();
select pg_temp.on_since('40 days');
select pg_temp.person(1, '30 days');
insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result) values
  (pg_temp.u(1), 'day2', (select created_at from public.pre_screenings where user_id = pg_temp.u(1)), now() - interval '28 days', '{Messenger}', now() - interval '28 days', 'sent');
update public.telegram_bot_settings set value = (value::jsonb || jsonb_build_object('paused_until', now() + interval '3 days'))::text where key = 'signup_no_papers';
select pg_temp.sweep(false);
select pg_temp.check('R16 a pause ends the cycle, as ours', (select void_why from public.signup_no_papers_steps) = 'paused');
select pg_temp.on_since('20 days');
delete from public.signup_no_papers_restarts;
insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result)
  select pg_temp.u(1), 'day2', app_private.no_papers_clock(pg_temp.u(1), app_private.no_papers_switch()), now() - interval '17 days', '{Messenger}', now() - interval '17 days', 'sent';
update public.telegram_bot_settings set value = '{"on": false}' where key = 'signup_no_papers';
update public.telegram_bot_settings set value = '{"on": true, "remind_days": [2, 5], "reject_days": 7}' where key = 'signup_no_papers';
select pg_temp.sweep(false);
select pg_temp.check('R16 the switch off and on ends it, as ours', (select array_agg(void_why order by claimed_at) from public.signup_no_papers_steps) = '{paused,switch}');
select pg_temp.on_since('3 days');
select pg_temp.check('R16 both delivered, both ended by us: none of the 2 cycles used, day 2 again', pg_temp.verdict(1) = 'day2');
update public.signup_no_papers_steps set void_why = 'clock_moved';
select pg_temp.check('R16 the same two ended by their own message: both count', pg_temp.verdict(1) = 'wait:reminded_twice');
update public.signup_no_papers_steps set sent_at = null, ways = null, result = null where void_why = 'clock_moved' and claimed_at < now() - interval '20 days';
select pg_temp.check('R16 a day 2 never sent nor tried does not count', pg_temp.verdict(1) = 'day2');

-- R17) On the one-borrower-per-home hold: no reminder, no turn-down, even with everything else due; /reopen gives a fresh clock.
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '10 days'); select pg_temp.due(2);
insert into public.linked_account_alerts (user_id, hold_at) values (pg_temp.u(1), now() - interval '9 days'), (pg_temp.u(2), now() - interval '1 hour');
select pg_temp.sweep(false) as r17 \gset
select pg_temp.check('R17 held: neither reminded nor turned down', pg_temp.items(:'r17'::jsonb) = '' and pg_temp.rejects(:'r17'::jsonb) = ''
  and public.signup_no_papers_reject(pg_temp.u(2)) = 'linked_hold' and pg_temp.status(2) = 'none');
update public.linked_account_alerts set hold_released_at = now(), team_cleared_at = now();
select pg_temp.check('R17 let go by the team: a fresh clock', pg_temp.verdict(1) = 'wait:not_yet' and pg_temp.verdict(2) = 'wait:not_yet');

-- Answers are not papers (20261216115000): skipped when that file is not applied ------------------------------------------
select to_regprocedure('app_private.no_papers_is_answer(text,jsonb)') is not null as answers_file \gset
\if :answers_file
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(n) from generate_series(1, 12) n;
insert into public.borrower_evidence (user_id, key, value) values
  (pg_temp.u(1), 'bills:rent_via', '{"via": "cash", "at": "2026-12-16T01:00:00Z"}'),
  (pg_temp.u(1), 'job_start:band', '{"band": "gt12"}'),
  (pg_temp.u(1), 'pay_lands:where', '{"where": "gcash"}'),
  (pg_temp.u(1), 'debts:gcredit', '{"used": "no"}'),
  (pg_temp.u(1), 'debts:gscore', '{"status": "cant", "shown_in_call_needed": true}'),
  (pg_temp.u(1), 'seen:proof', '{"wrong": true}'),
  (pg_temp.u(1), 'seen:gcash', '{"wrong": true}'),
  (pg_temp.u(1), 'apps:call', '{"status": "call", "shown_in_call_needed": true}'),
  (pg_temp.u(1), 'business:type', '{"type": "food"}'),
  (pg_temp.u(1), 'business:permit', '{"permit": "none"}'),
  (pg_temp.u(1), 'business:ask:plates', '{"n": 40}'),
  (pg_temp.u(1), 'business:call:0', '{"status": "skip", "shown_in_call_needed": true}'),
  (pg_temp.u(2), 'debts:gscore', '{"status": "call", "shown_in_call_needed": true}'),
  (pg_temp.u(3), 'debts:gscore', '{"status": "read", "score": 512}'),
  (pg_temp.u(4), 'bills:rent_paper', '{"readable": true, "path": "x/evidence/rent-a.jpg"}'),
  (pg_temp.u(5), 'business:photo:0', '{"matches_ask": true}'),
  (pg_temp.u(6), 'something:new', '{}'),
  (pg_temp.u(7), 'seen:proof', '{"path": "x/a.jpg"}'),
  (pg_temp.u(8), 'bills:rent_via', '{"via": "cash"}'),
  (pg_temp.u(9), 'need:loan_paper', '{"kind": "prescription"}'),
  (pg_temp.u(10), 'apps:recording', '{"status": "read"}'),
  (pg_temp.u(11), 'job_start:paper', '{"date": "2025-01-01"}');
insert into public.evidence_card_attempts (user_id, card, path, readable) values (pg_temp.u(8), 'rent', 'x', false);
select pg_temp.check('every kind of answer with no file, together: not a paper', not app_private.no_papers_has_any(pg_temp.u(1)));
select pg_temp.check('... and the same as someone who gave no answer', pg_temp.verdict(1) = pg_temp.verdict(12), pg_temp.verdict(1) || ' / ' || pg_temp.verdict(12));
select pg_temp.check('GScore "in the call": not a paper', not app_private.no_papers_has_any(pg_temp.u(2)));
select pg_temp.check('a GScore that was read: a paper', pg_temp.verdict(3) = 'skip:sent_papers');
select pg_temp.check('a rent receipt that was read: a paper', pg_temp.verdict(4) = 'skip:sent_papers');
select pg_temp.check('a business photo: a paper', pg_temp.verdict(5) = 'skip:sent_papers');
select pg_temp.check('a key this rule does not know: counts (safe side)', pg_temp.verdict(6) = 'skip:sent_papers');
select pg_temp.check('a row with a file in it: counts, whatever its key', pg_temp.verdict(7) = 'skip:sent_papers');
select pg_temp.check('a tap and one receipt that could not be read: the try counts', pg_temp.verdict(8) = 'skip:sent_papers');
select pg_temp.check('a medical paper, an apps recording, a start date from a paper: papers',
  pg_temp.verdict(9) = 'skip:sent_papers' and pg_temp.verdict(10) = 'skip:sent_papers' and pg_temp.verdict(11) = 'skip:sent_papers');
insert into public.pre_screenings (user_id, token) values (pg_temp.u(12), 'tokrec') on conflict do nothing;
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tokrec/interview-job-1.mp4');
select pg_temp.check('an answer clip: not a paper', not app_private.no_papers_has_any(pg_temp.u(12)));
insert into storage.objects (bucket_id, name) values ('pre-screenings', 'tokrec/intake-apps-1.mp4');
select pg_temp.check('a screen recording whose read never ran: a paper', app_private.no_papers_has_any(pg_temp.u(12)));
select pg_temp.check('nobody signed in can call the new function',
  not has_function_privilege('authenticated', 'app_private.no_papers_is_answer(text,jsonb)', 'execute')
  and not has_function_privilege('anon', 'app_private.no_papers_is_answer(text,jsonb)', 'execute'));
\endif

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Stand-ins: just the columns these functions touch, with live's types where they matter.
create extension if not exists pgcrypto;
create schema if not exists app_private; create schema if not exists private; create schema if not exists auth; create schema if not exists storage;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create type public.loan_access_status as enum ('none', 'pending', 'approved', 'rejected');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz not null default now());
create table public.users (id uuid primary key, username text, display_name text, created_at timestamptz default now(), is_test boolean not null default false,
  market text, account_status text default 'active', user_role text default 'borrower', ghosted_at timestamptz, blocked_for_good_at timestamptz,
  loan_access_status public.loan_access_status not null default 'none', loan_access_reject_reason text, messenger_psid text,
  messenger_verified_at timestamptz, whatsapp_verified_at timestamptz, whatsapp_contact_id text, whatsapp_number text, preferred_locale text,
  video_call_booking_uid text, video_call_outcome text, video_call_starts_at timestamptz, prescreen_start_nudged_at timestamptz, id_nudged_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status public.loan_status,
  repayment_status public.repayment_status, funded_at timestamptz, due_date timestamptz, created_at timestamptz default now());
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, token text not null default gen_random_uuid()::text,
  name text not null default 'x', status text not null default 'open', created_at timestamptz not null default now(), sent_at timestamptz, claimed_at timestamptz,
  draft_at timestamptz, intake_at timestamptz, team_decision text, followup_sent_at timestamptz, followup_nudged_at timestamptz, book_nudged_at timestamptz,
  intake_reminded_at timestamptz, good_sms_at timestamptz, income_files jsonb not null default '[]', draft_docs jsonb, intake_reads jsonb, payslip_month jsonb,
  coe_read jsonb, draft_intake jsonb not null default '{}', intake jsonb, draft_answers jsonb not null default '{}',
  answers jsonb not null default '[]', followup_answers jsonb not null default '[]', team_decided_at timestamptz);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, status text default 'done', verdict text, created_at timestamptz default now());
create table public.borrower_statements (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
create table public.borrower_evidence (id uuid primary key default gen_random_uuid(), user_id uuid not null, key text not null, value jsonb not null default '{}');
create table public.evidence_card_attempts (id bigint generated always as identity primary key, user_id uuid not null, card text not null, path text not null,
  readable boolean, created_at timestamptz not null default now());
create table public.paper_sends (doc_id uuid primary key, user_id uuid not null, paper text not null, created_at timestamptz not null default now());
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid not null, items jsonb not null, status text not null default 'open',
  files jsonb not null default '[]', created_at timestamptz not null default now());
create table public.paper_passes (id uuid primary key default gen_random_uuid(), user_id uuid not null, reason text not null, created_at timestamptz not null default now(),
  ends_at timestamptz not null, cancelled_at timestamptz);
create table public.messenger_attachments (id uuid primary key default gen_random_uuid(), contact_id text not null, user_id uuid, kind text not null,
  sent_at timestamptz not null, created_at timestamptz not null default now());
create table public.messenger_meta_links (user_id uuid primary key, meta_psid text not null, linked_at timestamptz not null default now());
create table public.messenger_contact_events (id uuid primary key default gen_random_uuid(), user_id uuid, contact_id text not null, kind text not null,
  occurred_at timestamptz not null);
create table public.messenger_contacts (contact_id text primary key, user_id uuid, last_seen_at timestamptz not null default now());
create table public.messenger_inbound (mid text primary key, psid text, created_at timestamptz not null default now());
create table public.linked_account_alerts (user_id uuid primary key, alerted_at timestamptz not null default now(), team_cleared_at timestamptz,
  hold_at timestamptz, hold_released_at timestamptz);
create table public.loan_access_requests (id uuid primary key default gen_random_uuid(), user_id uuid not null, channel text not null,
  kind text not null default 'approval', status text not null default 'pending', created_at timestamptz not null default now(), decided_at timestamptz);
create table public.call_events (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null, call_at timestamptz,
  recorded_at timestamptz not null default now());
create table storage.objects (bucket_id text, name text);
\endif

-- Behaviour tests for 20261220040000_messenger_read_state.sql, on a throwaway database:
--   1. this file (its stand-ins, the \else block)   2. the migration (twice)
--   3. this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
-- The tables are small stand-ins with only the columns the migration reads.

\if :{?run_tests}
\set ON_ERROR_STOP 1
begin; -- one transaction, so now() stands still
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ago(p interval) returns timestamptz language sql stable as $$ select now() - p $$;
-- the rule alone: out, read, in as "how long ago" (null = never); reads turned on 10 days ago unless said
create or replace function pg_temp.rule(p_out interval, p_read interval, p_in interval, p_since interval default interval '10 days', p_psid boolean default true)
returns text language sql stable as $$
  select app_private.messenger_read_state_of(now() - p_out, now() - p_read, now() - p_in, now() - p_since, p_psid) $$;
-- a borrower with Messenger connected: SendPulse contact 'sp-N', and (unless said) a known PSID 9000N
create or replace function pg_temp.person(n int, p_psid_known boolean default true, p_role text default 'borrower', p_verified boolean default true) returns void language plpgsql as $$
begin
  insert into public.users (id, messenger_psid, messenger_verified_at, user_role)
  values (pg_temp.u(n), 'sp-' || n, case when p_verified then now() - interval '60 days' end, p_role);
  insert into public.messenger_contacts (contact_id, user_id, last_seen_at, message_count) values ('sp-' || n, pg_temp.u(n), now() - interval '30 days', 4);
  if p_psid_known then insert into public.psid_map (psid, contact_id) values ((90000 + n)::text, 'sp-' || n); end if;
end $$;
create or replace function pg_temp.reminder(n int, p_ago interval, p_status text default 'sent') returns void language sql as $$
  insert into public.messenger_reminder_sends (user_id, status, sent_at) values (pg_temp.u(n), p_status, case when p_status = 'sent' then now() - p_ago end) $$;
create or replace function pg_temp.wrote_us(n int, p_ago interval, p_kind text default 'message') returns void language sql as $$
  insert into public.messenger_contact_events (user_id, contact_id, kind, occurred_at) values (pg_temp.u(n), 'sp-' || n, p_kind, now() - p_ago) $$;
create or replace function pg_temp.read(n int, p_ago interval) returns text language sql as $$
  select public.messenger_read_seen((90000 + n)::text, now() - p_ago, now() - p_ago) $$;
create or replace function pg_temp.state(n int) returns text language sql stable as $$
  select state from app_private.messenger_read_state(pg_temp.u(n)) $$;
create or replace function pg_temp.mark(n int) returns timestamptz language sql stable as $$
  select last_read_at from public.messenger_contacts where contact_id = 'sp-' || n $$;

-- ── The rule ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('rule: no message of ours on record = unknown', pg_temp.rule(null, interval '1 hour', interval '1 hour') = 'unknown');
select pg_temp.check('rule: read marks never turned on = unknown', pg_temp.rule(interval '2 days', null, null, null) = 'unknown');
select pg_temp.check('rule: our message is from before read marks were on, no mark covers it = unknown', pg_temp.rule(interval '20 days', null, null) = 'unknown');
select pg_temp.check('rule: sent after read marks were on, no mark yet = not_read', pg_temp.rule(interval '2 days', null, null) = 'not_read');
select pg_temp.check('rule: an older mark does not cover a newer message = not_read', pg_temp.rule(interval '2 days', interval '3 days', null) = 'not_read');
select pg_temp.check('rule: we do not know their PSID, so a read could never reach them = unknown', pg_temp.rule(interval '2 days', null, null, interval '10 days', false) = 'unknown');
select pg_temp.check('rule: mark after our message, nothing from them = read_no_reply', pg_temp.rule(interval '2 days', interval '1 day', null) = 'read_no_reply');
select pg_temp.check('rule: mark exactly at our message = read_no_reply', pg_temp.rule(interval '2 days', interval '2 days', null) = 'read_no_reply');
select pg_temp.check('rule: they wrote before our message, then read it = read_no_reply', pg_temp.rule(interval '2 days', interval '1 day', interval '5 days') = 'read_no_reply');
select pg_temp.check('rule: they wrote after our message = replied', pg_temp.rule(interval '2 days', interval '1 day', interval '3 hours') = 'replied');
select pg_temp.check('rule: replied does not need read marks at all', pg_temp.rule(interval '2 days', null, interval '3 hours', null, false) = 'replied');
select pg_temp.check('rule: a message exactly at ours is not a reply', pg_temp.rule(interval '2 days', null, interval '2 days') = 'not_read');
select pg_temp.check('rule: an old message of ours, covered by a later mark = read_no_reply', pg_temp.rule(interval '20 days', interval '1 day', null) = 'read_no_reply');
select pg_temp.check('rule: read with an unknown PSID still counts (the mark is on file)', pg_temp.rule(interval '2 days', interval '1 day', null, interval '10 days', false) = 'read_no_reply');

-- ── Saving a read mark ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.person(1);
select pg_temp.check('save: a PSID we do not know is ignored', public.messenger_read_seen('7777777777', now() - interval '1 hour') = 'unknown');
select pg_temp.check('save: … and no contact row is made for it', not exists (select 1 from public.messenger_contacts where contact_id = '7777777777'));
select pg_temp.check('save: … and read marks are not "turned on" by it', app_private.messenger_reads_since() is null);
select pg_temp.check('save: the Page itself, junk and no time are ignored',
  public.messenger_read_seen('1148756028310286', now()) = 'unknown' and public.messenger_read_seen('sp-1', now()) = 'unknown'
  and public.messenger_read_seen(null, now()) = 'unknown' and public.messenger_read_seen('90001', null) = 'unknown');

select pg_temp.check('save: first mark for someone we know', pg_temp.read(1, interval '3 hours') = 'saved');
select pg_temp.check('save: … is on their contact row', pg_temp.mark(1) = now() - interval '3 hours', pg_temp.mark(1)::text);
select pg_temp.check('save: … with when it happened and when we got it',
  (select read_event_at = now() - interval '3 hours' and read_received_at = now() from public.messenger_contacts where contact_id = 'sp-1'));
select pg_temp.check('save: a read is not a message (last_seen_at and message_count untouched)',
  (select last_seen_at = now() - interval '30 days' and message_count = 4 from public.messenger_contacts where contact_id = 'sp-1'));
select pg_temp.check('save: read marks count as turned on from now', app_private.messenger_reads_since() = date_trunc('second', now()), app_private.messenger_reads_since()::text);

-- (the answer and the stored mark are checked in separate statements: one statement sees one snapshot)
select pg_temp.check('save: an older mark arriving late is answered "unchanged"', pg_temp.read(1, interval '2 days') = 'unchanged');
select pg_temp.check('save: … and the mark did not go backwards', pg_temp.mark(1) = now() - interval '3 hours', pg_temp.mark(1)::text);
select pg_temp.check('save: the same mark again is answered "unchanged"', pg_temp.read(1, interval '3 hours') = 'unchanged');
select pg_temp.check('save: … and nothing moved', pg_temp.mark(1) = now() - interval '3 hours', pg_temp.mark(1)::text);
select pg_temp.check('save: a newer mark is answered "saved"', pg_temp.read(1, interval '1 hour') = 'saved');
select pg_temp.check('save: … and the mark moved forward', pg_temp.mark(1) = now() - interval '1 hour', pg_temp.mark(1)::text);
select pg_temp.check('save: a mark from the future is taken', public.messenger_read_seen('90001', now() + interval '2 days', now() + interval '2 days') = 'saved');
select pg_temp.check('save: … but cut to now', pg_temp.mark(1) = now() and (select read_event_at = now() from public.messenger_contacts where contact_id = 'sp-1'), pg_temp.mark(1)::text);

update public.telegram_bot_settings set value = 'earlier' where key = 'messenger_reads_since';
select pg_temp.read(1, interval '0');
select pg_temp.check('save: "turned on since" is written once, never overwritten',
  (select value from public.telegram_bot_settings where key = 'messenger_reads_since') = 'earlier');
select pg_temp.check('reads since: a value that is not a time reads as "not turned on"', app_private.messenger_reads_since() is null);

-- Someone confirmed through our own app: the id on file is their PSID, no SendPulse contact.
insert into public.users (id, messenger_psid, messenger_verified_at) values (pg_temp.u(2), '90002', now() - interval '9 days');
insert into public.messenger_contacts (contact_id, user_id) values ('90002', pg_temp.u(2));
insert into public.messenger_meta_links (user_id, meta_psid) values (pg_temp.u(2), '90002');
select pg_temp.check('save: a PSID that is itself the id on file', public.messenger_read_seen('90002', now() - interval '1 hour') = 'saved');
-- Someone linked by PSID whose contact row is under their SendPulse id, with nothing in the event log.
insert into public.users (id, messenger_psid, messenger_verified_at) values (pg_temp.u(3), 'sp-3', now() - interval '9 days');
insert into public.messenger_contacts (contact_id, user_id) values ('sp-3', pg_temp.u(3));
insert into public.messenger_meta_links (user_id, meta_psid) values (pg_temp.u(3), '90003');
select pg_temp.check('save: found through the PSID link of their account', public.messenger_read_seen('90003', now() - interval '1 hour') = 'saved');
select pg_temp.check('save: … and kept on the contact row under their SendPulse id', pg_temp.mark(3) = now() - interval '1 hour', pg_temp.mark(3)::text);

-- ── The state per borrower ──────────────────────────────────────────────────────────────────────────────
-- Read marks were turned on 10 days ago.
update public.telegram_bot_settings set value = to_char((now() - interval '10 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') where key = 'messenger_reads_since';

select pg_temp.person(10);
select pg_temp.check('10 nothing of ours on record: unknown', pg_temp.state(10) = 'unknown');
select pg_temp.check('10 … with no time for our message', (select last_out_at is null from app_private.messenger_read_state(pg_temp.u(10))));

select pg_temp.person(11); select pg_temp.reminder(11, interval '2 days');
select pg_temp.check('11 reminder 2 days ago, no mark: not_read', pg_temp.state(11) = 'not_read');
select pg_temp.read(11, interval '1 day');
select pg_temp.check('11 then they read it: read_no_reply', pg_temp.state(11) = 'read_no_reply');
select pg_temp.check('11 … with all three times',
  (select last_out_at = now() - interval '2 days' and last_read_at = now() - interval '1 day' and last_in_at is null from app_private.messenger_read_state(pg_temp.u(11))));
select pg_temp.wrote_us(11, interval '2 hours', 'subscribe');
select pg_temp.check('11 a subscribe is not an answer: still read_no_reply', pg_temp.state(11) = 'read_no_reply');
select pg_temp.wrote_us(11, interval '1 hour');
select pg_temp.check('11 then they wrote: replied', pg_temp.state(11) = 'replied');
select pg_temp.reminder(11, interval '10 minutes');
select pg_temp.check('11 then we wrote again, not read yet: not_read', pg_temp.state(11) = 'not_read');

select pg_temp.person(12); select pg_temp.reminder(12, interval '20 days');
select pg_temp.check('12 reminder from before read marks were on, no mark: unknown (not "not read")', pg_temp.state(12) = 'unknown');
select pg_temp.read(12, interval '1 day');
select pg_temp.check('12 a later mark covers it: read_no_reply', pg_temp.state(12) = 'read_no_reply');

select pg_temp.person(13, false); select pg_temp.reminder(13, interval '2 days');
select pg_temp.check('13 we do not know their PSID: unknown, never "not read"', pg_temp.state(13) = 'unknown');

select pg_temp.person(14); select pg_temp.wrote_us(14, interval '5 days'); select pg_temp.reminder(14, interval '2 days'); select pg_temp.read(14, interval '1 day');
select pg_temp.check('14 wrote before our message, read after: read_no_reply', pg_temp.state(14) = 'read_no_reply');

-- which outgoing messages count
select pg_temp.person(15);
select pg_temp.reminder(15, interval '6 days');
select pg_temp.reminder(15, interval '1 day', 'failed');
insert into public.cashout_checkins (user_id, channel, status, sent_at) values (pg_temp.u(15), 'whatsapp', 'sent', now() - interval '2 days');
insert into public.cashout_checkins (user_id, channel, status, sent_at) values (pg_temp.u(15), 'messenger', 'failed', null);
insert into public.wallet_arrivals (user_id, channel, status, sent_at) values (pg_temp.u(15), 'whatsapp', 'sent', now() - interval '1 day');
insert into public.widget_conversations (id, channel, messenger_contact_id) values (pg_temp.u(915), 'messenger', 'sp-15'), (pg_temp.u(916), 'tiktok', 'sp-15');
insert into public.widget_messages (conversation_id, sender, channel_delivered_at, channel_error) values
  (pg_temp.u(915), 'visitor', now() - interval '1 hour', null),          -- their own message
  (pg_temp.u(915), 'agent', null, 'send_failed'),                        -- a reply Messenger refused
  (pg_temp.u(916), 'agent', now() - interval '2 hours', null);           -- a TikTok reply
select pg_temp.check('15 failed, WhatsApp, TikTok and refused sends do not count: only the reminder',
  (select last_out_at = now() - interval '6 days' from app_private.messenger_read_state(pg_temp.u(15))),
  (select last_out_at::text from app_private.messenger_read_state(pg_temp.u(15))));
insert into public.cashout_checkins (user_id, channel, status, sent_at) values (pg_temp.u(15), 'messenger', 'sent', now() - interval '5 days');
select pg_temp.check('15 a cash-out check-in on Messenger counts', (select last_out_at = now() - interval '5 days' from app_private.messenger_read_state(pg_temp.u(15))));
insert into public.wallet_arrivals (user_id, channel, status, sent_at) values (pg_temp.u(15), 'messenger', 'sent', now() - interval '4 days');
select pg_temp.check('15 a wallet message on Messenger counts', (select last_out_at = now() - interval '4 days' from app_private.messenger_read_state(pg_temp.u(15))));
insert into public.widget_messages (conversation_id, sender, channel_delivered_at) values (pg_temp.u(915), 'agent', now() - interval '3 days');
select pg_temp.check('15 a team reply from the ticket counts', (select last_out_at = now() - interval '3 days' from app_private.messenger_read_state(pg_temp.u(15))));
insert into public.widget_messages (conversation_id, sender, channel_delivered_at) values (pg_temp.u(915), 'system', now() - interval '2 days');
select pg_temp.check('15 the automatic first reply does not count: still the team reply', (select last_out_at = now() - interval '3 days' from app_private.messenger_read_state(pg_temp.u(15))));

-- They write to us, the automatic first reply goes out seconds later, they see it. They are waiting on US.
select pg_temp.person(18); select pg_temp.reminder(18, interval '3 days'); select pg_temp.read(18, interval '2 days');
select pg_temp.check('18 read our reminder, wrote nothing: read_no_reply', pg_temp.state(18) = 'read_no_reply');
select pg_temp.wrote_us(18, interval '1 hour');
insert into public.widget_conversations (id, channel, messenger_contact_id) values (pg_temp.u(917), 'messenger', 'sp-18');
insert into public.widget_messages (conversation_id, sender, channel_delivered_at) values (pg_temp.u(917), 'system', now() - interval '59 minutes');
select pg_temp.read(18, interval '58 minutes');
select pg_temp.check('18 they wrote, got the automatic reply and read it: replied, never read_no_reply', pg_temp.state(18) = 'replied', pg_temp.state(18));
select pg_temp.check('18 … and our last message is still the reminder', (select last_out_at = now() - interval '3 days' from app_private.messenger_read_state(pg_temp.u(18))));
select pg_temp.person(19); select pg_temp.wrote_us(19, interval '1 hour');
insert into public.widget_conversations (id, channel, messenger_contact_id) values (pg_temp.u(918), 'messenger', 'sp-19');
insert into public.widget_messages (conversation_id, sender, channel_delivered_at) values (pg_temp.u(918), 'system', now() - interval '59 minutes');
select pg_temp.read(19, interval '58 minutes');
select pg_temp.check('19 first ever message + automatic reply + read: unknown, never read_no_reply', pg_temp.state(19) = 'unknown', pg_temp.state(19));

-- every other table that says "sent on Messenger": each counts, and its neighbour that does not say so is left out
create or replace function pg_temp.out_ago(n int) returns interval language sql stable as $$
  select now() - last_out_at from app_private.messenger_read_state(pg_temp.u(n)) $$;
select pg_temp.person(20);
-- none of these may count
insert into public.cashout_checkins (user_id, channel, status, sent_at, extras_status, extras_sent_at) values (pg_temp.u(20), 'whatsapp', 'sent', now() - interval '1 minute', 'failed', null);
insert into public.loan_notifications (user_id, notification_type, email_sent_at) values (pg_temp.u(20), 'funded', now() - interval '1 minute'), (pg_temp.u(20), 'due_soon', now() - interval '2 minutes');
insert into public.income_documents (user_id, questions_told_at, notified_at) values (pg_temp.u(20), null, now() - interval '1 minute');
insert into public.pre_screenings (user_id, book_nudged_at, book_nudge_result, intake_reminded_at, intake_remind_result) values
  (pg_temp.u(20), now() - interval '1 minute', 'WhatsApp+push', now() - interval '1 minute', 'no_messenger'),
  (pg_temp.u(20), now() - interval '1 minute', 'unreached', null, null);
update public.users set prescreen_start_nudged_at = now() - interval '1 minute', prescreen_start_nudge_result = 'WhatsApp' where id = pg_temp.u(20);
insert into public.proof_requests (user_id, sent_at, sent_via) values (pg_temp.u(20), now() - interval '1 minute', array['WhatsApp', 'Email']), (pg_temp.u(20), now() - interval '1 minute', null), (pg_temp.u(20), now() - interval '1 minute', '{}');
insert into public.signup_no_papers_steps (user_id, step, ways, sent_at) values (pg_temp.u(20), 'day2', array['WhatsApp'], now() - interval '1 minute'), (pg_temp.u(20), 'day5', '{}', null);
insert into public.locked_pdfs (user_id, asked_at) values (pg_temp.u(20), null);
insert into public.wrong_network_funds (user_id, user_notified_at) values (pg_temp.u(20), null);
insert into public.admin_campaign_sends (user_id, channel, status, created_at) values (pg_temp.u(20), 'email', 'sent', now() - interval '1 minute'), (pg_temp.u(20), 'messenger', 'failed', now() - interval '1 minute');
insert into public.admin_automation_sends (user_id, channel, status, created_at) values (pg_temp.u(20), 'push', 'sent', now() - interval '1 minute'), (pg_temp.u(20), 'messenger', 'skipped', now() - interval '1 minute');
insert into public.admin_audit_logs (action, target_user_id, created_at) values ('whatsapp_message_sent', pg_temp.u(20), now() - interval '1 minute'), ('messenger_message_sent', null, now() - interval '1 minute');
select pg_temp.check('20 other channels, failed sends and rows that do not name a channel: nothing on record', pg_temp.out_ago(20) is null and pg_temp.state(20) = 'unknown', pg_temp.out_ago(20)::text);
-- each of these counts, one after the other, each newer than the last
insert into public.repay_check_ins (user_id, sent_at) values (pg_temp.u(20), now() - interval '20 hours');
select pg_temp.check('20 repay check-in counts', pg_temp.out_ago(20) = interval '20 hours', pg_temp.out_ago(20)::text);
insert into public.loan_notifications (user_id, notification_type, email_sent_at) values (pg_temp.u(20), 'early_repay_play', now() - interval '19 hours');
select pg_temp.check('20 "repaid early" message counts', pg_temp.out_ago(20) = interval '19 hours', pg_temp.out_ago(20)::text);
insert into public.income_documents (user_id, questions_told_at) values (pg_temp.u(20), now() - interval '18 hours');
select pg_temp.check('20 "questions about your paper" counts', pg_temp.out_ago(20) = interval '18 hours', pg_temp.out_ago(20)::text);
insert into public.pre_screenings (user_id, followup_sent_at) values (pg_temp.u(20), now() - interval '17 hours');
select pg_temp.check('20 pre-screening follow-up questions count', pg_temp.out_ago(20) = interval '17 hours', pg_temp.out_ago(20)::text);
insert into public.pre_screenings (user_id, book_nudged_at, book_nudge_result) values (pg_temp.u(20), now() - interval '16 hours', 'Messenger+push');
select pg_temp.check('20 book-your-call nudge that went on Messenger counts', pg_temp.out_ago(20) = interval '16 hours', pg_temp.out_ago(20)::text);
insert into public.pre_screenings (user_id, intake_reminded_at, intake_remind_result) values (pg_temp.u(20), now() - interval '15 hours', 'sent');
select pg_temp.check('20 remind-me-later message counts', pg_temp.out_ago(20) = interval '15 hours', pg_temp.out_ago(20)::text);
update public.users set prescreen_start_nudged_at = now() - interval '14 hours', prescreen_start_nudge_result = 'Messenger' where id = pg_temp.u(20);
select pg_temp.check('20 finish-pre-screening nudge on Messenger counts', pg_temp.out_ago(20) = interval '14 hours', pg_temp.out_ago(20)::text);
insert into public.proof_requests (user_id, sent_at, sent_via) values (pg_temp.u(20), now() - interval '13 hours', array['Messenger', 'Email']);
select pg_temp.check('20 a papers link sent on Messenger counts', pg_temp.out_ago(20) = interval '13 hours', pg_temp.out_ago(20)::text);
insert into public.signup_no_papers_steps (user_id, step, ways, sent_at) values (pg_temp.u(20), 'day2', array['Messenger', 'WhatsApp'], now() - interval '12 hours');
select pg_temp.check('20 sign-up papers reminder on Messenger counts', pg_temp.out_ago(20) = interval '12 hours', pg_temp.out_ago(20)::text);
insert into public.locked_pdfs (user_id, asked_at) values (pg_temp.u(20), now() - interval '11 hours');
select pg_temp.check('20 PDF password ask counts', pg_temp.out_ago(20) = interval '11 hours', pg_temp.out_ago(20)::text);
insert into public.wrong_network_funds (user_id, user_notified_at) values (pg_temp.u(20), now() - interval '10 hours');
select pg_temp.check('20 wrong-network message counts', pg_temp.out_ago(20) = interval '10 hours', pg_temp.out_ago(20)::text);
insert into public.admin_campaign_sends (user_id, channel, status, created_at) values (pg_temp.u(20), 'messenger', 'sent', now() - interval '9 hours');
select pg_temp.check('20 campaign on Messenger counts', pg_temp.out_ago(20) = interval '9 hours', pg_temp.out_ago(20)::text);
insert into public.admin_automation_sends (user_id, channel, status, created_at) values (pg_temp.u(20), 'messenger', 'sent', now() - interval '8 hours');
select pg_temp.check('20 automation on Messenger counts', pg_temp.out_ago(20) = interval '8 hours', pg_temp.out_ago(20)::text);
insert into public.admin_audit_logs (action, target_user_id, created_at) values ('messenger_message_sent', pg_temp.u(20), now() - interval '7 hours');
select pg_temp.check('20 a message typed in Admin counts', pg_temp.out_ago(20) = interval '7 hours', pg_temp.out_ago(20)::text);
insert into public.cashout_checkins (user_id, channel, status, sent_at, extras_status, extras_sent_at) values (pg_temp.u(20), 'messenger', 'sent', now() - interval '3 days', 'sent', now() - interval '6 hours');
select pg_temp.check('20 the next-day cash-out message counts', pg_temp.out_ago(20) = interval '6 hours', pg_temp.out_ago(20)::text);
select pg_temp.check('20 sent after read marks were on, no mark yet: not_read', pg_temp.state(20) = 'not_read');
select pg_temp.read(20, interval '5 hours');
select pg_temp.check('20 read after the newest of them: read_no_reply', pg_temp.state(20) = 'read_no_reply');

-- who is in the list
select pg_temp.person(16, true, 'lender'); select pg_temp.reminder(16, interval '2 days');
select pg_temp.person(17, true, 'borrower', false); select pg_temp.reminder(17, interval '2 days');
select pg_temp.check('16 a lender is not in the list', not exists (select 1 from app_private.messenger_read_states(null) where user_id = pg_temp.u(16)));
select pg_temp.check('17 Messenger not confirmed: not in the list', not exists (select 1 from app_private.messenger_read_state(pg_temp.u(17))));
select pg_temp.check('2 confirmed through our own app (PSID on file): in the list', exists (select 1 from app_private.messenger_read_states(null) where user_id = pg_temp.u(2)));
select pg_temp.check('one row per borrower', (select count(*) = count(distinct user_id) from app_private.messenger_read_states(null)));
select pg_temp.check('asking for some borrowers gives only those',
  (select array_agg(user_id order by user_id) = array[pg_temp.u(11), pg_temp.u(12)] from app_private.messenger_read_states(array[pg_temp.u(11), pg_temp.u(12), pg_temp.u(16)])));

-- ── Who may ask ─────────────────────────────────────────────────────────────────────────────────────────
create or replace function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end $$;
update public.admin_stub set is_admin = true;
set local role authenticated;
select pg_temp.check('admin: gets the list, the people to act on first',
  (select (array_agg(state))[1] = 'read_no_reply' and count(*) >= 6 from public.admin_messenger_read_states()));
select pg_temp.check('admin: read_no_reply rows are 12, 14 and 20 (11 was written to again)',
  (select array_agg(user_id order by user_id) = array[pg_temp.u(12), pg_temp.u(14), pg_temp.u(20)] from public.admin_messenger_read_states() where state = 'read_no_reply'));
select pg_temp.check('admin: newest read first among them',
  (select (array_agg(user_id))[1] = pg_temp.u(20) from public.admin_messenger_read_states() where state = 'read_no_reply'));
select pg_temp.check('a signed-in person cannot write a read mark', pg_temp.refused($q$ select public.messenger_read_seen('90011', now()) $q$));
select pg_temp.check('a signed-in person cannot call the private functions',
  pg_temp.refused($q$ select * from app_private.messenger_read_states(null) $q$) and pg_temp.refused($q$ select * from app_private.messenger_read_state('00000000-0000-0000-0000-000000000011') $q$)
  and pg_temp.refused($q$ select * from app_private.messenger_last_out(null) $q$) and pg_temp.refused($q$ select app_private.messenger_reads_since() $q$));
reset role;
update public.admin_stub set is_admin = false;
set local role authenticated;
select pg_temp.check('not an admin: the list is refused', pg_temp.refused($q$ select * from public.admin_messenger_read_states() $q$));
reset role;
set local role anon;
select pg_temp.check('signed out: the list is refused', pg_temp.refused($q$ select * from public.admin_messenger_read_states() $q$));
reset role;
set local role service_role;
select pg_temp.check('the server (service role) can write a read mark', public.messenger_read_seen('90011', now()) = 'saved');
reset role;

select name, detail from results where not ok;
select (count(*) filter (where ok)) || '/' || count(*) || ' passed' from results;
rollback;

\else
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema app_private;
create schema private;
grant usage on schema app_private to authenticated, anon, service_role;
create table public.admin_stub (is_admin boolean);
insert into public.admin_stub values (false);
grant select on public.admin_stub to authenticated, anon;
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select is_admin from public.admin_stub $$;

create table public.users (id uuid primary key, messenger_psid text, messenger_verified_at timestamptz, user_role text default 'borrower',
  prescreen_start_nudged_at timestamptz, prescreen_start_nudge_result text);
create table public.messenger_contacts (
  contact_id text primary key, facebook_name text, first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  message_count integer not null default 0, user_id uuid, linked_at timestamptz);
create table public.messenger_contact_events (id bigserial primary key, user_id uuid, contact_id text not null, kind text not null, occurred_at timestamptz not null);
create table public.messenger_meta_links (user_id uuid primary key, meta_psid text not null);
create table public.messenger_reminder_sends (id bigserial primary key, user_id uuid not null, status text not null, sent_at timestamptz);
create table public.cashout_checkins (id bigserial primary key, user_id uuid not null, channel text, status text not null, sent_at timestamptz,
  extras_status text, extras_sent_at timestamptz);
create table public.repay_check_ins (id bigserial primary key, user_id uuid not null, sent_at timestamptz not null default now());
create type public.loan_notification_type as enum ('funded', 'due_soon', 'early_repay_play');
create table public.loan_notifications (id bigserial primary key, user_id uuid not null, notification_type public.loan_notification_type not null, email_sent_at timestamptz default now());
create table public.income_documents (id bigserial primary key, user_id uuid not null, questions_told_at timestamptz, notified_at timestamptz);
create table public.pre_screenings (id bigserial primary key, user_id uuid not null, followup_sent_at timestamptz, book_nudged_at timestamptz, book_nudge_result text,
  intake_reminded_at timestamptz, intake_remind_result text);
create table public.proof_requests (id bigserial primary key, user_id uuid not null, sent_at timestamptz, sent_via text[]);
create table public.signup_no_papers_steps (id bigserial primary key, user_id uuid not null, step text, ways text[], sent_at timestamptz);
create table public.locked_pdfs (id bigserial primary key, user_id uuid not null, asked_at timestamptz);
create table public.wrong_network_funds (id bigserial primary key, user_id uuid not null, user_notified_at timestamptz);
create table public.admin_campaign_sends (id bigserial primary key, user_id uuid not null, channel text not null, status text not null, created_at timestamptz not null default now());
create table public.admin_automation_sends (id bigserial primary key, user_id uuid not null, channel text not null, status text not null, created_at timestamptz not null default now());
create table public.admin_audit_logs (id bigserial primary key, action text not null, target_user_id uuid, created_at timestamptz not null default now());
create table public.wallet_arrivals (id bigserial primary key, user_id uuid not null, channel text, status text not null, sent_at timestamptz);
create table public.widget_conversations (id uuid primary key, channel text, messenger_contact_id text);
create table public.widget_messages (id bigserial primary key, conversation_id uuid, sender text, channel_delivered_at timestamptz, channel_error text);
create table public.telegram_bot_settings (key text primary key, value text);

-- Stand-ins for the two lookups from 20261214030000_messenger_own_app.sql (there: read from the event log).
create table public.psid_map (psid text primary key, contact_id text not null);
create function public.messenger_contact_for_psid(p_psid text) returns text language sql stable as $$
  select contact_id from public.psid_map where psid = p_psid $$;
create function private.messenger_meta_psid(p_contact_id text) returns text language sql stable as $$
  select case when p_contact_id ~ '^[0-9]{5,25}$' then p_contact_id else (select psid from public.psid_map where contact_id = p_contact_id) end $$;
\endif

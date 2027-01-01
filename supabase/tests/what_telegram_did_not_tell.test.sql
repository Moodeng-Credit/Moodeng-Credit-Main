-- Tests of 20270102140000_what_telegram_did_not_tell.sql on an empty local database: bash supabase/tests/what_telegram_did_not_tell.sh
-- It stands on round 2, so that test makes the tables (and runs). Made-up people only.
\ir team_posts_close.test.sql
\ir what_telegram_did_not_tell.stand_ins.sql
\ir ../migrations/20270102140000_what_telegram_did_not_tell.sql
\ir ../migrations/20270102140000_what_telegram_did_not_tell.sql

select pg_temp.ok('five switches, all off, and a second run changes nothing', (select value = '30' from public.telegram_bot_settings where key = 'reply_wait_quiet_min') and (select count(*) = 5 and bool_and(value = 'off') from public.telegram_bot_settings
  where key in ('money_day_post', 'loans_due_promises', 'reply_wait_card', 'queue_ready_part', 'board_card_waits')));
select pg_temp.ok('one new rule, in its area', (select count(*) = 1 and bool_and(area = 'money_in' and level = 'normal' and not urgent) from public.team_post_rules where pattern ~ 'Money today'));

-- 0. Only a post to a team group moves.
insert into public.telegram_bot_settings (key, value) values ('team_post_plan', '{"on": true, "areas": ["money_in"]}'), ('area_money_in_chat_id', '-7000001'), ('kyc_alert_chat_id', '"-7000002"'), ('lender_group_chat_id', '-7000003');
create function pg_temp.goes(p_chat text) returns text language sql as $$ select public.team_post_plan(p_chat, '💵 Money today · Fri', p_can_move => true, p_count => false)->>'chat' $$;
select pg_temp.ok('a team group: it moves', pg_temp.goes('-7000002') = '-7000001');
select pg_temp.ok('a person, an unknown group, the lenders: it stays', pg_temp.goes('5551234') is null and pg_temp.goes('-7000099') is null and pg_temp.goes('-7000003') is null and pg_temp.goes('') is null);
select pg_temp.ok('and still gets its plan', public.team_post_plan('5551234', '💵 Money today · Fri', p_can_move => true, p_count => false)->>'level' = 'normal');

-- 1. The job: off, missing, unreadable = nothing is called.
truncate net.sent;
select pg_temp.ok('off: no call', app_private.money_day_call() is null);
update public.telegram_bot_settings set value = 'yes' where key = 'money_day_post';
select pg_temp.ok('anything but on: no call', app_private.money_day_call() is null);
delete from public.telegram_bot_settings where key = 'money_day_post';
select pg_temp.ok('no row: no call', app_private.money_day_call() is null and not exists (select 1 from net.sent));
insert into public.telegram_bot_settings (key, value) values ('money_day_post', '"on"');
select pg_temp.ok('on: one call', app_private.money_day_call() is not null);
select pg_temp.ok('with its event', (select count(*) = 1 and bool_and(body->>'event' = 'money_day') from net.sent));

-- The numbers. The day runs from Thu 31 Dec 21:00 to Fri 1 Jan 21:00 in Bangkok (14:00 UTC).
truncate public.loans, public.state_events, public.admin_message_refs cascade;
create function pg_temp.l(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, funded_at, repaid_at, is_test, refunded_at, offplatform_settled_at) values
 (pg_temp.l(1), pg_temp.u(1), 'Lent', 'Paid', 15, 16.5, 16.5, '2026-12-01', '2027-01-01 03:00Z', false, null, null),             -- by hand
 (pg_temp.l(2), pg_temp.u(2), 'Lent', 'Paid', 20, 22, 22, '2026-12-01', '2027-01-01 13:59:59Z', null, null, null),               -- 10 of it paid days ago, the last cents by auto-pay
 (pg_temp.l(3), pg_temp.u(3), 'Lent', 'Partial', 30, 33, 5, '2026-12-01', null, false, null, null),                              -- a first part today
 (pg_temp.l(4), pg_temp.u(4), 'Lent', 'Unpaid', 40, 44, 0, '2026-12-31 14:00Z', null, false, null, null),                        -- funded in the first second
 (pg_temp.l(5), pg_temp.u(4), 'Lent', 'Unpaid', 50, 55, 0, '2026-12-31 13:59:59Z', null, false, null, null),                     -- the day before
 (pg_temp.l(6), pg_temp.u(4), 'Lent', 'Paid', 60, 66, 66, '2027-01-01 05:00Z', '2027-01-01 14:00Z', true, null, null),           -- a test
 (pg_temp.l(7), pg_temp.u(5), 'Lent', 'Paid', 70, 77, 77, '2026-12-01', '2027-01-01 05:00Z', false, null, '2027-01-01 05:00Z'),  -- paid outside
 (pg_temp.l(8), pg_temp.u(5), 'Lent', 'Paid', 80, 88, 88, '2027-01-01 05:00Z', '2027-01-01 06:00Z', false, null, null);          -- "not counted"
insert into public.loan_not_counted values (pg_temp.l(8));
truncate public.state_events;
insert into public.state_events (kind, ref_id, to_state, meta, created_at) values
 ('loan', pg_temp.l(2)::text, 'partial', '{"repaid_amount": 10}', '2026-12-28'), ('loan', pg_temp.l(3)::text, 'partial', '{"repaid_amount": 5}', '2027-01-01 04:00Z');
insert into public.auto_repays values (pg_temp.l(2), 'paid', 0.14, '2027-01-01 14:00:10Z'), (pg_temp.l(3), 'paid', 2, '2026-12-31 13:59Z'), (pg_temp.l(6), 'paid', 66, '2027-01-01 13:00Z'), (pg_temp.l(1), 'failed', 16.5, '2027-01-01 03:00Z');
-- The first part has its row in state_events; the second one of the same day is known only here.
insert into public.repay_payment_facts values (pg_temp.l(3), false, '2027-01-01 04:00:02Z'), (pg_temp.l(3), false, '2027-01-01 09:00Z');
update public.users set is_test = true where id = pg_temp.u(5);
insert into public.withdrawals values (pg_temp.u(1), 7, '2027-01-01 01:00Z'), (pg_temp.u(5), 100, '2027-01-01 01:00Z'), (pg_temp.u(1), 9, '2026-12-30');
insert into public.referral_codes values (pg_temp.l(50), 5);
insert into public.affiliate_payments values (pg_temp.u(1), 15, '2027-01-01 02:00Z');
insert into public.referral_code_payouts values (pg_temp.l(50), pg_temp.u(1), 5, 'paid', '2027-01-01 02:00:01Z', 'admin panel'),  -- in the 15 above
 (pg_temp.l(50), pg_temp.u(2), null, 'paid', '2027-01-01 02:00Z', '@georgemlerner'), (pg_temp.l(50), pg_temp.u(3), 5, 'paid', '2027-01-01 02:00Z', 'admin panel · covered by money paid ahead');
insert into public.credit_facility_ledger values ('principal_return', -20, '2027-01-01 02:00Z'), ('draw', 99, '2027-01-01 02:00Z'), ('advance', 30, '2027-01-01 02:00Z');
insert into public.loan_refunds values (pg_temp.l(4), 11, '2027-01-01 02:00Z'), (pg_temp.l(6), 11, '2027-01-01 02:00Z');
insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, original_payload, user_id, asks, state, created_at) values
 ('money', 'a', 'telegram', '-1', '900', E'🛑 Payment to check · $5 · @user1\nx', '{"waits": "booked"}', pg_temp.u(1), true, 'open', '2026-12-20'),
 ('money', 'b', 'telegram', '-1', '901', E'🛑 Limit did not grow · @user2\nx', '{"waits": "limit"}', pg_temp.u(2), true, 'open', '2027-01-01 02:00Z'),
 ('money', 'c', 'telegram', '-1', '902', E'🛑 Payment to check · over\nx', '{}', pg_temp.u(2), true, 'over', '2027-01-01 02:00Z'),
 ('cashout_help', 'd', 'telegram', '-1', '903', E'🚨 Cash-out check-in: needs help\nx', '{}', pg_temp.u(3), true, 'open', '2027-01-01 02:00Z');
insert into public.team_posts (user_id, title, first_at) values (pg_temp.u(4), '⚠️ @user4 was funded OVER their cap', '2027-01-01 05:00Z'), (pg_temp.u(4), '💰 user4 was funded 40 USDC', '2027-01-01 05:00Z');
select public.money_day_facts('2027-01-01 14:06Z') as f \gset
select pg_temp.ok('the day is 21:00 to 21:00 in Bangkok', (:'f'::jsonb->>'since')::timestamptz = '2026-12-31 14:00Z' and (:'f'::jsonb->>'till')::timestamptz = '2027-01-01 14:00Z');
select pg_temp.ok('asked at noon: the day before', (public.money_day_facts('2027-01-01 05:00Z')->>'till')::timestamptz = '2026-12-31 14:00Z');
select pg_temp.ok('repaid: 16.50 + the last 12 of 22 + a part of 5', :'f'::jsonb->'repaid' = '{"n": 3, "sum": 33.5, "parts": 1}');
select pg_temp.ok('by auto-pay: what it sent itself, no test, its day is the day of the repayment', :'f'::jsonb->'auto' = '{"n": 1, "sum": 0.14}');
select pg_temp.ok('a later part without an amount', :'f'::jsonb->'parts_open' = '1');
select pg_temp.ok('funded: no test, not the day before', :'f'::jsonb->'funded' = '{"n": 1, "sum": 40}');
select pg_temp.ok('cashed out: no test person', :'f'::jsonb->'cashed_out' = '{"n": 1, "sum": 7}');
select pg_temp.ok('partners: a transfer once, and one marked as paid without a transfer', :'f'::jsonb->'partners' = '{"n": 2, "sum": 20}');
select pg_temp.ok('vault and lenders', :'f'::jsonb->'vault_out' = '{"n": 1, "sum": 20}' and :'f'::jsonb->'vault_in' = '{"n": 1, "sum": 30}' and :'f'::jsonb->'lenders' = '{"n": 1, "sum": 11}');
select pg_temp.ok('what stands out, in order', (select jsonb_agg(x->>'what' || ' ' || (x->>'name') || ' ' || (x->>'today')) from jsonb_array_elements(:'f'::jsonb->'odd') x)
  = '["held Ana Cruz false", "warned Dino Lim true", "cashout Carla Uy true"]');

-- 2. What a person on the due list said.
truncate public.loans, public.state_events, public.repay_payment_facts, public.loan_extensions cascade;
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, due_date) select pg_temp.l(n), pg_temp.u(1), 'Lent', 'Unpaid', '2027-01-19' from generate_series(1, 9) n;
insert into public.promises values (pg_temp.l(1), pg_temp.u(1), 'will_pay', '2027-01-03', '', '2026-12-30'), (pg_temp.l(2), pg_temp.u(1), 'cant_yet', null, '', '2026-12-30'),
 (pg_temp.l(3), pg_temp.u(1), 'will_pay', '2027-01-03', '', '2026-12-28'), (pg_temp.l(4), pg_temp.u(1), 'will_pay', '2027-01-03', '', '2026-12-28'), (pg_temp.l(5), pg_temp.u(1), 'will_pay', '2027-01-03', '', '2026-12-28');
insert into public.call_outcomes (loan_id, outcome, promised_on, created_at) values (pg_temp.l(1), 'reached', '2027-01-09', '2026-12-01'), (pg_temp.l(2), 'reached', '2027-01-09', '2026-12-01'),
 (pg_temp.l(3), 'reached', '2027-01-05', '2026-12-31'), (pg_temp.l(6), 'no_answer', null, now()), (pg_temp.l(7), 'no_answer', null, now() - interval '8 days'), (pg_temp.l(8), 'no_answer', null, now() - interval '1 hour'), (pg_temp.l(8), 'reached', null, now());
insert into public.loan_extensions (loan_id, new_due_date, created_at) values (pg_temp.l(4), '2027-01-19', '2026-12-30'), (pg_temp.l(9), '2027-01-02', '2026-12-30');
insert into public.repay_payment_facts values (pg_temp.l(5), false, '2026-12-29');
insert into public.reminder_answers values (pg_temp.l(4), 'more_days', null, '2026-12-29'), (pg_temp.l(9), 'more_days', null, '2026-12-31'), (pg_temp.l(8), 'more_days', now(), now()), (pg_temp.l(7), 'call', null, now());
create temp table said as select right(s.loan_id::text, 1)::int n, s.* from public.loans_due_said(array(select pg_temp.l(n) from generate_series(1, 9) n)) s;
select pg_temp.ok('the newest thing they said counts: chat or phone', (select jsonb_object_agg(n, promised_on) from said where promised_on is not null) = '{"1": "2027-01-03", "3": "2027-01-05"}');
select pg_temp.ok('more days: only when the due day of now comes from them', (select jsonb_object_agg(n, extended_to) from said where extended_to is not null) = '{"4": "2027-01-19"}');
select pg_temp.ok('asked for days and nobody answered', (select array_agg(n) from said where asked_days) = '{9}');
select pg_temp.ok('called, no answer: the last call, this week', (select array_agg(n) from said where no_answer) = '{6}');
select pg_temp.ok('nothing to say = no row; no loans = no rows', (select array_agg(n order by n) from said) = '{1,3,4,6,9}' and not exists (select 1 from public.loans_due_said('{}')));

-- 4. Ready, no loan yet.
truncate public.loans, public.admin_message_refs, public.state_events cascade;
update public.users set loan_access_approved_at = '2026-12-29' where id = pg_temp.u(1);
insert into public.state_events (kind, user_id, to_state, created_at) values ('loan_access', pg_temp.u(2), 'approved', '2026-12-20');
insert into public.loans (id, borrower_user_id, loan_status, loan_amount, created_at, on_hold_since, is_test) values (pg_temp.l(2), pg_temp.u(2), 'Requested', 28, '2026-12-25', null, false),
 (pg_temp.l(3), pg_temp.u(3), 'Requested', 15, '2026-12-25', now(), false), (pg_temp.l(1), pg_temp.u(1), 'Requested', 15, '2026-12-25', null, true);
insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, created_at) values ('loan', pg_temp.l(2)::text, 'telegram', '-1', '5', '💸 New loan request', '2026-12-27'), ('loan', pg_temp.l(2)::text, 'telegram', '-1', '6', '🚀 New Loan Request', '2026-12-30');
create temp table ready as select * from public.queue_ready_facts(array[pg_temp.u(1), pg_temp.u(2), pg_temp.u(3)]);
select pg_temp.ok('the yes, the limit, never asked (a test loan is none)', (select approved_at = '2026-12-29' and limit_usd = 15 and not asked and loan_id is null from ready where user_id = pg_temp.u(1)));
select pg_temp.ok('on the board since its card was posted', (select approved_at = '2026-12-20' and asked and loan_id = pg_temp.l(2) and loan_usd = 28 and board_at = '2026-12-27' from ready where user_id = pg_temp.u(2)));
select pg_temp.ok('held is not on the board', (select asked and loan_id is null and board_at is null from ready where user_id = pg_temp.u(3)));

-- 3. Waiting for our reply. c1 has an account, c2 has none.
truncate public.admin_message_refs, private.telegram_outbox;
delete from public.messenger_contacts; delete from public.widget_conversations;
update public.telegram_bot_settings set value = '{"on": true, "days": 7, "per_run": 15}' where key = 'team_posts_close';
insert into public.messenger_contacts (contact_id, user_id) values ('c1', pg_temp.u(1)), ('c2', null);
create function pg_temp.card(p_contact text, p_msg text, p_user int default null) returns uuid language sql as $$
  insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, original_payload, user_id, asks)
  values ('reply_wait', p_contact, 'telegram', '-1', p_msg, E'💬 Ana on Messenger:\n> x', '{"name": "Ana Cruz"}', pg_temp.u(p_user), true) returning id $$;
select pg_temp.ok('the first message: post', (public.reply_card_add('c1', 'one', now() - interval '10 minutes')) @> '{"do": "post", "n": 1, "version": 1, "last": ["one"]}');
select pg_temp.ok('a second before it stands: wait, and it is kept', (public.reply_card_add('c1', 'two', now() - interval '9 minutes')) @> '{"do": "wait", "n": 2, "last": ["one", "two"]}');
select pg_temp.ok('asked again: still wait', public.reply_card_next('c1') = '{"do": "wait"}');
select pg_temp.card('c1', '10', 1) as c \gset
select pg_temp.ok('it stands: more came meanwhile, write it', (public.reply_card_done('c1', 1, true)) @> '{"do": "edit", "version": 2, "n": 2, "chat": "-1", "message": "10"}');
select pg_temp.ok('written: nothing more', public.reply_card_done('c1', 2, false, '10') = '{"do": "none"}');
select pg_temp.ok('who waited has nothing to do', public.reply_card_next('c1') = '{"do": "none"}');
select pg_temp.ok('more: edit, the last three, and how many', (public.reply_card_add('c1', 'three', now() - interval '8 minutes')) @> '{"do": "edit"}' and (public.reply_card_add('c1', 'four', now() - interval '7 minutes')) @> '{"do": "edit", "n": 4, "last": ["two", "three", "four"]}');
select pg_temp.ok('since the first one', (select since between now() - interval '11 minutes' and now() - interval '10 minutes' and last_at between now() - interval '8 minutes' and now() - interval '7 minutes' from public.reply_cards where contact_id = 'c1'));
-- The bot or a team member answered an older message: the newest still waits.
update public.messenger_contacts set team_typed_at = now() - interval '8 minutes' where contact_id = 'c1';
select pg_temp.says('an answer from before the last message closes nothing', :'c', '(open)');
update public.messenger_contacts set team_typed_at = now() - interval '5 minutes' where contact_id = 'c1';
select pg_temp.says('a team member answers: the card closes', :'c', '✅ Answered in the Page inbox · Ana Cruz');
select pg_temp.ok('one edit is queued', pg_temp.jobs() = 1);
update public.admin_message_refs set closed_at = now() where id = :'c';
-- Our own edit was on its way and lands on the closed card: the outcome is written once more, and the message is not asked for again.
select pg_temp.ok('an edit that came too late', public.reply_card_done('c1', 3, false, '10') = '{"do": "none"}');
select pg_temp.ok('the outcome is queued again', pg_temp.jobs() = 2 and (select closed_at is null and state = 'over' from public.admin_message_refs where id = :'c'));
select pg_temp.ok('the next message: a new card from nothing', (public.reply_card_add('c1', 'five')) @> '{"do": "post", "n": 1, "last": ["five"]}');
select pg_temp.card('c1', '11', 1) as d \gset
select public.reply_card_done('c1', 5, true) is not null as x \gset
select pg_temp.says('the closed one keeps its outcome', :'c', '✅ Answered in the Page inbox · Ana Cruz');
-- Somebody without an account.
select public.reply_card_add('c2', 'hi', now() - interval '1 minute') is not null as x \gset
select pg_temp.card('c2', '20') as e \gset
select public.reply_card_done('c2', 1, true) is not null as x \gset
update public.messenger_contacts set team_typed_at = now() where contact_id = 'c2';
select pg_temp.says('no account: closed all the same', :'e', '✅ Answered in the Page inbox · Ana Cruz');
select pg_temp.says('and nobody else''s', :'d', '(open)');
-- The ticket on Discord is closed: no trigger there, the sweep sees it, and a new message sees it at once.
insert into public.widget_conversations (messenger_contact_id, resolved_at) values ('c1', now() + interval '1 second');
select pg_temp.ok('the ticket is closed: the next message makes a new card before the sweep came', (public.reply_card_add('c1', 'six')) @> '{"do": "post", "n": 1}');
select app_private.team_posts_sweep() is not null as x \gset
select pg_temp.says('the sweep', :'d', '✅ The ticket is closed · Ana Cruz');
delete from public.widget_conversations;
-- The one who sends the card dies.
update public.reply_cards set posting_at = clock_timestamp() - interval '20 seconds' where contact_id = 'c1';
select pg_temp.ok('the sender died: who waits sends it', (public.reply_card_next('c1')) @> '{"do": "post", "last": ["six"]}');
update public.reply_cards set posting_at = clock_timestamp() - interval '20 seconds' where contact_id = 'c1';
select pg_temp.ok('nobody waited: the next message brings the lost one along', (public.reply_card_add('c1', 'seven')) @> '{"do": "post", "n": 2, "last": ["six", "seven"]}');
select pg_temp.card('c1', '12', 1) as g \gset
select public.reply_card_done('c1', 99, true) is not null as x \gset
-- The post was deleted in Telegram.
select pg_temp.ok('gone: a new card, once', (public.reply_card_next('c1', true)) @> '{"do": "post"}' and public.reply_card_next('c1', true) = '{"do": "wait"}');
select pg_temp.card('c1', '13', 1) as h \gset
select public.reply_card_done('c1', 99, true) is not null as x \gset
select pg_temp.says('the old one points to the new one', :'g', '⬇️ See the newer post below · Ana Cruz');
-- Seven days.
update public.admin_message_refs set created_at = now() - interval '8 days' where id = :'h';
select app_private.team_posts_sweep() is not null as x \gset
select pg_temp.ok('after 7 days it stops asking', (select state = 'old' from public.admin_message_refs where id = :'h'));
select pg_temp.ok('and a message then makes a new card', (public.reply_card_add('c1', 'eight')) @> '{"do": "post", "n": 1}');
-- Closing switched off: an answered card is still not written on.
-- A pause: a new card that goes on counting, and the older one points to it.
delete from public.reply_cards where contact_id = 'c3';
insert into public.messenger_contacts (contact_id) values ('c3');
select pg_temp.ok('c3 writes', (public.reply_card_add('c3', 'a', now() - interval '100 minutes')) @> '{"do": "post", "n": 1}');
select pg_temp.card('c3', '30') as p1 \gset
select public.reply_card_done('c3', 1, true) is not null as x \gset
update public.admin_message_refs set created_at = now() - interval '100 minutes' where id = :'p1';
select pg_temp.ok('30 minutes later: still the same card', (public.reply_card_add('c3', 'b', now() - interval '70 minutes 1 second')) @> '{"do": "edit", "n": 2, "message": "30"}');
select pg_temp.ok('after a longer pause: a new card, and it goes on counting', (public.reply_card_add('c3', 'c', now() - interval '30 minutes')) @> '{"do": "post", "n": 3, "last": ["a", "b", "c"]}');
select pg_temp.ok('the edit of the old card ends now: nothing more on the old one', public.reply_card_done('c3', 2, false, '30') = '{"do": "none"}');
select pg_temp.ok('one more while it is sent', (public.reply_card_add('c3', 'd', now() - interval '29 minutes')) @> '{"do": "wait", "n": 4}');
select pg_temp.card('c3', '31') as p2 \gset
select pg_temp.says('the older card points to the new one', :'p1', '⬇️ See the newer post below · Ana Cruz');
select pg_temp.ok('what came meanwhile goes on the new one', (public.reply_card_done('c3', 3, true)) @> '{"do": "edit", "n": 4, "message": "31"}');
select pg_temp.ok('since the first message', (select since < now() - interval '99 minutes' from public.reply_cards where contact_id = 'c3'));
update public.admin_message_refs set closed_at = now() where id = :'p1';
select pg_temp.ok('a late edit of the old card: its pointer is written again', public.reply_card_done('c3', 2, false, '30') = '{"do": "none"}');
select pg_temp.ok('... queued', (select closed_at is null and state = 'newer' from public.admin_message_refs where id = :'p1') and (select body::jsonb->'refs' = jsonb_build_array(:'p1') from private.telegram_outbox order by id desc limit 1));
update public.telegram_bot_settings set value = '5' where key = 'reply_wait_quiet_min';
select pg_temp.ok('the pause is a setting', (public.reply_card_add('c3', 'e', now() - interval '20 minutes')) @> '{"do": "post", "n": 5, "last": ["c", "d", "e"]}');
-- That run dies: the next message, a moment later, may not go silently on the older card.
update public.reply_cards set posting_at = clock_timestamp() - interval '20 seconds' where contact_id = 'c3';
update public.admin_message_refs set created_at = now() - interval '28 minutes' where id = :'p2';
select pg_temp.ok('the new card was never sent: it is sent now', (public.reply_card_add('c3', 'f', now() - interval '19 minutes')) @> '{"do": "post", "n": 6}');
select pg_temp.card('c3', '32') as p3 \gset
-- It dies again, after the card stood.
update public.reply_cards set posting_at = clock_timestamp() - interval '20 seconds' where contact_id = 'c3';
select pg_temp.ok('it stood: who waited writes on it', (public.reply_card_next('c3')) @> '{"do": "edit", "message": "32"}' and public.reply_card_next('c3') = '{"do": "none"}');
update public.telegram_bot_settings set value = 'soon' where key = 'reply_wait_quiet_min';
select pg_temp.ok('not a number = 30 minutes', app_private.reply_card_quiet() = interval '30 minutes');
delete from public.telegram_bot_settings where key = 'reply_wait_quiet_min';
select pg_temp.ok('no row = 30 minutes', app_private.reply_card_quiet() = interval '30 minutes');
-- Answered from the Discord ticket.
insert into public.widget_conversations (id, messenger_contact_id, channel) values (3, 'c3', 'messenger');
insert into public.widget_messages values (3, 'agent', now() - interval '25 minutes', now()), (3, 'agent', now(), null), (3, 'system', now(), now());
select app_private.team_posts_sweep() is not null as x \gset
select pg_temp.says('an older reply, one that did not arrive, the bot: still waits', :'p3', '(open)');
insert into public.widget_messages values (3, 'agent', now(), now());
select app_private.team_posts_sweep() is not null as x \gset
select pg_temp.says('a reply from Discord', :'p3', '✅ Answered in the Discord ticket · Ana Cruz');
select pg_temp.card('c1', '14', 1) as i \gset
select public.reply_card_done('c1', 99, true) is not null as x \gset
update public.telegram_bot_settings set value = '{"on": false}' where key = 'team_posts_close';
update public.messenger_contacts set team_typed_at = clock_timestamp() + interval '1 second' where contact_id = 'c1';
select pg_temp.says('closing is off: nothing is edited', :'i', '(open)');
select pg_temp.ok('but the next message makes a new card', (public.reply_card_add('c1', 'nine', clock_timestamp() + interval '2 seconds')) @> '{"do": "post"}');
-- A help post of the same person closes as before.
update public.telegram_bot_settings set value = '{"on": true}' where key = 'team_posts_close';
select pg_temp.post('help', 'h', 1) as h2 \gset
update public.messenger_contacts set team_typed_at = clock_timestamp() + interval '5 seconds' where contact_id = 'c1';
select pg_temp.says('help closes as before', :'h2', '✅ Answered in the Page inbox · Ana Cruz');

select pg_temp.ok('nobody but the server may call or read them', not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
   where p.proname in ('team_post_plan', 'money_day_facts', 'loans_due_said', 'queue_ready_facts', 'reply_card_add', 'reply_card_next', 'reply_card_done', 'money_day_call', 'team_switch_on', 'reply_card_open')
     and has_function_privilege(r, p.oid, 'execute')) and not has_table_privilege('anon', 'public.reply_cards', 'select') and not has_table_privilege('authenticated', 'public.reply_cards', 'select')
  and has_function_privilege('service_role', 'public.reply_card_add(text, text, timestamptz)', 'execute'));

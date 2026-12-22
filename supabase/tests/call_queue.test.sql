-- Tests for 20261220200000_call_queue.sql (the "Call today" page). Run with supabase/tests/call_queue.sh, which builds
-- the database from the stand-ins in reminder_answers.test.sql. Expected last line "N/N passed".
-- Made-up people and numbers only. Dates are relative to today in Manila.
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.at(h text) returns timestamptz language sql as $$ select ((pg_temp.today() + h::time) at time zone 'Asia/Manila') $$;
create or replace function pg_temp.names() returns text language sql as $$
  select coalesce(string_agg((r->>'kind') || ':' || (r->>'name'), ',' order by n), '')
    from jsonb_array_elements(public.call_queue_list()->'rows') with ordinality x(r, n) $$;
create or replace function pg_temp.row_of(p_user int) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.call_queue_list()->'rows') r where r->>'user_id' = pg_temp.u(p_user)::text $$;
create or replace function pg_temp.refused(p_loan uuid, p_outcome text, p_on date, p_code text) returns boolean language plpgsql as $$
begin perform public.call_queue_mark(p_loan, p_outcome, p_on, null); return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.raises(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.posts() returns bigint language sql as $$ select count(*) from net.calls where url like 'https://api.telegram.org/%' $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
insert into vault.decrypted_secrets values ('TELEGRAM_API_TOKEN', 'not-a-real-token');
select pg_temp.sw('loans_due_chat_id', '-100');
select pg_temp.sw('reminder_answers', 'on');
-- More made-up people: Mia (a two-payment loan), Ned (40 days late), Ben's second late loan
insert into public.users (id, username, display_name, market, is_test) values
  (pg_temp.u(16), 'mia', 'Mia Ramos', 'PH', false), (pg_temp.u(17), 'ned', 'Ned Ong', 'PH', false);
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, repayment_schedule, is_test) values
  -- a test account's own loan, due in 10 days (out of the card's 3-day window)
  (pg_temp.l(40), pg_temp.u(3), 'Lent', 'Unpaid', 30, 0, pg_temp.d(10), null, false),
  -- Ben's second loan, 4 days late (his first is 5 days late)
  (pg_temp.l(50), pg_temp.u(5), 'Lent', 'Unpaid', 30, 0, pg_temp.d(-4), null, false),
  -- Mia: two payments, the first (3 days ago) paid as promised, the second in 10 days
  (pg_temp.l(51), pg_temp.u(16), 'Lent', 'Partial', 100, 50, pg_temp.d(10),
   jsonb_build_array(jsonb_build_object('due', (pg_temp.today() - 3)::text, 'amount', 50),
                     jsonb_build_object('due', (pg_temp.today() + 10)::text, 'amount', 50)), false),
  -- Ned: 40 days late
  (pg_temp.l(52), pg_temp.u(17), 'Lent', 'Unpaid', 30, 0, pg_temp.d(-40), null, false);
-- Jo gave his number on the reach card yesterday (the same as his WhatsApp number)
update public.users set reach = jsonb_build_object('prefer', 'call', 'awake', 'day', 'phone', '+639170000013', 'phone_verified', false,
  'phone_taken', false, 'network', null, 'deal_at', '2026-12-19T00:00:00Z'), reach_at = now() - interval '1 day' where id = pg_temp.u(13);
-- Dan was reached on an earlier call and promised yesterday; he has not paid
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, promised_on, note, created_at)
values (pg_temp.l(9), pg_temp.u(6), pg_temp.u(7), 'reached', pg_temp.today() - 1, 'payday was late', now() - interval '3 days'),
-- Mia was reached and promised yesterday too; she paid the late part as promised
       (pg_temp.l(51), pg_temp.u(16), pg_temp.u(7), 'reached', pg_temp.today() - 1, null, now() - interval '4 days');
-- Ana asks for a call on the loan due in 2 days
select pg_temp.as_user(1);
select public.answer_reminder(pg_temp.l(1), 'call') as r \gset
select pg_temp.check('setup: Ana asked for a call', :'r' = 'saved');

-- ── Switch off ──
select pg_temp.as_user(7);
select pg_temp.check('off: the page says off, lists nobody', public.call_queue_list() = '{"allowed": true, "on": false, "rows": []}'::jsonb,
  public.call_queue_list()::text);
alter table public.call_outcomes rename to call_outcomes_gone;
select public.call_queue_list()->>'on' as r \gset
alter table public.call_outcomes_gone rename to call_outcomes;
select pg_temp.check('off: nothing is read past the switch', :'r' = 'false');
select public.call_queue_mark(pg_temp.l(5), 'no_answer') as r \gset
select pg_temp.check('off: a tap saves nothing', :'r' = 'off'
  and (select count(*) from public.call_outcomes) = 2);
select pg_temp.check('off: no morning count, no nudge', public.call_queue_count() is null
  and public.call_queue_nudge(pg_temp.at('15:30')) is null and pg_temp.posts() = 0);
select pg_temp.check('off: the deal has 3 lines (no call promise)', (select public.reach_state() from (select pg_temp.as_user(4)) s)->>'call_promise' = 'false');
select pg_temp.as_user(7);
select public.call_today_mark(array[pg_temp.l(5)]) as r \gset
select pg_temp.check('off: the morning list keeps its 7-day pause', not exists (select 1 from public.call_today_list() j where j->>'loan_id' = pg_temp.l(5)::text));
select pg_temp.check('off: the chat reply check says no', not public.call_number_wrong(pg_temp.u(13)));
select pg_temp.check('off: undo is harmless (nothing marked)', public.call_queue_number_right(pg_temp.u(13)) = 'none');

-- ── Who may use it ──
select pg_temp.sw('call_queue', 'on');
select pg_temp.as_user(1);
select pg_temp.check('a borrower is not allowed: nothing listed', public.call_queue_list() = '{"allowed": false, "on": false, "rows": []}'::jsonb);
select pg_temp.check('a borrower cannot tap', pg_temp.refused(pg_temp.l(5), 'no_answer', null, '42501'));
select pg_temp.check('a borrower cannot take a wrong-number mark off', pg_temp.raises(
  'select public.call_queue_number_right(''00000000-0000-0000-0000-000000000013'')', '42501'));
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: not allowed', public.call_queue_list()->>'allowed' = 'false');

-- ── On ──
select pg_temp.as_user(7);
select pg_temp.check('on: asked for a call, then promised, then late and silent (most days late first)',
  pg_temp.names() = 'asked:Ana R.,promised:Dan C.,silent:Ben,silent:Jo L.', pg_temp.names());
-- Paid someone who pretended to be us (on hold as paid_scammer): not called about paying, still called when they asked
update public.loans set on_hold_reason = 'paid_scammer';
select pg_temp.check('paid_scammer: only the one who asked for a call stays', pg_temp.names() = 'asked:Ana R.', pg_temp.names());
select pg_temp.check('paid_scammer: not in the morning message', not exists (select 1 from public.call_today_list()));
update public.loans set on_hold_reason = 'team_check';
select pg_temp.check('any other hold reason changes nothing', pg_temp.names() = 'asked:Ana R.,promised:Dan C.,silent:Ben,silent:Jo L.', pg_temp.names());
update public.loans set on_hold_reason = null;
select pg_temp.check('on: the morning pause is skipped (Ben was listed this morning, he is still here)',
  pg_temp.row_of(5) is not null and exists (select 1 from public.call_today_list() j where j->>'loan_id' = pg_temp.l(5)::text));
select pg_temp.check('Ana''s row: night shift, her reach phone, not late (0, never negative), due in 2 days, not tried',
  (select r->>'night' = 'true' and r->>'phone' = '+639170000011' and (r->>'days_late')::int = 0 and r->>'due_on' = (pg_temp.today() + 2)::text
          and (r->>'tried')::int = 0 and r->>'phone_wrong' = 'false' and (r->>'total')::numeric = 60 and r->>'prefer' = 'whatsapp'
     from pg_temp.row_of(1) r), pg_temp.row_of(1)::text);
select pg_temp.check('Dan''s row: promised yesterday, 6 days late, tried once',
  (select r->>'promised_on' = (pg_temp.today() - 1)::text and (r->>'tried')::int = 1 and (r->>'days_late')::int = 6 from pg_temp.row_of(6) r), pg_temp.row_of(6)::text);
select pg_temp.check('Ben''s row: his most-late loan, 5 days late, 30 left of 50 (total and repaid for the page), WhatsApp number',
  (select r->>'loan_id' = pg_temp.l(5)::text and (r->>'days_late')::int = 5 and (r->>'owed')::numeric = 30 and (r->>'total')::numeric = 50
          and (r->>'repaid')::numeric = 20 and r->>'phone' = '+639170000055' and r->>'night' = 'false'
     from pg_temp.row_of(5) r), pg_temp.row_of(5)::text);
select pg_temp.check('F3 two-payment promise kept: Mia paid the late part, the next is not due: not on the page', pg_temp.row_of(16) is null, pg_temp.names());
select pg_temp.check('F5 a loan 40 days late is not a row; the page counts it', pg_temp.row_of(17) is null
  and (public.call_queue_list()->>'over_30')::int = 1, public.call_queue_list()->>'over_30');
select pg_temp.check('morning count = the page', public.call_queue_count() = 4);
select pg_temp.check('the deal has 4 lines while on', (select public.reach_state() from (select pg_temp.as_user(4)) s)->>'call_promise' = 'true');
select pg_temp.as_user(7);
-- the fee discount travels with the row (the page computes what is due now the way the repay screen does)
insert into public.loan_fee_discounts values (pg_temp.l(5), 5, 'attached');
select pg_temp.check('a fee discount is on the row', (select (r->>'discount_amount')::numeric = 5 and r->>'discount_state' = 'attached' from pg_temp.row_of(5) r));
delete from public.loan_fee_discounts;

-- F3: the same two-payment loan with its first part unpaid is "promised", days late from that part
update public.loans set repaid_amount = 0, repayment_status = 'Unpaid' where id = pg_temp.l(51);
select pg_temp.check('F3 two-payment, late part unpaid: promised, 3 days late from the part''s day',
  (select r->>'kind' = 'promised' and (r->>'days_late')::int = 3 and r->>'due_on' = (pg_temp.today() - 3)::text from pg_temp.row_of(16) r), pg_temp.row_of(16)::text);
update public.loans set repaid_amount = 50, repayment_status = 'Partial' where id = pg_temp.l(51);

-- Bad taps
select pg_temp.check('reached needs a day', pg_temp.refused(pg_temp.l(1), 'reached', null, '22023'));
select pg_temp.check('reached: not a past day', pg_temp.refused(pg_temp.l(1), 'reached', pg_temp.today() - 1, '22023'));
select pg_temp.check('reached: not more than 60 days ahead', pg_temp.refused(pg_temp.l(1), 'reached', pg_temp.today() + 61, '22023'));
select pg_temp.check('no answer takes no day', pg_temp.refused(pg_temp.l(5), 'no_answer', pg_temp.today(), '22023'));
select pg_temp.check('an unknown tap', pg_temp.refused(pg_temp.l(5), 'busy', null, '22023'));
select public.call_queue_mark(pg_temp.l(3), 'no_answer') as r \gset
select pg_temp.check('a paid loan: closed, nothing saved', :'r' = 'closed'
  and (select count(*) from public.call_outcomes) = 2);
-- F8: only loans on the page (or tapped today)
select pg_temp.check('F8 a loan not on the page (Ana''s loan due in 10 days) is refused', pg_temp.refused(pg_temp.l(2), 'no_answer', null, 'P0002'));
select pg_temp.check('F8 Ben''s second loan (not his row) is refused', pg_temp.refused(pg_temp.l(50), 'no_answer', null, 'P0002'));
select pg_temp.check('F8 a test loan is refused', pg_temp.refused(pg_temp.l(11), 'no_answer', null, 'P0002'));
select pg_temp.check('F8 another market''s loan is refused', pg_temp.refused(pg_temp.l(13), 'no_answer', null, 'P0002'));
select pg_temp.check('F8 an unknown loan is refused', pg_temp.refused(gen_random_uuid(), 'no_answer', null, 'P0002'));
select pg_temp.check('F8 refused taps saved nothing', (select count(*) from public.call_outcomes) = 2);

-- F4: No answer on Ben's row takes Ben off for today, even though his second loan is late and silent too
select public.call_queue_mark(pg_temp.l(5), 'no_answer') as r \gset
select pg_temp.check('F4 no answer: Ben leaves for today (his other late loan does not bring him back)', :'r' = 'saved' and pg_temp.row_of(5) is null, pg_temp.names());
select pg_temp.check('F8 a loan tapped today can be tapped again (to correct)', public.call_queue_mark(pg_temp.l(5), 'no_answer') = 'saved');
delete from public.call_outcomes where loan_id = pg_temp.l(5) and id = (select max(id) from public.call_outcomes where loan_id = pg_temp.l(5));
update public.call_outcomes set created_at = now() - interval '1 day' where loan_id = pg_temp.l(5);
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, created_at) values (pg_temp.l(50), pg_temp.u(5), pg_temp.u(7), 'no_answer', now() - interval '2 days');
select pg_temp.check('F4 no answer yesterday: Ben is back, tried counts both his loans (2)', (pg_temp.row_of(5)->>'tried')::int = 2, pg_temp.row_of(5)::text);
select pg_temp.check('who tapped is kept', (select bool_and(called_by = pg_temp.u(7) and user_id = pg_temp.u(5)) from public.call_outcomes where user_id = pg_temp.u(5)));

-- Reached: a day + note; Ana's "Call me" is closed; she leaves until that day has passed unpaid
select public.call_queue_mark(pg_temp.l(1), 'reached', pg_temp.today() + 3, '  will pay after payday  ') as r \gset
select pg_temp.check('reached: saved with the day and the note (trimmed)', :'r' = 'saved'
  and (select promised_on = pg_temp.today() + 3 and note = 'will pay after payday' from public.call_outcomes where loan_id = pg_temp.l(1)));
select pg_temp.check('reached: her open "Call me" is closed by the page', (select handled_at is not null and handled_by = 'call page'
  from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'call'));
select pg_temp.check('reached: Ana leaves the page', pg_temp.row_of(1) is null, pg_temp.names());
update public.call_outcomes set promised_on = pg_temp.today() - 1, created_at = now() - interval '4 days' where loan_id = pg_temp.l(1);
select pg_temp.check('F3 the promised day passed but nothing is past due (her late loan is 2 days late): promised on her late loan',
  (select r->>'kind' = 'promised' and r->>'loan_id' = pg_temp.l(7)::text and (r->>'days_late')::int = 2 from pg_temp.row_of(1) r), pg_temp.row_of(1)::text);
update public.loans set repayment_status = 'Paid', repaid_amount = 30 where id = pg_temp.l(7);
select pg_temp.check('F3 nothing past due today: a passed promise is not a row', pg_temp.row_of(1) is null, pg_temp.row_of(1)::text);
update public.loans set repayment_status = 'Unpaid', repaid_amount = 0 where id = pg_temp.l(7);
-- Ben reached, promised in 2 days: the silent rule would list him, the promise keeps him off
select public.call_queue_mark(pg_temp.l(5), 'reached', pg_temp.today() + 2) as r \gset
select pg_temp.check('F4 a promise not yet due keeps a silent borrower off (both his loans)', pg_temp.row_of(5) is null, pg_temp.names());

-- F2 Wrong number: the row stays without a number, Reach says so, one line to the team chat
select pg_temp.posts() as before \gset
select public.call_queue_mark(pg_temp.l(16), 'wrong_number') as r \gset
select pg_temp.check('F2 wrong number: Jo stays, no number, "number is wrong"', :'r' = 'saved'
  and (select r->>'phone' is null and r->>'phone_wrong' = 'true' and r->>'kind' = 'silent' from pg_temp.row_of(13) r), pg_temp.row_of(13)::text);
select pg_temp.check('F2 the mark is about the number it was made on', (select phone = '+639170000013' from public.call_outcomes where loan_id = pg_temp.l(16)));
select pg_temp.check('F2 the Reach block has it', (public.admin_user_reach(pg_temp.u(13))->>'phone_wrong_at')::timestamptz > now() - interval '1 minute',
  public.admin_user_reach(pg_temp.u(13))::text);
select pg_temp.check('F2 exactly one line to the team chat, first name + initial, ask on Messenger',
  pg_temp.posts() = :before + 1 and (select body->>'chat_id' = '-100' and body->>'text' like '☎️ Wrong number: Jo L.. Ask for a new number on Messenger: https://moodeng.app/admin/user/%'
     from net.calls where url like 'https://api.telegram.org/%' order by ctid desc limit 1));
select pg_temp.check('F2 the chat''s "Call me" reply knows (call_number_wrong)', public.call_number_wrong(pg_temp.u(13))
  and not public.call_number_wrong(pg_temp.u(5)));
select pg_temp.check('F2 a row with no number cannot be marked wrong again', pg_temp.refused(pg_temp.l(16), 'wrong_number', null, '22023'));
select pg_temp.check('a number never marked wrong: null', public.admin_user_reach(pg_temp.u(5))->>'phone_wrong_at' is null
  and public.admin_user_reach(pg_temp.u(5)) ? 'phone_wrong_at');
-- the reach card shows again for Jo (only while reach_card is on), and his "Call me" card knows
select pg_temp.as_user(13);
select pg_temp.check('F2 reach card off: nothing shows, as today', public.reach_state()->>'show' = 'false');
select pg_temp.check('J1 reach card off: no "Add a new number" row', public.reach_state()->>'number_wrong' = 'false');
select pg_temp.sw('reach_card', 'on');
select pg_temp.check('F2 reach card on + number marked wrong: the card shows again', public.reach_state()->>'show' = 'true');
select pg_temp.check('J1 reach card on + number marked wrong: the "Add a new number" row shows', public.reach_state()->>'number_wrong' = 'true');
select pg_temp.as_user(5);
select pg_temp.check('J1 a number never marked wrong: no row', public.reach_state()->>'number_wrong' = 'false');
select pg_temp.as_user(13);
select pg_temp.check('F2 his "Can''t pay" card knows the number is wrong', public.reminder_answer_state()->>'number_wrong' = 'true', public.reminder_answer_state()::text);
select public.answer_reminder(pg_temp.l(16), 'call') as r \gset
select pg_temp.check('F2 he can still ask for a call (the card answers "We''ll message you today.")', :'r' = 'saved');
select pg_temp.as_user(7);
select pg_temp.check('F2 he asked for a call: still on the page, still without a number', (select r->>'kind' = 'asked' and r->>'phone' is null from pg_temp.row_of(13) r), pg_temp.row_of(13)::text);
-- undo: a new row, the mark is gone; undo again = nothing to do
select count(*) as before_undo from public.call_outcomes \gset
select public.call_queue_number_right(pg_temp.u(13)) as r \gset
select pg_temp.check('F2 undo: saved as a new row (history kept)', :'r' = 'saved'
  and (select count(*) from public.call_outcomes) = :before_undo + 1 and exists (select 1 from public.call_outcomes where loan_id = pg_temp.l(16) and outcome = 'wrong_number'),
  (select string_agg(outcome || '/' || coalesce(phone, '-'), ', ' order by id) from public.call_outcomes where user_id = pg_temp.u(13)));
select pg_temp.check('F2 undo: the number is back on the row, the Reach block is clear', (pg_temp.row_of(13)->>'phone') = '+639170000013'
  and public.admin_user_reach(pg_temp.u(13))->>'phone_wrong_at' is null);
select pg_temp.check('F2 after undo the chat reply is the usual one', not public.call_number_wrong(pg_temp.u(13)));
select pg_temp.check('F2 undo again: none', public.call_queue_number_right(pg_temp.u(13)) = 'none');
select pg_temp.as_user(13);
select pg_temp.check('J1 after undo: no row', public.reach_state()->>'number_wrong' = 'false');
select pg_temp.as_user(7);
select public.call_queue_mark(pg_temp.l(16), 'wrong_number') as r \gset
select pg_temp.check('F2 marked again (a tap today on his loan is allowed)', :'r' = 'saved' and pg_temp.row_of(13)->>'phone_wrong' = 'true');
-- M1: typing the number that is marked wrong is refused and the mark stays (only a different number ends it)
select pg_temp.as_user(13);
select pg_temp.check('M1 the app is told which number is marked wrong', public.reach_state()->'wrong_phones' = '["+639170000013"]'::jsonb, public.reach_state()::text);
select pg_temp.check('M1 the marked number again (number only): refused', pg_temp.raises(
  'select public.save_reach(''{"number_only": true, "phone": "+63 917 000 0013"}''::jsonb)', '22023'));
select pg_temp.check('M1 the marked number again (whole card): refused', pg_temp.raises(
  'select public.save_reach(''{"prefer": "call", "awake": "day", "phone": "+639170000013"}''::jsonb)', '22023'));
select pg_temp.check('M1 refused: still marked wrong, nothing changed', public.reach_state()->>'number_wrong' = 'true'
  and (select reach->>'phone' = '+639170000013' from public.users where id = pg_temp.u(13)));
-- V3: a whole-card answer with NO number, sent straight to the server while his number is marked wrong (Messenger is
-- a line he has for this check, so the answer is otherwise valid)
create temp table jo_mv as select messenger_verified_at v from public.users where id = pg_temp.u(13);
update public.users set messenger_verified_at = now() where id = pg_temp.u(13);
select pg_temp.check('V3 marked wrong, whole card without a number (direct call): refused', pg_temp.raises(
  'select public.save_reach(''{"prefer": "messenger", "awake": "day", "phone": null}''::jsonb)', '22023')
  and pg_temp.raises('select public.save_reach(''{"prefer": "messenger", "awake": "day"}''::jsonb)', '22023'));
select pg_temp.check('V3 refused: the mark stays, his number and answers are unchanged', public.reach_state()->>'number_wrong' = 'true'
  and (select reach->>'phone' = '+639170000013' and reach->>'prefer' = 'call' from public.users where id = pg_temp.u(13))
  and app_private.call_phone(pg_temp.u(13)) = '+639170000013');
update public.users set messenger_verified_at = (select v from jo_mv) where id = pg_temp.u(13);
-- Jo gives a new number on the reach card: number step only, his other answers and the deal date are kept, the mark ends
select pg_temp.as_user(13);
select public.save_reach('{"number_only": true, "phone": "+63 917 000 0099", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('F2 a new number: saved, prefer/awake/deal date kept', :'r'::boolean
  and (select reach->>'phone' = '+639170000099' and reach->>'prefer' = 'call' and reach->>'awake' = 'day' and reach->>'deal_at' = '2026-12-19T00:00:00Z'
         and not reach ? 'call_promise' from public.users where id = pg_temp.u(13)), (select reach::text from public.users where id = pg_temp.u(13)));
select pg_temp.check('F2 the mark ended by itself; the card does not show again', public.reach_state()->>'show' = 'false'
  and not public.reminder_answer_state() ? 'number_wrong');
select pg_temp.check('J1 a new number saved: the row goes', public.reach_state()->>'number_wrong' = 'false');
select pg_temp.check('F2 number only without a number: refused', pg_temp.raises(
  'select public.save_reach(''{"number_only": true, "phone": null}''::jsonb)', '22023'));
-- M1: Pia signed up with her phone and never answered the reach card; a caller marked that number wrong
insert into public.users (id, username, display_name, market, is_test) values (pg_temp.u(18), 'pia', 'Pia Sy', 'PH', false);
insert into auth.users (id, phone, phone_confirmed_at) values (pg_temp.u(18), '639170000018', now() - interval '30 days');
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, repayment_schedule, is_test)
values (pg_temp.l(53), pg_temp.u(18), 'Lent', 'Unpaid', 30, 0, pg_temp.d(-4), null, false);
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, phone)
values (pg_temp.l(53), pg_temp.u(18), pg_temp.u(7), 'wrong_number', '+639170000018');
select pg_temp.as_user(18);
select pg_temp.check('M1 phone-only: marked wrong, told which number (the app never offers it as "confirmed")',
  public.reach_state() @> '{"number_wrong": true, "wrong_phones": ["+639170000018"], "show": true, "phone": "+639170000018"}'::jsonb,
  public.reach_state()::text);
select pg_temp.check('M1 phone-only: her sign-in number as the new number is refused', pg_temp.raises(
  'select public.save_reach(''{"number_only": true, "phone": "+639170000018", "phone_verified": true}''::jsonb)', '22023'));
select pg_temp.check('M1 phone-only: refused = still marked, nothing stored', public.reach_state()->>'number_wrong' = 'true'
  and (select reach is null and reach_at is null from public.users where id = pg_temp.u(18)));
select public.save_reach('{"number_only": true, "phone": "+639170000098", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('M1 phone-only: a different number is saved (number only, no line or awake time invented)', :'r'::boolean
  and (select reach = '{"phone": "+639170000098", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb
         from public.users where id = pg_temp.u(18)), (select reach::text from public.users where id = pg_temp.u(18)));
select pg_temp.check('M1 phone-only: the mark ended; the number to call is the new one', public.reach_state()->>'number_wrong' = 'false'
  and app_private.call_phone(pg_temp.u(18)) = '+639170000098');
select pg_temp.check('M1 phone-only: her sign-in phone is unchanged, and the card is still hers to answer',
  (select phone = '639170000018' from auth.users where id = pg_temp.u(18))
  and (select reach_at is null from public.users where id = pg_temp.u(18)) and public.reach_state()->>'show' = 'true');
-- the new number is marked wrong too: she can give a third one (number only again, still no line invented)
select pg_temp.as_user(7);
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, phone)
values (pg_temp.l(53), pg_temp.u(18), pg_temp.u(7), 'wrong_number', '+639170000098');
select pg_temp.as_user(18);
select pg_temp.check('M1 phone-only, second number marked wrong too: marked, both numbers refused', public.reach_state() @> '{"number_wrong": true}'::jsonb
  and public.reach_state()->'wrong_phones' @> '["+639170000018", "+639170000098"]'::jsonb, public.reach_state()::text);
update public.users set messenger_verified_at = now() where id = pg_temp.u(18);
select pg_temp.check('V3 phone-only, marked wrong: whole card without a number refused, mark and number kept', pg_temp.raises(
  'select public.save_reach(''{"prefer": "messenger", "awake": "night", "phone": null}''::jsonb)', '22023')
  and public.reach_state()->>'number_wrong' = 'true' and app_private.call_phone(pg_temp.u(18)) = '+639170000098'
  and (select reach->>'phone' = '+639170000098' and reach_at is null from public.users where id = pg_temp.u(18)));
update public.users set messenger_verified_at = null where id = pg_temp.u(18);
select public.save_reach('{"number_only": true, "phone": "+639170000097", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('M1 phone-only: a third number saves (no 22023), still number only', :'r'::boolean
  and (select reach = '{"phone": "+639170000097", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb and reach_at is null
         from public.users where id = pg_temp.u(18)) and public.reach_state()->>'number_wrong' = 'false',
  (select reach::text from public.users where id = pg_temp.u(18)));
select pg_temp.check('M1 phone-only: the whole card later can''t put the marked number back (her sign-in phone)', pg_temp.raises(
  'select public.save_reach(''{"prefer": "call", "awake": "night", "phone": "+639170000018", "phone_verified": true}''::jsonb)', '22023')
  and (select reach->>'phone' = '+639170000097' from public.users where id = pg_temp.u(18)));
select public.save_reach('{"prefer": "call", "awake": "night", "phone": "+639170000097", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('M1 phone-only: the whole card with the new number saves; the card is done', :'r'::boolean
  and public.reach_state()->>'show' = 'false' and public.reach_state()->>'number_wrong' = 'false');
select pg_temp.as_user(4);
select pg_temp.check('M1 number only for someone never marked and never answered: refused', pg_temp.raises(
  'select public.save_reach(''{"number_only": true, "phone": "+639170000097"}''::jsonb)', '22023'));
select pg_temp.as_user(7);
select pg_temp.check('F2 the page has his new number', pg_temp.row_of(13)->>'phone' = '+639170000099' and pg_temp.row_of(13)->>'phone_wrong' = 'false', pg_temp.row_of(13)::text);
select public.call_queue_mark(pg_temp.l(16), 'wrong_number') as r \gset
select pg_temp.as_user(13);
select public.save_reach('{"prefer": "call", "awake": "night", "phone": "+639170000077", "phone_verified": false, "phone_taken": false, "network": null, "call_promise": true}'::jsonb) as r \gset
select pg_temp.check('F2 marked wrong again, then a whole answer from an old screen: only the number changes', :'r'::boolean
  and (select reach->>'phone' = '+639170000077' and reach->>'awake' = 'day' and reach->>'deal_at' = '2026-12-19T00:00:00Z'
         from public.users where id = pg_temp.u(13)), (select reach::text from public.users where id = pg_temp.u(13)));
select pg_temp.as_user(7);
select pg_temp.sw('reach_card', 'off');

-- 15:00 nudge
delete from net.calls;
select coalesce(public.call_queue_nudge(pg_temp.at('14:30')), -1) as r \gset
select pg_temp.check('F6 nudge before 15:00: nothing', :'r' = '-1' and pg_temp.posts() = 0 and (select count(*) from public.call_queue_nudges) = 0);
select count(*) filter (where not (r->>'night')::boolean) as day_rows, count(*) as all_rows
  from jsonb_array_elements(public.call_queue_list()->'rows') r \gset
select pg_temp.check('setup: a night-shift row is on the page', :all_rows > :day_rows, :'all_rows' || ' / ' || :'day_rows');
select public.call_queue_nudge(pg_temp.at('15:00'), true) as r \gset
select pg_temp.check('F6 dry run (a referenceDate): counts, records nothing, posts nothing', :'r'::int = :day_rows and pg_temp.posts() = 0
  and (select count(*) from public.call_queue_nudges) = 0);
select public.call_queue_nudge(pg_temp.at('17:00'), true) as r \gset
select pg_temp.check('F6 night-shift rows count from 17:00', :'r'::int = :all_rows);
update vault.decrypted_secrets set name = 'TELEGRAM_API_TOKEN_gone' where name = 'TELEGRAM_API_TOKEN';
select coalesce(public.call_queue_nudge(pg_temp.at('15:00')), -1) as r \gset
select pg_temp.check('F6 the post failed: null, the day is not recorded', :'r' = '-1' and (select count(*) from public.call_queue_nudges) = 0);
update vault.decrypted_secrets set name = 'TELEGRAM_API_TOKEN' where name = 'TELEGRAM_API_TOKEN_gone';
select public.call_queue_nudge(pg_temp.at('16:00')) as r \gset
select pg_temp.check('F6 the next hour tries again: one line with the callable count and the link, day recorded', :'r'::int = :day_rows and pg_temp.posts() = 1
  and (select body->>'text' = '📞 ' || :day_rows || ' calls not made today: https://moodeng.app/admin/call-today'
         from net.calls where url like 'https://api.telegram.org/%' order by ctid desc limit 1)
  and (select rows = :day_rows from public.call_queue_nudges where day = pg_temp.today()));
select coalesce(public.call_queue_nudge(pg_temp.at('17:00')), -1) as r \gset
select pg_temp.check('F6 again the same day: nothing more', :'r' = '-1' and pg_temp.posts() = 1);
delete from public.call_queue_nudges;
select coalesce(sum((public.call_queue_mark((r->>'loan_id')::uuid, 'no_answer') = 'saved')::int), 0) as tapped
  from jsonb_array_elements(public.call_queue_list()->'rows') r \gset
select public.call_queue_nudge(pg_temp.at('15:00')) as r \gset
select pg_temp.check('F6 every row tried: 0, no line, the day stays open', :'r' = '0' and pg_temp.posts() = 1
  and (select count(*) from public.call_queue_nudges) = 0, pg_temp.names());

-- The deal's 4th line: reach_state is the base definition plus the call_promise line and the one show condition
select pg_temp.check('reach_state = the base definition + the call_promise, number_wrong and wrong_phones lines + the wrong-number show condition, nothing else',
  replace(replace(replace(pg_get_functiondef('public.reach_state()'::regprocedure), E'      ''call_promise'', app_private.call_queue_on(),\n', ''),
    E'      -- Their number to call is marked wrong (reach card on, not Indonesia): the app''s "Add a new number" row.\n'
    || E'      ''number_wrong'', app_private.reach_card_on(u.id) and u.market is distinct from ''ID''\n'
    || E'                      and app_private.call_number_wrong_at(u.id) is not null,\n'
    || E'      -- Their numbers marked wrong: the app refuses them as the new number.\n'
    || E'      ''wrong_phones'', case when app_private.reach_card_on(u.id) and u.market is distinct from ''ID''\n'
    || E'                           then to_jsonb(app_private.call_wrong_phones(u.id)) else ''[]''::jsonb end,\n', ''),
    '(u.reach_at is null or app_private.call_number_wrong_at(u.id) is not null)', 'u.reach_at is null')
    = (select d from public.base_defs where f = 'reach_state'));
select pg_temp.check('silent_late_borrowers = the base definition with only the pause and paid_scammer conditions changed',
  replace(replace(replace(pg_get_functiondef('private.silent_late_borrowers()'::regprocedure),
    E'       and l.on_hold_reason is distinct from ''paid_scammer''\n', ''),
    'and (app_private.call_queue_on() or not exists', 'and not exists'), '''7 days''))', '''7 days'')')
    = (select d from public.base_defs where f = 'silent'));
-- F7: save_reach keeps what the card says it showed, strictly true/false
select pg_temp.sw('reach_card', 'on');
select pg_temp.as_user(4);
select public.save_reach('{"prefer": "messenger", "awake": "day", "phone": null, "phone_verified": false, "phone_taken": false, "network": null, "call_promise": true}'::jsonb) as r \gset
select pg_temp.check('F7 shown: stored true', :'r'::boolean and (select reach->'call_promise' = 'true'::jsonb from public.users where id = pg_temp.u(4)));
select pg_temp.as_user(9);
select public.save_reach('{"prefer": "messenger", "awake": "night", "phone": null, "phone_verified": false, "phone_taken": false, "network": null, "call_promise": false}'::jsonb) as r \gset
select pg_temp.check('F7 not shown: stored false (even with call_queue on)', :'r'::boolean and (select reach->'call_promise' = 'false'::jsonb from public.users where id = pg_temp.u(9)));
select pg_temp.as_user(1);
select public.save_reach('{"prefer": "messenger", "awake": "night", "phone": null, "phone_verified": false, "phone_taken": false, "network": null, "call_promise": "yes"}'::jsonb) as r \gset
select pg_temp.check('F7 anything else: stored false', :'r'::boolean and (select reach->'call_promise' = 'false'::jsonb from public.users where id = pg_temp.u(1)));
select pg_temp.as_user(8);
select public.save_reach('{"prefer": "call", "awake": "day", "phone": "+639170000088", "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('F7 no key: stored false', :'r'::boolean and (select reach->'call_promise' = 'false'::jsonb from public.users where id = pg_temp.u(8)));
select pg_temp.sw('reach_card', 'off');

-- Test mode for the card: a test account on any open loan; nobody else
select pg_temp.sw('reminder_answers', 'test');
select pg_temp.as_user(3);
select pg_temp.check('test mode, test account: on, any day', public.reminder_answer_state()->>'any_day' = 'true' and public.reminder_answer_state()->>'on' = 'true', public.reminder_answer_state()::text);
select public.answer_reminder(pg_temp.l(40), 'more_days', 5, 'pay_late') as r \gset
select pg_temp.check('test mode, test account: a loan due in 10 days takes an answer', :'r' = 'saved');
select pg_temp.as_user(1);
select pg_temp.check('test mode, normal account: off, no any_day', public.reminder_answer_state()->>'on' = 'false' and not public.reminder_answer_state() ? 'any_day', public.reminder_answer_state()::text);
select pg_temp.check('test mode, normal account: a loan due in 10 days is refused', public.answer_reminder(pg_temp.l(2), 'call') = 'off');
select pg_temp.sw('reminder_answers', 'on');
select pg_temp.check('on, normal account: on, still the 3-day window, no any_day', public.reminder_answer_state()->>'on' = 'true'
  and public.answer_reminder(pg_temp.l(2), 'call') = 'closed' and not public.reminder_answer_state() ? 'any_day');
select pg_temp.as_user(3);
select pg_temp.check('on (not test): a test account gets the 3-day window too', not public.reminder_answer_state() ? 'any_day'
  and public.answer_reminder(pg_temp.l(40), 'call') = 'closed');
select pg_temp.as_user(2);
select pg_temp.check('another market: off', public.reminder_answer_state()->>'on' = 'false');
select pg_temp.sw('reminder_answers', 'off');
select pg_temp.as_user(13);
select pg_temp.check('switch off: the state is exactly off, no extra keys', public.reminder_answer_state() - 'phone' - 'open' = '{"on": false}'::jsonb, public.reminder_answer_state()::text);
select pg_temp.sw('reminder_answers', 'on');
select pg_temp.check('the card''s state reads the switch once (no reminder_answers_on call)',
  pg_get_functiondef('public.reminder_answer_state()'::regprocedure) not like '%reminder_answers_on%'
  and pg_get_functiondef('public.reminder_answer_state()'::regprocedure) not like '%reminder_answers_any_day%');

-- Rights
select pg_temp.check('the taps table is team only', not has_table_privilege('authenticated', 'public.call_outcomes', 'select')
  and not has_table_privilege('anon', 'public.call_outcomes', 'select') and not has_table_privilege('authenticated', 'public.call_outcomes', 'insert')
  and not has_table_privilege('authenticated', 'public.call_outcomes', 'delete')
  and (select relrowsecurity from pg_class where oid = 'public.call_outcomes'::regclass)
  and not exists (select 1 from pg_policies where tablename = 'call_outcomes'));
select pg_temp.check('the page RPCs: signed in only (each checks who you are)', has_function_privilege('authenticated', 'public.call_queue_list()', 'execute')
  and not has_function_privilege('anon', 'public.call_queue_list()', 'execute')
  and not has_function_privilege('anon', 'public.call_queue_mark(uuid, text, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.call_queue_number_right(uuid)', 'execute'));
select pg_temp.check('count and nudge: service role only', not has_function_privilege('authenticated', 'public.call_queue_count()', 'execute')
  and not has_function_privilege('authenticated', 'public.call_queue_nudge(timestamptz, boolean)', 'execute')
  and has_function_privilege('service_role', 'public.call_queue_nudge(timestamptz, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.call_number_wrong(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.call_number_wrong(uuid)', 'execute'));
select pg_temp.check('helpers are not callable from outside', not has_function_privilege('authenticated', 'private.call_queue_rows()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.call_page_allowed()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.call_number_wrong_at(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.call_queue_post(text)', 'execute'));
select pg_temp.check('no loan''s due date moved (Ana was reached with a promise; her loan is due as before)',
  (select due_date from public.loans where id = pg_temp.l(1)) = pg_temp.d(2)
  and (select due_date from public.loans where id = pg_temp.l(5)) = pg_temp.d(-5));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

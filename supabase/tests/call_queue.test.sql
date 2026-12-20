-- Tests for 20261220140000_call_queue.sql (the "Call today" page). Run with supabase/tests/call_queue.sh, which builds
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
create or replace function pg_temp.names() returns text language sql as $$
  select coalesce(string_agg((r->>'kind') || ':' || (r->>'name'), ',' order by n), '')
    from jsonb_array_elements(public.call_queue_list()->'rows') with ordinality x(r, n) $$;
create or replace function pg_temp.row_of(p_user int) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.call_queue_list()->'rows') r where r->>'user_id' = pg_temp.u(p_user)::text $$;
create or replace function pg_temp.refused(p_loan uuid, p_outcome text, p_on date, p_code text) returns boolean language plpgsql as $$
begin perform public.call_queue_mark(p_loan, p_outcome, p_on, null); return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.posts() returns bigint language sql as $$ select count(*) from net.calls where url like 'https://api.telegram.org/%' $$;
insert into vault.decrypted_secrets values ('TELEGRAM_API_TOKEN', 'not-a-real-token');
select pg_temp.sw('loans_due_chat_id', '-100');
select pg_temp.sw('reminder_answers', 'on');
-- A test account's own loan, due in 10 days (out of the card's 3-day window)
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, is_test)
values (pg_temp.l(40), pg_temp.u(3), 'Lent', 'Unpaid', 30, 0, (((now() at time zone 'Asia/Manila')::date + 10)::timestamp at time zone 'UTC'), false);
-- Dan was reached on an earlier call and promised yesterday; he has not paid
insert into public.call_outcomes (loan_id, user_id, called_by, outcome, promised_on, note, created_at)
values (pg_temp.l(9), pg_temp.u(6), pg_temp.u(7), 'reached', pg_temp.today() - 1, 'payday was late', now() - interval '3 days');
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
select pg_temp.check('off: a tap saves nothing', public.call_queue_mark(pg_temp.l(5), 'no_answer') = 'off'
  and (select count(*) from public.call_outcomes) = 1);
select pg_temp.check('off: no morning count, no nudge', public.call_queue_count() is null
  and public.call_queue_nudge(((pg_temp.today() + time '15:30') at time zone 'Asia/Manila')) is null and pg_temp.posts() = 0);
select pg_temp.check('off: the deal has 3 lines (no call promise)', (select public.reach_state() from (select pg_temp.as_user(4)) s)->>'call_promise' = 'false');
select pg_temp.as_user(7);
select public.call_today_mark(array[pg_temp.l(5)]) as r \gset
select pg_temp.check('off: the morning list keeps its 7-day pause', not exists (select 1 from public.call_today_list() j where j->>'loan_id' = pg_temp.l(5)::text));

-- ── Who may use it ──
select pg_temp.sw('call_queue', 'on');
select pg_temp.as_user(1);
select pg_temp.check('a borrower is not allowed: nothing listed', public.call_queue_list() = '{"allowed": false, "on": false, "rows": []}'::jsonb);
select pg_temp.check('a borrower cannot tap', pg_temp.refused(pg_temp.l(5), 'no_answer', null, '42501'));
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: not allowed', public.call_queue_list()->>'allowed' = 'false');

-- ── On ──
select pg_temp.as_user(7);
select pg_temp.check('on: asked for a call, then promised, then late and silent (most days late first)',
  pg_temp.names() = 'asked:Ana R.,promised:Dan C.,silent:Ben,silent:Jo L.', pg_temp.names());
select pg_temp.check('on: the morning pause is skipped (Ben was listed this morning, he is still here)',
  pg_temp.row_of(5) is not null and exists (select 1 from public.call_today_list() j where j->>'loan_id' = pg_temp.l(5)::text));
select pg_temp.check('Ana''s row: night shift, her reach phone, 2 days before the due day, not tried',
  (select r->>'night' = 'true' and r->>'phone' = '+639170000011' and (r->>'days_late')::int = -2 and (r->>'tried')::int = 0
          and (r->>'owed')::numeric = 60 and r->>'prefer' = 'whatsapp' from pg_temp.row_of(1) r), pg_temp.row_of(1)::text);
select pg_temp.check('Dan''s row: promised yesterday, tried once',
  (select r->>'promised_on' = (pg_temp.today() - 1)::text and (r->>'tried')::int = 1 from pg_temp.row_of(6) r), pg_temp.row_of(6)::text);
select pg_temp.check('Ben''s row: 5 days late, owes 30, WhatsApp number, day shift',
  (select (r->>'days_late')::int = 5 and (r->>'owed')::numeric = 30 and r->>'phone' = '+639170000055' and r->>'night' = 'false'
     from pg_temp.row_of(5) r), pg_temp.row_of(5)::text);
select pg_temp.check('morning count = the page', public.call_queue_count() = 4);
select pg_temp.check('the deal has 4 lines while on', (select public.reach_state() from (select pg_temp.as_user(4)) s)->>'call_promise' = 'true');
select pg_temp.as_user(7);

-- Bad taps
select pg_temp.check('reached needs a day', pg_temp.refused(pg_temp.l(1), 'reached', null, '22023'));
select pg_temp.check('reached: not a past day', pg_temp.refused(pg_temp.l(1), 'reached', pg_temp.today() - 1, '22023'));
select pg_temp.check('reached: not more than 60 days ahead', pg_temp.refused(pg_temp.l(1), 'reached', pg_temp.today() + 61, '22023'));
select pg_temp.check('no answer takes no day', pg_temp.refused(pg_temp.l(5), 'no_answer', pg_temp.today(), '22023'));
select pg_temp.check('an unknown tap', pg_temp.refused(pg_temp.l(5), 'busy', null, '22023'));
select pg_temp.check('a paid loan: closed, nothing saved', public.call_queue_mark(pg_temp.l(3), 'no_answer') = 'closed'
  and (select count(*) from public.call_outcomes) = 1);

-- No answer: gone for today, back tomorrow with "tried 1"
select public.call_queue_mark(pg_temp.l(5), 'no_answer') as r \gset
select pg_temp.check('no answer: saved, Ben leaves for today', :'r' = 'saved' and pg_temp.row_of(5) is null, pg_temp.names());
update public.call_outcomes set created_at = now() - interval '1 day' where loan_id = pg_temp.l(5);
select pg_temp.check('no answer yesterday: Ben is back, tried 1', (pg_temp.row_of(5)->>'tried')::int = 1, pg_temp.row_of(5)::text);
select pg_temp.check('who tapped is kept', (select called_by = pg_temp.u(7) and user_id = pg_temp.u(5) from public.call_outcomes where loan_id = pg_temp.l(5)));

-- Reached: a day + note; Ana's "Call me" is closed; she leaves until that day has passed unpaid
select public.call_queue_mark(pg_temp.l(1), 'reached', pg_temp.today() + 3, '  will pay after payday  ') as r \gset
select pg_temp.check('reached: saved with the day and the note (trimmed)', :'r' = 'saved'
  and (select promised_on = pg_temp.today() + 3 and note = 'will pay after payday' from public.call_outcomes where loan_id = pg_temp.l(1)));
select pg_temp.check('reached: her open "Call me" is closed by the page', (select handled_at is not null and handled_by = 'call page'
  from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'call'));
select pg_temp.check('reached: Ana leaves the page', pg_temp.row_of(1) is null, pg_temp.names());
update public.call_outcomes set promised_on = pg_temp.today() - 1, created_at = now() - interval '4 days' where loan_id = pg_temp.l(1);
select pg_temp.check('the promised day passed unpaid: Ana is back as "promised"', pg_temp.row_of(1)->>'kind' = 'promised'
  and pg_temp.row_of(1)->>'promised_on' = (pg_temp.today() - 1)::text, pg_temp.row_of(1)::text);
-- Ben reached, promised in 2 days: the silent rule would list him, the promise keeps him off
select public.call_queue_mark(pg_temp.l(5), 'reached', pg_temp.today() + 2) as r \gset
select pg_temp.check('a promise not yet due keeps a silent borrower off', pg_temp.row_of(5) is null, pg_temp.names());

-- Wrong number: gone, Reach says so, one line to the team chat
select pg_temp.posts() as before \gset
select public.call_queue_mark(pg_temp.l(16), 'wrong_number') as r \gset
select pg_temp.check('wrong number: Jo leaves the page', :'r' = 'saved' and pg_temp.row_of(13) is null, pg_temp.names());
select pg_temp.check('wrong number: the Reach block has it', (public.admin_user_reach(pg_temp.u(13))->>'phone_wrong_at')::timestamptz > now() - interval '1 minute',
  public.admin_user_reach(pg_temp.u(13))::text);
select pg_temp.check('wrong number: exactly one line to the team chat, first name + initial, ask on Messenger',
  pg_temp.posts() = :before + 1 and (select body->>'chat_id' = '-100' and body->>'text' like '☎️ Wrong number: Jo L.. Ask for a new number on Messenger: https://moodeng.app/admin/user/%'
     from net.calls where url like 'https://api.telegram.org/%' order by ctid desc limit 1),
  (select string_agg(body::text, ' | ') from net.calls where url like 'https://api.telegram.org/%'));
select pg_temp.check('a number never marked wrong: null', public.admin_user_reach(pg_temp.u(5))->>'phone_wrong_at' is null
  and public.admin_user_reach(pg_temp.u(5)) ? 'phone_wrong_at');

-- 15:00 nudge
select coalesce(public.call_queue_nudge(((pg_temp.today() + time '14:30') at time zone 'Asia/Manila')), -1) as r \gset
select pg_temp.check('nudge before 15:00: nothing', :'r' = '-1' and pg_temp.posts() = :before + 1 and (select count(*) from public.call_queue_nudges) = 0);
select public.call_queue_nudge(((pg_temp.today() + time '15:00') at time zone 'Asia/Manila')) as r \gset
select pg_temp.check('nudge at 15:00: one line with the count and the link', :'r' = '2' and pg_temp.posts() = :before + 2
  and (select body->>'text' = '📞 2 calls not made today: https://moodeng.app/admin/call-today'
         from net.calls where url like 'https://api.telegram.org/%' order by ctid desc limit 1), pg_temp.names());
select coalesce(public.call_queue_nudge(((pg_temp.today() + time '16:00') at time zone 'Asia/Manila')), -1) as r \gset
select pg_temp.check('nudge again the same day: nothing more', :'r' = '-1' and pg_temp.posts() = :before + 2);
delete from public.call_queue_nudges;
update public.call_outcomes set created_at = now() where loan_id in (pg_temp.l(1), pg_temp.l(9));
select public.call_queue_mark(pg_temp.l(1), 'no_answer') as a, public.call_queue_mark(pg_temp.l(9), 'no_answer') as b \gset
select public.call_queue_nudge(((pg_temp.today() + time '15:00') at time zone 'Asia/Manila')) as r \gset
select pg_temp.check('nudge with every row tried: counted, no line', :'r' = '0' and pg_temp.posts() = :before + 2, pg_temp.names());

-- The deal's 4th line: reach_state is the base definition plus one line; save_reach keeps what was shown
select pg_temp.check('reach_state = the base definition + the call_promise line, nothing else',
  replace(pg_get_functiondef('public.reach_state()'::regprocedure), E'      ''call_promise'', app_private.call_queue_on(),\n', '')
    = (select d from public.base_defs where f = 'reach_state'));
select pg_temp.check('silent_late_borrowers = the base definition with only the pause condition changed',
  replace(replace(pg_get_functiondef('private.silent_late_borrowers()'::regprocedure),
    'and (app_private.call_queue_on() or not exists', 'and not exists'), '''7 days''))', '''7 days'')')
    = (select d from public.base_defs where f = 'silent'));
select pg_temp.sw('reach_card', 'on');
select pg_temp.as_user(4);
select public.save_reach('{"prefer": "messenger", "awake": "day", "phone": null, "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('saved while on: the answer says the 4th line was shown', :'r'::boolean
  and (select reach->>'call_promise' = 'true' from public.users where id = pg_temp.u(4)));
select pg_temp.sw('call_queue', 'off');
select pg_temp.as_user(9);
select public.save_reach('{"prefer": "messenger", "awake": "night", "phone": null, "phone_verified": false, "phone_taken": false, "network": null}'::jsonb) as r \gset
select pg_temp.check('saved while off: the answer says it was not', :'r'::boolean
  and (select reach->>'call_promise' = 'false' from public.users where id = pg_temp.u(9)));
select pg_temp.sw('call_queue', 'on');

-- Test mode for the card: a test account on any open loan; nobody else
select pg_temp.sw('reminder_answers', 'test');
select pg_temp.as_user(3);
select pg_temp.check('test mode, test account: the state says any day', public.reminder_answer_state()->>'any_day' = 'true', public.reminder_answer_state()::text);
select public.answer_reminder(pg_temp.l(40), 'more_days', 5, 'pay_late') as r \gset
select pg_temp.check('test mode, test account: a loan due in 10 days takes an answer', :'r' = 'saved');
select pg_temp.as_user(1);
select pg_temp.check('test mode, normal account: off, no any_day', public.reminder_answer_state() = '{"on": false, "phone": "+639170000011", "open": []}'::jsonb
  or (public.reminder_answer_state()->>'on' = 'false' and not public.reminder_answer_state() ? 'any_day'), public.reminder_answer_state()::text);
select pg_temp.check('test mode, normal account: a loan due in 10 days is refused', public.answer_reminder(pg_temp.l(2), 'call') = 'off');
select pg_temp.sw('reminder_answers', 'on');
select pg_temp.check('on, normal account: still the 3-day window, no any_day', public.answer_reminder(pg_temp.l(2), 'call') = 'closed'
  and not public.reminder_answer_state() ? 'any_day');
select pg_temp.as_user(3);
select pg_temp.check('on (not test): a test account gets the 3-day window too', not public.reminder_answer_state() ? 'any_day'
  and public.answer_reminder(pg_temp.l(40), 'call') = 'closed');

-- Rights
select pg_temp.check('the taps table is team only', not has_table_privilege('authenticated', 'public.call_outcomes', 'select')
  and not has_table_privilege('anon', 'public.call_outcomes', 'select') and not has_table_privilege('authenticated', 'public.call_outcomes', 'insert')
  and (select relrowsecurity from pg_class where oid = 'public.call_outcomes'::regclass)
  and not exists (select 1 from pg_policies where tablename = 'call_outcomes'));
select pg_temp.check('the page RPCs: signed in only (each checks who you are)', has_function_privilege('authenticated', 'public.call_queue_list()', 'execute')
  and not has_function_privilege('anon', 'public.call_queue_list()', 'execute')
  and not has_function_privilege('anon', 'public.call_queue_mark(uuid, text, date, text)', 'execute'));
select pg_temp.check('count and nudge: service role only', not has_function_privilege('authenticated', 'public.call_queue_count()', 'execute')
  and not has_function_privilege('authenticated', 'public.call_queue_nudge(timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.call_queue_nudge(timestamptz)', 'execute'));
select pg_temp.check('helpers are not callable from outside', not has_function_privilege('authenticated', 'private.call_queue_rows()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.call_page_allowed()', 'execute')
  and not has_function_privilege('authenticated', 'private.call_queue_post(text)', 'execute'));
select pg_temp.check('no loan''s due date moved (Ana was reached with a promise; her loan is due as before)',
  (select due_date from public.loans where id = pg_temp.l(1)) = (((pg_temp.today() + 2)::timestamp at time zone 'UTC'))
  and (select due_date from public.loans where id = pg_temp.l(5)) = (((pg_temp.today() - 5)::timestamp at time zone 'UTC')));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

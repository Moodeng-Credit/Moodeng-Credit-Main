-- Tests for 20261220130000_reminder_answers.sql (reminders people can answer). Run on a throwaway local Postgres with
-- supabase/tests/reminder_answers.sh:
--   1. this file (stand-ins, the \else block)
--   2. 20261220110000_reach_card.sql (this migration builds on it), then 20261220130000_reminder_answers.sql TWICE
--   3. this file with -v run_tests=1. Expected last line "N/N passed".
-- Made-up people and numbers only. Dates are relative to today in Manila.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.refused(p_loan uuid, p_answer text, p_days int, p_reason text, p_code text) returns boolean language plpgsql as $$
begin perform public.answer_reminder(p_loan, p_answer, p_days, p_reason); return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.rows(n int) returns bigint language sql as $$ select count(*) from public.reminder_answers where user_id = pg_temp.u(n) $$;

-- Switch off: nothing shows, nothing is saved, no card is posted
select pg_temp.as_user(1);
select pg_temp.check('switch missing: off', public.reminder_answer_state()->>'on' = 'false', public.reminder_answer_state()::text);
select pg_temp.check('switch missing: not saved', public.answer_reminder(pg_temp.l(1), 'call') = 'off' and pg_temp.rows(1) = 0);
select pg_temp.sw('reminder_answers', 'test');
select pg_temp.check('test: a normal account is off', public.answer_reminder(pg_temp.l(1), 'call') = 'off' and pg_temp.rows(1) = 0);
select pg_temp.as_user(3);
select pg_temp.check('test: a test account is on', public.reminder_answer_state()->>'on' = 'true');
select pg_temp.sw('reminder_answers', 'garbage');
select pg_temp.check('anything unexpected = off', public.reminder_answer_state()->>'on' = 'false');
select pg_temp.sw('reminder_answers', 'on');
select pg_temp.as_user(2);
select pg_temp.check('Indonesia: off', public.reminder_answer_state()->>'on' = 'false' and public.answer_reminder(pg_temp.l(20), 'call') = 'off');
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: off', public.reminder_answer_state()->>'on' = 'false');
select pg_temp.check('signed out: cannot save', pg_temp.refused(pg_temp.l(1), 'call', null, null, '42501'));

-- The phone "Call me" confirms: the reach card's, else their WhatsApp number
select pg_temp.as_user(1);
select pg_temp.check('state: reach phone first', public.reminder_answer_state() = '{"on": true, "phone": "+639170000011", "open": []}'::jsonb, public.reminder_answer_state()::text);
select pg_temp.as_user(4);
select pg_temp.check('state: else the WhatsApp number', public.reminder_answer_state()->>'phone' = '+639170000004', public.reminder_answer_state()::text);

-- What is refused
select pg_temp.as_user(1);
select pg_temp.check('refused: ' || a || coalesce(' ' || d, '') || coalesce(' ' || r, ''), pg_temp.refused(pg_temp.l(1), a, d, r, '22023')) from (values
  ('will_pay', null::int, null::text), ('pay', null, null), ('more_days', null, 'pay_late'), ('more_days', 3, 'pay_late'),
  ('more_days', 5, null), ('more_days', 5, 'sick'), (null, null, null)) t(a, d, r);
select pg_temp.check('refused: someone else''s loan', pg_temp.refused(pg_temp.l(4), 'call', null, null, '42501'));
select pg_temp.check('a loan due in 10 days is not in the window', public.answer_reminder(pg_temp.l(2), 'call') = 'closed');
select pg_temp.check('a paid loan is not in the window', public.answer_reminder(pg_temp.l(3), 'call') = 'closed');
select pg_temp.check('nothing saved by a refusal', pg_temp.rows(1) = 0);

-- Saved
delete from net.calls;
select pg_temp.check('more days: saved', public.answer_reminder(pg_temp.l(1), 'more_days', 5, 'pay_late') = 'saved');
select pg_temp.check('saved as asked, from the app', (select days = 5 and reason = 'pay_late' and source = 'app' and handled_at is null
  from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days'));
select pg_temp.check('the team card was asked for once, with the answer id',
  (select count(*) = 1 and bool_and(body->>'action' = 'reminder_answer' and url like '%/functions/v1/loan-request-telegram-notification') from net.calls)
  and (select body->>'answerId' from net.calls limit 1) = (select id::text from public.reminder_answers where loan_id = pg_temp.l(1)), (select string_agg(body::text, ' ') from net.calls));
select pg_temp.check('same again: already, nothing new', public.answer_reminder(pg_temp.l(1), 'more_days', 7, 'emergency') = 'already' and pg_temp.rows(1) = 1);
select pg_temp.check('state shows the open answer', public.reminder_answer_state()->'open'->0->>'answer' = 'more_days'
  and (public.reminder_answer_state()->'open'->0->>'days')::int = 5, public.reminder_answer_state()::text);
select public.answer_reminder(pg_temp.l(1), 'call') as r \gset
select pg_temp.check('call: saved too, a second card', :'r' = 'saved' and (select count(*) from net.calls) = 2);
-- A two-payment loan: the next unpaid part is due in 20 days, so it is out of the window
select pg_temp.check('two-payment loan: next unpaid part decides', app_private.loan_next_due_on(pg_temp.l(6)) = (now() at time zone 'Asia/Manila')::date + 20
  and public.answer_reminder(pg_temp.l(6), 'call') = 'closed');
-- A late loan is in the window
select pg_temp.check('late loan: saved', public.answer_reminder(pg_temp.l(7), 'call') = 'saved');
-- Rate limit: 3 in 24 h
select pg_temp.check('a 4th answer in a day: limit', public.answer_reminder(pg_temp.l(7), 'more_days', 2, 'other') = 'limit' and pg_temp.rows(1) = 3);

-- Team card facts + Done
select pg_temp.check('card facts: name with last initial, owed, due day, night shift, phone, repaid before',
  (select c->>'name' = 'Ana R.' and (c->>'owed')::numeric = 60 and (c->>'due_on')::date = (now() at time zone 'Asia/Manila')::date + 2
     and c->>'awake' = 'night' and c->>'phone' = '+639170000011' and (c->>'repaid_before')::int = 2 and c->>'answer' = 'more_days'
     from (select public.reminder_answer_card(id) c from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days') x),
  (select public.reminder_answer_card(id)::text from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days'));
select public.reminder_answer_done(id, '@ops') as d1 from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days' \gset
select public.reminder_answer_done(id, '@other') as d2 from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days' \gset
select pg_temp.check('done: only the first tap closes it', :'d1'::boolean and not :'d2'::boolean
  and (select handled_by = '@ops' and handled_at is not null from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days'));
select pg_temp.check('done: the card leaves the borrower''s state', not exists (
  select 1 from jsonb_array_elements(public.reminder_answer_state()->'open') e where e->>'answer' = 'more_days'));

-- From the chat (service role)
select public.answer_reminder_from_chat(pg_temp.u(4), 'will_pay', 'messenger') as r \gset
select pg_temp.check('chat: will_pay on the loan due soonest, no team card',
  (:'r'::jsonb)->>'status' = 'saved' and (:'r'::jsonb)->>'loan_id' = pg_temp.l(4)::text and (select count(*) from net.calls) = 3, :'r');
select pg_temp.check('chat: will_pay is never in the app state', (select public.reminder_answer_state() from (select pg_temp.as_user(4)) s)->'open' = '[]'::jsonb);
select public.answer_reminder_from_chat(pg_temp.u(4), 'more_days', 'messenger')->>'status' as r \gset
select pg_temp.check('chat: more days posts the card', :'r' = 'saved' and (select count(*) from net.calls) = 4);
select pg_temp.check('chat: nobody with a loan in the window = closed', public.answer_reminder_from_chat(pg_temp.u(7), 'call', 'messenger')->>'status' = 'closed');
select pg_temp.check('chat: Indonesia = off', public.answer_reminder_from_chat(pg_temp.u(2), 'call', 'messenger')->>'status' = 'off');
do $$ begin perform public.answer_reminder_from_chat(pg_temp.u(4), 'pay', 'messenger'); perform pg_temp.check('chat: a bad answer is refused', false);
exception when sqlstate '22023' then perform pg_temp.check('chat: a bad answer is refused', true); end $$;

-- A broken team card never blocks the save
alter table vault.decrypted_secrets rename to decrypted_secrets_gone;
select pg_temp.as_user(3);
select pg_temp.check('the save goes on when the card cannot be posted', public.answer_reminder(pg_temp.l(30), 'call') = 'saved');
alter table vault.decrypted_secrets_gone rename to decrypted_secrets;

-- Night shift: the Messenger reminder candidate waits until 17:00 Manila
select pg_temp.check('night shift: held before 17:00 Manila, there from 17:00',
  case when extract(hour from now() at time zone 'Asia/Manila') < 17
       then not exists (select 1 from private.messenger_reminder_candidates() c where c.user_id = pg_temp.u(1))
       else exists (select 1 from private.messenger_reminder_candidates() c where c.user_id = pg_temp.u(1)) end,
  (select string_agg(c.user_id::text || ':' || c.kind, ' ') from private.messenger_reminder_candidates() c));
select pg_temp.check('day people are never held', exists (select 1 from private.messenger_reminder_candidates() c where c.user_id = pg_temp.u(4) and c.kind = 'due_today'));
select pg_temp.sw('reminder_answers', 'off');
select pg_temp.check('switch off: night shift is not held', exists (select 1 from private.messenger_reminder_candidates() c where c.user_id = pg_temp.u(1) and c.kind = 'due_2d'));
select pg_temp.sw('reminder_answers', 'on');

-- WhatsApp log
select pg_temp.check('log off: nothing written', not public.log_whatsapp_contact('wa-c4', null, 'in', 'text') and (select count(*) from public.whatsapp_contact_events) = 0);
select pg_temp.sw('whatsapp_reply_log', 'on');
select public.log_whatsapp_contact('wa-c4', null, 'in', 'text', now() - interval '9 days') as r \gset
select pg_temp.check('log on: by contact id', :'r'::boolean and (select user_id = pg_temp.u(4) and kind = 'text' from public.whatsapp_contact_events order by id desc limit 1));
select public.log_whatsapp_contact(null, '639170000004', 'in', 'sticker') as r \gset
select pg_temp.check('log on: by number (Meta wa_id), odd kinds = other', :'r'::boolean
  and (select user_id = pg_temp.u(4) and contact_id = 'wa:639170000004' and kind = 'other' from public.whatsapp_contact_events order by id desc limit 1));
select public.log_whatsapp_contact('wa-zz', null, 'in', 'image') as r \gset
select pg_temp.check('log: someone unknown is kept without a person', :'r'::boolean and (select user_id is null from public.whatsapp_contact_events order by id desc limit 1));
select pg_temp.check('log: a bad direction is not written', not public.log_whatsapp_contact('wa-c4', null, 'sideways', 'text'));
select public.log_whatsapp_contact('wa-c4', null, 'out', 'template', now() + interval '2 days') as r \gset
select pg_temp.check('log: a time in the future is cut to now', :'r'::boolean and (select occurred_at <= now() and direction = 'out' from public.whatsapp_contact_events order by id desc limit 1));
select pg_temp.as_user(7);
select pg_temp.check('admin Reach block: the whatsapp_last_in key is there (null when nothing came in)',
  public.admin_user_reach(pg_temp.u(1)) ? 'whatsapp_last_in' and public.admin_user_reach(pg_temp.u(1))->>'whatsapp_last_in' is null,
  public.admin_user_reach(pg_temp.u(1))::text);
select pg_temp.check('admin Reach block: last WhatsApp in', (public.admin_user_reach(pg_temp.u(4))->>'whatsapp_last_in')::timestamptz > now() - interval '1 minute',
  public.admin_user_reach(pg_temp.u(4))::text);

-- The call list
create or replace function pg_temp.listed() returns text language sql as $$
  select coalesce(string_agg(j->>'name', ',' order by j->>'name'), '') from public.call_today_list() j $$;
select pg_temp.check('call list: 3+ days late with no reply on any line we see; Messenger by id, email, Telegram count; Indonesia never',
  pg_temp.listed() = 'Ben,Jo L.', pg_temp.listed());
select pg_temp.check('call list: Ben''s row (phone, night, owed, days late)',
  (select bool_and((j->>'days_late')::int = 5 and j->>'phone' = '+639170000055' and (j->>'night')::boolean = false and (j->>'owed')::numeric = 30)
     from public.call_today_list() j where j->>'loan_id' = pg_temp.l(5)::text));
select pg_temp.check('WhatsApp log switched on just now: their WhatsApp silence was not checked',
  (select bool_and((j->>'whatsapp_checked')::boolean = false) from public.call_today_list() j));
update public.telegram_bot_settings set updated_at = now() - interval '30 days' where key = 'whatsapp_reply_log';
select pg_temp.check('WhatsApp log on for 30 days: checked', (select bool_and((j->>'whatsapp_checked')::boolean) from public.call_today_list() j),
  (select string_agg(j::text, ' ') from public.call_today_list() j));
select pg_temp.sw('whatsapp_reply_log', 'off');
select pg_temp.check('turning the log off: not checked', (select bool_and(not (j->>'whatsapp_checked')::boolean) from public.call_today_list() j));
select pg_temp.sw('whatsapp_reply_log', 'on');
select pg_temp.check('switching the log stamps when: on again now = not checked',
  (select updated_at > now() - interval '1 minute' from public.telegram_bot_settings where key = 'whatsapp_reply_log')
  and (select bool_and(not (j->>'whatsapp_checked')::boolean) from public.call_today_list() j));
select public.log_whatsapp_contact('wa-c13', null, 'in', 'text', now() - interval '1 day') as r \gset
select pg_temp.check('a WhatsApp reply after the due day takes them off', :'r'::boolean and pg_temp.listed() = 'Ben', pg_temp.listed());
select public.call_today_mark(array[pg_temp.l(5)]) as r \gset
select pg_temp.check('marked: not listed this week', :'r'::int = 1 and pg_temp.listed() = '');
select pg_temp.check('mark twice keeps one row', public.call_today_mark(array[pg_temp.l(5)]) = 1
  and (select count(*) from public.call_today_listed where loan_id = pg_temp.l(5)) = 1);
update public.call_today_listed set listed_at = now() - interval '6 days' where loan_id = pg_temp.l(5);
select pg_temp.check('listed 6 days ago: still not again', pg_temp.listed() = '');
update public.call_today_listed set listed_at = now() - interval '8 days' where loan_id = pg_temp.l(5);
select pg_temp.check('listed 8 days ago, still late and silent: listed again', pg_temp.listed() = 'Ben');
select pg_temp.sw('reminder_answers', 'off');
select pg_temp.check('switch off: empty list', pg_temp.listed() = '');
select pg_temp.sw('reminder_answers', 'on');

-- Rights
select pg_temp.check('borrowers cannot read the answers table', not has_table_privilege('authenticated', 'public.reminder_answers', 'select')
  and not has_table_privilege('anon', 'public.reminder_answers', 'select') and not has_table_privilege('authenticated', 'public.whatsapp_contact_events', 'select'));
select pg_temp.check('visitors cannot call the card', not has_function_privilege('anon', 'public.answer_reminder(uuid, text, int, text)', 'execute')
  and not has_function_privilege('anon', 'public.reminder_answer_state()', 'execute')
  and has_function_privilege('authenticated', 'public.answer_reminder(uuid, text, int, text)', 'execute'));
select pg_temp.check('service-only calls', not has_function_privilege('authenticated', 'public.answer_reminder_from_chat(uuid, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.reminder_answer_card(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.reminder_answer_done(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.log_whatsapp_contact(text, text, text, text, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.call_today_list()', 'execute')
  and has_function_privilege('service_role', 'public.call_today_mark(uuid[])', 'execute'));
select pg_temp.check('helpers are not callable from outside', not has_function_privilege('authenticated', 'app_private.reminder_answers_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.record_reminder_answer(uuid, uuid, text, int, text, text)', 'execute'));

-- Evening check (21:15 Manila) for night-shift Messenger reminders. The candidates are stubbed here so the test does not
-- depend on the hour it runs at; the 17:00 hold itself is tested above with the real function.
create table public.stub_candidates (loan_id uuid, user_id uuid, due_on date, kind text, contact_id text, first_name text,
  facebook_name text, username text, amount_text text, due_text text);
create or replace function private.messenger_reminder_candidates()
returns table(loan_id uuid, user_id uuid, due_on date, kind text, contact_id text, first_name text, facebook_name text, username text, amount_text text, due_text text)
language sql stable as $$ select * from public.stub_candidates $$;
insert into public.stub_candidates
select pg_temp.l(n), pg_temp.u(n), (now() at time zone 'Asia/Manila')::date + d, k, 'psid-' || n, f, null, lower(f), '$' || a, 'Mon 1 Jan'
  from (values (1, 2, 'due_2d', 'Ana', 60), (14, 0, 'due_today', 'Kim', 30), (15, -1, 'overdue_1', 'Lia', 20), (4, 0, 'due_today', 'Cara', 40)) v(n, d, k, f, a);
-- Kim's went out; Lia's was already handed to the team; Ana's and Cara's were never claimed
insert into public.messenger_reminder_sends (loan_id, user_id, due_on, kind, contact_id, status, attempts)
select loan_id, user_id, due_on, kind, contact_id, case user_id when pg_temp.u(14) then 'sent' else 'manual' end, 1
  from public.stub_candidates where user_id in (pg_temp.u(14), pg_temp.u(15));
create or replace function pg_temp.evening() returns timestamptz language sql as $$
  select ((now() at time zone 'Asia/Manila')::date + time '21:15') at time zone 'Asia/Manila' $$;
create or replace function pg_temp.posts() returns bigint language sql as $$ select count(*) from net.calls where url = 'telegram:team' $$;
select pg_temp.sw('messenger_relay_enabled', 'true');

-- Off: one read and out. With the tables it would touch renamed away, it still returns 0 without an error.
select pg_temp.sw('reminder_answers', 'off');
alter table public.messenger_reminder_sends rename to messenger_reminder_sends_gone;
alter table public.stub_candidates rename to stub_candidates_gone;
alter table public.users rename to users_gone;
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
alter table public.messenger_reminder_sends_gone rename to messenger_reminder_sends;
alter table public.stub_candidates_gone rename to stub_candidates;
alter table public.users_gone rename to users;
select pg_temp.check('evening, switch off: nothing read past the switch, nothing posted', :'r' = '0' and pg_temp.posts() = 0);
delete from public.telegram_bot_settings where key = 'reminder_answers';
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
select pg_temp.check('evening, switch missing: nothing', :'r' = '0'
  and pg_temp.posts() = 0 and (select count(*) from public.messenger_reminder_sends) = 2);
select pg_temp.sw('reminder_answers', 'on');
select pg_temp.sw('messenger_relay_enabled', 'false');
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
select pg_temp.check('evening, Messenger by-hand list off (as the noon watchdog): nothing', :'r' = '0'
  and pg_temp.posts() = 0 and (select count(*) from public.messenger_reminder_sends) = 2);
select pg_temp.sw('messenger_relay_enabled', 'true');
select private.messenger_reminder_night_check(pg_temp.evening() - interval '6 hours') as r \gset
select pg_temp.check('before 21:00 Manila: nothing (it could still go out)', :'r' = '0'
  and pg_temp.posts() = 0 and (select count(*) from public.messenger_reminder_sends) = 2);

-- On: only night-shift reminders that did not go out, once
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
select pg_temp.check('evening: one report, only Ana (night, never went out)', :'r' = '1' and pg_temp.posts() = 1
  and (select body->>'text' like '🌙 Night-shift Messenger reminders that did not go out tonight (1)%' and body->>'text' like '%• Ana @ana%'
          and body->>'text' not like '%Kim%' and body->>'text' not like '%Lia%' and body->>'text' not like '%Cara%'
          and body->>'text' like '%Your loan payment of 60 USDC is due on Mon 1 Jan.%'
         from net.calls where url = 'telegram:team'),
  (select string_agg(body->>'text', ' | ') from net.calls where url = 'telegram:team'));
select pg_temp.check('evening: Ana is remembered as handed to the team; Kim stays sent; Cara (day) untouched',
  (select status from public.messenger_reminder_sends where user_id = pg_temp.u(1)) = 'manual'
  and (select status from public.messenger_reminder_sends where user_id = pg_temp.u(14)) = 'sent'
  and not exists (select 1 from public.messenger_reminder_sends where user_id = pg_temp.u(4)));
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
select pg_temp.check('evening, run again the same day: nothing more', :'r' = '0' and pg_temp.posts() = 1);
-- A send that got stuck ("sending" for 15+ minutes) counts as not gone out
update public.messenger_reminder_sends set status = 'sending', claimed_at = now() - interval '40 minutes' where user_id = pg_temp.u(14);
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
select pg_temp.check('evening: a stuck send is reported', :'r' = '1' and pg_temp.posts() = 2
  and (select body->>'text' like '%• Kim @kim, due TODAY%' from net.calls where url = 'telegram:team' and body->>'text' like '%Kim%'));
-- test mode: only test accounts are held, so a normal night-shift account is not this check's business
select pg_temp.sw('reminder_answers', 'test');
update public.messenger_reminder_sends set status = 'failed' where user_id = pg_temp.u(14);
select private.messenger_reminder_night_check(pg_temp.evening()) as r \gset
select pg_temp.check('evening, test mode: a normal account is not reported', :'r' = '0' and pg_temp.posts() = 2);
select pg_temp.sw('reminder_answers', 'on');
select pg_temp.check('evening check: not callable from outside', not has_function_privilege('authenticated', 'private.messenger_reminder_night_check(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'private.messenger_reminder_night_check(timestamptz)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema auth; create schema private; create schema vault; create schema net;
grant usage on schema app_private, public, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table auth.users (id uuid primary key, phone text, phone_confirmed_at timestamptz);
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select auth.uid() = '00000000-0000-0000-0000-000000000007'::uuid $$;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'https://example.test'), ('SUPABASE_SECRET_KEY', 'not-a-real-key');
create table net.calls (url text, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language plpgsql as $$
begin insert into net.calls values (url, body); return 1; end $$;
create table public.telegram_bot_settings (key text primary key, value text, updated_at timestamptz default now());
create table public.users (id uuid primary key, username text, display_name text, facebook_name text, market text, is_test boolean,
  messenger_verified_at timestamptz, messenger_psid text, whatsapp_verified_at timestamptz, whatsapp_number text, whatsapp_contact_id text, reach jsonb, reach_at timestamptz,
  email text, chat_id bigint);
create table public.messenger_contacts (contact_id text primary key, last_seen_at timestamptz, user_id uuid);
create table public.loans (id uuid primary key, borrower_user_id uuid, loan_status text, repayment_status text, total_repayment_amount numeric,
  repaid_amount numeric, due_date timestamptz, due_timezone text, repayment_schedule jsonb, is_test boolean);
create table public.loan_fee_discounts (loan_id uuid, amount numeric, state text);
create table public.widget_conversations (id uuid primary key, visitor_email text, messenger_contact_id text, channel text);
create table public.widget_messages (id bigint generated always as identity, conversation_id uuid, sender text, created_at timestamptz);
create table public.support_sessions (id bigint generated always as identity, customer_chat_id bigint, created_at timestamptz);
create table public.messenger_reminder_sends (id bigserial primary key, loan_id uuid not null, user_id uuid not null, due_on date not null,
  kind text not null, contact_id text not null, status text not null default 'sending', attempts int not null default 0, detail text,
  claimed_at timestamptz, sent_at timestamptz, created_at timestamptz not null default now(), unique (loan_id, due_on, kind));
create function private.viber_team_post(p_text text) returns boolean language plpgsql as $$
begin insert into net.calls values ('telegram:team', jsonb_build_object('text', p_text)); return true; end $$;
create function pg_temp.day(n int) returns timestamptz language sql as $$ select (((now() at time zone 'Asia/Manila')::date + n)::timestamp at time zone 'UTC') $$;
insert into public.users (id, username, display_name, facebook_name, market, is_test, messenger_verified_at, messenger_psid, whatsapp_number, whatsapp_contact_id) values
  ('00000000-0000-0000-0000-000000000001', 'ana_r', 'Ana Maria Reyes', null, 'PH', false, now(), 'psid-1', '639170000001', null),
  ('00000000-0000-0000-0000-000000000002', 'id_two', 'Budi', null, 'ID', false, null, null, null, null),
  ('00000000-0000-0000-0000-000000000003', 'tester', 'Test Person', null, 'PH', true, null, null, null, null),
  ('00000000-0000-0000-0000-000000000004', 'cara', null, 'Cara Santos', 'PH', false, now(), 'psid-4', '+63 917 000 0004', 'wa-c4'),
  ('00000000-0000-0000-0000-000000000005', 'ben', 'Ben', null, 'PH', false, null, null, '639170000055', null),
  ('00000000-0000-0000-0000-000000000006', 'dan', 'Dan Cruz', null, 'PH', false, null, null, null, null),
  ('00000000-0000-0000-0000-000000000007', 'admin', null, null, null, false, null, null, null, null),
  ('00000000-0000-0000-0000-000000000008', 'eve', 'Eve Lim', null, 'PH', false, null, null, null, null),
  -- call list: Gil wrote on Messenger (row has no user link, only his Messenger id); Ida is Indonesian; Hana emailed;
  -- Ivan opened a Telegram support chat; Jo wrote only BEFORE the due day (and the team, not Jo, wrote after it)
  ('00000000-0000-0000-0000-000000000009', 'gil', 'Gil Tan', null, 'PH', false, now(), 'psid-9', null, null),
  ('00000000-0000-0000-0000-000000000010', 'ida', 'Ida Sari', null, 'ID', false, null, null, null, null),
  ('00000000-0000-0000-0000-000000000011', 'hana', 'Hana Uy', null, 'PH', false, null, null, null, null),
  ('00000000-0000-0000-0000-000000000012', 'ivan', 'Ivan Go', null, 'PH', false, null, null, null, null),
  ('00000000-0000-0000-0000-000000000013', 'jo', 'Jo Lee', null, 'PH', false, null, null, '639170000013', 'wa-c13'),
  -- evening check: Kim and Lia work nights too (no loans here; their reminders come from the stubbed candidates)
  ('00000000-0000-0000-0000-000000000014', 'kim', 'Kim Ong', null, 'PH', false, now(), 'psid-14', null, null),
  ('00000000-0000-0000-0000-000000000015', 'lia', 'Lia Dee', null, 'PH', false, now(), 'psid-15', null, null);
update public.users set reach = '{"awake": "night"}' where id in ('00000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000015');
update public.users set email = 'Hana@Example.test' where id = '00000000-0000-0000-0000-000000000011';
update public.users set email = 'jo@example.test' where id = '00000000-0000-0000-0000-000000000013';
update public.users set chat_id = 777 where id = '00000000-0000-0000-0000-000000000012';
update public.users set reach = '{"prefer": "whatsapp", "awake": "night", "phone": "+639170000011", "phone_verified": true, "phone_taken": false, "network": null, "deal_at": "2026-12-20T00:00:00Z"}'
 where id = '00000000-0000-0000-0000-000000000001';
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, due_timezone, repayment_schedule, is_test)
select '10000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-000000000001'::uuid, 'Lent', 'Unpaid', 60, 0, pg_temp.day(2), null, null::jsonb, false
union all select '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Lent', 'Unpaid', 60, 0, pg_temp.day(10), null, null, false
union all select '10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'Lent', 'Paid', 60, 60, pg_temp.day(1), null, null, false
union all select '10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000004', 'Lent', 'Unpaid', 40, 0, pg_temp.day(0), null, null, false
union all select '10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000005', 'Lent', 'Partial', 50, 20, pg_temp.day(-5), 'Asia/Manila', null, false
union all select '10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000001', 'Lent', 'Partial', 100, 60, pg_temp.day(20), null,
  jsonb_build_array(jsonb_build_object('due', ((now() at time zone 'Asia/Manila')::date + 1)::text, 'amount', 50),
                    jsonb_build_object('due', ((now() at time zone 'Asia/Manila')::date + 20)::text, 'amount', 50)), false
union all select '10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000001', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-2), null, null, false
union all select '10000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-000000000001', 'Lent', 'Paid', 30, 30, pg_temp.day(-40), null, null, false
-- Dan: 6 days late but wrote on Messenger since; Eve: 2 days late (too early); a test loan 9 days late
union all select '10000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000006', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-6), null, null, false
union all select '10000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000008', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-2), null, null, false
union all select '10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000003', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-9), null, null, true
union all select '10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000009', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-5), null, null, false
union all select '10000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000010', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-6), null, null, false
union all select '10000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000011', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-5), null, null, false
union all select '10000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000012', 'Lent', 'Unpaid', 30, 0, pg_temp.day(-4), null, null, false
union all select '10000000-0000-0000-0000-000000000016', '00000000-0000-0000-0000-000000000013', 'Lent', 'Unpaid', 20, 0, pg_temp.day(-4), null, null, false
union all select '10000000-0000-0000-0000-000000000020', '00000000-0000-0000-0000-000000000002', 'Lent', 'Unpaid', 30, 0, pg_temp.day(1), null, null, false
union all select '10000000-0000-0000-0000-000000000030', '00000000-0000-0000-0000-000000000003', 'Lent', 'Unpaid', 30, 0, pg_temp.day(1), null, null, false;
insert into public.messenger_contacts values ('psid-1', now() - interval '3 days', '00000000-0000-0000-0000-000000000001'),
  ('psid-4', now() - interval '3 days', '00000000-0000-0000-0000-000000000004'),
  ('psid-6', now() - interval '1 day', '00000000-0000-0000-0000-000000000006'),
  ('psid-9', now() - interval '1 day', null);
insert into public.widget_conversations values ('20000000-0000-0000-0000-000000000011', 'hana@example.test', null, 'email'),
  ('20000000-0000-0000-0000-000000000013', 'jo@example.test', null, 'email');
insert into public.widget_messages (conversation_id, sender, created_at) values
  ('20000000-0000-0000-0000-000000000011', 'visitor', now() - interval '1 day'),
  ('20000000-0000-0000-0000-000000000013', 'visitor', now() - interval '10 days'),
  ('20000000-0000-0000-0000-000000000013', 'agent', now() - interval '1 day');
insert into public.support_sessions (customer_chat_id, created_at) values (777, now() - interval '1 day');
\endif

-- Local test for 20261225110000_telegram_outbox.sql and 20261225170000_db_alerts_via_app.sql. Made-up people only.
-- On an empty local database:
--   psql -d tob -f supabase/tests/telegram_outbox.test.sql                    -- stand-ins
--   psql -d tob -f supabase/migrations/20261225110000_telegram_outbox.sql     -- then 20261225170000, then both again
--   psql -d tob -v run_tests=1 -f supabase/tests/telegram_outbox.test.sql
\if :{?run_tests}
\else
create schema if not exists private;
create schema if not exists net;
create schema if not exists cron;
create schema if not exists vault;
create schema if not exists auth;
create schema if not exists app_private;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create table net.sent (id bigserial, url text, headers jsonb, body jsonb);
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create table net._http_response (id bigint, status_code int, content text, timed_out boolean, error_msg text, created timestamptz default now());
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language plpgsql
as $$ declare v bigint; begin
   if exists (select 1 from public.telegram_bot_settings where key = 'test_net_down') then raise exception 'net is down'; end if;
   insert into net.sent (url, headers, body) values (url, headers, body) returning id into v; return v; end $$;
create table cron.job (jobname text primary key, schedule text, command text);
create or replace function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job values (n, s, c); select 1::bigint $$;
create or replace function cron.unschedule(n text) returns boolean language plpgsql
as $$ begin delete from cron.job where jobname = n; if not found then raise exception 'no job'; end if; return true; end $$;
create table public.telegram_bot_settings (key text primary key, value text);
create or replace function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql
as $$ select net.http_post(url, headers, body, 5000) $$;
create table auth.me (id uuid);
create or replace function auth.uid() returns uuid language sql stable as $$ select id from auth.me limit 1 $$;
create table auth.users (id uuid, email text, phone text, created_at timestamptz default now(), confirmation_sent_at timestamptz,
   recovery_sent_at timestamptz, email_change_sent_at timestamptz, phone_change_sent_at timestamptz, reauthentication_sent_at timestamptz);
create table private.auth_send_volume_alerts (kind text primary key, last_alert_at timestamptz not null);
create table private.sms_alerts (id serial, kind text, message text, delivered boolean, created_at timestamptz default now());
create table private.auto_repay_key_warnings (loan_id uuid, key_ends timestamptz, stage text, warned_at timestamptz default now(), primary key (loan_id, key_ends, stage));
create or replace function private.auto_repay_on_for(p uuid) returns boolean language sql stable as $$ select true $$;
create or replace function private.auto_repay_key_needed_until(p timestamptz) returns timestamptz language sql stable as $$ select p + interval '30 days' $$;
create table public.auto_repay_grants (loan_id uuid, status text, valid_until timestamptz);
create table public.old_loan_plans (id uuid primary key, user_id uuid, status text, owed numeric);
create or replace function app_private.start_old_loan_plan(p uuid, a text, b text) returns void language sql
as $$ update public.old_loan_plans set status = 'active', owed = 16.5 where id = p $$;
create or replace function public.my_old_loan_plan() returns jsonb language sql as $$ select '{"ok":true}'::jsonb $$;
create table public.users (id uuid primary key, display_name text, facebook_name text, username text, facebook_profile_url text, messenger_psid text, wallet_address text);
create table public.loans (id uuid primary key, borrower_user_id uuid, repayment_status text, repaid_amount numeric, total_repayment_amount numeric,
   due_date timestamptz, funded_at timestamptz, repaid_at timestamptz, refunded_at timestamptz, offplatform_settled_at timestamptz, on_hold_since timestamptz);
\endif

\if :{?run_tests}
create or replace function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create temp table results (name text, ok boolean);
create or replace function pg_temp.ok(n text, b boolean) returns void language sql as $$ insert into results values (n, coalesce(b, false)) $$;
create or replace function pg_temp.watch() returns text language sql as $$ select value from public.telegram_bot_settings where key = 'repay_watch' $$;
-- Time passes: the last try, and with it the row, moves back.
create or replace function pg_temp.later(i interval) returns void language sql
as $$ update private.telegram_outbox set last_try_at = last_try_at - i, created_at = created_at - i where sent_at is null $$;
create or replace function pg_temp.answer(s int, c text) returns void language sql
as $$ insert into net._http_response (id, status_code, content) select max(id), s, c from net.sent $$;
drop trigger if exists zz_notify_repay_watch on public.loans;
create trigger zz_notify_repay_watch after update of repayment_status on public.loans for each row
   when (new.repayment_status = 'Paid' and old.repayment_status is distinct from 'Paid') execute function public.notify_repay_watch();

insert into public.telegram_bot_settings values ('team_group_chat_id', '-1'), ('loans_due_chat_id', '-2'),
   ('repay_watch', jsonb_build_object(pg_temp.u(1), 'Note one', pg_temp.u(2), 'Note two', pg_temp.u(3), 'Note three')::text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'https://db.test'), ('SUPABASE_SECRET_KEY', 'SERVERKEY'), ('ADMIN_API_TOKEN', 'ADMINKEY');
insert into public.users (id, display_name, username) select pg_temp.u(n), 'Sample ' || n, 'sample' || n from generate_series(1, 4) n;
insert into public.loans (id, borrower_user_id, repayment_status, repaid_amount, total_repayment_amount) select pg_temp.u(100 + n), pg_temp.u(n), 'Unpaid', 11, 11 from generate_series(1, 4) n;

select pg_temp.ok('one job, also after running the migration twice', (select count(*) = 1 from cron.job where jobname = 'telegram-outbox-5min'));

-- The app can't post
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(104);
select pg_temp.ok('not on the list: nothing', not exists (select 1 from net.sent) and not exists (select 1 from private.telegram_outbox));
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(101);
select pg_temp.ok('the first try goes out at once, same words as before', (select count(*) = 1 and
   min(body->>'text') = E'🚨 Sample 1 (@sample1) repaid $11.00.\nNote one' and min(body->>'chat_id') = '-1' from net.sent));
select pg_temp.ok('through the app, never straight to Telegram', (select url = 'https://db.test/functions/v1/security-heartbeat' and body->>'action' = 'team_post'
   and headers->>'X-Admin-Token' = 'ADMINKEY' and headers->>'Authorization' = 'Bearer SERVERKEY' from net.sent));
select pg_temp.ok('off the list, others stay', pg_temp.watch()::jsonb = jsonb_build_object(pg_temp.u(2), 'Note two', pg_temp.u(3), 'Note three'));
select pg_temp.ok('no answer yet: left alone', private.telegram_outbox_flush() = '{"sent":0,"tried":0}');
select pg_temp.answer(401, '{"ok":false,"error_code":401,"description":"Unauthorized"}');
select pg_temp.ok('refused: kept and tried again', private.telegram_outbox_flush() = '{"sent":0,"tried":1}');
select pg_temp.ok('refused: still waiting, 2 tries', (select sent_at is null and tries = 2 from private.telegram_outbox));
select pg_temp.answer(401, '{"ok":false,"error_code":401,"description":"Unauthorized"}');
select private.telegram_outbox_flush();
select pg_temp.answer(401, '{"ok":false,"error_code":401,"description":"Unauthorized"}');
select pg_temp.ok('after 3 tries: waits', private.telegram_outbox_flush() = '{"sent":0,"tried":0}');
select pg_temp.ok('and says why', (select last_result = '401 Unauthorized' and tries = 3 from private.telegram_outbox));
select pg_temp.ok('not yet counted as waiting', public.telegram_outbox_waiting() = 0);
select pg_temp.later('61 minutes');
select pg_temp.ok('an hour later: tried again, still kept', private.telegram_outbox_flush() = '{"sent":0,"tried":1}');
select pg_temp.ok('late text says when it happened', (select body->>'text' like E'%Note one\n(Sent late: this happened % Bangkok time.)' from net.sent order by id desc limit 1));
select pg_temp.ok('one waiting', public.telegram_outbox_waiting() = 1);

-- It works again
select pg_temp.answer(502, '{"ok":false,"description":"Unauthorized"}');
select pg_temp.later('61 minutes');
select private.telegram_outbox_flush();
select pg_temp.answer(200, '{"ok":true,"result":{"message_id":7}}');
select pg_temp.ok('confirmed: sent', private.telegram_outbox_flush() = '{"sent":1,"tried":0}');
select pg_temp.ok('confirmed: never again', private.telegram_outbox_flush() = '{"sent":0,"tried":0}');
select pg_temp.ok('none waiting', public.telegram_outbox_waiting() = 0);

-- 200 without Telegram's ok is not a yes; a lost answer is posted again
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(102);
select pg_temp.answer(200, '<html>');
select pg_temp.ok('200 without ok: tried again', private.telegram_outbox_flush() = '{"sent":0,"tried":1}');
select pg_temp.later('3 minutes');
select pg_temp.ok('answer lost: tried again', private.telegram_outbox_flush() = '{"sent":0,"tried":1}');
select pg_temp.answer(200, '{"ok" : true}');
select pg_temp.ok('then sent', private.telegram_outbox_flush() = '{"sent":1,"tried":0}');

-- pg_net itself fails: the payment is still saved, and the alert goes out later
insert into public.telegram_bot_settings values ('test_net_down', '1');
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(103);
select pg_temp.ok('the payment is saved', (select repayment_status = 'Paid' from public.loans where id = pg_temp.u(103)));
select pg_temp.ok('the alert is kept', (select tries = 0 and sent_at is null from private.telegram_outbox order by id desc limit 1));
delete from public.telegram_bot_settings where key = 'test_net_down';
select pg_temp.ok('and goes out later', private.telegram_outbox_flush() = '{"sent":0,"tried":1}');
select pg_temp.answer(200, '{"ok":true}');
select private.telegram_outbox_flush();

-- Second Paid update, old rows
update public.loans set repayment_status = 'Unpaid' where id = pg_temp.u(101);
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(101);
select pg_temp.ok('paid twice: one alert', (select count(*) = 1 from private.telegram_outbox where body like '%Sample 1 %'));
update private.telegram_outbox set sent_at = now() - interval '31 days' where body like '%Sample 1 %';
select private.telegram_outbox_flush();
select pg_temp.ok('sent rows go after 30 days', (select count(*) = 2 from private.telegram_outbox));

-- The seven other functions: same words, right chat
create or replace function pg_temp.last_post() returns text language sql as $$ select (body->>'chat_id') || ' ' || (body->>'text') from net.sent order by id desc limit 1 $$;
select private.call_queue_post('📞 3 calls not made today');
select pg_temp.ok('calls line: loans due chat', pg_temp.last_post() = '-2 📞 3 calls not made today');
select private.viber_team_post('A team line');
select pg_temp.ok('team line: team chat', pg_temp.last_post() = '-1 A team line');
select pg_temp.ok('an empty text breaks nothing', private.viber_team_post(null));
select pg_temp.ok('and posts nothing', pg_temp.last_post() = '-1 A team line');
select private.sms_alert('send_failed', 'one failed');
select pg_temp.ok('SMS alarm', pg_temp.last_post() = '-1 📵 SMS codes (Semaphore): one failed');
select pg_temp.ok('SMS alarm saved', (select count(*) = 1 from private.sms_alerts where delivered));
insert into auth.users (id, phone) values (pg_temp.u(9), '639000000000');
select private.check_phone_signups();
select pg_temp.ok('phone sign-up', pg_temp.last_post() like '-1 📱 First phone (SMS code) sign-up%');
insert into auth.users (id, email, confirmation_sent_at) select pg_temp.u(500 + n), 'sample' || n || '@example.com', now() from generate_series(1, 21) n;
select private.check_auth_send_volume();
select pg_temp.ok('busy sign-ups', pg_temp.last_post() like '-1 ⚠️ Moodeng sign-ups are busy: about 21 sign-in emails%');
insert into public.telegram_bot_settings values ('auto_repay', 'on');
update public.loans set funded_at = now(), due_date = now() + interval '20 days', repaid_amount = 0 where id = pg_temp.u(104);
insert into public.auto_repay_grants values (pg_temp.u(104), 'active', now() + interval '10 days');
select pg_temp.ok('auto-pay key: one line', private.auto_repay_key_warn() = 1);
select pg_temp.ok('auto-pay key: the written-in chat when no setting', pg_temp.last_post() like E'-5512581390 🔑 Auto-pay key runs out before they pay (1):\n• Sample 4 @sample4: $11.00 left, due %');
insert into public.telegram_bot_settings values ('cashout_alert_chat_id', '-77'), ('auto_repay_chat_id', ' ');
select pg_temp.ok('an empty setting is skipped', private.telegram_chat('auto_repay_chat_id, cashout_alert_chat_id, -5512581390') = '-77');
insert into auth.me values (pg_temp.u(2));
insert into public.old_loan_plans values (pg_temp.u(700), pg_temp.u(2), 'offered', null);
select pg_temp.ok('old loan plan: they get their answer', public.accept_old_loan_plan() = '{"ok":true}');
select pg_temp.ok('old loan plan: loans due chat', pg_temp.last_post() = E'-2 🤝 Sample 2 @sample2 said yes to the old loan plan. Their old loan is closed on our side: pay the vault $16.50.\nhttps://moodeng.app/admin/credit-line');
select pg_temp.ok('nothing went straight to Telegram', not exists (select 1 from net.sent where url like '%telegram.org%'));
select pg_temp.ok('no function in the database posts to Telegram itself', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private', 'app_private') and p.prosrc like '%api.telegram.org%'));

-- A chat or a server key that is missing: kept, with the reason
delete from public.telegram_bot_settings where key = 'team_group_chat_id';
select private.viber_team_post('No chat');
select pg_temp.ok('no chat: kept', (select last_result = 'no chat set' and sent_at is null from private.telegram_outbox order by id desc limit 1));
insert into public.telegram_bot_settings values ('team_group_chat_id', '-1');
delete from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN';
select private.viber_team_post('No key');
select pg_temp.ok('no server key: kept', (select last_result = 'no server address or key' and sent_at is null from private.telegram_outbox order by id desc limit 1));

select pg_temp.ok('the old key check is gone', to_regprocedure('public.telegram_vault_key_check()') is null);
select pg_temp.ok('only the server can count', not has_function_privilege('anon', 'public.telegram_outbox_waiting()', 'execute')
   and not has_function_privilege('authenticated', 'public.telegram_outbox_waiting()', 'execute')
   and has_function_privilege('service_role', 'public.telegram_outbox_waiting()', 'execute'));
select pg_temp.ok('nobody else can post', not has_function_privilege('authenticated', 'private.telegram_outbox_add(text, text, text)', 'execute')
   and not has_function_privilege('service_role', 'private.telegram_outbox_add(text, text, text)', 'execute'));

select name as failed from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

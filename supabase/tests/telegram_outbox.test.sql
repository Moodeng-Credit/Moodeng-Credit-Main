-- Local test for 20261225110000_telegram_outbox.sql. Made-up people only. On an empty local database:
--   psql -d tob -f supabase/tests/telegram_outbox.test.sql                    -- stand-ins
--   psql -d tob -f supabase/migrations/20261225110000_telegram_outbox.sql
--   psql -d tob -f supabase/migrations/20261225110000_telegram_outbox.sql     -- again
--   psql -d tob -v run_tests=1 -f supabase/tests/telegram_outbox.test.sql
\if :{?run_tests}
\else
create schema if not exists private;
create schema if not exists net;
create schema if not exists cron;
create schema if not exists extensions;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create table net.sent (id bigserial, url text, body jsonb);
create table net._http_response (id bigint, status_code int, content text, timed_out boolean, error_msg text, created timestamptz default now());
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language plpgsql
as $$ declare v bigint; begin
   if exists (select 1 from public.telegram_bot_settings where key = 'test_net_down') then raise exception 'net is down'; end if;
   insert into net.sent (url, body) values (url, body) returning id into v; return v; end $$;
create table cron.job (jobname text primary key, schedule text, command text);
create or replace function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job values (n, s, c); select 1::bigint $$;
create or replace function cron.unschedule(n text) returns boolean language plpgsql
as $$ begin delete from cron.job where jobname = n; if not found then raise exception 'no job'; end if; return true; end $$;
create table public.telegram_bot_settings (key text primary key, value text);
create or replace function public.get_telegram_api_token() returns text language sql
as $$ select value from public.telegram_bot_settings where key = 'test_token' $$;
create or replace function extensions.http_set_curlopt(a text, b text) returns boolean language sql as $$ select true $$;
create or replace function extensions.http_reset_curlopt() returns boolean language sql as $$ select true $$;
create or replace function extensions.http_get(u text) returns table (status int, content text) language plpgsql
as $$ declare v text := (select value from public.telegram_bot_settings where key = 'test_getme'); begin
   if v = 'boom' then raise exception 'could not reach %', u; end if;
   return query select v::int, ''::text; end $$;
create table public.users (id uuid primary key, display_name text, facebook_name text, username text, facebook_profile_url text, messenger_psid text);
create table public.loans (id uuid primary key, borrower_user_id uuid, repayment_status text, repaid_amount numeric, total_repayment_amount numeric);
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

insert into public.telegram_bot_settings values ('team_group_chat_id', '-1'), ('test_token', 'DEADKEY'), ('test_getme', '401'),
   ('repay_watch', jsonb_build_object(pg_temp.u(1), 'Note one', pg_temp.u(2), 'Note two', pg_temp.u(3), 'Note three')::text);
insert into public.users (id, display_name, username) select pg_temp.u(n), 'Sample ' || n, 'sample' || n from generate_series(1, 4) n;
insert into public.loans select pg_temp.u(100 + n), pg_temp.u(n), 'Unpaid', 11, 11 from generate_series(1, 4) n;

select pg_temp.ok('one job, also after running the migration twice', (select count(*) = 1 from cron.job where jobname = 'telegram-outbox-5min'));

-- A dead key
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(104);
select pg_temp.ok('not on the list: nothing', not exists (select 1 from net.sent) and not exists (select 1 from private.telegram_outbox));
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(101);
select pg_temp.ok('the first try goes out at once, same words as before', (select count(*) = 1 and
   min(body->>'text') = E'🚨 Sample 1 (@sample1) repaid $11.00.\nNote one' and min(body->>'chat_id') = '-1' from net.sent));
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
select pg_temp.ok('check: refused, not yet counted as waiting', public.telegram_vault_key_check() = '{"key":"refused","waiting":0}');
select pg_temp.later('61 minutes');
select pg_temp.ok('an hour later: tried again, still kept', private.telegram_outbox_flush() = '{"sent":0,"tried":1}');
select pg_temp.ok('late text says when it happened', (select body->>'text' like E'%Note one\n(Sent late: this happened % Bangkok time.)' from net.sent order by id desc limit 1));
select pg_temp.ok('check: one waiting', public.telegram_vault_key_check() = '{"key":"refused","waiting":1}');

-- The key is put right
update public.telegram_bot_settings set value = 'GOODKEY' where key = 'test_token';
update public.telegram_bot_settings set value = '200' where key = 'test_getme';
select pg_temp.answer(401, '{"ok":false,"error_code":401,"description":"Unauthorized"}');
select pg_temp.later('61 minutes');
select private.telegram_outbox_flush();
select pg_temp.ok('the new key is used by itself', (select url like '%/botGOODKEY/%' from net.sent order by id desc limit 1));
select pg_temp.answer(200, '{"ok":true,"result":{"message_id":7}}');
select pg_temp.ok('confirmed: sent', private.telegram_outbox_flush() = '{"sent":1,"tried":0}');
select pg_temp.ok('confirmed: never again', private.telegram_outbox_flush() = '{"sent":0,"tried":0}');
select pg_temp.ok('check: works, none waiting', public.telegram_vault_key_check() = '{"key":"works","waiting":0}');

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

-- Second Paid update, old rows, no key, no clear answer
update public.loans set repayment_status = 'Unpaid' where id = pg_temp.u(101);
update public.loans set repayment_status = 'Paid' where id = pg_temp.u(101);
select pg_temp.ok('paid twice: one alert', (select count(*) = 1 from private.telegram_outbox where body like '%Sample 1 %'));
update private.telegram_outbox set sent_at = now() - interval '31 days' where body like '%Sample 1 %';
select private.telegram_outbox_flush();
select pg_temp.ok('sent rows go after 30 days', (select count(*) = 2 from private.telegram_outbox));
update public.telegram_bot_settings set value = 'boom' where key = 'test_getme';
select pg_temp.ok('no clear answer = unknown', public.telegram_vault_key_check() = '{"key":"unknown","waiting":0}');
update public.telegram_bot_settings set value = '' where key = 'test_token';
select pg_temp.ok('no key = missing', public.telegram_vault_key_check() = '{"key":"missing","waiting":0}');
select pg_temp.ok('only the server can ask', not has_function_privilege('anon', 'public.telegram_vault_key_check()', 'execute')
   and not has_function_privilege('authenticated', 'public.telegram_vault_key_check()', 'execute')
   and has_function_privilege('service_role', 'public.telegram_vault_key_check()', 'execute'));

select name as failed from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

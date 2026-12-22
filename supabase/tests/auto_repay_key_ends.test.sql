-- Local test for 20261222040000_auto_repay_key_ends.sql. Made-up people only. On an empty local database:
--   psql -d akw -f supabase/tests/auto_repay_key_ends.test.sql                       -- stand-ins
--   psql -d akw -f supabase/migrations/20261222040000_auto_repay_key_ends.sql
--   psql -d akw -f supabase/migrations/20261222040000_auto_repay_key_ends.sql         -- again
--   psql -d akw -v run_tests=1 -f supabase/tests/auto_repay_key_ends.test.sql
\if :{?run_tests}
\else
create schema if not exists auth;
create schema if not exists private;
create schema if not exists net;
create schema if not exists cron;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
create table auth.me (id uuid);
create or replace function auth.uid() returns uuid language sql stable as $$ select id from auth.me limit 1 $$;
create table net.sent (body jsonb);
create or replace function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql
as $$ insert into net.sent values (body); select 1::bigint $$;
create table cron.job (jobname text primary key, schedule text, command text);
create or replace function cron.schedule(n text, s text, c text) returns bigint language sql
as $$ insert into cron.job values (n, s, c); select 1::bigint $$;
create or replace function cron.unschedule(n text) returns boolean language sql
as $$ delete from cron.job where jobname = n; select true $$;
create table public.telegram_bot_settings (key text primary key, value text);
create or replace function public.get_telegram_api_token() returns text language sql as $$ select 'TOKEN' $$;
create table public.users (id uuid primary key, display_name text, facebook_name text, username text, is_test boolean default false,
   wallet_provider text, wallet_address text, market text);
create table public.loans (id uuid primary key, borrower_user_id uuid, borrower_wallet text, vault_address text, funded_at timestamptz,
   loan_status text, due_date timestamptz, total_repayment_amount numeric, repaid_amount numeric, repayment_schedule jsonb,
   repaid_at timestamptz, refunded_at timestamptz, offplatform_settled_at timestamptz, on_hold_since timestamptz);
create table public.auto_repay_grants (id serial, loan_id uuid, status text, valid_until timestamptz, created_at timestamptz default now());
create or replace function private.auto_repay_on_for(p_user uuid) returns boolean language sql stable
as $$ select coalesce((select value from public.telegram_bot_settings where key = 'auto_repay'), 'off') = 'on' $$;
\endif

\if :{?run_tests}
create or replace function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create temp table results (name text, ok boolean);
create or replace function pg_temp.ok(n text, b boolean) returns void language sql as $$ insert into results values (n, coalesce(b, false)) $$;

insert into public.telegram_bot_settings values ('auto_repay', 'on'), ('auto_repay_session_address', '0x30c5115EF35dE813082Af5e560623c7F8ff87AE2');
-- 1: key ends 5 days before the due day   2: key ends 40 days after   3: late loan, key ends in 1 day
-- 4: key ends on the due day, but a new key was saved an hour ago   5: paid loan, short key
insert into public.users (id, display_name, username, wallet_provider, wallet_address)
  select pg_temp.u(n), 'Sample ' || n, 'sample' || n, 'openfort', '0xw' || n from generate_series(1, 5) n;
insert into public.loans (id, borrower_user_id, borrower_wallet, vault_address, funded_at, loan_status, due_date, total_repayment_amount, repaid_amount, repaid_at)
values (pg_temp.u(101), pg_temp.u(1), '0xw1', '0xv', now() - interval '5 days', 'Active', now() + interval '25 days', 33, 0, null),
       (pg_temp.u(102), pg_temp.u(2), '0xw2', '0xv', now() - interval '5 days', 'Active', now() + interval '25 days', 33, 0, null),
       (pg_temp.u(103), pg_temp.u(3), '0xw3', '0xv', now() - interval '40 days', 'Active', now() - interval '10 days', 22, 5, null),
       (pg_temp.u(104), pg_temp.u(4), '0xw4', '0xv', now() - interval '5 days', 'Active', now() + interval '25 days', 33, 0, null),
       (pg_temp.u(105), pg_temp.u(5), '0xw5', '0xv', now() - interval '5 days', 'Repaid', now() + interval '25 days', 33, 33, now());
insert into public.auto_repay_grants (loan_id, status, valid_until, created_at)
values (pg_temp.u(101), 'active', now() + interval '20 days', now() - interval '30 days'),
       (pg_temp.u(102), 'active', now() + interval '65 days', now() - interval '5 days'),
       (pg_temp.u(103), 'active', now() + interval '1 day', now() - interval '50 days'),
       (pg_temp.u(104), 'active', now() + interval '25 days', now() - interval '1 hour'),
       (pg_temp.u(105), 'active', now() + interval '1 day', now() - interval '50 days');

-- The app asks for setup again
insert into auth.me values (pg_temp.u(1));
select pg_temp.ok('key ends before the due day: setup asked again', exists (select 1 from public.auto_repay_pending_grants() where loan_id = pg_temp.u(101)));
update auth.me set id = pg_temp.u(2);
select pg_temp.ok('key lasts: no setup', not exists (select 1 from public.auto_repay_pending_grants()));
update auth.me set id = pg_temp.u(3);
select pg_temp.ok('late loan, key ends tomorrow: setup asked again', exists (select 1 from public.auto_repay_pending_grants() where loan_id = pg_temp.u(103)));
update auth.me set id = pg_temp.u(4);
select pg_temp.ok('a key saved in the last day: left alone (one try a day)', not exists (select 1 from public.auto_repay_pending_grants()));
update auth.me set id = pg_temp.u(5);
select pg_temp.ok('paid loan: no setup', not exists (select 1 from public.auto_repay_pending_grants()));
update auth.me set id = pg_temp.u(1);
insert into public.auto_repay_grants (loan_id, status, valid_until, created_at) values (pg_temp.u(101), 'active', now() + interval '70 days', now() - interval '2 days');
select pg_temp.ok('after the renew: no setup', not exists (select 1 from public.auto_repay_pending_grants()));
delete from public.auto_repay_grants where loan_id = pg_temp.u(101) and valid_until > now() + interval '60 days';

-- The team line
select pg_temp.ok('first run: 3 lines (early key, late loan, the one saved an hour ago)', private.auto_repay_key_warn() = 3);
select pg_temp.ok('one message', (select count(*) = 1 from net.sent));
select pg_temp.ok('message names them, the due day, the key day',
  (select body->>'text' like '%Sample 1 @sample1: $33.00 left, due % key ends %' and body->>'text' like '%Sample 3 @sample3: $17.00 left, was due %⚠️%'
     and body->>'text' not like '%Sample 2%' and body->>'text' not like '%Sample 5%' and body->>'chat_id' = '-5512581390' from net.sent));
select pg_temp.ok('second run the same day: nothing new', private.auto_repay_key_warn() = 0);
select pg_temp.ok('still one message', (select count(*) = 1 from net.sent));
update public.auto_repay_grants set valid_until = now() + interval '36 hours' where loan_id = pg_temp.u(101);
select pg_temp.ok('a new key day = a new line', private.auto_repay_key_warn() = 1);
select pg_temp.ok('two messages', (select count(*) = 2 from net.sent));
insert into public.telegram_bot_settings values ('auto_repay_chat_id', '-42');
update public.auto_repay_grants set valid_until = now() + interval '30 hours' where loan_id = pg_temp.u(104);
select pg_temp.ok('the last 2 days get their own line', private.auto_repay_key_warn() = 1);
select pg_temp.ok('to the auto-pay chat when set', (select body->>'chat_id' = '-42' and body->>'text' like '%Sample 4%⚠️%' from net.sent order by ctid desc limit 1));
update public.telegram_bot_settings set value = 'off' where key = 'auto_repay';
update public.auto_repay_grants set valid_until = now() + interval '20 hours' where loan_id = pg_temp.u(104);
select pg_temp.ok('switch off: silent', private.auto_repay_key_warn() = 0);
select pg_temp.ok('the job runs 10:00 Manila', (select schedule = '0 2 * * *' from cron.job where jobname = 'auto-repay-key-warn'));

select case when bool_and(ok) then count(*) || '/' || count(*) || ' passed'
            else 'FAILED: ' || string_agg(name, ' | ') filter (where not ok) end from results;
\endif

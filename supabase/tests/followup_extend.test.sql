-- Checks for migration 20261223030000_followup_extend.sql. Throwaway database only: first the stand-ins from
-- followup_board.test.sql, then this file with -v stand_ins=1, then 20261220030000, 20261220150000, 20261221230000,
-- 20261222230000, 20261223010000 and this migration (twice), then this file. Expected final line: "N/N passed".
-- Everyone here is made up.
\set ON_ERROR_STOP 1
\if :{?stand_ins}
-- Stand-ins for the paid extension: the switch is on for all but user 15; loans of $13 have no offer (used up).
create table if not exists public.telegram_bot_settings (key text primary key, value text);
create or replace function app_private.paid_extension_on(p_user uuid) returns boolean language sql stable as $$
  select p_user <> '00000000-0000-0000-0000-000000000015' $$;
create or replace function app_private.paid_extension_offer(p_user uuid, p_loan uuid) returns jsonb language sql stable as $$
  select case when l.loan_amount <> 13 then jsonb_build_object('loan_id', l.id, 'due_on', (l.due_date at time zone 'UTC')::date,
    'week', jsonb_build_object('days', 7, 'fee', 1, 'owed_after', l.total_repayment_amount + 1), 'month', null) end
  from public.loans l where l.id = p_loan and l.borrower_user_id = p_user $$;
\else
create temp table results (name text, ok boolean);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;
-- A loan due p_in Manila days from today, stored as midnight UTC of the due day.
create or replace function pg_temp.loan(n int, p_in int, p_amount numeric default 15, p_status text default 'Unpaid') returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, due_timezone, funded_at)
  values (pg_temp.u(n), 'Lent', p_status, p_amount, p_amount + 1.5, 0,
          ((now() at time zone 'Asia/Manila')::date + p_in)::timestamp at time zone 'UTC', 'Asia/Manila', now() - interval '20 days') $$;
create or replace function pg_temp.offer(n int) returns jsonb language sql as $$
  select app_private.followup_extend() -> md5(pg_temp.u(n)::text || 'followup') $$;

insert into public.users (id, username, display_name)
  select pg_temp.u(n), 'user' || n, 'Person ' || n from unnest(array[1, 90] || array(select generate_series(11, 19))) n;
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id) values (pg_temp.u(1));
insert into public.telegram_bot_settings (key, value) values ('reminder_answers', 'on') on conflict (key) do update set value = 'on';
select pg_temp.loan(11, 0); select pg_temp.loan(12, 3); select pg_temp.loan(13, 4); select pg_temp.loan(14, -1);
select pg_temp.loan(15, 2); select pg_temp.loan(16, 2, 13); select pg_temp.loan(17, 2, 15, 'Paid');
select pg_temp.loan(18, 3, 40); select pg_temp.loan(18, 1, 20);

select pg_temp.ok('due today', pg_temp.offer(11) -> 'week' ->> 'fee' = '1');
select pg_temp.ok('due in 3 days', pg_temp.offer(12) is not null);
select pg_temp.ok('due in 4 days: no button in the app yet', pg_temp.offer(13) is null);
select pg_temp.ok('late: nothing', pg_temp.offer(14) is null);
select pg_temp.ok('switch off for them: nothing', pg_temp.offer(15) is null);
select pg_temp.ok('used up: nothing', pg_temp.offer(16) is null);
select pg_temp.ok('paid: nothing', pg_temp.offer(17) is null);
select pg_temp.ok('two loans: the one due first', pg_temp.offer(18) -> 'week' ->> 'owed_after' = '22.5');
select pg_temp.ok('no loan id goes out', not (pg_temp.offer(11) ? 'loan_id'));
update public.telegram_bot_settings set value = 'off' where key = 'reminder_answers';
select pg_temp.ok('the card with the button is off: nobody', app_private.followup_extend() = '{}'::jsonb);
update public.telegram_bot_settings set value = 'on' where key = 'reminder_answers';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
create temp table b1 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', false);
create temp table b2 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000090', false);
create temp table b3 as select public.admin_followup_board('user1') j;
reset role;
select pg_temp.ok('her board carries it and everything it had', (select (j -> 'extend') ? md5(pg_temp.u(12)::text || 'followup')
  and j ?& array['overdue', 'due_soon', 'log', 'pay', 'contract', 'call_again', 'open_calls', 'stuck'] from b1));
select pg_temp.ok('the key and the due day match her card', (select exists (select 1 from jsonb_array_elements(j -> 'due_soon') r
  where r ->> 'key' = md5(pg_temp.u(12)::text || 'followup') and r ->> 'due_date' = j -> 'extend' -> (r ->> 'key') ->> 'due_on') from b1));
select pg_temp.ok('a borrower still gets nothing', (select j = '{"allowed": false}'::jsonb from b2));
select pg_temp.ok('the admin view carries it', (select jsonb_typeof(j -> 'extend') = 'object' and j ?& array['stuck', 'call_again'] from b3));
select pg_temp.ok('nobody outside can call the inner function', not has_function_privilege('authenticated', 'app_private.followup_extend(timestamptz)', 'execute'));
select name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

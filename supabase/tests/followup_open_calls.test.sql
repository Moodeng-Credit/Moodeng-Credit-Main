-- Checks for migration 20261222230000_followup_open_calls.sql. Throwaway database only: first the stand-ins from
-- followup_board.test.sql, then 20261220030000, 20261220150000, 20261221230000 and this migration (twice), then this file.
-- Expected final line: "N/N passed". Everyone here is made up.
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A contact on 10 March 2026 (plus p_day days) at a Manila time.
create or replace function pg_temp.c(p_helper int, p_borrower int, p_time text, p_result text, p_channel text default 'call',
  p_day int default 0, p_list text default 'overdue') returns void language sql as $$
  insert into app_private.followup_contacts (helper_user_id, borrower_user_id, channel, list, result, created_at)
  values (pg_temp.u(p_helper), pg_temp.u(p_borrower), p_channel, p_list, p_result,
          (date '2026-03-10' + p_day + p_time::time) at time zone 'Asia/Manila') $$;
create or replace function pg_temp.open(p_helper int, p_borrower int) returns text language sql as $$
  select (select result is null and channel = 'call' from app_private.followup_contacts where id = v.id)::text
         || to_char((select created_at at time zone 'Asia/Manila' from app_private.followup_contacts where id = v.id), ' HH24:MI')
  from (select (app_private.followup_open_calls(pg_temp.u(p_helper), timestamptz '2026-03-10 18:00+08')
                ->> md5(pg_temp.u(p_borrower)::text || 'followup'))::bigint as id) v $$;
create or replace function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;

insert into public.users (id, username, display_name)
  select pg_temp.u(n), 'user' || n, 'Person ' || n from unnest(array[1, 2, 90] || array(select generate_series(11, 22))) n;
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id) values (pg_temp.u(1)), (pg_temp.u(2));

select pg_temp.c(1, 11, '10:00', null);
select pg_temp.ok('a call with no result', pg_temp.open(1, 11) = 'true 10:00');
select pg_temp.ok('not another helper''s', pg_temp.open(2, 11) is null);
select pg_temp.c(1, 12, '10:00', null); select pg_temp.c(1, 12, '10:02', null, 'whatsapp');
select pg_temp.ok('a message after the call does not hide it', pg_temp.open(1, 12) = 'true 10:00');
select pg_temp.c(1, 13, '10:00', null); select pg_temp.c(1, 13, '10:02', 'talked', 'whatsapp');
select pg_temp.ok('a later result closes it', pg_temp.open(1, 13) is null);
select pg_temp.c(1, 14, '10:00', 'no_answer'); select pg_temp.c(1, 14, '17:10', null);
select pg_temp.ok('the evening call is asked too', pg_temp.open(1, 14) = 'true 17:10');
select pg_temp.c(1, 15, '10:00', null, 'whatsapp');
select pg_temp.ok('a message alone is not asked', pg_temp.open(1, 15) is null);
select pg_temp.c(1, 16, '23:50', null, 'call', -1);
select pg_temp.ok('yesterday is not asked', pg_temp.open(1, 16) is null);
select pg_temp.c(1, 17, '00:05', null);
select pg_temp.ok('just after midnight counts as today', pg_temp.open(1, 17) = 'true 00:05');
insert into app_private.followup_contacts (helper_user_id, borrower_user_id, channel, list) values (pg_temp.u(1), pg_temp.u(18), 'call', 'overdue');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
create temp table b1 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', false);
create temp table b2 as select public.my_followup_board() j;
reset role;
select pg_temp.ok('her board carries the call and everything it had', (select j->'open_calls' ? md5(pg_temp.u(18)::text || 'followup')
  and j ?& array['overdue', 'due_soon', 'log', 'pay', 'contract', 'call_again'] from b1));
select pg_temp.ok('a borrower still gets nothing', (select j = '{"allowed": false}'::jsonb from b2));
select pg_temp.ok('nobody outside can call the inner function', not has_function_privilege('authenticated', 'app_private.followup_open_calls(uuid, timestamptz)', 'execute'));
select name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

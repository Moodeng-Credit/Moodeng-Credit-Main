-- Checks for migration 20261223010000_followup_stuck.sql. Throwaway database only: first the stand-ins from
-- followup_board.test.sql, then 20261220030000, 20261220150000, 20261221230000, 20261222230000 and this migration (twice), then this file.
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
-- Days with no answer that make them stuck (null = not stuck), seen at a day and time.
create or replace function pg_temp.stuck(p_borrower int, p_day int default 1, p_time text default '09:00') returns int language sql as $$
  select (app_private.followup_stuck((date '2026-03-10' + p_day + p_time::time) at time zone 'Asia/Manila')
    ->> md5(pg_temp.u(p_borrower)::text || 'followup'))::int $$;
create or replace function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;

insert into public.users (id, username, display_name)
  select pg_temp.u(n), 'user' || n, 'Person ' || n from unnest(array[1, 2, 90] || array(select generate_series(11, 22))) n;
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id) values (pg_temp.u(1)), (pg_temp.u(2));

select pg_temp.c(1, 11, '10:00', 'no_answer', 'call', d) from generate_series(-1, 0) d; select pg_temp.c(1, 11, '17:30', 'no_answer');
select pg_temp.ok('two days, three calls: not yet', pg_temp.stuck(11) is null);
select pg_temp.c(1, 12, '10:00', 'no_answer', 'call', d) from generate_series(-2, 0) d;
select pg_temp.ok('three days', pg_temp.stuck(12) = 3);
select pg_temp.ok('still on day 7', pg_temp.stuck(12, 7) = 3);
select pg_temp.ok('back after a week', pg_temp.stuck(12, 7, '10:01') is null);
select pg_temp.c(1, 12, '10:30', 'no_answer', 'call', 7);
select pg_temp.ok('the weekly call was missed too: another week off', pg_temp.stuck(12, 8) = 4);
select pg_temp.c(1, 13, '10:00', 'no_answer', 'call', d) from generate_series(-3, 0) d; select pg_temp.c(2, 13, '12:00', 'talked', 'call', -1);
select pg_temp.ok('an answer to anyone starts again', pg_temp.stuck(13) is null);
select pg_temp.c(1, 14, '10:00', 'no_answer', 'call', -2); select pg_temp.c(2, 14, '10:00', 'no_answer', 'call', -1); select pg_temp.c(1, 14, '10:00', 'no_answer');
select pg_temp.ok('two helpers count together', pg_temp.stuck(14) = 3);
select pg_temp.c(1, 15, '10:00', null, 'whatsapp', d) from generate_series(-4, 0) d;
select pg_temp.ok('messages alone do not count', pg_temp.stuck(15) is null);
insert into app_private.followup_contacts (helper_user_id, borrower_user_id, channel, list, result, created_at)
  select pg_temp.u(1), pg_temp.u(18), 'call', 'overdue', 'no_answer', now() - d * interval '1 day' from generate_series(1, 3) d;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
create temp table b1 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', false);
create temp table b2 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000090', false);
create temp table b3 as select public.admin_followup_board('user1') j;
reset role;
select pg_temp.ok('her board carries it and everything it had', (select (j->'stuck'->>md5(pg_temp.u(18)::text || 'followup')) = '3'
  and j ?& array['overdue', 'due_soon', 'log', 'pay', 'contract', 'call_again', 'open_calls'] from b1));
select pg_temp.ok('a borrower still gets nothing', (select j = '{"allowed": false}'::jsonb from b2));
select pg_temp.ok('the admin view carries it', (select jsonb_typeof(j->'stuck') = 'object' and j ? 'call_again' and j->>'viewing' = 'user1' from b3));
select pg_temp.ok('nobody outside can call the inner function', not has_function_privilege('authenticated', 'app_private.followup_stuck(timestamptz)', 'execute'));
select name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

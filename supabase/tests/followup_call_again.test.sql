-- Checks for migration 20261221230000_followup_call_again.sql. Throwaway database only: first the stand-ins from
-- followup_board.test.sql, then 20261220030000, 20261220150000 and this migration (twice), then this file.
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
create or replace function pg_temp.listed(p_helper int, p_borrower int, p_at text default '17:30') returns boolean language sql as $$
  select app_private.followup_call_again(pg_temp.u(p_helper), (date '2026-03-10' + p_at::time) at time zone 'Asia/Manila')
    ? md5(pg_temp.u(p_borrower)::text || 'followup') $$;
create or replace function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;

insert into public.users (id, username, display_name)
  select pg_temp.u(n), 'user' || n, 'Person ' || n from unnest(array[1, 2, 90] || array(select generate_series(11, 22))) n;
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id) values (pg_temp.u(1)), (pg_temp.u(2));

select pg_temp.c(1, 11, '10:00', 'no_answer');
select pg_temp.ok('missed in the morning', pg_temp.listed(1, 11));
select pg_temp.ok('gone the next day', not app_private.followup_call_again(pg_temp.u(1), timestamptz '2026-03-11 10:00+08') ? md5(pg_temp.u(11)::text || 'followup'));
select pg_temp.ok('another helper does not see it', not pg_temp.listed(2, 11));
select pg_temp.ok('an admin sees a missed call by anyone', pg_temp.listed(null, 11));
select pg_temp.c(1, 12, '10:00', 'no_answer'); select pg_temp.c(1, 12, '10:05', null, 'whatsapp'); select pg_temp.c(1, 12, '17:05', null, 'whatsapp');
select pg_temp.ok('a message after the missed call keeps them listed', pg_temp.listed(1, 12));
select pg_temp.c(1, 13, '10:00', 'no_answer'); select pg_temp.c(1, 13, '17:10', 'no_answer');
select pg_temp.ok('the second call is done', not pg_temp.listed(1, 13));
select pg_temp.ok('before the second call they were listed', pg_temp.listed(1, 13, '17:00'));
select pg_temp.c(1, 14, '10:00', 'no_answer'); select pg_temp.c(2, 14, '12:00', 'talked');
select pg_temp.ok('someone else reached them', not pg_temp.listed(1, 14));
select pg_temp.c(1, 15, '15:00', 'no_answer');
select pg_temp.ok('a first call from 3 PM is not repeated', not pg_temp.listed(1, 15));
select pg_temp.c(1, 16, '10:00', null);
select pg_temp.ok('no result saved: not listed', not pg_temp.listed(1, 16));
select pg_temp.c(1, 17, '10:00', 'no_answer', 'call', d) from generate_series(-2, 0) d;
select pg_temp.ok('third day: still two calls', pg_temp.listed(1, 17));
select pg_temp.c(1, 18, '10:00', 'no_answer', 'call', d) from generate_series(-3, 0) d;
select pg_temp.ok('fourth day: stop', not pg_temp.listed(1, 18));
select pg_temp.c(1, 19, '10:00', 'no_answer', 'call', d) from generate_series(-5, 0) d; select pg_temp.c(1, 19, '18:00', 'talked', 'call', -2);
select pg_temp.ok('an answer starts the 3 days again', pg_temp.listed(1, 19));
select pg_temp.c(1, 20, '10:00', 'no_answer', 'call', 0, 'new');
select pg_temp.ok('New is not listed', not pg_temp.listed(1, 20));
select pg_temp.c(1, 21, '10:00', 'no_answer'); select pg_temp.c(1, 21, '10:20', 'wrong_number');
select pg_temp.ok('wrong number: not listed', not pg_temp.listed(1, 21));

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
create temp table b1 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', false);
create temp table b2 as select public.my_followup_board() j;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000090', false);
create temp table b3 as select public.admin_followup_board('user1') j;
reset role;
select pg_temp.ok('her board carries the list and everything it had', (select jsonb_typeof(j->'call_again') = 'array' and j ?& array['overdue', 'due_soon', 'log', 'pay', 'contract'] from b1));
select pg_temp.ok('a borrower still gets nothing', (select j = '{"allowed": false}'::jsonb from b2));
select pg_temp.ok('the admin view carries it too', (select jsonb_typeof(j->'call_again') = 'array' and j->>'viewing' = 'user1' from b3));
select pg_temp.ok('nobody outside can call the inner function', not has_function_privilege('authenticated', 'app_private.followup_call_again(uuid, timestamptz)', 'execute'));
select name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

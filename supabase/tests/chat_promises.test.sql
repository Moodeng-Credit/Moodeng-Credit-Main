-- Tests for 20261229170000_chat_promises.sql. Run with supabase/tests/chat_promises.sh. Expected last line "N/N passed".
-- Made-up people and numbers only.
\set ON_ERROR_STOP 1
\if :{?stand_ins}
-- Whatever the older tests' stand-ins do not have yet.
create table if not exists public.messenger_contacts (contact_id text primary key, user_id uuid, last_seen_at timestamptz);
alter table public.messenger_contacts add column if not exists last_seen_at timestamptz;
alter table public.loans add column if not exists offplatform_settled_at timestamptz;
\endif
\if :{?run_tests}
begin;
create temp table results (name text, ok boolean);
grant all on results to public;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n int) returns text language sql immutable as $$ select md5(pg_temp.u(n)::text || 'followup') $$;
create function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$ insert into results values (p_name, coalesce(p_ok, false)) $$;
create function pg_temp.me(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create function pg_temp.fails(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then return sqlstate = p_code; end $$;
create function pg_temp.loan(n int, p_in int, p_funded interval default '20 days') returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, due_timezone, funded_at)
  values (pg_temp.u(n), 'Lent', 'Unpaid', 15, 16.5, 0, (pg_temp.today() + p_in)::timestamp at time zone 'UTC', 'Asia/Manila', now() - p_funded) $$;
create function pg_temp.due() returns text language sql as $$ select coalesce(string_agg(d.contact_id, ',' order by d.contact_id), '') from public.chat_promises_due(12) d $$;
create function pg_temp.item(p_mid text, p_kind text, p_day date, p_ago interval, p_words text default 'words') returns jsonb language sql as $$
  select jsonb_build_object('mid', p_mid, 'kind', p_kind, 'day', p_day, 'words', p_words, 'at', now() - p_ago) $$;
create function pg_temp.save(n int, variadic p_items jsonb[]) returns int language sql as $$
  select public.chat_promises_save('c' || n, pg_temp.u(n), now(), to_jsonb(p_items)) $$;
create function pg_temp.now_of(n int) returns text language sql as $$
  select x.kind || ' ' || coalesce((x.day - pg_temp.today())::text, 'no day') from app_private.chat_promises_now() x where x.user_id = pg_temp.u(n) $$;

insert into public.users (id, username, display_name) select pg_temp.u(n), 'q' || n, 'Q' || n || ' Sample' from generate_series(300, 312) n;
update public.users set is_test = true where id = pg_temp.u(304);
insert into app_private.followup_helpers (user_id) values (pg_temp.u(300));
select pg_temp.loan(301, -3); select pg_temp.loan(302, 5); select pg_temp.loan(303, 25); select pg_temp.loan(304, -1);
select pg_temp.loan(306, -2); select pg_temp.loan(307, -2); select pg_temp.loan(308, -2, '2 hours');
update public.loans set repayment_status = 'Paid', repaid_amount = 16.5 where borrower_user_id = pg_temp.u(307);
insert into public.messenger_contacts (contact_id, user_id, last_seen_at)
select 'c' || n, pg_temp.u(n), now() - case n when 306 then interval '1 minute' when 308 then interval '3 hours' else interval '10 minutes' end from generate_series(301, 308) n;

-- the switch, and who
select pg_temp.ok('no row = off', pg_temp.due() = '');
insert into public.telegram_bot_settings (key, value) values ('chat_promises_since', 'off');
select pg_temp.ok('not a time = off', pg_temp.due() = '');
update public.telegram_bot_settings set value = (now() - interval '1 day')::text where key = 'chat_promises_since';
-- 303 due in 25 days, 304 test, 305 no loan, 306 still writing, 307 paid, 308 wrote before this loan
select pg_temp.ok('late or due within a week, quiet, a loan still open', pg_temp.due() = 'c301,c302');
select pg_temp.ok('reads from the switch on, and knows the due day', (select read_to = now() - interval '1 day' and due_on = pg_temp.today() - 3 from public.chat_promises_due() where contact_id = 'c301'));
select pg_temp.ok('a try ignores the switch and how far it read', (select string_agg(contact_id, ',' order by contact_id) from public.chat_promises_due(12, array['c301', 'c303', 'c307'], now() - interval '2 days')) = 'c301,c303');

-- saving
select pg_temp.ok('saved once', pg_temp.save(301, pg_temp.item('m1', 'will_pay', pg_temp.today() + 1, '5 hours', ' bukas ')) = 1 and pg_temp.save(301, pg_temp.item('m1', 'will_pay', pg_temp.today() + 1, '5 hours')) = 0);
select pg_temp.ok('read = not due again', pg_temp.due() = 'c302');
select pg_temp.ok('kept with the loan, words tidy', (select words = 'bukas' and loan_id = (select id from public.loans where borrower_user_id = pg_temp.u(301)) from public.chat_promises where mid = 'm1'));
select pg_temp.ok('nothing about paying is fine', public.chat_promises_save('c302', pg_temp.u(302), now(), '[]') = 0 and public.chat_promises_save('c302', pg_temp.u(302), now(), null) = 0);
select pg_temp.ok('bad ones are left out', pg_temp.save(302, pg_temp.item('m9', 'x', null, '1 hour'), pg_temp.item('', 'will_pay', null, '1 hour'), pg_temp.item('m8', 'will_pay', null, '1 hour', ' ')) = 0);
select pg_temp.ok('chat moved to another account, a paid loan, or words from before the loan: not saved',
  public.chat_promises_save('c301', pg_temp.u(302), now(), jsonb_build_array(pg_temp.item('m7', 'will_pay', null, '1 hour'))) = 0
  and pg_temp.save(307, pg_temp.item('m6', 'will_pay', null, '1 hour')) = 0 and pg_temp.save(308, pg_temp.item('m5', 'will_pay', null, '3 hours')) = 0);

-- what counts now
select pg_temp.ok('the day they said', pg_temp.now_of(301) = 'will_pay 1');
select pg_temp.save(301, pg_temp.item('m2', 'will_pay', null, '4 hours'));
select pg_temp.ok('"yes I will" keeps the day', pg_temp.now_of(301) = 'will_pay 1');
select pg_temp.save(301, pg_temp.item('m3', 'cant_yet', pg_temp.today(), '3 hours'));
select pg_temp.ok('then they can''t: no day', pg_temp.now_of(301) = 'cant_yet no day');
select pg_temp.save(301, pg_temp.item('m4', 'will_pay', null, '2 hours'));
select pg_temp.ok('and the old day does not come back', pg_temp.now_of(301) = 'will_pay no day');
select pg_temp.save(301, pg_temp.item('m10', 'will_pay', pg_temp.today() + 4, '1 hour'));
select pg_temp.ok('a new day counts', pg_temp.now_of(301) = 'will_pay 4');
select pg_temp.save(302, pg_temp.item('m11', 'says_paid', null, '1 hour'));
select pg_temp.ok('"I paid" changes no loan', (select repayment_status::text = 'Unpaid' and repaid_amount = 0 from public.loans where borrower_user_id = pg_temp.u(302)));

-- failing
select pg_temp.ok('first try counts', public.chat_promises_failed('c306', now() - interval '1 day', now()) = 1);
select pg_temp.ok('then it waits', (select retry_at > now() from public.chat_promise_reads where contact_id = 'c306'));
do $$ begin for i in 1..5 loop perform public.chat_promises_failed('c306', now() - interval '1 day', now()); end loop; end $$;
select pg_temp.ok('six times = left alone', (select read_to = now() and tries = 0 and retry_at is null from public.chat_promise_reads where contact_id = 'c306'));

-- the pages
select pg_temp.me(300);
select pg_temp.ok('the helper sees the day', (select (j -> 'promises' -> pg_temp.k(301) ->> 'day')::date = pg_temp.today() + 4 and j -> 'promises' -> pg_temp.k(302) ->> 'kind' = 'says_paid'
  and j ?& array['overdue', 'extend', 'stuck', 'open_calls', 'mahjid'] from public.my_followup_board() j));
select pg_temp.ok('and never their words', (select (j -> 'promises')::text !~ 'words' from public.my_followup_board() j));
select pg_temp.ok('nothing is counted as a contact of the helper', not exists (select 1 from app_private.followup_contacts where borrower_user_id in (pg_temp.u(301), pg_temp.u(302))));
select pg_temp.ok('the admin list is for admins', pg_temp.fails('select * from public.admin_chat_promises()', '42501'));
update public.loans set repayment_status = 'Paid', repaid_amount = 16.5 where borrower_user_id = pg_temp.u(301);
select pg_temp.ok('paid = off the lists', pg_temp.now_of(301) is null and not (select j -> 'promises' ? pg_temp.k(301) from public.my_followup_board() j));

-- who may
select pg_temp.ok('nobody signed in can use the server''s part', not has_function_privilege('authenticated', 'public.chat_promises_due(integer, text[], timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.chat_promises_save(text, uuid, timestamptz, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.admin_chat_promises()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_promises()', 'execute')
  and not has_table_privilege('authenticated', 'public.chat_promises', 'select')
  and not has_table_privilege('anon', 'public.chat_promise_reads', 'select'));
select pg_temp.ok('the server can', has_function_privilege('service_role', 'public.chat_promises_save(text, uuid, timestamptz, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.chat_promises_due(integer, text[], timestamptz)', 'execute'));
-- An admin (the stand-in of the older tests asks app_private.is_moodeng_admin()).
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select true $$;
select pg_temp.ok('an admin reads the words', (select string_agg(kind || ':' || words, ',') from public.admin_chat_promises()) = 'says_paid:words');
select pg_temp.ok('and sees the days on a helper''s page', (select j -> 'promises' ? pg_temp.k(302) from public.admin_followup_board('q300') j));
select 'FAILED: ' || name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
rollback;
\endif

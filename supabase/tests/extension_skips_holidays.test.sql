-- Tests for 20261231234000_extension_skips_holidays.sql. Run with supabase/tests/extension_skips_holidays.sh (the
-- made-up people come from paid_extension.test.sql). Expected: "N/N passed".
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.u(n)::text, ''), false) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.due_on(p_loan uuid) returns date language sql as $$
  select (due_date at time zone 'Asia/Manila')::date from public.loans where id = p_loan $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
-- As the app: the signed in person, with the app's own role.
create or replace function pg_temp.app(p_user int, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(p_user);
  set local role authenticated;
  execute 'select to_jsonb(' || p_sql || ')' into v;
  reset role;
  return v;
exception when others then
  return jsonb_build_object('error', sqlstate, 'text', sqlerrm);
end $$;
create or replace function pg_temp.sign(p_user int, p_loan uuid, p_kind text, p_fee numeric, p_owed numeric, p_name text, p_lang text default 'en', p_seen date default null) returns jsonb language sql as $$
  select pg_temp.app(p_user, format('public.sign_my_extension(%L, %L, %L, %L, %L, %L, %L, %L)', p_loan, p_kind, coalesce(p_seen, pg_temp.due_on(p_loan)), p_fee, p_owed, 'pay_late', p_name, p_lang)) $$;
create or replace function pg_temp.offer(p_user int, p_loan uuid) returns jsonb language sql as $$
  select pg_temp.app(p_user, 'public.reminder_answer_state()') -> 'paid' -> p_loan::text $$;
create or replace function pg_temp.n(p_loan uuid) returns text language sql as $$
  select (select count(*) from public.loan_paid_extensions where loan_id = p_loan) || ' ' || (select count(*) from public.loan_extension_contracts where loan_id = p_loan) $$;
select pg_temp.sw('paid_extension', 'on'), pg_temp.sw('reminder_answers', 'on'), pg_temp.sw('move_due_date', 'off');

-- A week from Pia's due day is a holiday and the day after is her birthday; a month from it is a holiday too.
insert into app_private.bank_holidays values ('PHL', pg_temp.due_on(pg_temp.l(100)) + 7, 'Test Day'), ('PHL', pg_temp.due_on(pg_temp.l(100)) + 30, 'Test Day');
update public.kyc_identities set date_of_birth = (pg_temp.due_on(pg_temp.l(100)) + 8 - interval '28 years')::date where user_id = pg_temp.u(60);
create temp table was as select pg_temp.due_on(pg_temp.l(100)) d;

select pg_temp.check('the week they see: 9 days, same $1 fee', (o -> 'week' ->> 'days')::int = 9 and (o -> 'week' ->> 'new_due_on')::date = d + 9
    and (o -> 'week' ->> 'fee')::numeric = 1 and (o -> 'week' ->> 'owed_after')::numeric = 23, o::text) from (select pg_temp.offer(60, pg_temp.l(100)) o, d from was) x;
select pg_temp.check('the month still offered past the 30-day cap: 31 days, same $3 fee', (o -> 'month' ->> 'days')::int = 31 and (o -> 'month' ->> 'new_due_on')::date = d + 31
    and (o -> 'month' ->> 'fee')::numeric = 3, o::text) from (select pg_temp.offer(60, pg_temp.l(100)) o, d from was) x;
select pg_temp.check('the contract says the same days and date', t like '%I ask for 9 more days to pay%' and t like '%' || app_private.contract_day('en', d + 9) || '%', t)
  from (select pg_temp.app(60, format('public.my_extension_contract(%L, %L)', pg_temp.l(100), 'week')) ->> 'en' t, d from was) x;
select pg_temp.check('the team sees and gets the same', (q -> 'week' ->> 'days')::int = 9 and (q -> 'week' ->> 'new_due_on')::date = d + 9 and (q -> 'month' ->> 'past_days')::int = 31, q::text)
  from (select pg_temp.app(7, format('public.admin_paid_extension_quote(%L)', pg_temp.l(100))) q, d from was) x;
select pg_temp.check('signed: extended', r ->> 'status' = 'extended' and (r ->> 'days')::int = 9, r::text) from (select pg_temp.sign(60, pg_temp.l(100), 'week', 1, 23, 'Pia Cruz') r) x;
select pg_temp.check('the loan, the history and the contract hold that date', pg_temp.due_on(pg_temp.l(100)) = d + 9
    and (select c.new_due_on from public.loan_extension_contracts c where c.loan_id = pg_temp.l(100)) = d + 9
    and (select e.days_extended from public.loan_extensions e where e.loan_id = pg_temp.l(100) and e.source = 'borrower_paid') = 9
    and (select p.days from public.loan_paid_extensions p where p.loan_id = pg_temp.l(100)) = 9) from was;

-- The team's own button on another loan.
truncate was; insert into was select pg_temp.due_on(pg_temp.l(102));
insert into app_private.bank_holidays select 'PHL', d + 7, 'Test Day' from was on conflict do nothing;
select pg_temp.check('the team''s paid week skips it too', (r ->> 'days_extended')::int = 8 and pg_temp.due_on(pg_temp.l(102)) = d + 8, r::text)
  from (select pg_temp.app(7, format('public.admin_extend_loan_paid(%L, %L)', pg_temp.l(102), 'week')) r, d from was) x;

select 'NOT OK ' || name || '  ' || coalesce(detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

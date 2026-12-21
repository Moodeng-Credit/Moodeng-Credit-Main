-- Tests for 20261221140000_followup_calls_due.sql (who is due today and in the next 2 days on the helper's "Calls" tab).
-- Run with supabase/tests/followup_calls_due.sh. Expected last line "N/N passed". Made-up people and numbers only.
\if :{?stand_ins}
-- What the follow-up migrations read on top of the call page's stand-ins (copied from followup_board.test.sql).
alter table public.users alter column is_test set default false, add column facebook_profile_url text, add column facebook_contact text,
  add column wallet_address text, add column created_at timestamptz not null default now();
alter table public.loans alter column id set default gen_random_uuid(), alter column is_test set default false, add column loan_amount numeric,
  add column refunded_at timestamptz, add column funded_at timestamptz, add column repaid_at timestamptz,
  add column repayment_schedule_late_at timestamptz, add column market text, add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
create table public.withdrawals (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid not null, amount numeric not null,
  created_at timestamptz default now());
create table public.admins (user_id uuid primary key);
create table public.loan_extensions (
  id uuid primary key default gen_random_uuid(), loan_id uuid not null, previous_due_date timestamptz not null,
  new_due_date timestamptz not null, days_extended integer not null default 0, created_at timestamptz not null default now());
-- The deadline functions, copied from the live definitions (20261116120000, 20261117090000 simplified).
create or replace function app_private.is_usable_timezone(p_zone text) returns boolean language sql stable as $$
  select p_zone is not null and p_zone !~* '^(utc|gmt|etc/)' and p_zone ~ '^[A-Za-z]+/[A-Za-z0-9_+\-/]+$' $$;
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql stable as $$
  select (p_day + 1)::timestamp
    at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end) $$;
create or replace function app_private.loan_next_part_due_at(p_loan public.loans, p_repaid numeric) returns timestamptz
language plpgsql stable as $$
declare part jsonb; cumulative numeric := 0;
begin
  if p_loan.repayment_schedule is null or jsonb_typeof(p_loan.repayment_schedule) <> 'array' then return null; end if;
  for part in select value from jsonb_array_elements(p_loan.repayment_schedule) loop
    cumulative := cumulative + coalesce((part ->> 'amount')::numeric, 0);
    if coalesce(p_repaid, 0) + 0.005 < cumulative then
      return app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone);
    end if;
  end loop;
  return null;
exception when others then return null;
end $$;
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable as $$
  select coalesce(app_private.loan_next_part_due_at(p_loan, p_loan.repaid_amount),
    app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone)) $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
create or replace function pg_temp.names() returns text language sql as $$
  select coalesce(string_agg((r->>'kind') || ':' || (r->>'username'), ',' order by n), '')
    from jsonb_array_elements(public.followup_call_list()->'rows') with ordinality x(r, n) $$;
create or replace function pg_temp.row_of(n int) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.followup_call_list()->'rows') r where r->>'user_id' = pg_temp.u(n)::text $$;
create or replace function pg_temp.refused(p_loan uuid, p_outcome text, p_code text) returns boolean language plpgsql as $$
begin perform public.call_queue_mark(p_loan, p_outcome, null, null); return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.loan(n int, p_user int, p_due int, p_tz text default null) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, due_timezone, funded_at, created_at)
  values (pg_temp.l(n), pg_temp.u(p_user), 'Lent', 'Unpaid', 20, 20 + n % 10, 0, pg_temp.d(p_due), p_tz, now() - interval '20 days', now() - interval '20 days') $$;

-- Start from only these people: the stand-ins' own loans are closed, except Ben's (late and silent) and Ana's 2-day loan.
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '60 days'
 where id not in (pg_temp.l(5), pg_temp.l(1));
update public.loans set loan_amount = 30, funded_at = now() - interval '20 days', created_at = now() - interval '20 days';
insert into public.telegram_bot_settings (key, value) values ('call_queue', 'on'), ('reminder_answers', 'on'), ('loans_due_chat_id', '-100')
  on conflict (key) do update set value = excluded.value;
insert into public.users (id, username, display_name, market, whatsapp_number, whatsapp_verified_at)
select pg_temp.u(n), nm, initcap(nm) || ' Sample', mk, '63917000' || lpad(n::text, 4, '0'), now() - interval '30 days'
from (values (60, 'helper', null), (61, 'today', 'PH'), (62, 'tomorrow', null), (63, 'two', 'PH'), (64, 'three', 'PH'), (65, 'yesterday', 'PH'),
  (66, 'hidden', 'PH'), (67, 'indo', 'ID'), (68, 'parts', 'PH'), (69, 'outsider', null)) v(n, nm, mk);
insert into app_private.followup_helpers (user_id, since, note) values (pg_temp.u(60), now() - interval '5 days', 'test');
select pg_temp.loan(61, 61, 0), pg_temp.loan(62, 62, 1), pg_temp.loan(63, 63, 2), pg_temp.loan(64, 64, 3), pg_temp.loan(65, 65, -1),
       pg_temp.loan(66, 66, 0), pg_temp.loan(67, 67, 0), pg_temp.loan(68, 68, 30), pg_temp.loan(69, 60, 1);
-- "parts": the first of two payments is due tomorrow, the loan's own last day is in 30 days
update public.loans set total_repayment_amount = 100, repayment_schedule = jsonb_build_array(
  jsonb_build_object('due', (pg_temp.today() + 1)::text, 'amount', 50), jsonb_build_object('due', (pg_temp.today() + 30)::text, 'amount', 50))
 where id = pg_temp.l(68);
insert into app_private.followup_hidden (user_id) values (pg_temp.u(66));

-- ── The team's side is untouched ──
select pg_temp.check('call page rows, list, count and nudge: not one character changed; only the tap changed',
  (select string_agg(b.f, ',') from public.base_defs b join pg_proc p on p.oid = b.f::regprocedure where p.prosrc <> b.d)
  = 'call_queue_mark(uuid,text,date,text)');
select pg_temp.as_user(7);
select pg_temp.check('admin: the call page still has only Ben', (select string_agg(r->>'username', ',') from jsonb_array_elements(public.call_queue_list()->'rows') r) = 'ben',
  public.call_queue_list()::text);
select pg_temp.check('admin: followup_call_list = call_queue_list', public.followup_call_list() = public.call_queue_list());
select pg_temp.check('admin: cannot tap a loan that is only due', pg_temp.refused(pg_temp.l(61), 'no_answer', 'P0002'));
select pg_temp.check('morning count still 1', public.call_queue_count() = 1);

-- ── Her list ──
select pg_temp.as_user(60);
select pg_temp.check('due today, tomorrow, in 2 days, soonest first, then late and silent; not day 3, not 1 day late, hidden, Indonesia or herself',
  pg_temp.names() = 'due:today,due:parts,due:tomorrow,due:ana_r,due:two,silent:ben', pg_temp.names());
select pg_temp.check('today''s row: day, days left, number, amount',
  (select (r->>'days_left')::int = 0 and r->>'due_on' = pg_temp.today()::text and r->>'phone' = '+639170000061' and (r->>'total')::numeric = 21
     and (r->>'days_late')::int = 0 and (r->>'tried')::int = 0 from pg_temp.row_of(61) r), pg_temp.row_of(61)::text);
select pg_temp.check('two payments: the first one''s day, with the schedule for the amount',
  (select (r->>'days_left')::int = 1 and r->>'due_on' = (pg_temp.today() + 1)::text and jsonb_array_length(r->'schedule') = 2 from pg_temp.row_of(68) r));
select pg_temp.check('same people, day and days left as her Soon cards',
  (select jsonb_agg(jsonb_build_array(r->>'username', r->>'due_on', r->>'days_left') order by r->>'username')
     from jsonb_array_elements(public.followup_call_list()->'rows') r where r->>'kind' = 'due')
  = (select jsonb_agg(jsonb_build_array(r->>'username', r->>'due_date', r->>'days_left') order by r->>'username')
     from jsonb_array_elements(public.my_followup_board()->'due_soon') r where (r->>'days_left')::int <= 2));

-- ── Her taps ──
select public.call_queue_mark(pg_temp.l(61), 'no_answer') as r \gset
select pg_temp.check('no answer: saved, gone for today, one contact on her Soon list', :'r' = 'saved' and pg_temp.row_of(61) is null
  and (select count(*) = 1 and min(list) = 'soon' and min(result) = 'no_answer' from app_private.followup_contacts where borrower_user_id = pg_temp.u(61)));
update public.call_outcomes set created_at = now() - interval '1 day' where user_id = pg_temp.u(61);
update app_private.followup_contacts set created_at = now() - interval '1 day' where borrower_user_id = pg_temp.u(61);
select pg_temp.check('no answer yesterday: back, tried 1 time', (pg_temp.row_of(61)->>'tried')::int = 1, pg_temp.row_of(61)::text);
select public.call_queue_mark(pg_temp.l(62), 'reached', pg_temp.today() + 1, 'payday') as r \gset
select pg_temp.check('reached: saved, off the list, one contact', :'r' = 'saved' and pg_temp.row_of(62) is null
  and (select count(*) = 1 from app_private.followup_contacts where borrower_user_id = pg_temp.u(62)));
update public.call_outcomes set created_at = now() - interval '1 day' where user_id = pg_temp.u(62);
update app_private.followup_contacts set created_at = now() - interval '1 day' where borrower_user_id = pg_temp.u(62);
select pg_temp.check('still off the next day, the promised day has not passed', pg_temp.row_of(62) is null);
select public.call_queue_mark(pg_temp.l(63), 'wrong_number') as r \gset
select pg_temp.check('wrong number: the row stays without a number', :'r' = 'saved'
  and (select r->>'phone_wrong' = 'true' and r->>'phone' is null from pg_temp.row_of(63) r), pg_temp.row_of(63)::text);
select public.call_queue_number_right(pg_temp.u(63)) as r \gset
select pg_temp.check('undo: the number is back', :'r' = 'saved' and pg_temp.row_of(63)->>'phone' = '+639170000063', pg_temp.row_of(63)::text);
select public.log_followup_contact(md5(pg_temp.u(68)::text || 'followup'), 'whatsapp', 'soon') is not null as ok \gset
select pg_temp.check('contacted today from her Soon tab: not on Calls again today', :'ok' and pg_temp.row_of(68) is null);
select pg_temp.check('refused: due in 3 days, hidden, Indonesia', pg_temp.refused(pg_temp.l(64), 'no_answer', 'P0002')
  and pg_temp.refused(pg_temp.l(66), 'no_answer', 'P0002') and pg_temp.refused(pg_temp.l(67), 'no_answer', 'P0002'));

-- ── One row per person ──
select pg_temp.loan(70, 5, 1);
select pg_temp.check('late and also due tomorrow: one row, late', (select count(*) = 1 and min(r->>'kind') = 'silent'
  from jsonb_array_elements(public.followup_call_list()->'rows') r where r->>'user_id' = pg_temp.u(5)::text), pg_temp.names());
select public.call_queue_mark(pg_temp.l(5), 'no_answer') as r \gset
select pg_temp.check('no answer on the late loan does not bring them back as due', :'r' = 'saved' and pg_temp.row_of(5) is null, pg_temp.names());
update public.loans set repayment_status = 'Paid', repaid_at = now() where id = pg_temp.l(1);
select pg_temp.check('paid: gone', pg_temp.row_of(1) is null);

-- ── Who and when ──
select pg_temp.as_user(69);
select pg_temp.check('someone else: not allowed, nothing', public.followup_call_list() = '{"allowed": false, "on": false, "rows": []}'::jsonb);
select pg_temp.check('someone else cannot tap', pg_temp.refused(pg_temp.l(61), 'no_answer', '42501'));
select pg_temp.as_user(60);
update public.telegram_bot_settings set value = 'off' where key = 'call_queue';
select pg_temp.check('switch off: no rows', public.followup_call_list() = '{"allowed": true, "on": false, "rows": []}'::jsonb);
select pg_temp.check('the new pieces cannot be called from the app', not has_function_privilege('authenticated', 'app_private.followup_due_loans(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_due_rows(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.call_queue_mark(uuid, text, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.followup_call_list()', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

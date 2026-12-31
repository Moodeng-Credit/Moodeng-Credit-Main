-- Tests for 20261221170000_request_status_card.sql (the borrower's own "Your request" card).
-- Run with supabase/tests/request_status_card.sh. Expected last line "N/N passed". Made-up people and numbers only.
\if :{?stand_ins}
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema auth; create schema app_private;
grant usage on schema auth, public to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select false $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id uuid primary key, is_test boolean, market text, loan_access_status text default 'approved');
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text default 'Requested', loan_amount numeric default 20,
  total_repayment_amount numeric default 23, reason text default 'Electric bill', due_date timestamptz default now() + interval '14 days',
  due_timezone text, is_test boolean default false, on_hold_since timestamptz, on_hold_reason text, funded_at timestamptz,
  created_at timestamptz not null default now());
-- Simplified from the live one: the end of the due day, Manila time.
create function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable as $$
  select (((p_loan.due_date at time zone 'UTC')::date + 1)::timestamp at time zone 'Asia/Manila') $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to public;
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.at_user(n int) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false);
  execute 'set local role authenticated';
  v := public.my_request_status();
  execute 'reset role';
  return v;
end $$;
create function pg_temp.sw(p text) returns void language sql as $$ update public.telegram_bot_settings set value = p where key = 'request_status_card' $$;
create function pg_temp.hold(n int, p text) returns void language sql as $$
  update public.loans set on_hold_reason = p, on_hold_since = case when p is null then null else now() end where borrower_user_id = pg_temp.u(n) $$;

insert into public.users (id, is_test, market, loan_access_status) values
  (pg_temp.u(1), false, 'PH', 'approved'), (pg_temp.u(2), false, null, 'approved'), (pg_temp.u(3), true, 'PH', 'approved'),
  (pg_temp.u(4), false, 'ID', 'approved'), (pg_temp.u(5), false, 'PH', 'rejected'), (pg_temp.u(6), false, 'PH', 'approved'),
  (pg_temp.u(7), false, 'PH', 'approved');
insert into public.loan_request_drafts (user_id, amount, repay, reason, due_date, stopped_at)
  select pg_temp.u(n), 30, 34, 'Internet bill', '2027-01-10', 'papers' from unnest(array[1, 3, 4, 5]) n;

-- the switch
select pg_temp.check('starts off', (select value from public.telegram_bot_settings where key = 'request_status_card') = 'off');
select pg_temp.check('off: nothing', pg_temp.at_user(1) = '{"on": false}');
select pg_temp.sw('test');
select pg_temp.check('any other word is off', pg_temp.at_user(1) = '{"on": false}');
select pg_temp.sw('"on"');
select pg_temp.check('quoted on is on', pg_temp.at_user(1)->>'on' = 'true');
select pg_temp.sw('on');

-- who
select pg_temp.check('signed out: nothing', pg_temp.at_user(null) = '{"on": false}');
select pg_temp.check('a test account: nothing', pg_temp.at_user(3) = '{"on": false}');
select pg_temp.check('Indonesia: nothing', pg_temp.at_user(4) = '{"on": false}');
select pg_temp.check('turned down: no card, and nothing said about why', pg_temp.at_user(5) = '{"on": true, "stage": null}');
select pg_temp.check('nobody we know: nothing', pg_temp.at_user(99) = '{"on": false}');
select pg_temp.check('nothing in motion', pg_temp.at_user(2) = '{"on": true, "stage": null}');
do $$ begin
  begin
    set local role anon; perform public.my_request_status(); reset role;
    perform pg_temp.check('signed-out visitors may not call it', false);
  exception when insufficient_privilege then reset role; perform pg_temp.check('signed-out visitors may not call it', true); end;
end $$;

-- the unsent one
select pg_temp.check('the unsent request comes back', (select v->>'stage' = 'draft' and (v->>'amount')::numeric = 30 and (v->>'repay')::numeric = 34
  and v->>'reason' = 'Internet bill' and v->>'due_date' = '2027-01-10' and v->>'stopped_at' = 'papers' from (select pg_temp.at_user(1) v) x));
select pg_temp.check('only their own', pg_temp.at_user(2)->>'stage' is null);
update public.loan_request_drafts set stopped_at = 'video_answers' where user_id = pg_temp.u(1);
select pg_temp.check('the video questions count', pg_temp.at_user(1)->>'stopped_at' = 'video_answers');
update public.loan_request_drafts set stopped_at = 'terms' where user_id = pg_temp.u(1);
-- (since 20261231080000 it comes back with "card": false)
select pg_temp.check('stopped on the first screen: no card', pg_temp.at_user(1)->>'stage' is null or pg_temp.at_user(1)->>'card' = 'false');
update public.loan_request_drafts set stopped_at = 'papers', updated_at = now() - interval '8 days' where user_id = pg_temp.u(1);
select pg_temp.check('a week old: no card', pg_temp.at_user(1)->>'stage' is null);
update public.loan_request_drafts set updated_at = now() - interval '1 hour', amount = null where user_id = pg_temp.u(1);
select pg_temp.check('no amount: no card', pg_temp.at_user(1)->>'stage' is null);
update public.loan_request_drafts set amount = 30 where user_id = pg_temp.u(1);
insert into public.loans (borrower_user_id, loan_status, funded_at) values (pg_temp.u(1), 'Lent', now());
select pg_temp.check('a loan came after it: no card', pg_temp.at_user(1)->>'stage' is null);
delete from public.loans;
update public.loan_request_drafts set sent_at = null, loan_id = null, updated_at = now() where user_id = pg_temp.u(1);
insert into public.loans (borrower_user_id, loan_status, funded_at, created_at) values (pg_temp.u(1), 'Lent', now() - interval '9 days', now() - interval '9 days');
update public.loan_request_drafts set sent_at = null, loan_id = null where user_id = pg_temp.u(1);
select pg_temp.check('an older loan does not hide it', pg_temp.at_user(1)->>'stage' = 'draft');

-- the sent one
insert into public.loans (borrower_user_id) values (pg_temp.u(1)), (pg_temp.u(6));
select pg_temp.check('sending makes it the sent one', (select v->>'stage' = 'sent' and v->'hold' = 'null'::jsonb and (v->>'amount')::numeric = 20
  and v ? 'loan_id' from (select pg_temp.at_user(1) v) x));
select pg_temp.check('the draft is marked sent', (select sent_at is not null from public.loan_request_drafts where user_id = pg_temp.u(1)));
do $$
declare c text[];
begin
  foreach c slice 1 in array array[['awaiting_proof','info'],['over_cap','amount'],['awaiting_call','call'],['no_show','missed_call'],['something_new','checking']] loop
    perform pg_temp.hold(6, c[1]);
    perform pg_temp.check(c[1] || ' reads as ' || c[2], pg_temp.at_user(6)->>'hold' = c[2] and pg_temp.at_user(6)::text not like '%' || c[1] || '%');
  end loop;
end $$;
select pg_temp.hold(6, null);
select pg_temp.check('no hold', pg_temp.at_user(6)->'hold' = 'null'::jsonb);
select pg_temp.hold(6, 'team_hidden');
select pg_temp.check('hidden quietly: no card, so nothing untrue is said', pg_temp.at_user(6) = '{"on": true, "stage": null}');
select pg_temp.hold(6, 'risk_stop');
select pg_temp.check('a risk stop is just as quiet: no card', pg_temp.at_user(6) = '{"on": true, "stage": null}');
update public.loans set on_hold_since = null, on_hold_reason = 'rebooked' where borrower_user_id = pg_temp.u(6);
select pg_temp.check('a released hold is no hold', pg_temp.at_user(6)->'hold' = 'null'::jsonb);
select pg_temp.hold(6, 'not_sent');
select pg_temp.check('not going to moo-lenders: no card', pg_temp.at_user(6) = '{"on": true, "stage": null}');
select pg_temp.hold(6, 'id_payout_in_progress');
select pg_temp.check('being paid out: no card', pg_temp.at_user(6) = '{"on": true, "stage": null}');
select pg_temp.hold(6, null);
update public.loans set due_date = now() - interval '3 days' where borrower_user_id = pg_temp.u(6);
select pg_temp.check('its due day is over: no card', pg_temp.at_user(6)->>'stage' is null);
update public.loans set due_date = now() + interval '9 days', created_at = now() - interval '8 days' where borrower_user_id = pg_temp.u(6);
select pg_temp.check('expired off the board: no card', pg_temp.at_user(6)->>'stage' is null);
update public.loans set created_at = now(), loan_status = 'Lent', funded_at = now() where borrower_user_id = pg_temp.u(6);
select pg_temp.check('funded: the card goes away', pg_temp.at_user(6)->>'stage' is null);
insert into public.loans (borrower_user_id, is_test) values (pg_temp.u(7), true);
select pg_temp.check('a test loan is not one', pg_temp.at_user(7)->>'stage' is null);

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif

-- Behaviour test for 20261216110000_household_links.sql, on a throwaway database:
--   1. this file (stand-ins)   2. the migration   3. this file with -v run_tests=1. Everyone here is made up.
\set ON_ERROR_STOP 1
\if :{?run_tests}
begin;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
-- "02 i" = account 2, i_said; "t" = they_said; "s" = same_name; "v" = tied by linked_accounts
create or replace function pg_temp.home(n int) returns text language sql as $$
  select coalesce(string_agg(right(x ->> 'user_id', 2) || ' ' || concat(case when (x ->> 'i_said')::boolean then 'i' end, case when (x ->> 'they_said')::boolean then 't' end,
           case when (x ->> 'same_name')::boolean then 's' end, case when jsonb_array_length(x -> 'via') > 0 then 'v' end), ',' order by x ->> 'user_id'), '')
    from jsonb_array_elements(public.household_links(pg_temp.u(n)) -> 'links') x $$;
create or replace function pg_temp.one(n int, k text) returns text language sql as $$ select public.household_links(pg_temp.u(n)) -> 'links' -> 0 ->> k $$;

insert into public.users (id, username, display_name, facebook_name, loan_access_status) values
  (pg_temp.u(1), 'newone', 'New Person', null, 'none'), (pg_temp.u(2), 'oldone', 'oldone', 'Te Ster', 'approved'), (pg_temp.u(3), 'third', 'Third Party', null, 'none');
select pg_temp.ck('nobody', pg_temp.home(1), '');
savepoint s;
update public.users set household_declared = true, household_declared_who = ' te  STER ' where id = pg_temp.u(1);
select pg_temp.ck('named, one account: counts without a link', pg_temp.home(1), '02 i');
select pg_temp.ck('seen from the other side', pg_temp.home(2), '01 t');
insert into public.links values (pg_temp.u(1), pg_temp.u(2), 'same home internet'), (pg_temp.u(2), pg_temp.u(1), 'same home internet');
select pg_temp.ck('named and linked', pg_temp.home(1), '02 iv');
update public.users set facebook_name = 'Te Ster' where id = pg_temp.u(3);
select pg_temp.ck('two of that name: only the linked one', pg_temp.home(1), '02 iv');
delete from public.links;
select pg_temp.ck('two of that name, no link: neither', pg_temp.home(1), '');
select pg_temp.ck('what they typed is kept', public.household_links(pg_temp.u(1)) ->> 'said', 'te  STER');
rollback to s;
update public.users set household_declared = true, household_declared_who = 'new person' where id = pg_temp.u(1);
select pg_temp.ck('own name is nobody', pg_temp.home(1) || (public.household_links(pg_temp.u(1)) ->> 'self'), 'true');
update public.users set household_declared_who = 'person  NEW' where id = pg_temp.u(1);
select pg_temp.ck('own name, other order', public.household_links(pg_temp.u(1)) ->> 'self', 'true');
update public.users set household_declared_who = 'Other Person' where id = pg_temp.u(1);
select pg_temp.ck('same surname is not them', public.household_links(pg_temp.u(1)) ->> 'self', 'false');
update public.users set household_declared_who = 'person' where id = pg_temp.u(1);
select pg_temp.ck('one word is not enough', public.household_links(pg_temp.u(1)) ->> 'self', 'false');
select pg_temp.ck('empty account', public.household_links(pg_temp.u(1)) ->> 'started', 'false');
update public.users set household_declared_who = 'new person' where id = pg_temp.u(1);
update public.users set display_name = 'New Person' where id = pg_temp.u(3);
insert into public.links values (pg_temp.u(1), pg_temp.u(3), 'same home internet');
select pg_temp.ck('own name, linked twin: a second account, not a housemate', pg_temp.home(1), '03 sv');
rollback to s;
update public.users set household_declared = false, household_declared_who = 'Te Ster' where id = pg_temp.u(1);
select pg_temp.ck('answered no', pg_temp.home(1), '');
rollback to s;
update public.users set household_declared = true, household_declared_who = 'Bo' where id = pg_temp.u(1);
update public.users set facebook_name = 'Bo' where id = pg_temp.u(2);
select pg_temp.ck('too short to match', pg_temp.home(1), '');
rollback to s;
insert into public.links values (pg_temp.u(1), pg_temp.u(2), 'same home internet');
insert into public.referral_codes values (pg_temp.u(2), true, 12, false);
select pg_temp.ck('affiliate on the same internet: left out', pg_temp.home(1), '');
update public.users set household_declared = true, household_declared_who = 'oldone' where id = pg_temp.u(1);
select pg_temp.ck('affiliate they named: kept', pg_temp.home(1), '02 iv');
rollback to s;
insert into public.links values (pg_temp.u(1), pg_temp.u(2), 'same home internet');
insert into public.loans (borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, due_date, created_at) values
  (pg_temp.u(2), 10, 11, 11, 'Lent', 'Paid', now() - interval '60 days', now() - interval '30 days', now() - interval '60 days'),
  (pg_temp.u(2), 20, 22, 2, 'Lent', 'Partial', now(), now() + interval '20 days', now()),
  (pg_temp.u(2), 30, 33, 0, 'Requested', 'Unpaid', null, now() + interval '20 days', now()),
  (pg_temp.u(2), 99, 99, 0, 'Requested', 'Unpaid', null, now(), now() - interval '90 days');
select pg_temp.ck('loans', concat_ws('/', pg_temp.one(1, 'funded'), pg_temp.one(1, 'on_time'), pg_temp.one(1, 'late'), pg_temp.one(1, 'owed'), pg_temp.one(1, 'overdue'), pg_temp.one(1, 'requested')), '2/1/0/20/false/30');
select pg_temp.ck('approved is not applying', pg_temp.one(1, 'applying'), 'false');
insert into public.links values (pg_temp.u(2), pg_temp.u(1), 'same home internet');
insert into public.pre_screenings values (pg_temp.u(1), null, now());
select pg_temp.ck('applying', pg_temp.one(2, 'applying'), 'true');
update public.pre_screenings set team_decision = 'not_fit';
select pg_temp.ck('turned down is not applying', pg_temp.one(2, 'applying'), 'false');
rollback to s;
update public.users set user_role = 'lender' where id = pg_temp.u(2);
insert into public.links values (pg_temp.u(1), pg_temp.u(2), 'same home internet');
select pg_temp.ck('lenders are left out', pg_temp.home(1), '');
rollback to s;
select pg_temp.ck('signed-in people cannot call it', (has_function_privilege('anon', 'public.household_links(uuid)', 'execute') or has_function_privilege('authenticated', 'public.household_links(uuid)', 'execute'))::text, 'false');
select pg_temp.ck('signed-in people cannot read the marks', (has_table_privilege('anon', 'public.household_alerts', 'select') or has_table_privilege('authenticated', 'public.household_alerts', 'select'))::text, 'false');
rollback;
\echo all passed
\else
create schema if not exists app_private;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create table public.users (id uuid primary key, username text, display_name text, facebook_name text, created_at timestamptz default now(), loan_access_status text,
  ghosted_at timestamptz, is_test boolean, user_role text default 'borrower', household_declared boolean, household_declared_who text);
create table public.loans (borrower_user_id uuid, loan_amount numeric, total_repayment_amount numeric, repaid_amount numeric, loan_status text, repayment_status text,
  funded_at timestamptz, refunded_at timestamptz, due_date timestamptz, created_at timestamptz, is_test boolean);
create table public.pre_screenings (user_id uuid, team_decision text, created_at timestamptz);
create table public.referral_codes (owner_user_id uuid, is_active boolean, current_uses int, is_ambassador boolean);
create table public.links (a uuid, b uuid, via text);
create function public.linked_accounts(p uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', b, 'via', jsonb_build_array(via), 'bad', false)), '[]'::jsonb) from public.links where a = p $$;
create function app_private.is_loan_fully_repaid(l public.loans) returns boolean language sql stable as $$ select l.repayment_status = 'Paid' $$;
create function app_private.is_loan_repaid_on_time(l public.loans) returns boolean language sql stable as $$ select l.repayment_status = 'Paid' $$;
create function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql stable as $$ select l.due_date + interval '1 day' $$;
\endif

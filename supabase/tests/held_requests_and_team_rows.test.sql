-- Tests for 20261225212010_held_requests_and_team_rows.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/held_requests_and_team_rows.test.sql; dropdb scratch
-- The functions and rules it starts from are the live texts of 25 December 2026 (checked first); the tables are small
-- stand-ins and everyone is made up. It runs the migration twice, then the tests. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
alter role service_role bypassrls;
create schema auth; create schema private; create schema app_private;
grant usage on schema public, auth, private to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
-- One text back from p_sql, asked as p_role with the account p_n (null = signed out).
create function pg_temp.ask(p_role text, p_n int, p_sql text, p_guest boolean default false) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', case when p_n is null then '' else jsonb_build_object('sub', pg_temp.u(p_n), 'is_anonymous', p_guest)::text end, true);
  execute format('set local role %I', p_role);
  execute p_sql into v;
  reset role;
  return coalesce(v, '(null)');
exception when others then
  return 'ERROR ' || sqlerrm;
end $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.loans (
  id uuid primary key default gen_random_uuid(), label text, reason text, borrower_wallet text, borrower_user_id uuid, lender_user_id uuid,
  loan_status public.loan_status default 'Requested', repayment_status public.repayment_status default 'Unpaid',
  on_hold_since timestamptz, on_hold_reason text, is_sellable boolean default false, funding_method text,
  repaid_at timestamptz, refunded_at timestamptz);
create table public.admin_account_restrictions (user_id uuid, admin_note text);
create table public.contact_verification_codes (user_id uuid, suggested_contact_name text);
alter table public.loans enable row level security;
alter table public.admin_account_restrictions enable row level security;
alter table public.contact_verification_codes enable row level security;
grant select, insert, update on all tables in schema public to anon, authenticated, service_role;

create function public.current_user_is_guest() returns boolean language sql stable set search_path to '' as $$
  SELECT COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false); $$;
-- Stand-in: account 9 is the team.
create function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(auth.uid() = '00000000-0000-0000-0000-000000000009', false) $$;
grant usage on schema app_private to authenticated;
-- Stand-in: the live one names the columns a visitor gets.
create function app_private.loan_for_visitor(l public.loans) returns public.loans language sql stable set search_path to '' as $$
  select jsonb_populate_record(null::public.loans, jsonb_build_object('id', l.id, 'reason', l.reason, 'loan_status', l.loan_status)) $$;

-- Live texts.
create or replace function public.visitor_loan_card(p_loan_id uuid)
returns setof public.loans
language sql
stable
security definer
set search_path = ''
as $$
  select c.*
  from public.loans l
  cross join lateral app_private.loan_for_visitor(l) c
  where l.id = p_loan_id
    and (
      l.loan_status = 'Requested'::public.loan_status
      or (
        l.is_sellable = true
        and l.funding_method = 'smart_contract'
        and l.loan_status = 'Lent'::public.loan_status
        and l.repayment_status is distinct from 'Paid'::public.repayment_status
        and l.repaid_at is null
        and l.refunded_at is null
      )
    );
$$;
create or replace function private.can_see_borrower_finances(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
   select auth.uid() is not null
      and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
      and (
         p_target = auth.uid()
         or app_private.is_moodeng_admin()
         or exists (
            select 1
            from public.loans l
            where l.borrower_user_id = p_target
              and (l.loan_status = 'Requested'::public.loan_status or l.lender_user_id = auth.uid())
         )
      );
$$;
create policy "users read own loans" on public.loans for select to authenticated
  using (borrower_user_id = (select auth.uid()) or lender_user_id = (select auth.uid()));
create policy "admins can read loans for admin panel" on public.loans for select to authenticated using ((select app_private.is_moodeng_admin()));
create policy "Authenticated users can create loans" on public.loans for insert to authenticated with check (borrower_user_id = (select auth.uid()));
create policy "public loan listings are readable" on public.loans for select to authenticated using (
  not (select public.current_user_is_guest()) and (loan_status = 'Requested'::public.loan_status or (is_sellable = true
    and funding_method = 'smart_contract' and loan_status = 'Lent'::public.loan_status
    and repayment_status is distinct from 'Paid'::public.repayment_status and repaid_at is null and refunded_at is null)));
create policy "admins manage account restrictions" on public.admin_account_restrictions for all to authenticated
  using ((select app_private.is_moodeng_admin())) with check ((select app_private.is_moodeng_admin()));
create policy "users can read own active restrictions" on public.admin_account_restrictions for select to authenticated
  using ((select auth.uid()) is not null and user_id = (select auth.uid()));
create policy "Service role manages verification codes" on public.contact_verification_codes for all to service_role using (true) with check (true);
create policy "Users read their own verification codes" on public.contact_verification_codes for select to authenticated using (user_id = (select auth.uid()));

select pg_temp.check('start: the functions are the live ones', (select string_agg(md5(prosrc), ' ' order by proname) from pg_proc
  where proname in ('visitor_loan_card', 'can_see_borrower_finances')) = 'cccee852a92229d3a44b48aa8030079e f413518fc12f25c3f4a42449a6def7e9');
select pg_temp.check('start: the rules are the live ones', (select string_agg(md5(replace(qual, 'public.', '')), ' ' order by tablename) from pg_policies
  where policyname in ('public loan listings are readable', 'users can read own active restrictions', 'Users read their own verification codes'))
  = 'e3c0a20cd58c855c10c9017a80c359f5 6a6b7c2a3a520c44377894171204e8d2 8b43ea8a35a3f9df597b867d011cf0f5');

-- 1 Ana: a request on hold. 2 Ben: an open one. 3 Cara: on hold with a lender already on the loan. 4 Dan: a note for sale.
-- 5 Lena, a lender with nothing here. 6 Lou, the lender on Cara's. 7 a guest. 9 the team.
insert into public.loans (id, label, reason, borrower_wallet, borrower_user_id, lender_user_id, on_hold_since, on_hold_reason) values
  (pg_temp.u(101), 'ana held', 'rice', '0xa', pg_temp.u(1), null, now(), 'awaiting_call'),
  (pg_temp.u(102), 'ben open', 'bus', '0xb', pg_temp.u(2), null, null, null),
  (pg_temp.u(103), 'cara held', 'rent', '0xc', pg_temp.u(3), pg_temp.u(6), now(), 'awaiting_proof');
insert into public.loans (id, label, reason, borrower_user_id, loan_status, is_sellable, funding_method) values
  (pg_temp.u(104), 'dan note', 'shoes', pg_temp.u(4), 'Lent', true, 'smart_contract');
insert into public.admin_account_restrictions values (pg_temp.u(1), 'note');
insert into public.contact_verification_codes values (pg_temp.u(1), 'somebody');
create function pg_temp.list(p_role text, p_n int, p_guest boolean default false) returns text language sql as $$
  select pg_temp.ask(p_role, p_n, $q$select string_agg(label, ', ' order by label) from public.loans$q$, p_guest) $$;
create function pg_temp.card(p_loan int) returns text language sql as $$
  select pg_temp.ask('anon', null, format('select reason from public.visitor_loan_card(%L)', pg_temp.u(p_loan))) $$;
create function pg_temp.fin(p_viewer int, p_borrower int) returns text language sql as $$
  select pg_temp.ask('authenticated', p_viewer, format('select private.can_see_borrower_finances(%L)', pg_temp.u(p_borrower))) $$;
select pg_temp.check('before: another account read all of them', v = 'ana held, ben open, cara held, dan note', v) from pg_temp.list('authenticated', 5) v;

\i supabase/migrations/20261225212010_held_requests_and_team_rows.sql
\i supabase/migrations/20261225212010_held_requests_and_team_rows.sql

select pg_temp.check('a lender: open requests and notes for sale, none on hold', v = 'ben open, dan note', v) from pg_temp.list('authenticated', 5) v;
select pg_temp.check('the borrower still reads their own held request, with the hold', v = 'ana held awaiting_call', v)
  from pg_temp.ask('authenticated', 1, $$select label || ' ' || on_hold_reason from public.loans where borrower_user_id = auth.uid()$$) v;
select pg_temp.check('the lender on the loan still reads it', v = 'ben open, cara held, dan note', v) from pg_temp.list('authenticated', 6) v;
select pg_temp.check('the team reads all', v = 'ana held, ben open, cara held, dan note', v) from pg_temp.list('authenticated', 9) v;
select pg_temp.check('the server reads all', v = 'ana held, ben open, cara held, dan note', v) from pg_temp.list('service_role', null) v;
select pg_temp.check('a guest reads none, as before', v = '(null)', v) from pg_temp.list('authenticated', 7, true) v;
select pg_temp.check('signed out reads none, as before', v = '(null)', v) from pg_temp.list('anon', null) v;
-- The page asks for the saved row back: a hold set while saving must not turn that into an error.
select pg_temp.check('a new request that goes on hold at once comes back to its borrower', v = 'new held', v) from pg_temp.ask('authenticated', 8,
  $$insert into public.loans (label, borrower_user_id, on_hold_since) values ('new held', auth.uid(), now()) returning label$$) v;
select pg_temp.check('the link of an open request opens, signed out', v = 'bus', v) from pg_temp.card(102) v;
select pg_temp.check('the link of a held request finds nothing', v = '(null)', v) from pg_temp.card(101) v;
select pg_temp.check('the link of a note for sale opens', v = 'shoes', v) from pg_temp.card(104) v;
select pg_temp.check('income answers: open request yes, held no', pg_temp.fin(5, 2) = 'true' and pg_temp.fin(5, 1) = 'false');
select pg_temp.check('income answers: own, the lender on the loan and the team yes', pg_temp.fin(1, 1) = 'true' and pg_temp.fin(6, 3) = 'true' and pg_temp.fin(9, 1) = 'true');
update public.loans set on_hold_since = null, on_hold_reason = null where label = 'ana held';
select pg_temp.check('hold over: others read it again', v = 'ana held, ben open, dan note' and pg_temp.fin(5, 1) = 'true' and pg_temp.card(101) = 'rice', v)
  from pg_temp.list('authenticated', 5) v;

select pg_temp.check('restrictions: the person reads none', v = '0', v) from pg_temp.ask('authenticated', 1, 'select count(*) from public.admin_account_restrictions') v;
select pg_temp.check('restrictions: the team reads and writes', v = 'note 2', v) from pg_temp.ask('authenticated', 9,
  $$update public.admin_account_restrictions set admin_note = 'note 2' where admin_note = 'note' returning admin_note$$) v;
select pg_temp.check('codes: the person reads none', v = '0', v) from pg_temp.ask('authenticated', 1, 'select count(*) from public.contact_verification_codes') v;
select pg_temp.check('codes: the server reads them', v = '1', v) from pg_temp.ask('service_role', null, 'select count(*) from public.contact_verification_codes') v;
select pg_temp.check('rights and search path kept', has_function_privilege('anon', 'public.visitor_loan_card(uuid)', 'execute')
  and has_function_privilege('authenticated', 'private.can_see_borrower_finances(uuid)', 'execute')
  and (select bool_and(prosecdef and proconfig = array['search_path=""']) from pg_proc where proname in ('visitor_loan_card', 'can_see_borrower_finances')));

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

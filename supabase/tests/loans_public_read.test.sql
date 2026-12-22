-- Tests for 20261220230000_loans_public_read_unpaid_only.sql (who can read public.loans). Run on a throwaway
-- local Postgres with supabase/tests/loans_public_read.sh, which does this twice, from two starting points:
--   start=repo  the repo as it was: "Anyone can read loans" (every visitor reads every loan)
--   start=live  live as it was on 20 December 2026: the two August rules, the paid for-sale note still public
-- and each time:
--   1. this file (stand-ins and made-up loans, the \else block)
--   2. this file with -v show=1 (one line: what a visitor reads before the migration)
--   3. the migration TWICE (it must be safe to re-run)
--   4. this file with -v run_tests=1. Expected last line "N/N passed", the same from both starting points.
-- Everyone here is made up.
--
-- Since 20261222180000_visitors_no_names_no_wallets.sql the public rule is for people with an account only
-- (a visitor reads no row): that later step has its own tests, supabase/tests/visitor_reads.sh.
--
-- What it proves:
--   A. the rules that exist afterwards, and that the write rules were not touched
--   B. a visitor with no account reads only open requests and notes that can really be bought
--   C. a signed-in person who is not part of a loan reads exactly what the visitor reads
--   D. nobody outside a loan reads a paid loan, a paid date, a refunded loan or a private funded loan
--   E. borrower, lender and admin read what they read before
--   F. a view that runs with the reader's rights cannot show more than the table does

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- True when the two lists hold the same loans. The detail shows what was read when they differ.
create or replace function pg_temp.reads(p_name text, p_who int, p_expected text[]) returns void language plpgsql as $$
declare v text[] := t.sees(p_who);
begin
  perform pg_temp.check(p_name, v @> p_expected and p_expected @> v, array_to_string(v, ', '));
end $$;
create temp table expected (kind text primary key, labels text[]);
insert into expected values
  ('public', array['ana request', 'ben request', 'note for sale', 'note part paid', 'note status null']),
  ('ana',    array['ana active', 'ana paid', 'ana paid no date', 'ana refunded']),
  ('ben',    array['note paid', 'note paid no date', 'note refunded', 'note sold', 'note wrong kind']);
create or replace function pg_temp.exp(variadic p_kinds text[]) returns text[] language sql as $$
  select array_agg(l) from expected e, unnest(e.labels) l where e.kind = any (p_kinds) $$;

-- A. The rules.
select pg_temp.check('A "Anyone can read loans" is gone',
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'Anyone can read loans'));
select pg_temp.check('A the read rules are exactly these three',
  (select array_agg(policyname::text order by policyname) from pg_policies where schemaname = 'public' and tablename = 'loans' and cmd = 'SELECT')
    = array['admins can read loans for admin panel', 'public loan listings are readable', 'users read own loans'],
  (select string_agg(policyname, ' | ' order by policyname) from pg_policies where schemaname = 'public' and tablename = 'loans' and cmd = 'SELECT'));
select pg_temp.check('A the public rule is for visitors and signed-in people',
  (select roles::text[] @> array['anon', 'authenticated'] and cardinality(roles) = 2 from pg_policies
    where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'));
select pg_temp.check('A the public rule leaves out paid, refunded and not-for-sale loans',
  (select qual ~ 'Paid' and qual ~ 'repaid_at IS NULL' and qual ~ 'refunded_at IS NULL' and qual ~ 'smart_contract' and qual ~ 'is_sellable'
    from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'),
  (select qual from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'));
select pg_temp.check('A the own-loans rule is for signed-in people only',
  (select roles::text[] = array['authenticated'] and qual ~ 'borrower_user_id' and qual ~ 'lender_user_id' from pg_policies
    where schemaname = 'public' and tablename = 'loans' and policyname = 'users read own loans'));
select pg_temp.check('A the write rules were not touched',
  (select array_agg(policyname::text || ' ' || cmd order by policyname) from pg_policies where schemaname = 'public' and tablename = 'loans' and cmd <> 'SELECT')
    = array['Authenticated users can create loans INSERT', 'Borrowers can delete their pending loans DELETE', 'guests cannot create loans INSERT']);
select pg_temp.check('A row security is still on', (select relrowsecurity from pg_class where oid = 'public.loans'::regclass));

-- B. A visitor with no account.
select pg_temp.reads('B a visitor reads open requests and notes that can be bought, nothing else', null, pg_temp.exp('public'));
select pg_temp.check('B a visitor reads no paid date', t.count_as(null, 'repaid_at is not null') = 0);
select pg_temp.check('B a visitor reads no paid loan', t.count_as(null, $$repayment_status = 'Paid'$$) = 0);
select pg_temp.check('B a visitor reads no refunded loan', t.count_as(null, 'refunded_at is not null') = 0);
select pg_temp.check('B a visitor reads no funded loan that is not for sale', t.count_as(null, $$loan_status = 'Lent' and not is_sellable$$) = 0);
select pg_temp.check('B a visitor cannot open the paid note by its label', t.count_as(null, $$label = 'note paid'$$) = 0);
select pg_temp.check('B a for-sale flag on a loan that was not funded through the contract shows nothing',
  t.count_as(null, $$label = 'note wrong kind'$$) = 0);

-- C. A signed-in person who is part of no loan (Sam, 4).
select pg_temp.reads('C a signed-in outsider reads exactly what a visitor reads', 4, pg_temp.exp('public'));
select pg_temp.check('C a signed-in outsider reads no paid date', t.count_as(4, 'repaid_at is not null') = 0);
select pg_temp.check('C a signed-in outsider reads no lender of a private loan',
  t.count_as(4, $$lender_user_id is not null and not is_sellable$$) = 0);

-- D + E. The people in the loans, and the admin.
select pg_temp.reads('E the borrower (Ana) reads her own loans in any state', 1, pg_temp.exp('public', 'ana'));
select pg_temp.reads('E the lender (Lena) reads the loans she funded in any state', 3, pg_temp.exp('public', 'ana'));
select pg_temp.reads('E a borrower whose notes are for sale (Ben) reads all of his', 2, pg_temp.exp('public', 'ben'));
select pg_temp.reads('E the note holder (Tess) reads all of hers, paid ones too', 6, pg_temp.exp('public', 'ben'));
select pg_temp.reads('E an admin (Dee) reads everything', 5, pg_temp.exp('public', 'ana', 'ben'));
select pg_temp.check('D Ana cannot read Ben''s paid note', t.count_as(1, $$label in ('note paid', 'note paid no date', 'note refunded', 'note sold')$$) = 0);
select pg_temp.check('D Ben cannot read Ana''s funded loans', t.count_as(2, $$label like 'ana %' and loan_status = 'Lent'$$) = 0);
update public.admin_users set active = false where user_id = t.u(5);
select pg_temp.reads('E an admin who was turned off reads what a visitor reads', 5, pg_temp.exp('public'));
update public.admin_users set active = true where user_id = t.u(5);

-- D. The moment a note is paid or refunded it leaves the public list, with the flag still on it.
update public.loans set repayment_status = 'Paid', repaid_at = now() where label = 'note for sale';
select pg_temp.check('D a note that gets paid leaves the public list at once', t.count_as(null, $$label = 'note for sale'$$) = 0);
select pg_temp.check('D the flag was still on it', (select is_sellable from public.loans where label = 'note for sale'));
update public.loans set refunded_at = now() where label = 'note part paid';
select pg_temp.check('D a note that gets refunded leaves the public list at once', t.count_as(4, $$label = 'note part paid'$$) = 0);
update public.loans set repayment_status = 'Unpaid', repaid_at = null where label = 'note for sale';
update public.loans set refunded_at = null where label = 'note part paid';
-- A request that gets funded is private from then on.
update public.loans set loan_status = 'Lent', lender_user_id = t.u(3), funded_at = now() where label = 'ben request';
select pg_temp.check('D a request that gets funded leaves the public list at once', t.count_as(null, $$label = 'ben request'$$) = 0);
select pg_temp.check('D its new lender reads it', t.count_as(3, $$label = 'ben request'$$) = 1);
update public.loans set loan_status = 'Requested', lender_user_id = null, funded_at = null where label = 'ben request';

-- F. A view that runs with the reader's rights (like borrower_insights on live).
select pg_temp.check('F through the view a visitor counts only Ana''s open request',
  t.view_as(null, t.u(1)) = '1 loans, no paid date', t.view_as(null, t.u(1)));
select pg_temp.check('F through the view Ana counts all five of hers', t.view_as(1, t.u(1)) = '5 loans, a paid date', t.view_as(1, t.u(1)));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\elif :{?show}
-- One line: what a visitor with no account reads right now.
set role anon;
select 'a visitor reads ' || count(*) || ' of 14 loans, ' || count(*) filter (where repaid_at is not null) || ' with the day they were paid'
from public.loans;
reset role;

\else
-- Stand-ins for the live objects the rules touch (minimal, made up).
\if :{?start}
\else
\set start repo
\endif
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
create schema t;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.admin_users (user_id uuid primary key, active boolean not null default true, role text not null default 'admin');
alter table public.admin_users enable row level security;
-- The live definition (pg_get_functiondef on 2026-12-20).
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from public.admin_users au
    where au.user_id = auth.uid() and au.active = true and au.role in ('owner', 'admin', 'support')) $$;

create table public.loans (
  id uuid primary key default gen_random_uuid(), label text unique, borrower_user_id uuid, lender_user_id uuid,
  loan_status public.loan_status, repayment_status public.repayment_status, loan_amount numeric, reason text,
  funding_method text, is_sellable boolean not null default false, funded_at timestamptz, due_date timestamptz,
  repaid_at timestamptz, refunded_at timestamptz, created_at timestamptz not null default now());
alter table public.loans enable row level security;
-- Like live: the table grants are wide, the rules do the limiting.
grant select, insert, update, delete on public.loans to anon, authenticated;
-- The rules the migration must leave alone (same names as live; the write checks are shortened).
create policy "admins can read loans for admin panel" on public.loans for select to authenticated
  using ((select app_private.is_moodeng_admin()));
create policy "Authenticated users can create loans" on public.loans for insert to authenticated
  with check (borrower_user_id = (select auth.uid()));
create policy "guests cannot create loans" on public.loans for insert to authenticated with check (true);
create policy "Borrowers can delete their pending loans" on public.loans for delete to authenticated
  using (borrower_user_id = (select auth.uid()) and loan_status = 'Requested'::public.loan_status);

-- The starting point.
select :'start' = 'live' as live_start \gset
\if :live_start
create policy "users read own loans" on public.loans for select to authenticated
  using (borrower_user_id = (select auth.uid()) or lender_user_id = (select auth.uid()));
create policy "public loan listings are readable" on public.loans for select to anon, authenticated
  using (loan_status = 'Requested'::public.loan_status or is_sellable = true);
\else
create policy "Anyone can read loans" on public.loans for select to anon, authenticated using (true);
\endif

create view public.borrower_insights with (security_invoker = true) as
  select borrower_user_id, count(*) as loans, max(repaid_at) as last_paid from public.loans group by borrower_user_id;
grant select on public.borrower_insights to anon, authenticated;

-- Helpers. n: 1 Ana (borrower), 2 Ben (borrower, his notes are for sale), 3 Lena (lender), 4 Sam (signed in,
-- part of no loan), 5 Dee (admin), 6 Tess (holds the notes). null = a visitor with no account.
create function t.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.sees(n int) returns text[] language plpgsql as $$
declare r text[];
begin
  perform set_config('request.jwt.claim.sub', case when n is null then '' else t.u(n)::text end, false);
  if n is null then set role anon; else set role authenticated; end if;
  select coalesce(array_agg(label order by label), '{}') into r from public.loans;
  reset role;
  return r;
end $$;
create function t.count_as(n int, p_where text) returns bigint language plpgsql as $$
declare r bigint;
begin
  perform set_config('request.jwt.claim.sub', case when n is null then '' else t.u(n)::text end, false);
  if n is null then set role anon; else set role authenticated; end if;
  execute 'select count(*) from public.loans where ' || p_where into r;
  reset role;
  return r;
end $$;
create function t.view_as(n int, p_borrower uuid) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', case when n is null then '' else t.u(n)::text end, false);
  if n is null then set role anon; else set role authenticated; end if;
  select loans || ' loans, ' || case when last_paid is null then 'no paid date' else 'a paid date' end into r
  from public.borrower_insights where borrower_user_id = p_borrower;
  reset role;
  return r;
end $$;

insert into public.admin_users (user_id) values (t.u(5));
insert into public.loans (label, borrower_user_id, lender_user_id, loan_status, repayment_status, funding_method, is_sellable,
  loan_amount, reason, funded_at, due_date, repaid_at, refunded_at) values
  ('ana request',       t.u(1), null,   'Requested', 'Unpaid',  null,             false, 37, 'rent before payday', null, now() + interval '15 days', null, null),
  ('ana active',        t.u(1), t.u(3), 'Lent',      'Unpaid',  'credit_line',    false, 37, 'groceries', now() - interval '5 days', now() + interval '10 days', null, null),
  ('ana paid',          t.u(1), t.u(3), 'Lent',      'Paid',    'credit_line',    false, 37, 'school fee', now() - interval '40 days', now() - interval '25 days', now() - interval '26 days', null),
  ('ana paid no date',  t.u(1), t.u(3), 'Lent',      'Paid',    null,             false, 20, 'phone load', now() - interval '90 days', now() - interval '75 days', null, null),
  ('ana refunded',      t.u(1), t.u(3), 'Lent',      'Unpaid',  'credit_line',    false, 37, 'bus fare', now() - interval '60 days', now() - interval '45 days', null, now() - interval '50 days'),
  ('ben request',       t.u(2), null,   'Requested', 'Unpaid',  null,             false, 50, 'electric bill', null, now() + interval '15 days', null, null),
  ('note for sale',     t.u(2), t.u(6), 'Lent',      'Unpaid',  'smart_contract', true,  50, 'water bill', now() - interval '3 days', now() + interval '12 days', null, null),
  ('note part paid',    t.u(2), t.u(6), 'Lent',      'Partial', 'smart_contract', true,  50, 'rice', now() - interval '9 days', now() + interval '6 days', null, null),
  ('note status null',  t.u(2), t.u(6), 'Lent',      null,      'smart_contract', true,  50, 'fare', now() - interval '2 days', now() + interval '13 days', null, null),
  ('note paid',         t.u(2), t.u(6), 'Lent',      'Paid',    'smart_contract', true,  50, 'medicine', now() - interval '120 days', now() - interval '105 days', now() - interval '106 days', null),
  ('note paid no date', t.u(2), t.u(6), 'Lent',      'Paid',    'smart_contract', true,  50, 'tuition', now() - interval '150 days', now() - interval '135 days', null, null),
  ('note refunded',     t.u(2), t.u(6), 'Lent',      'Unpaid',  'smart_contract', true,  50, 'repairs', now() - interval '70 days', now() - interval '55 days', null, now() - interval '50 days'),
  ('note wrong kind',   t.u(2), t.u(6), 'Lent',      'Unpaid',  'credit_line',    true,  50, 'uniform', now() - interval '4 days', now() + interval '11 days', null, null),
  ('note sold',         t.u(2), t.u(6), 'Lent',      'Unpaid',  'smart_contract', false, 50, 'gas', now() - interval '6 days', now() + interval '9 days', null, null);
\endif

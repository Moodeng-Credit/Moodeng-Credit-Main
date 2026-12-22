-- Tests for 20261222180000_visitors_no_names_no_wallets.sql (what a visitor with no account can read).
-- Run on a throwaway local Postgres with supabase/tests/visitor_reads.sh, which does:
--   1. this file (stand-ins shaped like live on 22 December 2026, and made-up people and loans: the \else block)
--   2. this file with -v show=1 (one line: what a visitor reads before the migration)
--   3. the migration TWICE (it must be safe to re-run)
--   4. this file with -v show=1 again, then with -v run_tests=1. Expected last line "N/N passed".
-- Everyone here is made up.
--
-- What it proves:
--   A. the objects that exist afterwards, and that nothing else was touched
--   B. a signed-out visitor reads no name, no username, no user id and no wallet address, by any door
--   C. a guest session (signed in without an email) reads what a visitor reads, plus their own row
--   D. a person with an account reads what they read before: names, and the wallet on open requests
--   E. the people in a loan read their own loans as before
--   F. server code still reads every profile through the view
--   G. a column added to loans later stays hidden from visitors

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- Runs p_sql as p_who and compares the single text it returns.
create or replace function pg_temp.says(p_name text, p_who text, p_sql text, p_expected text) returns void language plpgsql as $$
declare v text := t.q(p_who, p_sql);
begin
  perform pg_temp.check(p_name, v is not distinct from p_expected, coalesce(v, '(null)'));
end $$;

-- A. The objects.
select pg_temp.check('A the profile view keeps its columns, in the same order',
  (select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
    where attrelid = 'public.public_user_profiles'::regclass and attnum > 0) = (select cols from t.before));
select pg_temp.check('A visitors keep the right to ask the view (they get no rows, not an error)',
  has_table_privilege('anon', 'public.public_user_profiles', 'SELECT') and has_table_privilege('authenticated', 'public.public_user_profiles', 'SELECT'));
select pg_temp.check('A the public loans rule is for signed-in people only',
  (select roles::text[] = array['authenticated'] from pg_policies
    where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'));
select pg_temp.check('A the public loans rule leaves out guests and still leaves out paid loans',
  (select qual ~ 'current_user_is_guest' and qual ~ 'Requested' and qual ~ 'repaid_at IS NULL' and qual ~ 'refunded_at IS NULL' and qual ~ 'smart_contract'
    from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'),
  (select qual from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'));
select pg_temp.check('A the other loans rules were not touched',
  (select string_agg(policyname || ' ' || cmd || ' ' || array_to_string(roles, '+') || ' ' || md5(coalesce(qual, '') || coalesce(with_check, '')), ' | ' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname <> 'public loan listings are readable') = (select other_rules from t.before));
select pg_temp.check('A the users rules were not touched',
  (select string_agg(policyname || ' ' || cmd || ' ' || md5(coalesce(qual, '')), ' | ' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'users') = (select users_rules from t.before));
select pg_temp.check('A the two visitor functions run with their owner''s rights and an empty search path',
  (select bool_and(prosecdef and proconfig = array['search_path=""']) and count(*) = 2 from pg_proc
    where oid in ('public.visitor_request_board()'::regprocedure, 'public.visitor_loan_card(uuid)'::regprocedure)));
select pg_temp.check('A a visitor and a signed-in person may call the two visitor functions',
  has_function_privilege('anon', 'public.visitor_request_board()', 'EXECUTE') and has_function_privilege('anon', 'public.visitor_loan_card(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.visitor_request_board()', 'EXECUTE') and has_function_privilege('authenticated', 'public.visitor_loan_card(uuid)', 'EXECUTE'));
select pg_temp.check('A nobody outside may call the helper that picks the columns',
  not has_function_privilege('anon', 'app_private.loan_for_visitor(public.loans)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'app_private.loan_for_visitor(public.loans)', 'EXECUTE'));

-- B. A signed-out visitor.
select pg_temp.says('B a visitor reads no profile', 'visitor', 'select count(*) from public.public_user_profiles', '0');
select pg_temp.says('B a visitor finds no profile by username', 'visitor', $$select count(*) from public.public_user_profiles where username = 'anareyes'$$, '0');
select pg_temp.says('B a visitor finds no profile by user id', 'visitor', $$select count(*) from public.public_user_profiles where id = t.u(1)$$, '0');
select pg_temp.says('B a visitor reads no row of loans', 'visitor', 'select count(*) from public.loans', '0');
select pg_temp.says('B a visitor reads no row of users', 'visitor', 'select count(*) from public.users', '0');
select pg_temp.says('B a visitor cannot turn a username into a user id', 'visitor', $$select coalesce(public.get_user_id_by_username('anareyes')::text, 'nothing')$$, 'nothing');
select pg_temp.says('B a visitor sees nothing through the insights view', 'visitor', 'select count(*) from public.borrower_insights', '0');
select pg_temp.says('B the board shows a visitor the open request that is not held back, and only that',
  'visitor', $$select string_agg(reason, ', ' order by reason) from public.visitor_request_board()$$, 'rent before payday');
select pg_temp.says('B the board gives a visitor the amount, what to pay back and the due day',
  'visitor', $$select loan_amount || ' / ' || total_repayment_amount || ' / ' || (due_date is not null) from public.visitor_request_board()$$, '37 / 40.70 / true');
-- Every column that comes back filled must be on the list. Anything else is a leak.
select pg_temp.says('B the board fills only the columns on the list',
  'visitor', $$select coalesce(string_agg(k, ', ' order by k), 'none') from public.visitor_request_board() b, jsonb_each(to_jsonb(b)) e(k, v)
    where v <> 'null'::jsonb and k <> all (array['id','loan_amount','repaid_amount','total_repayment_amount','reason','loan_status','repayment_status','coin',
      'created_at','updated_at','due_date','due_timezone','due_moved_days','funding_method','is_sellable','listing_price','is_test','market','repay_idr',
      'fx_rate_at_request','usd_total_at_request','repayment_schedule'])$$, 'none');
select pg_temp.says('B the board gives no wallet, user id, hold reason, limit or salary day',
  'visitor', $$select count(*) from public.visitor_request_board() where borrower_wallet is not null or borrower_user_id is not null or lender_user_id is not null
    or on_hold_reason is not null or limit_when_requested is not null or salary_day is not null or tracking_id is not null or borrower_context is not null$$, '0');
select pg_temp.says('B nothing the board returns contains a made-up name, username, wallet or user id',
  'visitor', $$select count(*) from public.visitor_request_board() b where to_jsonb(b)::text ~* '(ana|reyes|0xaaa|0xbbb|00000000-0000-0000-0000-00000000000[1-7])'$$, '0');
select pg_temp.says('B one open request by its id: the same few facts', 'visitor',
  $$select reason || ' / ' || loan_amount || ' / ' || coalesce(borrower_wallet, 'no wallet') || ' / ' || coalesce(borrower_user_id::text, 'no user id')
    from public.visitor_loan_card(t.loan('ana request'))$$, 'rent before payday / 37 / no wallet / no user id');
select pg_temp.says('B a held request by its id: shown, without the hold reason or the wallet', 'visitor',
  $$select reason || ' / ' || coalesce(on_hold_reason, 'no hold reason') || ' / ' || coalesce(borrower_wallet, 'no wallet') from public.visitor_loan_card(t.loan('ben request held'))$$,
  'electric bill / no hold reason / no wallet');
select pg_temp.says('B a note that can be bought, by its id: no wallet, no holder, no on-chain id, no hash', 'visitor',
  $$select count(*) || ' / ' || count(*) filter (where borrower_wallet is not null or lender_wallet is not null or loan_note_owner_wallet is not null
      or onchain_loan_id is not null or onchain_request_id is not null or hash is not null or listing_tx_hash is not null or vault_address is not null
      or lender_user_id is not null or funded_at is not null)
    from public.visitor_loan_card(t.loan('note for sale'))$$, '1 / 0');
select pg_temp.says('B a private funded loan by its id: nothing', 'visitor', $$select count(*) from public.visitor_loan_card(t.loan('ana active'))$$, '0');
select pg_temp.says('B a paid loan by its id: nothing', 'visitor', $$select count(*) from public.visitor_loan_card(t.loan('ana paid'))$$, '0');
select pg_temp.says('B a paid note by its id: nothing', 'visitor', $$select count(*) from public.visitor_loan_card(t.loan('note paid'))$$, '0');
select pg_temp.says('B an id that is no loan: nothing', 'visitor', $$select count(*) from public.visitor_loan_card(t.u(99))$$, '0');
select pg_temp.says('B a visitor cannot call the helper that picks the columns', 'visitor',
  $$select count(*) from public.loans l, app_private.loan_for_visitor(l)$$, 'ERROR 42501');
-- A request that arrives as the anon role with no claims at all must fail closed too.
select pg_temp.says('B with no claims at all, still no profile', 'visitor-no-claims', 'select count(*) from public.public_user_profiles', '0');
select pg_temp.says('B with no claims at all, still no loans row', 'visitor-no-claims', 'select count(*) from public.loans', '0');
select pg_temp.says('B with no claims at all, still no user id from a username', 'visitor-no-claims',
  $$select coalesce(public.get_user_id_by_username('anareyes')::text, 'nothing')$$, 'nothing');

-- C. A guest session: signed in without an email (Gil, 7).
select pg_temp.says('C a guest reads one profile: their own', 'guest:7', $$select string_agg(username, ', ') from public.public_user_profiles$$, 'guest7');
select pg_temp.says('C a guest reads no row of loans', 'guest:7', 'select count(*) from public.loans', '0');
select pg_temp.says('C a guest cannot turn a username into a user id', 'guest:7', $$select coalesce(public.get_user_id_by_username('anareyes')::text, 'nothing')$$, 'nothing');
select pg_temp.says('C the board shows a guest what it shows a visitor', 'guest:7',
  $$select string_agg(reason, ', ' order by reason) || ' / ' || count(*) filter (where borrower_wallet is not null or borrower_user_id is not null) from public.visitor_request_board()$$,
  'rent before payday / 0');

-- D. A person with an account who is part of no loan (Sam, 4): as before.
select pg_temp.says('D a person with an account reads every profile', '4', 'select count(*) from public.public_user_profiles', '5');
select pg_temp.says('D a person with an account reads the name and the username', '4',
  $$select display_name || ' / ' || username from public.public_user_profiles where id = t.u(1)$$, 'Ana Reyes / anareyes');
select pg_temp.says('D the view still never shows a wallet address or an email', '4',
  'select count(*) from public.public_user_profiles where wallet_address is not null or email is not null', '0');
select pg_temp.says('D a person with an account reads the open requests and the note that can be bought', '4',
  $$select string_agg(label, ', ' order by label) from public.loans$$, 'ana request, ben request held, note for sale');
select pg_temp.says('D a person with an account still gets the wallet to fund an open request', '4',
  $$select borrower_wallet || ' / ' || (borrower_user_id = t.u(1)) from public.loans where label = 'ana request'$$, '0xAAA0000000000000000000000000000000000001 / true');
select pg_temp.says('D a person with an account turns a username into a user id', '4',
  $$select public.get_user_id_by_username('anareyes') = t.u(1)$$, 'true');

-- E. The people in the loans.
select pg_temp.says('E the borrower (Ana) reads all of her loans and the public ones', '1',
  $$select string_agg(label, ', ' order by label) from public.loans$$, 'ana active, ana paid, ana request, ben request held, note for sale');
select pg_temp.says('E the lender (Lena) reads the loans she funded and the public ones', '3',
  $$select string_agg(label, ', ' order by label) from public.loans$$, 'ana active, ana paid, ana request, ben request held, note for sale, note paid');
select pg_temp.says('E Ana reads her own row in users', '1', $$select username from public.users$$, 'anareyes');

-- F. Server code.
select pg_temp.says('F the service role reads every profile through the view', 'server', 'select count(*) from public.public_user_profiles', '5');
select pg_temp.says('F the service role turns a username into a user id', 'server', $$select public.get_user_id_by_username('anareyes') = t.u(1)$$, 'true');
select pg_temp.check('F a plain SQL session reads every profile through the view', (select count(*) = 5 from public.public_user_profiles));

-- G. A column added to loans later.
alter table public.loans add column added_later text default 'private note';
select pg_temp.says('G a column added to loans later is not given to visitors', 'visitor',
  $$select count(*) || ' / ' || count(*) filter (where added_later is not null) from public.visitor_request_board()$$, '1 / 0');
select pg_temp.says('G the one-loan card still works after the new column', 'visitor',
  $$select count(*) || ' / ' || count(*) filter (where added_later is not null) from public.visitor_loan_card(t.loan('ana request'))$$, '1 / 0');
alter table public.loans drop column added_later;

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\elif :{?show}
-- One line: what a signed-out visitor reads right now.
select 'a visitor reads ' || t.q('visitor', 'select count(*) from public.public_user_profiles where display_name is not null') || ' names, '
  || t.q('visitor', 'select count(*) from public.loans where borrower_wallet is not null') || ' wallet addresses and '
  || t.q('visitor', 'select count(*) from public.loans where borrower_user_id is not null') || ' user ids on loans';

\else
-- Stand-ins for the live objects the migration touches (minimal, made up; shaped like live on 22 December 2026).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;
create schema if not exists auth;
create schema if not exists private;
create schema if not exists app_private;
create schema t;
grant usage on schema auth, private, t to anon, authenticated, service_role;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create type public.account_status as enum ('active', 'suspended');
create type public.world_id_status as enum ('INACTIVE', 'ACTIVE');

create table public.users (
  id uuid primary key, username text unique, display_name text, wallet_address text, email text, cs integer,
  is_world_id public.world_id_status default 'INACTIVE', user_role text default 'borrower', is_didit text,
  income_type text, payday_type text, payday_start smallint, payday_end smallint, gap_reasons text[], profession text,
  other_income text, monthly_income text, monthly_expenses text, didit_submitted_at timestamptz, didit_id_status text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.users enable row level security;
grant select on public.users to anon, authenticated, service_role;
create policy "Users can read own data" on public.users for select using ((select auth.uid()) = id);

create table public.loans (
  id uuid primary key default gen_random_uuid(), label text unique, tracking_id text, borrower_wallet text, lender_wallet text,
  loan_amount numeric, repaid_amount numeric default 0, total_repayment_amount numeric, reason text,
  loan_status public.loan_status, repayment_status public.repayment_status, coin text default 'USDC', hash text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), due_date timestamptz, funded_at timestamptz,
  borrower_user_id uuid, lender_user_id uuid, borrower_context jsonb, funding_method text, onchain_loan_id text, onchain_request_id text,
  loan_note_owner_wallet text, listing_price numeric, is_sellable boolean not null default false, listing_tx_hash text,
  repaid_at timestamptz, is_test boolean default false, refunded_at timestamptz, due_timezone text, on_hold_since timestamptz, on_hold_reason text,
  market text, repay_idr numeric, fx_rate_at_request numeric, usd_total_at_request numeric, vault_address text, repayment_schedule jsonb,
  limit_when_requested numeric, salary_day integer, due_moved_days integer);
alter table public.loans enable row level security;
-- Like live: the table grants are wide, the rules do the limiting.
grant select, insert, update, delete on public.loans to anon, authenticated, service_role;

-- The live definitions (pg_get_functiondef on 2026-12-22).
create or replace function public.current_user_is_guest() returns boolean language sql stable set search_path to '' as $$
  SELECT COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false);
$$;
grant execute on function public.current_user_is_guest() to anon, authenticated;
create or replace function public.get_user_id_by_username(p_username text) returns uuid language sql security definer
set search_path to 'public' as $$ SELECT id FROM public.users WHERE username = p_username LIMIT 1; $$;
-- Stand-in: on live this decides who may see a borrower's income answers. Here: a lender of theirs.
create or replace function private.can_see_borrower_finances(p_user uuid) returns boolean language sql stable security definer
set search_path to '' as $$
  select exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.lender_user_id = auth.uid()) $$;

-- The loans rules as they are on live since 20 December 2026 (the write checks are shortened).
create policy "users read own loans" on public.loans for select to authenticated
  using (borrower_user_id = (select auth.uid()) or lender_user_id = (select auth.uid()));
create policy "public loan listings are readable" on public.loans for select to anon, authenticated
  using (loan_status = 'Requested'::public.loan_status or (is_sellable = true and funding_method = 'smart_contract'
    and loan_status = 'Lent'::public.loan_status and repayment_status is distinct from 'Paid'::public.repayment_status
    and repaid_at is null and refunded_at is null));
create policy "Authenticated users can create loans" on public.loans for insert to authenticated
  with check (borrower_user_id = (select auth.uid()));
create policy "guests cannot create loans" on public.loans for insert to authenticated with check (not public.current_user_is_guest());
create policy "Borrowers can delete their pending loans" on public.loans for delete to authenticated
  using (borrower_user_id = (select auth.uid()) and loan_status = 'Requested'::public.loan_status);

-- The profile view exactly as live has it (pg_get_viewdef on 2026-12-22): no WHERE, so everyone reads every row.
create view public.public_user_profiles as
 SELECT u.id,
    NULL::text AS wallet_address,
    u.username,
    NULL::text AS email,
    NULL::text AS google_id,
    NULL::bigint AS telegram_id,
    NULL::text AS telegram_username,
    NULL::bigint AS chat_id,
    u.is_world_id,
    NULL::text AS nullifier_hash,
    NULL::integer AS mal,
    NULL::integer AS nal,
    NULL::integer AS cs,
    NULL::text AS reset_token,
    NULL::timestamp with time zone AS reset_token_expiry,
    u.created_at,
    u.updated_at,
    NULL::boolean AS credit_progression_paused,
    u.user_role,
    NULL::account_status AS account_status,
    NULL::uuid AS redeemed_referral_code_id,
    NULL::numeric AS referral_boost_amount,
    NULL::text AS wallet_provider,
    NULL::text AS wallet_connector_name,
    NULL::integer AS wallet_chain_id,
    NULL::timestamp with time zone AS wallet_connected_at,
    NULL::integer AS current_risk_score,
    NULL::text AS current_risk_band,
    NULL::timestamp with time zone AS risk_computed_at,
    u.display_name,
        CASE
            WHEN f.ok THEN u.income_type
            ELSE NULL::text
        END AS income_type,
        CASE
            WHEN f.ok THEN u.payday_type
            ELSE NULL::text
        END AS payday_type,
        CASE
            WHEN f.ok THEN u.payday_start
            ELSE NULL::smallint
        END AS payday_start,
        CASE
            WHEN f.ok THEN u.payday_end
            ELSE NULL::smallint
        END AS payday_end,
        CASE
            WHEN f.ok THEN u.gap_reasons
            ELSE NULL::text[]
        END AS gap_reasons,
    NULL::boolean AS notif_account_activity,
    NULL::boolean AS notif_transaction_activity,
    NULL::boolean AS notif_blogs,
        CASE
            WHEN f.ok THEN u.profession
            ELSE NULL::text
        END AS profession,
    NULL::text AS location,
        CASE
            WHEN f.ok THEN u.other_income
            ELSE NULL::text
        END AS other_income,
        CASE
            WHEN f.ok THEN u.monthly_income
            ELSE NULL::text
        END AS monthly_income,
        CASE
            WHEN f.ok THEN u.monthly_expenses
            ELSE NULL::text
        END AS monthly_expenses,
    NULL::text AS is_veriff,
    NULL::text AS income_description,
    u.is_didit,
    NULL::text AS liveness_status,
    NULL::text AS liveness_session_id,
    NULL::text AS line_id,
        CASE
            WHEN u.id = auth.uid() THEN u.didit_submitted_at
            ELSE NULL::timestamp with time zone
        END AS didit_submitted_at,
        CASE
            WHEN u.id = auth.uid() THEN u.didit_id_status
            ELSE NULL::text
        END AS didit_id_status,
    NULL::text AS didit_decline_reason,
    NULL::text AS didit_session_id,
    NULL::text AS didit_session_url,
    NULL::text AS didit_notify_marker
   FROM users u
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN auth.uid() IS NULL THEN false
                    ELSE private.can_see_borrower_finances(u.id)
                END AS ok) f;
grant select on public.public_user_profiles to anon, authenticated, service_role;

create view public.borrower_insights with (security_invoker = true) as
  select borrower_user_id, count(*) as loans from public.loans group by borrower_user_id;
grant select on public.borrower_insights to anon, authenticated;

-- Helpers. People: 1 Ana (borrower), 2 Ben (borrower), 3 Lena (lender), 4 Sam (has an account, part of no loan),
-- 7 Gil (a guest session). t.q runs one query as: 'visitor' (signed out), 'visitor-no-claims', 'guest:N',
-- 'server' (the service role) or 'N' (person N, signed in), and returns its single text, or 'ERROR <code>'.
create function t.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.loan(p_label text) returns uuid language sql stable security definer set search_path to '' as $$
  select id from public.loans where label = p_label $$;
grant execute on all functions in schema t to anon, authenticated, service_role;
create function t.q(p_who text, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  if p_who = 'visitor' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
    set role anon;
  elsif p_who = 'visitor-no-claims' then
    perform set_config('request.jwt.claims', '', false);
    set role anon;
  elsif p_who = 'server' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', false);
    set role service_role;
  else
    perform set_config('request.jwt.claims', json_build_object('role', 'authenticated',
      'sub', t.u(replace(p_who, 'guest:', '')::int), 'is_anonymous', p_who like 'guest:%')::text, false);
    set role authenticated;
  end if;
  begin
    execute p_sql into r;
  exception when others then
    r := 'ERROR ' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', false);
  return r;
end $$;

insert into public.users (id, username, display_name, wallet_address, email, cs) values
  (t.u(1), 'anareyes', 'Ana Reyes', '0xAAA0000000000000000000000000000000000001', 'ana@example.test', 40),
  (t.u(2), 'bencruz',  'Ben Cruz',  '0xBBB0000000000000000000000000000000000002', 'ben@example.test', 50),
  (t.u(3), 'lenapark', 'Lena Park', '0xCCC0000000000000000000000000000000000003', 'lena@example.test', 0),
  (t.u(4), 'samlee',   'Sam Lee',   null, 'sam@example.test', 0),
  (t.u(7), 'guest7',   null,        null, 'guest_7@example.test', 0);
insert into public.loans (label, tracking_id, borrower_user_id, borrower_wallet, lender_user_id, lender_wallet, loan_status, repayment_status,
  funding_method, is_sellable, loan_amount, total_repayment_amount, reason, funded_at, due_date, repaid_at, hash, onchain_loan_id,
  onchain_request_id, loan_note_owner_wallet, listing_price, listing_tx_hash, vault_address, on_hold_since, on_hold_reason,
  limit_when_requested, salary_day, borrower_context) values
  ('ana request', 'TRK-1', t.u(1), '0xAAA0000000000000000000000000000000000001', null, null, 'Requested', 'Unpaid', null, false, 37, 40.70,
    'rent before payday', null, now() + interval '15 days', null, null, null, 'req-11', null, null, null, null, null, null, 40, 15, '{"job":"made up"}'),
  ('ben request held', 'TRK-2', t.u(2), '0xBBB0000000000000000000000000000000000002', null, null, 'Requested', 'Unpaid', null, false, 50, 55,
    'electric bill', null, now() + interval '15 days', null, null, null, null, null, null, null, null, now(), 'missed_call', 50, 30, null),
  ('ana active', 'TRK-3', t.u(1), '0xAAA0000000000000000000000000000000000001', t.u(3), '0xCCC0000000000000000000000000000000000003', 'Lent', 'Unpaid',
    'credit_line', false, 37, 40.70, 'groceries', now() - interval '5 days', now() + interval '10 days', null, '0xhash3', '31', null, null, null, null,
    '0xVAULT', null, null, 40, 15, null),
  ('ana paid', 'TRK-4', t.u(1), '0xAAA0000000000000000000000000000000000001', t.u(3), '0xCCC0000000000000000000000000000000000003', 'Lent', 'Paid',
    'credit_line', false, 37, 40.70, 'school fee', now() - interval '40 days', now() - interval '25 days', now() - interval '26 days', '0xhash4', '32',
    null, null, null, null, '0xVAULT', null, null, 40, 15, null),
  ('note for sale', 'TRK-5', t.u(2), '0xBBB0000000000000000000000000000000000002', t.u(3), '0xCCC0000000000000000000000000000000000003', 'Lent', 'Unpaid',
    'smart_contract', true, 50, 55, 'water bill', now() - interval '3 days', now() + interval '12 days', null, '0xhash5', '77', 'req-77',
    '0xCCC0000000000000000000000000000000000003', 52, '0xlist5', null, null, null, 50, 30, null),
  ('note paid', 'TRK-6', t.u(2), '0xBBB0000000000000000000000000000000000002', t.u(3), '0xCCC0000000000000000000000000000000000003', 'Lent', 'Paid',
    'smart_contract', true, 50, 55, 'medicine', now() - interval '120 days', now() - interval '105 days', now() - interval '106 days', '0xhash6', '78',
    'req-78', '0xCCC0000000000000000000000000000000000003', 52, '0xlist6', null, null, null, 50, 30, null);

-- What must not change, written down before the migration runs.
create table t.before as select
  (select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
    where attrelid = 'public.public_user_profiles'::regclass and attnum > 0) as cols,
  (select string_agg(policyname || ' ' || cmd || ' ' || array_to_string(roles, '+') || ' ' || md5(coalesce(qual, '') || coalesce(with_check, '')), ' | ' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname <> 'public loan listings are readable') as other_rules,
  (select string_agg(policyname || ' ' || cmd || ' ' || md5(coalesce(qual, '')), ' | ' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'users') as users_rules;
grant select on t.before to anon, authenticated, service_role;
\endif

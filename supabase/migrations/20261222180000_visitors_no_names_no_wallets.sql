-- Visitors with no account get no names, no usernames and no wallet addresses.
--
-- George, 22 December 2026: "hide names and wallets first, then turn the record on".
--
-- Why: a shared credit record prints "First L." and the day each loan was paid. Until now a visitor with no
-- account could read every username and display name (public_user_profiles) and, on every open request, the
-- borrower's wallet address and user id (loans). A name, or a wallet's public payment days on Base, was enough
-- to tie a shared record to a username, an amount and a reason.
--
-- "No account" is two kinds of caller: the anon role (signed out) and a guest session
-- (public.current_user_is_guest(): a Supabase anonymous sign-in, which anyone can start without an email).
--
-- After this file:
--   1. public_user_profiles gives such a caller no rows (a guest still reads their own row).
--   2. loans: the public listing rule is for people with an account. A visitor reads no row of the table.
--   3. Two functions give a visitor what the public screens show, and nothing else:
--        visitor_request_board()       open requests on the board: amount, reason, dates
--        visitor_loan_card(loan id)    the same for one loan, for /lend/loan/<id>
--      Neither returns a name, a username, a user id, a wallet address or an id that leads to the chain.
--   4. get_user_id_by_username answers only people with an account (it told anyone whether a username exists).
--
-- Not changed: what a signed-in person sees (a lender needs the name and the wallet to fund), limits
-- (get_public_credit_limit) and the home page's "Just funded" list (initials only).
-- Tests: supabase/tests/visitor_reads.sh. Safe to run twice.

-- 1. Profiles. The definition is live's of 22 December 2026 with one addition, the WHERE at the end.
--    CURRENT_USER in a view is the caller, not the view's owner, so server code (service role, SQL) reads on.
create or replace view public.public_user_profiles as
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
    NULL::public.account_status AS account_status,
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
   FROM public.users u
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN auth.uid() IS NULL THEN false
                    ELSE private.can_see_borrower_finances(u.id)
                END AS ok) f
  WHERE u.id = (SELECT auth.uid())
     OR CURRENT_USER NOT IN ('anon', 'authenticated')
     OR ((SELECT auth.uid()) IS NOT NULL AND NOT (SELECT public.current_user_is_guest()));

comment on view public.public_user_profiles is
  'Safe columns of users for other signed-in people. A visitor with no account (signed out, or a guest session) gets no rows; a guest reads only their own.';

-- 2. Loans: the public listing rule, for people with an account only.
do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable'
  ) then
    alter policy "public loan listings are readable" on public.loans
      to authenticated
      using (
        not (select public.current_user_is_guest())
        and (
          loan_status = 'Requested'::public.loan_status
          or (
            is_sellable = true
            and funding_method = 'smart_contract'
            and loan_status = 'Lent'::public.loan_status
            and repayment_status is distinct from 'Paid'::public.repayment_status
            and repaid_at is null
            and refunded_at is null
          )
        )
      );
  else
    create policy "public loan listings are readable" on public.loans
      for select to authenticated
      using (
        not (select public.current_user_is_guest())
        and (
          loan_status = 'Requested'::public.loan_status
          or (
            is_sellable = true
            and funding_method = 'smart_contract'
            and loan_status = 'Lent'::public.loan_status
            and repayment_status is distinct from 'Paid'::public.repayment_status
            and repaid_at is null
            and refunded_at is null
          )
        )
      );
  end if;
end $$;

comment on policy "public loan listings are readable" on public.loans is
  'People with an account (not signed out, not a guest session) read open requests and notes that can still be bought. A visitor reads loans only through visitor_request_board() and visitor_loan_card().';

-- 3. What a visitor may know about a loan. A whitelist: a column added to loans later stays hidden
--    until it is named here. No name, no user id, no wallet, no hash, no on-chain id, no hold reason.
create or replace function app_private.loan_for_visitor(l public.loans)
returns public.loans
language sql
stable
set search_path = ''
as $$
  select jsonb_populate_record(
    null::public.loans,
    jsonb_build_object(
      'id', l.id,
      'loan_amount', l.loan_amount,
      'repaid_amount', l.repaid_amount,
      'total_repayment_amount', l.total_repayment_amount,
      'reason', l.reason,
      'loan_status', l.loan_status,
      'repayment_status', l.repayment_status,
      'coin', l.coin,
      'created_at', l.created_at,
      'updated_at', l.updated_at,
      'due_date', l.due_date,
      'due_timezone', l.due_timezone,
      'due_moved_days', l.due_moved_days,
      'funding_method', l.funding_method,
      'is_sellable', l.is_sellable,
      'listing_price', l.listing_price,
      'is_test', l.is_test,
      'market', l.market,
      'repay_idr', l.repay_idr,
      'fx_rate_at_request', l.fx_rate_at_request,
      'usd_total_at_request', l.usd_total_at_request,
      'repayment_schedule', l.repayment_schedule
    )
  );
$$;

revoke all on function app_private.loan_for_visitor(public.loans) from public, anon, authenticated;

-- The board: open requests that are not held back. The screen applies its own date rules on top, as before.
create or replace function public.visitor_request_board()
returns setof public.loans
language sql
stable
security definer
set search_path = ''
as $$
  select c.*
  from public.loans l
  cross join lateral app_private.loan_for_visitor(l) c
  where l.loan_status = 'Requested'::public.loan_status
    and l.on_hold_since is null
  order by l.created_at desc
  limit 200;
$$;

-- One loan by its id, for /lend/loan/<id>: the same loans the listing rule covers.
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

revoke all on function public.visitor_request_board() from public;
revoke all on function public.visitor_loan_card(uuid) from public;
grant execute on function public.visitor_request_board() to anon, authenticated, service_role;
grant execute on function public.visitor_loan_card(uuid) to anon, authenticated, service_role;

comment on function public.visitor_request_board() is
  'Open requests for a visitor with no account: amount, reason and dates only. Never a name, user id or wallet.';
comment on function public.visitor_loan_card(uuid) is
  'One open request or buyable note for a visitor with no account: amount, reason and dates only.';

-- 4. Username to user id: only for people with an account (and the server).
create or replace function public.get_user_id_by_username(p_username text)
returns uuid
language sql
security definer
set search_path to 'public'
as $$
  select id from public.users
  where username = p_username
    and (
      ((select auth.uid()) is not null and not (select public.current_user_is_guest()))
      or coalesce((select auth.jwt()) ->> 'role', '') = 'service_role'
    )
  limit 1;
$$;

-- Who can read public.loans: the August rule, written into the repo at last, and one gap closed.
--
-- Before this file:
--   * The repo still said "Anyone can read loans" (20260416000000_allow_public_loans_select.sql): every
--     visitor could read every loan. Live has not had that rule since 17 August 2026, when
--     "scope_loans_select_rls" was applied straight to the live database and never added here. A database
--     built from this repo would have opened every loan again.
--   * On live, "public loan listings are readable" let anyone read a loan that is flagged for sale
--     (is_sellable). Nothing clears that flag when the loan is paid, so a PAID loan that still carried it
--     showed its borrower, amount, reason, lender and the day it was paid to visitors with no account.
--     One such loan on 20 December 2026.
--
-- After it, the same on live and on a database built from the repo:
--   * A visitor with no account, and a signed-in person who is not part of the loan, can read only
--       - open requests (the request board), and
--       - notes that can really be bought: funded through the contract, for sale, not paid, not refunded.
--         These are the checks buy-loan-note makes before it sells one.
--     So nobody outside a loan can read the day it was paid, or anything else about a paid loan.
--   * Borrower and lender read their own loans in any state. Admins read all. (Unchanged.)
--   * Writes are not touched.
--
-- Safe to run again. Each rule is changed in place (alter policy), so there is no moment without it.

drop policy if exists "Anyone can read loans" on public.loans;

do $$
begin
  -- Live already has this one, word for word. Only a database built from the repo needs it made.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'users read own loans') then
    create policy "users read own loans" on public.loans
      for select to authenticated
      using (borrower_user_id = (select auth.uid()) or lender_user_id = (select auth.uid()));
  end if;

  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'loans' and policyname = 'public loan listings are readable') then
    alter policy "public loan listings are readable" on public.loans
      to anon, authenticated
      using (
        loan_status = 'Requested'::public.loan_status
        or (
          is_sellable = true
          and funding_method = 'smart_contract'
          and loan_status = 'Lent'::public.loan_status
          and repayment_status is distinct from 'Paid'::public.repayment_status
          and repaid_at is null
          and refunded_at is null
        )
      );
  else
    create policy "public loan listings are readable" on public.loans
      for select to anon, authenticated
      using (
        loan_status = 'Requested'::public.loan_status
        or (
          is_sellable = true
          and funding_method = 'smart_contract'
          and loan_status = 'Lent'::public.loan_status
          and repayment_status is distinct from 'Paid'::public.repayment_status
          and repaid_at is null
          and refunded_at is null
        )
      );
  end if;
end $$;

comment on policy "public loan listings are readable" on public.loans is
  'Anyone: open requests, and notes that can really be bought (contract-funded, for sale, not paid, not refunded). Never a paid loan.';

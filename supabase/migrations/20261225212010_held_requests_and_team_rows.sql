-- 1. A request on hold (loans.on_hold_since is set) is read by its borrower, the lender on the loan and the team. The
--    others read it again when the hold is over. Same rule as visitor_request_board() and the page already have:
--      "public loan listings are readable"      the table, for people with an account
--      visitor_loan_card(loan id)                one request by its link, for a visitor with no account
--      private.can_see_borrower_finances(user)   income answers on the profile view, for a lender looking at a request
--    "users read own loans" and "admins can read loans for admin panel" stay as they are. The server is not touched, so a
--    payment on its way when a request goes on hold is still recorded.
-- 2. admin_account_restrictions and contact_verification_codes hold notes for the team and the server. No page of a
--    borrower or lender reads them. The team keeps "admins manage account restrictions", the server its service role.
--
-- Each part stops the file when live is not the text we know. Safe to run again. No row changes.
--
-- ROLLBACK: the same three "alter policy" lines with the old conditions, which are
--     public loan listings are readable: as below without "and on_hold_since is null"
--     users can read own active restrictions: (select auth.uid()) is not null and user_id = (select auth.uid())
--     Users read their own verification codes: user_id = (select auth.uid())
--   and the $patch$ block with v_old and v_new swapped, and md5_live and md5_new swapped.
set lock_timeout = '3s';

do $guard$
declare
  r record;
  v_md5 text;
begin
  for r in
    select * from (values
      ('public.loans', 'public loan listings are readable', '8b43ea8a35a3f9df597b867d011cf0f5', '72a267e35678b4993ec3d63809a82593'),
      ('public.admin_account_restrictions', 'users can read own active restrictions', 'e3c0a20cd58c855c10c9017a80c359f5', md5('false')),
      ('public.contact_verification_codes', 'Users read their own verification codes', '6a6b7c2a3a520c44377894171204e8d2', md5('false'))
    ) v (t, p, md5_live, md5_new)
  loop
    -- "public." is written or left out depending on the search path of whoever asks.
    select md5(replace(pg_get_expr(polqual, polrelid), 'public.', '')) into v_md5
      from pg_policy where polrelid = r.t::regclass and polname = r.p;
    if v_md5 is null or v_md5 not in (r.md5_live, r.md5_new) then
      raise exception 'the rule "%" on % is not the one we know', r.p, r.t;
    end if;
  end loop;
end;
$guard$;

do $patch$
declare
  r record;
  v_md5 text;
begin
  for r in
    select * from (values
      ('public.visitor_loan_card(uuid)', 'f413518fc12f25c3f4a42449a6def7e9', 'cf8ddbf19c5465cecca38a46303218d6',
$q$      l.loan_status = 'Requested'::public.loan_status
$q$,
$q$      (l.loan_status = 'Requested'::public.loan_status and l.on_hold_since is null)
$q$),
      ('private.can_see_borrower_finances(uuid)', 'cccee852a92229d3a44b48aa8030079e', '4ac38234c28367472d21a3483610b145',
$q$(l.loan_status = 'Requested'::public.loan_status or l.lender_user_id = auth.uid())$q$,
$q$((l.loan_status = 'Requested'::public.loan_status and l.on_hold_since is null) or l.lender_user_id = auth.uid())$q$)
    ) v (f, md5_live, md5_new, v_old, v_new)
  loop
    select md5(prosrc) into v_md5 from pg_proc where oid = r.f::regprocedure;
    if v_md5 = r.md5_new then continue; end if;
    if v_md5 <> r.md5_live then raise exception '% is not the one we know', r.f; end if;
    execute replace(pg_get_functiondef(r.f::regprocedure), r.v_old, r.v_new);
    select md5(prosrc) into v_md5 from pg_proc where oid = r.f::regprocedure;
    if v_md5 <> r.md5_new then raise exception '% did not come out as planned', r.f; end if;
  end loop;
end;
$patch$;

alter policy "users can read own active restrictions" on public.admin_account_restrictions using (false);
comment on policy "users can read own active restrictions" on public.admin_account_restrictions is
  'Closed: these rows are notes for the team, which reads them through "admins manage account restrictions".';

alter policy "Users read their own verification codes" on public.contact_verification_codes using (false);
comment on policy "Users read their own verification codes" on public.contact_verification_codes is
  'Closed: the app gets its code from start_contact_verification() and start_or_reuse_messenger_code(). Only the server reads the rows.';

alter policy "public loan listings are readable" on public.loans using (
  not (select public.current_user_is_guest())
  and (
    (loan_status = 'Requested'::public.loan_status and on_hold_since is null)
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
comment on policy "public loan listings are readable" on public.loans is
  'People with an account (not signed out, not a guest session) read open requests that are not on hold, and notes that can still be bought. A visitor reads loans only through visitor_request_board() and visitor_loan_card().';

reset lock_timeout;

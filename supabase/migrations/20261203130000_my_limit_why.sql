-- "Why didn't my limit go up?" (George, 2026-12-03: borrowers keep asking).
--
-- One answer for the borrower's LATEST repayment in the last 30 days, only when it did not raise their limit
-- and nothing else on the home screen already explains it or is about to raise it:
--   'top'      their limit is at the top we set from what they earn (sign-up answer or checked proof)
--                → "Show your income" (/documents)
--   'team_top' same, but the team set that top by hand (borrower_limit_ceilings) → ask us on Messenger
--   'small'    that loan was less than their full limit (only full-limit loans grow it) → "borrow your full $X"
--   'check'    anything else (month allowance, a rule we don't explain here) → ask us on Messenger
-- null = nothing to say (no recent repayment, it grew, a raise/spin from it is waiting, not approved).
--
-- The app hides the pill while the "paid late / a little late / repaid early" notice (my_limit_notice) shows,
-- since that card already says why. Joined before 2026-09-01 = George's exceptions: never asked for income
-- proof, so 'top' becomes 'check' for them.
create or replace function public.my_limit_why()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
   v_uid uuid := auth.uid();
   v_cs numeric;
   v_status text;
   v_joined timestamptz;
   v_loan_id uuid;
   v_amount numeric;
   v_limit_at numeric;
   v_repaid timestamptz;
   v_ceil jsonb;
   v_ceiling numeric;
begin
   if v_uid is null then
      return null;
   end if;

   select coalesce(u.cs, 15), u.loan_access_status, u.created_at
     into v_cs, v_status, v_joined
     from public.users u
    where u.id = v_uid;
   if v_status is distinct from 'approved' then
      return null;
   end if;

   select l.id, l.loan_amount, l.credit_limit_at_repayment, l.repaid_at
     into v_loan_id, v_amount, v_limit_at, v_repaid
     from public.loans l
    where l.borrower_user_id = v_uid
      and l.repayment_status = 'Paid'
      and l.refunded_at is null
      and coalesce(l.is_test, false) = false
      and l.repaid_at > now() - interval '30 days'
    order by l.repaid_at desc
    limit 1;
   if v_loan_id is null or v_limit_at is null then
      return null;
   end if;

   -- It grew (from this loan or since), or a raise from it is still on its way / waiting to be claimed.
   if v_cs > v_limit_at + 0.001
      or exists (select 1 from public.loan_progressions p where p.loan_id = v_loan_id)
      or exists (select 1 from public.limit_boost_spins s where s.loan_id = v_loan_id)
      or exists (select 1 from public.limit_claims c where c.user_id = v_uid and c.claimed_at is null)
   then
      return null;
   end if;

   v_ceil := app_private.limit_ceiling(v_uid);
   v_ceiling := nullif(v_ceil ->> 'ceiling', '')::numeric;

   if v_ceiling is not null and v_cs >= v_ceiling - 0.001 then
      return jsonb_build_object(
         'reason', case
            when v_joined < timestamptz '2026-09-01 00:00:00+07' then 'check'
            when v_ceil ->> 'source' = 'team' then 'team_top'
            else 'top' end,
         'since', v_repaid);
   end if;

   if v_amount < v_limit_at - 0.01 then
      return jsonb_build_object('reason', 'small', 'borrowed', v_amount, 'limit', v_limit_at, 'since', v_repaid);
   end if;

   return jsonb_build_object('reason', 'check', 'since', v_repaid);
end;
$$;

revoke all on function public.my_limit_why() from public, anon;
grant execute on function public.my_limit_why() to authenticated, service_role;

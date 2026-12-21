-- Month's growth used up: thank them, nothing about the limit (George, 2026-12-17). Read only: no limit, rule or
-- amount is changed.
--
--   public.my_borrow_again()          what the signed-in borrower can borrow again right now (the paid screen's
--                                     "You can borrow $N again."). Null = a request would be refused, or not known.
--   public.month_growth_used(user)    this month's growth is used up (server only: which Messenger line to send)
--   public.my_limit_why()             the "Your limit stayed the same" card stays away from a repayment made while
--                                     the month was used up (everything else is as before)

create or replace function public.my_borrow_again()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(greatest(floor(least(app_private.paced_limit_at(u.id, now(), true), c.cap_usd)), 0), 0)
  from public.users u
  left join public.borrower_loan_caps c on c.user_id = u.id and not coalesce(c.soft, false)
  where u.id = auth.uid()
    -- the same stops as public.admin_can_borrow_now
    and u.loan_access_status::text = 'approved'
    and coalesce(u.account_status::text, 'active') = 'active'
    and u.blocked_for_good_at is null and u.ghosted_at is null
    and not coalesce(u.loan_requests_blocked, false)
    and u.user_role::text is distinct from 'lender'
    and coalesce(u.market, '') <> 'ID'
    and (u.is_didit::text = 'ACTIVE' or u.is_world_id::text = 'ACTIVE')
    and u.messenger_psid is not null and u.messenger_verified_at is not null
    and (u.whatsapp_verified_at is not null or not coalesce(public.get_whatsapp_reminders_enabled(), false))
    and not app_private.overdue_at(u.id, now())
    and app_private.borrower_cap_in_use(u.id, null) = 0;
$$;
revoke all on function public.my_borrow_again() from public, anon;
grant execute on function public.my_borrow_again() to authenticated, service_role;

create or replace function public.month_growth_used(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app_private.repay_plus_one_room(p_user, now()) ->> 'reason' = 'month', false);
$$;
revoke all on function public.month_growth_used(uuid) from public, anon, authenticated;
grant execute on function public.month_growth_used(uuid) to service_role;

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

   -- Repaid while this month's growth was already used up: nothing they did differently would have raised it, so no
   -- card about the limit (George, 2026-12-17).
   if app_private.safe_num(app_private.repay_plus_one_room(v_uid, v_repaid) ->> 'left') < 1 then
      return null;
   end if;

   if v_amount < v_limit_at - 0.01 then
      return jsonb_build_object('reason', 'small', 'borrowed', v_amount, 'limit', v_limit_at, 'since', v_repaid);
   end if;

   return jsonb_build_object('reason', 'check', 'since', v_repaid);
end;
$$;

-- A partner we no longer work with (a row in app_private.affiliate_dashboard_off, see 20261218030000) must not
-- learn from the app that someone they invited repaid, and a code can stop paying when a friend repays.
--
-- 1. referral_codes.payout_amount = 0 now means "this code pays nothing": a repayment makes no payout row and
--    no "needs money now" team card. Funding (create_referral_code_payout_on_funding) already worked this way.
--    Payouts already earned keep their own amount and stay listed for the team.
-- 2. While someone is in affiliate_dashboard_off, their personal invite code shows no friends, counts or rewards
--    either. Nothing false is shown: the lines are left out, not marked "not repaid".
--    A Pandesal invite reward is held, not lost: it is made on the next sync after their row is deleted.
-- The team's Admin views are untouched.

-- 1. No payout row for a code that pays nothing.
create or replace function private.create_referral_code_payout_on_repayment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  rc public.referral_codes%rowtype;
begin
  if new.repayment_status is distinct from 'Paid'
     or new.refunded_at is not null
     or coalesce(new.is_test, false)
     or new.funded_at is null
     or now() - new.funded_at < interval '24 hours'
     or not app_private.loan_counts_for_affiliate(new)
     or not (case
          when coalesce(new.total_repayment_amount, 0) > 0 then coalesce(new.repaid_amount, 0) >= new.total_repayment_amount
          else coalesce(new.repaid_amount, 0) > 0
        end) then
    return new;
  end if;

  select r.* into rc
  from public.users u
  join public.referral_codes r on r.id = u.redeemed_referral_code_id
  where u.id = new.borrower_user_id;

  if not found
     or rc.owner_user_id is null
     or rc.owner_user_id = new.borrower_user_id
     or rc.owner_user_id is not distinct from new.lender_user_id
     or coalesce(rc.payout_amount, 0) <= 0 then
    return new;
  end if;

  insert into public.referral_code_payouts (referral_code_id, code, owner_user_id, referred_user_id)
  values (rc.id, rc.code, rc.owner_user_id, new.borrower_user_id)
  on conflict (referral_code_id, referred_user_id) do nothing;
  return new;
end;
$function$;

-- 2a. Shark Fighter card data: no friends, no stamps, no money lines.
create or replace function public.get_my_interest_refunds()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_base jsonb := app_private.interest_refunds_base();
  v_mode text;
  v_friends integer;
  v_cards integer;
begin
  if v_me is null then
    return v_base;
  end if;
  if app_private.affiliate_dashboard_is_off(v_me) then
    return v_base || jsonb_build_object(
      'friends', '[]'::jsonb, 'stamps', 0, 'bonusesEarned', 0, 'owedUsd', 0, 'totalRefundedUsd', 0, 'totalEarnedUsd', 0);
  end if;
  v_mode := app_private.invite_reward_mode_for(v_me);
  select count(*) filter (where w.kind = 'invite_friend'), count(*) filter (where w.kind = 'invite_card')
    into v_friends, v_cards
  from public.pandesal_rewards w where w.user_id = v_me and w.kind in ('invite_friend', 'invite_card');
  if v_mode = 'cash' and v_friends = 0 and v_cards = 0 then
    return v_base;   -- today's answer, as is
  end if;
  return v_base || jsonb_build_object(
    'stamps', coalesce((v_base->>'stamps')::int, 0) + v_friends,
    'bonusesEarned', coalesce((v_base->>'bonusesEarned')::int, 0) + v_cards,
    'inviteReward', v_mode,
    'rewardPandesal', app_private.invite_pandesal_amount('invite_friend'),
    'bonusPandesal', app_private.invite_pandesal_amount('invite_card'),
    'pandesalWaiting', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'kind', w.kind, 'amount', floor(w.amount / 1000000.0)::int)
                                                  order by w.created_at, w.kind, w.ref), '[]'::jsonb)
                        from public.pandesal_rewards w
                        where w.user_id = v_me and w.kind in ('invite_friend', 'invite_card') and w.claimed_at is null));
end;
$function$;

-- 2b. Rewards: the same person's invited / repaid counts are 0. Their own streak and vouchers are unchanged.
create or replace function public.get_my_rewards()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with me as (select auth.uid() as id),
  invited as (
    select r.id, r.created_at, app_private.has_on_time_repayment(r.referred_user_id, r.referrer_user_id) as qualified
    from public.friend_referrals r, me
    where r.referrer_user_id = me.id and not app_private.affiliate_dashboard_is_off(me.id)
  ),
  referred_by as (
    select r.id, r.referrer_user_id from public.friend_referrals r, me where r.referred_user_id = me.id
  ),
  claims as (
    select c.id, c.reward, c.friend_referral_id, c.status, c.brand, c.amount_php, c.sent_at, c.received_at, c.receipt_issue_at, c.created_at,
      case when c.status = 'sent' then (
        select coalesce(jsonb_agg(vc.code order by vc.created_at), '[]'::jsonb) from public.voucher_codes vc where vc.claim_id = c.id
      ) else '[]'::jsonb end as links
    from public.voucher_claims c, me where c.user_id = me.id
  ),
  eligible as (
    select t.reward, null::uuid as friend_referral_id, app_private.voucher_amount(t.reward) as amount_php
    from me, unnest(app_private.voucher_rewards()) as t(reward)
    where app_private.voucher_eligible(me.id, t.reward)
  )
  select jsonb_build_object(
    'invitedCount', (select count(*) from invited),
    'qualifiedCount', (select count(*) from invited where qualified),
    'wasReferred', exists (select 1 from referred_by),
    'streak', app_private.repay_reward_preview(me.id),
    'claims', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'reward', reward, 'friendReferralId', friend_referral_id, 'status', status, 'brand', brand,
        'amountPhp', amount_php, 'sentAt', sent_at, 'receivedAt', received_at, 'receiptIssueAt', receipt_issue_at,
        'links', links
      ) order by created_at desc) from claims), '[]'::jsonb),
    'claimable', coalesce((
      select jsonb_agg(jsonb_build_object('reward', e.reward, 'friendReferralId', e.friend_referral_id, 'amountPhp', e.amount_php)
        order by e.amount_php, e.reward)
      from eligible e
      where not exists (
        select 1 from claims c
        where c.reward = e.reward and c.friend_referral_id is not distinct from e.friend_referral_id and c.status <> 'rejected'
      )
    ), '[]'::jsonb)
  )
  from me
  where me.id is not null;
$function$;

-- 2c. A Pandesal reward appearing in the app would itself say "a friend repaid": hold it while they are off.
create or replace function app_private.queue_invite_pandesal(p_inviter uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_friend integer := app_private.invite_pandesal_amount('invite_friend');
  v_card integer := app_private.invite_pandesal_amount('invite_card');
  v_n integer := 0;
  v_due integer;
  v_given integer;
begin
  if app_private.affiliate_dashboard_is_off(p_inviter) then
    return 0;
  end if;
  if v_friend > 0 then
    insert into public.pandesal_rewards (user_id, kind, ref, amount)
    select p_inviter, 'invite_friend', r.id::text, app_private.pe_units(v_friend)
    from public.friend_referrals r
    join public.users fu on fu.id = r.referred_user_id
    where r.referrer_user_id = p_inviter
      and r.payout_eligible
      and r.referred_user_id <> p_inviter
      and not exists (
        select 1 from public.referral_codes rc
        where rc.id = fu.redeemed_referral_code_id and rc.owner_user_id = p_inviter
      )
      and not exists (select 1 from public.interest_refunds ir where ir.friend_referral_id = r.id)
      and exists (
        select 1 from public.loans fl
        where fl.borrower_user_id = r.referred_user_id
          and fl.lender_user_id is distinct from p_inviter
          and not coalesce(fl.is_test, false)
          and app_private.is_fully_repaid_loan(fl)
          and app_private.loan_counts_for_friend_reward(fl)
      )
    order by r.created_at
    on conflict (user_id, kind, ref) do nothing;
    get diagnostics v_n = row_count;
  end if;
  -- A full card (every bonus_every friends, counted across cash and Pandesal) adds the card reward, once each.
  v_due := app_private.invite_stamps(p_inviter) / app_private.friend_bonus_every();
  v_given := app_private.invite_cards_given(p_inviter);
  if v_card > 0 and v_due > v_given then
    insert into public.pandesal_rewards (user_id, kind, ref, amount)
    select p_inviter, 'invite_card', k::text, app_private.pe_units(v_card)
    from generate_series(v_given + 1, v_due) k
    on conflict (user_id, kind, ref) do nothing;
  end if;
  return v_n;
end;
$function$;

-- 2d. Direct table reads. The invited person still reads their own row; admins still read everything.
alter policy "Borrowers read their referrals" on public.friend_referrals
  using (
    (referrer_user_id = (select auth.uid()) and not (select app_private.affiliate_dashboard_is_off((select auth.uid()))))
    or referred_user_id = (select auth.uid())
    or (select app_private.is_moodeng_admin())
  );

alter policy "Borrowers read their interest refunds" on public.interest_refunds
  using (
    (user_id = (select auth.uid()) and not (select app_private.affiliate_dashboard_is_off((select auth.uid()))))
    or (select app_private.is_moodeng_admin())
  );

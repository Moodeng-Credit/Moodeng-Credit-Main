-- PARTNERS SEE TRANSACTION IDS (owner's rule, 2026-12-28): "ID 3F9A2C1B: $5" instead of "Friend 7: $5".
--
-- The ID is the start of OUR reward row's id. It leads nowhere outside Admin. Never use a loan id, a tracking id or the
-- loan's blockchain transaction here: the first two can be matched to a name while a request is on the board, the last
-- one shows the borrower's wallet, amount and repayment. No first name with an initial either: whoever invited
-- "Ana S." knows who that is.
--
-- Same functions as 20261226040000, one key more ('tx'). 'n' stays for pages that are already open.
set lock_timeout = '5s';

-- src/lib/affiliateDashboard.ts (affiliateTxId) and _shared/referralPayouts.ts (payoutTxId) write the same ID.
create or replace function app_private.affiliate_tx_id(p_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$ select upper(left(p_id::text, 8)); $$;
revoke all on function app_private.affiliate_tx_id(uuid) from public, anon, authenticated;

create or replace function app_private.affiliate_partner_view(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := app_private.affiliate_cutoff();
  v_last date := app_private.affiliate_last_payday();
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  -- The team's answer has the codes and the settings; the people in it stay here.
  v_full jsonb := app_private.affiliate_dashboard_for(p_user);
  v_voucher boolean := coalesce((v_full -> 'voucher' ->> 'available')::boolean, false);
  v_sent numeric := coalesce((select sum(a.amount) from public.affiliate_payments a where a.owner_user_id = p_user), 0);
  v_ahead numeric := app_private.affiliate_paid_ahead(p_user);
  v_joined int;
  v_uses jsonb;
  v_sum jsonb;
begin
  -- When they used the code, not when they made the account (a code can be typed later).
  with joined as (
    select u.id, c.code
    from public.users u
    join public.referral_codes c on c.id = u.redeemed_referral_code_id
    left join public.referral_redemptions rr on rr.user_id = u.id
    where c.owner_user_id = p_user and u.id <> p_user and coalesce(rr.redeemed_at, u.created_at) < v_cutoff
    union
    select fr.referred_user_id, fr.code
    from public.friend_referrals fr
    where fr.referrer_user_id = p_user and fr.created_at < v_cutoff
    union
    -- Added by hand on a code the team made: counted from the day the team said yes.
    select rcl.matched_user_id, null
    from public.referral_claims rcl
    join public.referral_codes c on c.id = rcl.referral_code_id
    where c.owner_user_id = p_user and rcl.status = 'approved' and rcl.matched_user_id <> p_user and rcl.decided_at < v_cutoff
  )
  select count(distinct j.id)::int,
    (select coalesce(jsonb_object_agg(x.code, x.uses), '{}'::jsonb)
     from (select j2.code, count(*) as uses from joined j2 where j2.code is not null group by j2.code) x)
  into v_joined, v_uses
  from joined j;

  select jsonb_build_object(
    'as_of', v_last,
    'next_update', app_private.affiliate_payday(v_last + 1),
    'next_payday', app_private.affiliate_payday(v_today),
    'joined', v_joined,
    'earned', t.earned,
    'paid', greatest(t.had, v_sent),
    -- Money already sent ahead comes off first.
    'coming', greatest(0, t.owed - v_ahead),
    'ahead_left', greatest(0, v_ahead - t.owed),
    'pandesal', t.pandesal,
    'friends', t.friends
  ) into v_sum
  from (
    select
      coalesce(sum(e.amount) filter (where e.unit = 'usd'), 0) as earned,
      coalesce(sum(e.amount) filter (where e.unit = 'usd' and e.status in ('paid', 'voucher') and not e.covered), 0) as had,
      coalesce(sum(e.amount) filter (where e.unit = 'usd' and (e.status = 'coming' or e.covered)), 0) as owed,
      coalesce(sum(e.amount) filter (where e.unit = 'pandesal'), 0) as pandesal,
      -- No n = a bonus. ref: only while this money can be taken as a voucher (what submit_voucher_claim asks for).
      coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'n', e.n, 'tx', app_private.affiliate_tx_id(e.id), 'amount', e.amount, 'unit', e.unit, 'status', e.status,
        'ref', case when v_voucher and e.status = 'coming' then e.ref end)) order by e.is_bonus, e.n desc), '[]'::jsonb) as friends
    from app_private.affiliate_earned(p_user, v_cutoff) e
  ) t;

  return jsonb_build_object(
    'unlocked', v_full -> 'unlocked',
    'paused', v_full -> 'paused',
    'voucher', v_full -> 'voucher',
    'codes', (select coalesce(jsonb_agg(c || jsonb_build_object('uses', coalesce((v_uses ->> (c ->> 'code'))::int, 0)) order by o), '[]'::jsonb)
              from jsonb_array_elements(v_full -> 'codes') with ordinality t(c, o)),
    'referrals', '[]'::jsonb,
    -- The name is what they typed. A yes and a no from the team read the same here.
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', rcl.id, 'friend_name', rcl.friend_name,
          'status', case when rcl.status = 'pending' then 'pending' else 'checked' end,
          'created_at', rcl.created_at) order by rcl.created_at desc)
      from public.referral_claims rcl
      where rcl.owner_user_id = p_user and rcl.created_at > now() - interval '30 days'), '[]'::jsonb),
    'summary', v_sum);
end;
$$;

create or replace function public.my_affiliate_invoice()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.state || jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'source', i ->> 'source', 'n', e.n, 'tx', app_private.affiliate_tx_id((i ->> 'id')::uuid), 'amount', (i ->> 'amount')::numeric,
          'label', case when e.n is null then 'Bonus' else app_private.affiliate_tx_id((i ->> 'id')::uuid) end)) order by o)
      from jsonb_array_elements(s.state -> 'items') with ordinality t(i, o)
      left join app_private.affiliate_earned(auth.uid()) e on e.id = (i ->> 'id')::uuid and e.source = i ->> 'source'), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(v - 'items' order by o) from jsonb_array_elements(s.state -> 'invoices') with ordinality t(v, o)), '[]'::jsonb))
  from (select app_private.affiliate_invoice_state(auth.uid()) as state
        where auth.uid() is not null and not app_private.affiliate_dashboard_is_off(auth.uid())) s;
$$;

-- PARTNERS AND INVITERS SEE MONEY, NEVER PEOPLE (owner's rule, 2026-12-25).
--
-- /affiliate answers "what do I earn", nothing about the friends themselves. Nobody outside the team gets a name, a loan
-- or a due date:
--
-- 1. my_affiliate_dashboard() answers totals only: friends joined, earned, paid, coming. Every friend is a number
--    ("Friend 7: $5"). It moves on paydays only (the 15th and the 30th, Bangkok), so a change never tells who repaid.
--    Everyday borrowers get the same answer for their own invite code. The team's view (admin_affiliate_dashboard,
--    admin_affiliate_overdue_friends, admin_affiliate_due_soon_friends) is unchanged.
-- 2. my_affiliate_overdue_friends() and my_affiliate_due_soon_friends() are always empty.
-- 3. The invoice, the payments list and the invite numbers lose names, and wait for the payday too.
-- 4. Payday covers everything a partner earned (repaid friends too, not only funded ones): affiliate_payday_due().
--    Invite Pandesal is given on paydays, not the moment a friend repays.
-- 5. Partners sign three rules before they get a code, and before they see their page again: never take a borrower's
--    payment, never do interviews or video calls, never say you are Moodeng.
-- 6. Direct reads of friend_referrals, interest_refunds and affiliate_invoices by the inviter are closed (the site never
--    used them).
--
-- SWITCH: telegram_bot_settings.partner_rules (on | off): off = nobody is asked to sign. Signatures stay.
-- Money, codes and who gets paid do not change here.
set lock_timeout = '5s';

-- ── 1. Paydays ──────────────────────────────────────────────────────────────────────────────────────────────────────

-- The last payday that has started (Bangkok): the 15th, or the 30th (the last day in February). Pairs with affiliate_payday().
create or replace function app_private.affiliate_last_payday(p_at timestamptz default now())
returns date
language sql
stable
set search_path = ''
as $$
  with d as (select (p_at at time zone 'Asia/Bangkok')::date as day),
  m as (select day, date_trunc('month', day)::date as first from d),
  p as (
    select day, first,
      least(first + 29, (first + interval '1 month - 1 day')::date) as late,
      least((first - interval '1 month')::date + 29, first - 1) as before
    from m
  )
  select case when day >= late then late when day >= first + 14 then first + 14 else before end from p;
$$;

-- What a partner may see: everything from before the last payday began.
create or replace function app_private.affiliate_cutoff(p_at timestamptz default now())
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select app_private.affiliate_last_payday(p_at)::timestamp at time zone 'Asia/Bangkok';
$$;

-- ── 2. The rules partners sign ──────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.partner_agreements (
  id uuid primary key default gen_random_uuid(),
  -- The record stays when the account goes. One signature a person.
  user_id uuid unique references public.users(id) on delete set null,
  signed_name text not null check (length(btrim(signed_name)) between 3 and 120),
  lang text not null check (lang in ('en', 'fil')),
  -- The exact words they signed.
  body text not null,
  signed_at timestamptz not null default clock_timestamp()
);
comment on table public.partner_agreements is 'The rules a partner signs before they get a code: the typed name and the exact words (partner_rules_sign).';
alter table public.partner_agreements enable row level security;
revoke all on public.partner_agreements from public, anon, authenticated;
grant select on public.partner_agreements to authenticated;
drop policy if exists partner_agreements_admin_read on public.partner_agreements;
create policy partner_agreements_admin_read on public.partner_agreements for select to authenticated using (private.current_user_is_admin());

-- The words. A blank line between groups; the first line of a group is its heading (src/lib/partnerRules.ts is the same
-- text, checked by a test).
create or replace function app_private.partner_rules_text(p_lang text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- FIL: native check
  select case when p_lang = 'fil' then
'Ang pangako ko
Hindi ako kukuha ng bayad mula sa borrower. Sa sarili nilang account lang sa moodeng.app sila magbabayad
Hindi ako mag-iinterview o makikipag-video call sa mga borrower
Hindi ko sasabihing ako ang Moodeng

Kapag lumabag ako
Mawawala ang perang hindi pa naibabayad sa akin
Maba-ban ang account ko'
  else
'My promise
I never take a payment from a borrower. They pay only in their own account at moodeng.app
I never do interviews or video calls with borrowers
I never say that I am Moodeng

If I break a rule
I lose the money that is not paid to me yet
My account is banned'
  end;
$$;

create or replace function app_private.partner_rules_signed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_agreements a where a.user_id = p_user);
$$;

create or replace function app_private.partner_rules_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.telegram_bot_settings s where s.key = 'partner_rules' and s.value = 'on');
$$;

-- Owns a code the team made and has not signed. Everyday borrowers with only their own invite code are never asked.
create or replace function app_private.partner_rules_needed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
    and app_private.partner_rules_on()
    and exists (select 1 from public.referral_codes c where c.owner_user_id = p_user)
    and not app_private.partner_rules_signed(p_user);
$$;

-- For /partner/TOKEN (they own no code yet): the words, and whether they still have to sign.
create or replace function public.partner_rules_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'needed', app_private.partner_rules_on() and not app_private.partner_rules_signed(auth.uid()),
    'text', jsonb_build_object('en', app_private.partner_rules_text('en'), 'fil', app_private.partner_rules_text('fil')));
$$;

create or replace function public.partner_rules_sign(p_name text, p_lang text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_lang text := case when p_lang = 'fil' then 'fil' else 'en' end;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  -- A second tap, or signed on another phone: the first signature stands.
  if app_private.partner_rules_signed(v_uid) then return jsonb_build_object('ok', true); end if;
  if cardinality(app_private.name_words(v_name)) < 2 then return jsonb_build_object('ok', false, 'reason', 'name'); end if;
  insert into public.partner_agreements (user_id, signed_name, lang, body)
  values (v_uid, v_name, v_lang, app_private.partner_rules_text(v_lang))
  on conflict (user_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

insert into public.telegram_bot_settings (key, value) values ('partner_rules', 'on') on conflict (key) do nothing;

-- ── 3. What someone earned, without who from ────────────────────────────────────────────────────────────────────────

-- Every reward this person may see now: the ones they already have, and the unpaid ones from before the cutoff.
-- Friends are numbered in the order they were earned (never the order they joined). Unpaid dollars that money sent
-- ahead already covers read as paid. Pandesal is only ever given on a payday, so it needs no cutoff.
create or replace function app_private.affiliate_earned(p_user uuid, p_cutoff timestamptz default app_private.affiliate_cutoff())
returns table (n int, source text, id uuid, is_bonus boolean, amount numeric, unit text, status text, covered boolean, ref uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with items as (
    select 'code' as source, p.id, false as is_bonus, coalesce(p.amount, rc.payout_amount, 0) as amount, 'usd' as unit,
      case p.status when 'paid' then 'paid' else 'coming' end as status, p.created_at as at, null::uuid as ref
    from public.referral_code_payouts p
    join public.referral_codes rc on rc.id = p.referral_code_id
    where p.owner_user_id = p_user and coalesce(p.amount, rc.payout_amount, 0) > 0
    union all
    select 'refund', r.id, r.kind <> 'cash', r.amount_usd, 'usd',
      case r.status when 'sent' then 'paid' when 'voucher' then 'voucher' else 'coming' end, r.created_at,
      case when r.kind = 'cash' and r.status = 'pending' then r.friend_referral_id end
    from public.interest_refunds r
    where r.user_id = p_user
    union all
    select 'pandesal', w.id, w.kind = 'invite_card', floor(w.amount / 1000000.0), 'pandesal',
      case when w.claimed_at is null then 'waiting' else 'claimed' end, w.created_at, null
    from public.pandesal_rewards w
    where w.user_id = p_user and w.kind in ('invite_friend', 'invite_card')
  ),
  shown as (
    select i.*,
      case when not i.is_bonus then row_number() over (partition by i.is_bonus order by i.at, i.id) end as n,
      sum(i.amount) filter (where i.status = 'coming') over (order by i.at, i.id) as owed_so_far
    from items i
    where i.status <> 'coming' or i.at < p_cutoff
  ),
  ahead as materialized (select app_private.affiliate_paid_ahead(p_user) as usd)
  select s.n::int, s.source, s.id, s.is_bonus, s.amount, s.unit, case when c.covered then 'paid' else s.status end, c.covered, s.ref
  from shown s
  cross join ahead a
  cross join lateral (select s.status = 'coming' and s.owed_so_far <= a.usd as covered) c;
$$;

-- The whole answer for /affiliate: codes, claims (their own words back), and totals.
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
        'n', e.n, 'amount', e.amount, 'unit', e.unit, 'status', e.status,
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

create or replace function public.my_affiliate_dashboard()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb);
  end if;
  if app_private.affiliate_dashboard_is_off(v_me) then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb, 'closed', true,
                              'closed_summary', app_private.affiliate_closed_summary(v_me));
  end if;
  -- Partners sign the rules first. Friends who join meanwhile still count.
  if app_private.partner_rules_needed(v_me) then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb, 'rules_needed', true,
                              'rules', jsonb_build_object('en', app_private.partner_rules_text('en'), 'fil', app_private.partner_rules_text('fil')));
  end if;
  -- Every borrower has a personal code; make it on first visit.
  perform public.get_my_invite_code();
  return app_private.affiliate_partner_view(v_me);
end;
$$;

-- Who is late or due soon is for the team only.
create or replace function public.my_affiliate_overdue_friends()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select '[]'::jsonb; $$;

create or replace function public.my_affiliate_due_soon_friends()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select '[]'::jsonb; $$;

-- The note under a payment is ours (it names friends).
create or replace function public.my_affiliate_payments()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select p || jsonb_build_object('payments', coalesce((
      select jsonb_agg(x - 'note' order by o) from jsonb_array_elements(p -> 'payments') with ordinality t(x, o)), '[]'::jsonb))
  from (select app_private.affiliate_payments_for(auth.uid()) as p
        where auth.uid() is not null and not app_private.affiliate_dashboard_is_off(auth.uid())) s;
$$;

-- ── 4. The monthly invoice ──────────────────────────────────────────────────────────────────────────────────────────

-- Same as before, with one cutoff for what is shown and what is sent. Keeps the names: this one is for the team.
create or replace function app_private.affiliate_invoice_state(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_cutoff timestamptz := app_private.affiliate_cutoff();
  v_items jsonb := coalesce((
    select jsonb_agg(i order by o) from jsonb_array_elements(app_private.affiliate_owed_items(p_user)) with ordinality t(i, o)
    where (i ->> 'at')::timestamptz < v_cutoff), '[]'::jsonb);
  v_owed numeric := coalesce((select sum((i->>'amount')::numeric) from jsonb_array_elements(v_items) i), 0);
  v_ahead numeric := least(v_owed, app_private.affiliate_paid_ahead(p_user));
begin
  return jsonb_build_object(
    'open_month', app_private.affiliate_invoice_month(),
    'owed', round(v_owed, 2),
    'ahead', round(v_ahead, 2),
    'amount', round(v_owed - v_ahead, 2),
    'items', v_items,
    'wallet_address', (select wallet_address from public.users where id = p_user),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'month', month, 'amount', amount, 'items', items, 'created_at', created_at,
        'paid', app_private.affiliate_invoice_paid(items)) order by month desc)
      from public.affiliate_invoices where owner_user_id = p_user), '[]'::jsonb)
  );
end;
$$;

-- What the partner sees of it: "Friend 3", the same numbers as on the page, and no lines of older invoices.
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
          'source', i ->> 'source', 'n', e.n, 'amount', (i ->> 'amount')::numeric,
          'label', case when e.n is null then 'Bonus' else 'Friend ' || e.n end)) order by o)
      from jsonb_array_elements(s.state -> 'items') with ordinality t(i, o)
      left join app_private.affiliate_earned(auth.uid()) e on e.id = (i ->> 'id')::uuid and e.source = i ->> 'source'), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(v - 'items' order by o) from jsonb_array_elements(s.state -> 'invoices') with ordinality t(v, o)), '[]'::jsonb))
  from (select app_private.affiliate_invoice_state(auth.uid()) as state
        where auth.uid() is not null and not app_private.affiliate_dashboard_is_off(auth.uid())) s;
$$;

-- ── 5. Numbers on the invite card ───────────────────────────────────────────────────────────────────────────────────

create or replace function public.get_my_interest_refunds()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_me uuid := auth.uid();
  v_base jsonb := app_private.interest_refunds_base();
  v_cutoff timestamptz := app_private.affiliate_cutoff();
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
  -- No friends one by one, and nothing that moves between paydays: it would tell who just repaid.
  v_base := v_base || (
    select jsonb_build_object(
      'friends', '[]'::jsonb,
      'stamps', count(*) filter (where r.kind = 'cash'),
      'bonusesEarned', count(*) filter (where r.kind = 'bonus'),
      'owedUsd', coalesce(sum(r.amount_usd) filter (where r.status = 'pending'), 0))
    from public.interest_refunds r
    where r.user_id = v_me and (r.status <> 'pending' or r.created_at < v_cutoff));
  v_mode := app_private.invite_reward_mode_for(v_me);
  select count(*) filter (where w.kind = 'invite_friend'), count(*) filter (where w.kind = 'invite_card')
    into v_friends, v_cards
  from public.pandesal_rewards w where w.user_id = v_me and w.kind in ('invite_friend', 'invite_card');
  if v_mode = 'cash' and v_friends = 0 and v_cards = 0 then
    return v_base;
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
$$;

-- The same answer as before without qualifiedCount (how many friends repaid on time, live; no screen shows it).
create or replace function public.get_my_rewards()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with me as (select auth.uid() as id),
  invited as (
    select r.id
    from public.friend_referrals r, me
    where r.referrer_user_id = me.id and r.created_at < app_private.affiliate_cutoff() and not app_private.affiliate_dashboard_is_off(me.id)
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
$$;

-- ── 6. Paydays pay everything ───────────────────────────────────────────────────────────────────────────────────────

-- Who may earn from their own invite code right now (the check queue_interest_refunds always made).
create or replace function app_private.can_earn_invites(p_inviter uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_inviter is not null
    and not exists (select 1 from app_private.voucher_blocked_users b where b.user_id = p_inviter)
    and not app_private.has_overdue_loan(p_inviter)
    and app_private.is_affiliate(p_inviter);
$$;

create or replace function app_private.queue_interest_refunds(p_inviter uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_queued integer := 0;
begin
  if not app_private.can_earn_invites(p_inviter) then
    return 0;
  end if;

  -- Pandesal mode (invite_reward): never cash, and only on a payday (give_invite_pandesal), so the moment it
  -- arrives never tells which friend just repaid.
  if app_private.invite_reward_mode_for(p_inviter) = 'pandesal' then
    return 0;
  end if;

  insert into public.interest_refunds (user_id, friend_referral_id, loan_id, interest_usd, amount_usd, kind)
  select p_inviter, r.id, null, 0, app_private.friend_reward_usd(), 'cash'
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
    and not exists (select 1 from public.pandesal_rewards w where w.user_id = p_inviter and w.kind = 'invite_friend' and w.ref = r.id::text)
    and exists (
      select 1 from public.loans fl
      where fl.borrower_user_id = r.referred_user_id
        and fl.lender_user_id is distinct from p_inviter
        and not coalesce(fl.is_test, false)
        and app_private.is_fully_repaid_loan(fl)
        and app_private.loan_counts_for_friend_reward(fl)
    )
  order by r.created_at
  on conflict do nothing;

  get diagnostics v_queued = row_count;

  -- Shark Fighter Card: every 10th friend paid (a full card) adds the bonus, once per full card.
  insert into public.interest_refunds (user_id, friend_referral_id, loan_id, interest_usd, amount_usd, kind)
  select p_inviter, null, null, 0, app_private.friend_bonus_usd(), 'bonus'
  from generate_series(
    1,
    greatest(0,
      app_private.invite_stamps(p_inviter)
        / app_private.friend_bonus_every()
      - app_private.invite_cards_given(p_inviter))
  );

  return v_queued;
end;
$$;

-- Payday: every inviter in Pandesal mode gets what their friends earned them since the last one. Safe to run twice.
create or replace function app_private.give_invite_pandesal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inviter uuid;
  v_given integer := 0;
begin
  for v_inviter in select distinct r.referrer_user_id from public.friend_referrals r where r.payout_eligible loop
    begin
      if app_private.can_earn_invites(v_inviter) and app_private.invite_reward_mode_for(v_inviter) = 'pandesal' then
        v_given := v_given + app_private.queue_invite_pandesal(v_inviter);
      end if;
    exception when others then
      raise warning 'give_invite_pandesal failed for %: %', v_inviter, sqlerrm;
    end;
  end loop;
  return v_given;
end;
$$;

-- For the payday post to the team: everyone we owe from before today, with the lines (names are for the team), the money
-- already sent ahead, and whether they signed the rules. People whose program we closed are left out.
create or replace function public.affiliate_payday_due()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'username', u.username, 'display_name', u.display_name, 'email', u.email, 'wallet_address', u.wallet_address,
      'owed', s.state -> 'owed', 'ahead', s.state -> 'ahead', 'amount', s.state -> 'amount', 'items', s.state -> 'items',
      'rules_missing', app_private.partner_rules_needed(u.id)
    ) order by u.display_name, u.id), '[]'::jsonb)
  from (
    select p.owner_user_id as id from public.referral_code_payouts p where p.status = 'unpaid' and p.owner_user_id is not null
    union
    select r.user_id from public.interest_refunds r where r.status = 'pending'
  ) o
  join public.users u on u.id = o.id
  cross join lateral (select app_private.affiliate_invoice_state(u.id) as state) s
  where not app_private.affiliate_dashboard_is_off(u.id) and (s.state ->> 'owed')::numeric > 0;
$$;

create or replace function private.affiliate_payday_tick(p_force boolean default false)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'vault', 'net'
as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_payday boolean := v_today = app_private.affiliate_payday(v_today);
  project_url text;
  service_key text;
begin
  if not p_force and not v_payday then
    return false;
  end if;
  if v_payday then
    perform app_private.give_invite_pandesal();
  end if;
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1;
  select decrypted_secret into service_key from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1;
  if project_url is null or service_key is null then
    raise warning 'Affiliate payday skipped: project URL or secret key missing from vault.';
    return false;
  end if;
  perform net.http_post(
    url := project_url || '/functions/v1/referral-payout-telegram-notification',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
    body := jsonb_build_object('payday', v_today));
  return true;
end;
$$;

-- ── 7. No code without the rules ────────────────────────────────────────────────────────────────────────────────────

create or replace function public.claim_affiliate_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  v_inv public.affiliate_invites%rowtype;
  v_rc public.referral_codes%rowtype;
  v_role text;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  select * into v_inv from public.affiliate_invites where token = btrim(coalesce(p_token, '')) for update;
  if not found then
    raise exception 'invite_not_found';
  end if;
  select * into v_rc from public.referral_codes where id = v_inv.referral_code_id for update;

  if (v_inv.claimed_by is not null and v_inv.claimed_by <> uid)
     or (v_rc.owner_user_id is not null and v_rc.owner_user_id <> uid) then
    raise exception 'invite_already_claimed';
  end if;
  -- Your own code can't be one you signed up with.
  if exists (select 1 from public.users where id = uid and redeemed_referral_code_id = v_rc.id) then
    raise exception 'invite_own_code';
  end if;
  -- The three rules come first (partner_rules_sign).
  if app_private.partner_rules_on() and not app_private.partner_rules_signed(uid) then
    raise exception 'invite_rules_first';
  end if;

  update public.referral_codes set owner_user_id = uid, updated_at = now() where id = v_rc.id;
  update public.affiliate_invites set claimed_by = uid, claimed_at = coalesce(claimed_at, now()) where token = v_inv.token;

  -- New accounts become affiliates: no role yet, or a "borrower" set during sign-up (under a day old,
  -- no loans, never asked for loan access). Real borrowers and lenders keep their role.
  update public.users u
     set user_role = 'affiliate', prescreen_path = false
   where u.id = uid
     and (u.user_role is null
          or (u.user_role = 'borrower'
              and u.created_at > now() - interval '1 day'
              and coalesce(u.loan_access_status::text, 'none') = 'none'
              and not exists (select 1 from public.loans l where l.borrower_user_id = u.id)
              and not exists (select 1 from public.loan_access_requests r where r.user_id = u.id)));

  select user_role into v_role from public.users where id = uid;
  return jsonb_build_object('code', v_rc.code, 'role', v_role);
end;
$$;

-- ── 8. Direct reads ─────────────────────────────────────────────────────────────────────────────────────────────────

-- The friend keeps their own row (who invited me); the inviter had one row per friend, with the friend's account id.
drop policy if exists "Borrowers read their referrals" on public.friend_referrals;
create policy "Borrowers read their referrals" on public.friend_referrals for select to authenticated
  using (referred_user_id = (select auth.uid()) or (select app_private.is_moodeng_admin()));

-- One row per friend, made the moment that friend repaid.
drop policy if exists "Borrowers read their interest refunds" on public.interest_refunds;
create policy "Borrowers read their interest refunds" on public.interest_refunds for select to authenticated
  using ((select app_private.is_moodeng_admin()));

-- The lines of a sent invoice carry names (affiliate_invoices_admin stays).
drop policy if exists affiliate_invoices_own on public.affiliate_invoices;

-- ── 9. Who may call what ────────────────────────────────────────────────────────────────────────────────────────────

revoke all on function
  app_private.affiliate_last_payday(timestamptz), app_private.affiliate_cutoff(timestamptz), app_private.partner_rules_text(text),
  app_private.partner_rules_signed(uuid), app_private.partner_rules_on(), app_private.partner_rules_needed(uuid),
  app_private.affiliate_earned(uuid, timestamptz), app_private.affiliate_partner_view(uuid), app_private.affiliate_invoice_state(uuid),
  app_private.can_earn_invites(uuid), app_private.give_invite_pandesal(), app_private.queue_interest_refunds(uuid)
  from public, anon, authenticated;
revoke all on function public.affiliate_payday_due() from public, anon, authenticated;
grant execute on function public.affiliate_payday_due() to service_role;
revoke all on function public.partner_rules_state(), public.partner_rules_sign(text, text) from public, anon;
grant execute on function public.partner_rules_state(), public.partner_rules_sign(text, text) to authenticated;

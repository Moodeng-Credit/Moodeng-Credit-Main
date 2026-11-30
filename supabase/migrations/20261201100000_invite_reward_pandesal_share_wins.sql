-- Borrower invites pay Pandesal; "Share my win" switch (owner, 2026-11-30; docs/INCOME_INTAKE_AND_LADDER_SPEC
-- sections 6t and 6u). Contract for the app: get_my_interest_refunds() (new keys below) and my_share_wins().
--
-- 1. INVITE REWARD. Switch telegram_bot_settings 'invite_reward':
--      'cash' (default)  today, exactly: the personal-code reward is $2 USDC per friend who repays on time and
--                        $20 per full Shark Fighter Card (interest_refunds kind 'cash' / 'bonus', paid by hand
--                        from Admin -> Affiliates). Nothing in this file changes an answer in this mode while
--                        nobody has an invite Pandesal row (supabase/tests/invite_reward_pandesal.test.sql
--                        compares every output with the untouched chain).
--      'pandesal'        (or 'test' + invite_reward_test_user_ids) the same friend, under the same rules (friend
--                        repays on time; inviter has repaid a loan, is not overdue, not blocked) earns a "to claim"
--                        Pandesal reward instead: public.pandesal_rewards kind 'invite_friend' (ref = the
--                        friend_referrals id) and, per full card of 10, kind 'invite_card' (ref = card number).
--                        Claimed with the existing public.claim_pandesal(id), like every other Pandesal reward.
--                        NO interest_refunds row is written in this mode, so nothing reaches the team's payout
--                        list, the bills digest, the invoice, or the Telegram "pay now" card
--                        (notify_interest_refund fires on interest_refunds inserts only).
--    Who is in Pandesal mode: the switch says so for them AND the Pandesal balance is on for them
--    (app_private.pe_on('pandesal_spend', user)), so a reward can always be claimed. Everyone else, and every
--    Indonesia account (pe_on is never true there), stays on cash.
--    Amounts (Pandesal, telegram_bot_settings 'pandesal_economy' -> rewards, read with defaults; clamped 0..500):
--      invite_friend 30  = one +$1 at the bakery (prices.limit 30) = 3 of your own on-time payments (on_time 10).
--      invite_card  150  = half of a card's 300 again (the old card doubled: $20 on $20). Limit growth from the
--                          bakery stays inside the tier's monthly cap, so a big card cannot outrun the ladder.
--    Partner / affiliate / team codes (referral_codes: payout_amount, /partner links, MAHJID) are untouched:
--    they never go through this queue (referral_code_payouts).
--    ROLLBACK SAFETY (any mode): a friend already rewarded in Pandesal is never paid cash, and a friend already
--    paid cash is never rewarded in Pandesal. Stamps and full cards are counted across both tables, so a card
--    is never paid twice and never skipped when the switch moves either way.
--    Rows created before the switch stay what they are: pending cash rows stay in the payout list and are paid
--    as today; nothing is converted or deleted.
--
--    HOW (two existing functions are patched from their LIVE definition, never re-pasted; each replacement must
--    match or this file stops; re-running finds them already patched and does nothing):
--      app_private.queue_interest_refunds   + one branch after its guard (Pandesal mode -> the new queue),
--                                            + the dedupe also looks at Pandesal invite rows,
--                                            + the card count adds Pandesal stamps / cards (0 when none).
--      app_private.affiliate_dashboard_for  + 'pandesal' and 'pandesal_claimed' on a personal friend's row,
--                                              only when that friend has an invite Pandesal row.
--    public.get_my_interest_refunds is RENAMED (body untouched) to app_private.interest_refunds_base and wrapped:
--    the wrapper answers the old JSON as is unless the caller is in Pandesal mode or has invite Pandesal rows;
--    then it adds stamps/cards from Pandesal and the keys inviteReward, rewardPandesal, bonusPandesal,
--    pandesalWaiting (unclaimed invite rewards: id, kind, amount).
--
-- 2. SHARE MY WIN. Switch 'share_wins': off (default) | test (share_wins_test_user_ids) | on. The app asks
--    public.my_share_wins() -> {"ok": true, "on": bool}; off, unknown, signed out or Indonesia = false. The
--    share card is drawn on the phone: nothing is stored or posted by the server.
--
-- ROLLBACK: invite_reward = 'cash', share_wins = 'off'. Waiting invite Pandesal stays claimable. To take the code
-- out: re-create app_private.queue_interest_refunds and app_private.affiliate_dashboard_for from their previous
-- migrations, then `drop function public.get_my_interest_refunds(); alter function
-- app_private.interest_refunds_base() set schema public; alter function public.interest_refunds_base() rename to
-- get_my_interest_refunds; grant execute on function public.get_my_interest_refunds() to authenticated;`
-- Safe to run more than once. Apply after 20261130150500_pandesal_economy_ledger.

insert into public.telegram_bot_settings (key, value) values
  ('invite_reward', 'cash'), ('invite_reward_test_user_ids', ''),
  ('share_wins', 'off'), ('share_wins_test_user_ids', '')
on conflict (key) do nothing;

-- ── the two new reward kinds ───────────────────────────────────────────────────────────────────────────
alter table public.pandesal_rewards drop constraint if exists pandesal_rewards_kind_check;
alter table public.pandesal_rewards add constraint pandesal_rewards_kind_check
  check (kind in ('first_on_time', 'streak_3', 'streak_5', 'tier_prime', 'tier_apex', 'spin_prize', 'feed_7',
                  'invite_friend', 'invite_card'));

-- ── who is in Pandesal mode for invites ────────────────────────────────────────────────────────────────
create or replace function app_private.invite_reward_mode_for(p_user uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting('invite_reward');
begin
  if p_user is null or v not in ('pandesal', 'test') then
    return 'cash';
  end if;
  if v = 'test' and not (lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('invite_reward_test_user_ids'), '\s', '', 'g')), ','))) then
    return 'cash';
  end if;
  -- a reward must be claimable: the Pandesal balance has to be on for them (never for Indonesia)
  if not app_private.pe_on('pandesal_spend', p_user) then
    return 'cash';
  end if;
  return 'pandesal';
exception when others then
  return 'cash';   -- anything unreadable: today's behaviour
end;
$function$;

-- Whole Pandesal for 'invite_friend' (30) or 'invite_card' (150), from pandesal_economy.rewards when set.
create or replace function app_private.invite_pandesal_amount(p_kind text)
returns integer language sql stable security definer set search_path to '' as $function$
  select app_private.pe_int(app_private.pe_cfg()->'rewards'->>p_kind,
                            case p_kind when 'invite_friend' then 30 when 'invite_card' then 150 else 0 end, 0, 500);
$function$;

-- Stamps (friends rewarded, either way) and full cards rewarded (either way).
create or replace function app_private.invite_stamps(p_user uuid)
returns integer language sql stable security definer set search_path to '' as $function$
  select (select count(*)::int from public.interest_refunds where user_id = p_user and kind = 'cash')
       + (select count(*)::int from public.pandesal_rewards where user_id = p_user and kind = 'invite_friend');
$function$;
create or replace function app_private.invite_cards_given(p_user uuid)
returns integer language sql stable security definer set search_path to '' as $function$
  select (select count(*)::int from public.interest_refunds where user_id = p_user and kind = 'bonus')
       + (select count(*)::int from public.pandesal_rewards where user_id = p_user and kind = 'invite_card');
$function$;

-- The Pandesal queue. Called by app_private.queue_interest_refunds AFTER its guard (inviter not blocked, not
-- overdue, has repaid a loan), so the same people qualify. The same friends qualify as for the cash row.
-- Idempotent (unique user, kind, ref). Returns how many friends were rewarded now.
create or replace function app_private.queue_invite_pandesal(p_inviter uuid)
returns integer language plpgsql security definer set search_path to '' as $function$
declare
  v_friend integer := app_private.invite_pandesal_amount('invite_friend');
  v_card integer := app_private.invite_pandesal_amount('invite_card');
  v_n integer := 0;
  v_due integer;
  v_given integer;
begin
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

-- ── patch the live queue (cash path unchanged while there are no Pandesal invite rows) ─────────────────
do $patch$
declare
  v_def text;
  v_edits text[][] := array[
    array[
'     or not app_private.is_affiliate(p_inviter) then
    return 0;
  end if;
',
'     or not app_private.is_affiliate(p_inviter) then
    return 0;
  end if;

  -- invite_reward (20261201100000): Pandesal mode rewards the same friends in Pandesal, never cash.
  if app_private.invite_reward_mode_for(p_inviter) = ''pandesal'' then
    return app_private.queue_invite_pandesal(p_inviter);
  end if;
'],
    array[
'    and not exists (select 1 from public.interest_refunds ir where ir.friend_referral_id = r.id)
',
'    and not exists (select 1 from public.interest_refunds ir where ir.friend_referral_id = r.id)
    and not exists (select 1 from public.pandesal_rewards w where w.user_id = p_inviter and w.kind = ''invite_friend'' and w.ref = r.id::text)
'],
    array[
'(select count(*)::int from public.interest_refunds where user_id = p_inviter and kind = ''cash'')',
'app_private.invite_stamps(p_inviter)'],
    array[
'(select count(*)::int from public.interest_refunds where user_id = p_inviter and kind = ''bonus'')',
'app_private.invite_cards_given(p_inviter)']
  ];
  i int;
begin
  v_def := pg_get_functiondef('app_private.queue_interest_refunds(uuid)'::regprocedure);
  if position('invite_reward_mode_for' in v_def) > 0 then
    return; -- already patched
  end if;
  for i in 1 .. array_length(v_edits, 1) loop
    if position(v_edits[i][1] in v_def) = 0 then
      raise exception 'queue_interest_refunds patch % did not match the live definition', i;
    end if;
    v_def := replace(v_def, v_edits[i][1], v_edits[i][2]);
  end loop;
  execute v_def;
end
$patch$;

-- ── patch the live /affiliate dashboard: a personal friend's Pandesal reward, only when there is one ───
do $patch$
declare
  v_def text;
  v_edits text[][] := array[
    array[
'      coalesce(p.earned_on = ''funded'', false) as funded_reward
    from referred r',
'      coalesce(p.earned_on = ''funded'', false) as funded_reward,
      pw.amount as pandesal_amount,
      pw.claimed as pandesal_claimed
    from referred r'],
    array[
'    left join public.interest_refunds ir on r.personal and ir.friend_referral_id = r.friend_referral_id and ir.kind = ''cash''
',
'    left join public.interest_refunds ir on r.personal and ir.friend_referral_id = r.friend_referral_id and ir.kind = ''cash''
    left join lateral (
      select floor(w.amount / 1000000.0)::int as amount, w.claimed_at is not null as claimed
      from public.pandesal_rewards w
      where r.personal and w.user_id = v_me and w.kind = ''invite_friend'' and w.ref = r.friend_referral_id::text
    ) pw on true
'],
    array[
'''funded_reward'', funded_reward
      ) order by created_at desc)',
'''funded_reward'', funded_reward
      ) || case when pandesal_amount is not null
                then jsonb_build_object(''pandesal'', pandesal_amount, ''pandesal_claimed'', pandesal_claimed)
                else ''{}''::jsonb end
        order by created_at desc)']
  ];
  i int;
begin
  v_def := pg_get_functiondef('app_private.affiliate_dashboard_for(uuid)'::regprocedure);
  if position('pandesal_claimed' in v_def) > 0 then
    return; -- already patched
  end if;
  for i in 1 .. array_length(v_edits, 1) loop
    if position(v_edits[i][1] in v_def) = 0 then
      raise exception 'affiliate_dashboard_for patch % did not match the live definition', i;
    end if;
    v_def := replace(v_def, v_edits[i][1], v_edits[i][2]);
  end loop;
  execute v_def;
end
$patch$;

-- ── get_my_interest_refunds: the live body is renamed (not copied) and wrapped ─────────────────────────
do $wrap$
begin
  if pg_get_functiondef('public.get_my_interest_refunds()'::regprocedure) not like '%interest_refunds_base%' then
    drop function if exists app_private.interest_refunds_base();
    alter function public.get_my_interest_refunds() rename to interest_refunds_base;
    alter function public.interest_refunds_base() set schema app_private;
  end if;
end
$wrap$;
revoke all on function app_private.interest_refunds_base() from public, anon, authenticated;

create or replace function public.get_my_interest_refunds()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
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

-- ── Share my win ───────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.share_wins_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting('share_wins');
begin
  if p_user is null or v not in ('on', 'test') then
    return false;
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    return false;
  end if;
  return v = 'on' or lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('share_wins_test_user_ids'), '\s', '', 'g')), ','));
exception when others then
  return false;
end;
$function$;

create or replace function public.my_share_wins()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('ok', true, 'on', coalesce(app_private.share_wins_on(auth.uid()), false));
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.invite_reward_mode_for(uuid) from public, anon, authenticated;
revoke all on function app_private.invite_pandesal_amount(text) from public, anon, authenticated;
revoke all on function app_private.invite_stamps(uuid) from public, anon, authenticated;
revoke all on function app_private.invite_cards_given(uuid) from public, anon, authenticated;
revoke all on function app_private.queue_invite_pandesal(uuid) from public, anon, authenticated;
revoke all on function app_private.share_wins_on(uuid) from public, anon, authenticated;
revoke all on function public.get_my_interest_refunds() from public;
grant execute on function public.get_my_interest_refunds() to authenticated;
revoke all on function public.my_share_wins() from public, anon;
grant execute on function public.my_share_wins() to authenticated;

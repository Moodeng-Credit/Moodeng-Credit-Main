-- Bakery clarity (2026-12-01): the shelf says WHY an item can't be traded, and "How to bake more" gets its
-- numbers from the server. DISPLAY ONLY: nothing about what may be traded changes.
-- APPLY ORDER: after 20261130151000_pandesal_economy_bakery.sql and 20261130152000_pandesal_economy_games.sql.
-- Safe to run again.
--
-- What changes: app_private.bakery_shelf_at is replaced by the same function with MORE keys. Every key it
-- answered before is computed exactly as before (same block functions, same prices, same "available" and
-- "reason"). bakery_block_at, the block functions and bakery_trade_at are NOT touched: what is allowed,
-- refused and charged is unchanged.
--
-- New keys
--   items[].why       a finer word for a refusal (null when there is nothing safe or useful to add):
--                       'soon'      limit raises are not live yet (the ladder gate is closed or before its
--                                   start date), or the fee discount is switched off for them
--                       'never'     the +$1 / lucky try can never be bought by this person (no monthly room
--                                   at all on their rules): the app hides the item
--                       'wins'      the lucky try: the two lucky +$1s of the last 30 days are used
--                       'have_one'  the fee coupon: they already hold one, unused
--                       'monthly'   the fee coupon: one every 30 days, they had one
--                     Account states (paused, not approved, blocked) and the fee discount's lifetime room stay
--                     neutral (why null): the borrower is never told those here.
--   items[].back_on   a Manila date (YYYY-MM-DD) when the item comes back, when it is known: month_full (the
--                     month's budget frees, app_private.budget_frees_at), 'wins', 'monthly'. Else null.
--   items[].wins_cap  for the lucky try: how many lucky +$1s 30 days allow (2, the game's rule).
--   earn              the real rates for "How to bake more", read with the payers' own clamped readers:
--                       games: {daily_cap} when the fiesta games are on for them (app_private.games_cfg())
--                       feed:  {every, amount} when the hub is on for them (the 7-day feeding reward)
-- ROLLBACK: re-run the "create or replace function app_private.bakery_shelf_at" block of
-- 20261130151000_pandesal_economy_bakery.sql and drop app_private.bakery_why_at.

create or replace function app_private.bakery_why_at(p_user uuid, p_item text, p_reason text, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_soon boolean;
  v_info jsonb;
  v_budget numeric;
  v_why text;
  v_back timestamptz;
  v_wins integer;
begin
  if p_reason is null then
    return jsonb_build_object('why', null, 'back_on', null);
  end if;
  if p_item in ('limit', 'lucky') then
    v_soon := to_regprocedure('app_private.sure_bump_at(uuid, text, uuid, timestamptz, boolean)') is null
              or not app_private.ladder_live() or p_now < app_private.ladder5_from();
    if v_soon then
      v_why := 'soon';
    else
      v_info := app_private.limit_ceiling(p_user);
      select b.budget_usd into v_budget from app_private.growth_budget(v_info) b;
      if p_reason in ('not_now', 'tried_today') and (v_budget is null or v_budget <= 0)
         and exists (select 1 from public.users u where u.id = p_user and u.loan_access_status::text = 'approved'
                       and not coalesce(u.credit_progression_paused, false)) then
        v_why := 'never';
      elsif p_reason = 'month_full' then
        v_back := app_private.budget_frees_at(p_user, p_now);
      elsif p_item = 'lucky' and p_reason = 'not_now' and app_private.pandesal_dollar_block_at(p_user, p_now) is null then
        select count(*), min(t.created_at) into v_wins, v_back
        from (select t.created_at from public.game_lucky_tries t
              where t.user_id = p_user and t.won and t.created_at >= p_now - interval '30 days'
              order by t.created_at desc limit 2) t;
        if v_wins >= 2 then
          v_why := 'wins';
          v_back := v_back + interval '30 days';
        else
          v_back := null;
        end if;
      end if;
    end if;
  elsif p_item = 'fee' and p_reason = 'not_now' then
    begin
      if to_regprocedure('public.fee_discount_enabled_for(uuid)') is null or not public.fee_discount_enabled_for(p_user) then
        v_why := 'soon';
      elsif app_private.pandesal_ok(p_user) then
        if (public.fee_discount_available_credit(p_user)).id is not null then
          v_why := 'have_one';
        else
          select max(c.earned_at) + interval '30 days' into v_back from public.fee_discount_credits c
          where c.user_id = p_user and c.earned_at > now() - interval '30 days';
          if v_back is not null then
            v_why := 'monthly';
          end if;
        end if;
      end if;
    exception when others then
      v_why := null;
      v_back := null;
    end;
  end if;
  return jsonb_build_object('why', v_why,
    'back_on', case when v_back is not null then to_char((v_back at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') end);
end;
$function$;

create or replace function app_private.bakery_shelf_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
  v_items jsonb := '[]'::jsonb;
  v_item text;
  v_price integer;
  v_why text;
  v_have integer;
  v_on_time integer;
  v_info jsonb;
  v_cs numeric;
  v_games jsonb;
  v_cap integer;
begin
  if not app_private.pe_on('bakery', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);
  perform app_private.pandesal_sync_rewards(p_user, p_now);
  v_have := floor(v_bal / 1000000.0);
  foreach v_item in array array['limit', 'spin', 'lucky', 'fee'] loop
    v_price := app_private.bakery_price(v_item);
    v_why := app_private.bakery_block_at(p_user, v_item, p_now);
    v_items := v_items || (jsonb_build_object('id', v_item, 'price', v_price, 'can_afford', v_have >= v_price,
      'need', greatest(v_price - v_have, 0), 'available', v_why is null, 'reason', v_why,
      'gives', case v_item when 'limit' then '{"limit_amount": 1}'::jsonb when 'spin' then '{"spins": 1}'::jsonb
                           when 'lucky' then '{"lucky_tries": 1}'::jsonb else '{"fee_amount": 1}'::jsonb end)
      || app_private.bakery_why_at(p_user, v_item, v_why, p_now)
      || case when v_item = 'lucky' then '{"wins_cap": 2}'::jsonb else '{}'::jsonb end);
  end loop;
  v_on_time := app_private.pe_int(app_private.pe_cfg()->>'on_time', 10, 1, 1000);
  v_info := app_private.limit_ceiling(p_user);
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  if app_private.pe_on('games', p_user) and to_regprocedure('app_private.games_cfg()') is not null then
    v_cap := (app_private.games_cfg()->>'daily_net_cap')::integer;
    v_games := case when v_cap > 0 then jsonb_build_object('daily_cap', v_cap) end;
  end if;
  return jsonb_build_object('ok', true,
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0), 'to_spend', v_have,
    'items', v_items,
    'month', app_private.pandesal_month_at(p_user, p_now),
    'limit', jsonb_build_object('now', v_cs, 'top', case when app_private.grows_on_tier(v_info) then floor(app_private.safe_num(v_info->>'ceiling')) end),
    'awards', app_private.pe_cfg()->'awards',
    'hint', jsonb_build_object('on_time_payments', ceil(greatest(app_private.bakery_price('limit') - v_have, 0)::numeric / v_on_time)),
    'earn', jsonb_build_object(
      'games', v_games,
      'feed', case when app_private.pe_on('hub', p_user) then jsonb_build_object(
                'every', app_private.pe_int(app_private.pe_cfg()->'feed'->>'milestone_every', 7, 2, 365),
                'amount', app_private.pe_int(app_private.pe_cfg()->'rewards'->>'feed_7', 5, 0, 500)) end));
end;
$function$;

revoke all on function app_private.bakery_why_at(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function app_private.bakery_shelf_at(uuid, timestamptz) from public, anon, authenticated;

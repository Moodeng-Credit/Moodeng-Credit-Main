-- Pandesal economy, part 2 of 4: Moodeng's Panaderya (the bakery). Spec 6n, 6o, 6p, 6q, 6k.
-- APPLY ORDER: after 20261130150500_pandesal_economy_ledger.sql and after the whole of
-- release/tiers-data-games (it CALLS their functions; it copies none of their rules). Safe to run again.
--
-- Switch: telegram_bot_settings 'bakery' (off | test | on, default off) AND 'pandesal_spend'.
-- Points only: nothing is bought with money and nothing here pays money out.
--
-- THE FOUR ITEMS (prices: pandesal_economy.prices, defaults limit 30 / spin 15 / lucky 10 / fee 25; the +$1
-- = three on-time repayments' worth, one on-time repayment being worth 10 today)
--   limit  +$1 on the limit. EARNED THROUGH THE LADDER'S OWN FUNCTION (app_private.sure_bump_at, the same one
--          a guaranteed +$1 uses), so the tier's monthly cap, the limit cap, growth paused / not approved /
--          overdue and "tier 1 never grows" are theirs, not re-written here. This file only:
--            * asks first why it would not land (app_private.pandesal_dollar_block_at, read only, from
--              their functions) so the app can say month_full / at_top / needs_repay;
--            * requires a COUNTED repayment in the last 30 days (their app_private.repaid_lately_at; spec 6q:
--              points from games, caps and feeding must not become a way up the ladder on their own);
--            * REFUSES instead of saving: their function banks a +$1 it cannot give; here anything other
--              than "applied" rolls the whole trade back (nothing banked, no points taken). No "save for
--              next month".
--            * claims it in the same call (their app_private.claim_limit_increase_at) so the borrower taps
--              once. If the claim cannot land in full (blocked, ceiling moved), the trade is rolled back.
--          The raise is recorded by their tables as a sure-path +$1 (limit_budget_extras kind 'sure',
--          limit_claims source 'sure', limit_sure_events reason 'bakery'), ref = the trade's id; their check
--          constraints are not touched. Before the ladder's switch date (app_private.ladder5_from) it
--          answers not_now.
--   spin   one more Moo-Spin (its ticket is recorded in public.pandesal_spin_tickets: its prize is Pandesal or
--          nothing in every mode, never a voucher) (the /spin wheel; NOT an early-repayment limit spin, which belongs to a loan
--          and has no way to be granted without one): a spin_tickets row, source 'extra', ready now (the
--          wheel's own ticket kind; NEW minimal grant function app_private.pandesal_grant_moo_spin, the
--          wheel has none). Only when the wheel's own app_private.spin_block_reason lets them spin AND
--          their rewards are Pandesal (voucher_rewards = pandesal for them): while the wheel still gives
--          food vouchers a spin is not sold for points (no points-into-vouchers).
--   lucky  one lucky try, PLAYED in the same call through app_private.game_lucky_try_at (its one-a-day rule,
--          two wins a month, caps and notches all apply). Sold ONLY when a win could land (fix round, review
--          M5 + the owner's ruling): a counted repayment in the last 30 days (needs_repay), not tier 1, fewer
--          than two wins in 30 days, a chance above 0 (not_now), under the limit cap (at_top) and a whole
--          dollar of the tier's month left with NO overshoot (month_full): the same checks as the +$1, under
--          the borrower's row lock. Otherwise refused, no points taken, no try written. The game function is
--          the release's (not redefined here). No new grant function was needed.
--   fee    a $1 fee coupon: a row in public.fee_discount_credits. The fee discount has NO grant function (a
--          credit is written inside its repayment trigger), so this file adds a minimal one,
--          app_private.pandesal_grant_fee_coupon, which keeps the fee discount's own rules: its switch
--          (fee_discount_enabled_for), nothing overdue, one credit per rolling 30 days under its per-user
--          lock, not stackable (no usable credit already), and "never more than half the fees they paid"
--          (public.fee_discount_lifetime_room, checked here and again by fee_discount_hold when it is
--          used). Refused with the neutral not_now when not allowed: the borrower is never told why.
-- Every trade and every refusal is a row in public.bakery_trades (spec 6m); at most one attempt every 2
-- seconds (refusals count), at most 50 refusal rows a Manila day. A repeated request key returns the first
-- stored answer even after a switch changed.
-- fee coupon: fee_discount_credits.earned_loan_id is NOT NULL and unique in the fee discount's table, so the
-- coupon's credit carries the trade's id there (not a loan); the source is in fee_discount_events.detail
-- ('bakery', trade id). Changing that column belongs to the fee discount's migration, not to this file.
-- ROLLBACK: switch 'bakery' off. Tables can stay.

create table if not exists public.bakery_trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  item text not null,
  price bigint not null default 0,
  ok boolean not null,
  reason text,
  result jsonb,
  request_key uuid,
  answer jsonb,
  created_at timestamptz not null default now()
);
-- A client request key: the same key again gets the first answer back and nothing is taken twice.
create unique index if not exists bakery_trades_request_key on public.bakery_trades (user_id, request_key) where request_key is not null;
create index if not exists bakery_trades_user_idx on public.bakery_trades (user_id, created_at desc);
alter table public.bakery_trades enable row level security;
revoke all on public.bakery_trades from public, anon, authenticated;

-- Why a +$1 would NOT land for this borrower right now (null = it would). Read only; every fact comes from
-- the ladder's functions. The order is what the screen should say first.
create or replace function app_private.pandesal_dollar_block_at(p_user uuid, p_now timestamptz)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v_u jsonb;
  v_info jsonb;
  v_budget numeric;
  v_at numeric;
begin
  if to_regprocedure('app_private.sure_bump_at(uuid, text, uuid, timestamptz, boolean)') is null then
    return 'not_now';
  end if;
  select to_jsonb(u) into v_u from public.users u where u.id = p_user;
  if v_u is null or p_now < app_private.ladder5_from() then
    return 'not_now';
  end if;
  if coalesce(v_u->>'credit_progression_paused', 'false') = 'true'
     or (v_u->>'loan_access_status') is distinct from 'approved'
     or v_u->>'blocked_for_good_at' is not null or v_u->>'ghosted_at' is not null
     or coalesce(v_u->>'account_status', 'active') <> 'active' then
    return 'not_now';
  end if;
  v_info := app_private.limit_ceiling(p_user);
  select b.budget_usd into v_budget from app_private.growth_budget(v_info) b;
  if v_budget is null or v_budget <= 0 then
    return 'not_now';                       -- not on the tier rules, or tier 1 (never said)
  end if;
  if app_private.overdue_at(p_user, p_now) then
    return 'overdue';
  end if;
  v_at := app_private.effective_limit(app_private.safe_num(v_u->>'cs')) + app_private.pending_claims(p_user);
  if v_at + 1 > least(coalesce(floor(app_private.safe_num(v_info->>'ceiling')), 0), 135) then
    return 'at_top';
  end if;
  if app_private.spin_budget_used(p_user, p_now, null, true) + 1 > v_budget then
    return 'month_full';
  end if;
  if not app_private.repaid_lately_at(p_user, p_now) then
    return 'needs_repay';
  end if;
  if not app_private.sure_room_at(p_user, p_now) then
    return 'not_now';                       -- their check is the authority
  end if;
  return null;
end;
$function$;

-- ONE +$1, earned through the ladder (app_private.sure_bump_at). The caller holds the borrower's row lock.
-- p_claim true = also put it on the limit now (the bakery); false = leave it to be claimed (a golden cap).
--   {"ok": true, "new_limit": 16, "claim_id": uuid | null, "claimed": true | false}
--   {"ok": false, "reason": "month_full" | "at_top" | "needs_repay" | "overdue" | "not_now"}
-- On a refusal NOTHING is written: not a raise, not a banked +$1, not a budget row.
create or replace function app_private.pandesal_earn_dollar_at(p_user uuid, p_reason text, p_ref uuid, p_now timestamptz, p_claim boolean)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_why text := app_private.pandesal_dollar_block_at(p_user, p_now);
  v_bump jsonb;
  v_claim uuid;
  v_done jsonb;
  v_limit numeric;
begin
  if v_why is not null then
    return jsonb_build_object('ok', false, 'reason', v_why);
  end if;
  begin
    v_bump := app_private.sure_bump_at(p_user, p_reason, p_ref, p_now, false);
    if v_bump is null or v_bump->>'status' is distinct from 'applied' then
      raise exception 'pandesal: the raise did not land' using errcode = 'PD002';   -- undoes a banked +$1
    end if;
    select c.id into v_claim from public.limit_claims c
    where c.user_id = p_user and c.source = 'sure' and c.ref = p_ref and c.claimed_at is null
    order by c.earned_at desc limit 1;
    if v_claim is not null and coalesce(p_claim, false) then
      v_done := app_private.claim_limit_increase_at(p_user, v_claim, p_now);
      if coalesce((v_done->>'claimed')::numeric, 0) < 1 then
        raise exception 'pandesal: the claim did not land' using errcode = 'PD002';
      end if;
      if exists (select 1 from public.limit_claims c where c.id = v_claim and c.claimed_at is null) then
        raise exception 'pandesal: the claim did not land in full' using errcode = 'PD002';
      end if;
    end if;
  exception when sqlstate 'PD002' then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end;
  select app_private.effective_limit(u.cs) into v_limit from public.users u where u.id = p_user;
  return jsonb_build_object('ok', true, 'new_limit', v_limit,
    'claim_id', case when v_claim is not null and not coalesce(p_claim, false) then v_claim end,
    'claimed', v_claim is null or coalesce(p_claim, false));
end;
$function$;

-- One more Moo-Spin (NEW: the wheel has no grant function). Null = granted; else why not.
create or replace function app_private.pandesal_moo_spin_block(p_user uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
begin
  if to_regclass('public.spin_tickets') is null or to_regprocedure('app_private.spin_block_reason(uuid)') is null then
    return 'not_now';
  end if;
  -- Only while this borrower's rewards are Pandesal (voucher_rewards). While the wheel still gives food
  -- vouchers, a spin bought with Pandesal would turn points into a voucher that costs money: spec 6o took
  -- vouchers off the shelf.
  if app_private.voucher_mode_for(p_user) <> 'pandesal' then
    return 'not_now';
  end if;
  v := app_private.spin_block_reason(p_user);
  return case when v is null then null when v = 'overdue' then 'overdue' else 'not_now' end;
end;
$function$;

-- The ticket is recorded in public.pandesal_spin_tickets (part 1): its prize is Pandesal or nothing in every
-- mode, never a voucher row (review M2).
drop function if exists app_private.pandesal_grant_moo_spin(uuid, timestamptz);
create or replace function app_private.pandesal_grant_moo_spin(p_user uuid, p_now timestamptz, p_trade uuid)
returns integer language plpgsql security definer set search_path to '' as $function$
declare
  v_ticket uuid;
begin
  insert into public.spin_tickets (user_id, source, available_at, created_at) values (p_user, 'extra', p_now, p_now)
  returning id into v_ticket;
  insert into public.pandesal_spin_tickets (ticket_id, user_id, trade_id, created_at) values (v_ticket, p_user, p_trade, p_now);
  return (select count(*)::integer from public.spin_tickets t where t.user_id = p_user and t.used_at is null and t.available_at <= p_now);
end;
$function$;

-- A lucky try: is one sold right now? (Fix round, review M5 + the owner's ruling: every limit raise needs a
-- counted repayment in the last 30 days, and a game / lucky win counts INSIDE the tier's monthly number.)
-- A try is sold only when its win could really land: the same facts as a +$1 (pandesal_dollar_block_at:
-- approved, on the tier rules and not tier 1, nothing overdue, under the limit cap, a whole dollar of the
-- month left WITHOUT any overshoot, a counted repayment in the last 30 days), fewer than two wins in 30
-- days, and a chance above 0. Otherwise refused: no points taken, no try written. Checked again under the
-- borrower's row lock by bakery_trade_at, before the try is played.
create or replace function app_private.pandesal_lucky_block_at(p_user uuid, p_now timestamptz)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
begin
  if to_regprocedure('app_private.game_lucky_try_at(uuid, uuid, timestamptz, numeric)') is null then
    return 'not_now';
  end if;
  if exists (select 1 from public.game_lucky_tries t
             where t.user_id = p_user and (t.try_day = (p_now at time zone 'Asia/Manila')::date or t.created_at > p_now - interval '6 hours')) then
    return 'tried_today';
  end if;
  if app_private.overdue_at(p_user, p_now) then
    return 'overdue';
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and u.loan_access_status::text = 'approved'
                   and not coalesce(u.credit_progression_paused, false) and u.created_at >= app_private.ladder_legacy_before()) then
    return 'not_now';
  end if;
  v := app_private.pandesal_dollar_block_at(p_user, p_now);
  if v is not null then
    return v;
  end if;
  if (select count(*) from public.game_lucky_tries t where t.user_id = p_user and t.won and t.created_at >= p_now - interval '30 days') >= 2 then
    return 'not_now';
  end if;
  if coalesce((app_private.game_luck(p_user, p_now)->>'chance')::numeric, 0) <= 0 then
    return 'not_now';
  end if;
  return null;
end;
$function$;

-- The $1 fee coupon (NEW: the fee discount has no grant function). Null = may be granted; else why not.
create or replace function app_private.pandesal_fee_coupon_block(p_user uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
begin
  if to_regclass('public.fee_discount_credits') is null or to_regprocedure('public.fee_discount_enabled_for(uuid)') is null then
    return 'not_now';
  end if;
  if not public.fee_discount_enabled_for(p_user) or not app_private.pandesal_ok(p_user) then
    return 'not_now';
  end if;
  if public.fee_discount_has_overdue(p_user) then
    return 'overdue';
  end if;
  if exists (select 1 from public.fee_discount_credits c where c.user_id = p_user and c.earned_at > now() - interval '30 days')
     or (public.fee_discount_available_credit(p_user)).id is not null
     or public.fee_discount_lifetime_room(p_user) < 1 then
    return 'not_now';
  end if;
  return null;
exception when others then
  return 'not_now';
end;
$function$;

-- Writes the credit. Returns its expiry, or null when it may not be granted (checked again under the fee
-- discount's own per-user lock).
create or replace function app_private.pandesal_grant_fee_coupon(p_user uuid, p_ref uuid)
returns timestamptz language plpgsql security definer set search_path to '' as $function$
declare
  v_id uuid;
  v_exp timestamptz := now() + interval '60 days';
begin
  perform pg_catalog.pg_advisory_xact_lock(20261130, pg_catalog.hashtext(p_user::text));
  if app_private.pandesal_fee_coupon_block(p_user) is not null then
    return null;
  end if;
  insert into public.fee_discount_credits (user_id, earned_loan_id, amount, expires_at)
  values (p_user, p_ref, 1, v_exp)
  on conflict (earned_loan_id) do nothing
  returning id into v_id;
  if v_id is null then
    return null;
  end if;
  insert into public.fee_discount_events (kind, user_id, amount, credit_id, detail)
  values ('earned', p_user, 1, v_id, jsonb_build_object('source', 'bakery', 'trade', p_ref));
  return v_exp;
end;
$function$;

-- Why an item is not on offer for them right now (null = it is). The price is not part of this.
create or replace function app_private.bakery_block_at(p_user uuid, p_item text, p_now timestamptz)
returns text language sql stable security definer set search_path to '' as $function$
  select case p_item
    when 'limit' then app_private.pandesal_dollar_block_at(p_user, p_now)
    when 'spin' then app_private.pandesal_moo_spin_block(p_user)
    when 'lucky' then app_private.pandesal_lucky_block_at(p_user, p_now)
    when 'fee' then app_private.pandesal_fee_coupon_block(p_user)
    else 'unknown_item' end;
$function$;

create or replace function app_private.bakery_price(p_item text)
returns integer language sql stable security definer set search_path to '' as $function$
  select app_private.pe_int(app_private.pe_cfg()->'prices'->>p_item,
           (app_private.pe_defaults()->'prices'->>p_item)::integer, 1, 100000);
$function$;

-- The month strip: {"used", "cap"} from the borrower's own rule, or null when they have no monthly rule.
create or replace function app_private.pandesal_month_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_budget numeric;
begin
  select b.budget_usd into v_budget from app_private.growth_budget(app_private.limit_ceiling(p_user)) b;
  if v_budget is null or v_budget <= 0 then
    return null;
  end if;
  return jsonb_build_object('used', least(app_private.spin_budget_used(p_user, p_now, null, true), v_budget), 'cap', v_budget);
exception when others then
  return null;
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
    v_items := v_items || jsonb_build_object('id', v_item, 'price', v_price, 'can_afford', v_have >= v_price,
      'need', greatest(v_price - v_have, 0), 'available', v_why is null, 'reason', v_why,
      'gives', case v_item when 'limit' then '{"limit_amount": 1}'::jsonb when 'spin' then '{"spins": 1}'::jsonb
                           when 'lucky' then '{"lucky_tries": 1}'::jsonb else '{"fee_amount": 1}'::jsonb end);
  end loop;
  v_on_time := app_private.pe_int(app_private.pe_cfg()->>'on_time', 10, 1, 1000);
  v_info := app_private.limit_ceiling(p_user);
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  return jsonb_build_object('ok', true,
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0), 'to_spend', v_have,
    'items', v_items,
    'month', app_private.pandesal_month_at(p_user, p_now),
    'limit', jsonb_build_object('now', v_cs, 'top', case when app_private.grows_on_tier(v_info) then floor(app_private.safe_num(v_info->>'ceiling')) end),
    'awards', app_private.pe_cfg()->'awards',
    'hint', jsonb_build_object('on_time_payments', ceil(greatest(app_private.bakery_price('limit') - v_have, 0)::numeric / v_on_time)));
end;
$function$;

drop function if exists app_private.bakery_trade_at(uuid, text, timestamptz);
create or replace function app_private.bakery_trade_at(p_user uuid, p_item text, p_now timestamptz, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
  v_price integer;
  v_units bigint;
  v_why text;
  v_id uuid := gen_random_uuid();
  v_res jsonb;
  v_try jsonb;
  v_exp timestamptz;
  v_no jsonb;
  v_out jsonb;
begin
  -- The same request key again (a retry after a lost answer): the first answer, nothing taken twice, even
  -- if a switch changed in between. (Read before anything else; checked again below under the row lock.)
  if p_key is not null then
    select t.answer into v_out from public.bakery_trades t where t.user_id = p_user and t.request_key = p_key;
    if found then
      return coalesce(v_out, jsonb_build_object('ok', false, 'reason', 'not_now')) || jsonb_build_object('repeat', true);
    end if;
  end if;
  if not app_private.pe_on('bakery', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p_item is null or p_item not in ('limit', 'spin', 'lucky', 'fee') then
    return jsonb_build_object('ok', false, 'reason', 'unknown_item');
  end if;
  if p_item = 'fee' then
    -- Lock order: the fee discount's per-user lock first, then the borrower's row (the fee discount's own
    -- repayment trigger takes them in that order; taking them the other way round here could deadlock with
    -- a repayment being recorded at the same moment).
    perform pg_catalog.pg_advisory_xact_lock(20261130, pg_catalog.hashtext(p_user::text));
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- the borrower's row lock, held to the end
  -- The same request key again (a retry after a lost answer): the first answer, nothing taken twice.
  if p_key is not null then
    select t.answer into v_out from public.bakery_trades t where t.user_id = p_user and t.request_key = p_key;
    if found then
      return coalesce(v_out, jsonb_build_object('ok', false, 'reason', 'not_now')) || jsonb_build_object('repeat', true);
    end if;
  end if;
  -- Every attempt counts (a refusal too): at most one trade or refusal every 2 seconds.
  if exists (select 1 from public.bakery_trades t where t.user_id = p_user and t.created_at > p_now - interval '2 seconds' and t.created_at <= p_now) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  v_price := app_private.bakery_price(p_item);
  v_units := app_private.pe_units(v_price);
  v_why := app_private.bakery_block_at(p_user, p_item, p_now);
  if v_why is null and v_bal < v_units then
    v_why := 'short';
    v_no := jsonb_build_object('need', v_price - floor(v_bal / 1000000.0));
  end if;

  if v_why is null then
    if p_item = 'limit' then
      v_res := app_private.pandesal_earn_dollar_at(p_user, 'bakery', v_id, p_now, true);
      if not (v_res->>'ok')::boolean then
        v_why := v_res->>'reason';
      else
        v_res := jsonb_build_object('amount', 1, 'new_limit', v_res->'new_limit', 'month', app_private.pandesal_month_at(p_user, p_now));
      end if;
    elsif p_item = 'spin' then
      v_res := jsonb_build_object('spins_ready', app_private.pandesal_grant_moo_spin(p_user, p_now, v_id));
    elsif p_item = 'lucky' then
      v_try := app_private.game_lucky_try_at(p_user, null, p_now, app_private.random_unit());
      if v_try is null then
        v_why := 'not_now';
      else
        v_res := app_private.lucky_try_view(v_try);
      end if;
    else
      v_exp := app_private.pandesal_grant_fee_coupon(p_user, v_id);
      if v_exp is null then
        v_why := 'not_now';
      else
        v_res := jsonb_build_object('amount', 1, 'expires_at', v_exp);
      end if;
    end if;
  end if;

  if v_why is not null then
    v_out := jsonb_build_object('ok', false, 'reason', v_why) || coalesce(v_no, '{}'::jsonb);
    -- A refusal is a row (spec 6m), but at most refused_per_day (50) of them a Manila day: past that the
    -- answer is the same and nothing more is written (no unbounded rows from a tapping script).
    if (select count(*) from public.bakery_trades t where t.user_id = p_user and not t.ok
          and t.created_at >= ((p_now at time zone 'Asia/Manila')::date::timestamp at time zone 'Asia/Manila') and t.created_at <= p_now) < 50 then
      insert into public.bakery_trades (id, user_id, item, price, ok, reason, created_at, request_key, answer)
      values (v_id, p_user, p_item, v_units, false, v_why, p_now, p_key, v_out);
    end if;
    return v_out;
  end if;
  v_bal := app_private.pandesal_post(p_user, 'spend', -v_units, 'bakery_trade', v_id, p_item, p_now);
  v_out := jsonb_build_object('ok', true, 'item', p_item, 'price', v_price,
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0), 'to_spend', floor(v_bal / 1000000.0), 'result', v_res);
  insert into public.bakery_trades (id, user_id, item, price, ok, result, created_at, request_key, answer)
  values (v_id, p_user, p_item, v_units, true, v_res || case when v_try is not null then jsonb_build_object('try_id', v_try->'id') else '{}'::jsonb end,
          p_now, p_key, v_out);
  return v_out;
end;
$function$;

create or replace function public.bakery_shelf()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.bakery_shelf_at(auth.uid(), now());
end;
$function$;

drop function if exists public.bakery_trade(text);
create or replace function public.bakery_trade(p_item text, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.bakery_trade_at(auth.uid(), p_item, now(), p_key);
end;
$function$;

revoke all on function app_private.pandesal_dollar_block_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.pandesal_earn_dollar_at(uuid, text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.pandesal_moo_spin_block(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_grant_moo_spin(uuid, timestamptz, uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_lucky_block_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.pandesal_fee_coupon_block(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_grant_fee_coupon(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.bakery_block_at(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function app_private.bakery_price(text) from public, anon, authenticated;
revoke all on function app_private.pandesal_month_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.bakery_shelf_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.bakery_trade_at(uuid, text, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.bakery_shelf() from public, anon;
revoke all on function public.bakery_trade(text, uuid) from public, anon;
grant execute on function public.bakery_shelf() to authenticated;
grant execute on function public.bakery_trade(text, uuid) to authenticated;

-- Pandesal economy, part 1 of 4: the two numbers, the ledger, and rewards that replace food vouchers
-- (George, 2026-11-30; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md sections 0 + addendum, 6d, 6n, 6o,
-- the 6n/6o clarification, 6p). Contract for the app: scratchpad/pandesal-contract.md.
--
-- HARD RULE (spec 0 addendum): points only. Nothing here pays cash, USDC, cashback or anything that can be
-- withdrawn, and nothing is bought or entered with money.
--
-- THE TWO NUMBERS
--   "Pandesal earned"   = the existing points total (public.user_trust_points). This file never writes it and
--                         nothing in the Pandesal economy ever does: spending, claiming, caps and games leave
--                         it exactly as the repayment rules made it. It stays the reputation score lenders read.
--   "Pandesal to spend" = a new balance (public.pandesal_wallets.balance, never below zero: a CHECK on the row)
--                         with a ledger (public.pandesal_ledger), one row per movement:
--        opening      the first time a borrower is seen with the switch on. Starting balance = their earned
--                     total at that moment (setting pandesal_economy.start_with = 'earned', the default) or 0
--                     ('zero'). One row per existing points event (so each is marked as counted) plus one row
--                     for any difference between the stored total and the events.
--        earn         every points event awarded AFTER that moment, mirrored one to one (same amount). The
--                     award rules themselves are untouched; the mirror is read when the borrower's balance is
--                     next looked at (app_private.pandesal_sync), under their row lock. No trigger on the
--                     points tables or on loans.
--        claim        a reward they tapped "Claim" on (public.claim_pandesal)
--        spend        a bakery trade            game_entry / game_payout / game_refund   a fiesta game
--        cap          a peeled bottle cap       adjust                       the team, by hand (service role)
--   Units: the same minor units as the points tables (1 Pandesal = 1,000,000). The app only ever sees whole
--   numbers (floored).
--   Locking: every function that moves the balance first takes the borrower's public.users row FOR UPDATE
--   (the same lock, in the same order, as the limit functions), so two taps can never both spend the same
--   points. The CHECK (balance >= 0) is the last line of defence.
--
-- REWARDS THAT REPLACE FOOD VOUCHERS (spec 6o). Switch telegram_bot_settings 'voucher_rewards':
--   'vouchers' (default)  today's behaviour, unchanged: this file's gate returns at its first line.
--   'pandesal'            (or 'test' + voucher_rewards_test_user_ids) from a borrower's CUTOVER on, a milestone
--                         that used to make a food voucher claimable makes a "to claim" Pandesal reward instead
--                         (public.pandesal_rewards; public.claim_pandesal moves it into "to spend").
--   Cutover (public.voucher_cutovers, fix round 2026-11-30): vouchers are grandfathered ONLY by the admin
--   cutover, public.admin_voucher_rewards_cutover(), run right after flipping the switch (to 'test', and
--   again to 'pandesal'). Every voucher a person could claim at that moment is written to
--   public.voucher_grandfathered and stays claimable as a voucher, for good. Anyone without a row after the
--   run for everyone gets one dated at that run, with NOTHING grandfathered; before any admin run nobody is
--   cut over and, in pandesal mode, no voucher row can be written at all (see app_private.voucher_cutover).
--   Moo-Spin prizes won before the cutover stay vouchers too (counted, not matched by id).
--   In EVERY mode (rollback safety): a milestone or Moo-Spin prize already given as Pandesal, and the prize of a
--   Moo-Spin bought with Pandesal (public.pandesal_spin_tickets), is never a voucher.
--   Voucher issuers found (all of them end in ONE of two inserts into public.voucher_claims):
--     1. public.submit_voucher_claim: first_on_time_repayment, streak_3, streak_5, tier_prime, tier_apex
--        (tier_rising is retired and only claimable by people who reached it before 2026-11-14: always
--        grandfathered, never Pandesal); referral_inviter / referral_invitee are retired (refused by the
--        function itself); affiliate_payout is an affiliate's pay, not a borrower reward: left alone.
--     2. public.claim_spin_prize: Moo-Spin prizes grab100, food50, locked50 (reward 'spin_win').
--   The hooks (two, both thin):
--   a. ONE BEFORE INSERT trigger on public.voucher_claims (zz_pandesal_voucher_gate). In pandesal mode it
--      refuses (SQLSTATE P0001, 'vouchers_closed') an insert for a reward that is not grandfathered; in any
--      mode one already given as Pandesal. Anything unexpected inside the gate lets the insert through
--      (today's behaviour), never the other way round.
--   a2. ONE BEFORE UPDATE OF voucher_claim_id trigger on public.spins (zz_pandesal_spin_gate): linking a
--      voucher to a prize that is Pandesal (bought with Pandesal, or already given as Pandesal) is refused,
--      and with it the whole claim_spin_prize call. With no Pandesal rows it never fires.
--   b. app_private.voucher_eligible(user, reward), the ONE rule every voucher list asks (get_my_rewards,
--      submit_voucher_claim, admin_unclaimed_vouchers, voucher_daily_digest and through it the daily voucher
--      digest and its Messenger nudges: read from their latest migration files, not from the live
--      database), is RENAMED to app_private.voucher_milestone_reached: its live body is not copied and
--      not changed, whatever it is on the day. A wrapper takes its name: the old answer, AND NOT "this reward
--      is Pandesal for this borrower now" (pandesal mode, cut over, not grandfathered). So a milestone that
--      became Pandesal disappears from every voucher list by itself: nobody is nudged about a voucher they
--      can no longer claim. In vouchers mode the wrapper answers exactly what the old function answers.
--      If a later migration replaces voucher_eligible, re-running this file takes the new body as the rule
--      (renames it again) and wraps it again. ROLLBACK of b: drop function app_private.voucher_eligible(uuid,
--      text); alter function app_private.voucher_milestone_reached(uuid, text) rename to voucher_eligible;
--   No other existing function is touched (supabase/tests/pandesal_economy.unchanged_schema.sql compares
--   every function, trigger, column and setting before and after).
--   NOT changed here, to do before the switch is flipped: app_private.repay_reward_preview still says the
--   next milestone is worth P50 ("nextPhp"), and the cards / reminders that quote it still say "voucher";
--   the Moo-Spin page still shows a prize won after the cutover as a voucher to claim (the claim is refused
--   by the gate; the Pandesal reward is in my_pandesal().claims).
--   Amounts (public.telegram_bot_settings 'pandesal_economy' -> rewards; defaults in app_private.pe_defaults):
--     first_on_time 10   = what one on-time repayment already awards (private.award_repayment_pandesal)
--     streak_3      15   = the existing 3-in-a-row bonus          streak_5  25 = the existing 5-in-a-row bonus
--     tier_prime    50   tier_apex 75   spin_food50 25   spin_locked50 25   spin_grab100 50   (CHOSEN: no
--                        existing number; P50 of voucher = 25, the largest existing award for a P50 voucher)
--   A claimed reward goes to "to spend" ONLY. "Earned" is not touched (the existing streak bonus already
--   lands there by itself; adding the claim to it would pay the same milestone twice into the score).
--
-- SWITCHES (all default OFF; each: off | test | on, test = the ids in <key>_test_user_ids):
--   pandesal_spend   the balance exists and can be claimed into / spent from
--   voucher_rewards  vouchers | test | pandesal (see above)
--   bakery, caps, games, hub, feed_reminder   parts 2 to 4. bakery / caps / games also need pandesal_spend.
--   Indonesia (users.market = 'ID') gets none of this, whatever the switches say.
--   Off = no row is written and no existing answer changes.
--
-- APPLY ORDER: after every file of release/tiers-data-games (it reads nothing of theirs here, but parts 2-4
-- do). Safe to run more than once. New tables; no existing row or column is changed; ONE existing function
-- is renamed and wrapped (hook b above), two triggers are added (hooks a and a2).
-- ROLLBACK: set the switches to off / vouchers (what was given as Pandesal stays Pandesal: hooks a / a2 / b
-- keep it from becoming a voucher too, so leave them in place after a rollback). Only to take the economy
-- out entirely: drop trigger zz_pandesal_voucher_gate on public.voucher_claims; drop trigger
-- zz_pandesal_spin_gate on public.spins; undo hook b as written there; the tables can stay.
-- Tests: supabase/tests/pandesal_economy.test.sql (+ .unchanged_schema.sql, .vouchers_scenario.sql).

-- ── settings ───────────────────────────────────────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value) values
  ('pandesal_spend', 'off'), ('pandesal_spend_test_user_ids', ''),
  ('voucher_rewards', 'vouchers'), ('voucher_rewards_test_user_ids', ''),
  ('bakery', 'off'), ('bakery_test_user_ids', ''),
  ('caps', 'off'), ('caps_test_user_ids', ''),
  ('games', 'off'), ('games_test_user_ids', ''),
  ('hub', 'off'), ('hub_test_user_ids', ''),
  ('feed_reminder', 'off'), ('feed_reminder_test_user_ids', ''),
  ('pandesal_economy', '{}')
on conflict (key) do nothing;

-- ── tables: no borrower grants, no policies (service role and the functions below only) ────────────────
create table if not exists public.pandesal_wallets (
  user_id uuid primary key references public.users(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  opening bigint not null default 0,
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pandesal_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('opening', 'earn', 'claim', 'spend', 'game_entry', 'game_payout', 'game_refund', 'cap', 'adjust')),
  delta bigint not null,
  balance_after bigint not null check (balance_after >= 0),
  ref_type text,
  ref_id uuid,
  trust_event_id bigint unique,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists pandesal_ledger_user_idx on public.pandesal_ledger (user_id, id desc);

create table if not exists public.pandesal_rewards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('first_on_time', 'streak_3', 'streak_5', 'tier_prime', 'tier_apex', 'spin_prize', 'feed_7')),
  ref text not null default '',
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  ledger_id bigint,
  unique (user_id, kind, ref)
);
create index if not exists pandesal_rewards_waiting_idx on public.pandesal_rewards (user_id) where claimed_at is null;

create table if not exists public.voucher_cutovers (
  user_id uuid primary key references public.users(id) on delete cascade,
  at timestamptz not null default now()
);
create table if not exists public.voucher_grandfathered (
  user_id uuid not null references public.users(id) on delete cascade,
  reward text not null,
  at timestamptz not null default now(),
  primary key (user_id, reward)
);

-- Moo-Spin tickets bought with Pandesal at the bakery (part 2). Their prizes, and the prizes of any ticket
-- their 'extra' prize leads to, are Pandesal or nothing, in EVERY mode: never a voucher row (no points into
-- vouchers, even after a rollback to vouchers mode). app_private.pandesal_points_spin follows the chain.
create table if not exists public.pandesal_spin_tickets (
  ticket_id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  trade_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists pandesal_spin_tickets_user_idx on public.pandesal_spin_tickets (user_id);

alter table public.pandesal_wallets enable row level security;
alter table public.pandesal_ledger enable row level security;
alter table public.pandesal_rewards enable row level security;
alter table public.voucher_cutovers enable row level security;
alter table public.voucher_grandfathered enable row level security;
alter table public.pandesal_spin_tickets enable row level security;
revoke all on public.pandesal_wallets, public.pandesal_ledger, public.pandesal_rewards,
  public.voucher_cutovers, public.voucher_grandfathered, public.pandesal_spin_tickets from public, anon, authenticated;

-- Who may claim, play, feed, trade for a coupon: an approved, active account that is not ghosted or blocked.
-- (Defined here, in part 1, because claim_pandesal uses it; parts 2 to 4 use the same one.)
create or replace function app_private.pandesal_ok(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select exists (
    select 1 from public.users u
    where u.id = p_user and u.loan_access_status::text = 'approved'
      and coalesce(to_jsonb(u)->>'account_status', 'active') = 'active'
      and to_jsonb(u)->>'ghosted_at' is null and to_jsonb(u)->>'blocked_for_good_at' is null);
$function$;

-- ── settings readers ───────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.pe_setting(p_key text)
returns text language sql stable security definer set search_path to '' as $function$
  select lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), '')));
$function$;

-- Is this feature on for this person? off (or anything unreadable) = no. Never for Indonesia. bakery, caps
-- and games move the spendable balance, so they also need pandesal_spend.
create or replace function app_private.pe_on(p_feature text, p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting(p_feature);
  v_ok boolean;
begin
  if p_user is null or p_feature is null
     or p_feature not in ('pandesal_spend', 'bakery', 'caps', 'games', 'hub', 'feed_reminder') then
    return false;
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    return false;
  end if;
  v_ok := case v
    when 'on' then true
    when 'test' then lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting(p_feature || '_test_user_ids'), '\s', '', 'g')), ','))
    else false end;
  if v_ok and p_feature in ('bakery', 'caps', 'games') then
    return app_private.pe_on('pandesal_spend', p_user);
  end if;
  return v_ok;
end;
$function$;

-- A whole number from text, clamped; anything unreadable is the default.
create or replace function app_private.pe_int(p_text text, p_default integer, p_min integer, p_max integer)
returns integer language sql immutable set search_path to '' as $function$
  select case when p_text ~ '^\s*-?[0-9]{1,9}(\.[0-9]+)?\s*$' then least(greatest(floor(p_text::numeric)::integer, p_min), p_max) else p_default end;
$function$;

-- b laid over a, objects merged key by key (to any depth); anything that is not an object replaces.
create or replace function app_private.pe_merge(a jsonb, b jsonb)
returns jsonb language plpgsql immutable set search_path to '' as $function$
declare
  k text;
  v jsonb;
  o jsonb := a;
begin
  if jsonb_typeof(a) is distinct from 'object' or jsonb_typeof(b) is distinct from 'object' then
    return coalesce(b, a);
  end if;
  for k, v in select * from jsonb_each(b) loop
    o := o || jsonb_build_object(k, case when jsonb_typeof(o->k) = 'object' and jsonb_typeof(v) = 'object'
                                         then app_private.pe_merge(o->k, v) else v end);
  end loop;
  return o;
end;
$function$;

-- Every number of the Pandesal economy, in one place. telegram_bot_settings 'pandesal_economy' (JSON) is
-- laid over it (app_private.pe_cfg). Readers clamp what they read (app_private.pe_int).
--   start_with   'earned' = a borrower's first spendable balance is their earned total; 'zero' = 0
--   on_time      what one on-time repayment awards today (private.award_repayment_pandesal: 10). Only used
--                to say "N more on-time payments"; the award itself is not set here.
--   awards       the same function's numbers, for display only ("pay on time +10", "3 in a row +15"): a
--                copy; the tests check on_time and streak_3 against what the function really awards.
--   prices       bakery, in Pandesal. limit = 3 on-time repayments' worth.
--   rewards      Pandesal for each reward that used to be a food voucher; feed_7 = the 7-day feeding milestone
--   caps         bottle caps: small / big ranges, chance of big and of golden (percent), the album
--   games        the four fiesta games (numbers from the approved prototype, tansan CONFIG.races; kiko.ahead
--                is new: how far above the caller's own median the middle rival is centred)
--   feed, lesson, luck   the hub
create or replace function app_private.pe_defaults()
returns jsonb language sql immutable set search_path to '' as $function$
  select jsonb_build_object(
    'start_with', 'earned',
    'on_time', 10,
    'awards', jsonb_build_object('on_time', 10, 'streak_3', 15, 'streak_5', 25, 'streak_10', 50),
    'prices', jsonb_build_object('limit', 30, 'spin', 15, 'lucky', 10, 'fee', 25),
    'rewards', jsonb_build_object('first_on_time', 10, 'streak_3', 15, 'streak_5', 25, 'tier_prime', 50, 'tier_apex', 75,
                                  'spin_food50', 25, 'spin_locked50', 25, 'spin_grab100', 50, 'feed_7', 5),
    'caps', jsonb_build_object('small', jsonb_build_array(3, 8), 'big', jsonb_build_array(15, 25),
                               'big_pct', 18, 'gold_pct', 4, 'album', 20, 'luck_big_pct', jsonb_build_array(0, 4, 8)),
    'games', jsonb_build_object(
      'plays_per_day', 3, 'entry', 3, 'pay', jsonb_build_array(5, 4, 3, 3), 'first_premium', 0, 'daily_net_cap', 10, 'sprint_pct', 8,
      'grace_s', 90, 'free_returns_per_day', 2, 'starts_per_minute', 4, 'real_after_plays', 50, 'faster_min_players', 10,
      'real_pct_hi', 75, 'real_jitter_pct', 6,
      -- human_max: the highest score a person really reaches (fix round 2026-11-30): the top of the approved
      -- prototype's "very fast" band (bamboo 110, bite 31, tug 50, bangka 110, the bands section I of the
      -- tests plays) plus about 5%. A score above it is still paid by the plausibility rules, but it never
      -- shapes the rivals of real mode (a script at the cap rate cannot drag tala up for everyone).
      'bamboo', jsonb_build_object('secs', 10, 'cap_rate', 15, 'burst', 3, 'min_s', 10, 'human_max', 115,
        'pio', jsonb_build_array(50, 58), 'kiko', jsonb_build_object('def', 70, 'spread', 6, 'ahead', 1, 'min', 64, 'max', 91), 'tala', jsonb_build_array(92, 104)),
      'bite', jsonb_build_object('secs', 30, 'cap_rate', 4, 'burst', 4, 'min_s', 0, 'max_landed', 3, 'human_max', 33,
        'pio', jsonb_build_array(9, 13), 'kiko', jsonb_build_object('def', 19, 'spread', 3, 'ahead', 1, 'min', 17, 'max', 25), 'tala', jsonb_build_array(26, 30)),
      'tug', jsonb_build_object('secs', 8, 'cap_rate', 8, 'burst', 2, 'min_s', 8, 'human_max', 52,
        'pio', jsonb_build_array(17, 21), 'kiko', jsonb_build_object('def', 27, 'spread', 3, 'ahead', 1, 'min', 27, 'max', 36), 'tala', jsonb_build_array(38, 44)),
      'bangka', jsonb_build_object('secs', 10, 'cap_rate', 12, 'burst', 2, 'min_s', 10, 'human_max', 115,
        'pio', jsonb_build_array(48, 56), 'kiko', jsonb_build_object('def', 68, 'spread', 6, 'ahead', 1, 'min', 64, 'max', 85), 'tala', jsonb_build_array(88, 98))),
    -- measurement events (tansan_event / screen_event) and how long raw measurement is kept
    'events', jsonb_build_object('per_minute', 20, 'per_day', 300, 'max_bytes', 500),
    'retention_days', 90,
    'feed', jsonb_build_object('milestone_every', 7, 'remind_hour', 18, 'remind_min_streak', 2),
    'lesson', jsonb_build_object('tries_per_week', 3),
    'luck', jsonb_build_object('play_days', 3));
$function$;

create or replace function app_private.pe_cfg()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
begin
  select s.value into v from public.telegram_bot_settings s where s.key = 'pandesal_economy';
  if v is null or v !~ '^\s*\{' then
    return app_private.pe_defaults();
  end if;
  return app_private.pe_merge(app_private.pe_defaults(), v::jsonb);
exception when others then
  return app_private.pe_defaults();   -- an unreadable row never breaks a borrower's screen
end;
$function$;

-- Whole Pandesal -> the minor units the tables hold.
create or replace function app_private.pe_units(p_points integer)
returns bigint language sql immutable set search_path to '' as $function$
  select coalesce(p_points, 0)::bigint * 1000000;
$function$;

-- ── the two numbers ────────────────────────────────────────────────────────────────────────────────────
-- "Pandesal earned": the existing total, read only (minor units).
create or replace function app_private.pandesal_earned_units(p_user uuid)
returns bigint language sql stable security definer set search_path to '' as $function$
  select coalesce((select t.points_total from public.user_trust_points t where t.user_id = p_user), 0);
$function$;

-- THE authoritative "Pandesal to spend" (minor units), read only: the wallet plus any points event not
-- mirrored yet; before the first sync, what the opening balance would be. Every screen number and every
-- price check comes from here (the writers below sync first, then read the wallet row they hold).
create or replace function app_private.pandesal_balance(p_user uuid)
returns bigint language sql stable security definer set search_path to '' as $function$
  select case
    when w.user_id is null then
      case when app_private.pe_cfg()->>'start_with' = 'zero' then 0 else greatest(app_private.pandesal_earned_units(p_user), 0) end
    else greatest(w.balance + coalesce((
        select sum(e.delta) from public.trust_point_events e
        where e.user_id = p_user and not exists (select 1 from public.pandesal_ledger g where g.trust_event_id = e.id)), 0), 0)
    end
  from (select p_user as id) x left join public.pandesal_wallets w on w.user_id = x.id;
$function$;

-- One movement. The caller holds the borrower's users row lock. Raises PD001 when it would go below zero
-- (callers check first; this is the guard). Returns the new balance.
create or replace function app_private.pandesal_post(p_user uuid, p_kind text, p_delta bigint, p_ref_type text, p_ref_id uuid,
                                                     p_note text, p_now timestamptz, p_event bigint default null)
returns bigint language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
begin
  update public.pandesal_wallets w set balance = w.balance + p_delta, updated_at = p_now
  where w.user_id = p_user and w.balance + p_delta >= 0
  returning w.balance into v_bal;
  if not found then
    raise exception 'pandesal: not enough to spend' using errcode = 'PD001';
  end if;
  insert into public.pandesal_ledger (user_id, kind, delta, balance_after, ref_type, ref_id, note, created_at, trust_event_id)
  values (p_user, p_kind, p_delta, v_bal, p_ref_type, p_ref_id, p_note, p_now, p_event);
  return v_bal;
end;
$function$;

-- Opens the wallet the first time and mirrors every points event not counted yet. Takes the borrower's row
-- lock. Does nothing (returns null) unless pandesal_spend is on for them. Returns the balance.
create or replace function app_private.pandesal_sync(p_user uuid, p_now timestamptz)
returns bigint language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
  v_zero boolean := app_private.pe_cfg()->>'start_with' = 'zero';
  v_sum bigint := 0;
  v_total bigint;
  v_d bigint;
  e record;
begin
  if p_user is null or not app_private.pe_on('pandesal_spend', p_user) then
    return null;
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  if not found then
    return null;
  end if;
  select w.balance into v_bal from public.pandesal_wallets w where w.user_id = p_user;
  if not found then
    -- The opening: every existing event is marked as counted (worth its amount, or 0 with start_with zero),
    -- then one row for whatever the stored total has beyond its events.
    insert into public.pandesal_wallets (user_id, balance, opening, opened_at, updated_at) values (p_user, 0, 0, p_now, p_now);
    v_bal := 0;
    for e in select t.id, t.delta from public.trust_point_events t where t.user_id = p_user order by t.id loop
      v_d := case when v_zero then 0 else greatest(e.delta, -v_bal) end;
      v_bal := app_private.pandesal_post(p_user, 'opening', v_d, 'trust_point_event', null, null, p_now, e.id);
      v_sum := v_sum + e.delta;
    end loop;
    v_total := app_private.pandesal_earned_units(p_user);
    if not v_zero and v_total <> v_sum then
      v_bal := app_private.pandesal_post(p_user, 'opening', greatest(v_total - v_sum, -v_bal), 'total', null, 'stored total beyond its events', p_now);
    end if;
    update public.pandesal_wallets set opening = v_bal where user_id = p_user;
    return v_bal;
  end if;
  for e in
    select t.id, t.delta from public.trust_point_events t
    where t.user_id = p_user and not exists (select 1 from public.pandesal_ledger g where g.trust_event_id = t.id)
    order by t.id
  loop
    -- (a points event is never negative today; if one ever is, "to spend" goes down with it but not below 0)
    v_bal := app_private.pandesal_post(p_user, 'earn', greatest(e.delta, -v_bal), 'trust_point_event', null, null, p_now, e.id);
  end loop;
  return v_bal;
end;
$function$;

-- ── rewards that replace vouchers ──────────────────────────────────────────────────────────────────────
create or replace function app_private.voucher_mode_for(p_user uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting('voucher_rewards');
begin
  if p_user is null or v not in ('pandesal', 'test') then
    return 'vouchers';
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    return 'vouchers';
  end if;
  if v = 'test' and not (lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('voucher_rewards_test_user_ids'), '\s', '', 'g')), ','))) then
    return 'vouchers';
  end if;
  return 'pandesal';
end;
$function$;

-- The voucher rewards that can become Pandesal, and the reward kind each becomes.
create or replace function app_private.pandesal_reward_kind(p_voucher_reward text)
returns text language sql immutable set search_path to '' as $function$
  select case p_voucher_reward
    when 'first_on_time_repayment' then 'first_on_time' when 'streak_3' then 'streak_3' when 'streak_5' then 'streak_5'
    when 'tier_prime' then 'tier_prime' when 'tier_apex' then 'tier_apex' end;
$function$;

-- THE CUTOVER (fix round 2026-11-30, review M1). Vouchers are grandfathered ONLY by the admin cutover
-- (public.admin_voucher_rewards_cutover, run right after flipping the switch): "a voucher earned before the
-- admin cutover time stays a voucher". Nothing else ever grandfathers anything, so no claim, look or screen
-- can turn a milestone reached in pandesal mode into a voucher.
--   * the admin cutover, while the switch is 'pandesal' for everyone, stamps telegram_bot_settings
--     'voucher_rewards_cutover_at' once (the first such run; it is never moved) and cuts over everybody who
--     has no row yet, grandfathering what each could claim at that moment;
--   * an admin cutover in 'test' mode cuts over the listed people the same way and stamps nothing (so the
--     later run for everyone still grandfathers everybody else: the staged roll-out);
--   * a later admin run (stamp already there) and every lazy cutover (my_pandesal, the shelf, the hub) give
--     a person with no row yet a row dated AT THE STAMP with nothing grandfathered: they joined, or first
--     appeared, after the admin cutover, so whatever they reached was reached in pandesal mode;
--   * before any admin cutover (no stamp, no row) nobody is cut over lazily: in pandesal mode the voucher
--     gate refuses and the voucher lists hide the milestone until the admin cutover runs.
-- Returns the person's cutover moment, or null (vouchers mode, or not cut over yet).
create or replace function app_private.voucher_cutover_stamp()
returns timestamptz language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
begin
  select s.value into v from public.telegram_bot_settings s where s.key = 'voucher_rewards_cutover_at';
  if v is null or btrim(v) = '' then
    return null;
  end if;
  return btrim(v)::timestamptz;
exception when others then
  return null;
end;
$function$;

drop function if exists app_private.voucher_cutover(uuid, timestamptz);
create or replace function app_private.voucher_cutover(p_user uuid, p_now timestamptz, p_admin boolean default false)
returns timestamptz language plpgsql security definer set search_path to '' as $function$
declare
  v_at timestamptz;
  v_stamp timestamptz := app_private.voucher_cutover_stamp();
begin
  if app_private.voucher_mode_for(p_user) <> 'pandesal' then
    return null;
  end if;
  select c.at into v_at from public.voucher_cutovers c where c.user_id = p_user;
  if found then
    return v_at;
  end if;
  if not coalesce(p_admin, false) and v_stamp is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('voucher_cutover:' || p_user::text, 0));
  select c.at into v_at from public.voucher_cutovers c where c.user_id = p_user;
  if found then
    return v_at;
  end if;
  if coalesce(p_admin, false) and (v_stamp is null or v_stamp >= p_now) then
    -- The admin cutover itself (test mode, or the run that set the stamp): what they could claim now stays a voucher.
    insert into public.voucher_grandfathered (user_id, reward, at)
    select p_user, t.reward, p_now
    from unnest(array['first_on_time_repayment', 'streak_3', 'streak_5', 'tier_rising', 'tier_prime', 'tier_apex']) as t(reward)
    where app_private.voucher_milestone_reached(p_user, t.reward)
      and not exists (select 1 from public.voucher_claims c where c.user_id = p_user and c.reward = t.reward and c.status <> 'rejected')
      and not exists (select 1 from public.pandesal_rewards w where w.user_id = p_user and w.kind = app_private.pandesal_reward_kind(t.reward) and w.ref = '')
    on conflict do nothing;
    insert into public.voucher_cutovers (user_id, at) values (p_user, p_now) on conflict do nothing;
    return p_now;
  end if;
  -- After the admin cutover: a row dated at the stamp, nothing grandfathered.
  insert into public.voucher_cutovers (user_id, at) values (p_user, v_stamp) on conflict do nothing;
  return v_stamp;
end;
$function$;

-- Right after flipping voucher_rewards (to 'test', and again to 'pandesal'): the cutover. Service role / SQL
-- editor only (no grant to borrowers or admins' sessions). p_now: the clock (tests); the job passes nothing.
drop function if exists public.admin_voucher_rewards_cutover();
create or replace function public.admin_voucher_rewards_cutover(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_n integer := 0;
  r record;
begin
  if app_private.pe_setting('voucher_rewards') = 'pandesal' then
    insert into public.telegram_bot_settings (key, value) values ('voucher_rewards_cutover_at', v_now::text)
    on conflict (key) do update set value = excluded.value
      where public.telegram_bot_settings.value is null or btrim(public.telegram_bot_settings.value) = '';
  end if;
  for r in select u.id from public.users u
           where not exists (select 1 from public.voucher_cutovers c where c.user_id = u.id) loop
    if app_private.voucher_cutover(r.id, v_now, true) is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('cut_over', v_n, 'grandfathered', (select count(*) from public.voucher_grandfathered),
    'stamp', app_private.voucher_cutover_stamp());
end;
$function$;

-- ── hook b: the voucher rule is renamed (body untouched) and wrapped ───────────────────────────────────
-- Is this voucher reward Pandesal for this borrower? TRUE when it was already given as Pandesal (a
-- pandesal_rewards row, claimed or not: in ANY mode, so a rollback to vouchers never pays it twice), or in
-- pandesal mode when it is not grandfathered (with or without a cutover row: see the cutover above).
create or replace function app_private.voucher_reward_is_pandesal(p_user uuid, p_reward text)
returns boolean language sql stable security definer set search_path to '' as $function$
  select app_private.pandesal_reward_kind(p_reward) is not null
    and (exists (select 1 from public.pandesal_rewards w where w.user_id = p_user and w.kind = app_private.pandesal_reward_kind(p_reward) and w.ref = '')
         or (app_private.voucher_mode_for(p_user) = 'pandesal'
             and not exists (select 1 from public.voucher_grandfathered g where g.user_id = p_user and g.reward = p_reward)));
$function$;
revoke all on function app_private.voucher_reward_is_pandesal(uuid, text) from public, anon, authenticated;

do $wrap$
begin
  if to_regprocedure('app_private.voucher_eligible(uuid, text)') is null then
    if to_regprocedure('app_private.voucher_milestone_reached(uuid, text)') is null then
      raise notice 'pandesal economy: no app_private.voucher_eligible here, nothing wrapped';
      return;
    end if;
  elsif pg_get_functiondef('app_private.voucher_eligible(uuid, text)'::regprocedure) not like '%voucher_milestone_reached%' then
    -- The live rule (first run, or a later migration replaced the wrapper with a new rule): it becomes the
    -- rule this file wraps. Its body is moved, not copied.
    drop function if exists app_private.voucher_milestone_reached(uuid, text);
    alter function app_private.voucher_eligible(uuid, text) rename to voucher_milestone_reached;
  end if;
  execute $f$
    create or replace function app_private.voucher_eligible(p_user_id uuid, p_reward text)
    returns boolean language sql stable security definer set search_path to '' as $w$
      select app_private.voucher_milestone_reached(p_user_id, p_reward)
        and not coalesce(app_private.voucher_reward_is_pandesal(p_user_id, p_reward), false);
    $w$
  $f$;
  execute 'revoke all on function app_private.voucher_eligible(uuid, text) from public, anon, authenticated';
  execute 'revoke all on function app_private.voucher_milestone_reached(uuid, text) from public, anon, authenticated';
end
$wrap$;

-- Is this Moo-Spin ticket one bought with Pandesal, or one that such a ticket's 'extra' prize led to (the
-- wheel writes the follow-up ticket in the same call as the spin, so it has the spin's created_at)?
-- Their prizes are Pandesal or nothing in every mode (review M2).
create or replace function app_private.pandesal_points_spin(p_user uuid, p_ticket uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  with recursive lin(ticket_id) as (
    select t.ticket_id from public.pandesal_spin_tickets t where t.user_id = p_user
    union
    select k.id from lin
    join public.spins s on s.ticket_id = lin.ticket_id and s.user_id = p_user and s.prize = 'extra'
    join public.spin_tickets k on k.user_id = p_user and k.source = 'extra' and k.created_at = s.created_at and k.id <> s.ticket_id)
  select p_ticket is not null and exists (select 1 from lin where lin.ticket_id = p_ticket);
$function$;

-- Moo-Spin prizes won before the cutover that are theirs as vouchers: how many of this amount. Only prizes
-- the wheel itself calls claimable or claimed (app_private.spin_status): an expired prize, or a locked one
-- that never unlocked, is not a voucher they could have had, so it cannot stand in for a later prize.
-- Never a prize from a ticket bought with Pandesal, never one already given as Pandesal.
create or replace function app_private.voucher_spins_before(p_user uuid, p_amount numeric, p_at timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select count(*)::integer from public.spins s
  where s.user_id = p_user and not s.is_test and s.prize in ('grab100', 'food50', 'locked50')
    and s.amount_php = p_amount and s.created_at < p_at
    and app_private.spin_status(s) in ('claimable', 'claimed')
    and not app_private.pandesal_points_spin(p_user, s.ticket_id)
    and not exists (select 1 from public.pandesal_rewards w where w.user_id = p_user and w.kind = 'spin_prize' and w.ref = s.id::text);
$function$;

-- THE GATE: before a row goes into public.voucher_claims.
--   Any mode: a streak / tier milestone already given as Pandesal (a pandesal_rewards row) is refused.
--   Vouchers mode: otherwise returns at once (unchanged).
--   Pandesal mode: a streak / tier voucher needs to be grandfathered by the admin cutover; a Moo-Spin voucher
--   needs a cutover row and a prize of that amount won before it that no voucher was claimed for yet. The
--   gate never cuts anyone over. Otherwise 'vouchers_closed'.
create or replace function app_private.voucher_claims_pandesal_gate()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_ok boolean := true;
  v_at timestamptz;
begin
  begin
    if new.reward is null or new.reward not in ('first_on_time_repayment', 'streak_3', 'streak_5', 'tier_rising', 'tier_prime', 'tier_apex', 'spin_win') then
      return new;
    end if;
    if app_private.pandesal_reward_kind(new.reward) is not null
       and exists (select 1 from public.pandesal_rewards w where w.user_id = new.user_id and w.kind = app_private.pandesal_reward_kind(new.reward) and w.ref = '') then
      v_ok := false;
    elsif app_private.voucher_mode_for(new.user_id) <> 'pandesal' then
      return new;
    elsif new.reward = 'spin_win' then
      select c.at into v_at from public.voucher_cutovers c where c.user_id = new.user_id;
      v_ok := v_at is not null
        and (select count(*) from public.voucher_claims c
             where c.user_id = new.user_id and c.reward = 'spin_win' and c.amount_php = new.amount_php and c.status <> 'rejected')
            < app_private.voucher_spins_before(new.user_id, new.amount_php, v_at);
    else
      v_ok := exists (select 1 from public.voucher_grandfathered g where g.user_id = new.user_id and g.reward = new.reward);
    end if;
  exception when others then
    -- Anything unexpected: today's behaviour (the voucher claim goes through).
    raise warning 'voucher_claims_pandesal_gate: %', sqlerrm;
    return new;
  end;
  if not v_ok then
    raise exception 'vouchers_closed: this reward is Pandesal now' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

drop trigger if exists zz_pandesal_voucher_gate on public.voucher_claims;
create trigger zz_pandesal_voucher_gate
  before insert on public.voucher_claims
  for each row execute function app_private.voucher_claims_pandesal_gate();

-- THE SPIN GATE (review M2): claim_spin_prize links the voucher to the spin right after writing it
-- (spins.voucher_claim_id). In ANY mode that link is refused, and with it the whole claim, for a prize from
-- a ticket bought with Pandesal (or its chain) and for a prize already given as Pandesal. Clearing the link
-- (the foreign key's on delete set null) is never touched.
create or replace function app_private.pandesal_spin_gate()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.voucher_claim_id is not null and new.voucher_claim_id is distinct from old.voucher_claim_id
     and (app_private.pandesal_points_spin(new.user_id, new.ticket_id)
          or exists (select 1 from public.pandesal_rewards w where w.user_id = new.user_id and w.kind = 'spin_prize' and w.ref = new.id::text)) then
    raise exception 'vouchers_closed: this prize is Pandesal' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

do $spingate$
begin
  if to_regclass('public.spins') is not null then
    execute 'drop trigger if exists zz_pandesal_spin_gate on public.spins';
    execute 'create trigger zz_pandesal_spin_gate before update of voucher_claim_id on public.spins
             for each row execute function app_private.pandesal_spin_gate()';
  end if;
end
$spingate$;

-- Writes the "to claim" rewards a borrower has. Idempotent (one row per borrower, kind and ref). Uses the
-- EXISTING voucher rules to decide that a milestone was reached (app_private.voucher_milestone_reached = the
-- live voucher_eligible, app_private.spin_status / spin_unlocked): no rule is copied here.
--   * pandesal mode, cut over: milestones reached that are not grandfathered or claimed as vouchers, and
--     Moo-Spin prizes won since the cutover;
--   * ANY mode: prizes of tickets bought with Pandesal (Pandesal or nothing).
-- A prize is owed by what was WON (not by the wheel's 14-day voucher window, review SHOULD 5): a food or
-- GrabMart prize always, a locked one once the wheel's own unlock rule holds. Never a team test spin, never a
-- prize already claimed as a voucher, never for a voucher-blocked account.
create or replace function app_private.pandesal_sync_rewards(p_user uuid, p_now timestamptz)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  v_at timestamptz;
  v_cfg jsonb;
  r record;
  v_amt integer;
begin
  if app_private.voucher_mode_for(p_user) = 'pandesal' then
    v_at := app_private.voucher_cutover(p_user, p_now);
  end if;
  v_cfg := app_private.pe_cfg()->'rewards';
  if v_at is not null then
    for r in
      select t.reward, app_private.pandesal_reward_kind(t.reward) as kind
      from unnest(array['first_on_time_repayment', 'streak_3', 'streak_5', 'tier_prime', 'tier_apex']) as t(reward)
      where app_private.voucher_milestone_reached(p_user, t.reward)
        and not exists (select 1 from public.voucher_grandfathered g where g.user_id = p_user and g.reward = t.reward)
        and not exists (select 1 from public.voucher_claims c where c.user_id = p_user and c.reward = t.reward and c.status <> 'rejected')
        and not exists (select 1 from public.pandesal_rewards w where w.user_id = p_user and w.kind = app_private.pandesal_reward_kind(t.reward) and w.ref = '')
    loop
      v_amt := app_private.pe_int(v_cfg->>r.kind, 0, 0, 500);
      if v_amt > 0 then
        insert into public.pandesal_rewards (user_id, kind, ref, amount, created_at)
        values (p_user, r.kind, '', app_private.pe_units(v_amt), p_now)
        on conflict (user_id, kind, ref) do nothing;
      end if;
    end loop;
  end if;
  if to_regclass('public.spins') is not null
     and not exists (select 1 from app_private.voucher_blocked_users b where b.user_id = p_user) then
    for r in
      select s.id, s.prize from public.spins s
      where s.user_id = p_user and not s.is_test and s.prize in ('grab100', 'food50', 'locked50') and s.voucher_claim_id is null
        and ((v_at is not null and s.created_at >= v_at) or app_private.pandesal_points_spin(p_user, s.ticket_id))
        and (s.prize <> 'locked50' or app_private.spin_unlocked(s.user_id, s.created_at))
        and not exists (select 1 from public.pandesal_rewards w where w.user_id = p_user and w.kind = 'spin_prize' and w.ref = s.id::text)
    loop
      v_amt := app_private.pe_int(v_cfg->>('spin_' || r.prize), 0, 0, 500);
      if v_amt > 0 then
        insert into public.pandesal_rewards (user_id, kind, ref, amount, created_at)
        values (p_user, 'spin_prize', r.id::text, app_private.pe_units(v_amt), p_now)
        on conflict (user_id, kind, ref) do nothing;
      end if;
    end loop;
  end if;
exception when others then
  raise warning 'pandesal_sync_rewards: %', sqlerrm;   -- a screen never fails because a reward could not be worked out
end;
$function$;

-- The app's switches for one person.
create or replace function app_private.pe_on_view(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('spend', app_private.pe_on('pandesal_spend', p_user), 'bakery', app_private.pe_on('bakery', p_user),
    'caps', app_private.pe_on('caps', p_user), 'games', app_private.pe_on('games', p_user), 'hub', app_private.pe_on('hub', p_user));
$function$;

-- Vouchers still honoured as vouchers for this person (reward names), for the app's old claim form.
create or replace function app_private.vouchers_left(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_at timestamptz;
  v jsonb;
begin
  select c.at into v_at from public.voucher_cutovers c where c.user_id = p_user;
  if v_at is null then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(g.reward order by g.reward), '[]'::jsonb) into v
  from public.voucher_grandfathered g
  where g.user_id = p_user
    and not exists (select 1 from public.voucher_claims c where c.user_id = p_user and c.reward = g.reward and c.status <> 'rejected');
  if to_regclass('public.spins') is not null and exists (
       select 1 from (select distinct s.amount_php from public.spins s
                      where s.user_id = p_user and not s.is_test and s.prize in ('grab100', 'food50', 'locked50') and s.created_at < v_at) a
       where (select count(*) from public.voucher_claims c where c.user_id = p_user and c.reward = 'spin_win'
                and c.amount_php = a.amount_php and c.status <> 'rejected')
             < app_private.voucher_spins_before(p_user, a.amount_php, v_at)) then
    v := v || '["spin_win"]'::jsonb;
  end if;
  return v;
exception when others then
  return '[]'::jsonb;
end;
$function$;

create or replace function app_private.my_pandesal_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_spend boolean := app_private.pe_on('pandesal_spend', p_user);
  v_mode text := app_private.voucher_mode_for(p_user);
  v_games jsonb;
begin
  if v_spend then
    perform app_private.pandesal_sync(p_user, p_now);
  end if;
  -- The games' numbers for the stalls (part 3; absent until that file is applied), after giving back the
  -- entry of any play that was never finished.
  if to_regprocedure('app_private.games_view_at(uuid, timestamptz)') is not null and app_private.pe_on('games', p_user) then
    execute 'select app_private.game_sweep($1, $2)' using p_user, p_now;
    execute 'select app_private.games_view_at($1, $2)' into v_games using p_user, p_now;
  end if;
  if v_mode = 'pandesal' or v_spend then
    perform app_private.pandesal_sync_rewards(p_user, p_now);
  end if;
  return jsonb_build_object(
    'ok', true,
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0),
    'to_spend', case when v_spend then floor(app_private.pandesal_balance(p_user) / 1000000.0) end,
    -- (a Moo-Spin prize also says which spin it is, so the Moo-Spin page claims the right row in either mode:
    --  after a rollback to vouchers a prize already given as Pandesal, or won with a bought spin, stays Pandesal)
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'kind', w.kind, 'amount', floor(w.amount / 1000000.0), 'created_at', w.created_at)
                   || case when w.kind = 'spin_prize' then jsonb_build_object('spin_id', w.ref) else '{}'::jsonb end
                 order by w.created_at, w.id), '[]'::jsonb)
               from public.pandesal_rewards w where w.user_id = p_user and w.claimed_at is null),
    'claims_total', (select coalesce(floor(sum(w.amount) / 1000000.0), 0) from public.pandesal_rewards w where w.user_id = p_user and w.claimed_at is null),
    'rewards_mode', v_mode,
    'vouchers_left', case when v_mode = 'pandesal' then app_private.vouchers_left(p_user) else '[]'::jsonb end,
    'games', v_games,
    'on', app_private.pe_on_view(p_user));
end;
$function$;

create or replace function public.my_pandesal()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.my_pandesal_at(auth.uid(), now());
end;
$function$;

-- "Claim N Pandesal": the reward moves into "to spend". Safe to tap twice.
create or replace function app_private.claim_pandesal_at(p_user uuid, p_id uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  r public.pandesal_rewards%rowtype;
  v_bal bigint;
  v_ledger bigint;
begin
  if not app_private.pe_on('pandesal_spend', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- takes the borrower's row lock
  select * into r from public.pandesal_rewards w where w.id = p_id and w.user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if r.claimed_at is not null then
    return jsonb_build_object('ok', true, 'claimed', 0, 'already', true,
      'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0), 'to_spend', floor(v_bal / 1000000.0));
  end if;
  -- Not approved, ghosted, blocked or closed: nothing is claimed (it waits; the reason is never given).
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  -- The voucher rule kept: nothing is claimed while a loan is overdue.
  if app_private.has_overdue_loan(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'overdue');
  end if;
  v_bal := app_private.pandesal_post(p_user, 'claim', r.amount, 'pandesal_reward', r.id, r.kind, p_now);
  select max(g.id) into v_ledger from public.pandesal_ledger g where g.user_id = p_user and g.ref_id = r.id and g.kind = 'claim';
  update public.pandesal_rewards set claimed_at = p_now, ledger_id = v_ledger where id = r.id;
  return jsonb_build_object('ok', true, 'claimed', floor(r.amount / 1000000.0), 'already', false,
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0), 'to_spend', floor(v_bal / 1000000.0));
end;
$function$;

create or replace function public.claim_pandesal(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.claim_pandesal_at(auth.uid(), p_id, now());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.pe_setting(text) from public, anon, authenticated;
revoke all on function app_private.pe_on(text, uuid) from public, anon, authenticated;
revoke all on function app_private.pe_int(text, integer, integer, integer) from public, anon, authenticated;
revoke all on function app_private.pe_merge(jsonb, jsonb) from public, anon, authenticated;
revoke all on function app_private.pe_defaults() from public, anon, authenticated;
revoke all on function app_private.pe_cfg() from public, anon, authenticated;
revoke all on function app_private.pe_units(integer) from public, anon, authenticated;
revoke all on function app_private.pandesal_earned_units(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_balance(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_post(uuid, text, bigint, text, uuid, text, timestamptz, bigint) from public, anon, authenticated;
revoke all on function app_private.pandesal_sync(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.voucher_mode_for(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_reward_kind(text) from public, anon, authenticated;
revoke all on function app_private.voucher_cutover(uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.voucher_cutover_stamp() from public, anon, authenticated;
revoke all on function app_private.pandesal_ok(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_points_spin(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_spin_gate() from public, anon, authenticated;
revoke all on function app_private.voucher_spins_before(uuid, numeric, timestamptz) from public, anon, authenticated;
revoke all on function app_private.voucher_claims_pandesal_gate() from public, anon, authenticated;
revoke all on function app_private.pandesal_sync_rewards(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.pe_on_view(uuid) from public, anon, authenticated;
revoke all on function app_private.vouchers_left(uuid) from public, anon, authenticated;
revoke all on function app_private.my_pandesal_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.claim_pandesal_at(uuid, uuid, timestamptz) from public, anon, authenticated;
-- For the edge functions' reminder and Messenger texts (service role): who of these people gets Pandesal
-- instead of a food voucher right now (app_private.voucher_mode_for, the same rule as my_pandesal().rewards_mode
-- that the screens read) and the award amounts the screens show (pe_cfg awards, as bakery_shelf().awards).
-- {"pandesal": [user ids], "awards": {"on_time": 10, "streak_3": 15, ...}}. Nobody in it = food vouchers, as today.
create or replace function public.voucher_rewards_view(p_users uuid[])
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'pandesal', coalesce((select jsonb_agg(u) from unnest(coalesce(p_users, '{}'::uuid[])) u
                          where app_private.voucher_mode_for(u) = 'pandesal'), '[]'::jsonb),
    'awards', coalesce(app_private.pe_cfg()->'awards', '{}'::jsonb));
$function$;
revoke all on function public.voucher_rewards_view(uuid[]) from public, anon, authenticated;
grant execute on function public.voucher_rewards_view(uuid[]) to service_role;
revoke all on function public.admin_voucher_rewards_cutover(timestamptz) from public, anon, authenticated;
revoke all on function public.my_pandesal() from public, anon;
revoke all on function public.claim_pandesal(uuid) from public, anon;
grant execute on function public.admin_voucher_rewards_cutover(timestamptz) to service_role;
grant execute on function public.my_pandesal() to authenticated;
grant execute on function public.claim_pandesal(uuid) to authenticated;

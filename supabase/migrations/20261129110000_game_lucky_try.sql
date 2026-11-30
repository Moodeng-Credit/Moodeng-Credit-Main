-- Game lucky try: a small real chance at +$1 on the limit (George, 2026-11-29; spec sections 6c and 6d).
-- "Pay on time, earn Pandesal, get luckier." REPLACES the Shark bonus (+$1 put on a Limit Spin).
--
-- APPLY ORDER: after 20261128200000_chomp_bonus_proof.sql (chomp_sessions, chomp_start, the two-argument
-- chomp_level_reward; the file is in this branch, copied unchanged from branch chomp-bonus-proof) and after
-- 20261129100000_ladder_five_groups.sql (limit_ceiling groups,
-- spin_budget_used, limit_budget_extras). Safe to run more than once. One new table (empty), functions
-- added or replaced; no existing row changes.
--
-- THE RULES
--   * Trigger: clearing level 3 (or a later level) of Shark Chomp in a server-checked play session
--     (chomp_sessions: their own session, under 2 hours old, levels in order, at least 3 seconds apart).
--     One try per Manila day (unique on user + day), and never less than 6 hours after their last try (no
--     two tries around midnight).
--   * Chance = 5% + 1% per game day (distinct Manila days in the last 30 with a checked session, at most
--     +15) + a Pandesal bonus of 0 to +5%, never over 25%. Drawn on the server from gen_random_uuid().
--   * Pandesal bonus: from the borrower's real points EARNED BY REPAYING (public.trust_point_events with
--     source_type 'loan_repayment': 10 for an on-time repayment, less for an on-time part payment, +15 / +25
--     / +50 once for 3 / 5 / 10 on time in a row; private.award_repayment_pandesal). Points from milestones
--     (getting verified, first request ...) and from the game itself are NOT counted, so the only way to a
--     better bonus is paying on time. 10+ -> +1, 20+ -> +2, 30+ -> +3, 50+ -> +4, 80+ -> +5: 1 on-time
--     repayment = +1, 3 = +3 (30, or 45 in a row), 5 in a row = +5 (90); 5 not in a row (50) = +4.
--     Pandesal is only READ here: never spent, never changed.
--   * Prize: +$1 on the limit. At most 2 wins in any rolling 30 days (a third try in that time plays with
--     no chance and is recorded as such).
--   * Never past the limit cap: at the cap the win is banked (limit_spin_bonus_bank; it lands on its own
--     when there is room, inside the month's cap: app_private.land_banked_at in the ladder file). The bank
--     holds at most 20: a win that cannot be applied while the bank is full is NOT saved, and the try is
--     recorded with note 'bank_full' (banked false), not silently as banked.
--   * Monthly cap (tier 2 $3, tier 3 $5, tiers 4-5 $10; the five tiers of 2026-11-30): a game win counts
--     INSIDE the tier's month, in every tier, with NO overshoot (owner's ruling 2026-11-30; it replaces the
--     earlier "+$2 for tiers 2 and 3" of spec 6c). The same for the free Shark Chomp try and the bakery's.
--     (A tier 4 or 5 borrower treated with tier 2's numbers for a while, spec 6j, gets tier 2's cap.) A win
--     counts as used for spins, steps and guaranteed +$1s (limit_budget_extras, kind 'game'). A win past the
--     month is banked (note 'over_month').
--   * A win is EARNED and then claimed like every other raise (spec 6p, app_private.grant_raise_at): with
--     claims on, the limit moves when the borrower taps Claim; the caps are charged at the win.
--   * GAMES ALONE DO NOT CLIMB, wins included (owner, 2026-11-30; the same rule as the sure path, spec 6q):
--     a win is only EARNED as a raise by a borrower with a COUNTED repayment in the last 30 days
--     (app_private.repaid_lately_at: a loan at their full limit, paid on time, 7 days or more after
--     funding). For anyone else on the tier rules the win is SAVED in the bank (note 'needs_repay'; the
--     bank's 20 and 'bank_full' as above) and lands like every other saved +$1: one dollar at a time, when
--     the unlock job finds room AND they have a counted repayment in the last 30 days
--     (app_private.land_banked_at), inside the month's cap. The month is not charged while it is saved.
--     The try's answer says so: "saved_needs_repay": true and how many dollars were saved (the prize is $1
--     today; a larger prize would be saved dollar by dollar, as far as the bank has room).
--     Only for borrowers on the tier rules (tiers 2 to 5).
--   * INDONESIA (users.market = 'ID') gets NO lucky try at all (fix round 2026-11-30, review: it used to
--     put +$1 straight onto an Indonesian borrower's limit with no loan). Exactly as on staging, where the
--     game never touched an Indonesian limit: game_lucky_try_at answers null (no try, no row), so
--     chomp_level_reward answers its plain {points: 0, bonus: false, banked: false} and nothing changes.
--     (The plain market test, not app_private.is_id_exempt: this denies something, it is not a looser rule.)
--   * The sure path: every LOST try adds one notch (app_private.sure_notch_at; 5 notches = a guaranteed +$1).
--     Games alone do not climb the ladder (spec 6q): the 5th notch only pays out for a borrower with a
--     counted repayment in the last 30 days. Otherwise the bar stays full and the try's answer says so
--     ("sure_needs_repay": true): repay a loan that counts and it pays out.
--   * TIER 1 never grows by any path: a tier 1 borrower's try plays with NO chance (recorded with chance 0
--     and note 'tier1'), is never banked and adds no notch, with or without a team-set number.
--   * Not for: borrowers who are not approved, growth paused, an overdue loan, joined before 2026-09-01.
--     They simply get no try (no row). Overdue is the shared definition (app_private.loan_past_due_at, the
--     same test as app_private.has_overdue_loan): a late first part of a two-payment loan counts.
--   * One row per try in public.game_lucky_tries (day, game days, Pandesal, bonus, chance, won, applied).
--   * The borrower's app gets only: won, the new limit or "banked", and a luck level 1-3 (thirds of the
--     5-25 range: under 12 = 1, 12 to 18 = 2, 19 and up = 3). Never the percentage.
--   * chomp_level_reward no longer puts +$1 on a waiting spin and no longer banks one. Bonuses already on
--     waiting spins or in the bank stay and are used as before (inside the budget).
--
-- ALSO: the game no longer gives Pandesal (it gave 1 point per cleared level, at most 3 a day). Spec 6d:
-- Pandesal is earned only by repaying on time. Points the game gave in the past stay where they are; they
-- and milestone points are left out of the luck bonus.
--
-- ROLLBACK: re-run 20261128200000_chomp_bonus_proof.sql (restores chomp_level_reward with the Shark bonus);
-- drop function public.my_game_luck(); the table and the app_private functions can stay.
-- Tests: supabase/tests/game_lucky_try.test.sql.

-- The table references public.users: a brief lock, given up after 5 seconds (run the migration again).
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
create table if not exists public.game_lucky_tries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  try_day date not null,
  game text not null default 'chomp',
  session_id uuid,
  engagement_days integer not null,
  pandesal numeric not null default 0,
  pandesal_bonus integer not null default 0,
  chance_pct numeric not null,
  won boolean not null,
  applied_usd numeric not null default 0,
  banked boolean not null default false,
  from_limit numeric,
  to_limit numeric,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, try_day)
);
create index if not exists game_lucky_tries_user_idx on public.game_lucky_tries (user_id, created_at desc);
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;
alter table public.game_lucky_tries enable row level security;
revoke all on public.game_lucky_tries from anon, authenticated;
comment on table public.game_lucky_tries is
  'One row per game lucky try (spec 6c/6d): the day, the game days and Pandesal that set the chance, the chance used, whether it won and what was applied. Written only by app_private.game_lucky_try_at.';

-- 0 <= x < 1 from the last 48 random bits of a version-4 UUID (core Postgres, no extension).
create or replace function app_private.random_unit()
returns numeric
language sql
volatile
set search_path to ''
as $function$
  select ('x' || right(replace(gen_random_uuid()::text, '-', ''), 12))::bit(48)::bigint / 281474976710656.0;
$function$;

-- Pandesal as the luck meter reads it: the points they earned by repaying (on-time repayments and their
-- streak bonuses). Milestone points and the game's own points are left out.
create or replace function app_private.pandesal_for_luck(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select greatest(
    coalesce((select sum(e.delta) from public.trust_point_events e where e.user_id = p_user and e.source_type = 'loan_repayment'), 0),
    0) / 1000000.0;
$function$;

-- The Pandesal bonus, in percentage points (0 to 5).
create or replace function app_private.pandesal_luck_bonus(p_points numeric)
returns integer
language sql
immutable
set search_path to ''
as $function$
  select case
    when coalesce(p_points, 0) >= 80 then 5
    when p_points >= 50 then 4
    when p_points >= 30 then 3
    when p_points >= 20 then 2
    when p_points >= 10 then 1
    else 0 end;
$function$;

-- Their luck right now: {"days", "pandesal", "bonus", "chance", "level"}. chance is whole percent, 5 to 25.
create or replace function app_private.game_luck(p_user uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with d as (
    select count(distinct (s.started_at at time zone 'Asia/Manila')::date)::integer as days
    from public.chomp_sessions s
    where s.user_id = p_user and s.last_level >= 1
      and s.started_at > p_now - interval '30 days' and s.started_at <= p_now
  ),
  p as (
    select app_private.pandesal_for_luck(p_user) as points
  ),
  c as (
    select d.days, p.points, app_private.pandesal_luck_bonus(p.points) as bonus,
      least(5 + least(d.days, 15) + app_private.pandesal_luck_bonus(p.points), 25) as chance
    from d, p
  )
  select jsonb_build_object('days', c.days, 'pandesal', c.points, 'bonus', c.bonus, 'chance', c.chance,
    'level', case when c.chance >= 19 then 3 when c.chance >= 12 then 2 else 1 end)
  from c;
$function$;

-- One lucky try, with the clock and the roll (0 <= roll < 1) passed in so it can be tested.
-- Null = no try (not eligible, or already tried today). Otherwise the whole row as JSON (for the team and
-- the tests); what the borrower's app may see is cut down by the callers.
create or replace function app_private.game_lucky_try_at(p_user uuid, p_session uuid, p_now timestamptz, p_roll numeric)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_raw numeric;
  v_cs numeric;
  v_claim uuid;
  v_notch jsonb;
  v_paused boolean;
  v_status text;
  v_joined timestamptz;
  v_market text;
  v_luck jsonb;
  v_chance numeric;
  v_wins integer;
  v_won boolean := false;
  v_info jsonb;
  v_ceiling numeric;
  v_budget numeric;
  v_odds_group text;
  v_over numeric := 0;
  v_applied numeric := 0;
  v_banked boolean := false;
  v_prize integer := 1;            -- a win is +$1
  v_saved integer := 0;            -- dollars of this win put in the bank
  v_needs_repay boolean := false;  -- saved because they have no counted repayment in the last 30 days
  v_note text;
  v_to numeric;
  v_id uuid;
begin
  if p_user is null or p_now is null or p_roll is null or p_roll < 0 or p_roll >= 1 then
    raise exception 'user, clock and a roll in [0, 1) are required' using errcode = '22023';
  end if;
  -- Ladder gate CLOSED (app_private.ladder_mark_functions_deployed not run): no lucky try at all, so nothing
  -- here can raise a limit or queue a limit_up message (final review 2026-11-30, MUST-FIX 2). chomp_level_reward
  -- then answers the plain no-bonus shape. Staging gave no such raise.
  if not app_private.ladder_live() then
    return null;
  end if;
  select u.cs, coalesce(u.credit_progression_paused, false), u.loan_access_status::text, u.created_at, u.market
  into v_raw, v_paused, v_status, v_joined, v_market
  from public.users u where u.id = p_user for update;
  if not found then
    return null;
  end if;
  -- Indonesia: no lucky try at all (see the header).
  if v_market is not distinct from 'ID' then
    return null;
  end if;
  -- One try a Manila day, and at least 6 hours since the last one (23:55 and 00:05 are not two tries).
  if exists (select 1 from public.game_lucky_tries t
             where t.user_id = p_user and (t.try_day = v_day or t.created_at > p_now - interval '6 hours')) then
    return null;
  end if;
  -- Who gets a try: an approved borrower, growth not paused, not a pre-September-2026 member, nothing overdue.
  if v_status is distinct from 'approved' or v_paused
     or v_joined is null or v_joined < app_private.ladder_legacy_before()
     or exists (
       select 1 from public.loans l
       where l.borrower_user_id = p_user and l.loan_status::text = 'Lent' and l.funded_at is not null
         and l.refunded_at is null and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
         and p_now >= app_private.loan_past_due_at(l)) then
    return null;
  end if;

  v_luck := app_private.game_luck(p_user, p_now);
  v_chance := (v_luck->>'chance')::numeric;
  select count(*) into v_wins from public.game_lucky_tries t
  where t.user_id = p_user and t.won and t.created_at >= p_now - interval '30 days';
  if v_wins >= 2 then
    v_chance := 0;
    v_note := 'win_cap';
  end if;
  -- Their tier's numbers (app_private.growth_budget): a cap of zero is tier 1, which never grows by any
  -- path, with or without a team number: the try plays with no chance (nothing applied, nothing banked,
  -- and no notch either: app_private.sure_notch_at gives tier 1 none).
  v_info := app_private.limit_ceiling(p_user);
  select g.budget_usd, g.odds_group into v_budget, v_odds_group from app_private.growth_budget(v_info) g;
  if v_info->>'group' = 'g1' or v_budget <= 0 then
    v_chance := 0;
    v_note := 'tier1';
  end if;
  -- How far past the month's cap a game win may go: NOTHING, in every tier (owner, 2026-11-30: game and
  -- lucky-try wins count inside the tier's monthly number). v_over stays 0; kept so the rule is one line.
  v_won := p_roll < v_chance / 100.0;
  -- The limit they have earned: stored plus what waits to be claimed (spec 6p).
  v_cs := app_private.effective_limit(v_raw) + app_private.pending_claims(p_user);
  v_to := v_cs;

  if v_won then
    v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
    -- Games alone do not climb (owner, 2026-11-30): on the tier rules a win is earned only with a counted
    -- repayment in the last 30 days; without one it is saved, and lands once they have one.
    if v_budget is not null and not app_private.repaid_lately_at(p_user, p_now) then
      v_banked := true;
      v_needs_repay := true;
      v_note := 'needs_repay';
    elsif v_ceiling is null or v_ceiling <= 0 or v_cs + 1 > least(v_ceiling, 135) then
      v_banked := true;
      v_note := 'at_ceiling';
    -- The month: a game win stays inside the tier's monthly number (v_over = 0, above).
    elsif v_budget is not null and app_private.spin_budget_used(p_user, p_now, null, true) + 1 > v_budget + v_over then
      v_banked := true;
      v_note := 'over_month';
    else
      v_applied := 1;
      v_to := v_cs + 1;
    end if;
  end if;

  insert into public.game_lucky_tries (user_id, try_day, session_id, engagement_days, pandesal, pandesal_bonus, chance_pct,
    won, applied_usd, banked, from_limit, to_limit, note, created_at)
  values (p_user, v_day, p_session, (v_luck->>'days')::integer, (v_luck->>'pandesal')::numeric, (v_luck->>'bonus')::integer, v_chance,
    v_won, v_applied, v_banked, v_cs, v_to, v_note, p_now)
  returning id into v_id;

  if v_applied > 0 then
    insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (p_user, 'game', v_applied, v_id, p_now);
    v_claim := app_private.grant_raise_at(p_user, v_applied, 'game', v_id, p_now, v_budget is not null);
  elsif v_banked then
    -- The bank holds 20 at most: the win is saved dollar by dollar, as far as there is room. Nothing saved
    -- (the bank is full): the try says so (never "banked" when it was not).
    for i in 1..v_prize loop
      exit when not app_private.bank_put_one(p_user);
      v_saved := v_saved + 1;
    end loop;
    if v_saved = 0 then
      v_banked := false;
      v_note := 'bank_full';
      update public.game_lucky_tries set banked = false, note = 'bank_full' where id = v_id;
    end if;
  elsif not v_won then
    -- A lost try: one notch on the sure path (tiers 2 to 5 only; nobody else collects them).
    v_notch := app_private.sure_notch_at(p_user, 'game', v_id, p_now, false);
  end if;

  return jsonb_build_object('id', v_id, 'won', v_won, 'applied', v_applied, 'banked', v_banked, 'from_limit', v_cs, 'to_limit', v_to,
    'claim', v_claim is not null, 'notch', v_notch,
    'chance', v_chance, 'days', (v_luck->>'days')::integer, 'pandesal', (v_luck->>'pandesal')::numeric,
    'bonus', (v_luck->>'bonus')::integer, 'level', (v_luck->>'level')::integer, 'note', v_note)
    -- (only when true, so every other answer reads exactly as it did)
    || case when v_banked and v_needs_repay then jsonb_build_object('saved_needs_repay', true, 'saved', v_saved) else '{}'::jsonb end;
end;
$function$;

revoke all on function app_private.random_unit() from public, anon, authenticated;
revoke all on function app_private.pandesal_for_luck(uuid) from public, anon, authenticated;
revoke all on function app_private.pandesal_luck_bonus(numeric) from public, anon, authenticated;
revoke all on function app_private.game_luck(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_lucky_try_at(uuid, uuid, timestamptz, numeric) from public, anon, authenticated;

-- What the borrower's app may know about a try: won, the new limit (or "claim": the +$1 waits for their tap,
-- or "banked"), the luck level, and where their notch bar stands after a lost one. Nothing else.
-- A WIN SAVED UNTIL THEY REPAY (owner, 2026-11-30): "banked": true (so an older app says "saved"), plus
--   "saved_needs_repay": true (only then present) and "amount": the dollars saved (1 today).
--   The app says: "+$1 saved. Repay a loan on time to unlock it."
-- A win that could NOT be saved because the bank is full (20): "bank_full": true (only then present), no
--   "limit", no "claim", no "banked": nothing was added.
-- "sure_needs_repay": true (only then present) = the bar is full but gives nothing until they repay a loan
-- that counts (full limit, on time, 7 days or more after funding).
create or replace function app_private.lucky_try_view(p_try jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select case when p_try is null then null else
    jsonb_build_object('won', (p_try->>'won')::boolean, 'luck', (p_try->>'level')::integer)
    || case when (p_try->>'won')::boolean and (p_try->>'applied')::numeric > 0 and not coalesce((p_try->>'claim')::boolean, false)
            then jsonb_build_object('limit', (p_try->>'to_limit')::numeric) else '{}'::jsonb end
    || case when (p_try->>'won')::boolean and (p_try->>'applied')::numeric > 0 and coalesce((p_try->>'claim')::boolean, false)
            then jsonb_build_object('claim', true, 'amount', (p_try->>'applied')::numeric) else '{}'::jsonb end
    || case when (p_try->>'won')::boolean and (p_try->>'banked')::boolean then jsonb_build_object('banked', true) else '{}'::jsonb end
    || case when (p_try->>'won')::boolean and (p_try->>'banked')::boolean and coalesce((p_try->>'saved_needs_repay')::boolean, false)
            then jsonb_build_object('saved_needs_repay', true, 'amount', greatest(coalesce((p_try->>'saved')::numeric, 1), 1)) else '{}'::jsonb end
    || case when (p_try->>'won')::boolean and not coalesce((p_try->>'banked')::boolean, false) and p_try->>'note' = 'bank_full'
            then jsonb_build_object('bank_full', true) else '{}'::jsonb end
    || case when jsonb_typeof(p_try->'notch') = 'object'
            then jsonb_build_object('notches', (p_try->'notch'->>'notches')::integer, 'notches_for', (p_try->'notch'->>'need')::integer,
                                    'sure', coalesce(p_try->'notch'->'bump'->>'status', '') in ('applied', 'banked'))
                 || case when coalesce((p_try->'notch'->>'needs_repay')::boolean, false) then jsonb_build_object('sure_needs_repay', true) else '{}'::jsonb end
            else '{}'::jsonb end
  end;
$function$;

revoke all on function app_private.lucky_try_view(jsonb) from public, anon, authenticated;

-- The luck meter for the game screen: {"luck": 1..3, "days": n, "pandesal": n, "tried_today": bool}.
-- days and pandesal are the borrower's own two visible inputs; never the percentage.
create or replace function public.my_game_luck()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when auth.uid() is null then null else (
    select jsonb_build_object('luck', (l->>'level')::integer, 'days', (l->>'days')::integer, 'pandesal', floor((l->>'pandesal')::numeric),
      'tried_today', exists (select 1 from public.game_lucky_tries t
                             where t.user_id = auth.uid() and t.try_day = (now() at time zone 'Asia/Manila')::date))
    from (select app_private.game_luck(auth.uid(), now()) as l) x) end;
$function$;

revoke all on function public.my_game_luck() from public, anon;
grant execute on function public.my_game_luck() to authenticated;

-- Same session proof as 20261128200000, except: no Shark bonus and no Pandesal any more. A level 3+ cleared
-- in a checked session gives one lucky try a day instead.
--   { points: 0, bonus: false, banked: false, lucky?: { won, luck, limit? | claim? + amount | banked? (+ saved_needs_repay? + amount) | bank_full?,
--                                                        notches?, notches_for?, sure?, sure_needs_repay? } }
-- points / bonus / banked stay in the answer (always 0 / false) so older copies of the game keep working.
create or replace function public.chomp_level_reward(p_level integer, p_session uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_ok boolean;
   v_points integer := 0;
   v_sess record;
   v_checked boolean := false;
   v_try jsonb;
begin
   if v_uid is null then
      raise exception 'not authenticated' using errcode = '28000';
   end if;
   if p_level is null or p_level < 1 or p_level > 500 then
      return jsonb_build_object('points', 0, 'bonus', false, 'banked', false);
   end if;
   select u.loan_access_status::text = 'approved'
          and u.account_status::text = 'active'
          and u.ghosted_at is null
          and u.blocked_for_good_at is null
          and not exists (select 1 from app_private.voucher_blocked_users b where b.user_id = u.id)
     into v_ok
   from public.users u where u.id = v_uid;
   if not coalesce(v_ok, false) then
      return jsonb_build_object('points', 0, 'bonus', false, 'banked', false, 'reason', 'not_eligible');
   end if;

   -- The proof. Their own session, under 2 hours old; this level is the next one, and not too soon after
   -- the last (or the start). Only then does the session move on.
   if p_session is not null then
      perform pg_advisory_xact_lock(hashtextextended('chomp_bonus:' || v_uid::text, 0));
      select s.id, s.started_at, s.last_level, s.last_level_at into v_sess
      from public.chomp_sessions s
      where s.id = p_session and s.user_id = v_uid and s.started_at > now() - interval '2 hours'
      for update;
      if found
         and p_level = v_sess.last_level + 1
         and now() - coalesce(v_sess.last_level_at, v_sess.started_at) >= interval '3 seconds' then
         update public.chomp_sessions set last_level = p_level, last_level_at = now() where id = v_sess.id;
         v_checked := true;
      end if;
   end if;

   -- No Pandesal from the game any more (spec 6d: Pandesal is earned only by repaying on time). "points"
   -- stays in the answer, always 0, so older copies of the game keep working.

   if p_level >= 3 and v_checked then
      v_try := app_private.game_lucky_try_at(v_uid, v_sess.id, now(), app_private.random_unit());
      if v_try is not null and (v_try->>'won')::boolean then
         update public.chomp_sessions set bonus_granted = true where id = v_sess.id;
      end if;
   end if;

   return jsonb_build_object('points', v_points, 'bonus', false, 'banked', false)
      || case when v_try is null then '{}'::jsonb else jsonb_build_object('lucky', app_private.lucky_try_view(v_try)) end;
end;
$function$;

revoke all on function public.chomp_level_reward(integer, uuid) from public, anon;
grant execute on function public.chomp_level_reward(integer, uuid) to authenticated;

-- Admin user page: their lucky tries, newest first (the whole row, chance included; team only).
create or replace function public.admin_game_lucky_tries(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
          from (select * from public.game_lucky_tries x where x.user_id = p_user order by x.created_at desc limit 60) t);
end;
$function$;

revoke all on function public.admin_game_lucky_tries(uuid) from public, anon;
grant execute on function public.admin_game_lucky_tries(uuid) to authenticated;

notify pgrst, 'reload schema';

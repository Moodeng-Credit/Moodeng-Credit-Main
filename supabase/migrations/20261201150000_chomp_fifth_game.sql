-- Shark Chomp as the fifth fiesta game (owner, 2026-12-01). Behind the existing `games` switch
-- (app_private.pe_on('games', user): off | test | on, needs pandesal_spend, never Indonesia).
--
-- GAMES ON for the caller: each level cleared in a PROVEN chomp session (the session proof of
-- 20261128200000_chomp_bonus_proof, unchanged: their own session, under 2 hours old, levels in order from 1,
-- each at least 3 s after the last) pays Pandesal "to spend" through the existing ledger
-- (app_private.pandesal_post, kind 'game_payout', ref_type 'chomp_session', ref_id = the session):
--   * chomp_per_level (1) per level, at most chomp_per_day (5) a Manila day (the day the level is cleared);
--     both read from telegram_bot_settings 'pandesal_economy' -> games, with these defaults, clamped.
--   * Counted INSIDE the four races' daily net cap (games.daily_net_cap, 10): app_private.game_net_today(uuid,
--     date), the one place game_start / game_finish / my_pandesal read the day's net, now adds the day's Chomp
--     Pandesal. So races and Chomp together never pass the cap, in either order. A Chomp level also leaves room
--     for the entry of any race still open (it comes back if that race is abandoned).
--   * No entry cost. One payout per (session, level) (primary key); a replayed or out-of-order level is refused
--     by the proof itself and pays 0. No session (old cached game, start failed) pays 0.
--   * The answer gets ONE new key: "pandesal": {"earned": n, "left_today": n, "to_spend": n}. "points" stays 0
--     (it is the earned score: Chomp never touches "Pandesal earned").
-- GAMES OFF (or not eligible, Indonesia, signed out): the answer is exactly today's, no new key, nothing written.
-- The level-3 lucky try is untouched: the old function runs first, as is, and a Pandesal error can never undo it
-- (the payout runs in its own sub-block).
--
-- HOW (nothing is re-pasted):
--   public.chomp_level_reward(integer, uuid) is RENAMED (body untouched) to app_private.chomp_level_reward_base
--     and wrapped. The wrapper takes the base's own per-person lock first, reads the session's last_level, calls
--     the base, and calls the level proven when the base moved last_level from p_level - 1 to p_level.
--   app_private.game_net_today(uuid, date) is RENAMED (body untouched) to app_private.game_net_races and
--     wrapped: races + Chomp. (The timestamptz overload calls it by name and is not touched.)
-- RE-RUN HAZARDS: re-running 20261129110000_game_lucky_try puts a plain chomp_level_reward back, and re-running
-- 20261130152000_pandesal_economy_games puts the races-only game_net_today back; run THIS file again after either
-- (each wrap checks for its marker and re-wraps the new body). Safe to run more than once.
-- ROLLBACK: switch 'games' off (answers are then today's). To take the code out:
--   drop function public.chomp_level_reward(integer, uuid);
--   alter function app_private.chomp_level_reward_base(integer, uuid) set schema public;
--   alter function public.chomp_level_reward_base(integer, uuid) rename to chomp_level_reward;
--   grant execute on function public.chomp_level_reward(integer, uuid) to authenticated;
--   drop function app_private.game_net_today(uuid, date);
--   alter function app_private.game_net_races(uuid, date) rename to game_net_today;
-- The table can stay. Apply after 20261130152000_pandesal_economy_games and 20261129110000_game_lucky_try.
-- Tests: supabase/tests/chomp_fifth_game.test.sql (+ .unchanged_schema.sql).

-- ── one row per paid level ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.chomp_pandesal (
  session_id uuid not null references public.chomp_sessions(id) on delete cascade,
  level integer not null check (level between 1 and 500),
  user_id uuid not null references public.users(id) on delete cascade,
  play_day date not null,
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  primary key (session_id, level)
);
create index if not exists chomp_pandesal_user_day_idx on public.chomp_pandesal (user_id, play_day);
alter table public.chomp_pandesal enable row level security;
revoke all on public.chomp_pandesal from public, anon, authenticated;

-- ── numbers ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.chomp_pandesal_cfg()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'per_level', app_private.pe_int(c->>'chomp_per_level', 1, 0, 10),
    'per_day', app_private.pe_int(c->>'chomp_per_day', 5, 0, 50))
  from (select app_private.pe_cfg()->'games' as c) x;
$function$;

-- One Manila day's Chomp Pandesal, whole.
create or replace function app_private.chomp_pandesal_day(p_user uuid, p_day date)
returns integer language sql stable security definer set search_path to '' as $function$
  select coalesce(floor(sum(c.amount) / 1000000.0), 0)::integer
  from public.chomp_pandesal c where c.user_id = p_user and c.play_day = p_day;
$function$;

-- ── the day's net from games = races + Chomp (the races' body moved, never copied) ─────────────────────
do $wrap$
begin
  if pg_get_functiondef('app_private.game_net_today(uuid, date)'::regprocedure) not like '%game_net_races%' then
    drop function if exists app_private.game_net_races(uuid, date);
    alter function app_private.game_net_today(uuid, date) rename to game_net_races;
  end if;
end
$wrap$;
revoke all on function app_private.game_net_races(uuid, date) from public, anon, authenticated;

create or replace function app_private.game_net_today(p_user uuid, p_day date)
returns integer language sql stable security definer set search_path to '' as $function$
  select app_private.game_net_races(p_user, p_day) + app_private.chomp_pandesal_day(p_user, p_day);
$function$;

-- What Chomp may still pay this day: its own daily amount, and the shared cap (an open race's entry counted as
-- given back, since it is if that race is abandoned).
create or replace function app_private.chomp_room(p_user uuid, p_day date)
returns integer language sql stable security definer set search_path to '' as $function$
  select greatest(least(
    (app_private.chomp_pandesal_cfg()->>'per_day')::integer - app_private.chomp_pandesal_day(p_user, p_day),
    (app_private.games_cfg()->>'daily_net_cap')::integer - app_private.game_net_today(p_user, p_day)
      - coalesce((select floor(sum(p.entry) / 1000000.0) from public.game_plays p
                  where p.user_id = p_user and p.play_day = p_day and p.status = 'open' and not p.entry_refunded), 0)::integer), 0);
$function$;

-- Pays one proven level (or nothing) and says what is left today. The caller has checked pe_on('games') and
-- pandesal_ok. null = no wallet (pandesal_spend off).
create or replace function app_private.chomp_pandesal_at(p_user uuid, p_session uuid, p_level integer, p_proven boolean, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_bal bigint;
  v_pay integer := 0;
begin
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- opens the wallet; the borrower's row lock
  if v_bal is null then
    return null;
  end if;
  if coalesce(p_proven, false) and p_session is not null then
    v_pay := least((app_private.chomp_pandesal_cfg()->>'per_level')::integer, app_private.chomp_room(p_user, v_day));
    if v_pay > 0 then
      insert into public.chomp_pandesal (session_id, level, user_id, play_day, amount, created_at)
      values (p_session, p_level, p_user, v_day, app_private.pe_units(v_pay), p_now)
      on conflict (session_id, level) do nothing;
      if found then
        v_bal := app_private.pandesal_post(p_user, 'game_payout', app_private.pe_units(v_pay), 'chomp_session', p_session,
                                           'chomp level ' || p_level, p_now);
      else
        v_pay := 0;
      end if;
    end if;
  end if;
  return jsonb_build_object('earned', greatest(v_pay, 0), 'left_today', app_private.chomp_room(p_user, v_day),
                            'to_spend', floor(v_bal / 1000000.0));
end;
$function$;

-- ── chomp_level_reward: the live body is renamed (not copied) and wrapped ──────────────────────────────
do $wrap$
begin
  if pg_get_functiondef('public.chomp_level_reward(integer, uuid)'::regprocedure) not like '%chomp_level_reward_base%' then
    drop function if exists app_private.chomp_level_reward_base(integer, uuid);
    alter function public.chomp_level_reward(integer, uuid) rename to chomp_level_reward_base;
    alter function public.chomp_level_reward_base(integer, uuid) set schema app_private;
  end if;
end
$wrap$;
revoke all on function app_private.chomp_level_reward_base(integer, uuid) from public, anon, authenticated;

create or replace function public.chomp_level_reward(p_level integer, p_session uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_before integer;
   v_after integer;
   v_r jsonb;
   v_p jsonb;
begin
   -- The base's own per-person lock, taken first (the base takes it again: same holder), so the level read here
   -- and the base's move of it cannot be split by a second call for the same level.
   if v_uid is not null and p_session is not null then
      perform pg_advisory_xact_lock(hashtextextended('chomp_bonus:' || v_uid::text, 0));
      select s.last_level into v_before from public.chomp_sessions s where s.id = p_session and s.user_id = v_uid;
   end if;
   v_r := app_private.chomp_level_reward_base(p_level, p_session);
   if v_uid is null or v_r ? 'reason' or not app_private.pe_on('games', v_uid) or not app_private.pandesal_ok(v_uid) then
      return v_r;                       -- games off / not eligible / Indonesia: today's answer, as is
   end if;
   -- Proven = the base moved this session from the level before to this one.
   if v_before is not null and p_level = v_before + 1 then
      select s.last_level into v_after from public.chomp_sessions s where s.id = p_session and s.user_id = v_uid;
   end if;
   begin
      v_p := app_private.chomp_pandesal_at(v_uid, p_session, p_level, v_after is not distinct from p_level and v_after is not null, now());
   exception when others then
      raise warning 'chomp_pandesal: %', sqlerrm;   -- never undoes the level or the lucky try
      v_p := null;
   end;
   return case when v_p is null then v_r else v_r || jsonb_build_object('pandesal', v_p) end;
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.chomp_pandesal_cfg() from public, anon, authenticated;
revoke all on function app_private.chomp_pandesal_day(uuid, date) from public, anon, authenticated;
revoke all on function app_private.game_net_today(uuid, date) from public, anon, authenticated;
revoke all on function app_private.chomp_room(uuid, date) from public, anon, authenticated;
revoke all on function app_private.chomp_pandesal_at(uuid, uuid, integer, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.chomp_level_reward(integer, uuid) from public, anon;
grant execute on function public.chomp_level_reward(integer, uuid) to authenticated;

notify pgrst, 'reload schema';

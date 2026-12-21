-- Pandesal economy, part 3 of 4: the four fiesta games (Bamboo Munch, Big Bite, Tug of War, Bangka Race).
-- Spec 6r, 6m, 0 addendum. APPLY ORDER: after 20261130150500_pandesal_economy_ledger.sql. Safe to run again.
--
-- POINTS ONLY. A play is entered with Pandesal "to spend" and pays Pandesal "to spend". Nothing is entered
-- with money, nothing pays money, and "Pandesal earned" (the reputation score) never moves.
-- Switch: telegram_bot_settings 'games' (off | test | on, default off) AND 'pandesal_spend'.
--
-- THE RULES (numbers: pandesal_economy.games; defaults in app_private.pe_defaults, from the prototype)
--   * game_start: at most plays_per_day (3) plays a Manila day over all four games; takes the entry (3) from
--     "to spend", refused when they have less (never more than they have). Rate limit: starts_per_minute (4).
--     The server fixes the three rivals' scores for this play and a seed for pacing their animation.
--   * Rivals: three characters (pio slow, kiko keeps up, tala very quick). At launch from the settings
--     ranges; kiko is centred a little above the caller's own rolling median (last 10 plays of that game,
--     + kiko.ahead: half its spread), inside the settings' min / max: to beat her you must beat your usual. Once real_after_plays (50) checked plays of that game exist in the last 7 days:
--     pio = the 25th percentile of real scores, tala = the 75th, kiko = the caller's median + ahead (the
--     60th percentile when they have no history), always strictly between the other two. (Fix round: only
--     scores at or under the game's human_max count, each person once a day with their best, and each play
--     moves the three by up to real_jitter_pct (6%) from its server-only seed.)
--   * game_finish, checked on the server (every answer says "entry_refunded": true | false):
--       one finish per play (a second one answers 'replayed', nothing changes);
--       not before the race could have ended (min_s after the start: 'early'; Big Bite has no minimum, it
--       ends by itself when three pieces land) and not after secs + grace_s (90: a hidden tab pauses the
--       client) ('late');
--       the score is at most cap_rate x seconds played (never more than the game's length) + burst
--       ('impossible');
--       the optional trace = COUNTED inputs per second, whole numbers >= 0, at most secs + 2 of them, none
--       above cap_rate + burst, adding up to the score. Big Bite sends {"swallowed": [...], "landed": [...]}
--       instead: swallowed per second (same limits; the score may be LOWER than their sum, never higher:
--       chili penalties are the client's and can only take away; the server adds none in v1) and landed per
--       second (at most max_landed, 3, in all). Anything else is 'bad_trace'.
--       An optional full input log (p_log) is stored for measurement only when it is under 16 kB; it is
--       never checked and never changes the result.
--     What a refusal costs: 'early', 'late' and 'bad_trace' give the entry BACK (the borrower may well have
--     been honest; the play is used). 'impossible' keeps the entry, pays nothing and flags the play for the
--     team (game_plays.flagged). 'replayed' changes nothing.
--   * game_abandon / a play never finished: the entry comes back, once. The first free_returns_per_day (2)
--     such plays of a Manila day use up NO daily play; further ones still get the entry back but use the
--     play (otherwise leaving every race that goes badly would be a free retry). A play left open past its
--     window is closed the same way by a sweep on the next game_start or my_pandesal (app_private.game_sweep).
--     The next start of the same game that day after any play that was not finished (returned, late, early,
--     bad trace, impossible, or still open) meets the SAME rivals (same seed): never a way to draw easier ones.
--   * The client never gets the rivals' final scores before the finish. game_start sends, per rival, a PACE
--     (counted actions per second) to animate with, and a seed for jitter; the totals are fixed and stored
--     at the start (from a server-only seed) and first leave the server in game_finish. A rival's pace is
--     her total / seconds, moved by a hidden last-stretch factor of up to sprint_pct (8%) either way, so a
--     client that animates pace x seconds ends within 8% of the server's total and the result screen then
--     shows the server's numbers. (sprint_pct 0 = the animation ends within 1 of the total, and the totals
--     can be worked out from the pace.)
--   * Net Pandesal from games is capped per Manila day (daily_net_cap, 10): a payout is cut so that the
--     day's payouts minus entries never pass it; once the day is at the cap a play still works, costs no
--     entry and pays 0 ("daily_full": true in both answers).
--   * Payout by place among the four (ties go to the player): pay 5 / 4 / 3 / 3 with an entry of 3: last place gets the
--     entry back, nobody loses Pandesal by finishing a race; a score of 0 pays 0. The first 1st place of a
--     Manila day adds first_premium (0 by default), once a day.
--   * "Faster than N of 10 players today": only from real scores, when at least faster_min_players (10)
--     OTHER people finished that game today; otherwise null and the app shows nothing.
--   * The board shows the three characters of the caller's latest FINISHED play today and "You"; before the
--     first finish of the day no character at all (never an open play's rivals). Never another borrower.
--   * The day's net cap counts a play on the Manila day it STARTED on.
--   * p_log is kept only in the games' own shape (app_private.pandesal_log_clean); a trace only when valid.
-- Every start and finish is a row in public.game_plays (score, place, seconds, device hint, trace, why a
-- finish was refused): spec 6m.
-- ROLLBACK: switch 'games' off. The table can stay.

create table if not exists public.game_plays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  game text not null check (game in ('bamboo', 'bite', 'tug', 'bangka')),
  play_day date not null,
  started_at timestamptz not null default now(),
  seed integer not null,
  duration_s integer not null,
  entry bigint not null default 0,
  rivals jsonb not null,
  rivals_source text not null default 'settings',
  device text,
  status text not null default 'open' check (status in ('open', 'done', 'rejected', 'abandoned', 'expired')),
  entry_refunded boolean not null default false,
  daily_full boolean not null default false,
  uses_play boolean not null default true,
  flagged boolean not null default false,
  input_log jsonb,
  finished_at timestamptz,
  elapsed_ms integer,
  score integer,
  trace jsonb,
  reject_reason text,
  place integer,
  payout bigint not null default 0,
  premium bigint not null default 0
);
create index if not exists game_plays_user_day_idx on public.game_plays (user_id, play_day);
create index if not exists game_plays_user_started_idx on public.game_plays (user_id, started_at);
create index if not exists game_plays_game_done_idx on public.game_plays (game, finished_at) where status = 'done';
alter table public.game_plays enable row level security;
revoke all on public.game_plays from public, anon, authenticated;

-- 0 <= x < 1 from a seed and a label (the same seed always gives the same rivals).
create or replace function app_private.pe_rand(p_seed integer, p_salt text)
returns numeric language sql immutable set search_path to '' as $function$
  select (((hashtextextended(p_seed::text || ':' || p_salt, 0) % 1000000) + 1000000) % 1000000) / 1000000.0;
$function$;

-- (app_private.pandesal_ok, who may play, feed and peel, is defined in part 1.)

-- The full input log of a finish (p_log), kept only when it has the shape the games send (review M4): an
-- object with only the keys v, dt, game, n, cut, tap_mode, e; short scalars; e = at most 3000 pairs
-- [whole number, short input code]; under 16 kB. Anything else (free text, other keys) is dropped
-- whole: null. It is never checked against the score and never changes the result.
create or replace function app_private.pandesal_log_clean(p_log jsonb)
returns jsonb language plpgsql immutable set search_path to '' as $function$
begin
  if p_log is null or jsonb_typeof(p_log) <> 'object' or pg_column_size(p_log) >= 16000
     or exists (select 1 from jsonb_each(p_log) x where x.key not in ('v', 'dt', 'game', 'n', 'cut', 'tap_mode', 'e')
                  or (x.key in ('v', 'dt', 'n') and jsonb_typeof(x.value) <> 'number')
                  or (x.key in ('cut', 'tap_mode') and jsonb_typeof(x.value) <> 'boolean')
                  or (x.key = 'game' and (jsonb_typeof(x.value) <> 'string' or (x.value #>> '{}') !~ '^[a-z0-9_]{1,20}$'))
                  or (x.key = 'e' and jsonb_typeof(x.value) <> 'array')) then
    return null;
  end if;
  if p_log ? 'e' and (jsonb_array_length(p_log->'e') > 3000 or exists (
       select 1 from jsonb_array_elements(p_log->'e') e
       where jsonb_typeof(e) <> 'array' or jsonb_array_length(e) <> 2 or jsonb_typeof(e->0) <> 'number'
          or jsonb_typeof(e->1) <> 'string' or (e->>1) !~ '^[A-Za-z0-9.!_-]{1,12}$')) then
    return null;
  end if;
  return p_log;
end;
$function$;

-- One game's numbers, clamped: {"secs", "cap_rate", "burst", "min_s", "pio": [a, b], "kiko": {...}, "tala": [a, b]}.
create or replace function app_private.game_cfg(p_game text)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  d jsonb := app_private.pe_defaults()->'games'->p_game;
  g jsonb := app_private.pe_cfg()->'games'->p_game;
  v_secs integer;
begin
  if d is null then
    return null;
  end if;
  if jsonb_typeof(g) is distinct from 'object' then
    g := d;
  end if;
  v_secs := app_private.pe_int(g->>'secs', (d->>'secs')::integer, 3, 120);
  return jsonb_build_object(
    'secs', v_secs,
    'cap_rate', app_private.pe_int(g->>'cap_rate', (d->>'cap_rate')::integer, 1, 30),
    'burst', app_private.pe_int(g->>'burst', (d->>'burst')::integer, 0, 20),
    'min_s', least(app_private.pe_int(g->>'min_s', (d->>'min_s')::integer, 0, 120), v_secs),
    'max_landed', app_private.pe_int(g->>'max_landed', coalesce((d->>'max_landed')::integer, 0), 0, 100),
    'human_max', app_private.pe_int(g->>'human_max', (d->>'human_max')::integer, 1, 100000),
    'pio', case when jsonb_typeof(g->'pio') = 'array' then g->'pio' else d->'pio' end,
    'kiko', case when jsonb_typeof(g->'kiko') = 'object' then g->'kiko' else d->'kiko' end,
    'tala', case when jsonb_typeof(g->'tala') = 'array' then g->'tala' else d->'tala' end);
end;
$function$;

-- The numbers shared by the four games, clamped.
create or replace function app_private.games_cfg()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'plays_per_day', app_private.pe_int(c->>'plays_per_day', 3, 0, 20),
    'entry', app_private.pe_int(c->>'entry', 3, 0, 100),
    'pay', jsonb_build_array(
      app_private.pe_int(c->'pay'->>0, 5, 0, 100), app_private.pe_int(c->'pay'->>1, 4, 0, 100),
      app_private.pe_int(c->'pay'->>2, 3, 0, 100), app_private.pe_int(c->'pay'->>3, 3, 0, 100)),
    'first_premium', app_private.pe_int(c->>'first_premium', 0, 0, 100),
    'daily_net_cap', app_private.pe_int(c->>'daily_net_cap', 10, 0, 100000),
    'sprint_pct', app_private.pe_int(c->>'sprint_pct', 8, 0, 30),
    'grace_s', app_private.pe_int(c->>'grace_s', 90, 5, 600),
    'free_returns_per_day', app_private.pe_int(c->>'free_returns_per_day', 2, 0, 20),
    'starts_per_minute', app_private.pe_int(c->>'starts_per_minute', 4, 1, 60),
    'real_after_plays', app_private.pe_int(c->>'real_after_plays', 50, 10, 100000),
    'faster_min_players', app_private.pe_int(c->>'faster_min_players', 10, 5, 100000),
    'real_pct_hi', app_private.pe_int(c->>'real_pct_hi', 75, 51, 95),
    'real_jitter_pct', app_private.pe_int(c->>'real_jitter_pct', 6, 0, 30))
  from (select app_private.pe_cfg()->'games' as c) x;
$function$;

-- The caller's rolling median for one game (their last 10 checked plays), or null.
create or replace function app_private.game_my_median(p_user uuid, p_game text, p_now timestamptz)
returns numeric language sql stable security definer set search_path to '' as $function$
  select percentile_disc(0.5) within group (order by x.score)
  from (select p.score from public.game_plays p
        where p.user_id = p_user and p.game = p_game and p.status = 'done' and p.finished_at <= p_now
        order by p.finished_at desc limit 10) x;
$function$;

-- The three rivals of one play: {"source": "settings" | "real", "rivals": [{"id", "score"} x 3]}.
create or replace function app_private.game_rivals_at(p_user uuid, p_game text, p_now timestamptz, p_seed integer)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  g jsonb := app_private.game_cfg(p_game);
  c jsonb := app_private.games_cfg();
  v_n integer;
  v_p25 numeric;
  v_p60 numeric;
  v_p90 numeric;
  v_mine numeric := app_private.game_my_median(p_user, p_game, p_now);
  v_pio integer;
  v_kiko integer;
  v_tala integer;
  v_lo numeric;
  v_hi numeric;
  v_source text := 'settings';
begin
  -- Real scores, hardened against scripts (review SHOULD 4): a score above the game's human_max never counts,
  -- each person counts with ONE score a day (their best that day), and the quick rival is the 75th
  -- percentile (real_pct_hi), not the 90th. Each play then moves the three a little (real_jitter_pct, from the
  -- play's own server-only seed), so no screen shows the next play's rivals in advance (review M3).
  select count(*), percentile_disc(0.25) within group (order by x.score), percentile_disc(0.60) within group (order by x.score),
         percentile_disc((c->>'real_pct_hi')::numeric / 100.0) within group (order by x.score)
  into v_n, v_p25, v_p60, v_p90
  from (select max(p.score) as score from public.game_plays p
        where p.game = p_game and p.status = 'done' and p.score > 0 and p.score <= (g->>'human_max')::integer
          and p.finished_at > p_now - interval '7 days' and p.finished_at <= p_now
        group by p.user_id, p.play_day) x;
  if v_n >= (c->>'real_after_plays')::integer and v_p90 >= v_p25 + 2 then
    v_source := 'real';
    v_lo := (c->>'real_jitter_pct')::numeric / 100.0;
    v_pio := greatest(round(v_p25 * (1 + (app_private.pe_rand(p_seed, 'real:pio') * 2 - 1) * v_lo)), 1);
    v_tala := greatest(round(v_p90 * (1 + (app_private.pe_rand(p_seed, 'real:tala') * 2 - 1) * v_lo)), v_pio + 2);
    v_kiko := round(coalesce(least(v_mine, (g->>'human_max')::numeric) + app_private.pe_int(g->'kiko'->>'ahead', 0, 0, 1000), v_p60)
                    + (app_private.pe_rand(p_seed, 'real:kiko') * 2 - 1) * app_private.pe_int(g->'kiko'->>'spread', 0, 0, 1000));
  else
    v_lo := app_private.pe_int(g->'pio'->>0, 1, 1, 100000);
    v_hi := greatest(app_private.pe_int(g->'pio'->>1, 1, 1, 100000), v_lo);
    v_pio := floor(v_lo + app_private.pe_rand(p_seed, 'pio') * (v_hi - v_lo + 1));
    v_lo := app_private.pe_int(g->'tala'->>0, 1, 1, 100000);
    v_hi := greatest(app_private.pe_int(g->'tala'->>1, 1, 1, 100000), v_lo);
    v_tala := greatest(floor(v_lo + app_private.pe_rand(p_seed, 'tala') * (v_hi - v_lo + 1)), v_pio + 2);
    v_lo := app_private.pe_int(g->'kiko'->>'spread', 0, 0, 1000);
    v_kiko := round(coalesce(v_mine + app_private.pe_int(g->'kiko'->>'ahead', 0, 0, 1000), app_private.pe_int(g->'kiko'->>'def', v_pio + 1, 1, 100000))
                    + (app_private.pe_rand(p_seed, 'kiko') * 2 - 1) * v_lo);
    v_kiko := least(greatest(v_kiko, app_private.pe_int(g->'kiko'->>'min', v_pio + 1, 1, 100000)),
                    app_private.pe_int(g->'kiko'->>'max', v_tala - 1, 1, 100000));
  end if;
  v_kiko := least(greatest(v_kiko, v_pio + 1), v_tala - 1);     -- always strictly between the other two
  return jsonb_build_object('source', v_source, 'rivals', jsonb_build_array(
    jsonb_build_object('id', 'pio', 'score', v_pio), jsonb_build_object('id', 'kiko', 'score', v_kiko),
    jsonb_build_object('id', 'tala', 'score', v_tala)));
end;
$function$;

create or replace function app_private.game_plays_left(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select greatest((app_private.games_cfg()->>'plays_per_day')::integer
    - (select count(*)::integer from public.game_plays p
       where p.user_id = p_user and p.play_day = (p_now at time zone 'Asia/Manila')::date and p.uses_play), 0);
$function$;

-- One Manila play day's net from games in whole Pandesal: payouts minus the entries that were not given back.
-- A play belongs to the day it STARTED on (review SHOULD 6: a finish after midnight is booked to that day).
create or replace function app_private.game_net_today(p_user uuid, p_day date)
returns integer language sql stable security definer set search_path to '' as $function$
  select coalesce(floor(sum(p.payout + p.premium - case when p.entry_refunded then 0 else p.entry end) / 1000000.0), 0)::integer
  from public.game_plays p where p.user_id = p_user and p.play_day = p_day;
$function$;
create or replace function app_private.game_net_today(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select app_private.game_net_today(p_user, (p_now at time zone 'Asia/Manila')::date);
$function$;

-- What the client animates a play's rivals with: [{"id", "pace"}], pace = counted actions per second. Never
-- the totals (see the header).
create or replace function app_private.game_rival_paces(p_rivals jsonb, p_seed integer, p_secs integer)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', r->>'id', 'pace',
      round((r->>'score')::numeric / greatest(p_secs, 1)
            * (1 - (app_private.pe_rand(p_seed, 'sprint:' || (r->>'id')) * 2 - 1) * (app_private.games_cfg()->>'sprint_pct')::numeric / 100.0), 2)) order by ord), '[]'::jsonb)
  from jsonb_array_elements(p_rivals) with ordinality x(r, ord);
$function$;

-- Gives a play's entry back, once, and closes it. p_free: may it also give the daily play back (an
-- abandoned or timed-out play; only the first free_returns_per_day of the day do). The caller holds the
-- borrower's row lock. Returns the balance.
create or replace function app_private.game_return(p_play uuid, p_status text, p_reason text, p_free boolean, p_now timestamptz)
returns bigint language plpgsql security definer set search_path to '' as $function$
declare
  p public.game_plays%rowtype;
  v_free boolean := false;
  v_bal bigint;
begin
  select * into p from public.game_plays x where x.id = p_play for update;
  if not found then
    return null;
  end if;
  if coalesce(p_free, false) then
    v_free := (select count(*) from public.game_plays x where x.user_id = p.user_id and x.play_day = p.play_day and not x.uses_play)
              < (app_private.games_cfg()->>'free_returns_per_day')::integer;
  end if;
  update public.game_plays set status = p_status, finished_at = coalesce(finished_at, p_now), reject_reason = coalesce(reject_reason, p_reason),
    entry_refunded = true, uses_play = uses_play and not v_free,
    elapsed_ms = coalesce(elapsed_ms, least(round(extract(epoch from (p_now - started_at)) * 1000), 2000000000)::integer)
  where id = p.id;
  if not p.entry_refunded and p.entry > 0 then
    v_bal := app_private.pandesal_post(p.user_id, 'game_refund', p.entry, 'game_play', p.id, p_reason, p_now);
  else
    select w.balance into v_bal from public.pandesal_wallets w where w.user_id = p.user_id;
  end if;
  return v_bal;
end;
$function$;

-- Closes every play of theirs left open past its window (entry back). The caller holds the row lock or
-- this takes it. Returns how many.
create or replace function app_private.game_sweep(p_user uuid, p_now timestamptz)
returns integer language plpgsql security definer set search_path to '' as $function$
declare
  v_grace integer := (app_private.games_cfg()->>'grace_s')::integer;
  r record;
  n integer := 0;
begin
  if not exists (select 1 from public.game_plays x where x.user_id = p_user and x.status = 'open'
                 and p_now > x.started_at + make_interval(secs => x.duration_s + v_grace)) then
    return 0;
  end if;
  perform app_private.pandesal_sync(p_user, p_now);
  for r in select x.id from public.game_plays x where x.user_id = p_user and x.status = 'open'
             and p_now > x.started_at + make_interval(secs => x.duration_s + v_grace) order by x.started_at loop
    perform app_private.game_return(r.id, 'expired', 'never_finished', true, p_now);
    n := n + 1;
  end loop;
  return n;
end;
$function$;

-- For the stalls, before the first start: {"entry", "plays_per_day", "plays_left", "pay", "first_premium", "daily_full"}.
create or replace function app_private.games_view_at(p_user uuid, p_now timestamptz)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('entry', (c->>'entry')::integer, 'plays_per_day', (c->>'plays_per_day')::integer,
    'plays_left', app_private.game_plays_left(p_user, p_now), 'pay', c->'pay', 'first_premium', (c->>'first_premium')::integer,
    'daily_full', app_private.game_net_today(p_user, p_now) >= (c->>'daily_net_cap')::integer)
  from (select app_private.games_cfg() as c) x;
$function$;

-- "Faster than N of 10 players today" (1..9), from the best score of every OTHER person who finished this
-- game today. Null unless enough of them did.
create or replace function app_private.game_faster_than(p_user uuid, p_game text, p_score integer, p_now timestamptz)
returns integer language plpgsql stable security definer set search_path to '' as $function$
declare
  v_n integer;
  v_below integer;
  v integer;
begin
  if p_score is null or p_score <= 0 then
    return null;
  end if;
  select count(*), count(*) filter (where b.best < p_score) into v_n, v_below
  from (select p.user_id, max(p.score) as best from public.game_plays p
        where p.game = p_game and p.status = 'done' and p.user_id <> p_user and p.play_day = (p_now at time zone 'Asia/Manila')::date
        group by p.user_id) b;
  if v_n < (app_private.games_cfg()->>'faster_min_players')::integer then
    return null;
  end if;
  v := least(floor(10.0 * v_below / v_n)::integer, 9);
  return case when v >= 1 then v end;
end;
$function$;

create or replace function app_private.game_start_at(p_user uuid, p_game text, p_device text, p_now timestamptz, p_seed integer default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb;
  g jsonb;
  v_bal bigint;
  v_entry integer;
  v_seed integer := coalesce(p_seed, floor(app_private.random_unit() * 2147483647)::integer);
  v_riv jsonb;
  v_last_seed integer;
  v_last_status text;
  v_full boolean;
  v_id uuid;
  v_day date := (p_now at time zone 'Asia/Manila')::date;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  g := app_private.game_cfg(p_game);
  if g is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_game');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  c := app_private.games_cfg();
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- the borrower's row lock: one start at a time
  if app_private.game_sweep(p_user, p_now) > 0 then
    select w.balance into v_bal from public.pandesal_wallets w where w.user_id = p_user;
  end if;
  if (select count(*) from public.game_plays p where p.user_id = p_user and p.started_at > p_now - interval '1 minute' and p.started_at <= p_now)
     >= (c->>'starts_per_minute')::integer then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if app_private.game_plays_left(p_user, p_now) <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'daily_cap');
  end if;
  v_entry := (c->>'entry')::integer;
  -- At the day's cap: the play is free and pays nothing.
  v_full := app_private.game_net_today(p_user, p_now) >= (c->>'daily_net_cap')::integer;
  if v_full then
    v_entry := 0;
  end if;
  if v_bal < app_private.pe_units(v_entry) then
    return jsonb_build_object('ok', false, 'reason', 'short', 'need', v_entry - floor(v_bal / 1000000.0));
  end if;
  -- Unless the latest play of this game today was FINISHED, the next start meets the same rivals (same seed):
  -- after an abandoned, timed-out, late, early, bad-trace or impossible play, and while one is still open.
  -- Leaving or spoiling a race is never a way to draw easier rivals (review SHOULD 1).
  select x.seed, jsonb_build_object('rivals', x.rivals, 'source', x.rivals_source), x.status into v_last_seed, v_riv, v_last_status
  from public.game_plays x where x.user_id = p_user and x.game = p_game and x.play_day = v_day
  order by x.started_at desc, x.id desc limit 1;
  if v_riv is not null and v_last_status <> 'done' then
    v_seed := v_last_seed;
  else
    v_riv := app_private.game_rivals_at(p_user, p_game, p_now, v_seed);
  end if;
  insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, entry, rivals, rivals_source, device, daily_full)
  values (p_user, p_game, v_day, p_now, v_seed, (g->>'secs')::integer, app_private.pe_units(v_entry), v_riv->'rivals', v_riv->>'source',
          nullif(left(btrim(coalesce(p_device, '')), 40), ''), v_full)
  returning id into v_id;
  if v_entry > 0 then
    v_bal := app_private.pandesal_post(p_user, 'game_entry', -app_private.pe_units(v_entry), 'game_play', v_id, p_game, p_now);
  end if;
  -- (the seed sent is for the animation only; the rivals' totals come from the stored, server-only one)
  return jsonb_build_object('ok', true, 'session', v_id, 'game', p_game,
    'seed', floor(app_private.pe_rand(v_seed, 'anim') * 2147483647)::integer, 'duration_s', (g->>'secs')::integer,
    'entry', v_entry, 'window_s', (g->>'secs')::integer + (c->>'grace_s')::integer,
    'rivals', app_private.game_rival_paces(v_riv->'rivals', v_seed, (g->>'secs')::integer), 'pay', c->'pay', 'daily_full', v_full,
    'plays_left', app_private.game_plays_left(p_user, p_now), 'to_spend', floor(v_bal / 1000000.0));
end;
$function$;

create or replace function app_private.game_finish_at(p_user uuid, p_session uuid, p_score integer, p_trace jsonb, p_now timestamptz, p_log jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb;
  g jsonb;
  p public.game_plays%rowtype;
  v_bal bigint;
  v_secs numeric;
  v_why text;
  v_counts jsonb;
  v_landed jsonb;
  v_place integer;
  v_pay integer := 0;
  v_prem integer := 0;
  v_best integer;
  v_prev integer;
  v_log jsonb := app_private.pandesal_log_clean(p_log);
  v_bad_trace boolean := false;
  v_room integer;
  v_capped boolean := false;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off', 'entry_refunded', false);
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- the borrower's row lock
  select * into p from public.game_plays x where x.id = p_session and x.user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found', 'entry_refunded', false);
  end if;
  if p.status = 'expired' then
    return jsonb_build_object('ok', false, 'reason', 'late', 'entry_refunded', p.entry_refunded);
  end if;
  if p.status <> 'open' then
    return jsonb_build_object('ok', false, 'reason', 'replayed', 'entry_refunded', p.entry_refunded);
  end if;
  c := app_private.games_cfg();
  g := app_private.game_cfg(p.game);
  v_secs := extract(epoch from (p_now - p.started_at));
  -- The trace: an array of counts, or (Big Bite) {"swallowed": [...], "landed": [...]}.
  if p_trace is not null then
    v_counts := case when jsonb_typeof(p_trace) = 'array' then p_trace when jsonb_typeof(p_trace) = 'object' then p_trace->'swallowed' end;
    v_landed := case when jsonb_typeof(p_trace) = 'object' then p_trace->'landed' end;
  end if;
  v_bad_trace := p_trace is not null and (
        jsonb_typeof(v_counts) is distinct from 'array' or jsonb_array_length(v_counts) > p.duration_s + 2
        or (jsonb_typeof(p_trace) = 'object') <> (p.game = 'bite')
        or (jsonb_typeof(p_trace) = 'object' and exists (select 1 from jsonb_object_keys(p_trace) k where k not in ('swallowed', 'landed')))
        or exists (select 1 from jsonb_array_elements(v_counts) e where jsonb_typeof(e) <> 'number' or (e #>> '{}') !~ '^[0-9]{1,6}$'
                   or (e #>> '{}')::numeric > (g->>'cap_rate')::numeric + (g->>'burst')::integer)
        or (p.game <> 'bite' and (select coalesce(sum((e #>> '{}')::numeric), 0) from jsonb_array_elements(v_counts) e where (e #>> '{}') ~ '^[0-9]{1,6}$') <> p_score)
        or (p.game = 'bite' and (
              (select coalesce(sum((e #>> '{}')::numeric), 0) from jsonb_array_elements(v_counts) e where (e #>> '{}') ~ '^[0-9]{1,6}$') < p_score
              or jsonb_typeof(v_landed) is distinct from 'array' or jsonb_array_length(v_landed) > p.duration_s + 2
              or exists (select 1 from jsonb_array_elements(v_landed) e where jsonb_typeof(e) <> 'number' or (e #>> '{}') !~ '^[0-9]{1,6}$')
              or (select coalesce(sum((e #>> '{}')::numeric), 0) from jsonb_array_elements(v_landed) e where (e #>> '{}') ~ '^[0-9]{1,6}$') > (g->>'max_landed')::integer)));
  v_why := case
    when v_secs > p.duration_s + (c->>'grace_s')::integer then 'late'
    when v_secs < (g->>'min_s')::numeric - 0.5 then 'early'
    when p_score is null or p_score < 0
      or p_score > floor((g->>'cap_rate')::numeric * least(greatest(v_secs, 0), p.duration_s)) + (g->>'burst')::integer then 'impossible'
    when v_bad_trace then 'bad_trace'
  end;
  if v_why is not null then
    update public.game_plays set status = 'rejected', finished_at = p_now, elapsed_ms = least(round(v_secs * 1000), 2000000000)::integer,
      score = case when p_score between -1000000 and 1000000 then p_score end,
      -- (a trace is stored only when it has the right shape: never anything else the client sends)
      trace = case when not v_bad_trace and pg_column_size(p_trace) < 4000 then p_trace end, input_log = v_log, reject_reason = v_why,
      flagged = (v_why = 'impossible')
    where id = p.id;
    if v_why = 'impossible' then
      return jsonb_build_object('ok', false, 'reason', v_why, 'entry_refunded', false);
    end if;
    -- early / late / bad_trace: the entry comes back. A late finish is a play that timed out (it may give
    -- the daily play back too); the other two use the play.
    perform app_private.game_return(p.id, 'rejected', v_why, v_why = 'late', p_now);
    return jsonb_build_object('ok', false, 'reason', v_why, 'entry_refunded', true);
  end if;

  select 1 + count(*) into v_place from jsonb_array_elements(p.rivals) r where (r->>'score')::integer > p_score;
  if p_score > 0 then
    v_pay := coalesce((c->'pay'->>(v_place - 1))::integer, 0);
    -- The first 1st place of the day, once.
    if v_place = 1 and not exists (select 1 from public.game_plays x where x.user_id = p_user and x.play_day = p.play_day
                                     and x.status = 'done' and x.place = 1 and x.score > 0) then
      v_prem := (c->>'first_premium')::integer;
    end if;
  else
    v_place := 4;
  end if;
  -- The day's cap on net Pandesal from games: nothing on a play that started at the cap; otherwise the
  -- payout is cut to what is left of the day (this play's entry is already counted).
  if p.daily_full then
    v_pay := 0; v_prem := 0; v_capped := true;
  else
    v_room := greatest((c->>'daily_net_cap')::integer - app_private.game_net_today(p_user, p.play_day), 0);
    if v_pay + v_prem > v_room then
      v_capped := true;
      v_pay := least(v_pay, v_room);
      v_prem := least(v_prem, v_room - v_pay);
    end if;
  end if;
  select max(x.score) into v_prev from public.game_plays x where x.user_id = p_user and x.game = p.game and x.status = 'done';
  update public.game_plays set status = 'done', finished_at = p_now, elapsed_ms = round(v_secs * 1000)::integer, score = p_score,
    trace = case when pg_column_size(p_trace) < 4000 then p_trace end, input_log = v_log, place = v_place,
    payout = app_private.pe_units(v_pay), premium = app_private.pe_units(v_prem)
  where id = p.id;
  if v_pay + v_prem > 0 then
    v_bal := app_private.pandesal_post(p_user, 'game_payout', app_private.pe_units(v_pay + v_prem), 'game_play', p.id, p.game, p_now);
  end if;
  v_best := greatest(coalesce(v_prev, 0), p_score);
  return jsonb_build_object('ok', true, 'place', v_place, 'score', p_score, 'rivals', p.rivals, 'payout', v_pay, 'premium', v_prem,
    'to_spend', floor(v_bal / 1000000.0), 'best', v_best, 'new_best', p_score > coalesce(v_prev, 0),
    'faster_than', app_private.game_faster_than(p_user, p.game, p_score, p_now),
    'plays_left', app_private.game_plays_left(p_user, p_now), 'entry_refunded', false, 'daily_full', v_capped);
end;
$function$;

-- "I left the race": the entry comes back, once. Safe to call twice.
create or replace function app_private.game_abandon_at(p_user uuid, p_session uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  p public.game_plays%rowtype;
  v_bal bigint;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off', 'entry_refunded', false);
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- the borrower's row lock
  select * into p from public.game_plays x where x.id = p_session and x.user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found', 'entry_refunded', false);
  end if;
  if p.status = 'open' then
    v_bal := app_private.game_return(p.id, 'abandoned', 'abandoned', true, p_now);
  elsif p.status not in ('abandoned', 'expired') then
    return jsonb_build_object('ok', false, 'reason', 'replayed', 'entry_refunded', p.entry_refunded);
  end if;
  return jsonb_build_object('ok', true, 'already', p.status <> 'open', 'entry_refunded', true,
    'to_spend', floor(v_bal / 1000000.0), 'plays_left', app_private.game_plays_left(p_user, p_now));
end;
$function$;

create or replace function app_private.game_board_at(p_user uuid, p_game text, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_riv jsonb;
  v_today integer;
  v_rows jsonb;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if app_private.game_cfg(p_game) is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_game');
  end if;
  -- The characters as in the caller's latest FINISHED play today (review M3): never an open play's rivals,
  -- and none at all before their first finish of the day (rows then hold no character; "you" too is absent).
  select x.rivals into v_riv from public.game_plays x
  where x.user_id = p_user and x.game = p_game and x.play_day = v_day and x.status = 'done'
  order by x.finished_at desc, x.id desc limit 1;
  select max(x.score) into v_today from public.game_plays x
  where x.user_id = p_user and x.game = p_game and x.play_day = v_day and x.status = 'done';
  select coalesce(jsonb_agg(r.row order by (r.row->>'score')::integer desc, (r.row->>'id' = 'you') desc), '[]'::jsonb) into v_rows
  from (select e as row from jsonb_array_elements(coalesce(v_riv, '[]'::jsonb)) e
        union all
        select jsonb_build_object('id', 'you', 'score', v_today) where v_today is not null) r;
  return jsonb_build_object('ok', true, 'game', p_game, 'rows', v_rows,
    'your_best', (select max(x.score) from public.game_plays x where x.user_id = p_user and x.game = p_game and x.status = 'done'),
    'plays_left', app_private.game_plays_left(p_user, p_now),
    'faster_than', app_private.game_faster_than(p_user, p_game, v_today, p_now));
end;
$function$;

create or replace function public.game_start(p_game text, p_device text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.game_start_at(auth.uid(), p_game, p_device, now(), null);
end;
$function$;

drop function if exists public.game_finish(uuid, integer, jsonb);
create or replace function public.game_finish(p_session uuid, p_score integer, p_trace jsonb default null, p_log jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.game_finish_at(auth.uid(), p_session, p_score, p_trace, now(), p_log);
end;
$function$;

create or replace function public.game_abandon(p_session uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.game_abandon_at(auth.uid(), p_session, now());
end;
$function$;

create or replace function public.game_board(p_game text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.game_board_at(auth.uid(), p_game, now());
end;
$function$;

revoke all on function app_private.pe_rand(integer, text) from public, anon, authenticated;
revoke all on function app_private.game_cfg(text) from public, anon, authenticated;
revoke all on function app_private.games_cfg() from public, anon, authenticated;
revoke all on function app_private.game_my_median(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_rivals_at(uuid, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function app_private.game_plays_left(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_faster_than(uuid, text, integer, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_start_at(uuid, text, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function app_private.game_finish_at(uuid, uuid, integer, jsonb, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function app_private.game_abandon_at(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_return(uuid, text, text, boolean, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_sweep(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.games_view_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_net_today(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_net_today(uuid, date) from public, anon, authenticated;
revoke all on function app_private.pandesal_log_clean(jsonb) from public, anon, authenticated;
revoke all on function app_private.game_rival_paces(jsonb, integer, integer) from public, anon, authenticated;
revoke all on function app_private.game_board_at(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.game_start(text, text) from public, anon;
revoke all on function public.game_finish(uuid, integer, jsonb, jsonb) from public, anon;
revoke all on function public.game_abandon(uuid) from public, anon;
revoke all on function public.game_board(text) from public, anon;
grant execute on function public.game_start(text, text) to authenticated;
grant execute on function public.game_finish(uuid, integer, jsonb, jsonb) to authenticated;
grant execute on function public.game_abandon(uuid) to authenticated;
grant execute on function public.game_board(text) to authenticated;

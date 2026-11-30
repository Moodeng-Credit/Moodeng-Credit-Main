-- Pandesal economy, part 3 of 4: the four fiesta games (Bamboo Munch, Big Bite, Tug of War, Bangka Race).
-- Spec 6r, 6m, 0 addendum. APPLY ORDER: after 20261130150000_pandesal_economy_ledger.sql. Safe to run again.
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
--     pio = the 25th percentile of real scores, tala = the 90th, kiko = the caller's median + ahead (the
--     60th percentile when they have no history), always strictly between the other two.
--   * game_finish, checked on the server:
--       one finish per play (a second one answers 'replayed');
--       not before the race could have ended (min_s after the start: 'early') and not after secs + grace_s
--       (30) ('late');
--       the score is at most cap_rate x seconds played (never more than the game's length) + burst
--       ('impossible');
--       an optional tap trace (counts per second) must add up to the score, be no longer than secs + 2
--       and never exceed cap_rate + burst in a second ('bad_trace').
--     A refused finish closes the play: no payout, the entry stays spent.
--   * Payout by place among the four (ties go to the player): pay 8 / 5 / 3 / 1; a score of 0 pays 0. The
--     first 1st place of a Manila day adds first_premium (2), once a day.
--   * "Faster than N of 10 players today": only from real scores, when at least faster_min_players (10)
--     OTHER people finished that game today; otherwise null and the app shows nothing.
--   * The board shows the three characters and "You". Never another borrower.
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
  status text not null default 'open' check (status in ('open', 'done', 'rejected')),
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
create index if not exists game_plays_game_done_idx on public.game_plays (game, finished_at) where status = 'done';
alter table public.game_plays enable row level security;
revoke all on public.game_plays from public, anon, authenticated;

-- 0 <= x < 1 from a seed and a label (the same seed always gives the same rivals).
create or replace function app_private.pe_rand(p_seed integer, p_salt text)
returns numeric language sql immutable set search_path to '' as $function$
  select (((hashtextextended(p_seed::text || ':' || p_salt, 0) % 1000000) + 1000000) % 1000000) / 1000000.0;
$function$;

-- Who may play, feed and peel: an approved, active account that is not ghosted or blocked.
create or replace function app_private.pandesal_ok(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select exists (
    select 1 from public.users u
    where u.id = p_user and u.loan_access_status::text = 'approved'
      and coalesce(to_jsonb(u)->>'account_status', 'active') = 'active'
      and to_jsonb(u)->>'ghosted_at' is null and to_jsonb(u)->>'blocked_for_good_at' is null);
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
      app_private.pe_int(c->'pay'->>0, 8, 0, 100), app_private.pe_int(c->'pay'->>1, 5, 0, 100),
      app_private.pe_int(c->'pay'->>2, 3, 0, 100), app_private.pe_int(c->'pay'->>3, 1, 0, 100)),
    'first_premium', app_private.pe_int(c->>'first_premium', 2, 0, 100),
    'grace_s', app_private.pe_int(c->>'grace_s', 30, 5, 300),
    'starts_per_minute', app_private.pe_int(c->>'starts_per_minute', 4, 1, 60),
    'real_after_plays', app_private.pe_int(c->>'real_after_plays', 50, 10, 100000),
    'faster_min_players', app_private.pe_int(c->>'faster_min_players', 10, 5, 100000))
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
  select count(*), percentile_disc(0.25) within group (order by p.score), percentile_disc(0.60) within group (order by p.score),
         percentile_disc(0.90) within group (order by p.score)
  into v_n, v_p25, v_p60, v_p90
  from public.game_plays p
  where p.game = p_game and p.status = 'done' and p.score > 0 and p.finished_at > p_now - interval '7 days' and p.finished_at <= p_now;
  if v_n >= (c->>'real_after_plays')::integer and v_p90 >= v_p25 + 2 then
    v_source := 'real';
    v_pio := greatest(round(v_p25), 1);
    v_tala := greatest(round(v_p90), v_pio + 2);
    v_kiko := round(coalesce(v_mine + app_private.pe_int(g->'kiko'->>'ahead', 0, 0, 1000), v_p60));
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
    - (select count(*)::integer from public.game_plays p where p.user_id = p_user and p.play_day = (p_now at time zone 'Asia/Manila')::date), 0);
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
  if (select count(*) from public.game_plays p where p.user_id = p_user and p.started_at > p_now - interval '1 minute' and p.started_at <= p_now)
     >= (c->>'starts_per_minute')::integer then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if app_private.game_plays_left(p_user, p_now) <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'daily_cap');
  end if;
  v_entry := (c->>'entry')::integer;
  if v_bal < app_private.pe_units(v_entry) then
    return jsonb_build_object('ok', false, 'reason', 'short', 'need', v_entry - floor(v_bal / 1000000.0));
  end if;
  v_riv := app_private.game_rivals_at(p_user, p_game, p_now, v_seed);
  insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, entry, rivals, rivals_source, device)
  values (p_user, p_game, v_day, p_now, v_seed, (g->>'secs')::integer, app_private.pe_units(v_entry), v_riv->'rivals', v_riv->>'source',
          nullif(left(btrim(coalesce(p_device, '')), 40), ''))
  returning id into v_id;
  if v_entry > 0 then
    v_bal := app_private.pandesal_post(p_user, 'game_entry', -app_private.pe_units(v_entry), 'game_play', v_id, p_game, p_now);
  end if;
  return jsonb_build_object('ok', true, 'session', v_id, 'game', p_game, 'seed', v_seed, 'duration_s', (g->>'secs')::integer,
    'entry', v_entry, 'window_s', (g->>'secs')::integer + (c->>'grace_s')::integer, 'rivals', v_riv->'rivals', 'pay', c->'pay',
    'plays_left', app_private.game_plays_left(p_user, p_now), 'to_spend', floor(v_bal / 1000000.0));
end;
$function$;

create or replace function app_private.game_finish_at(p_user uuid, p_session uuid, p_score integer, p_trace jsonb, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb;
  g jsonb;
  p public.game_plays%rowtype;
  v_bal bigint;
  v_secs numeric;
  v_why text;
  v_place integer;
  v_pay integer := 0;
  v_prem integer := 0;
  v_best integer;
  v_prev integer;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- the borrower's row lock
  select * into p from public.game_plays x where x.id = p_session and x.user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p.status <> 'open' then
    return jsonb_build_object('ok', false, 'reason', 'replayed');
  end if;
  c := app_private.games_cfg();
  g := app_private.game_cfg(p.game);
  v_secs := extract(epoch from (p_now - p.started_at));
  v_why := case
    when v_secs > p.duration_s + (c->>'grace_s')::integer then 'late'
    when v_secs < (g->>'min_s')::numeric - 0.5 then 'early'
    when p_score is null or p_score < 0
      or p_score > floor((g->>'cap_rate')::numeric * least(greatest(v_secs, 0), p.duration_s)) + (g->>'burst')::integer then 'impossible'
    when p_trace is not null and (
        jsonb_typeof(p_trace) <> 'array' or jsonb_array_length(p_trace) > p.duration_s + 2
        or exists (select 1 from jsonb_array_elements(p_trace) e where jsonb_typeof(e) <> 'number')
        or (select coalesce(sum((e #>> '{}')::numeric), 0) from jsonb_array_elements(p_trace) e where jsonb_typeof(e) = 'number') <> p_score
        or exists (select 1 from jsonb_array_elements(p_trace) e where jsonb_typeof(e) = 'number'
                   and ((e #>> '{}')::numeric < 0 or (e #>> '{}')::numeric > (g->>'cap_rate')::numeric + (g->>'burst')::integer))) then 'bad_trace'
  end;
  if v_why is not null then
    update public.game_plays set status = 'rejected', finished_at = p_now, elapsed_ms = least(round(v_secs * 1000), 2000000000)::integer,
      score = case when p_score between -1000000 and 1000000 then p_score end,
      trace = case when pg_column_size(p_trace) < 4000 then p_trace end, reject_reason = v_why
    where id = p.id;
    return jsonb_build_object('ok', false, 'reason', v_why);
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
  select max(x.score) into v_prev from public.game_plays x where x.user_id = p_user and x.game = p.game and x.status = 'done';
  update public.game_plays set status = 'done', finished_at = p_now, elapsed_ms = round(v_secs * 1000)::integer, score = p_score,
    trace = case when pg_column_size(p_trace) < 4000 then p_trace end, place = v_place,
    payout = app_private.pe_units(v_pay), premium = app_private.pe_units(v_prem)
  where id = p.id;
  if v_pay + v_prem > 0 then
    v_bal := app_private.pandesal_post(p_user, 'game_payout', app_private.pe_units(v_pay + v_prem), 'game_play', p.id, p.game, p_now);
  end if;
  v_best := greatest(coalesce(v_prev, 0), p_score);
  return jsonb_build_object('ok', true, 'place', v_place, 'score', p_score, 'rivals', p.rivals, 'payout', v_pay, 'premium', v_prem,
    'to_spend', floor(v_bal / 1000000.0), 'best', v_best, 'new_best', p_score > coalesce(v_prev, 0),
    'faster_than', app_private.game_faster_than(p_user, p.game, p_score, p_now),
    'plays_left', app_private.game_plays_left(p_user, p_now));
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
  -- The characters as in the caller's latest play today; before their first play, as a new play would see them.
  select x.rivals into v_riv from public.game_plays x
  where x.user_id = p_user and x.game = p_game and x.play_day = v_day order by x.started_at desc limit 1;
  if v_riv is null then
    v_riv := app_private.game_rivals_at(p_user, p_game, p_now, (v_day - date '2026-01-01'))->'rivals';
  end if;
  select max(x.score) into v_today from public.game_plays x
  where x.user_id = p_user and x.game = p_game and x.play_day = v_day and x.status = 'done';
  select jsonb_agg(r.row order by (r.row->>'score')::integer desc, (r.row->>'id' = 'you') desc) into v_rows
  from (select e as row from jsonb_array_elements(v_riv) e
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

create or replace function public.game_finish(p_session uuid, p_score integer, p_trace jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.game_finish_at(auth.uid(), p_session, p_score, p_trace, now());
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
revoke all on function app_private.pandesal_ok(uuid) from public, anon, authenticated;
revoke all on function app_private.game_cfg(text) from public, anon, authenticated;
revoke all on function app_private.games_cfg() from public, anon, authenticated;
revoke all on function app_private.game_my_median(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_rivals_at(uuid, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function app_private.game_plays_left(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_faster_than(uuid, text, integer, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_start_at(uuid, text, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function app_private.game_finish_at(uuid, uuid, integer, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function app_private.game_board_at(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.game_start(text, text) from public, anon;
revoke all on function public.game_finish(uuid, integer, jsonb) from public, anon;
revoke all on function public.game_board(text) from public, anon;
grant execute on function public.game_start(text, text) to authenticated;
grant execute on function public.game_finish(uuid, integer, jsonb) to authenticated;
grant execute on function public.game_board(text) to authenticated;

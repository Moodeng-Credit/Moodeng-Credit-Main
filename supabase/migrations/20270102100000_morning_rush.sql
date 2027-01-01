-- Morning Rush (2027-01-01): Moodeng serves her bakery's customers. Thirty levels with stars, and one extra level a day.
--
-- POINTS ONLY: it pays Pandesal "to spend" and nothing else. No entry, no money, nothing about limits or fees, and
-- "Pandesal earned" (the reputation score) never moves.
--
-- SWITCH: telegram_bot_settings 'rush' (off | test | on, default off; test = the ids in 'rush_test_user_ids'). It also
-- needs 'games' and 'pandesal_spend' on for the person; never for Indonesia. Off = every function answers "off" and
-- writes nothing. A person who is not an approved, active account (app_private.pandesal_ok) gets "not_now" everywhere.
--
-- THE RULES
--   * app_private.rush_levels() is the ONE list of the levels; the app plays from what rush_state / rush_start send.
--   * A level is open when the one before it has a star. Starts: 6 a minute, 200 a Manila day. No entry cost.
--   * rush_finish: their own run, once. served + missed = the level's customers; not before the level could have ended
--     (min_s in the list, from its schedule, one second of slack) and not later than 2 hours. The SERVER makes the stars:
--     1 = 60% served, 2 = 85%, 3 = everyone (rounded up). A refusal never raises and changes only the run's own row.
--     A second finish answers "replayed" with what the first one gave (an answer lost on a bad line can be read again).
--   * Pay: 1 Pandesal for every NEW star of a level (at most 3 a level in a lifetime, 90 in all).
--   * Today's rush, open once level 5 has a star: the same customers for everyone that Manila day (the seed is the
--     date's), as hard as about their highest cleared level, at most level 20's. 1 Pandesal for 1 or 2 stars, 2 for 3
--     stars, once a day; a better run that day adds the difference.
--   * At most 12 Pandesal a Manila day from Morning Rush, its OWN limit: the races' and Shark Chomp's daily net
--     (app_private.game_net_today) is neither read nor changed. What is earned past it is kept (rush_earned.paid_at is
--     null) and paid oldest first inside a later day's limit: at the next finish, or by rush_collect when the map opens.
--   * Numbers: pandesal_economy -> games -> rush {per_star, per_day, daily_pay, daily_pay_full, starts_per_minute,
--     starts_per_day}, defaults in app_private.rush_cfg().
--   * Measurement: public.tansan_event as it is. Its list of kept keys is NOT changed: the app sends level, score
--     (served), count (customers) and result (stars). The full story of a run is its row in public.rush_runs.
--
-- NEW OBJECTS ONLY. Nothing that is live today is replaced, renamed or altered. It calls, unchanged: app_private.pe_on,
-- pe_setting, pe_cfg, pe_int, pe_units, pandesal_ok, pandesal_balance, pandesal_sync and pandesal_post (kind 'game_payout',
-- ref_type 'rush_run' with the run's id, or 'rush_collect' without one).
--
-- APPLY ORDER: after 20261130152000_pandesal_economy_games.sql. Before or after the web release (without it the app shows
-- no way in). Safe to run more than once.
-- ROLLBACK: update public.telegram_bot_settings set value = 'off' where key = 'rush'; the tables can stay.
-- Tests: supabase/tests/morning_rush.test.sql; the levels themselves: src/test/rushSim.test.ts reads them from this file.

insert into public.telegram_bot_settings (key, value) values ('rush', 'off'), ('rush_test_user_ids', '')
on conflict (key) do nothing;

-- ── tables: no borrower grants, no policies (the functions below only) ─────────────────────────────────
create table if not exists public.rush_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  level integer check (level between 1 and 100),            -- null = today's rush
  base_level integer not null check (base_level between 1 and 100),  -- whose row of the list it is played with
  run_day date not null,                                    -- the Manila day it started on
  seed integer not null,
  n integer not null check (n > 0),
  min_s integer not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'open' check (status in ('open', 'done', 'rejected')),
  reject_reason text,
  served integer,
  missed integer,
  stars integer check (stars between 0 and 3),
  new_stars integer not null default 0,
  paid integer not null default 0,
  device text,
  trace jsonb
);
create index if not exists rush_runs_user_started_idx on public.rush_runs (user_id, started_at desc);
create index if not exists rush_runs_day_idx on public.rush_runs (run_day);

-- One row per star of a level, and per part of a day's rush: what a person earned, and whether it is paid. Their best
-- stars on a level = how many of its rows they have. The two unique indexes are why nothing can ever pay twice.
create table if not exists public.rush_earned (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  level integer,                                            -- a star of this level
  day date,                                                 -- or a part of this day's rush
  part integer not null check (part between 1 and 3),
  amount integer not null check (amount >= 0),              -- whole Pandesal
  run_id uuid references public.rush_runs(id) on delete set null,
  earned_at timestamptz not null default now(),
  paid_at timestamptz,
  paid_day date,
  check ((level is null) <> (day is null))
);
create unique index if not exists rush_earned_star on public.rush_earned (user_id, level, part) where level is not null;
create unique index if not exists rush_earned_day on public.rush_earned (user_id, day, part) where day is not null;
create index if not exists rush_earned_owed on public.rush_earned (user_id, earned_at, id) where paid_at is null;
create index if not exists rush_earned_paid_day on public.rush_earned (user_id, paid_day) where paid_day is not null;

alter table public.rush_runs enable row level security;
alter table public.rush_earned enable row level security;
revoke all on public.rush_runs, public.rush_earned from public, anon, authenticated;

-- ── the levels ─────────────────────────────────────────────────────────────────────────────────────────
-- breads: trays on the shelf (pandesal, ensaymada, Spanish bread, ube cheese pandesal, pan de coco, monay).
-- counter: places at the counter. n: customers. gap_ms: from one to the next (15% either way). sizes: the bag the sizes of
-- the orders are drawn from. patience_ms: the ring (the child's is shorter, the lola's and the shark's longer). twos: of 100
-- arrivals, how many bring a second customer. oven: trays hold four and run out. family: the child and the lola come too.
-- min_s: the soonest the level can end.
create or replace function app_private.rush_levels()
returns table (level integer, breads integer, counter integer, n integer, gap_ms integer, sizes text, patience_ms integer,
               twos integer, oven boolean, family boolean, shark boolean, min_s integer)
language sql immutable set search_path to '' as $function$
  values
    -- level, breads, counter, n, gap_ms, sizes, patience_ms, twos, oven, family, shark, min_s
    ( 1, 2, 1, 10, 3600, '1',    15000,  0, false, false, false, 28),
    ( 2, 2, 1, 12, 3400, '112',  11000,  0, false, false, false, 33),
    ( 3, 2, 2, 15, 2900, '112',   9000,  0, false, false, false, 35),
    ( 4, 3, 2, 16, 2700, '112',   7000,  0, false, false, false, 35),
    ( 5, 3, 2, 18, 2400, '122',   5800,  0, false, false, false, 36),
    ( 6, 3, 2, 20, 2300, '122',   5000,  0, false, false, false, 38),
    ( 7, 4, 2, 21, 2200, '122',   4400,  0, true,  false, false, 38),
    ( 8, 4, 2, 21, 2200, '122',   4400,  0, true,  true,  false, 38),
    ( 9, 4, 2, 22, 2200, '122',   4400,  0, true,  true,  false, 40),
    (10, 4, 2, 23, 2100, '122',   4400,  0, true,  true,  false, 40),
    (11, 5, 3, 22, 2200, '122',   5000,  0, true,  true,  false, 40),
    (12, 5, 3, 22, 2200, '122',   5000,  0, true,  true,  true,  40),
    (13, 5, 3, 23, 2150, '122',   4900,  0, true,  true,  true,  41),
    (14, 5, 3, 24, 2100, '122',   4800,  0, true,  true,  true,  42),
    (15, 5, 3, 24, 2100, '122',   4700,  0, true,  true,  true,  42),
    (16, 6, 3, 24, 2200, '122',   5300, 20, true,  true,  true,  42),
    (17, 6, 3, 25, 2150, '122',   5300, 25, true,  true,  true,  43),
    (18, 6, 3, 26, 2100, '122',   5300, 25, true,  true,  true,  44),
    (19, 6, 3, 26, 2100, '1223',  5600, 25, true,  true,  true,  44),
    (20, 6, 3, 27, 2100, '1223',  5600, 30, true,  true,  true,  46),
    (21, 6, 3, 26, 2250, '123',   5500, 15, true,  true,  true,  47),
    (22, 6, 3, 27, 2200, '123',   5500, 15, true,  true,  true,  48),
    (23, 6, 3, 27, 2200, '123',   5400, 20, true,  true,  true,  48),
    (24, 6, 3, 28, 2150, '123',   5400, 20, true,  true,  true,  48),
    (25, 6, 3, 28, 2150, '1233',  5600, 15, true,  true,  true,  48),
    (26, 6, 3, 29, 2100, '1233',  5600, 15, true,  true,  true,  49),
    (27, 6, 3, 30, 2050, '1233',  5600, 15, true,  true,  true,  50),
    (28, 6, 3, 31, 2000, '1233',  5600, 15, true,  true,  true,  50),
    (29, 6, 3, 32, 1950, '1233',  5600, 15, true,  true,  true,  51),
    (30, 6, 3, 33, 1900, '1233',  5600, 20, true,  true,  true,  51)
$function$;

-- ── readers ────────────────────────────────────────────────────────────────────────────────────────────
-- Is the game on for this person? Its own switch (app_private.pe_on has a fixed list of features), read the same way;
-- pe_on('games') brings the rest: games and spending on, never Indonesia.
create or replace function app_private.rush_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting('rush');
begin
  if p_user is null then
    return false;
  end if;
  if not (case v
            when 'on' then true
            when 'test' then lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('rush_test_user_ids'), '\s', '', 'g')), ','))
            else false end) then
    return false;
  end if;
  return app_private.pe_on('games', p_user);
end;
$function$;

create or replace function app_private.rush_cfg()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'per_star', app_private.pe_int(c->>'per_star', 1, 0, 10),
    'per_day', app_private.pe_int(c->>'per_day', 12, 0, 1000),
    'daily_pay', app_private.pe_int(c->>'daily_pay', 1, 0, 50),
    'daily_pay_full', app_private.pe_int(c->>'daily_pay_full', 2, 0, 50),
    'starts_per_minute', app_private.pe_int(c->>'starts_per_minute', 6, 1, 60),
    'starts_per_day', app_private.pe_int(c->>'starts_per_day', 200, 1, 5000))
  from (select app_private.pe_cfg()->'games'->'rush' as c) x;
$function$;

-- What Morning Rush may still pay this Manila day.
create or replace function app_private.rush_left(p_user uuid, p_day date)
returns integer language sql stable security definer set search_path to '' as $function$
  select greatest((app_private.rush_cfg()->>'per_day')::integer
    - coalesce((select sum(e.amount) from public.rush_earned e where e.user_id = p_user and e.paid_day = p_day), 0)::integer, 0);
$function$;

create or replace function app_private.rush_owed(p_user uuid)
returns integer language sql stable security definer set search_path to '' as $function$
  select coalesce(sum(e.amount), 0)::integer from public.rush_earned e where e.user_id = p_user and e.paid_at is null;
$function$;

-- The highest level they have a star on (0 = none).
create or replace function app_private.rush_cleared(p_user uuid)
returns integer language sql stable security definer set search_path to '' as $function$
  select coalesce(max(e.level), 0) from public.rush_earned e where e.user_id = p_user and e.level is not null;
$function$;

-- A day's seed: the same for everybody.
create or replace function app_private.rush_day_seed(p_day date)
returns integer language sql immutable set search_path to '' as $function$
  select ((hashtextextended('morning rush ' || to_char(p_day, 'YYYY-MM-DD'), 0) % 1000000000 + 1000000000) % 1000000000)::integer;
$function$;

-- Whose row today's rush is played with: up to two levels under their highest cleared one (the day decides), 5 to 20.
-- Null = not open yet.
create or replace function app_private.rush_day_level(p_user uuid, p_day date)
returns integer language sql stable security definer set search_path to '' as $function$
  select case when c >= 5 then least(greatest(c - app_private.rush_day_seed(p_day) % 3, 5), 20) end
  from (select app_private.rush_cleared(p_user) as c) x;
$function$;

-- The stars of a run. starsFor in src/views/tansan/rush/sim.ts draws the same marks.
create or replace function app_private.rush_stars(p_served integer, p_n integer)
returns integer language sql immutable set search_path to '' as $function$
  select case when p_served >= p_n then 3 when p_served >= ceil(0.85 * p_n) then 2 when p_served >= ceil(0.60 * p_n) then 1 else 0 end;
$function$;

-- A run's small trace (measurement only, never checked): only these keys, each a number up to a million or a boolean.
create or replace function app_private.rush_trace_clean(p jsonb)
returns jsonb language sql immutable set search_path to '' as $function$
  select nullif(coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p) = 'object' and octet_length(p::text) <= 1000 then p else '{}'::jsonb end) x
  where x.key in ('v', 'ms', 'taps', 'oops', 'bakes', 'hidden', 'still')
    and case jsonb_typeof(x.value) when 'boolean' then true when 'number' then abs((x.value #>> '{}')::numeric) <= 1000000 else false end;
$function$;

-- Pays what they have earned and not got yet, oldest first, inside today's limit. The caller holds the borrower's row
-- lock (pandesal_sync). Returns how many Pandesal.
create or replace function app_private.rush_pay(p_user uuid, p_run uuid, p_now timestamptz)
returns integer language plpgsql security definer set search_path to '' as $function$
declare
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_room integer := app_private.rush_left(p_user, v_day);
  v_paid integer := 0;
  r record;
begin
  for r in select e.id, e.amount from public.rush_earned e
           where e.user_id = p_user and e.paid_at is null order by e.earned_at, e.id for update loop
    exit when r.amount > v_room - v_paid;
    update public.rush_earned set paid_at = p_now, paid_day = v_day where id = r.id;
    v_paid := v_paid + r.amount;
  end loop;
  if v_paid > 0 then
    perform app_private.pandesal_post(p_user, 'game_payout', app_private.pe_units(v_paid),
      case when p_run is null then 'rush_collect' else 'rush_run' end, p_run, 'morning rush', p_now);
  end if;
  return v_paid;
end;
$function$;

-- ── what the app calls ─────────────────────────────────────────────────────────────────────────────────
-- Everything the street shows. Reads only.
create or replace function app_private.rush_state_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  c jsonb;
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_cleared integer;
  v_last integer;
  v_daily integer;
begin
  if not app_private.rush_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  c := app_private.rush_cfg();
  v_cleared := app_private.rush_cleared(p_user);
  select max(l.level) into v_last from app_private.rush_levels() l;
  v_daily := app_private.rush_day_level(p_user, v_day);
  return jsonb_build_object('ok', true,
    'levels', (select jsonb_agg(to_jsonb(l) - 'min_s' order by l.level) from app_private.rush_levels() l),
    'stars', coalesce((select jsonb_object_agg(s.level::text, s.k) from (
        select e.level, count(*) as k from public.rush_earned e where e.user_id = p_user and e.level is not null group by e.level) s), '{}'::jsonb),
    'open_level', least(v_cleared + 1, v_last),
    'daily', jsonb_build_object('open', v_daily is not null, 'pay', c->'daily_pay_full',
        'stars', (select max(r.stars) from public.rush_runs r where r.user_id = p_user and r.level is null and r.run_day = v_day and r.status = 'done'),
        'done', (select count(*) >= 2 from public.rush_earned e where e.user_id = p_user and e.day = v_day)),
    'left_today', app_private.rush_left(p_user, v_day),
    'owed', app_private.rush_owed(p_user),
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0));
end;
$function$;

-- Start a level (1..30), or today's rush (p_level null). Refuses: off, not_now, unknown_level, locked, too_fast, daily_cap.
create or replace function app_private.rush_start_at(p_user uuid, p_level integer, p_daily boolean, p_device text, p_now timestamptz, p_seed integer default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb;
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_base integer;
  v_seed integer;
  v_id uuid;
  l record;
begin
  if not app_private.rush_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  if app_private.pandesal_sync(p_user, p_now) is null then       -- the borrower's row lock: one start at a time
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  c := app_private.rush_cfg();
  v_base := case when coalesce(p_daily, false) then app_private.rush_day_level(p_user, v_day) else p_level end;
  if v_base is null and coalesce(p_daily, false) then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select * into l from app_private.rush_levels() x where x.level = v_base;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_level');
  end if;
  if not coalesce(p_daily, false) and v_base > 1
     and not exists (select 1 from public.rush_earned e where e.user_id = p_user and e.level = v_base - 1) then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  if (select count(*) from public.rush_runs r where r.user_id = p_user and r.started_at > p_now - interval '1 minute' and r.started_at <= p_now)
     >= (c->>'starts_per_minute')::integer then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if (select count(*) from public.rush_runs r where r.user_id = p_user and r.started_at > p_now - interval '25 hours' and r.run_day = v_day)
     >= (c->>'starts_per_day')::integer then
    return jsonb_build_object('ok', false, 'reason', 'daily_cap');
  end if;
  -- (raw measurement is kept 90 days, like the races'; the run itself stays)
  update public.rush_runs r set trace = null
  where r.user_id = p_user and r.trace is not null and r.started_at < p_now - interval '90 days';
  v_seed := case when coalesce(p_daily, false) then app_private.rush_day_seed(v_day) else coalesce(p_seed, floor(random() * 1000000000)::integer) end;
  insert into public.rush_runs (user_id, level, base_level, run_day, seed, n, min_s, started_at, device)
  values (p_user, case when coalesce(p_daily, false) then null else v_base end, v_base, v_day, v_seed, l.n, l.min_s, p_now,
          nullif(left(regexp_replace(coalesce(p_device, ''), '[^A-Za-z0-9_.-]', '', 'g'), 40), ''))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'run', v_id, 'seed', v_seed, 'daily', coalesce(p_daily, false), 'level', to_jsonb(l) - 'min_s');
end;
$function$;

-- The end of a run. Refuses: off, not_now, not_found, replayed (with what the first finish gave), late, early, impossible.
create or replace function app_private.rush_finish_at(p_user uuid, p_run uuid, p_served integer, p_missed integer, p_trace jsonb, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb;
  r public.rush_runs%rowtype;
  v_day date := (p_now at time zone 'Asia/Manila')::date;
  v_secs numeric;
  v_why text;
  v_stars integer;
  v_new integer := 0;
  v_paid integer := 0;
  v_k integer;
begin
  if not app_private.rush_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  if app_private.pandesal_sync(p_user, p_now) is null then       -- the borrower's row lock
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select * into r from public.rush_runs x where x.id = p_run and x.user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if r.status <> 'open' then
    return jsonb_build_object('ok', false, 'reason', 'replayed', 'stars', r.stars, 'served', r.served, 'n', r.n, 'new_stars', r.new_stars,
      'paid', r.paid, 'owed', app_private.rush_owed(p_user), 'left_today', app_private.rush_left(p_user, v_day),
      'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0));
  end if;
  v_secs := extract(epoch from (p_now - r.started_at));
  v_why := case
    when v_secs > 7200 then 'late'
    when v_secs < r.min_s then 'early'
    when p_served is null or p_missed is null or p_served < 0 or p_missed < 0 or p_served::bigint + p_missed <> r.n then 'impossible'
  end;
  if v_why is not null then
    update public.rush_runs set status = 'rejected', reject_reason = v_why, finished_at = p_now where id = r.id;
    return jsonb_build_object('ok', false, 'reason', v_why);
  end if;

  c := app_private.rush_cfg();
  v_stars := app_private.rush_stars(p_served, r.n);
  if r.level is not null then
    for v_k in 1..v_stars loop
      insert into public.rush_earned (user_id, level, part, amount, run_id, earned_at)
      values (p_user, r.level, v_k, (c->>'per_star')::integer, r.id, p_now)
      on conflict (user_id, level, part) where level is not null do nothing;
      if found then
        v_new := v_new + 1;
      end if;
    end loop;
  elsif v_stars >= 1 then
    insert into public.rush_earned (user_id, day, part, amount, run_id, earned_at)
    values (p_user, r.run_day, 1, (c->>'daily_pay')::integer, r.id, p_now)
    on conflict (user_id, day, part) where day is not null do nothing;
    if v_stars = 3 then
      insert into public.rush_earned (user_id, day, part, amount, run_id, earned_at)
      values (p_user, r.run_day, 2, greatest((c->>'daily_pay_full')::integer - (c->>'daily_pay')::integer, 0), r.id, p_now)
      on conflict (user_id, day, part) where day is not null do nothing;
    end if;
  end if;
  v_paid := app_private.rush_pay(p_user, r.id, p_now);
  update public.rush_runs set status = 'done', finished_at = p_now, served = p_served, missed = p_missed, stars = v_stars,
    new_stars = v_new, paid = v_paid, trace = app_private.rush_trace_clean(p_trace) where id = r.id;
  return jsonb_build_object('ok', true, 'stars', v_stars, 'served', p_served, 'n', r.n, 'new_stars', v_new, 'paid', v_paid,
    'owed', app_private.rush_owed(p_user), 'left_today', app_private.rush_left(p_user, v_day),
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0));
end;
$function$;

-- The map was opened: what is still owed, inside today's limit.
create or replace function app_private.rush_collect_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_paid integer;
begin
  if not app_private.rush_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  if app_private.pandesal_sync(p_user, p_now) is null then       -- the borrower's row lock
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_paid := app_private.rush_pay(p_user, null, p_now);
  return jsonb_build_object('ok', true, 'paid', v_paid, 'owed', app_private.rush_owed(p_user),
    'left_today', app_private.rush_left(p_user, (p_now at time zone 'Asia/Manila')::date),
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0));
end;
$function$;

create or replace function public.rush_state()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.rush_state_at(auth.uid(), now());
end;
$function$;

-- p_level: '1' .. '30', or 'daily'.
create or replace function public.rush_start(p_level text, p_device text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.rush_start_at(auth.uid(), case when p_level ~ '^[0-9]{1,3}$' then p_level::integer end, p_level = 'daily', p_device, now(), null);
end;
$function$;

create or replace function public.rush_finish(p_run uuid, p_served integer, p_missed integer, p_trace jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.rush_finish_at(auth.uid(), p_run, p_served, p_missed, p_trace, now());
end;
$function$;

create or replace function public.rush_collect()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.rush_collect_at(auth.uid(), now());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.rush_levels() from public, anon, authenticated;
revoke all on function app_private.rush_on(uuid) from public, anon, authenticated;
revoke all on function app_private.rush_cfg() from public, anon, authenticated;
revoke all on function app_private.rush_left(uuid, date) from public, anon, authenticated;
revoke all on function app_private.rush_owed(uuid) from public, anon, authenticated;
revoke all on function app_private.rush_cleared(uuid) from public, anon, authenticated;
revoke all on function app_private.rush_day_seed(date) from public, anon, authenticated;
revoke all on function app_private.rush_day_level(uuid, date) from public, anon, authenticated;
revoke all on function app_private.rush_stars(integer, integer) from public, anon, authenticated;
revoke all on function app_private.rush_trace_clean(jsonb) from public, anon, authenticated;
revoke all on function app_private.rush_pay(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.rush_state_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.rush_start_at(uuid, integer, boolean, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function app_private.rush_finish_at(uuid, uuid, integer, integer, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function app_private.rush_collect_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.rush_state() from public, anon;
revoke all on function public.rush_start(text, text) from public, anon;
revoke all on function public.rush_finish(uuid, integer, integer, jsonb) from public, anon;
revoke all on function public.rush_collect() from public, anon;
grant execute on function public.rush_state() to authenticated;
grant execute on function public.rush_start(text, text) to authenticated;
grant execute on function public.rush_finish(uuid, integer, integer, jsonb) to authenticated;
grant execute on function public.rush_collect() to authenticated;

notify pgrst, 'reload schema';

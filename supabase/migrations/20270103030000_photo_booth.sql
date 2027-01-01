-- The photo booth and the colours of the dressing room (2027-01-03). It adds to 20270102160000_dressing_room.sql:
--   COLOURS   every cloth piece in up to three more colours; a piece that is hers has them all, picking one is free
--   POSES     a new place, 'pose', for the photo booth: ten poses, got exactly as clothes are got (two are free). The standing
--             doll elsewhere in the app does not look at it. No pose chosen = the smile.
--   SHARING   public.dress_share(): 'dress_share_pay' Pandesal (default 5, 0 = nothing) at most once in a Manila week
--   BOXES     the weeks that are long over are counted once and kept (public.dress_weeks), so my_dress() never reads more than
--             the last two weeks of her active days again. The boxes she has earned are the same.
-- POINTS ONLY, as before: no price, payout or cap of anything that exists is changed.
--
-- SHARING IS PAID like the daily spin is: the same row lock, app_private.daily_grant (a 'dress_share' row in pandesal_rewards,
-- ref = the Monday of the week, and its ledger line) and the same day's ceiling (app_private.daily_room, 25 a day with games
-- and feeding kept free). When less than the whole amount is left today, nothing is paid, nothing is written down, and
-- my_dress() says nothing of it (share: null), so the page promises nothing it cannot give. The app cannot see whether she
-- really posted; it pays the share tap.
--
-- CHANGED TABLES: dress_pieces (colors; ids, country 'any'), dress_worn (color; slot 'pose'), pandesal_rewards (one more kind).
-- NEW: table dress_weeks (row level security on, no policies, no grants), setting 'dress_share_pay', 10 rows of dress_pieces,
--   app_private.dress_colors_at, dress_weeks_settle, dress_share_view, dress_share_at, public.dress_share().
-- REPLACED, each from its newest text with only what is named here:
--   from 20270102160000_dressing_room.sql
--     app_private.dress_boxes_earned   reads the kept weeks, then only the days after them
--     app_private.dress_at             + pieces[].colors, colors {slot: colour}, share {amount, done} | null
--     app_private.dress_wear_at, dress_wear_all_at   + a last argument for the colour(s) (without it: the piece's own colour);
--                                      an outfit that does not speak of a pose leaves her pose alone
--     public.my_dress                  + keeps the weeks that are over (so it is no longer "stable")
--     public.my_dress_look             + colors
--     public.dress_wear, dress_wear_all   + p_color / p_colors. The old signatures are dropped; a call without the new argument
--                                      works as before, so pages that are open now go on working.
--   from 20261201190000_daily_pandesal_loop.sql
--     app_private.daily_room, daily_earned_today   the share's reward counts in the day, so the day's ceiling still holds
--
-- APPLY ORDER: after 20270102160000_dressing_room.sql and 20261201190000_daily_pandesal_loop.sql, before the web release (the new
-- page on the old database only misses the booth, the dots and the line about sharing). Safe to run more than once (a price the
-- team changed stays). Do not run 20270102160000 again after this file: it would bring the old signatures back beside the new.
-- ROLLBACK, in steps: sharing pays nothing: dress_share_pay = '0'. No poses: update public.dress_pieces set active = false where
--   slot = 'pose'. No colours: update public.dress_pieces set colors = '{}' (what she picked is kept and not shown). To go back
--   to the old functions: drop function public.dress_share(), public.dress_wear(text, text, text),
--   public.dress_wear_all(jsonb, jsonb), app_private.dress_wear_at(uuid, text, text, timestamptz, text),
--   app_private.dress_wear_all_at(uuid, jsonb, timestamptz, jsonb), app_private.dress_share_at, dress_share_view,
--   dress_weeks_settle, dress_colors_at; then run the functions and grants of 20270102160000 again, and daily_room and
--   daily_earned_today of 20261201190000. Columns, rows and dress_weeks can stay.
-- Tests: supabase/tests/photo_booth.test.sql.

set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('dress_share_pay', '5') on conflict (key) do nothing;

-- ── the catalogue: colours and poses ──────────────────────────────────────────────────────────────────
alter table public.dress_pieces add column if not exists colors text[] not null default '{}';
alter table public.dress_pieces drop constraint if exists dress_pieces_id_check;
alter table public.dress_pieces add constraint dress_pieces_id_check check (id ~ '^(head|top|bottom|feet|neck|hands|held|pose)-[a-z_]{1,24}$');
alter table public.dress_pieces drop constraint if exists dress_pieces_country_check;
alter table public.dress_pieces add constraint dress_pieces_country_check check (country in ('ph', 'th', 'kh', 'id', 'any'));
alter table public.dress_pieces drop constraint if exists dress_pieces_colors_check;
alter table public.dress_pieces add constraint dress_pieces_colors_check check (colors <@ array['rose', 'blue', 'green', 'purple', 'yellow', 'red']);

insert into public.dress_pieces (id, country, how, price, gold_step, sort) values
  ('pose-smile', 'any', 'free', null, null, 801), ('pose-finger_heart', 'any', 'free', null, null, 802),
  ('pose-peace', 'any', 'buy', 6, null, 803), ('pose-shy', 'any', 'buy', 6, null, 804),
  ('pose-cheek_heart', 'any', 'buy', 8, null, 805), ('pose-kiss', 'any', 'buy', 8, null, 806),
  ('pose-cat_paws', 'any', 'buy', 8, null, 807), ('pose-pogi', 'ph', 'buy', 8, null, 808),
  ('pose-wai', 'th', 'buy', 8, null, 809), ('pose-cheer', 'any', 'gold', null, 2, 810)
on conflict (id) do nothing;

-- The colours the app has pictures for, beside the piece's own (made by booth/pack.mjs with the pictures).
update public.dress_pieces p set colors = string_to_array(c.list, ' ')
from (values
  ('top-ph_camisa', 'rose blue yellow'), ('top-ph_kimona', 'rose blue purple'),
  ('top-ph_barong', 'blue rose green'), ('top-ph_baro', 'blue rose green'),
  ('top-th_blouse', 'red green purple'), ('top-th_sabai', 'rose green blue'),
  ('top-kh_blouse', 'rose blue green'), ('top-kh_sbai', 'blue green purple'),
  ('top-id_batik_shirt', 'blue green red'), ('top-id_kebaya', 'blue green purple'),
  ('top-id_kebaya_white', 'rose blue yellow'), ('top-id_bali_kebaya', 'rose green blue'),
  ('bottom-ph_saya', 'rose green yellow'), ('bottom-ph_trousers', 'blue red green'),
  ('bottom-ph_patadyong', 'blue green purple'), ('bottom-ph_malong', 'blue green purple'),
  ('bottom-th_fisher', 'red green purple'), ('bottom-th_chongkraben', 'red blue purple'),
  ('bottom-th_phasin', 'red green blue'), ('bottom-kh_hol', 'red blue purple'),
  ('bottom-kh_sampot', 'blue green purple'), ('bottom-id_sarong', 'blue green red'),
  ('bottom-id_kamen', 'red green blue'), ('bottom-id_songket', 'blue green purple'),
  ('head-ph_tubao', 'blue green purple'), ('head-id_udeng', 'rose blue yellow'),
  ('head-id_blangkon', 'blue green red')) c(id, list)
where p.id = c.id and p.colors is distinct from string_to_array(c.list, ' ');

-- ── what she wears: a colour, and the pose ────────────────────────────────────────────────────────────
alter table public.dress_worn add column if not exists color text;   -- null = the piece's own colour
alter table public.dress_worn drop constraint if exists dress_worn_slot_check;
alter table public.dress_worn add constraint dress_worn_slot_check check (slot in ('head', 'top', 'bottom', 'feet', 'neck', 'hands', 'held', 'pose'));

-- ── the weeks that are over ───────────────────────────────────────────────────────────────────────────
-- The weeks (Mondays) from from_week up to, not with, next_week are counted for good: weeks = those with 5 active days.
create table if not exists public.dress_weeks (
  user_id uuid primary key references public.users(id) on delete cascade,
  from_week date not null,
  next_week date not null,
  weeks date[] not null default '{}',
  check (from_week <= next_week)
);
alter table public.dress_weeks enable row level security;
revoke all on public.dress_weeks from public, anon, authenticated;

-- ── the reward kinds: every kind already allowed, plus one ────────────────────────────────────────────
do $kinds$
declare
  v_def text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'public.pandesal_rewards'::regclass and c.conname = 'pandesal_rewards_kind_check';
  -- (the list stands there as 'a', 'b' or, as 20261201190000 writes it, as one '{a,b}': both are read)
  select coalesce(array_agg(k), '{}') into v_kinds
  from regexp_matches(coalesce(v_def, ''), '''([^'']+)''', 'g') m, unnest(string_to_array(translate(m[1], '{}" ', ''), ',')) k where k <> '';
  if v_def is null or 'dress_share' = any (v_kinds) then
    return;   -- no list to keep to, or already there (a second run)
  end if;
  select array_agg(distinct k order by k) into v_kinds from unnest(v_kinds || array['dress_share']) k;
  alter table public.pandesal_rewards drop constraint pandesal_rewards_kind_check;
  execute format('alter table public.pandesal_rewards add constraint pandesal_rewards_kind_check check (kind = any (%L::text[]))', v_kinds);
end
$kinds$;

-- ── the day's ceiling counts the share ────────────────────────────────────────────────────────────────
-- ── the guard ──────────────────────────────────────────────────────────────────────────────────────────
-- What this file may still give today (whole Pandesal), after reserving games and feeding (see the header).
create or replace function app_private.daily_room(p_user uuid, p_now timestamptz)
returns integer language plpgsql stable security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_ceiling integer := app_private.pe_int(app_private.daily_cfg()->>'ceiling', 25, 0, 1000);
  v_given numeric;
  v_games integer;
  v_feed numeric;
  v_every integer := app_private.pe_int(app_private.pe_cfg()->'feed'->>'milestone_every', 7, 2, 365);
begin
  select coalesce(sum(w.amount), 0) / 1000000.0 into v_given from public.pandesal_rewards w
  where w.user_id = p_user and w.kind in ('daily_spin', 'come_back', 'waited_out', 'dress_share') and app_private.pe_day(w.created_at) = v_day;
  v_games := greatest(app_private.game_net_today(p_user, p_now), 0);
  if app_private.pe_on('games', p_user) then
    v_games := greatest(v_games, coalesce((app_private.games_cfg()->>'daily_net_cap')::integer, 0));
  end if;
  select coalesce(sum(w.amount), 0) / 1000000.0 into v_feed from public.pandesal_rewards w
  where w.user_id = p_user and w.kind = 'feed_7' and w.ref = v_day::text;
  if v_feed = 0 and app_private.pe_on('hub', p_user)
     and not exists (select 1 from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day)
     and (coalesce((select f.streak from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day - 1), 0) + 1) % v_every = 0 then
    v_feed := app_private.pe_int(app_private.pe_cfg()->'rewards'->>'feed_7', 5, 0, 500);
  end if;
  return greatest(floor(v_ceiling - v_given - v_games - v_feed), 0)::integer;
end;
$function$;

-- What the day's total stands at (for the card): this file's rewards + games' net (when positive) + feed reward.
create or replace function app_private.daily_earned_today(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select (floor(coalesce((select sum(w.amount) from public.pandesal_rewards w
                          where w.user_id = p_user and (w.kind in ('daily_spin', 'come_back', 'waited_out', 'dress_share') and app_private.pe_day(w.created_at) = app_private.pe_day(p_now)
                                                      or w.kind = 'feed_7' and w.ref = app_private.pe_day(p_now)::text)), 0) / 1000000.0)
          + greatest(app_private.game_net_today(p_user, p_now), 0))::integer;
$function$;

-- ── colours ────────────────────────────────────────────────────────────────────────────────────────────
-- {slot: colour} for what dress_worn_at shows; only a colour the piece (still) has.
create or replace function app_private.dress_colors_at(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_object_agg(w.slot, w.color), '{}'::jsonb)
  from public.dress_worn w join public.dress_pieces d on d.id = w.piece_id
  where w.user_id = p_user and w.color = any (d.colors) and app_private.dress_has(p_user, w.piece_id);
$function$;

-- ── boxes ─────────────────────────────────────────────────────────────────────────────────────────────
-- The boxes she has earned, each once: (reason, number). The weeks kept in dress_weeks are not counted again; a start that was
-- moved to before them counts everything afresh.
create or replace function app_private.dress_boxes_earned(p_user uuid, p_now timestamptz)
returns table (reason text, number integer) language plpgsql stable security definer set search_path to '' as $function$
declare
  v_from date;
  v_kept public.dress_weeks%rowtype;
begin
  return query
    select 'stars'::text, g from generate_series(1, (
      select (count(*) / 10)::integer from public.rush_earned e where e.user_id = p_user and e.level is not null)) g;
  begin
    v_from := date_trunc('week', app_private.pe_setting('dress_boxes_from')::date)::date;
  exception when others then
    return;                                                     -- no readable start: no week boxes
  end;
  select * into v_kept from public.dress_weeks w where w.user_id = p_user and v_from between w.from_week and w.next_week;
  if found then
    return query
      select 'week'::text, to_char(k, 'YYYYMMDD')::integer from unnest(v_kept.weeks) k
      where k >= v_from and k <= app_private.pe_day(p_now);
    v_from := v_kept.next_week;
  end if;
  return query
    select 'week'::text, to_char(x.mon, 'YYYYMMDD')::integer
    from (select date_trunc('week', d)::date as mon from app_private.daily_active_days(p_user, v_from, app_private.pe_day(p_now)) d) x
    group by x.mon having count(*) >= 5;
end;
$function$;

-- Keeps the weeks that are over. The last whole week stays open: a game begun on Sunday night may end on Monday. Writes once a
-- week at most.
create or replace function app_private.dress_weeks_settle(p_user uuid, p_now timestamptz)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  v_from date;
  v_next date := app_private.pe_week(p_now) - 7;
begin
  begin
    v_from := date_trunc('week', app_private.pe_setting('dress_boxes_from')::date)::date;
  exception when others then
    return;
  end;
  if v_from >= v_next or exists (select 1 from public.dress_weeks w
                                 where w.user_id = p_user and v_from between w.from_week and w.next_week and w.next_week >= v_next) then
    return;
  end if;
  insert into public.dress_weeks (user_id, from_week, next_week, weeks)
  select p_user, v_from, v_next, coalesce(array_agg(to_date(e.number::text, 'YYYYMMDD') order by e.number), '{}')
  from app_private.dress_boxes_earned(p_user, p_now) e
  where e.reason = 'week' and to_date(e.number::text, 'YYYYMMDD') < v_next
  on conflict (user_id) do update set from_week = excluded.from_week, next_week = excluded.next_week, weeks = excluded.weeks;
end;
$function$;

-- ── sharing her picture ───────────────────────────────────────────────────────────────────────────────
-- What the page may say: {amount, done: true} = this week's is paid; {amount, done: false} = a share now pays this much;
-- null = say nothing (the setting is 0, the account is not in order, or the day has no room for it).
create or replace function app_private.dress_share_view(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_pay integer := app_private.pe_int(app_private.pe_setting('dress_share_pay'), 0, 0, 100);
  v_got bigint;
begin
  select r.amount into v_got from public.pandesal_rewards r
  where r.user_id = p_user and r.kind = 'dress_share' and r.ref = app_private.pe_week(p_now)::text;
  if found then
    return jsonb_build_object('amount', floor(v_got / 1000000.0), 'done', true);
  end if;
  if v_pay < 1 or not app_private.pandesal_ok(p_user) or app_private.daily_room(p_user, p_now) < v_pay then
    return null;
  end if;
  return jsonb_build_object('amount', v_pay, 'done', false);
end;
$function$;

-- She shared her picture. Pays once a Manila week, the whole amount or (no room today) nothing. Refuses: off, too_fast, not_now.
create or replace function app_private.dress_share_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_share jsonb;
  v_pay integer;
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_share', 10, 60) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  if app_private.pandesal_sync(p_user, p_now) is null then      -- the borrower's row lock: two taps pay once
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_share := app_private.dress_share_view(p_user, p_now);
  if v_share is null or (v_share->>'done')::boolean then
    return jsonb_build_object('ok', true, 'paid', 0);
  end if;
  v_pay := (v_share->>'amount')::integer;
  if app_private.daily_grant(p_user, 'dress_share', app_private.pe_week(p_now)::text, v_pay, p_now) is null then
    return jsonb_build_object('ok', true, 'paid', 0);
  end if;
  return jsonb_build_object('ok', true, 'paid', v_pay, 'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0));
end;
$function$;

-- ── the page ──────────────────────────────────────────────────────────────────────────────────────────
-- The whole page in one read (nothing is written, no lock is taken).
--   pieces  [{id, slot, country, how, price, gold, owned, colors}], in the order of the page
--   colors  {slot: colour} of what she wears; a place not in it = the piece's own colour
--   share   dress_share_view
--   boxes   waiting; stars {n, of} toward the next one (null while Morning Rush is off for her and she has none); week {n, of}
create or replace function app_private.dress_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_best integer;
  v_stars integer;
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_best := app_private.dress_best(p_user);
  select count(*) into v_stars from public.rush_earned e where e.user_id = p_user and e.level is not null;
  return jsonb_build_object('ok', true,
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0),
    'name', (select n.name from public.dress_names n where n.user_id = p_user),
    'worn', app_private.dress_worn_at(p_user),
    'colors', app_private.dress_colors_at(p_user),
    'share', app_private.dress_share_view(p_user, p_now),
    'pieces', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'slot', p.slot, 'country', p.country, 'how', p.how, 'price', p.price, 'gold', p.gold_step,
               'colors', p.colors,
               'owned', case p.how when 'free' then true when 'gold' then v_best >= p.gold_step else o.user_id is not null end)
             order by p.sort, p.id)
      from public.dress_pieces p
      left join public.dress_owned o on o.user_id = p_user and o.piece_id = p.id
      where p.active), '[]'::jsonb),
    'boxes', jsonb_build_object(
      'waiting', app_private.dress_boxes_waiting(p_user, p_now),
      'stars', case when v_stars > 0 or app_private.rush_on(p_user) then jsonb_build_object('n', v_stars % 10, 'of', 10) end,
      'week', jsonb_build_object('of', 5, 'n', least(5, (
        select count(*) from app_private.daily_active_days(p_user, app_private.pe_week(p_now), app_private.pe_day(p_now)))))));
end;
$function$;

drop function if exists app_private.dress_wear_at(uuid, text, text, timestamptz);
-- Put a piece on, or (null) take off what is there. One piece per place; the other places stay as they are.
-- Refuses: off, too_fast, unknown_piece (not of this place, or not in the catalogue), not_owned,
-- unknown_color (the piece does not come in it; null = its own colour).
create or replace function app_private.dress_wear_at(p_user uuid, p_slot text, p_piece text, p_now timestamptz, p_color text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_wear', 60, 1000) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if p_slot is null or p_slot not in ('head', 'top', 'bottom', 'feet', 'neck', 'hands', 'held', 'pose') then
    return jsonb_build_object('ok', false, 'reason', 'unknown_piece');
  end if;
  if p_piece is null then
    delete from public.dress_worn w where w.user_id = p_user and w.slot = p_slot;
  else
    if not exists (select 1 from public.dress_pieces d where d.id = p_piece and d.slot = p_slot and d.active) then
      return jsonb_build_object('ok', false, 'reason', 'unknown_piece');
    end if;
    if not app_private.dress_has(p_user, p_piece) then
      return jsonb_build_object('ok', false, 'reason', 'not_owned');
    end if;
    if p_color is not null and not exists (select 1 from public.dress_pieces d where d.id = p_piece and p_color = any (d.colors)) then
      return jsonb_build_object('ok', false, 'reason', 'unknown_color');
    end if;
    insert into public.dress_worn (user_id, slot, piece_id, color, worn_at) values (p_user, p_slot, p_piece, p_color, p_now)
    on conflict (user_id, slot) do update set piece_id = excluded.piece_id, color = excluded.color, worn_at = excluded.worn_at;
  end if;
  return jsonb_build_object('ok', true, 'worn', app_private.dress_worn_at(p_user), 'colors', app_private.dress_colors_at(p_user));
end;
$function$;

drop function if exists app_private.dress_wear_all_at(uuid, jsonb, timestamptz);
-- A whole outfit at once ("Surprise me"): {slot: piece}; a place not in it is bare. One piece that is not hers refuses it all,
-- and so does a colour a piece does not come in (p_colors {slot: colour}; a place not in it = the piece's own colour). An outfit
-- that does not name the place 'pose' at all leaves her pose as it is.
create or replace function app_private.dress_wear_all_at(p_user uuid, p_outfit jsonb, p_now timestamptz, p_colors jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_wear', 60, 1000) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if p_outfit is null or jsonb_typeof(p_outfit) <> 'object' or octet_length(p_outfit::text) > 1000 then
    return jsonb_build_object('ok', false, 'reason', 'unknown_piece');
  end if;
  if exists (select 1 from jsonb_each_text(p_outfit) e where e.value is not null
             and not exists (select 1 from public.dress_pieces d where d.id = e.value and d.slot = e.key and d.active)) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_piece');
  end if;
  if exists (select 1 from jsonb_each_text(p_outfit) e where e.value is not null and not app_private.dress_has(p_user, e.value)) then
    return jsonb_build_object('ok', false, 'reason', 'not_owned');
  end if;
  if p_colors is not null and (jsonb_typeof(p_colors) <> 'object' or octet_length(p_colors::text) > 1000) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_color');
  end if;
  if exists (select 1 from jsonb_each_text(p_colors) c where c.value is not null
             and not exists (select 1 from public.dress_pieces d where d.id = p_outfit->>c.key and c.value = any (d.colors))) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_color');
  end if;
  delete from public.dress_worn w where w.user_id = p_user and (p_outfit->>w.slot) is null and (w.slot <> 'pose' or p_outfit ? 'pose');
  insert into public.dress_worn (user_id, slot, piece_id, color, worn_at)
  select p_user, e.key, e.value, p_colors->>e.key, p_now from jsonb_each_text(p_outfit) e where e.value is not null
  on conflict (user_id, slot) do update set piece_id = excluded.piece_id, color = excluded.color, worn_at = excluded.worn_at;
  return jsonb_build_object('ok', true, 'worn', app_private.dress_worn_at(p_user), 'colors', app_private.dress_colors_at(p_user));
end;
$function$;

-- ── what the app calls ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.my_dress()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if app_private.dress_on(auth.uid()) then
    perform app_private.dress_weeks_settle(auth.uid(), now());
  end if;
  return app_private.dress_at(auth.uid(), now());
end;
$function$;

-- Only what she wears: for the dashboard and the tile, which need nothing else.
create or replace function public.my_dress_look()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not app_private.dress_on(auth.uid()) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  return jsonb_build_object('ok', true, 'worn', app_private.dress_worn_at(auth.uid()), 'colors', app_private.dress_colors_at(auth.uid()));
end;
$function$;

drop function if exists public.dress_wear(text, text);
create or replace function public.dress_wear(p_slot text, p_piece text default null, p_color text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_wear_at(auth.uid(), p_slot, p_piece, now(), p_color);
end;
$function$;

drop function if exists public.dress_wear_all(jsonb);
create or replace function public.dress_wear_all(p_outfit jsonb, p_colors jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_wear_all_at(auth.uid(), p_outfit, now(), p_colors);
end;
$function$;

create or replace function public.dress_share()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_share_at(auth.uid(), now());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.daily_room(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_earned_today(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_colors_at(uuid) from public, anon, authenticated;
revoke all on function app_private.dress_boxes_earned(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_weeks_settle(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_share_view(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_share_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_wear_at(uuid, text, text, timestamptz, text) from public, anon, authenticated;
revoke all on function app_private.dress_wear_all_at(uuid, jsonb, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.my_dress() from public, anon;
revoke all on function public.my_dress_look() from public, anon;
revoke all on function public.dress_wear(text, text, text) from public, anon;
revoke all on function public.dress_wear_all(jsonb, jsonb) from public, anon;
revoke all on function public.dress_share() from public, anon;
grant execute on function public.my_dress() to authenticated;
grant execute on function public.my_dress_look() to authenticated;
grant execute on function public.dress_wear(text, text, text) to authenticated;
grant execute on function public.dress_wear_all(jsonb, jsonb) to authenticated;
grant execute on function public.dress_share() to authenticated;

notify pgrst, 'reload schema';

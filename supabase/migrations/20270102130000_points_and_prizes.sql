-- Points and prizes (2027-01-02): more things for Moodeng's room, a thing of the month, gifts from Morning Rush that
-- cannot be bought, the prizes earned by playing, and what the "This week" strip shows.
--
-- POINTS ONLY: nothing here is bought with money, pays money out, or touches a limit, a fee or a loan. No rule about what
-- anybody earns is changed: what a spin, a feed, a race or a Morning Rush level pays stays exactly as it is.
--
-- NEW
--   wardrobe_items.sale_from / sale_to   null = always sold; else sold from .. to (Manila days, both included)
--   wardrobe_items.gift_level            null = a thing with a price; n = a gift for the first star on Morning Rush level n
--   twelve room things                   nine with a price (fruits: only 1 to 31 January 2027), three gifts
--   app_private.wardrobe_on_sale         is this thing sold at this moment?
--   app_private.today_week               this week's active days and where she stands on each reward (read only)
--   app_private.play_prizes_at, public.my_play_prizes()   her level stars and her first places (read only)
-- REPLACED, each from its newest version with only this added
--   app_private.wardrobe_at       (20270101200000)  'room' leaves out a thing outside its days unless it is hers; a thing
--                                 with days also sends 'until'; a gift sends 'gift' (the level) and price null, is hers once
--                                 that level has a star, and is listed only if it is hers or Morning Rush is on for her;
--                                 'room' is now in the order of the price, gifts last. 'items' and 'worn' as before.
--   app_private.wardrobe_buy_at   (20261201203000)  a gift, or a thing outside its days, answers unknown_item. All else as before.
--   public.today_state()          (20261202110000)  + 'week' (app_private.today_week) while the loop is on for her. If that read
--                                 ever fails, the answer is the one of before.
-- Not changed: wardrobe_wear_at (a room thing still cannot be worn), today_at, hub_state, every rush_ function.
-- A gift is never written down: a star row in rush_earned IS the gift, so a finish pays and answers exactly as before, and
-- who cleared the level before today has it at once.
--
-- APPLY ORDER: after 20270101200000_moodengs_room.sql and 20270102100000_morning_rush.sql. Before or after the web release: an
-- older app leaves out things it has no picture of and ignores 'week'. Safe to run more than once. Three columns without a
-- default on a table of eighteen rows; no other table is altered and no index is built.
-- ROLLBACK: update public.wardrobe_items set active = false where sort between 201 and 223; (the new things are gone from the
-- app; what people bought stays theirs). To undo the functions too, run the three older versions named above again.
-- Tests: supabase/tests/points_and_prizes.test.sql.

alter table public.wardrobe_items
  add column if not exists sale_from date,
  add column if not exists sale_to date,
  add column if not exists gift_level integer;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'wardrobe_items_gift_check' and conrelid = 'public.wardrobe_items'::regclass) then
    alter table public.wardrobe_items add constraint wardrobe_items_gift_check check (gift_level is null or (gift_level between 1 and 100 and place = 'room'));
  end if;
end $$;

insert into public.wardrobe_items (id, price, sort, place) values
  ('wateringcan', 6, 201, 'room'), ('cushion', 14, 202, 'room'), ('clock', 16, 203, 'room'), ('lights', 18, 204, 'room'),
  ('guitar', 22, 205, 'room'), ('kitten', 28, 206, 'room'), ('alkansya', 32, 207, 'room'), ('sewing', 40, 208, 'room')
on conflict (id) do nothing;
insert into public.wardrobe_items (id, price, sort, place, sale_from, sale_to) values
  ('fruits', 15, 211, 'room', '2027-01-01', '2027-01-31')
on conflict (id) do nothing;
-- (the price column needs a number; a gift's is never sent and never taken)
insert into public.wardrobe_items (id, price, sort, place, gift_level) values
  ('breadbasket', 1, 221, 'room', 10), ('pugon', 1, 222, 'room', 20), ('goldpin', 1, 223, 'room', 30)
on conflict (id) do nothing;

create or replace function app_private.wardrobe_on_sale(p_from date, p_to date, p_now timestamptz)
returns boolean language sql immutable set search_path to '' as $function$
  select (p_now at time zone 'Asia/Manila')::date between coalesce(p_from, '-infinity'::date) and coalesce(p_to, 'infinity'::date);
$function$;

-- The shelf and the room: every active thing with its price and whether it is owned (outfits: also worn), and "to
-- spend" (read only: nothing is written, no lock is taken).
create or replace function app_private.wardrobe_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_worn text;
  v_rush boolean;
begin
  if not app_private.wardrobe_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select w.item_id into v_worn from public.wardrobe_worn w
  join public.wardrobe_items i on i.id = w.item_id and i.active and i.place = 'wear'
  where w.user_id = p_user;
  v_rush := app_private.rush_on(p_user);
  return jsonb_build_object('ok', true,
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0),
    'worn', v_worn,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'price', app_private.wardrobe_price(i.id),
               'owned', o.user_id is not null, 'worn', i.id = v_worn) order by i.sort, i.id)
      from public.wardrobe_items i
      left join public.wardrobe_owned o on o.user_id = p_user and o.item_id = i.id
      where i.active and i.place = 'wear'), '[]'::jsonb),
    'room', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'price', x.price, 'owned', x.owned)
               || case when x.gift_level is not null then jsonb_build_object('gift', x.gift_level) else '{}'::jsonb end
               || case when x.sale_to is not null then jsonb_build_object('until', x.sale_to) else '{}'::jsonb end
             order by x.gift_level nulls first, x.price, x.sort, x.id)
      from (select i.id, i.sort, i.gift_level, i.sale_from, i.sale_to,
                   case when i.gift_level is null then app_private.wardrobe_price(i.id) end as price,
                   o.user_id is not null or (i.gift_level is not null and exists (
                     select 1 from public.rush_earned e where e.user_id = p_user and e.level = i.gift_level)) as owned
            from public.wardrobe_items i
            left join public.wardrobe_owned o on o.user_id = p_user and o.item_id = i.id
            where i.active and i.place = 'room') x
      where x.owned or (app_private.wardrobe_on_sale(x.sale_from, x.sale_to, p_now) and (x.gift_level is null or v_rush))), '[]'::jsonb));
end;
$function$;

-- Buy one item with "to spend". Refuses (nothing taken, nothing written): off, unknown_item (also a gift, and a thing
-- outside its days), too_fast, not_now (account not approved / paused by the team), owned (already theirs), short (+ need).
-- The same request key again answers the first purchase with repeat: true and takes nothing.
create or replace function app_private.wardrobe_buy_at(p_user uuid, p_item text, p_key uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
  v_price integer;
  v_units bigint;
  v_id uuid := gen_random_uuid();
  v_prev record;
begin
  if p_key is not null then
    select o.item_id, o.price into v_prev from public.wardrobe_owned o where o.user_id = p_user and o.request_key = p_key;
    if found then
      return jsonb_build_object('ok', true, 'item', v_prev.item_id, 'price', floor(v_prev.price / 1000000.0),
        'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0), 'repeat', true);
    end if;
  end if;
  if not app_private.wardrobe_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_price := app_private.wardrobe_price(p_item);
  if v_price is null or exists (select 1 from public.wardrobe_items i where i.id = p_item
       and (i.gift_level is not null or not app_private.wardrobe_on_sale(i.sale_from, i.sale_to, p_now))) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_item');
  end if;
  if not app_private.flood_guard_take(p_user, 'wardrobe_buy', 10, 60) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);          -- the borrower's row lock, held to the end
  if v_bal is null then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p_key is not null then                                     -- a retry that raced the first one
    select o.item_id, o.price into v_prev from public.wardrobe_owned o where o.user_id = p_user and o.request_key = p_key;
    if found then
      return jsonb_build_object('ok', true, 'item', v_prev.item_id, 'price', floor(v_prev.price / 1000000.0),
        'to_spend', floor(v_bal / 1000000.0), 'repeat', true);
    end if;
  end if;
  if exists (select 1 from public.wardrobe_owned o where o.user_id = p_user and o.item_id = p_item) then
    return jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  v_units := app_private.pe_units(v_price);
  if v_bal < v_units then
    return jsonb_build_object('ok', false, 'reason', 'short', 'need', v_price - floor(v_bal / 1000000.0));
  end if;
  v_bal := app_private.pandesal_post(p_user, 'spend', -v_units, 'wardrobe', v_id, p_item, p_now);
  insert into public.wardrobe_owned (user_id, item_id, buy_id, price, request_key, bought_at)
  values (p_user, p_item, v_id, v_units, p_key, p_now);
  return jsonb_build_object('ok', true, 'item', p_item, 'price', v_price, 'to_spend', floor(v_bal / 1000000.0), 'repeat', false);
end;
$function$;

-- ── this week ──────────────────────────────────────────────────────────────────────────────────────────
-- What the strip and its list show. Every number is read from where the rule itself reads it; nothing is decided here.
--   days   this week's Manila days (Monday first) with a spin, a feed or a finished race (daily_active_days)
--   steps  the come-back bonuses [{at, amount}] (daily_sync)
--   play   days played this week by the hub's own count, whether today is one of them, and the days that bring better luck
--          (null with the games off; 'luck' null with the hub off)
--   feed   every how many days in a row feeding her pays, how much, and how many days are left (null with the hub off)
create or replace function app_private.today_week(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_mon date := app_private.pe_week(p_now);
  v_hub boolean := app_private.pe_on('hub', p_user);
  v_every integer := app_private.pe_int(app_private.pe_cfg()->'feed'->>'milestone_every', 7, 2, 365);
  v_amount integer := app_private.pe_int(app_private.pe_cfg()->'rewards'->>'feed_7', 5, 0, 500);
  v_play integer;
  v_before integer := 0;
begin
  if app_private.pe_on('games', p_user) then
    v_play := app_private.play_days_week(p_user, p_now);
    if v_day > v_mon and v_play > 0 then       -- as it stood when today began
      v_before := app_private.play_days_week(p_user, (v_day::timestamp at time zone 'Asia/Manila') - interval '1 second');
    end if;
  end if;
  return jsonb_build_object(
    'days', coalesce((select jsonb_agg(d order by d) from app_private.daily_active_days(p_user, v_mon, v_day) d), '[]'::jsonb),
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object('at', s.at, 'amount', s.amount) order by s.at)
      from (select app_private.pe_int(k, 0, 0, 365) as at, app_private.pe_int(v #>> '{}', 0, 0, 200) as amount
            from jsonb_each(case when jsonb_typeof(app_private.daily_cfg()->'streak') = 'object' then app_private.daily_cfg()->'streak' else '{}'::jsonb end) e(k, v)) s
      where s.at >= 2 and s.amount >= 1), '[]'::jsonb),
    'play', case when v_play is not null then jsonb_build_object('days', v_play, 'today', v_play > v_before,
      'luck', case when v_hub then app_private.pe_int(app_private.pe_cfg()->'luck'->>'play_days', 3, 1, 7) end) end,
    'feed', case when v_hub and v_amount > 0 then jsonb_build_object('every', v_every, 'amount', v_amount,
      'to', v_every - (app_private.feed_streak_at(p_user, p_now) % v_every)) end);
end;
$function$;

-- today_state: + spin.limit (the slice) and spin.last_limit, only while the switch is on for them; + 'week'.
create or replace function public.today_state()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v jsonb;
  v_lim jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v := app_private.today_at(auth.uid(), now());
  if coalesce((v->>'on')::boolean, false) and jsonb_typeof(v->'spin') = 'object' and app_private.dsl_on(auth.uid()) then
    v_lim := app_private.dsl_view(auth.uid(), now()) - 'chance' - 'left' - 'days_left';   -- never show the odds
    v := jsonb_set(v, '{spin,limit}', v_lim);
    v := jsonb_set(v, '{spin,last_limit}', to_jsonb(exists (
      select 1 from public.daily_spins s where s.user_id = auth.uid() and s.day = app_private.pe_day(now()) and s.limit_usd > 0)));
  end if;
  if coalesce((v->>'on')::boolean, false) then
    begin
      v := v || jsonb_build_object('week', app_private.today_week(auth.uid(), now()));
    exception when others then
      null;       -- the card without the strip, never no card
    end;
  end if;
  return v;
end;
$function$;

-- ── earned by playing ──────────────────────────────────────────────────────────────────────────────────
-- Her level stars in Morning Rush (null while it is off for her and she has none) and her first places in the races. One
-- count each, on rush_earned_star (user_id, level, part) and game_plays_user_day_idx (user_id, play_day).
create or replace function app_private.play_prizes_at(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_stars integer;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select count(*) into v_stars from public.rush_earned e where e.user_id = p_user and e.level is not null;
  return jsonb_build_object('ok', true,
    'stars', case when v_stars > 0 or app_private.rush_on(p_user) then v_stars end,
    'wins', (select count(*) from public.game_plays p where p.user_id = p_user and p.status = 'done' and p.place = 1));
end;
$function$;

create or replace function public.my_play_prizes()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.play_prizes_at(auth.uid());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.wardrobe_on_sale(date, date, timestamptz) from public, anon, authenticated;
revoke all on function app_private.wardrobe_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.wardrobe_buy_at(uuid, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.today_week(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.play_prizes_at(uuid) from public, anon, authenticated;
revoke all on function public.today_state() from public, anon;
revoke all on function public.my_play_prizes() from public, anon;
grant execute on function public.today_state() to authenticated;
grant execute on function public.my_play_prizes() to authenticated;

notify pgrst, 'reload schema';

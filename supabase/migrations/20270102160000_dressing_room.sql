-- The dressing room (2027-01-02): she dresses her Moodeng piece by piece (head, top, bottom, feet, neck, jewellery, in her
-- paw) in clothes of the Philippines, Thailand, Cambodia and Indonesia, gives her a name, and opens prize boxes.
--
-- POINTS ONLY: nothing here is bought with money, pays money out, or reads or writes a limit, a fee or a loan. What a spin,
-- a feed, a race, a Morning Rush level or an on-time payment pays stays exactly as it is.
--
-- SWITCH: telegram_bot_settings 'dress' = off | test | on (OFF here; test = the ids in dress_test_user_ids). It also needs
-- 'pandesal_spend' on for the person, which keeps Indonesia out as everywhere. Off = every function answers
-- {ok:false, reason:'off'} and writes nothing.
--
-- HOW A PIECE IS GOT (dress_pieces.how)
--   free   hers from the start
--   gold   read from her longest run of on-time payments (repay_reward_preview 'best', the count behind get_my_rewards() and
--          the trophy shelf); never bought, never in a box, never written down
--   buy    with "Pandesal to spend", through the same ledger call, lock and guards as the wardrobe; also in the boxes
--   box    only in a prize box
-- PRIZE BOXES: one for every 10 level stars of Morning Rush, one for every Manila week (Monday to Sunday) with 5 active days
-- (daily_active_days, what the "This week" strip shows), from the week in 'dress_boxes_from' (set here to the week this file
-- is applied). What she has earned is counted each time; an opened box is a row, so no box opens twice. A box gives one piece
-- she does not have, drawn here; when there is none left it gives 5 Pandesal (ledger kind 'adjust', ref 'dress_box').
--
-- NEW tables (row level security on, no policies, no grants: only the functions below and the service role)
--   dress_pieces, dress_owned, dress_worn, dress_names, dress_boxes
-- NEW public functions (signed-in borrowers): my_dress(), my_dress_look(), dress_wear(slot, piece), dress_wear_all(outfit),
--   dress_buy(piece, key), dress_name(text), dress_box_open()
-- REPLACED functions, altered tables: none.
-- Rate limits (flood_guard_take): wear 60 a minute / 1000 a day, buy 10 / 60, name 10 / 60, box 20 / 200.
--
-- APPLY ORDER: after 20261201203000_moodeng_wardrobe.sql, 20261201190000_daily_pandesal_loop.sql and
-- 20270102100000_morning_rush.sql. Before or after the web release. Safe to run more than once (a price the team changed stays).
-- ROLLBACK: set 'dress' to off: the page, the tile and the dressed picture are gone, everything she has is kept. To remove it all:
--   drop function public.my_dress(), public.my_dress_look(), public.dress_wear(text, text), public.dress_wear_all(jsonb),
--   public.dress_buy(text, uuid), public.dress_name(text), public.dress_box_open(); drop function app_private.dress_*;
--   drop table public.dress_boxes, public.dress_names, public.dress_worn, public.dress_owned, public.dress_pieces; and the
--   three settings rows. Pandesal already spent stays spent (ledger rows are history).
-- Tests: supabase/tests/dressing_room.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('dress', 'off'), ('dress_test_user_ids', ''), ('dress_boxes_from', app_private.pe_week(now())::text)
on conflict (key) do nothing;

create table if not exists public.dress_pieces (
  id text primary key check (id ~ '^(head|top|bottom|feet|neck|hands|held)-[a-z_]{1,24}$'),
  slot text not null generated always as (split_part(id, '-', 1)) stored,
  country text not null check (country in ('ph', 'th', 'kh', 'id')),
  how text not null check (how in ('free', 'gold', 'buy', 'box')),
  price integer check (price between 1 and 500),
  gold_step integer check (gold_step between 1 and 100),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((how = 'buy') = (price is not null)),
  check ((how = 'gold') = (gold_step is not null))
);
insert into public.dress_pieces (id, country, how, price, gold_step, sort) values
  ('head-ph_flowers', 'ph', 'free', null, null, 101), ('head-ph_tubao', 'ph', 'buy', 10, null, 102),
  ('head-ph_salakot', 'ph', 'buy', 12, null, 103), ('head-th_garland', 'th', 'box', null, null, 111),
  ('head-th_chada', 'th', 'gold', null, 10, 112), ('head-kh_mokot', 'kh', 'box', null, null, 121),
  ('head-id_udeng', 'id', 'buy', 12, null, 131), ('head-id_blangkon', 'id', 'buy', 14, null, 132),
  ('head-id_flowers', 'id', 'box', null, null, 133),
  ('top-ph_camisa', 'ph', 'free', null, null, 201), ('top-ph_kimona', 'ph', 'buy', 12, null, 202),
  ('top-ph_barong', 'ph', 'buy', 28, null, 203), ('top-ph_baro', 'ph', 'buy', 30, null, 204),
  ('top-th_blouse', 'th', 'buy', 18, null, 211), ('top-th_sabai', 'th', 'buy', 22, null, 212),
  ('top-kh_sbai', 'kh', 'buy', 18, null, 221), ('top-kh_blouse', 'kh', 'box', null, null, 222),
  ('top-id_batik_shirt', 'id', 'buy', 16, null, 231), ('top-id_kebaya', 'id', 'buy', 20, null, 232),
  ('top-id_kebaya_white', 'id', 'buy', 22, null, 233), ('top-id_bali_kebaya', 'id', 'buy', 24, null, 234),
  ('bottom-ph_saya', 'ph', 'free', null, null, 301), ('bottom-ph_trousers', 'ph', 'buy', 8, null, 302),
  ('bottom-ph_patadyong', 'ph', 'buy', 10, null, 303), ('bottom-ph_malong', 'ph', 'buy', 14, null, 304),
  ('bottom-th_fisher', 'th', 'buy', 10, null, 311), ('bottom-th_chongkraben', 'th', 'buy', 16, null, 312),
  ('bottom-th_phasin', 'th', 'buy', 18, null, 313), ('bottom-kh_hol', 'kh', 'buy', 20, null, 321),
  ('bottom-kh_sampot', 'kh', 'buy', 22, null, 322), ('bottom-id_sarong', 'id', 'buy', 14, null, 331),
  ('bottom-id_kamen', 'id', 'buy', 20, null, 332), ('bottom-id_songket', 'id', 'buy', 26, null, 333),
  ('feet-ph_tsinelas', 'ph', 'free', null, null, 401), ('feet-abaca_sandals', 'ph', 'buy', 8, null, 402),
  ('feet-ph_bakya', 'ph', 'buy', 10, null, 403),
  ('neck-ph_tamborin', 'ph', 'gold', null, 1, 501), ('neck-th_malai', 'th', 'buy', 12, null, 511),
  ('neck-kh_krama', 'kh', 'buy', 8, null, 521),
  ('hands-pearls', 'ph', 'box', null, null, 601), ('hands-th_belt', 'th', 'gold', null, 5, 611),
  ('hands-th_nails', 'th', 'box', null, null, 612), ('hands-kh_armlets', 'kh', 'box', null, null, 621),
  ('hands-gold_bangles', 'id', 'gold', null, 3, 631), ('hands-gold_rings', 'id', 'box', null, null, 632),
  ('held-ph_abaniko', 'ph', 'buy', 8, null, 701), ('held-ph_bayong', 'ph', 'buy', 10, null, 702),
  ('held-ph_parol', 'ph', 'box', null, null, 703), ('held-th_umbrella', 'th', 'buy', 18, null, 711),
  ('held-id_angklung', 'id', 'buy', 14, null, 731)
on conflict (id) do nothing;

-- Bought or out of a box. Free and gold pieces never have a row.
create table if not exists public.dress_owned (
  user_id uuid not null references public.users(id) on delete cascade,
  piece_id text not null references public.dress_pieces(id),
  got text not null check (got in ('buy', 'box')),
  buy_id uuid not null default gen_random_uuid() unique,
  price bigint not null check (price >= 0),                 -- what was paid, in ledger units (a box: 0)
  request_key uuid,
  got_at timestamptz not null default now(),
  primary key (user_id, piece_id)
);
create unique index if not exists dress_owned_request_key on public.dress_owned (user_id, request_key) where request_key is not null;

create table if not exists public.dress_worn (
  user_id uuid not null references public.users(id) on delete cascade,
  slot text not null check (slot in ('head', 'top', 'bottom', 'feet', 'neck', 'hands', 'held')),
  piece_id text not null references public.dress_pieces(id),
  worn_at timestamptz not null default now(),
  primary key (user_id, slot),
  check (split_part(piece_id, '-', 1) = slot)
);

create table if not exists public.dress_names (
  user_id uuid primary key references public.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 14),
  named_at timestamptz not null default now()
);

-- One row per opened box: the n-th for stars, or the week (its Monday as yyyymmdd).
create table if not exists public.dress_boxes (
  user_id uuid not null references public.users(id) on delete cascade,
  reason text not null check (reason in ('stars', 'week')),
  number integer not null check (number > 0),
  id uuid not null default gen_random_uuid() unique,
  piece_id text references public.dress_pieces(id),
  points integer not null default 0 check (points >= 0),
  opened_at timestamptz not null default now(),
  primary key (user_id, reason, number),
  check ((piece_id is null) = (points > 0))
);

alter table public.dress_pieces enable row level security;
alter table public.dress_owned enable row level security;
alter table public.dress_worn enable row level security;
alter table public.dress_names enable row level security;
alter table public.dress_boxes enable row level security;
revoke all on public.dress_pieces, public.dress_owned, public.dress_worn, public.dress_names, public.dress_boxes from public, anon, authenticated;

-- Is the dressing room on for this person? Read as the wardrobe's switch is: anything unreadable = no; spending must be on.
create or replace function app_private.dress_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting('dress');
begin
  if p_user is null then
    return false;
  end if;
  if not (case v
            when 'on' then true
            when 'test' then lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('dress_test_user_ids'), '\s', '', 'g')), ','))
            else false end) then
    return false;
  end if;
  return app_private.pe_on('pandesal_spend', p_user);
end;
$function$;

-- Her longest run of on-time payments: what get_my_rewards().streak.best says.
create or replace function app_private.dress_best(p_user uuid)
returns integer language sql stable security definer set search_path to '' as $function$
  select coalesce((app_private.repay_reward_preview(p_user)->>'best')::integer, 0);
$function$;

-- Is this piece hers? (The streak is only read for a gold piece.)
create or replace function app_private.dress_has(p_user uuid, p_piece text)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  p public.dress_pieces%rowtype;
begin
  select * into p from public.dress_pieces d where d.id = p_piece and d.active;
  if not found then
    return false;
  end if;
  return case p.how
    when 'free' then true
    when 'gold' then app_private.dress_best(p_user) >= p.gold_step
    else exists (select 1 from public.dress_owned o where o.user_id = p_user and o.piece_id = p_piece) end;
end;
$function$;

-- What she wears: {slot: piece}, only pieces that are hers and still in the catalogue.
create or replace function app_private.dress_worn_at(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_object_agg(w.slot, w.piece_id), '{}'::jsonb)
  from public.dress_worn w where w.user_id = p_user and app_private.dress_has(p_user, w.piece_id);
$function$;

-- The boxes she has earned, each once: (reason, number).
create or replace function app_private.dress_boxes_earned(p_user uuid, p_now timestamptz)
returns table (reason text, number integer) language plpgsql stable security definer set search_path to '' as $function$
declare
  v_from date;
begin
  return query
    select 'stars'::text, g from generate_series(1, (
      select (count(*) / 10)::integer from public.rush_earned e where e.user_id = p_user and e.level is not null)) g;
  begin
    v_from := date_trunc('week', app_private.pe_setting('dress_boxes_from')::date)::date;
  exception when others then
    return;                                                     -- no readable start: no week boxes
  end;
  return query
    select 'week'::text, to_char(x.mon, 'YYYYMMDD')::integer
    from (select date_trunc('week', d)::date as mon from app_private.daily_active_days(p_user, v_from, app_private.pe_day(p_now)) d) x
    group by x.mon having count(*) >= 5;
end;
$function$;

create or replace function app_private.dress_boxes_waiting(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select count(*)::integer from app_private.dress_boxes_earned(p_user, p_now) e
  where not exists (select 1 from public.dress_boxes b where b.user_id = p_user and b.reason = e.reason and b.number = e.number);
$function$;

-- The whole page in one read (nothing is written, no lock is taken).
--   pieces  [{id, slot, country, how, price, gold, owned}], in the order of the page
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
    'pieces', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'slot', p.slot, 'country', p.country, 'how', p.how, 'price', p.price, 'gold', p.gold_step,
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

-- Put a piece on, or (null) take off what is there. One piece per place; the other places stay as they are.
-- Refuses: off, too_fast, unknown_piece (not of this place, or not in the catalogue), not_owned.
create or replace function app_private.dress_wear_at(p_user uuid, p_slot text, p_piece text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_wear', 60, 1000) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if p_slot is null or p_slot not in ('head', 'top', 'bottom', 'feet', 'neck', 'hands', 'held') then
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
    insert into public.dress_worn (user_id, slot, piece_id, worn_at) values (p_user, p_slot, p_piece, p_now)
    on conflict (user_id, slot) do update set piece_id = excluded.piece_id, worn_at = excluded.worn_at;
  end if;
  return jsonb_build_object('ok', true, 'worn', app_private.dress_worn_at(p_user));
end;
$function$;

-- A whole outfit at once ("Surprise me"): {slot: piece}; a place not in it is bare. One piece that is not hers refuses it all.
create or replace function app_private.dress_wear_all_at(p_user uuid, p_outfit jsonb, p_now timestamptz)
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
  delete from public.dress_worn w where w.user_id = p_user and (p_outfit->>w.slot) is null;
  insert into public.dress_worn (user_id, slot, piece_id, worn_at)
  select p_user, e.key, e.value, p_now from jsonb_each_text(p_outfit) e where e.value is not null
  on conflict (user_id, slot) do update set piece_id = excluded.piece_id, worn_at = excluded.worn_at;
  return jsonb_build_object('ok', true, 'worn', app_private.dress_worn_at(p_user));
end;
$function$;

-- Buy one piece with "to spend": wardrobe_buy_at's refusals, lock and repeated key. Refuses (nothing taken, nothing written):
-- off, unknown_piece (also a free, gold or box-only piece), too_fast, not_now, owned, short (+ need). The same request key
-- again answers the first purchase with repeat: true and takes nothing.
create or replace function app_private.dress_buy_at(p_user uuid, p_piece text, p_key uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
  v_price integer;
  v_units bigint;
  v_id uuid := gen_random_uuid();
  v_prev record;
begin
  if p_key is not null then
    select o.piece_id, o.price into v_prev from public.dress_owned o where o.user_id = p_user and o.request_key = p_key;
    if found then
      return jsonb_build_object('ok', true, 'piece', v_prev.piece_id, 'price', floor(v_prev.price / 1000000.0),
        'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0), 'repeat', true);
    end if;
  end if;
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select d.price into v_price from public.dress_pieces d where d.id = p_piece and d.active and d.how = 'buy';
  if v_price is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_piece');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_buy', 10, 60) then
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
    select o.piece_id, o.price into v_prev from public.dress_owned o where o.user_id = p_user and o.request_key = p_key;
    if found then
      return jsonb_build_object('ok', true, 'piece', v_prev.piece_id, 'price', floor(v_prev.price / 1000000.0),
        'to_spend', floor(v_bal / 1000000.0), 'repeat', true);
    end if;
  end if;
  if exists (select 1 from public.dress_owned o where o.user_id = p_user and o.piece_id = p_piece) then
    return jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  v_units := app_private.pe_units(v_price);
  if v_bal < v_units then
    return jsonb_build_object('ok', false, 'reason', 'short', 'need', v_price - floor(v_bal / 1000000.0));
  end if;
  v_bal := app_private.pandesal_post(p_user, 'spend', -v_units, 'dress', v_id, p_piece, p_now);
  insert into public.dress_owned (user_id, piece_id, got, buy_id, price, request_key, got_at)
  values (p_user, p_piece, 'buy', v_id, v_units, p_key, p_now);
  return jsonb_build_object('ok', true, 'piece', p_piece, 'price', v_price, 'to_spend', floor(v_bal / 1000000.0), 'repeat', false);
end;
$function$;

-- Her Moodeng's name: letters, spaces, apostrophes and hyphens, 2 to 14, starting with a letter; empty = no name.
-- Refuses: off, too_fast, bad_name.
create or replace function app_private.dress_name_at(p_user uuid, p_name text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v text := btrim(regexp_replace(replace(coalesce(p_name, ''), U&'\2019', ''''), '\s+', ' ', 'g'));
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_name', 10, 60) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if v = '' then
    delete from public.dress_names n where n.user_id = p_user;
    return jsonb_build_object('ok', true, 'name', null);
  end if;
  if v !~ U&'^[A-Za-z\00C0-\00D6\00D8-\00F6\00F8-\00FF][A-Za-z\00C0-\00D6\00D8-\00F6\00F8-\00FF'' -]{1,13}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_name');
  end if;
  insert into public.dress_names (user_id, name, named_at) values (p_user, v, p_now)
  on conflict (user_id) do update set name = excluded.name, named_at = excluded.named_at;
  return jsonb_build_object('ok', true, 'name', v);
end;
$function$;

-- Open one waiting box (the stars' first, then the oldest week). One transaction under her row lock: pick, give, write down.
-- Refuses: off, too_fast, not_now (account not approved / paused by the team), none (no box waits).
create or replace function app_private.dress_box_open_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
  v_box record;
  v_id uuid := gen_random_uuid();
  v_piece text;
  v_points integer := 0;
begin
  if not app_private.dress_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'dress_box', 20, 200) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);          -- the borrower's row lock: two taps open two boxes or one, never one twice
  if v_bal is null then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select e.reason, e.number into v_box from app_private.dress_boxes_earned(p_user, p_now) e
  where not exists (select 1 from public.dress_boxes b where b.user_id = p_user and b.reason = e.reason and b.number = e.number)
  order by e.reason, e.number limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'none');
  end if;
  select d.id into v_piece from public.dress_pieces d
  where d.active and d.how in ('buy', 'box')
    and not exists (select 1 from public.dress_owned o where o.user_id = p_user and o.piece_id = d.id)
  order by random() limit 1;
  if v_piece is null then
    v_points := 5;
    v_bal := app_private.pandesal_post(p_user, 'adjust', app_private.pe_units(v_points), 'dress_box', v_id, 'every piece is hers', p_now);
  else
    insert into public.dress_owned (user_id, piece_id, got, buy_id, price, got_at) values (p_user, v_piece, 'box', v_id, 0, p_now);
  end if;
  insert into public.dress_boxes (user_id, reason, number, id, piece_id, points, opened_at)
  values (p_user, v_box.reason, v_box.number, v_id, v_piece, v_points, p_now);
  return jsonb_build_object('ok', true, 'piece', v_piece, 'points', v_points, 'to_spend', floor(v_bal / 1000000.0),
    'waiting', app_private.dress_boxes_waiting(p_user, p_now));
end;
$function$;

-- ── what the app calls ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.my_dress()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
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
  return jsonb_build_object('ok', true, 'worn', app_private.dress_worn_at(auth.uid()));
end;
$function$;

create or replace function public.dress_wear(p_slot text, p_piece text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_wear_at(auth.uid(), p_slot, p_piece, now());
end;
$function$;

create or replace function public.dress_wear_all(p_outfit jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_wear_all_at(auth.uid(), p_outfit, now());
end;
$function$;

create or replace function public.dress_buy(p_piece text, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_buy_at(auth.uid(), p_piece, p_key, now());
end;
$function$;

create or replace function public.dress_name(p_name text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_name_at(auth.uid(), p_name, now());
end;
$function$;

create or replace function public.dress_box_open()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.dress_box_open_at(auth.uid(), now());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.dress_on(uuid) from public, anon, authenticated;
revoke all on function app_private.dress_best(uuid) from public, anon, authenticated;
revoke all on function app_private.dress_has(uuid, text) from public, anon, authenticated;
revoke all on function app_private.dress_worn_at(uuid) from public, anon, authenticated;
revoke all on function app_private.dress_boxes_earned(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_boxes_waiting(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_wear_at(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_wear_all_at(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_buy_at(uuid, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_name_at(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function app_private.dress_box_open_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.my_dress() from public, anon;
revoke all on function public.my_dress_look() from public, anon;
revoke all on function public.dress_wear(text, text) from public, anon;
revoke all on function public.dress_wear_all(jsonb) from public, anon;
revoke all on function public.dress_buy(text, uuid) from public, anon;
revoke all on function public.dress_name(text) from public, anon;
revoke all on function public.dress_box_open() from public, anon;
grant execute on function public.my_dress() to authenticated;
grant execute on function public.my_dress_look() to authenticated;
grant execute on function public.dress_wear(text, text) to authenticated;
grant execute on function public.dress_wear_all(jsonb) to authenticated;
grant execute on function public.dress_buy(text, uuid) to authenticated;
grant execute on function public.dress_name(text) to authenticated;
grant execute on function public.dress_box_open() to authenticated;

notify pgrst, 'reload schema';

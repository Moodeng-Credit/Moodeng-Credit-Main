-- Moodeng's wardrobe (2026-12-01, owner decision): a place to spend "Pandesal to spend" that NEVER touches the
-- credit limit, so points keep their value after the month's limit growth is used up. Eight outfits; buy one
-- once and own it for good; wear one at a time (or none). The worn outfit shows Moodeng dressed on the
-- dashboard. Points only: nothing here is bought with money or pays money out.
--
-- Switch: telegram_bot_settings 'wardrobe' = off | test | on (default off; test = the ids in
-- wardrobe_test_user_ids). It also needs 'pandesal_spend' on for the person. Indonesia (users.market = 'ID')
-- never gets it. Off = every RPC answers {ok:false, reason:'off'} and writes nothing.
--
-- Tables (no borrower grants, no policies: only the functions below and the service role):
--   wardrobe_items  the catalogue (config): id, price in whole Pandesal, sort order, active. Seeded once
--                   (on conflict do nothing: a price the team changed is never overwritten by a re-run).
--                   A price can also be set without SQL: pandesal_economy -> wardrobe -> prices -> {id: n},
--                   clamped to 5..500 (app_private.wardrobe_price).
--   wardrobe_owned  (user, item) bought_at, what was paid, the client's request key, the ledger row's ref.
--   wardrobe_worn   one row per person: the item they wear. Its foreign key points at wardrobe_owned, so
--                   nobody can wear what they do not own. (Not a column on public.users: borrowers can update
--                   their own users row, and users has BEFORE UPDATE triggers that are not column-scoped.)
-- Spending goes through the existing Pandesal ledger only: app_private.pandesal_sync (the borrower's row lock,
-- the same lock as every Pandesal writer) then app_private.pandesal_post(kind 'spend', ref_type 'wardrobe',
-- ref_id = the purchase id). Nothing here reads or writes cs, the limit tables, the points ("earned") tables
-- or the ladder. The only reader of ledger 'spend' rows elsewhere is the analytics view user_engagement
-- (pandesal_spent), which is where a wardrobe purchase belongs.
-- Rate limits (app_private.flood_guard_take, 20261130170500_flood_guard.sql): buy 10 a minute / 60 a day,
-- wear 20 a minute / 300 a day per person. A repeated request key is answered before the limit is counted.
--
-- APPLY ORDER: after 20261130150500_pandesal_economy_ledger.sql and 20261130170500_flood_guard.sql.
-- Safe to run more than once.
-- ROLLBACK: set 'wardrobe' to off (the app then shows nothing). Tables can stay. To remove entirely:
--   drop function public.my_wardrobe(), public.wardrobe_buy(text, uuid), public.wardrobe_wear(text),
--   app_private.wardrobe_at(uuid, timestamptz), app_private.wardrobe_buy_at(uuid, text, uuid, timestamptz),
--   app_private.wardrobe_wear_at(uuid, text, timestamptz), app_private.wardrobe_price(text),
--   app_private.wardrobe_on(uuid); drop table public.wardrobe_worn, public.wardrobe_owned, public.wardrobe_items;
--   delete the two settings rows. Pandesal already spent stays spent (ledger rows are history).
-- Tests: supabase/tests/moodeng_wardrobe.test.sql.

insert into public.telegram_bot_settings (key, value) values ('wardrobe', 'off'), ('wardrobe_test_user_ids', '')
on conflict (key) do nothing;

create table if not exists public.wardrobe_items (
  id text primary key check (id ~ '^[a-z_]{1,24}$'),
  price integer not null check (price between 1 and 1000),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.wardrobe_items (id, price, sort) values
  ('salakot', 20, 1), ('jeepney', 25, 2), ('crown', 25, 3), ('chef', 30, 4),
  ('raincoat', 35, 5), ('jersey', 40, 6), ('barong', 50, 7), ('gradcap', 60, 8)
on conflict (id) do nothing;

create table if not exists public.wardrobe_owned (
  user_id uuid not null references public.users(id) on delete cascade,
  item_id text not null references public.wardrobe_items(id),
  buy_id uuid not null default gen_random_uuid() unique,
  price bigint not null check (price > 0),
  request_key uuid,
  bought_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
create unique index if not exists wardrobe_owned_request_key on public.wardrobe_owned (user_id, request_key) where request_key is not null;

create table if not exists public.wardrobe_worn (
  user_id uuid primary key references public.users(id) on delete cascade,
  item_id text not null,
  worn_at timestamptz not null default now(),
  foreign key (user_id, item_id) references public.wardrobe_owned (user_id, item_id) on delete cascade
);

alter table public.wardrobe_items enable row level security;
alter table public.wardrobe_owned enable row level security;
alter table public.wardrobe_worn enable row level security;
revoke all on public.wardrobe_items, public.wardrobe_owned, public.wardrobe_worn from public, anon, authenticated;

-- Is the wardrobe on for this person? Its own switch (app_private.pe_on has a fixed feature list) read the same
-- way: off / anything unreadable = no; test = the listed ids; never Indonesia; and spending must be on.
create or replace function app_private.wardrobe_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.pe_setting('wardrobe');
begin
  if p_user is null then
    return false;
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    return false;
  end if;
  if not (case v
            when 'on' then true
            when 'test' then lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('wardrobe_test_user_ids'), '\s', '', 'g')), ','))
            else false end) then
    return false;
  end if;
  return app_private.pe_on('pandesal_spend', p_user);
end;
$function$;

-- An item's price in whole Pandesal: pandesal_economy.wardrobe.prices.<id> if set (clamped 5..500), else the
-- catalogue's. Null for an unknown or inactive item.
create or replace function app_private.wardrobe_price(p_item text)
returns integer language sql stable security definer set search_path to '' as $function$
  select app_private.pe_int(app_private.pe_cfg()->'wardrobe'->'prices'->>i.id, least(greatest(i.price, 5), 500), 5, 500)
  from public.wardrobe_items i where i.id = p_item and i.active;
$function$;

-- The shelf: every active item with its price and whether it is owned / worn, and "to spend" (read only:
-- nothing is written, no lock is taken).
create or replace function app_private.wardrobe_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_worn text;
begin
  if not app_private.wardrobe_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select w.item_id into v_worn from public.wardrobe_worn w
  join public.wardrobe_items i on i.id = w.item_id and i.active
  where w.user_id = p_user;
  return jsonb_build_object('ok', true,
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0),
    'worn', v_worn,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'price', app_private.wardrobe_price(i.id),
               'owned', o.user_id is not null, 'worn', i.id = v_worn) order by i.sort, i.id)
      from public.wardrobe_items i
      left join public.wardrobe_owned o on o.user_id = p_user and o.item_id = i.id
      where i.active), '[]'::jsonb));
end;
$function$;

-- Buy one item with "to spend". Refuses (nothing taken, nothing written): off, unknown_item, too_fast,
-- not_now (account not approved / paused by the team), owned (already theirs), short (+ need). The same
-- request key again answers the first purchase with repeat: true and takes nothing.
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
  if v_price is null then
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

-- Wear an owned item (null = no outfit). Refuses: off, too_fast, not_owned.
create or replace function app_private.wardrobe_wear_at(p_user uuid, p_item text, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if not app_private.wardrobe_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(p_user, 'wardrobe_wear', 20, 300) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  if p_item is null then
    delete from public.wardrobe_worn w where w.user_id = p_user;
    return jsonb_build_object('ok', true, 'worn', null);
  end if;
  if not exists (select 1 from public.wardrobe_owned o join public.wardrobe_items i on i.id = o.item_id and i.active
                 where o.user_id = p_user and o.item_id = p_item) then
    return jsonb_build_object('ok', false, 'reason', 'not_owned');
  end if;
  insert into public.wardrobe_worn (user_id, item_id, worn_at) values (p_user, p_item, p_now)
  on conflict (user_id) do update set item_id = excluded.item_id, worn_at = excluded.worn_at;
  return jsonb_build_object('ok', true, 'worn', p_item);
end;
$function$;

create or replace function public.my_wardrobe()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.wardrobe_at(auth.uid(), now());
end;
$function$;

create or replace function public.wardrobe_buy(p_item text, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.wardrobe_buy_at(auth.uid(), p_item, p_key, now());
end;
$function$;

create or replace function public.wardrobe_wear(p_item text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.wardrobe_wear_at(auth.uid(), p_item, now());
end;
$function$;

revoke all on function app_private.wardrobe_on(uuid) from public, anon, authenticated;
revoke all on function app_private.wardrobe_price(text) from public, anon, authenticated;
revoke all on function app_private.wardrobe_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.wardrobe_buy_at(uuid, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.wardrobe_wear_at(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.my_wardrobe() from public, anon;
revoke all on function public.wardrobe_buy(text, uuid) from public, anon;
revoke all on function public.wardrobe_wear(text) from public, anon;
grant execute on function public.my_wardrobe() to authenticated;
grant execute on function public.wardrobe_buy(text, uuid) to authenticated;
grant execute on function public.wardrobe_wear(text) to authenticated;

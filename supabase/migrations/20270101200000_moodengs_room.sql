-- Moodeng's room (2027-01-01): things for her room, bought once with "Pandesal to spend" and kept for good. Points
-- only: nothing here is bought with money, pays money out, or touches the credit limit.
--
-- The room's things are rows of the SAME catalogue as her outfits (wardrobe_items) with place = 'room', so a purchase is
-- a wardrobe purchase in every way: public.wardrobe_buy / app_private.wardrobe_buy_at are NOT changed (request key,
-- the borrower's row lock, pandesal_post, the refusals, the rate limit, the same switch 'wardrobe').
--
-- Changed here:
--   wardrobe_items.place         new column, 'wear' (every existing row) | 'room'
--   app_private.wardrobe_at      REPLACED (from 20261201203000): 'items' lists only place 'wear', as it always did; new
--                                key 'room' = the active room things [{id, price, owned}]. An app that does not know
--                                'room' ignores it.
--   app_private.wardrobe_wear_at REPLACED (from 20261201203000): only a 'wear' thing can be worn (a room thing answers
--                                not_owned)
-- Events need nothing: screen_event takes any kind (room_open, room_pick, room_buy) and the keys item / ok / reason / count.
--
-- APPLY ORDER: after 20261201203000_moodeng_wardrobe.sql. Before or after the web release: without it the page shows
-- no room. Safe to run more than once (a price the team changed is never overwritten).
-- ROLLBACK: update public.wardrobe_items set active = false where place = 'room'; (the room is gone from the app; what
-- people bought stays theirs and comes back with active = true).
-- Tests: supabase/tests/moodengs_room.test.sql.

alter table public.wardrobe_items add column if not exists place text not null default 'wear';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'wardrobe_items_place_check' and conrelid = 'public.wardrobe_items'::regclass) then
    alter table public.wardrobe_items add constraint wardrobe_items_place_check check (place in ('wear', 'room'));
  end if;
end $$;

insert into public.wardrobe_items (id, price, sort, place) values
  ('mat', 8, 101, 'room'), ('sampaguita', 10, 102, 'room'), ('plant', 12, 103, 'room'), ('curtains', 15, 104, 'room'),
  ('fan', 18, 105, 'room'), ('radio', 20, 106, 'room'), ('capiz', 25, 107, 'room'), ('rattan', 30, 108, 'room'),
  ('painting', 35, 109, 'room'), ('fishbowl', 45, 110, 'room')
on conflict (id) do nothing;

-- The shelf and the room: every active thing with its price and whether it is owned (outfits: also worn), and "to
-- spend" (read only: nothing is written, no lock is taken).
create or replace function app_private.wardrobe_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_worn text;
begin
  if not app_private.wardrobe_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select w.item_id into v_worn from public.wardrobe_worn w
  join public.wardrobe_items i on i.id = w.item_id and i.active and i.place = 'wear'
  where w.user_id = p_user;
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
      select jsonb_agg(jsonb_build_object('id', i.id, 'price', app_private.wardrobe_price(i.id),
               'owned', o.user_id is not null) order by i.sort, i.id)
      from public.wardrobe_items i
      left join public.wardrobe_owned o on o.user_id = p_user and o.item_id = i.id
      where i.active and i.place = 'room'), '[]'::jsonb));
end;
$function$;

-- Wear an owned outfit (null = no outfit). Refuses: off, too_fast, not_owned (also for a thing of the room).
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
  if not exists (select 1 from public.wardrobe_owned o join public.wardrobe_items i on i.id = o.item_id and i.active and i.place = 'wear'
                 where o.user_id = p_user and o.item_id = p_item) then
    return jsonb_build_object('ok', false, 'reason', 'not_owned');
  end if;
  insert into public.wardrobe_worn (user_id, item_id, worn_at) values (p_user, p_item, p_now)
  on conflict (user_id) do update set item_id = excluded.item_id, worn_at = excluded.worn_at;
  return jsonb_build_object('ok', true, 'worn', p_item);
end;
$function$;

revoke all on function app_private.wardrobe_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.wardrobe_wear_at(uuid, text, timestamptz) from public, anon, authenticated;

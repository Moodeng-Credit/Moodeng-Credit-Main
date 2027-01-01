-- The zoo gift (2027-01-03): each time her run of on-time payments reaches 5, 10, 15 ... the company gives $5, in her Moodeng's
-- name, to the zoo where the real Moo Deng lives. A thank-you she can see and share.
--
-- NO MONEY MOVES HERE, and nothing is hers to spend. This only keeps a list of gifts the company owes; a person on the team pays
-- by hand and marks the gift as sent (admin_zoo_gift_sent). It READS app_private.repay_streak(user), the count behind the trophy
-- shelf, and nothing else about loans: no trigger, and no loan, payment, wallet, limit or reward function is changed.
--
-- SWITCH: telegram_bot_settings 'zoo_gift' = off | test | on (OFF here; test = the ids in zoo_gift_test_user_ids). It also needs
-- 'pandesal_spend' on for the person, like the dressing room. Off = {ok:false, on:false, reason:'off'} and nothing is written.
-- Settings 'zoo_gift_every' (5 payments in a row) and 'zoo_gift_usd' (5 whole dollars).
--
-- WHEN A GIFT IS EARNED (my_zoo_gift, at most one a call): her current run reaches the next multiple of zoo_gift_every after the
-- last one given in this run. A new run starts again at the first multiple. That a run is over is seen when her current run is
-- 1 or more, shorter than what the last gift was given for, while her longest run still holds that length. (0 says nothing: an open
-- late loan reads 0 for a while. A shorter longest run is a loan taken out of the count, not a new run.) So 7 = 1, 10 = 2,
-- 5 then broken then 5 again = 2, 4 broken 4 = 0. A whole new run she never opened the app in is not seen: too few, never too many.
--
-- NEW table public.zoo_gifts (row level security on, no policies, no grants). NEW functions: my_zoo_gift(), zoo_gift_seen()
-- (signed-in), admin_zoo_gifts(), admin_zoo_gift_sent(id) (admins only), app_private.zoo_gift_on / zoo_gift_at.
-- Rate limits (flood_guard_take): read 30 a minute / 1000 a day, seen 10 / 100.
-- APPLY after 20261130170500 (flood guard), 20261118121000 (repay_streak) and 20270102160000 (dress_names). Safe to run twice.
-- WAY BACK: set 'zoo_gift' to 'off' (the line, the card and the keepsake are gone, the team's list stays). All of it:
--   drop function public.my_zoo_gift(), public.zoo_gift_seen(), public.admin_zoo_gifts(), public.admin_zoo_gift_sent(uuid),
--   app_private.zoo_gift_at(uuid), app_private.zoo_gift_on(uuid); drop table public.zoo_gifts (first see what is still owed);
--   and the four settings rows.
-- Tests: supabase/tests/zoo_gift.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('zoo_gift', 'off'), ('zoo_gift_test_user_ids', ''), ('zoo_gift_every', '5'), ('zoo_gift_usd', '5')
on conflict (key) do nothing;

create table if not exists public.zoo_gifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  step integer not null check (step >= 1),
  streak_at integer not null check (streak_at >= 1),
  usd integer not null check (usd between 1 and 100),
  moodeng_name text,
  earned_at timestamptz not null default now(),
  run_over boolean not null default false,
  status text not null default 'owed' check (status in ('owed', 'sent')),
  sent_at timestamptz,
  sent_by uuid,
  seen_at timestamptz,
  unique (user_id, step),
  check ((status = 'sent') = (sent_at is not null))
);
comment on table public.zoo_gifts is 'Gifts to the zoo the company owes, one for every 5 on-time payments in a row. Paid by hand.';
comment on column public.zoo_gifts.streak_at is 'The run of on-time payments this gift is for: 5, 10, 15 ...';
comment on column public.zoo_gifts.run_over is 'Seen: that run has ended, a later gift counts from the start of a new one.';
alter table public.zoo_gifts enable row level security;
revoke all on public.zoo_gifts from public, anon, authenticated;

create or replace function app_private.zoo_gift_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
begin
  if p_user is null then
    return false;
  end if;
  if not (case app_private.pe_setting('zoo_gift')
            when 'on' then true
            when 'test' then lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.pe_setting('zoo_gift_test_user_ids'), '\s', '', 'g')), ','))
            else false end) then
    return false;
  end if;
  return app_private.pe_on('pandesal_spend', p_user);
end;
$function$;

create or replace function app_private.zoo_gift_at(p_user uuid)
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_every integer := app_private.pe_int(app_private.pe_setting('zoo_gift_every'), 5, 1, 100);
  v_current integer;
  v_best integer;
  v_next integer;
  g public.zoo_gifts%rowtype;
begin
  if not app_private.zoo_gift_on(p_user) then
    return jsonb_build_object('ok', false, 'on', false, 'reason', 'off');
  end if;
  -- (its row lock also lets two calls of one person go one after the other)
  if not app_private.flood_guard_take(p_user, 'zoo_gift', 30, 1000) then
    return jsonb_build_object('ok', false, 'on', true, 'reason', 'too_fast');
  end if;
  select coalesce(r.current_streak, 0), coalesce(r.best_streak, 0) into v_current, v_best from app_private.repay_streak(p_user) r;
  select * into g from public.zoo_gifts z where z.user_id = p_user order by z.step desc limit 1;

  if g.id is not null and not g.run_over and v_current >= 1 and v_current < g.streak_at and v_best >= g.streak_at then
    update public.zoo_gifts z set run_over = true where z.id = g.id;
    g.run_over := true;
  end if;
  v_next := (case when g.id is null or g.run_over then 0 else g.streak_at / v_every end + 1) * v_every;

  if v_current >= v_next then
    insert into public.zoo_gifts (user_id, step, streak_at, usd, moodeng_name)
    values (p_user, coalesce(g.step, 0) + 1, v_next, app_private.pe_int(app_private.pe_setting('zoo_gift_usd'), 5, 1, 100),
            (select n.name from public.dress_names n where n.user_id = p_user))
    on conflict (user_id, step) do nothing;
    select * into g from public.zoo_gifts z where z.user_id = p_user order by z.step desc limit 1;
    v_next := (g.streak_at / v_every + 1) * v_every;
  end if;

  return jsonb_build_object('ok', true, 'on', true, 'every', v_every, 'current', v_current, 'to_go', greatest(v_next - v_current, 0),
    'gifts', coalesce(g.step, 0),
    'newest', case when g.id is null then null else jsonb_build_object('step', g.step, 'status', g.status, 'seen', g.seen_at is not null,
      'usd', g.usd, 'name', g.moodeng_name) end);
end;
$function$;

create or replace function public.my_zoo_gift()
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.zoo_gift_at(auth.uid());
end;
$function$;

-- She closed the card: it does not come by itself again.
create or replace function public.zoo_gift_seen()
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not app_private.zoo_gift_on(auth.uid()) then
    return jsonb_build_object('ok', false, 'on', false, 'reason', 'off');
  end if;
  if not app_private.flood_guard_take(auth.uid(), 'zoo_gift_seen', 10, 100) then
    return jsonb_build_object('ok', false, 'on', true, 'reason', 'too_fast');
  end if;
  update public.zoo_gifts z set seen_at = now()
  where z.user_id = auth.uid() and z.seen_at is null
    and z.step = (select max(n.step) from public.zoo_gifts n where n.user_id = auth.uid());
  return jsonb_build_object('ok', true);
end;
$function$;

-- Admin → Referral codes: owed first, the oldest on top; then the last 200 sent.
create or replace function public.admin_zoo_gifts()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'user_id', x.user_id, 'step', x.step, 'usd', x.usd, 'moodeng_name', x.moodeng_name,
             'earned_at', x.earned_at, 'status', x.status, 'sent_at', x.sent_at) order by x.part, x.n)
    from (
      select z.*, 1 as part, row_number() over (order by z.earned_at, z.id) as n from public.zoo_gifts z where z.status = 'owed'
      union all
      (select z.*, 2, row_number() over (order by z.sent_at desc, z.id) as n from public.zoo_gifts z where z.status = 'sent' order by n limit 200)
    ) x), '[]'::jsonb);
end;
$function$;

-- The team paid it by hand. A second press changes nothing.
create or replace function public.admin_zoo_gift_sent(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_new boolean;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  update public.zoo_gifts z set status = 'sent', sent_at = now(), sent_by = auth.uid() where z.id = p_id and z.status = 'owed';
  v_new := found;
  if not v_new and not exists (select 1 from public.zoo_gifts z where z.id = p_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'already', not v_new);
end;
$function$;

revoke all on function app_private.zoo_gift_on(uuid) from public, anon, authenticated;
revoke all on function app_private.zoo_gift_at(uuid) from public, anon, authenticated;
revoke all on function public.my_zoo_gift() from public, anon;
revoke all on function public.zoo_gift_seen() from public, anon;
revoke all on function public.admin_zoo_gifts() from public, anon;
revoke all on function public.admin_zoo_gift_sent(uuid) from public, anon;
grant execute on function public.my_zoo_gift() to authenticated;
grant execute on function public.zoo_gift_seen() to authenticated;
grant execute on function public.admin_zoo_gifts() to authenticated;
grant execute on function public.admin_zoo_gift_sent(uuid) to authenticated;

notify pgrst, 'reload schema';

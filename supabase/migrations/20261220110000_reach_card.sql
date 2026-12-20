-- "How do we reach you?" card (George 2026-12-20: borrowers ghost us). Asked once over the loan request form: their
-- mobile number (confirmed by an SMS code when it can be), the line they check most, when they are awake, and
-- "our deal" (we message 2 days before payday, you answer within 1 day, ...). It only asks, saves and shows the team:
-- reminders are NOT sent on the chosen line by this change (a later PR). Our SMS sender (UniSMS default sender) sends
-- sign-in codes only, and only to Globe + DITO: the phone is a line for CALLS, and a Smart / TNT / Sun number gets no
-- code (the app saves it as typed with network = 'smart').
--
-- Pieces:
--   users.reach / reach_at                 the answer as one jsonb and when it was given (team only)
--   keep_reach_server_only (trigger)       the app can't write the answer into users itself
--   reach_state() / save_reach()           show the card? / save my own answer (checked here: the phone is not trusted)
--   admin_user_reach(uuid)                 the team's "Reach" block on the person page (admins only)
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   reach_card   off | test | on    test = only accounts with users.is_test
--
-- Safe to run twice. ROLLBACK:
--   drop trigger if exists trg_keep_reach_server_only on public.users;
--   drop function if exists public.reach_state(), public.save_reach(jsonb), public.admin_user_reach(uuid),
--     app_private.reach_card_on(uuid), app_private.keep_reach_server_only();
--   alter table public.users drop column if exists reach, drop column if exists reach_at;

alter table public.users
  add column if not exists reach jsonb,
  add column if not exists reach_at timestamptz;

-- On for this person? 'on' = everyone, 'test' = test accounts only. Never throws.
create or replace function app_private.reach_card_on(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'reach_card'), 'off');
begin
  if p_user is null then return false; end if;
  if v = 'on' then return true; end if;
  if v = 'test' then return coalesce((select u.is_test from public.users u where u.id = p_user), false); end if;
  return false;
exception when others then
  return false;
end;
$$;
revoke all on function app_private.reach_card_on(uuid) from public, anon, authenticated;

-- {show, messenger, whatsapp, phone}: show only with the switch on for them, in the Philippines (SMS codes are +63
-- only), and no answer yet. messenger / whatsapp = the line is confirmed; phone = their confirmed sign-in phone (+63…),
-- so the card shows it with a tick and asks no code.
create or replace function public.reach_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'show', app_private.reach_card_on(u.id) and u.reach_at is null and u.market is distinct from 'ID',
      'messenger', u.messenger_verified_at is not null,
      'whatsapp', u.whatsapp_verified_at is not null,
      'phone', (select '+' || regexp_replace(a.phone, '\D', '', 'g') from auth.users a
                where a.id = u.id and a.phone_confirmed_at is not null and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') ~ '^639[0-9]{9}$'))
    from public.users u where u.id = auth.uid()), jsonb_build_object('show', false));
$$;

-- Save your own answer (signed in). The same shape as validReach in src/lib/reach.ts:
--   prefer          messenger | whatsapp | call    must be a line they have (confirmed Messenger / WhatsApp / a number)
--   awake           day | night
--   phone           +639XXXXXXXXX or null
--   phone_verified  set HERE: true only when it is their confirmed sign-in phone (auth.users), whatever the app says
--   phone_taken     the app saw "already registered", or another account signed in with that number
--   network         'smart' (a Smart / TNT / Sun number: no code was sent) or null
--   deal_at         set HERE: now
-- Returns false when the switch is off for them (nothing saved); raises 22023 on a bad answer.
create or replace function public.save_reach(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_prefer text := p ->> 'prefer';
  v_awake text := p ->> 'awake';
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_digits text;
  v_verified boolean := false;
  v_taken boolean := false;
  v_user public.users%rowtype;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into v_user from public.users u where u.id = v_uid;
  if not found or not app_private.reach_card_on(v_uid) or v_user.market = 'ID' then return false; end if;
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 500
     or v_prefer is null or v_prefer not in ('messenger', 'whatsapp', 'call')
     or v_awake is null or v_awake not in ('day', 'night')
     or (p ? 'phone' and jsonb_typeof(p -> 'phone') not in ('string', 'null'))
     or (p ? 'phone_taken' and jsonb_typeof(p -> 'phone_taken') <> 'boolean')
     or (p ? 'phone_verified' and jsonb_typeof(p -> 'phone_verified') <> 'boolean')
     or (p ? 'network' and jsonb_typeof(p -> 'network') <> 'null' and p ->> 'network' is distinct from 'smart')
     or (p ->> 'network' = 'smart' and v_phone is null) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if v_phone is not null then
    v_digits := regexp_replace(v_phone, '\D', '', 'g');
    if v_phone !~ '^\+?[0-9 ]+$' or v_digits !~ '^639[0-9]{9}$' then raise exception 'bad answer' using errcode = '22023'; end if;
    v_phone := '+' || v_digits;
    v_verified := exists (select 1 from auth.users a where a.id = v_uid and a.phone_confirmed_at is not null
                          and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') = v_digits);
    v_taken := not v_verified and (coalesce((p ->> 'phone_taken')::boolean, false)
               or exists (select 1 from auth.users a where a.id <> v_uid and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') = v_digits));
  end if;
  -- Only a line they have.
  if (v_prefer = 'messenger' and v_user.messenger_verified_at is null)
     or (v_prefer = 'whatsapp' and v_user.whatsapp_verified_at is null)
     or (v_prefer = 'call' and v_phone is null) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  update public.users
     set reach = jsonb_build_object('prefer', v_prefer, 'awake', v_awake, 'phone', v_phone, 'phone_verified', v_verified,
                                    'phone_taken', v_taken, 'network', case when p ->> 'network' = 'smart' and not v_verified then 'smart' end,
                                    'deal_at', now()),
         reach_at = now()
   where id = v_uid;
  return found;
end;
$$;

revoke all on function public.reach_state() from public, anon;
revoke all on function public.save_reach(jsonb) from public, anon;
grant execute on function public.reach_state() to authenticated;
grant execute on function public.save_reach(jsonb) to authenticated;

-- The answer goes in through save_reach only (the "Users can update own data" policy would let the app write it).
create or replace function app_private.keep_reach_server_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.reach := null;
      new.reach_at := null;
    else
      new.reach := old.reach;
      new.reach_at := old.reach_at;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_reach_server_only() from public, anon, authenticated;
drop trigger if exists trg_keep_reach_server_only on public.users;
create trigger trg_keep_reach_server_only
  before insert or update of reach, reach_at on public.users
  for each row execute function app_private.keep_reach_server_only();

-- The team's "Reach" block. Its own call, so admin_user_dossier is not patched again. Admins only.
-- on = the switch is on for this person (the block hides while it is off and nothing was answered).
create or replace function public.admin_user_reach(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'on', app_private.reach_card_on(u.id),
      'reach', u.reach,
      'reach_at', u.reach_at,
      'messenger_verified_at', u.messenger_verified_at,
      'messenger_last_seen', (select max(c.last_seen_at) from public.messenger_contacts c where c.user_id = u.id),
      'whatsapp_verified_at', u.whatsapp_verified_at,
      'sign_in_phone', exists (select 1 from auth.users a where a.id = u.id and a.phone_confirmed_at is not null and coalesce(a.phone, '') <> ''))
    from public.users u where u.id = p_user);
end;
$$;
revoke all on function public.admin_user_reach(uuid) from public, anon;
grant execute on function public.admin_user_reach(uuid) to authenticated;

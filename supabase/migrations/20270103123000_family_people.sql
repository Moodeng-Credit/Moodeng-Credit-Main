-- "Your family", the whole answer (Emma and George 2026-12-29: without who they support, the money left each month is
-- wrong). Who lives with them, who else pays for the home, school costs, and money sent to family somewhere else.
-- Self-reported. Team only on the way out (admin user page, call sheet); nothing here approves, rejects, grades or
-- changes a limit.
--
-- Pieces:
--   users.family / family_at          the answer (shape: src/lib/familyPeople.ts) and when it was given
--   users.family_before               what they had said before (kids, others, when), added each time this card gives other
--                                     numbers: a change is kept (George 2027-01-02, as change_family does for the interview).
--                                     Not in public.family_changes: the team's line there says "Interview", and this is not one.
--   trg_keep_family_server_only       those three are written by save_family_people only: signed in, somebody can change the
--                                     other columns of their own row, and then the checked shape and the kept change would not hold
--   family_people_on()                the switch, also for someone signing up
--   family_people_state()             should the card show, and what we know already (asked once: the card opens with it)
--   save_family_people(jsonb)         checks and saves it; about_kids and about_others get the totals in the same write
--   admin_user_dossier                + family, family_at, family_before (patched in place, after about_others_at)
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   family_people   off | on    this card instead of the two-tap one (family_card)
-- Not shown in the Indonesia market: its amounts are in pesos.

alter table public.users
  add column if not exists family jsonb,
  add column if not exists family_at timestamptz,
  add column if not exists family_before jsonb;

-- Like pay_route (keep_pay_route_server_only): a direct write from the website is put back to what was there.
create or replace function app_private.keep_family_server_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.family := null;
      new.family_at := null;
      new.family_before := null;
    else
      new.family := old.family;
      new.family_at := old.family_at;
      new.family_before := old.family_before;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_family_server_only() from public, anon, authenticated;
create or replace trigger trg_keep_family_server_only
  before insert or update of family, family_at, family_before on public.users
  for each row execute function app_private.keep_family_server_only();

create or replace function public.family_people_on()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'family_people'), 'off') = 'on';
$$;
revoke all on function public.family_people_on() from public;
grant execute on function public.family_people_on() to anon, authenticated;

-- A whole number between two others; anything else (text, 1.5, null) = false.
create or replace function app_private.family_int(p jsonb, p_min int, p_max int)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'number'
              then (p #>> '{}')::numeric = trunc((p #>> '{}')::numeric) and (p #>> '{}')::numeric between p_min and p_max
              else false end;
$$;

-- The same checks as validFamilyPeople in src/lib/familyPeople.ts.
create or replace function app_private.family_ok(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  c_max constant jsonb := '{"kids": 9, "partner": 1, "parents": 4, "others": 9}';
  c_keys constant text[] := array['v', 'home', 'helper', 'away', 'school'];
  v_home jsonb := p -> 'home';
  v_helper jsonb := p -> 'helper';
  v_away jsonb := p -> 'away';
  v_school jsonb := p -> 'school';
  v_row jsonb;
  v_who text;
  v_seen text[] := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'object' or not p ?& c_keys or p - c_keys <> '{}'::jsonb or p -> 'v' <> '1'::jsonb then return false; end if;

  if jsonb_typeof(v_home) <> 'object' or not v_home ?& array['kids', 'partner', 'parents', 'others']
     or v_home - array['kids', 'partner', 'parents', 'others'] <> '{}'::jsonb then return false; end if;
  for v_who in select jsonb_object_keys(c_max) loop
    if not app_private.family_int(v_home -> v_who, 0, (c_max ->> v_who)::int) then return false; end if;
  end loop;

  if jsonb_typeof(v_helper) <> 'null' then
    if jsonb_typeof(v_helper) <> 'object' or not v_helper ?& array['who', 'share'] or v_helper - array['who', 'share'] <> '{}'::jsonb
       or v_home = '{"kids": 0, "partner": 0, "parents": 0, "others": 0}'::jsonb
       or coalesce(v_helper ->> 'who' not in ('partner', 'parents', 'others'), true)
       or coalesce(v_helper ->> 'share' not in ('little', 'half', 'most'), true) then return false; end if;
  end if;

  if jsonb_typeof(v_away) <> 'array' or jsonb_array_length(v_away) > 4 then return false; end if;
  for v_row in select x from jsonb_array_elements(v_away) x loop
    if jsonb_typeof(v_row) <> 'object' or not v_row ?& array['who', 'n', 'php'] or v_row - array['who', 'n', 'php'] <> '{}'::jsonb then return false; end if;
    v_who := v_row ->> 'who';
    if v_who is null or not c_max ? v_who or v_who = any (v_seen) then return false; end if;
    v_seen := v_seen || v_who;
    if not app_private.family_int(v_row -> 'n', 1, (c_max ->> v_who)::int) then return false; end if;
    if jsonb_typeof(v_row -> 'php') <> 'null' and not app_private.family_int(v_row -> 'php', 1, 2000000) then return false; end if;
    if v_who = 'partner' and (v_home ->> 'partner')::int <> 0 then return false; end if;
  end loop;

  if (v_home ->> 'kids')::int = 0 then return jsonb_typeof(v_school) = 'null'; end if;
  return jsonb_typeof(v_school) = 'object' and v_school ? 'php' and v_school - 'php' = '{}'::jsonb
     and (jsonb_typeof(v_school -> 'php') = 'null' or app_private.family_int(v_school -> 'php', 0, 2000000));
end;
$$;
revoke all on function app_private.family_int(jsonb, int, int) from public, anon, authenticated;
revoke all on function app_private.family_ok(jsonb) from public, anon, authenticated;

-- {on, show, kids, others, gender, helper, sends, saved}. show = the switch is on and there is no whole answer yet. kids,
-- others, helper and sends are what they said before, so the card opens with it picked.
create or replace function public.family_people_state()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'on', auth.uid() is not null and public.family_people_on(),
    'show', coalesce(public.family_people_on()
                     and (select u.family is null and coalesce(u.market, 'PH') <> 'ID' from public.users u where u.id = auth.uid()), false),
    'kids', (select u.about_kids from public.users u where u.id = auth.uid()),
    'others', (select u.about_others from public.users u where u.id = auth.uid()),
    -- Woman or Man from "About you": only so the card can draw the partner beside them.
    'gender', (select u.about_gender from public.users u where u.id = auth.uid()),
    'helper', (select case coalesce(l.c #>> '{answers,billsby,who}', l.c #>> '{sign_up,billsby,who}') when 'family' then 'parents' when 'partner' then 'partner' end
                 from (select private.loan_checkin_for_team(auth.uid()) c) l),
    'sends', coalesce((select jsonb_typeof(u.pay_answers -> 'remit') = 'number' and (u.pay_answers ->> 'remit')::numeric > 0
                         from public.users u where u.id = auth.uid()), false),
    'saved', (select u.family from public.users u where u.id = auth.uid()));
$$;

-- Save your own answer (signed in). Works with the switch off too: an answer is never refused. about_kids and
-- about_others mean "has", wherever they live, for the pages that read those two.
create or replace function public.save_family_people(p_family jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_away jsonb;
  v_kids int;
  v_others int;
  u record;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not coalesce(app_private.family_ok(p_family), false) then raise exception 'bad answer' using errcode = '22023'; end if;
  select coalesce(jsonb_object_agg(x ->> 'who', x -> 'n'), '{}') into v_away from jsonb_array_elements(p_family -> 'away') x;
  v_kids := least(20, (p_family #>> '{home,kids}')::int + coalesce((v_away ->> 'kids')::int, 0));
  v_others := least(20, (p_family #>> '{home,partner}')::int + (p_family #>> '{home,parents}')::int + (p_family #>> '{home,others}')::int
                        + coalesce((v_away ->> 'partner')::int, 0) + coalesce((v_away ->> 'parents')::int, 0) + coalesce((v_away ->> 'others')::int, 0));
  select x.about_kids, x.about_others, x.about_you_at, x.about_others_at into u from public.users x where x.id = auth.uid() for update;
  if not found then return false; end if;
  update public.users x
     set family = p_family,
         family_at = now(),
         -- A part they were never asked is no earlier answer: only a different number is a change (the same rule as change_family).
         family_before = case when (u.about_kids is not null and u.about_kids <> v_kids) or (u.about_others is not null and u.about_others <> v_others)
                              then coalesce(x.family_before, '[]'::jsonb) || jsonb_build_object(
                                     'kids', u.about_kids, 'others', u.about_others, 'at', coalesce(u.about_others_at, u.about_you_at))
                              else x.family_before end,
         about_kids = v_kids,
         about_others = v_others,
         about_others_at = now()
   where x.id = auth.uid();
  return true;
end;
$$;

revoke all on function public.family_people_state() from public, anon;
revoke all on function public.save_family_people(jsonb) from public, anon;
grant execute on function public.family_people_state() to authenticated;
grant execute on function public.save_family_people(jsonb) to authenticated;

-- The admin page and the call sheet. Patches the live function in place, so nothing newer in it is overwritten.
do $do$
declare
  v_def text;
  c_from constant text := '''about_others_at'', u.about_others_at';
begin
  select pg_get_functiondef('public.admin_user_dossier'::regproc) into v_def;
  if position('''family_at''' in v_def) > 0 then return; end if;
  if position(c_from in v_def) = 0 then raise exception 'admin_user_dossier: about_others_at not found, family not added'; end if;
  execute replace(v_def, c_from, c_from || ', ''family'', u.family, ''family_at'', u.family_at, ''family_before'', u.family_before');
end;
$do$;

-- Income question pictures (design 2026-11-29, "warm layer"): every income question card in registration shows a
-- painted scene behind its header and its own Moodeng pose. Pictures only; no question wording changes. The
-- picture table lives in the app (src/lib/intake/pictures.ts); this file only answers "is it on for me?".
--
-- Switch telegram_bot_settings 'intake_pictures' = off (default) | test | on (+ intake_pictures_test_user_ids, comma
-- separated users.id). Off = the income cards are exactly today's (the app asks, gets false, draws today's header).
--
-- public.intake_pictures_state() → boolean: true when the switch is 'on', or 'test' and the signed-in caller's id is
-- in intake_pictures_test_user_ids. Anyone not signed in, or any error → false.
--
-- Read-only, SECURITY DEFINER, search_path ''. Safe to run twice.
-- Turn on for one person:
--   update public.telegram_bot_settings set value = 'test' where key = 'intake_pictures';
--   update public.telegram_bot_settings set value = '<users.id>' where key = 'intake_pictures_test_user_ids';
-- ROLLBACK: drop function public.intake_pictures_state(); drop function app_private.intake_pictures_on(uuid);
--           delete from public.telegram_bot_settings where key in ('intake_pictures', 'intake_pictures_test_user_ids');

insert into public.telegram_bot_settings (key, value) values ('intake_pictures', 'off'), ('intake_pictures_test_user_ids', '')
on conflict (key) do nothing;

create or replace function app_private.intake_pictures_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'intake_pictures'), '')));
  v_ids text;
begin
  if p_user is null then
    return false;
  end if;
  if v = 'on' then
    return true;
  end if;
  if v = 'test' then
    v_ids := lower(regexp_replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'intake_pictures_test_user_ids'), ''), '\s', '', 'g'));
    return lower(p_user::text) = any (string_to_array(v_ids, ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.intake_pictures_on(uuid) from public, anon, authenticated;

create or replace function public.intake_pictures_state()
returns boolean language sql stable security definer set search_path to '' as $function$
  select coalesce(app_private.intake_pictures_on(auth.uid()), false);
$function$;

revoke all on function public.intake_pictures_state() from public, anon;
grant execute on function public.intake_pictures_state() to authenticated;

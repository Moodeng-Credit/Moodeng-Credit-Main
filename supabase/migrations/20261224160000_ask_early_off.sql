-- Off switch for the early questions of /repay and /dashboard (index.html script "ask-early", 2026-12-24).
--
-- Those pages ask our database their first questions while the app file is still downloading. If that ever has to
-- stop without a new version of the site, set ask_early_off to on: each phone hears it in its next
-- public.card_switches() answer, keeps it, and from its next opening the app asks everything itself, as before.
--   ask_early_off   off | test | on   + ask_early_off_test_user_ids   (comma separated users.id)
--
-- The two functions are the live bodies (read from the database on 2026-12-24) with the new key added.
-- Read-only, SECURITY DEFINER, search_path ''. Safe to run twice. No edge function.
-- ROLLBACK: re-run the two functions from 20261215110000_raise_amount_hidden.sql (a missing answer means not off).
-- Tests: supabase/tests/card_switches.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('ask_early_off', 'off'), ('ask_early_off_test_user_ids', '')
on conflict (key) do nothing;

create or replace function app_private.card_switch_on(p_key text, p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
  v_ids text;
begin
  if p_user is null or p_key is null or p_key not in ('cards_v2', 'which_loan_card', 'raise_amount_hidden', 'ask_early_off') then
    return false;
  end if;
  v := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), '')));
  if v = 'on' then
    return true;
  end if;
  if v = 'test' then
    v_ids := lower(regexp_replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key || '_test_user_ids'), ''), '\s', '', 'g'));
    return lower(p_user::text) = any (string_to_array(v_ids, ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.card_switch_on(text, uuid) from public, anon, authenticated;

create or replace function public.card_switches()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
begin
  return jsonb_build_object(
    'cards_v2', app_private.card_switch_on('cards_v2', v_me),
    'which_loan_card', app_private.card_switch_on('which_loan_card', v_me),
    'raise_amount_hidden', app_private.card_switch_on('raise_amount_hidden', v_me),
    'ask_early_off', app_private.card_switch_on('ask_early_off', v_me));
exception when others then
  -- no raise_amount_hidden on an error: the app reads a missing answer as hidden
  return jsonb_build_object('cards_v2', false, 'which_loan_card', false);
end;
$function$;

revoke all on function public.card_switches() from public, anon;
grant execute on function public.card_switches() to authenticated;

-- Cards v2 + which-loan card as runtime switches (team request, 2026-12-01). Both finished card sets sat behind
-- BUILD-time flags (VITE_CARDS_V2, VITE_WHICH_LOAN_CARD_ENABLED) that no deploy sets, so nobody could try them on
-- one account. This file lets the app ask "is it on for me?" once per signed-in person, like money_history.
--
-- Switches in telegram_bot_settings (default off):
--   cards_v2          off | test | on   + cards_v2_test_user_ids          (comma separated users.id)
--   which_loan_card   off | test | on   + which_loan_card_test_user_ids   (comma separated users.id)
-- Off = the app renders exactly today's cards. The build flags still force a card set on (env 'true' = on).
--
-- public.card_switches() → jsonb {cards_v2: bool, which_loan_card: bool} for the signed-in person (auth.uid()).
--   Anonymous / no user / anything unreadable = both false. Presentation only: no rule, amount or data path reads it.
--
-- Read-only, SECURITY DEFINER, search_path ''. Safe to run twice. No edge function.
-- ROLLBACK: drop function public.card_switches(); drop function app_private.card_switch_on(text, uuid);
--           delete from public.telegram_bot_settings
--            where key in ('cards_v2', 'cards_v2_test_user_ids', 'which_loan_card', 'which_loan_card_test_user_ids');
-- Tests: supabase/tests/card_switches.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('cards_v2', 'off'), ('cards_v2_test_user_ids', ''),
  ('which_loan_card', 'off'), ('which_loan_card_test_user_ids', '')
on conflict (key) do nothing;

-- Is this card switch on for this person? Only the two keys above; anything else (or unreadable) = no.
create or replace function app_private.card_switch_on(p_key text, p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
  v_ids text;
begin
  if p_user is null or p_key is null or p_key not in ('cards_v2', 'which_loan_card') then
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
    'which_loan_card', app_private.card_switch_on('which_loan_card', v_me));
exception when others then
  return jsonb_build_object('cards_v2', false, 'which_loan_card', false);
end;
$function$;

revoke all on function public.card_switches() from public, anon;
grant execute on function public.card_switches() to authenticated;

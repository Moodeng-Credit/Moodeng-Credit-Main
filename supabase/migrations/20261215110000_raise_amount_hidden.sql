-- Do not say how much the limit will grow (George, 2026-12-14: "we dont want to tell people how much they will
-- earn anymore in credit limit increase").
--
-- Switch in telegram_bot_settings, the same shape as cards_v2 (20261201233000_card_switches). Written 'on' when
-- missing (George, 2026-12-14: "shouldnt the switches be on?"; 2026-12-17: "Yes, hide those"). The app hides the
-- amounts unless the answer is a literal false, so it hides them before this file is applied, while the answer is
-- loading and on an error. Off = the amounts as before: this file is what makes turning it off possible.
--   raise_amount_hidden   off | test | on   + raise_amount_hidden_test_user_ids   (comma separated users.id)
-- public.card_switches() now also answers "raise_amount_hidden": bool for the signed-in person.
--
-- On = before a repayment the app says WHEN paying grows the limit, never by how many dollars (the dashboard's
-- header, next-loan card and month bar, the Pandesal goal line, the Repay screen's card and chips, the fast-repay
-- notice, the paid screen's streak). The spin wheel, games and the bakery are not touched.
-- Presentation only: no rule, amount or data path reads it, and public.my_limit_growth still sends the numbers.
--
-- The two functions are the live bodies (read from the database on 2026-12-14) with the new key added.
-- Read-only, SECURITY DEFINER, search_path ''. Safe to run twice. No edge function.
-- ROLLBACK: set raise_amount_hidden to off; or re-run the two functions from 20261201233000_card_switches.sql and
--           delete from public.telegram_bot_settings where key in ('raise_amount_hidden', 'raise_amount_hidden_test_user_ids');
-- Tests: supabase/tests/card_switches.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('raise_amount_hidden', 'on'), ('raise_amount_hidden_test_user_ids', '')
on conflict (key) do nothing;

create or replace function app_private.card_switch_on(p_key text, p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
  v_ids text;
begin
  if p_user is null or p_key is null or p_key not in ('cards_v2', 'which_loan_card', 'raise_amount_hidden') then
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
    'raise_amount_hidden', app_private.card_switch_on('raise_amount_hidden', v_me));
exception when others then
  -- no raise_amount_hidden on an error: the app reads a missing answer as hidden
  return jsonb_build_object('cards_v2', false, 'which_loan_card', false);
end;
$function$;

revoke all on function public.card_switches() from public, anon;
grant execute on function public.card_switches() to authenticated;

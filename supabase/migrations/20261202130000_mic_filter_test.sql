-- Choppy answer audio test (owner, 2026-12-01: "Yes, run the test"). Half of the phones that record a pre-screening
-- or interview answer record with the phone's noise filter OFF (src/lib/micFilterTest.ts); the rest as before.
--
-- SWITCH: telegram_bot_settings 'mic_filter_test' = on | off. Created ON here (the owner asked for the test).
-- STOP: update public.telegram_bot_settings set value = 'off' where key = 'mic_filter_test';  (pages that are already
-- open keep their group until reloaded). The page asks public.mic_filter_test_on() once when it loads; anything but
-- exactly 'on' (or an error) = everyone records as before.
-- Read only, anon allowed (the pre-screening page has no sign-in). No tables, no edge functions.

insert into public.telegram_bot_settings (key, value) values ('mic_filter_test', 'on') on conflict (key) do nothing;

create or replace function public.mic_filter_test_on()
returns boolean language sql stable security definer set search_path to '' as $function$
  select coalesce((select s.value = 'on' from public.telegram_bot_settings s where s.key = 'mic_filter_test'), false);
$function$;

revoke all on function public.mic_filter_test_on() from public;
grant execute on function public.mic_filter_test_on() to anon, authenticated;

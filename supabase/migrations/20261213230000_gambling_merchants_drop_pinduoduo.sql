-- Gambling list: Pinduoduo comes off (George, 2026-12-13: it is a shopping app, not gambling).
--
-- 20261213200000_gambling_merchants_george_list first added it. One borrower's proof of income had 27 small
-- "Payment to PINDUODUO" lines (shopping). Nobody was flagged or rejected for it while it was on the list.
--
-- Removes the name (any case) from telegram_bot_settings.gambling_merchants; every other entry and the order
-- stay. Does nothing when the row is absent, isn't a JSON list, or doesn't have the name. Safe to run again.
-- ROLLBACK: add "Pinduoduo" back to the list by hand.

do $$
declare
  v_value text;
  v_list jsonb;
  v_new jsonb;
begin
  select value into v_value from public.telegram_bot_settings where key = 'gambling_merchants';
  if not found or v_value is null then
    return;
  end if;
  begin
    v_list := v_value::jsonb;
  exception when others then
    return;
  end;
  if jsonb_typeof(v_list) <> 'array' then
    return;
  end if;
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_new
  from jsonb_array_elements(v_list) with ordinality t(x, ord)
  where not (jsonb_typeof(x) = 'string' and lower(x #>> '{}') = 'pinduoduo');
  if v_new <> v_list then
    update public.telegram_bot_settings set value = v_new::text, updated_at = now() where key = 'gambling_merchants';
  end if;
end;
$$;

-- Gambling list: three more names of a casino seen in GCash histories (2026-12-13).
--
-- A proof of income had "Payment to Play Zone" lines and money in from "… Leisure Solutions Corp PT Gaming".
-- The income-proof grader now checks every row against telegram_bot_settings.gambling_merchants (incomeDocs.ts
-- gamblingFlag, same list as pre-screening). The code's seed (intakeInterviewSignals.ts GAMBLING_SEED) has the
-- names too, and gamblingMerchantsFrom adds the seed to the team's list, so this row is for the team's own view.
--
-- Appends 'Play Zone', 'PlayZone', 'PT Gaming' to the JSON list when missing. Keeps every existing entry and
-- its order. Does nothing when the row is absent or its value isn't a JSON list (the code then uses the seed).
-- Safe to run more than once. ROLLBACK: remove the three names from the list by hand (nothing else changes).

do $$
declare
  v_value text;
  v_list jsonb;
  v_name text;
  v_added boolean := false;
begin
  select value into v_value from public.telegram_bot_settings where key = 'gambling_merchants';
  if not found or v_value is null then
    return;
  end if;
  begin
    v_list := v_value::jsonb;
  exception when others then
    raise notice 'gambling_merchants is not JSON: left as it is';
    return;
  end;
  if jsonb_typeof(v_list) <> 'array' then
    raise notice 'gambling_merchants is not a JSON list: left as it is';
    return;
  end if;
  foreach v_name in array array['Play Zone', 'PlayZone', 'PT Gaming'] loop
    if not v_list @> jsonb_build_array(v_name) then
      v_list := v_list || jsonb_build_array(v_name);
      v_added := true;
    end if;
  end loop;
  if v_added then
    update public.telegram_bot_settings
    set value = v_list::text, updated_at = now()
    where key = 'gambling_merchants';
  end if;
end;
$$;

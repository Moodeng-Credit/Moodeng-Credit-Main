-- Gambling list: George's twelve names of 2026-12-13 (docs/GAMBLING_CHECKS.md).
--
-- NuStar, ArionPlay, Solaire Online, Game Zone, Bingo Plus, OK Bet, Gamemaster, Play Zone, PT Gaming, Playtime,
-- Playmate. Most were already on the list in one spelling; "NuStar", "Gamemaster", "Playmate" (only
-- "Nustar Online", "Gamemaster Integrated", "Playmate Leisure" were) were not. Pinduoduo was on his list too and
-- came off the same day (a shopping app): 20261213230000_gambling_merchants_drop_pinduoduo removes it. The code's seed (intakeInterviewSignals.ts GAMBLING_SEED) has them too, and
-- gamblingMerchantsFrom adds the seed to the team's list, so this row is for the team's own view.
--
-- Appends each name to telegram_bot_settings.gambling_merchants when missing. Keeps every existing entry and its
-- order. Does nothing when the row is absent or its value isn't a JSON list (the code then uses the seed).
-- Safe to run more than once. ROLLBACK: remove the added names from the list by hand (nothing else changes).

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
  foreach v_name in array array['NuStar', 'ArionPlay', 'Solaire Online', 'Game Zone', 'Bingo Plus', 'OK Bet', 'Gamemaster', 'Play Zone', 'PT Gaming', 'Playtime', 'Playmate'] loop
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

-- SIGN-UP: THE MISSING QUESTIONS ("Emma's list", 2026-12-15), behind the switch signup_full_list.
--
-- What it does, only for a pre-screening that was STAMPED at its start (people mid-way and old rows are unchanged):
--   1. app_private.signup_full_list_on(uid): telegram_bot_settings key 'signup_full_list'. 'on' = everyone; a JSON
--      list of user ids = only those (test accounts, like prescreen_config.history_all). Missing, anything else, or
--      unreadable = off.
--   2. A BEFORE INSERT trigger on public.pre_screenings stamps {"rules": {"full_list": true}} into intake_reads of a
--      new income-questions row (intake_flow), next to rules.history30, exactly where that one lives: the reads
--      travel with the answers to the phone (the start reply returns the row's intake_reads) and to the server, so
--      both show the same cards. pre_screening_start(_base) is not touched: the one INSERT that makes these rows is
--      in it, and a BEFORE trigger changes that row before RETURNING. A failure inside the trigger leaves the row
--      unstamped (the cards as before) and never stops a sign-up.
--   3. The answers the longer list adds are accepted only on a stamped row (app_private.intake_full_value_ok):
--        worktime  + "hours": 1–24 (whole number)                       {type, days, hours}
--        appdebt   + "gscore": 0–1000 (whole number) or null = "I don't know"   {total, why, gscore}
--        jobstart  'lt4' | '4to12' | 'gt12' (how long in this job / selling; was an evidence card only)
--        apphist   {used:'no', why:null, gscore:null} | {used:'yes', why:<id>, gscore:<0–1000>|null}
--                  why: limit, interest, no, late, options, rather
--      Hours and GScore are optional keys here (the phone asks for them; an old page that does not know them must
--      never be stopped from saving: the end check then says the card is not complete). Everything else goes to
--      app_private.intake_value_ok exactly as before; an unstamped row gets exactly the old check and card list.
--   4. public.pre_screening_intake_save: the same function as 20261129200000 (the newest definition), with the two
--      new cards on its list and the new check above. Its grants are as before.
--
-- Idempotent: create or replace, drop trigger if exists, settings row only if missing (off).

-- ── 1. the switch ──────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.signup_full_list_on(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  raw text;
  ids jsonb;
begin
  select value into raw from public.telegram_bot_settings where key = 'signup_full_list';
  if raw is null then return false; end if;
  if btrim(raw) = 'on' then return true; end if;
  -- A list of user ids (test accounts). Anything that is not a JSON list is off.
  begin
    ids := raw::jsonb;
  exception when others then
    return false;
  end;
  return p_uid is not null and jsonb_typeof(ids) = 'array' and ids ? p_uid::text;
end;
$function$;
comment on function app_private.signup_full_list_on(uuid) is
  'Sign-up full list switch (telegram_bot_settings signup_full_list): on = everyone, a JSON list of user ids = those only, anything else = off.';
revoke all on function app_private.signup_full_list_on(uuid) from public, anon, authenticated;

-- ── 2. stamped once, at the start ──────────────────────────────────────────────────────────────────────
create or replace function app_private.pre_screenings_stamp_full_list()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    if coalesce(new.intake_flow, false) and app_private.signup_full_list_on(new.user_id) then
      new.intake_reads := coalesce(new.intake_reads, '{}'::jsonb)
        || jsonb_build_object('rules', coalesce(new.intake_reads->'rules', '{}'::jsonb) || '{"full_list": true}'::jsonb);
    end if;
  exception when others then
    -- Never stop a sign-up over this: the row just gets the cards as before.
    null;
  end;
  return new;
end;
$function$;
comment on function app_private.pre_screenings_stamp_full_list() is
  'Stamps rules.full_list into a new income-questions pre-screening while signup_full_list is on (decided once, at the start, like rules.history30).';
revoke all on function app_private.pre_screenings_stamp_full_list() from public, anon, authenticated;

drop trigger if exists pre_screenings_stamp_full_list on public.pre_screenings;
create trigger pre_screenings_stamp_full_list
  before insert on public.pre_screenings
  for each row execute function app_private.pre_screenings_stamp_full_list();

-- ── 3. the answers the full list adds ──────────────────────────────────────────────────────────────────
-- A whole number between lo and hi (a JSON number, nothing else).
create or replace function app_private.intake_int_ok(v jsonb, lo integer, hi integer)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select coalesce(jsonb_typeof(v) = 'number' and (v::text)::numeric = round((v::text)::numeric)
                  and (v::text)::numeric between lo and hi, false)
$function$;
revoke all on function app_private.intake_int_ok(jsonb, integer, integer) from public, anon, authenticated;

-- The GScore: a whole number 0–1000, or JSON null ("I don't know").
create or replace function app_private.intake_gscore_ok(v jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select coalesce(v = 'null'::jsonb or app_private.intake_int_ok(v, 0, 1000), false)
$function$;
revoke all on function app_private.intake_gscore_ok(jsonb) from public, anon, authenticated;

create or replace function app_private.intake_full_value_ok(p_card text, v jsonb, p_token text, p_full boolean)
returns boolean
language plpgsql
stable
set search_path to ''
as $function$
declare
  s text := case when jsonb_typeof(v) = 'string' then v #>> '{}' end;
begin
  -- Not stamped: exactly the old check (and the new cards are not on its list).
  if not coalesce(p_full, false) then
    return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end if;
  if v is null or length(v::text) > 2000 then return false; end if;
  case p_card
    when 'worktime' then
      return jsonb_typeof(v) = 'object'
        and (not (v ? 'hours') or app_private.intake_int_ok(v->'hours', 1, 24))
        and coalesce(app_private.intake_value_ok('worktime', v - 'hours', p_token), false);
    when 'appdebt' then
      return jsonb_typeof(v) = 'object'
        and (not (v ? 'gscore') or app_private.intake_gscore_ok(v->'gscore'))
        and coalesce(app_private.intake_value_ok('appdebt', v - 'gscore', p_token), false);
    when 'jobstart' then
      return s in ('lt4', '4to12', 'gt12');
    when 'apphist' then
      if not app_private.intake_keys_ok(v, array['used', 'why', 'gscore']) then return false; end if;
      -- The phone's shape exactly (cards.ts apphist): "no" carries why and gscore, both null.
      if v->>'used' = 'no' then
        return v->'why' = 'null'::jsonb and v->'gscore' = 'null'::jsonb;
      end if;
      return v->>'used' = 'yes' and jsonb_typeof(v->'why') = 'string'
        and v->>'why' in ('limit', 'interest', 'no', 'late', 'options', 'rather')
        and v ? 'gscore' and app_private.intake_gscore_ok(v->'gscore');
    else
      return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end case;
end;
$function$;
comment on function app_private.intake_full_value_ok(text, jsonb, text, boolean) is
  'Income questions: the check for one answer. p_full (rules.full_list stamped) adds hours, GScore, jobstart and apphist; otherwise exactly intake_value_ok.';
revoke all on function app_private.intake_full_value_ok(text, jsonb, text, boolean) from public, anon, authenticated;

-- ── 4. one card, saved as they go (20261129200000, with the two new cards for stamped rows) ────────────
create or replace function public.pre_screening_intake_save(p_token text, p_card text, p_value jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_draft jsonb;
  v_full boolean;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  if not s.intake_flow then return jsonb_build_object('status', 'off'); end if;
  -- Sign-up full list (20261215210000): stamped at the start only; read from the row, never from the switch now.
  v_full := coalesce(s.intake_reads->'rules'->'full_list' = 'true'::jsonb, false);
  if p_card is null or not (p_card = any(array['work', 'famwho', 'famoften', 'famwhen', 'payday', 'worktime', 'sales', 'band', 'side', 'proof',
       'mismatch', 'mismatch2', 'rent', 'bills', 'billsby', 'late', 'debts', 'appdebt', 'bill', 'gcash', 'g1', 'g2', 'people', 'purpose', 'payback', 'backup'])
       or (v_full and p_card in ('jobstart', 'apphist'))) then
    raise exception 'bad_card';
  end if;
  if p_value is null or p_value = 'null'::jsonb then
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) - p_card;
  else
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value);
  end if;
  if length(v_draft::text) > 20000 then raise exception 'too_big'; end if;
  update public.pre_screenings set draft_intake = v_draft, draft_at = now() where id = s.id;
  return jsonb_build_object('status', 'saved');
end;
$function$;

revoke all on function public.pre_screening_intake_save(text, text, jsonb) from public;
grant execute on function public.pre_screening_intake_save(text, text, jsonb) to anon, authenticated, service_role;

-- ── 5. the switch row (off until the team turns it on; never overwritten) ──────────────────────────────
insert into public.telegram_bot_settings (key, value)
values ('signup_full_list', 'off')
on conflict (key) do nothing;

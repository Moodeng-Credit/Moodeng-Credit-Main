-- GScore asked on the loan form (George, 2026-12-14: "for new and old, ask for it, people can say they don't have
-- it"). Every Philippine borrower, new or returning, answers ONE question before a loan request goes out: send a
-- screenshot of the GScore page, or tap "I don't have a GScore". Asked once, then again after 180 days.
--
-- It reuses what is already here: the GScore reader (supabase/functions/_shared/gscoreRead.ts, called through
-- check-loan-input kind evidence_card_read) and the row it writes, public.borrower_evidence key debts:gscore.
-- Team only. No rule, limit, tier or decision reads the answer; the loan form only waits for it.
--
-- Switch (telegram_bot_settings): gscore_ask = on | test | off, written 'off' when missing (test = the users.id in
-- gscore_ask_test_user_ids). Off = the app asks nothing and nothing below is reached.
--
--   1. app_private.evidence_switch_on: also knows the key gscore_ask. Nothing else of it changes.
--   2. public.evidence_card_begin: the GSCORE send also opens for someone gscore_ask is on for (it was only open
--      with evidence_dashboard on for them). Nothing else of it changes.
--   3. public.gscore_ask_state() -> {"ask": bool, "why": "never" | "old"}. For the signed-in borrower. Answered =
--      a debts:gscore row with status read or none, updated in the last 180 days. Never raises: any surprise reads
--      as {"ask": false}, so this can not lock a borrower out.
--   4. public.gscore_ask_answer(p_answer) -> {"ok": bool}. 'none' = "I don't have a GScore" (kept as status none,
--      counts as answered). 'cant' = three screenshots could not be read (kept as status cant, so the call sheet
--      lists "Show GScore in the call"; asked again at the next request). Never overwrites a GScore read in the
--      last 180 days.
--   5. public.borrower_scorecards.gscore: the twelfth stored number (GScore / 10), null = not seen.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice.
-- ROLLBACK: update public.telegram_bot_settings set value = 'off' where key = 'gscore_ask'; (that alone turns it
--           off); drop function public.gscore_ask_state(); drop function public.gscore_ask_answer(text);
--           re-create public.evidence_card_begin from 20261214140000 and app_private.evidence_switch_on from
--           20261207100000; alter table public.borrower_scorecards drop column gscore;
-- Tests: supabase/tests/gscore_ask.test.sql.
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('gscore_ask', 'off') on conflict (key) do nothing;
insert into public.telegram_bot_settings (key, value) values ('gscore_ask_test_user_ids', '') on conflict (key) do nothing;

-- 1) The switch reader, with one more key ------------------------------------------------------------------------
create or replace function app_private.evidence_switch_on(p_key text, p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v text;
  v_ids text;
begin
  if p_user is null or p_key is null
     or p_key not in ('evidence_signup', 'evidence_business', 'evidence_apps_recording', 'evidence_dashboard', 'gscore_ask') then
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

-- 2) The gate for one read: the GScore send also opens with gscore_ask -------------------------------------------
create or replace function public.evidence_card_begin(p_user uuid, p_card text, p_path text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_count int;
  v_id bigint;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if p_card is null or p_card not in ('bill', 'gscore') then
    return jsonb_build_object('ok', false, 'reason', 'bad_card');
  end if;
  if p_path is null or p_path !~ ('^' || p_user::text || '/evidence/' || p_card || '-[A-Za-z0-9-]{1,64}\.(jpg|png|webp|heic|heif|pdf)$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  if not (app_private.evidence_switch_on('evidence_dashboard', p_user)
          or (p_card = 'bill'
              and lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_needs_proof'), 'off'))) = 'on')
          or (p_card = 'gscore' and app_private.evidence_switch_on('gscore_ask', p_user)))
     or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_card_begin:' || p_user::text || ':' || p_card, 0));
  select count(*) into v_count from public.evidence_card_attempts a
   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day;
  if v_count >= 6 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  insert into public.evidence_card_attempts (user_id, card, path) values (p_user, p_card, p_path) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

revoke all on function public.evidence_card_begin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.evidence_card_begin(uuid, text, text) to service_role;

-- 3) Does the loan form ask this borrower? -----------------------------------------------------------------------
create or replace function public.gscore_ask_state()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_at timestamptz;
begin
  if v_me is null or not app_private.evidence_switch_on('gscore_ask', v_me) then
    return jsonb_build_object('ask', false);
  end if;
  -- Philippines only: GCash is not used on the Indonesia track.
  if exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('ask', false);
  end if;
  select e.updated_at into v_at
    from public.borrower_evidence e
   where e.user_id = v_me and e.key = 'debts:gscore' and e.value ->> 'status' in ('read', 'none');
  if v_at is null then
    return jsonb_build_object('ask', true, 'why', 'never');
  end if;
  if v_at < now() - interval '180 days' then
    return jsonb_build_object('ask', true, 'why', 'old');
  end if;
  return jsonb_build_object('ask', false);
exception when others then
  return jsonb_build_object('ask', false);
end;
$function$;

revoke all on function public.gscore_ask_state() from public, anon;
grant execute on function public.gscore_ask_state() to authenticated;

-- 4) "I don't have a GScore" / "it could not be read" ------------------------------------------------------------
create or replace function public.gscore_ask_answer(p_answer text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_value jsonb;
begin
  if v_me is null or p_answer is null or p_answer not in ('none', 'cant') then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.evidence_switch_on('gscore_ask', v_me)
     or exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('ok', false);
  end if;
  v_value := case p_answer
    when 'none' then jsonb_build_object('status', 'none', 'said_none', true)
    else jsonb_build_object('status', 'cant', 'shown_in_call_needed', true)
  end;
  insert into public.borrower_evidence (user_id, claim, key, value, source)
  values (v_me, 'debts', 'debts:gscore', v_value, 'dashboard')
  on conflict (user_id, key) do update
     set value = excluded.value, claim = excluded.claim, source = excluded.source, updated_at = now()
   where not (coalesce(public.borrower_evidence.value ->> 'status', '') = 'read'
              and public.borrower_evidence.updated_at >= now() - interval '180 days')
     -- "It could not be read" never replaces "I don't have one".
     and not (excluded.value ->> 'status' = 'cant' and coalesce(public.borrower_evidence.value ->> 'status', '') = 'none');
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.gscore_ask_answer(text) from public, anon;
grant execute on function public.gscore_ask_answer(text) to authenticated;

-- 5) The twelfth stored number -----------------------------------------------------------------------------------
alter table public.borrower_scorecards add column if not exists gscore smallint;
alter table public.borrower_scorecards drop constraint if exists borrower_scorecards_gscore_check;
alter table public.borrower_scorecards add constraint borrower_scorecards_gscore_check check (gscore between 0 and 100);

comment on column public.borrower_scorecards.gscore is
   'Team only. Their GCash GScore (0-1000) divided by 10, from a screenshot they sent; null = not sent, or they said they have none.';

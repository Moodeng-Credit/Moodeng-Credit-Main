-- "Which do you use most?": a typed Viber number is checked through the Viber relay, for free.
--
-- George, 2026-12-31: "okay lets just use the free route". The relay on his Mac (scripts/viber-relay) already sends
-- from an ordinary Viber account and reads what people answer, but only in chats it started itself. So:
--   1. the batch private.second_contact_check queues ONE short hello to a typed Viber number (viber_outbox, kind
--      'second_contact'); the relay sends it like any other row;
--   2. when that number writes back, the number is marked checked: at once in viber_relay_inbound, and again by the
--      batch (same rule, so a missed one is caught).
--
-- Kept small on purpose, it is a person's own Viber account that writes:
--   only with the switch on, only while the relay answered in the last 5 minutes, only 08:00 to 20:00 Manila,
--   5 hellos a round (a round every 30 minutes), one hello per number ever.
--   A hello the relay did not pick up within 45 minutes is taken back and asked again on a later round, so nothing
--   goes out in the night when the Mac wakes up. A hello the relay could not send (not on Viber) stays 'failed'.
--   The watchdog leaves these rows alone: the team is never asked to send a hello by hand.
--   A plain "yes" to the hello makes no team post; anything else they write is posted as before, now with their name.
--
-- Switch: telegram_bot_settings.second_contact_viber_hello = off | on. It starts 'off' = no hello is queued (answers
-- are still read). Nothing here writes viber_number: that would turn Viber reminders on.
--
-- The three functions are the live ones of 2026-12-31 with these additions. Safe to run again.
-- ROLLBACK: set the switch to 'off' (enough by itself). To take it all back: put the three functions back as they
-- were in 20261019090000_viber_reminders.sql and its follow-ups and in 20261231010000_second_contact.sql.

alter table public.viber_outbox drop constraint if exists viber_outbox_kind_check;
alter table public.viber_outbox add constraint viber_outbox_kind_check
  check (kind = any (array['code'::text, 'welcome'::text, 'reminder'::text, 'test'::text, 'second_contact'::text]));

insert into public.telegram_bot_settings (key, value) values ('second_contact_viber_hello', 'off') on conflict (key) do nothing;

-- ── 1. The batch: WhatsApp as before, Viber answers, and the hellos ──
create or replace function private.second_contact_check()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_n integer;
  v_seen timestamptz;
  v_hour integer;
begin
  update public.users u
     set second_contact_checked_at = now()
   where u.second_contact_app = 'whatsapp'
     and u.second_contact_checked_at is null
     and exists (select 1 from public.whatsapp_messages m where m.phone = u.second_contact_number and m.direction = 'in');
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  -- Viber: that number wrote to us after they gave it.
  update public.users u
     set second_contact_checked_at = now()
   where u.second_contact_app = 'viber'
     and u.second_contact_checked_at is null
     and u.second_contact_number is not null
     and exists (select 1 from public.viber_inbox i where i.phone = u.second_contact_number and i.received_at >= u.second_contact_at);
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  -- A hello the relay did not pick up in 45 minutes is taken back (the Mac was off): it is asked again later, by day.
  delete from public.viber_outbox o
   where o.kind = 'second_contact' and o.status = 'queued' and o.created_at < now() - interval '45 minutes';

  if coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'second_contact_viber_hello'), 'off') <> 'on' then
    return v_count;
  end if;
  select case when s.value ~ '^\d{4}-\d{2}-\d{2}' then s.value::timestamptz end into v_seen
    from public.telegram_bot_settings s where s.key = 'viber_relay_last_seen';
  if v_seen is null or v_seen < now() - interval '5 minutes' then
    return v_count;
  end if;
  v_hour := extract(hour from now() at time zone 'Asia/Manila');
  if v_hour < 8 or v_hour >= 20 then
    return v_count;
  end if;

  insert into public.viber_outbox (user_id, phone, body, kind)
  select w.id, w.second_contact_number,
         'Hi! This is Moodeng Credit. You gave us this Viber number in the app. Please reply YES so we know it is yours. Need help? Message us on Messenger: m.me/MoodengCredit',
         'second_contact'
    from (
      select distinct on (u.second_contact_number) u.id, u.second_contact_number, u.second_contact_at
        from public.users u
       where u.second_contact_app = 'viber'
         and u.second_contact_checked_at is null
         and u.second_contact_number is not null
         and u.market is distinct from 'ID'
         and not exists (select 1 from public.viber_outbox o where o.phone = u.second_contact_number and o.kind = 'second_contact')
       order by u.second_contact_number, u.second_contact_at
    ) w
   order by w.second_contact_at
   limit 5;
  return v_count;
end;
$$;
revoke all on function private.second_contact_check() from public, anon, authenticated;

-- ── 2. The watchdog: a hello is never handed to the team ──
create or replace function private.viber_watchdog()
returns void
language plpgsql
security definer
set search_path to ''
as $function$
DECLARE
  v_ids BIGINT[];
  v_text TEXT;
BEGIN
  WITH handed AS (
    UPDATE public.viber_outbox o SET status = 'manual'
    WHERE o.kind <> 'second_contact'
      AND (o.status = 'failed'
       OR (o.status = 'queued' AND o.created_at < now() - interval '10 minutes')
       OR (o.status = 'sending' AND o.claimed_at < now() - interval '10 minutes'))
    RETURNING o.id, o.user_id, o.phone, o.body, o.kind, o.error
  )
  SELECT array_agg(h.id ORDER BY h.id),
         string_agg(
           '• ' || COALESCE(NULLIF(trim(u.username), ''), u.email, 'borrower') || '  +' || h.phone
             || CASE h.kind WHEN 'welcome' THEN ' (just turned on Viber)' ELSE '' END
             || CASE WHEN h.error IS NOT NULL THEN ' ⚠️ relay: ' || h.error ELSE '' END
             || E'\n' || h.body,
           E'\n\n' ORDER BY h.id)
  INTO v_ids, v_text
  FROM handed h LEFT JOIN public.users u ON u.id = h.user_id;

  IF v_ids IS NULL THEN
    RETURN;
  END IF;

  PERFORM private.viber_team_post(
    '💜 Send on Viber by hand (' || array_length(v_ids, 1) || '), the relay didn''t:' || E'\n\n' || v_text);
  INSERT INTO private.viber_alerts (kind, message) VALUES ('manual', left(v_text, 2000));
END;
$function$;

-- ── 3. What the relay hands in: the answer to a hello checks the number at once ──
create or replace function public.viber_relay_inbound(p_token text, p_phone text, p_body text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_body TEXT := left(trim(COALESCE(p_body, '')), 2000);
  v_uid UUID;
  v_name TEXT;
  v_accounts INTEGER;
  v_marked INTEGER;
BEGIN
  IF NOT private.viber_relay_token_ok(p_token) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF v_phone = '' OR v_body = '' THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.viber_inbox WHERE phone = v_phone AND body = v_body AND received_at > now() - interval '10 minutes') THEN
    RETURN;
  END IF;

  -- A person is named only when exactly one account has this number.
  SELECT count(*) INTO v_accounts FROM public.users WHERE viber_number = v_phone;
  IF v_accounts = 1 THEN
    SELECT id, COALESCE(NULLIF(trim(username), ''), email) INTO v_uid, v_name
    FROM public.users WHERE viber_number = v_phone;
  ELSIF v_accounts = 0 THEN
    -- Not a reminder number: the number somebody typed as the app they use most.
    SELECT count(*) INTO v_accounts FROM public.users WHERE second_contact_app = 'viber' AND second_contact_number = v_phone;
    IF v_accounts = 1 THEN
      SELECT id, COALESCE(NULLIF(trim(username), ''), email) INTO v_uid, v_name
      FROM public.users WHERE second_contact_app = 'viber' AND second_contact_number = v_phone;
    END IF;
  END IF;

  INSERT INTO public.viber_inbox (user_id, phone, body) VALUES (v_uid, v_phone, v_body);

  -- That number writing to us is the check of a typed Viber number.
  UPDATE public.users SET second_contact_checked_at = now()
   WHERE second_contact_app = 'viber' AND second_contact_number = v_phone AND second_contact_checked_at IS NULL;
  GET DIAGNOSTICS v_marked = ROW_COUNT;
  -- A plain yes to our hello needs nobody.
  IF v_marked > 0 AND v_body ~* '^\s*(yes|yes po|oo|opo|ok|okay|y|yep|yup)\W*$' THEN
    RETURN;
  END IF;

  PERFORM private.viber_team_post(
    '💬 Viber from ' || COALESCE(v_name, 'unknown borrower') || ' (+' || v_phone
      || CASE WHEN v_accounts > 1 THEN ', saved on ' || v_accounts || ' accounts' ELSE '' END || '):' || E'\n' || v_body
      || E'\n\n' || 'Reply in Viber on the Mac emulator, or on Messenger.');
END;
$function$;

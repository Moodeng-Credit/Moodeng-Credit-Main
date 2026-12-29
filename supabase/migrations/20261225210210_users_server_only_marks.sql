-- Columns on public.users that a signed-in person could still change on their own row through the REST API:
-- the block marks (blocked_for_good_at, ghosted_at, ghosted_by, loan_access_reject_reason) and whatsapp_number.
-- A person blocked for good could swap the number on the old account, so the next account that verifies it was no
-- longer blocked, and anyone could replace a confirmed number while it still counted as confirmed.
-- No page writes these columns. The writers are the edge functions (service key) and functions owned by postgres.
-- The old value is kept quietly instead of raising, so a save that also carries other fields still goes through.
-- A future screen where someone types a WhatsApp number must confirm it on the server (start_whatsapp_verification):
-- a direct save of whatsapp_number from the browser will look fine and not stick.
-- The same swap was possible without touching the column: a blocked person could ask for a new code and send it from
-- another WhatsApp or Facebook, and the server then moved the account to that one. start_contact_verification now
-- refuses them (part 3).
-- Safe to run again.
set lock_timeout = '3s';

do $g$
declare
  v_body text := (select prosrc from pg_proc where oid = 'public.start_contact_verification(text)'::regprocedure);
begin
  -- Part 3 is a copy of the live function plus one check. If that one changed since, copy it again.
  -- The two versions are the live one and 20260922000000 (the same code with a comment in it).
  if md5(v_body) not in ('38b8fd656869c42afc0d57fe448369f4', '5685868a7d7111e0594f2f029596934a') and position('blocked_for_good_at' in v_body) = 0 then
    raise exception 'start_contact_verification is not the version this migration was written for';
  end if;
end $g$;

create or replace function app_private.keep_user_block_marks_server_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Not SECURITY DEFINER on purpose: current_user must be the role that is saving.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.blocked_for_good_at := null;
    new.ghosted_at := null;
    new.ghosted_by := null;
    new.loan_access_reject_reason := null;
    new.whatsapp_number := null;
    return new;
  end if;
  if new.blocked_for_good_at is distinct from old.blocked_for_good_at
     or new.ghosted_at is distinct from old.ghosted_at
     or new.ghosted_by is distinct from old.ghosted_by
     or new.loan_access_reject_reason is distinct from old.loan_access_reject_reason
     or new.whatsapp_number is distinct from old.whatsapp_number then
    raise warning 'users_block_marks: % tried to change server-only columns, kept as they were', new.id;
    new.blocked_for_good_at := old.blocked_for_good_at;
    new.ghosted_at := old.ghosted_at;
    new.ghosted_by := old.ghosted_by;
    new.loan_access_reject_reason := old.loan_access_reject_reason;
    new.whatsapp_number := old.whatsapp_number;
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_user_block_marks_server_only() from public;

-- BEFORE triggers run in name order. This name must stay before users_*: users_reject_when_whatsapp_rejected
-- sets the same marks itself when a number belongs to a blocked account.
create or replace trigger trg_keep_block_marks_server_only
  before insert or update of blocked_for_good_at, ghosted_at, ghosted_by, loan_access_reject_reason, whatsapp_number
  on public.users
  for each row execute function app_private.keep_user_block_marks_server_only();

-- Second lock for names shown on pages: < and > are taken out of a username. Taken out, not refused. If the
-- cleaned name is already taken, the save gets the usual "taken" error (users_username_key), as for any other name.
-- A name without them never reaches the function (the WHEN below). For every role, server code too.
create or replace function app_private.strip_username_angle_brackets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.username := translate(new.username, '<>', '');
  if btrim(new.username) = '' then
    new.username := 'user-' || left(new.id::text, 6);
  end if;
  return new;
end;
$$;
revoke all on function app_private.strip_username_angle_brackets() from public;

create or replace trigger trg_strip_username_angle_brackets
  before insert or update of username
  on public.users
  for each row when (new.username ~ '[<>]')
  execute function app_private.strip_username_angle_brackets();

-- Part 3. Blocked for good and already confirmed on this channel: no new code, so the number or Facebook we know stays
-- on the blocked account. One that was never confirmed can still be: that only adds to what we know. The pages show
-- their usual "couldn't start" text. start_whatsapp_verification and start_or_reuse_messenger_code both end up here.
-- Grants stay as they are (create or replace keeps them).
create or replace function public.start_contact_verification(p_channel text default 'whatsapp')
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_code TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_channel NOT IN ('whatsapp', 'messenger') THEN
    RAISE EXCEPTION 'Unsupported verification channel: %', p_channel;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
     WHERE u.id = v_user_id
       AND u.blocked_for_good_at IS NOT NULL
       AND CASE p_channel WHEN 'whatsapp' THEN u.whatsapp_verified_at ELSE u.messenger_verified_at END IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Verification is not available for this account';
  END IF;

  v_code := 'MDNG-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));

  DELETE FROM public.contact_verification_codes
  WHERE user_id = v_user_id AND channel = p_channel AND verified_at IS NULL;

  INSERT INTO public.contact_verification_codes (user_id, channel, code)
  VALUES (v_user_id, p_channel, v_code);

  RETURN v_code;
END;
$function$;

reset lock_timeout;

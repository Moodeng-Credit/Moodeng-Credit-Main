-- "Open Messenger" notes the time, so the chat can be connected by timing when somebody only says hi. That time can now
-- be noted 6 times a day per person (Manila day), counted together for the button in the app and the /fb/<code> page.
-- After that both functions do nothing and say nothing: the code itself still connects them.
--
-- The count is per person, not per code: a new code replaces the old row. It uses the counter the other daily limits use
-- (app_private.flood_guard_take, 20261130170500). A tap with no live code is not counted.
-- Both bodies are the live ones of 2026-12-25 plus the count (md5 of prosrc before: mark_messenger_chat_opened
-- 2a13eca7c62d1b014d505042872f9421, mark_messenger_chat_opened_by_code 4e16dbb519b03678b1d313b69f744945).
-- It stops if a live body is another one: run the whole file in one transaction, so nothing after the check is kept. Grants and search_path stay as they are. Safe to run again.
--
-- ROLLBACK (the bodies before this file; grants stay):
--   mark_messenger_chat_opened: the create statement in 20261011010000_messenger_chat_opened.sql.
--   mark_messenger_chat_opened_by_code: the create statement in 20261013120000_messenger_chat_opened_by_code.sql.
set lock_timeout = '3s';

do $guard$
declare
  f record;
begin
  if to_regprocedure('app_private.flood_guard_take(uuid,text,integer,integer)') is null then
    raise exception 'flood_guard_take is missing';
  end if;
  for f in
    select * from (values
      ('public.mark_messenger_chat_opened()', '2a13eca7c62d1b014d505042872f9421', '0d3a06d833ae074db2d405d90cf7cfaa'),
      ('public.mark_messenger_chat_opened_by_code(text)', '4e16dbb519b03678b1d313b69f744945', 'a9a418fafba750bbd07cef1f28e15e4a')
    ) v(sig, was, now_is)
  loop
    if not exists (select 1 from pg_proc p
                    where p.oid = to_regprocedure(f.sig) and md5(p.prosrc) in (f.was, f.now_is)) then
      raise exception '% is not the one we know', f.sig;
    end if;
  end loop;
end;
$guard$;

create or replace function public.mark_messenger_chat_opened()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
   v_user UUID := auth.uid();
   v_id UUID;
BEGIN
   SELECT id INTO v_id
     FROM public.contact_verification_codes
    WHERE user_id = v_user
      AND channel = 'messenger'
      AND verified_at IS NULL
      AND expires_at > now()
    ORDER BY created_at DESC
    LIMIT 1;

   IF v_id IS NOT NULL AND app_private.flood_guard_take(v_user, 'messenger_chat_opened', 6, 6) THEN
      UPDATE public.contact_verification_codes SET chat_opened_at = now() WHERE id = v_id;
   END IF;
END;
$function$;

create or replace function public.mark_messenger_chat_opened_by_code(p_code text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
   v_misses INT;
   v_id UUID;
   v_user UUID;
BEGIN
   IF p_code IS NULL OR upper(p_code) !~ '^MDNG-[A-Z0-9]{4,12}$' THEN
      RETURN;
   END IF;

   SELECT count(*) INTO v_misses
     FROM public.messenger_handoff_attempts
    WHERE NOT ok AND attempted_at > now() - interval '10 minutes';
   IF v_misses > 20 THEN
      RETURN;
   END IF;

   SELECT id, user_id INTO v_id, v_user
     FROM public.contact_verification_codes
    WHERE code = upper(p_code)
      AND channel = 'messenger'
      AND verified_at IS NULL
      AND expires_at > now()
    ORDER BY created_at DESC
    LIMIT 1;

   INSERT INTO public.messenger_handoff_attempts (ok) VALUES (v_id IS NOT NULL);
   -- The same daily count as mark_messenger_chat_opened.
   IF v_id IS NOT NULL AND app_private.flood_guard_take(v_user, 'messenger_chat_opened', 6, 6) THEN
      UPDATE public.contact_verification_codes SET chat_opened_at = now() WHERE id = v_id;
   END IF;
END;
$function$;

reset lock_timeout;

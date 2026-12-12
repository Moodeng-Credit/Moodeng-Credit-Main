-- WhatsApp pass for one request (owner, 2026-12-12).
--
-- Every loan request needs a confirmed WhatsApp (20261115, trg_enforce_loan_request_contact_lines). A returning
-- borrower who repaid on time was stopped for proof of income first and would then have met the WhatsApp step.
-- The team can now let one person send without it for a short while: users.whatsapp_waived_until, with a note
-- the team reads on the borrower's admin page. Once it lapses the rule is back, so the next request asks for
-- WhatsApp as usual. Set by the team with SQL (service role) only.
--
--   update public.users set whatsapp_waived_until = now() + interval '14 days', whatsapp_waived_note = '...' where id = '...';
--
-- Rollback: re-run the function body from 20261115 (git history) and drop the two columns and the trigger.

alter table public.users add column if not exists whatsapp_waived_until timestamptz;
alter table public.users add column if not exists whatsapp_waived_note text;

-- Borrowers can read their own row (the form needs it) but never write the pass.
create or replace function public.enforce_whatsapp_waiver_server_only()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.whatsapp_waived_until := null;
    new.whatsapp_waived_note := null;
    return new;
  end if;
  if new.whatsapp_waived_until is distinct from old.whatsapp_waived_until
     or new.whatsapp_waived_note is distinct from old.whatsapp_waived_note then
    raise exception 'users: the WhatsApp pass can only be set by the team';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_enforce_whatsapp_waiver_server_only on public.users;
create trigger trg_enforce_whatsapp_waiver_server_only
  before insert or update on public.users
  for each row execute function public.enforce_whatsapp_waiver_server_only();

-- Same function as live on 2026-12-12, with one change: a pass that has not lapsed stands in for a confirmed WhatsApp.
create or replace function private.enforce_loan_request_contact_lines()
returns trigger
language plpgsql
set search_path to ''
as $function$
DECLARE
  u record;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR new.borrower_user_id IS NULL THEN
    RETURN new;
  END IF;
  IF new.borrower_user_id IN ('28cd3b3e-a975-48ab-9db3-a23f74c01d42'::uuid, 'a629dfa3-ebe0-4365-b267-294b19a6ead1'::uuid) THEN
    RETURN new;
  END IF;

  -- Indonesia track: read from the account only, never from the loan row the caller sent.
  SELECT messenger_psid, messenger_verified_at, whatsapp_verified_at, whatsapp_waived_until, market
    INTO u
    FROM public.users WHERE id = new.borrower_user_id;
  IF NOT FOUND OR coalesce(u.market, '') = 'ID' THEN
    RETURN new;
  END IF;

  IF u.messenger_psid IS NULL OR u.messenger_verified_at IS NULL THEN
    RAISE EXCEPTION 'contact_lines_missing: connect Facebook Messenger (send the code) before requesting a loan'
      USING ERRCODE = 'P0001';
  END IF;
  IF u.whatsapp_verified_at IS NULL
     AND (u.whatsapp_waived_until IS NULL OR u.whatsapp_waived_until <= now())
     AND coalesce(public.get_whatsapp_reminders_enabled(), false) THEN
    RAISE EXCEPTION 'contact_lines_missing: confirm your WhatsApp before requesting a loan'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN new;
END;
$function$;

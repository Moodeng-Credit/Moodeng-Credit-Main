-- One WhatsApp number = one Moodeng account (George 2026-12-02: "dont let people signup with the same
-- whatsapp"). A mule account got through on 12-01: a second account was signed up on the same phone,
-- verified the first borrower's WhatsApp number, and its $10 cash-out went to the first borrower's
-- GCrypto. The linked-accounts check only cares about links to *bad* accounts, so a shared number with
-- an approved borrower in good standing raised nothing.
--
-- From now on a WhatsApp number already verified on another (non-test) account can't be verified again.
-- sendpulse-messenger-verify / whatsapp-webhook ask whatsapp_taken_by() first and tell the person on
-- WhatsApp; the trigger below is the backstop for every other path (it quietly keeps the old values).
--
-- Not touched: accounts that already share a number (grandfathered), and numbers on a 🚫 Blocked-for-good
-- account — reject_when_whatsapp_rejected rejects and ghosts those quietly, which is better than telling.
-- Kill switch: telegram_bot_settings.whatsapp_one_account = 'off'.

insert into public.telegram_bot_settings (key, value) values ('whatsapp_one_account', 'on')
on conflict (key) do nothing;

-- The other account already holding this verified WhatsApp number, or null. Null too when the rule
-- is off, when p_user is a test account, or when the number is on a blocked-for-good account.
create or replace function public.whatsapp_taken_by(p_user uuid, p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  owner public.users%rowtype;
begin
  if length(digits) < 8 then return null; end if;
  if coalesce((select value from public.telegram_bot_settings where key = 'whatsapp_one_account'), 'on') = 'off' then
    return null;
  end if;
  if exists (select 1 from public.users me where me.id = p_user and coalesce(me.is_test, false)) then
    return null;
  end if;
  if exists (
    select 1 from public.users u
     where regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') = digits
       and u.whatsapp_verified_at is not null and u.id <> p_user and u.blocked_for_good_at is not null
  ) then
    return null; -- the blocked-for-good trigger handles it, quietly
  end if;

  select * into owner
    from public.users u
   where regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') = digits
     and u.whatsapp_verified_at is not null
     and u.id <> p_user
     and not coalesce(u.is_test, false)
   order by u.whatsapp_verified_at
   limit 1;
  if not found then return null; end if;

  return jsonb_build_object(
    'user_id', owner.id,
    'username', owner.username,
    'display_name', owner.display_name,
    'status', owner.loan_access_status
  );
end;
$$;
revoke all on function public.whatsapp_taken_by(uuid, text) from public, anon, authenticated;
grant execute on function public.whatsapp_taken_by(uuid, text) to service_role;

-- Backstop: a verification of a number another account already holds doesn't stick.
create or replace function public.keep_whatsapp_one_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.whatsapp_number is null or new.whatsapp_verified_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.whatsapp_number is not distinct from old.whatsapp_number
     and old.whatsapp_verified_at is not null then
    return new; -- same number they already had
  end if;
  if public.whatsapp_taken_by(new.id, new.whatsapp_number) is null then
    return new;
  end if;

  raise warning 'whatsapp_one_account: % tried a WhatsApp number already on another account', new.id;
  if tg_op = 'INSERT' then
    new.whatsapp_verified_at := null;
    new.whatsapp_number := null;
    new.whatsapp_contact_id := null;
  else
    new.whatsapp_verified_at := old.whatsapp_verified_at;
    new.whatsapp_number := old.whatsapp_number;
    new.whatsapp_contact_id := old.whatsapp_contact_id;
    new.notif_whatsapp := old.notif_whatsapp;
  end if;
  return new;
end;
$$;

-- "users_keep_…" sorts before "users_reject_when_whatsapp_rejected", so this runs first; numbers on a
-- blocked-for-good account pass through here untouched and that trigger still ghosts them.
drop trigger if exists users_keep_whatsapp_one_account on public.users;
create trigger users_keep_whatsapp_one_account
  before insert or update of whatsapp_number, whatsapp_verified_at on public.users
  for each row execute function public.keep_whatsapp_one_account();

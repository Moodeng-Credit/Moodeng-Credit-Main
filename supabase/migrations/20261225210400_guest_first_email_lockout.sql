-- When the first email of a guest account is confirmed, every earlier way into the account ends: its sessions, a
-- password, passkeys, and sign-ins that were started but not finished (a Facebook/Google link in auth.flow_state and a
-- phone change). From then on the account belongs to the person who reads that inbox.
--
-- The person confirming stays signed in (supabase/auth v2.200.0, verify.go verifyPost / emailChangeVerify and
-- models/user.go ConfirmEmailChange): the email moves from email_change to email in one UPDATE, and the new session is
-- made after it, in the same transaction. is_anonymous is already false by then, so it cannot be the test here.
-- This holds while "Confirm email" is on: with it off, a guest's own email change makes no new session.
-- The mail has to link to /auth/confirm with token_hash (it does), so a link opened in another browser signs in there.
--
-- Left alone on purpose: linking Google or Facebook and admin edits (they write email alone), accounts with a confirmed
-- phone, and accounts with a real outside login.
-- STILL OPEN: what this does not cover is in the notes kept outside the repository.
-- Applied on live on 2026-12-29. Safe to run again.
--
-- ROLLBACK:
--   drop trigger if exists on_auth_user_first_email_lockout on auth.users;
--   drop function if exists public.lock_out_before_first_email();
set local lock_timeout = '3s';

create or replace function public.lock_out_before_first_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only the confirm step: one UPDATE moves email_change into email and empties it.
  if coalesce(old.email, '') <> ''
     or coalesce(new.email, '') = ''
     or coalesce(old.email_change, '') = ''
     or coalesce(new.email_change, '') <> ''
     or lower(new.email) <> lower(old.email_change)
     or old.phone_confirmed_at is not null then
    return new;
  end if;
  -- A real outside login (Facebook, Google) stays a login on the account anyway: see STILL OPEN above.
  if exists (select 1 from auth.identities i
              where i.user_id = new.id and i.provider not in ('email', 'phone')) then
    return new;
  end if;

  -- If these fail, the confirm fails too: better than leaving the earlier sign-in open.
  -- Only by linking_target_id: an emailed-link confirm still needs its own row, which has user_id.
  delete from auth.flow_state where linking_target_id = new.id;
  delete from auth.sessions where user_id = new.id;
  update auth.users set encrypted_password = '', phone_change = '', phone_change_token = ''
   where id = new.id
     and (coalesce(encrypted_password, '') <> '' or coalesce(phone_change, '') <> '' or coalesce(phone_change_token, '') <> '');
  begin
    delete from auth.webauthn_credentials where user_id = new.id;
  exception when others then
    raise warning 'lock_out_before_first_email: passkeys not cleared for %: %', new.id, sqlerrm;
  end;
  raise log 'lock_out_before_first_email: earlier access ended for %', new.id;
  return new;
end;
$$;

revoke all on function public.lock_out_before_first_email() from public, anon, authenticated;

create or replace trigger on_auth_user_first_email_lockout
  after update of email on auth.users
  for each row execute function public.lock_out_before_first_email();

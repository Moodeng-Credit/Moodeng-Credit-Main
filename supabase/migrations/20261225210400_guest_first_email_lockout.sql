-- A guest account can be made with somebody else's email. When that person later confirms the email, they land in the
-- account the maker already holds, and the maker's sign-in kept working. Now the first confirmed email ends every
-- earlier sign-in, password and passkey on the account.
--
-- Why the person confirming stays signed in (supabase/auth v2.200.0, verify.go verifyPost / emailChangeVerify and
-- models/user.go ConfirmEmailChange): the email moves from email_change to email in one UPDATE, and the new session is
-- made after it, in the same transaction. is_anonymous is already false by then, so it cannot be the test here.
-- This holds while "Confirm email" is on: with it off, a guest's own email change makes no new session.
--
-- Left alone on purpose: linking Google or Facebook and admin edits (they write email alone), accounts with a confirmed
-- phone, and accounts with a real outside login. An access token already handed out works until it runs out.
-- Safe to run again.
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
  -- A real outside login (Facebook, Google) already proves who holds the account.
  if exists (select 1 from auth.identities i
              where i.user_id = new.id and i.provider not in ('email', 'phone')) then
    return new;
  end if;

  -- If these two fail, the confirm fails too: better than leaving the earlier sign-in open.
  delete from auth.sessions where user_id = new.id;
  update auth.users set encrypted_password = ''
   where id = new.id and coalesce(encrypted_password, '') <> '';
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

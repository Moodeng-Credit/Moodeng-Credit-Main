-- public.users, two rules for what an account saves about itself:
--  1. One wallet, one account, whatever the letter case. users_wallet_address_key stays; this index stands next to it. Its
--     name contains the old one because src/hooks/useWalletSync.ts looks for that text to say "Wallet Already Attached".
--     An account can still save its own wallet again in another letter case.
--  2. facebook_profile_url and walt_address are saved by save_my_facebook_profile, save_my_walt_address and our server.
--     A direct write from the app's roles keeps the old value (on a new row trg_reset_id_track_columns_on_insert already
--     empties them). No screen writes them directly.
-- Safe to run again. No row changes. If two accounts share a wallet by then, the index is refused and nothing is changed.
--
-- ROLLBACK:
--   drop index if exists public.lower_users_wallet_address_key;
--   drop trigger if exists trg_keep_contact_links_server_only on public.users;
--   drop function if exists app_private.keep_contact_links_server_only();
set lock_timeout = '3s';

create unique index if not exists lower_users_wallet_address_key on public.users (lower(wallet_address));

create or replace function app_private.keep_contact_links_server_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Not SECURITY DEFINER on purpose, and not the role in the login token: the two save functions run as their owner,
  -- so only current_user tells a direct write from theirs.
  if current_user in ('authenticated', 'anon') then
    new.facebook_profile_url := old.facebook_profile_url;
    new.walt_address := old.walt_address;
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_contact_links_server_only() from public;

create or replace trigger trg_keep_contact_links_server_only
  before update of facebook_profile_url, walt_address on public.users
  for each row execute function app_private.keep_contact_links_server_only();

reset lock_timeout;

-- public.users, three rules for what an account saves about itself:
--  1. One wallet, one account, whatever the letter case. users_wallet_address_key stays; this index stands next to it. Its
--     name contains the old one because src/hooks/useWalletSync.ts looks for that text to say "Wallet Already Attached".
--     An account can still save its own wallet again in another letter case.
--  2. facebook_profile_url and walt_address are saved by save_my_facebook_profile, save_my_walt_address and our server.
--     A direct write from the app's roles keeps the old value (on a new row trg_reset_id_track_columns_on_insert already
--     empties them). No screen writes them directly.
--  3. public.save_my_facebook_profile refuses a profile link another account has ('facebook_profile_in_use'), as
--     save_my_walt_address already does for its address.
-- Safe to run again. No row changes. If two accounts share a wallet by then, the index is refused and nothing is changed.
--
-- ROLLBACK:
--   drop index if exists public.lower_users_wallet_address_key;
--   drop trigger if exists trg_keep_contact_links_server_only on public.users;
--   drop function if exists app_private.keep_contact_links_server_only();
--   public.save_my_facebook_profile from 20261107120000_indonesia_track.sql.
set lock_timeout = '3s';

-- Stop if the live function is not the one this file was written from (first value) or the one it makes (second value).
do $guard$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.save_my_facebook_profile(text, boolean)'::regprocedure)
     not in ('1f81130e00403806f3fc9ac5b449ed46', '02dc625b23bc2377c8af92a4b81badbd') then
    raise exception 'public.save_my_facebook_profile is not the one we know';
  end if;
end;
$guard$;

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

create or replace function public.save_my_facebook_profile(p_url text, p_followed boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_url text := trim(coalesce(p_url, ''));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if v_url !~* '^(https?://)?([a-z0-9-]+\.)?(facebook\.com|fb\.com|fb\.me)/[^\s]{2,}$' then
    raise exception 'facebook_profile_invalid';
  end if;
  if v_url !~* '^https?://' then v_url := 'https://' || v_url; end if;
  if not coalesce(p_followed, false) then raise exception 'facebook_follow_required'; end if;
  v_url := left(v_url, 300);
  -- One profile, one account, compared the way public.linked_accounts does. Saving your own again is fine.
  if exists (select 1 from public.users u
              where lower(rtrim(u.facebook_profile_url, '/')) = lower(rtrim(v_url, '/')) and u.id <> auth.uid()) then
    raise exception 'facebook_profile_in_use';
  end if;
  update public.users
     set facebook_profile_url = v_url,
         facebook_page_followed_at = coalesce(facebook_page_followed_at, now())
   where id = auth.uid();
end;
$function$;

reset lock_timeout;

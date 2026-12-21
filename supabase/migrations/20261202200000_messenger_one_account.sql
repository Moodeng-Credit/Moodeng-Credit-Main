-- One Messenger (Facebook) = one Moodeng account (George 2026-12-02, after the WhatsApp mule case: "block
-- Messenger"). Until now the same Messenger could confirm two accounts ("Allowed, but the card warns"); the
-- second account was only stopped when the first was rejected (reject_when_facebook_rejected). Two approved
-- borrowers had a second account on their Messenger, waiting for approval.
--
-- From now on a Messenger contact already verified on another (non-test) account can't be verified again.
-- sendpulse-messenger-verify asks messenger_taken_by() first and tells the person in Messenger; the team
-- "mark verified" button asks too. The trigger below is the backstop for every other path (it quietly keeps
-- the old values).
--
-- Not touched: accounts that already share a Messenger (grandfathered), and a Messenger whose other account is
-- rejected / ghosted / blocked / blocked for good — there reject_when_facebook_rejected rejects the new
-- account, as before. Account merge (account_merge_finish) frees the old account's Messenger before moving it,
-- so it passes. Kill switch: telegram_bot_settings.messenger_one_account = 'off'.

insert into public.telegram_bot_settings (key, value) values ('messenger_one_account', 'on')
on conflict (key) do nothing;

create or replace function public.messenger_taken_by(p_user uuid, p_psid text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  owner public.users%rowtype;
begin
  if nullif(btrim(coalesce(p_psid, '')), '') is null then return null; end if;
  if coalesce((select value from public.telegram_bot_settings where key = 'messenger_one_account'), 'on') = 'off' then
    return null;
  end if;
  if exists (select 1 from public.users me where me.id = p_user and coalesce(me.is_test, false)) then
    return null;
  end if;

  select * into owner
    from public.users u
   where u.messenger_psid = p_psid
     and u.messenger_verified_at is not null
     and u.id <> p_user
     and not coalesce(u.is_test, false)
     and coalesce(u.loan_access_status, 'none') <> 'rejected'
     and u.ghosted_at is null
     and u.blocked_for_good_at is null
     and coalesce(u.account_status, 'active') not in ('blocked', 'banned')
   order by u.messenger_verified_at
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
revoke all on function public.messenger_taken_by(uuid, text) from public, anon, authenticated;
grant execute on function public.messenger_taken_by(uuid, text) to service_role;

-- One refusal message per person per minute, 5 a day (the SendPulse flow and sendpulse-events can both post
-- the same code; the timing match posts again). bucket 'alert' = the team line, once a day.
create or replace function public.messenger_taken_notice_take(p_user uuid, p_kind text)
returns boolean
language sql
volatile
security definer
set search_path = public
as $$
  select case when p_kind = 'alert'
              then app_private.flood_guard_take(p_user, 'messenger_taken_alert', 1, 1)
              else app_private.flood_guard_take(p_user, 'messenger_taken_reply', 1, 5) end;
$$;
revoke all on function public.messenger_taken_notice_take(uuid, text) from public, anon, authenticated;
grant execute on function public.messenger_taken_notice_take(uuid, text) to service_role;

create or replace function public.keep_messenger_one_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.messenger_psid is null or new.messenger_verified_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.messenger_psid is not distinct from old.messenger_psid
     and old.messenger_verified_at is not null then
    return new; -- same Messenger they already had
  end if;
  if public.messenger_taken_by(new.id, new.messenger_psid) is null then
    return new;
  end if;

  raise warning 'messenger_one_account: % tried a Messenger already on another account', new.id;
  if tg_op = 'INSERT' then
    new.messenger_verified_at := null;
    new.messenger_psid := null;
  else
    new.messenger_verified_at := old.messenger_verified_at;
    new.messenger_psid := old.messenger_psid;
  end if;
  return new;
end;
$$;

-- "users_keep_…" sorts before "users_reject_when_facebook_rejected", so this runs first; a Messenger whose
-- other account is rejected passes through here and that trigger still rejects the new account.
drop trigger if exists users_keep_messenger_one_account on public.users;
create trigger users_keep_messenger_one_account
  before insert or update of messenger_psid, messenger_verified_at on public.users
  for each row execute function public.keep_messenger_one_account();

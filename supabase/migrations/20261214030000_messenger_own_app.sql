-- Messenger through our own Meta app (Moodeng Messaging), first slice: confirm a borrower's Facebook from
-- our own webhook (sendpulse-events?meta=1) and send in-window messages straight to Meta, so SendPulse's
-- 500-person cap can't stop them. See _shared/metaInbound.ts, _shared/metaLink.ts, _shared/messengerDirect.ts.
--
-- Switch: telegram_bot_settings.messenger_own_app
--   'off'  (default) nothing changes: our webhook only logs, as before.
--   'link' a typed MDNG code that reaches our webhook confirms the borrower. Quiet: SendPulse's flow still
--          answers them while it is the default routed app.
--   'full' the same, plus our own "connected" reply and a straight-to-Meta send when SendPulse fails.
--
-- TWO IDS FOR ONE PERSON. users.messenger_psid keeps holding the SendPulse contact id (23 functions, the
-- one-account trigger and every SendPulse send read it that way). Facebook's own Page-scoped id (PSID) now
-- lives next to it in messenger_meta_links. Someone confirmed through our app whom SendPulse has never seen
-- gets the PSID in users.messenger_psid too (all digits, so it can't be mistaken for a SendPulse id), so the
-- "Messenger connected" checks keep passing; sends to an all-digit id go straight to Meta, and the id is
-- swapped for the SendPulse one if SendPulse reports the same person later.

insert into public.telegram_bot_settings (key, value) values ('messenger_own_app', 'off')
on conflict (key) do nothing;

create table if not exists public.messenger_meta_links (
   user_id uuid primary key references public.users (id) on delete cascade,
   meta_psid text not null check (meta_psid ~ '^[0-9]{5,25}$'),
   source text not null default 'own_app',
   linked_at timestamptz not null default now()
);
create index if not exists messenger_meta_links_psid_idx on public.messenger_meta_links (meta_psid);
alter table public.messenger_meta_links enable row level security;
revoke all on public.messenger_meta_links from public, anon, authenticated;
grant select, insert, update, delete on public.messenger_meta_links to service_role;
comment on table public.messenger_meta_links is
   'Facebook Page-scoped id (PSID) of each borrower''s confirmed Messenger. users.messenger_psid holds the SendPulse contact id. Server only.';

-- PSID → SendPulse contact lookups read the sender id out of the logged event.
create index if not exists messenger_contact_events_sender_idx
   on public.messenger_contact_events ((payload->'info'->'message'->'channel_data'->>'sender_id'), created_at desc)
   where payload is not null;

-- Everyone already confirmed whose PSID our event log knows.
insert into public.messenger_meta_links (user_id, meta_psid, source)
select u.id, private.messenger_meta_psid(u.messenger_psid), 'backfill'
  from public.users u
 where u.messenger_psid is not null
   and u.messenger_verified_at is not null
   and private.messenger_meta_psid(u.messenger_psid) is not null
on conflict (user_id) do nothing;

-- The PSID behind either kind of id. As before for a SendPulse contact id (its latest logged sender id);
-- an all-digit id is a PSID already. Everything that used this (meta_reminder_claim) now also works for
-- someone whose id on file is their PSID.
create or replace function private.messenger_meta_psid(p_contact_id text)
returns text language sql stable security definer set search_path = ''
as $$
   select case when p_contact_id ~ '^[0-9]{5,25}$' and p_contact_id <> '1148756028310286' then p_contact_id
   else (
      select e.payload->'info'->'message'->'channel_data'->>'sender_id'
        from public.messenger_contact_events e
       where e.contact_id = p_contact_id
         and e.payload->'info'->'message'->'channel_data'->>'sender_id' ~ '^[0-9]{5,25}$'
         and e.payload->'info'->'message'->'channel_data'->>'sender_id' <> '1148756028310286'
       order by e.created_at desc
       limit 1)
   end;
$$;
revoke all on function private.messenger_meta_psid(text) from public, anon, authenticated;

-- The SendPulse contact a PSID belongs to (its latest logged message), or null when SendPulse never saw them.
create or replace function public.messenger_contact_for_psid(p_psid text)
returns text language sql stable security definer set search_path = ''
as $$
   select e.contact_id
     from public.messenger_contact_events e
    where p_psid ~ '^[0-9]{5,25}$'
      and e.payload is not null
      and e.payload->'info'->'message'->'channel_data'->>'sender_id' = p_psid
      and e.contact_id !~ '^[0-9]{5,25}$'
    order by e.created_at desc
    limit 1;
$$;
revoke all on function public.messenger_contact_for_psid(text) from public, anon, authenticated;
grant execute on function public.messenger_contact_for_psid(text) to service_role;

-- For the edge functions: the PSID behind a stored id (see private.messenger_meta_psid).
create or replace function public.messenger_psid_for(p_id text)
returns text language sql stable security definer set search_path = ''
as $$ select private.messenger_meta_psid(p_id); $$;
revoke all on function public.messenger_psid_for(text) from public, anon, authenticated;
grant execute on function public.messenger_psid_for(text) to service_role;

-- Keep the PSID row true to the id on file. It is written at each confirmation; here it is dropped when
-- the id on file goes away or moves to another Facebook without one (a team reset, admin_move_messenger,
-- account_merge_finish), so a stale row can never make an old Facebook look "taken" or carry a rejection to
-- whoever links it next. Kept for the hand-over (the PSID on file gives way to that person's SendPulse id).
create or replace function public.keep_messenger_meta_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_meta text := private.messenger_meta_psid(new.messenger_psid);
begin
  delete from public.messenger_meta_links l
   where l.user_id = new.id
     and (new.messenger_psid is null
          or (v_meta is not null and v_meta <> l.meta_psid)
          or (v_meta is null and old.messenger_psid is distinct from l.meta_psid));
  return null;
end;
$$;
revoke all on function public.keep_messenger_meta_link() from public, anon, authenticated;
drop trigger if exists users_keep_messenger_meta_link on public.users;
create trigger users_keep_messenger_meta_link
   after update of messenger_psid on public.users
   for each row when (old.messenger_psid is distinct from new.messenger_psid)
   execute function public.keep_messenger_meta_link();

-- One Messenger = one account, now across both kinds of id: the same Facebook person must collide whether
-- each account holds their SendPulse contact id or their PSID. Only the WHERE on the id changed: it now
-- also matches the PSID behind the id (links table) and the SendPulse contact that PSID is logged under.
create or replace function public.messenger_taken_by(p_user uuid, p_psid text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  owner public.users%rowtype;
  v_meta text;     -- the Facebook PSID behind the id
  v_contact text;  -- the SendPulse contact that PSID is logged under, if any
begin
  if nullif(btrim(coalesce(p_psid, '')), '') is null then return null; end if;
  if coalesce((select value from public.telegram_bot_settings where key = 'messenger_one_account'), 'on') = 'off' then
    return null;
  end if;
  if exists (select 1 from public.users me where me.id = p_user and coalesce(me.is_test, false)) then
    return null;
  end if;
  v_meta := private.messenger_meta_psid(p_psid);
  v_contact := public.messenger_contact_for_psid(v_meta);

  select * into owner
    from public.users u
   where (u.messenger_psid = p_psid
          or (v_meta is not null
              and (u.messenger_psid in (v_meta, v_contact)
                   or exists (select 1 from public.messenger_meta_links l where l.user_id = u.id and l.meta_psid = v_meta))))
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

-- A rejected Facebook rejects the next account on it, across both kinds of id too.
create or replace function public.reject_when_facebook_rejected()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  forever boolean;
  retry timestamptz;
  v_meta text;     -- the Facebook PSID behind the id
  v_contact text;  -- the SendPulse contact that PSID is logged under, if any
begin
  if new.messenger_psid is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.messenger_psid is not distinct from old.messenger_psid then
    return new;
  end if;
  if coalesce(new.loan_access_status, 'none') not in ('none', 'pending') then
    return new;
  end if;
  v_meta := private.messenger_meta_psid(new.messenger_psid);
  v_contact := public.messenger_contact_for_psid(v_meta);

  select bool_or(u.loan_access_retry_at is null), max(u.loan_access_retry_at)
    into forever, retry
    from public.users u
   where (u.messenger_psid = new.messenger_psid
          or (v_meta is not null
              and (u.messenger_psid in (v_meta, v_contact)
                   or exists (select 1 from public.messenger_meta_links l where l.user_id = u.id and l.meta_psid = v_meta))))
     and u.id <> new.id
     and u.loan_access_status = 'rejected';

  if forever is null then
    return new;
  end if;

  new.loan_access_status := 'rejected';
  new.loan_access_retry_at := case when forever then null else retry end;
  return new;
end;
$$;

-- The app secret signs Meta's webhook posts (X-Hub-Signature-256). George adds it to the vault as
-- META_APP_SECRET; until then only typed codes that Meta confirms on read-back are accepted.
create or replace function public.read_meta_secret(secret_name text)
returns text
language sql stable security definer
set search_path to ''
as $$
   select decrypted_secret from vault.decrypted_secrets
   where name = secret_name
     and secret_name in ('META_PAGE_MESSAGING_TOKEN', 'META_WEBHOOK_VERIFY_TOKEN', 'META_APP_SECRET')
   limit 1;
$$;
revoke all on function public.read_meta_secret(text) from public, anon, authenticated;
grant execute on function public.read_meta_secret(text) to service_role;

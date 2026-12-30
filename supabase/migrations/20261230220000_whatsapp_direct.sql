-- WhatsApp straight through Meta from our own app, without SendPulse.
--
-- George, 2026-12-30, the day SendPulse stopped its bots (over 500 monthly actives): "okay try to build it without
-- sendpulse". Same number, same WhatsApp account, same approved templates: only what sits behind the number changes.
-- Code: supabase/functions/_shared/metaWhatsApp.ts, supabase/functions/whatsapp-webhook. Guide: docs/WHATSAPP_DIRECT.md.
--
-- Switch: telegram_bot_settings.whatsapp_direct = off | shadow | test | on. It starts on 'off' = nothing changes.
--   shadow  our webhook only writes down what arrives; SendPulse still sends and answers
--   test    people whose accounts are all test accounts, and the phones in whatsapp_direct_test_phones
--   on      everyone: nothing in the WhatsApp code calls SendPulse
--
-- whatsapp_messages: Meta has no way to read a WhatsApp chat back, so what SendPulse kept for us (Admin -> WhatsApp, the
-- answers to the cash-out question) we now keep ourselves. This table holds THE WORDS, which whatsapp_contact_events
-- never did: only the service role can read it (no policies), and the admin function is the only reader.
--
-- Nothing here sends a message or moves a switch that is already there. Safe to run again.
--
-- ROLLBACK: set whatsapp_direct to 'off' (enough by itself), or
-- drop function public.whatsapp_direct_chats(integer); drop table public.whatsapp_messages;
-- and put read_meta_secret back without 'META_WHATSAPP_TOKEN'.

create table if not exists public.whatsapp_messages (
  id bigint generated always as identity primary key,
  -- Meta's own id of the message (wamid...): one row per message, however often Meta delivers it.
  wa_message_id text unique,
  -- The other person's number, digits only.
  phone text not null,
  direction text not null check (direction in ('in', 'out')),
  kind text not null default 'text',
  body text,
  -- Their WhatsApp display name, as Meta sent it with an incoming message.
  profile_name text,
  -- out only: 'app' = our code, 'phone' = typed in the WhatsApp Business app on the business phone.
  sent_by text check (sent_by is null or sent_by in ('app', 'phone')),
  -- out only: sent / delivered / read / failed, as Meta reports it.
  status text,
  status_detail text,
  -- in only: when somebody on the team opened the chat in Admin.
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_messages_phone_idx on public.whatsapp_messages (phone, created_at desc);

alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_messages from anon, authenticated;

-- The chat list of Admin -> WhatsApp: one row per number, newest first.
create or replace function public.whatsapp_direct_chats(p_limit integer default 100)
returns table (
  phone text,
  contact_id text,
  name text,
  last_text text,
  last_kind text,
  last_direction text,
  last_at timestamptz,
  unread integer
)
language sql
stable
security definer
set search_path to ''
as $$
  with last as (
    select distinct on (m.phone) m.phone, m.body, m.kind, m.direction, m.created_at
      from public.whatsapp_messages m
     order by m.phone, m.created_at desc, m.id desc
  )
  select l.phone,
         coalesce(
           (select u.whatsapp_contact_id from public.users u
             where u.whatsapp_number = l.phone and u.whatsapp_contact_id is not null
             order by u.whatsapp_verified_at desc nulls last limit 1),
           'wa:' || l.phone),
         (select m.profile_name from public.whatsapp_messages m
           where m.phone = l.phone and m.profile_name is not null
           order by m.created_at desc limit 1),
         l.body, l.kind, l.direction, l.created_at,
         (select count(*)::integer from public.whatsapp_messages m
           where m.phone = l.phone and m.direction = 'in' and m.read_at is null)
    from last l
   order by l.created_at desc
   limit greatest(1, least(coalesce(p_limit, 100), 500));
$$;

revoke all on function public.whatsapp_direct_chats(integer) from public, anon, authenticated;
grant execute on function public.whatsapp_direct_chats(integer) to service_role;

-- The token of the system user that may send from the WhatsApp account. As it was on live 2026-12-30, plus one name.
create or replace function public.read_meta_secret(secret_name text)
returns text
language sql
stable
security definer
set search_path to ''
as $$
   select decrypted_secret from vault.decrypted_secrets
   where name = secret_name
     and secret_name in ('META_PAGE_MESSAGING_TOKEN', 'META_WEBHOOK_VERIFY_TOKEN', 'META_APP_SECRET', 'META_WHATSAPP_TOKEN')
   limit 1;
$$;

insert into public.telegram_bot_settings (key, value) values ('whatsapp_direct', 'off') on conflict (key) do nothing;

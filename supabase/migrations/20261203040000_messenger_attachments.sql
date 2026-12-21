-- Every photo and file people send the Page on Messenger, kept (George, 2026-12-02: "save all").
-- Before this only photos we were waiting for (proof of income) were saved; the rest lived only in the
-- Facebook Page inbox, whose fbcdn links expire after a few weeks.
-- Written by sendpulse-events as each message arrives, and by admin-messenger { action: 'archive_backfill' }
-- from messenger_contact_events for older ones. Videos are listed but not stored (storage is near the
-- free plan's 1 GB). Switch: telegram_bot_settings.messenger_archive ('off' = stop saving).

insert into storage.buckets (id, name, public, file_size_limit)
values ('messenger-attachments', 'messenger-attachments', false, 10485760)
on conflict (id) do nothing;

create table if not exists public.messenger_attachments (
   id uuid primary key default gen_random_uuid(),
   contact_id text not null,
   user_id uuid references public.users (id) on delete set null,
   kind text not null check (kind in ('image', 'file', 'video')),
   -- The fbcdn URL without its query string: the same media keeps this path while its signed query changes.
   source_key text not null,
   -- Object in the messenger-attachments bucket; null when it wasn't stored (a video, too big, link expired).
   path text,
   mime text,
   size integer,
   skipped text,
   sent_at timestamptz not null,
   created_at timestamptz not null default now(),
   unique (contact_id, source_key)
);

create index if not exists messenger_attachments_user_idx on public.messenger_attachments (user_id, sent_at desc);

alter table public.messenger_attachments enable row level security;
-- Service role only (edge functions); no policies on purpose.

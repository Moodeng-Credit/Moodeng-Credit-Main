-- Calendar invites emailed to the cofounder who isn't hosting (_shared/teamCallInvites.ts), shown as Free.
-- Service role only. Switch: telegram_bot_settings team_call_invites ('on' = sending).
create table if not exists public.team_call_invites (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users (id) on delete cascade,
   host text not null check (host in ('emma', 'george')),
   starts_at timestamptz not null,
   join_url text,
   sequence integer not null default 0,
   ended_at timestamptz,
   created_at timestamptz not null default now()
);
-- One open invite per call: two overlapping runs can't both send it.
create unique index if not exists team_call_invites_open on public.team_call_invites (user_id, host, starts_at) where ended_at is null;
alter table public.team_call_invites enable row level security;
revoke all on public.team_call_invites from anon, authenticated;

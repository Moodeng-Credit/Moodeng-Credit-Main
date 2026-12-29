-- "Did we already tell them this?" for automatic Messenger messages (George, 2026-12-27: a borrower got the same answer
-- four times in 17 minutes, in between the team's own replies). One row per chat and message; taken in one step, so two
-- messages that arrive in the same second cannot both send it. Used by supabase/functions/_shared/sayOnce.ts.
create table if not exists public.messenger_said (
  contact_id text not null,
  key text not null,
  said_at timestamptz not null default now(),
  primary key (contact_id, key)
);
comment on table public.messenger_said is 'When an automatic Messenger message of one kind last went to a chat. Written by the edge functions only.';
alter table public.messenger_said enable row level security;
revoke all on public.messenger_said from anon, authenticated;
grant select, insert, update, delete on public.messenger_said to service_role;

-- True = nobody said it in the last p_minutes, and now it counts as said. False = stay quiet.
create or replace function public.messenger_say_once(p_contact text, p_key text, p_minutes integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.messenger_said as s (contact_id, key)
  values (p_contact, p_key)
  on conflict (contact_id, key) do update set said_at = now()
    where s.said_at <= now() - make_interval(mins => p_minutes);
  return found;
end;
$$;
revoke all on function public.messenger_say_once(text, text, integer) from public, anon, authenticated;
grant execute on function public.messenger_say_once(text, text, integer) to service_role;

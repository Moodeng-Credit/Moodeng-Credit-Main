-- Messenger through our own Meta app, step 1: the bot handlers (menu replies, booking bot, cash-out and
-- repay answers, interview, pre-screening, photo and file intake, support tickets) can run on what Meta
-- sends our own webhook (sendpulse-events?meta=1), not only on what SendPulse forwards.
--
-- While SendPulse is the Page's default app, every message a borrower sends reaches us TWICE: once from
-- SendPulse, once from Meta on the standby lane. One of the two must own it, or the borrower gets two
-- replies, two tickets and two income documents. messenger_inbound is that one owner per message, keyed by
-- Meta's message id (mid), which both routes carry.
--
-- Switch: telegram_bot_settings.messenger_own_inbound
--   'off'      (default) nothing changes. Neither route touches this table.
--   'shadow'   our route only records what it saw, so the two routes can be compared message by message.
--   'test'     shadow for everyone; for accounts marked is_test our route handles the message at once.
--   'backstop' our route waits, then handles any message SendPulse has not delivered (the 500-contact cap).
--   'on'       our route handles every message at once (for when our app is the Page's default app).
-- In every mode but 'off' the SendPulse route claims a message before handling it and skips one already taken.

insert into public.telegram_bot_settings (key, value) values ('messenger_own_inbound', 'off')
on conflict (key) do nothing;

create table if not exists public.messenger_inbound (
   mid text primary key check (length(mid) between 8 and 400),
   psid text,
   meta_seen_at timestamptz,
   sendpulse_seen_at timestamptz,
   handled_by text check (handled_by in ('meta', 'sendpulse')),
   handled_at timestamptz,
   created_at timestamptz not null default now()
);
create index if not exists messenger_inbound_created_idx on public.messenger_inbound (created_at desc);
alter table public.messenger_inbound enable row level security;
revoke all on public.messenger_inbound from public, anon, authenticated;
grant select, insert, update, delete on public.messenger_inbound to service_role;
comment on table public.messenger_inbound is
   'One row per Messenger message (Meta mid): which route saw it (our Meta webhook, SendPulse) and which one handled it. Server only. No message text.';

-- Record that a route saw a message and, with p_claim, try to take it. True only for the one call that
-- takes it: a second route, and a redelivery on the same route, both get false.
create or replace function public.messenger_inbound_seen(p_mid text, p_source text, p_claim boolean, p_psid text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
   if p_mid is null or length(p_mid) < 8 or length(p_mid) > 400 or p_source not in ('meta', 'sendpulse') then
      return false;
   end if;
   insert into public.messenger_inbound (mid, psid, meta_seen_at, sendpulse_seen_at)
   values (p_mid, p_psid, case when p_source = 'meta' then now() end, case when p_source = 'sendpulse' then now() end)
   on conflict (mid) do update
      set meta_seen_at = coalesce(public.messenger_inbound.meta_seen_at, excluded.meta_seen_at),
          sendpulse_seen_at = coalesce(public.messenger_inbound.sendpulse_seen_at, excluded.sendpulse_seen_at),
          psid = coalesce(public.messenger_inbound.psid, excluded.psid);
   -- Rows are only needed while the two routes can still deliver the same message: trim now and then.
   if random() < 0.01 then
      delete from public.messenger_inbound where created_at < now() - interval '30 days';
   end if;
   if not coalesce(p_claim, false) then
      return false;
   end if;
   update public.messenger_inbound set handled_by = p_source, handled_at = now()
    where mid = p_mid and handled_by is null;
   return found;
end;
$$;
revoke all on function public.messenger_inbound_seen(text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.messenger_inbound_seen(text, text, boolean, text) to service_role;

-- Who a Facebook PSID is to us: the SendPulse contact it is logged under (the id every handler and send
-- uses), the account holding it, and whether that account is a test account.
create or replace function public.messenger_inbound_route(p_psid text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
   v_contact text;
   v_user uuid;
   v_test boolean;
begin
   if p_psid is null or p_psid !~ '^[0-9]{5,25}$' then
      return null;
   end if;
   v_contact := public.messenger_contact_for_psid(p_psid);
   -- A Facebook can sit on more than one account (a team member's test accounts): it only counts as a test
   -- one when every account on it is.
   select (array_agg(u.id order by (u.messenger_verified_at is not null) desc, u.messenger_verified_at))[1],
          bool_and(coalesce(u.is_test, false))
     into v_user, v_test
     from public.users u
    where u.messenger_psid in (p_psid, v_contact)
       or exists (select 1 from public.messenger_meta_links l where l.user_id = u.id and l.meta_psid = p_psid);
   return jsonb_build_object('contact_id', coalesce(v_contact, p_psid), 'user_id', v_user, 'is_test', coalesce(v_test, false));
end;
$$;
revoke all on function public.messenger_inbound_route(text) from public, anon, authenticated;
grant execute on function public.messenger_inbound_route(text) to service_role;

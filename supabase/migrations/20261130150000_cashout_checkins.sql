-- Cash-out check-in (George, 2026-11-30). About an hour after a borrower cashes out (a withdrawals row,
-- the 💸 Cash-out card), admin-messenger { action: 'cashout_checkin_run' } asks them "Did your money
-- arrive? 1 / 2 / 3" on Messenger (inside 24h) or WhatsApp (template moodeng_follow_up). Their reply,
-- and how many minutes it took, land here: a per-borrower responsiveness signal shown on /admin/user/:id.
-- "Not yet" / "trouble" alerts the team. See supabase/functions/_shared/cashoutCheckin*.ts.
--
-- Switch: telegram_bot_settings.cashout_checkin = off (default, also when missing) | test (is_test
-- users only) | on. Dry run any time: admin-messenger { action: 'cashout_checkin_run', dry: true }.

create table if not exists public.cashout_checkins (
   id bigint generated always as identity primary key,
   withdrawal_id uuid not null unique references public.withdrawals(id) on delete cascade,
   user_id uuid not null references public.users(id) on delete cascade,
   cashout_at timestamptz not null,
   amount numeric(18, 6),
   exchange text,
   -- sending = claimed by a run; sent = asked; unreachable = no channel could reach them (not counted
   -- as unresponsive); failed = every channel errored.
   status text not null default 'sending' check (status in ('sending', 'sent', 'unreachable', 'failed')),
   channel text check (channel in ('messenger', 'whatsapp')),
   lang text,
   detail text,
   sent_at timestamptz,
   -- Their first message after sent_at, on any channel.
   replied_at timestamptz,
   reply_channel text,
   response_minutes integer,
   answer text check (answer in ('yes', 'not_yet', 'trouble', 'other')),
   reply_text text,
   -- 24h passed with no reply (team told once).
   no_reply_at timestamptz,
   created_at timestamptz not null default now()
);

create index if not exists cashout_checkins_user_idx on public.cashout_checkins (user_id, created_at desc);
create index if not exists cashout_checkins_open_idx on public.cashout_checkins (sent_at)
   where status = 'sent' and replied_at is null and no_reply_at is null;

alter table public.cashout_checkins enable row level security;
drop policy if exists cashout_checkins_admin_read on public.cashout_checkins;
create policy cashout_checkins_admin_read on public.cashout_checkins for select to authenticated
   using (app_private.is_moodeng_admin());

-- Cash-outs ready for a check-in: 60 minutes to 14 hours old (an evening cash-out is asked at 08:00
-- Manila the next morning), no check-in yet, and nobody asked this person in the last 12 hours (two
-- cash-outs in a row get one question). Borrowers only; never Indonesia (WhatsApp there never talks money).
create or replace function public.cashout_checkin_candidates(p_min_age interval default interval '60 minutes',
                                                            p_max_age interval default interval '14 hours')
returns table (withdrawal_id uuid, user_id uuid, cashout_at timestamptz, amount numeric, exchange text, is_test boolean)
language sql stable security definer set search_path = ''
as $$
   select distinct on (w.borrower_user_id) w.id, w.borrower_user_id, w.created_at, w.amount, w.exchange, coalesce(u.is_test, false)
     from public.withdrawals w
     join public.users u on u.id = w.borrower_user_id
    where w.created_at <= now() - p_min_age
      and w.created_at >= now() - p_max_age
      and coalesce(u.user_role, '') <> 'lender'
      and u.market is distinct from 'ID'
      and not exists (select 1 from public.cashout_checkins c where c.withdrawal_id = w.id)
      and not exists (select 1 from public.cashout_checkins c
                       where c.user_id = w.borrower_user_id and c.created_at > now() - interval '12 hours')
    order by w.borrower_user_id, w.created_at desc;
$$;
revoke all on function public.cashout_checkin_candidates(interval, interval) from public, anon, authenticated;
grant execute on function public.cashout_checkin_candidates(interval, interval) to service_role;

-- Every 10 minutes while the switch is test/on and there's something to do: ask admin-messenger to send
-- due check-ins, pick up WhatsApp replies and close 24h-silent ones.
create or replace function private.cashout_checkin_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
   if coalesce((select value from public.telegram_bot_settings where key = 'cashout_checkin'), 'off') not in ('test', 'on') then
      return;
   end if;
   if not exists (select 1 from public.withdrawals w where w.created_at > now() - interval '14 hours'
                     and not exists (select 1 from public.cashout_checkins c where c.withdrawal_id = w.id))
      and not exists (select 1 from public.cashout_checkins c
                       where c.status = 'sent' and c.replied_at is null and c.no_reply_at is null) then
      return;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object('action', 'cashout_checkin_run'),
      timeout_milliseconds := 60000);
end;
$$;
revoke all on function private.cashout_checkin_tick() from public, anon, authenticated;

select cron.unschedule('cashout-checkin') where exists (select 1 from cron.job where jobname = 'cashout-checkin');
select cron.schedule('cashout-checkin', '3,13,23,33,43,53 * * * *', $$select private.cashout_checkin_tick()$$);

-- Default OFF: George turns it on (test first) once the dry run looks right.
insert into public.telegram_bot_settings (key, value, description)
values ('cashout_checkin', 'off', 'Cash-out check-in ~1h after a cash-out: off | test (is_test users) | on')
on conflict (key) do nothing;

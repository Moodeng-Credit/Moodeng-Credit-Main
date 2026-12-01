-- "Money arrived, tap Repay" (George, 2026-12-01). Borrowers send USDC from GCrypto / PDAX into their
-- Moodeng wallet and think the loan is paid; it is only paid once they tap Repay. Every 5 minutes
-- admin-messenger { action: 'wallet_arrival_run' } reads the USDC balance of everyone who still owes,
-- and when it went up by $1 or more (not their own loan payout) tells them on Messenger / WhatsApp to tap
-- Repay, and posts a line to the team. See supabase/functions/_shared/walletArrival*.ts.
--
-- Switch: telegram_bot_settings.wallet_arrival_nudge = off (default, also when missing) | test (is_test
-- users only) | on. Dry run any time: admin-messenger { action: 'wallet_arrival_run', dry: true }.

-- The last balance seen per borrower (one row each; a different wallet or a stale reading starts over).
create table if not exists public.wallet_arrival_watch (
   user_id uuid primary key references public.users(id) on delete cascade,
   wallet text not null,
   balance numeric(18, 6) not null,
   seen_at timestamptz not null,
   last_message_at timestamptz
);
alter table public.wallet_arrival_watch enable row level security;
drop policy if exists wallet_arrival_watch_admin_read on public.wallet_arrival_watch;
create policy wallet_arrival_watch_admin_read on public.wallet_arrival_watch for select to authenticated
   using (app_private.is_moodeng_admin());

-- Every arrival we saw, and whether we reached them.
create table if not exists public.wallet_arrivals (
   id bigint generated always as identity primary key,
   user_id uuid not null references public.users(id) on delete cascade,
   wallet text not null,
   amount numeric(18, 6) not null,
   balance numeric(18, 6) not null,
   pay_now numeric(18, 6),
   best_day text,
   -- sent = told; skipped = already told within the hour; unreachable = no channel; failed = every channel errored.
   status text not null check (status in ('sent', 'skipped', 'unreachable', 'failed')),
   channel text check (channel in ('messenger', 'whatsapp')),
   detail text,
   sent_at timestamptz,
   created_at timestamptz not null default now()
);
create index if not exists wallet_arrivals_user_idx on public.wallet_arrivals (user_id, created_at desc);
alter table public.wallet_arrivals enable row level security;
drop policy if exists wallet_arrivals_admin_read on public.wallet_arrivals;
create policy wallet_arrivals_admin_read on public.wallet_arrivals for select to authenticated
   using (app_private.is_moodeng_admin());

-- Every 5 minutes while the switch is test/on and someone owes on a funded loan.
create or replace function private.wallet_arrival_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
   if coalesce((select value from public.telegram_bot_settings where key = 'wallet_arrival_nudge'), 'off') not in ('test', 'on') then
      return;
   end if;
   if not exists (select 1 from public.loans l
                   where l.loan_status = 'Lent' and l.repayment_status is distinct from 'Paid'
                     and l.funded_at is not null and l.refunded_at is null and l.offplatform_settled_at is null) then
      return;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object('action', 'wallet_arrival_run'),
      timeout_milliseconds := 90000);
end;
$$;
revoke all on function private.wallet_arrival_tick() from public, anon, authenticated;

select cron.unschedule('wallet-arrival') where exists (select 1 from cron.job where jobname = 'wallet-arrival');
select cron.schedule('wallet-arrival', '1-59/5 * * * *', $$select private.wallet_arrival_tick()$$);

insert into public.telegram_bot_settings (key, value, description)
values ('wallet_arrival_nudge', 'off', 'Money arrived in an owing borrower''s wallet → "tap Repay" message: off | test (is_test users) | on')
on conflict (key) do nothing;

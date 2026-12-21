-- Wrong-network recovery: USDC a borrower sent to their Instant Wallet address on the wrong network (Ethereum,
-- Polygon, Arbitrum, Optimism, Avalanche) instead of Base. Code: supabase/functions/_shared/wrongNetwork.ts
-- (inside openfort-shield-session). Runbook: docs/RECOVER_USDC_SENT_ON_WRONG_NETWORK.md.
--
--   found   → the scan saw USDC there (team told on Telegram, borrower nudged on Messenger when enabled)
--   quoted  → the borrower's app asked for a fresh quote (nonce + gas) to sign
--   sending → we're paying gas and sending their signed operation
--   burned  → USDC burned toward Base via Circle CCTP; the cron mints it on Base when Circle attests
--   done    → it's in their Moodeng app on Base
--   gone    → balance dropped below the minimum before we moved it (they moved it themselves)
--
-- Switch: telegram_bot_settings.wrong_network_recovery {"mode":"off"|"test"|"on","user_ids":[...],"scan":true}.
-- Starts in test with nobody listed: the scan + team alerts run, nobody sees the button yet.

create table if not exists public.wrong_network_funds (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users(id) on delete cascade,
   wallet text not null,
   chain text not null check (chain in ('ethereum', 'polygon', 'arbitrum', 'optimism', 'avalanche')),
   amount_units numeric not null,
   status text not null default 'found' check (status in ('found', 'quoted', 'sending', 'burned', 'done', 'gone', 'failed')),
   quote jsonb,
   quoted_at timestamptz,
   deposit_tx text,
   burn_tx text,
   mint_tx text,
   error text,
   tries integer not null default 0,
   found_at timestamptz not null default now(),
   last_seen_at timestamptz not null default now(),
   user_notified_at timestamptz,
   burned_at timestamptz,
   done_at timestamptz,
   updated_at timestamptz not null default now()
);

-- One open find per address per network.
create unique index if not exists wrong_network_funds_open_uq
   on public.wrong_network_funds (lower(wallet), chain)
   where status in ('found', 'quoted', 'sending', 'burned');
create index if not exists wrong_network_funds_user_idx on public.wrong_network_funds (user_id, found_at desc);

alter table public.wrong_network_funds enable row level security;
revoke all on public.wrong_network_funds from anon, authenticated;
grant all on public.wrong_network_funds to service_role;

-- Every Instant Wallet (354 on 2026-12-03: two Multicall3 reads per network).
create or replace function public.wrongnet_candidates()
returns table (user_id uuid, wallet text)
language sql
stable
security definer
set search_path = public
as $$
   select u.id, lower(u.wallet_address)
   from public.users u
   where u.wallet_provider = 'openfort'
     and u.wallet_address ~ '^0x[0-9a-fA-F]{40}$'
$$;
revoke all on function public.wrongnet_candidates() from public, anon, authenticated;
grant execute on function public.wrongnet_candidates() to service_role;

insert into public.telegram_bot_settings (key, value)
values ('wrong_network_recovery', '{"mode":"test","user_ids":[],"scan":true}')
on conflict (key) do nothing;

-- Every 15 minutes: finish bridges whose attestation is ready, then look for new finds.
do $$
begin
  perform cron.unschedule('wrong-network-scan');
exception
  when others then null;
end $$;

select cron.schedule(
  'wrong-network-scan',
  '4-59/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/openfort-shield-session',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
    ),
    body := '{"action":"wrongnet_tick"}'::jsonb,
    timeout_milliseconds := 120000
  )
  $$
);

-- Run it from the one-a-minute dispatcher instead of its own pg_cron connection (20261202130000_cron_dispatch.sql).
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('wrong-network-scan', 15, 4, null, '4-59/15 * * * *', 60)
on conflict (jobname) do update
   set every_min = excluded.every_min, offset_min = excluded.offset_min, expected_schedule = excluded.expected_schedule;
select private.cron_fold('wrong-network-scan');

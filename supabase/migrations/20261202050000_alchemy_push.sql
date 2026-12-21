-- Chain push (George, 2026-12-01): Alchemy "Address Activity" webhook on Base → edge function `webhook`
-- (supabase/functions/webhook/index.ts) → runs auto-pay + "money arrived, tap Repay" right away when USDC
-- lands in a borrower's Instant Wallet, instead of waiting for their crons.
--
-- Set up by hand once (values never typed into chat or the repo):
--   vault ALCHEMY_WEBHOOK_SIGNING_KEY  the webhook's signing key (Alchemy dashboard → Webhooks → the webhook)
--   vault ALCHEMY_NOTIFY_TOKEN         the team's Auth token (Alchemy dashboard → Webhooks → Auth token)
--   telegram_bot_settings.alchemy_webhook_id  the webhook id (wh_…)
-- Until all three exist the sync does nothing and the endpoint answers 401 to signed calls.

create or replace function public.read_chain_secret(secret_name text)
returns text
language sql stable security definer
set search_path to ''
as $$
   select decrypted_secret from vault.decrypted_secrets
   where name = secret_name
     and secret_name in ('ALCHEMY_WEBHOOK_SIGNING_KEY', 'ALCHEMY_NOTIFY_TOKEN')
   limit 1;
$$;
revoke all on function public.read_chain_secret(text) from public, anon, authenticated;
grant execute on function public.read_chain_secret(text) to service_role;

-- The addresses the webhook watches (lowercase), as last ACCEPTED by Alchemy (written by webhook?sync=1).
create table if not exists public.alchemy_watch_addresses (
   address text primary key,
   added_at timestamptz not null default now()
);
alter table public.alchemy_watch_addresses enable row level security;
drop policy if exists alchemy_watch_addresses_admin_read on public.alchemy_watch_addresses;
create policy alchemy_watch_addresses_admin_read on public.alchemy_watch_addresses for select to authenticated
   using (app_private.is_moodeng_admin());

-- Instant Wallets of borrowers with a requested or unpaid funded loan (not Indonesia). Handed to
-- webhook?sync=1 (Alchemy needs a PATCH, pg_net can't send one), which reads the webhook's list at Alchemy,
-- PATCHes the difference and, once Alchemy accepts, rewrites alchemy_watch_addresses + alchemy_watch_hash. Sent when the set changes, and hourly anyway.
create or replace function private.alchemy_webhook_sync()
returns void language plpgsql security definer set search_path = ''
as $$
declare
   v_webhook text := nullif(trim(coalesce((select value from public.telegram_bot_settings where key = 'alchemy_webhook_id'), '')), '');
   v_addresses text[];
   v_hash text;
begin
   if v_webhook is null or not exists (select 1 from vault.secrets where name = 'ALCHEMY_NOTIFY_TOKEN') then
      return;
   end if;

   select coalesce(array_agg(distinct lower(u.wallet_address) order by lower(u.wallet_address)), '{}')
     into v_addresses
     from public.loans l
     join public.users u on u.id = l.borrower_user_id
    where u.wallet_provider = 'openfort'
      and u.wallet_address ~* '^0x[0-9a-f]{40}$'
      and u.market is distinct from 'ID'
      and l.refunded_at is null
      and l.offplatform_settled_at is null
      and (l.loan_status = 'Requested'
           or (l.loan_status = 'Lent' and l.funded_at is not null and l.repayment_status is distinct from 'Paid'));

   v_hash := md5(array_to_string(v_addresses, ','));
   if v_hash is not distinct from (select value from public.telegram_bot_settings where key = 'alchemy_watch_hash')
      and extract(minute from now()) >= 5 then
      return;
   end if;

   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/webhook?sync=1',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object('webhookId', v_webhook, 'addresses', to_jsonb(v_addresses), 'hash', v_hash),
      timeout_milliseconds := 30000);
end;
$$;
revoke all on function private.alchemy_webhook_sync() from public, anon, authenticated;

select cron.unschedule('alchemy-webhook-sync') where exists (select 1 from cron.job where jobname = 'alchemy-webhook-sync');
select cron.schedule('alchemy-webhook-sync', '*/5 * * * *', $$select private.alchemy_webhook_sync()$$);

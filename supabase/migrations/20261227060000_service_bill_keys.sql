-- Paid services: the checker may also read the bills of Alchemy and Vercel, each with an access key of its own.
-- The keys are put in the vault by hand, never here:
--   ALCHEMY_USAGE_KEY      an Alchemy access key with only "Usage: read".
--   VERCEL_BILLING_TOKEN   a Vercel token of a member with the Billing role: it cannot change the website.
-- While one is missing, that service shows its status alone. Same function as in 20261227050000, with three more fields.

create or replace function public.service_watch_facts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with month as (select date_trunc('month', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles' as start),
  prices as (select coalesce((select value::jsonb from public.telegram_bot_settings where key = 'ai_prices'), '{}'::jsonb) as p),
  ai as (
    select (u.input_tokens * coalesce((pr.p -> u.model ->> 'in')::numeric, (pr.p -> 'default' ->> 'in')::numeric, 1)
          + u.output_tokens * coalesce((pr.p -> u.model ->> 'out')::numeric, (pr.p -> 'default' ->> 'out')::numeric, 4)) / 1000000 as usd
      from public.ai_usage u, prices pr, month m
     where u.at >= m.start and u.model like 'gemini%'
  )
  select jsonb_build_object(
    'unisms_key', (select decrypted_secret from vault.decrypted_secrets where name = 'UNISMS_SECRET_KEY' limit 1),
    'texts_7d', (select count(*) from private.sms_otp_sends where status = 'sent' and created_at > now() - interval '7 days')
              + (select count(*) from private.call_sms_sends where status = 'sent' and created_at > now() - interval '7 days'),
    'gemini_month_usd', (select round(coalesce(sum(usd), 0), 2) from ai),
    'gemini_last_at', (select max(at) from public.ai_usage where at > now() - interval '2 days' and model like 'gemini%'),
    'gemini_credit', (select value from public.telegram_bot_settings where key = 'gemini_credit_state'),
    'openfort_low_at', (select value from public.telegram_bot_settings where key = 'openfort_gas_alerted_at'),
    'gas_wallet', (select value from public.telegram_bot_settings where key = 'gas_wallet_address'),
    'alchemy_key', (select decrypted_secret from vault.decrypted_secrets where name = 'ALCHEMY_USAGE_KEY' limit 1),
    'vercel_token', (select decrypted_secret from vault.decrypted_secrets where name = 'VERCEL_BILLING_TOKEN' limit 1),
    'vercel_team', (select value from public.telegram_bot_settings where key = 'vercel_team_id'),
    'db_bytes', pg_catalog.pg_database_size(pg_catalog.current_database())
  );
$$;
revoke all on function public.service_watch_facts() from public, anon, authenticated;
grant execute on function public.service_watch_facts() to service_role;

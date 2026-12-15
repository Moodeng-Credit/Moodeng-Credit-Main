-- Anthropic API key (vault secret ANTHROPIC_API_KEY): Claude is the backup reader for proof links when Gemini can't
-- answer (_shared/backupReader.ts). Same pattern as public.gemini_api_key(). Without the secret it returns null and
-- nothing is ever sent there. Safe to run twice.
create or replace function public.anthropic_api_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
   select decrypted_secret from vault.decrypted_secrets where name = 'ANTHROPIC_API_KEY' limit 1;
$$;

revoke all on function public.anthropic_api_key() from public, anon, authenticated;
grant execute on function public.anthropic_api_key() to service_role;

-- Its price ($ per million tokens), so the weekly AI cost line counts it.
update public.telegram_bot_settings
   set value = (value::jsonb || '{"claude-opus-5-5":{"in":4.00,"out":20.00}}'::jsonb)::text
 where key = 'ai_prices';

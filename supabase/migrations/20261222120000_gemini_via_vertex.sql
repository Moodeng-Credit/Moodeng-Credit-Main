-- The same Gemini, paid from Google Cloud (Vertex) instead of the prepaid AI Studio balance (_shared/geminiModel.ts).
-- Switch: telegram_bot_settings.gemini_via = 'vertex'. No row or any other value = AI Studio, exactly as before.
-- With it on (and the vault secret VERTEX_API_KEY there) this returns "vertex <vertex key> <AI Studio key>": only
-- functions deployed with geminiFetch understand that, so deploy ALL of them before turning it on. Safe to run twice.
create or replace function public.gemini_api_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
   with k as (
      select
         (select btrim(decrypted_secret) from vault.decrypted_secrets where name = 'GEMINI_API_KEY' limit 1) as studio,
         (select nullif(btrim(decrypted_secret), '') from vault.decrypted_secrets where name = 'VERTEX_API_KEY' limit 1) as vertex,
         (select value from public.telegram_bot_settings where key = 'gemini_via' limit 1) as via
   )
   select case when via = 'vertex' and vertex is not null then 'vertex ' || vertex || ' ' || coalesce(studio, '') else studio end from k;
$$;

revoke all on function public.gemini_api_key() from public, anon, authenticated;
grant execute on function public.gemini_api_key() to service_role;

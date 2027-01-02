-- Gemini can be switched off everywhere at once (George 2027-01-02: "turn it absolutely off on everything we use").
-- telegram_bot_settings.gemini_via = 'off': every caller gets a key Google refuses (401, no charge). Not null, because
-- photoReader.ts stops at "no key" before it asks Claude's line, and a 401 counts as an outage, so papers and sign-ups
-- wait and are read again (paperWait.ts, preScreenCatchUp.ts). Back on: gemini_via = 'vertex'.
create or replace function public.gemini_api_key()
returns text
language sql
stable security definer
set search_path to ''
as $function$
   with k as (
      select
         (select btrim(decrypted_secret) from vault.decrypted_secrets where name = 'GEMINI_API_KEY' limit 1) as studio,
         (select nullif(btrim(decrypted_secret), '') from vault.decrypted_secrets where name = 'VERTEX_API_KEY' limit 1) as vertex,
         (select value from public.telegram_bot_settings where key = 'gemini_via' limit 1) as via
   )
   select case
      when via = 'off' then 'vertex switched-off'
      when via = 'vertex' and vertex is not null then 'vertex ' || vertex || ' ' || coalesce(studio, '')
      else studio end from k;
$function$;
revoke all on function public.gemini_api_key() from public, anon, authenticated;
grant execute on function public.gemini_api_key() to service_role;

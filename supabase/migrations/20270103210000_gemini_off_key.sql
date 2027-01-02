-- The key our callers get while Gemini is switched off (telegram_bot_settings.gemini_via = 'off'), as it is on live since 2027-01-02:
-- "switched-off", not "vertex switched-off" (20270102070000). Google answers the first with 400 and the second with 401, and a 401 posted
-- "Gemini is failing" to the team again and again. _shared/geminiModel.ts geminiIsOff() knows both.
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
      -- Off (George 2027-01-02): a key Google refuses for free. Not null: photoReader.ts stops at "no key" before it asks Claude's line.
      -- No "vertex" in front: AI Studio answers a bad key with 400, and only 401, 402, 403 and 429 post "Gemini is failing" to the team.
      when via = 'off' then 'switched-off'
      when via = 'vertex' and vertex is not null then 'vertex ' || vertex || ' ' || coalesce(studio, '')
      else studio end from k;
$function$;
revoke all on function public.gemini_api_key() from public, anon, authenticated;
grant execute on function public.gemini_api_key() to service_role;

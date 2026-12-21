-- Image strips secret (vault secret IMAGE_STRIPS_SECRET, test only, 2026-12-07): the shared key the Supabase side sends
-- as x-strips-key to the Vercel picture cutter (api/image-strips.ts, env IMAGE_STRIPS_SECRET, same value). Read only by
-- Admin → Test lab → "Statement photo reader" (_shared/imageStrips.ts). Same pattern as public.gemini_api_key()
-- (20261119140000_gemini_api_key.sql). Safe to run twice. Without the vault secret it returns null and the test tool
-- cuts the picture inside the function instead.
-- ROLLBACK: drop function public.image_strips_secret();
create or replace function public.image_strips_secret()
returns text
language sql
stable
security definer
set search_path = ''
as $$
   select decrypted_secret from vault.decrypted_secrets where name = 'IMAGE_STRIPS_SECRET' limit 1;
$$;

revoke all on function public.image_strips_secret() from public, anon, authenticated;
grant execute on function public.image_strips_secret() to service_role;

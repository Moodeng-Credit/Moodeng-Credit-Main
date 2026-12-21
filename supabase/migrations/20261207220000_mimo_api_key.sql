-- MiMo API key (vault secret MIMO_API_KEY, test only, 2026-12-07): Xiaomi MiMo's key for the MiMo readers in
-- Admin → Test lab → "Statement photo reader" (_shared/statementPhotoRead.ts, _shared/statementMimo.ts). Nothing live
-- reads it. Same pattern as public.gemini_api_key() (20261119140000_gemini_api_key.sql) and
-- public.image_strips_secret() (20261207210000_image_strips_secret.sql). Safe to run twice. Without the vault secret it
-- returns null and the MiMo readers answer "No MiMo key yet (vault secret MIMO_API_KEY)" without calling anything.
-- ROLLBACK: drop function public.mimo_api_key();
create or replace function public.mimo_api_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
   select decrypted_secret from vault.decrypted_secrets where name = 'MIMO_API_KEY' limit 1;
$$;

revoke all on function public.mimo_api_key() from public, anon, authenticated;
grant execute on function public.mimo_api_key() to service_role;

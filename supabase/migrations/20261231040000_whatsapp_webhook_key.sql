-- WhatsApp receiver: a key of our own for an app whose secret we do not hold.
--
-- 2026-12-31: a real message into the business number reached SendPulse but not our own receiver. Meta accepts our
-- Messenger app (Moodeng Messaging) as a listener and hands it no real messages: that app belongs to another company
-- than the WhatsApp account. The account owner's own app can listen. Its app secret is not in our vault, so
-- whatsapp-webhook cannot check its signature; it is given the function's address with a long random key instead
-- (?k=<key>, also its verify token), kept in the vault as WHATSAPP_WEBHOOK_KEY.
--
-- This only lets the function read one more vault name. As it was on live 2026-12-30, plus that name.
-- ROLLBACK: put the function back without 'WHATSAPP_WEBHOOK_KEY' (the key then counts for nothing).

create or replace function public.read_meta_secret(secret_name text)
returns text
language sql
stable
security definer
set search_path to ''
as $$
   select decrypted_secret from vault.decrypted_secrets
   where name = secret_name
     and secret_name in ('META_PAGE_MESSAGING_TOKEN', 'META_WEBHOOK_VERIFY_TOKEN', 'META_APP_SECRET', 'META_WHATSAPP_TOKEN', 'WHATSAPP_WEBHOOK_KEY')
   limit 1;
$$;

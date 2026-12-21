-- Drop the MiMo API key reader (test only, 2026-12-07): the owner tried the Xiaomi MiMo readers in Admin → Test lab →
-- "Statement photo reader" and does not want them, so the readers are gone from the code and nothing calls
-- public.mimo_api_key() (added by 20261207220000_mimo_api_key.sql) any more. Nothing live ever read it. The vault secret
-- MIMO_API_KEY, if one was added, is not touched here; the team can delete it in the dashboard. Safe to run twice.
-- ROLLBACK: re-run 20261207220000_mimo_api_key.sql (it recreates the function and its grants).
drop function if exists public.mimo_api_key();

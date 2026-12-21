-- Runs the missing-info sweep (20261215170000_proof_guard.sql). On its own because the order matters: kyc-cross-check
-- must already know {"proof_guard": true}. A version that doesn't runs its whole daily ID scan instead.
-- Every 15 minutes. With the switch off the sweep returns at once and nothing is sent.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('proof-guard-15min', '9-59/15 * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/kyc-cross-check',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
        ),
        body := '{"proof_guard": true}'::jsonb,
        timeout_milliseconds := 30000
      );
    $job$);
  end if;
end $$;

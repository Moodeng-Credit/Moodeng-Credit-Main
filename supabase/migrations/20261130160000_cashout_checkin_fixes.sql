-- Cash-out check-in fixes (#1914 follow-up):
--  * One check-in per person per 24 hours (was 12): with a 14h candidate window, two cash-outs minutes
--    apart could each get a check-in 12 hours apart.
--  * The tick only wakes for check-ins still inside the 48h reply window.

create or replace function public.cashout_checkin_candidates(p_min_age interval default interval '60 minutes',
                                                            p_max_age interval default interval '14 hours')
returns table (withdrawal_id uuid, user_id uuid, cashout_at timestamptz, amount numeric, exchange text, is_test boolean)
language sql stable security definer set search_path = ''
as $$
   select distinct on (w.borrower_user_id) w.id, w.borrower_user_id, w.created_at, w.amount, w.exchange, coalesce(u.is_test, false)
     from public.withdrawals w
     join public.users u on u.id = w.borrower_user_id
    where w.created_at <= now() - p_min_age
      and w.created_at >= now() - p_max_age
      and coalesce(u.user_role, '') <> 'lender'
      and u.market is distinct from 'ID'
      and not exists (select 1 from public.cashout_checkins c where c.withdrawal_id = w.id)
      and not exists (select 1 from public.cashout_checkins c
                       where c.user_id = w.borrower_user_id and c.created_at > now() - interval '24 hours')
    order by w.borrower_user_id, w.created_at desc;
$$;
revoke all on function public.cashout_checkin_candidates(interval, interval) from public, anon, authenticated;
grant execute on function public.cashout_checkin_candidates(interval, interval) to service_role;

create or replace function private.cashout_checkin_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
   if coalesce((select value from public.telegram_bot_settings where key = 'cashout_checkin'), 'off') not in ('test', 'on') then
      return;
   end if;
   if not exists (select 1 from public.withdrawals w where w.created_at > now() - interval '14 hours'
                     and not exists (select 1 from public.cashout_checkins c where c.withdrawal_id = w.id))
      and not exists (select 1 from public.cashout_checkins c
                       where c.status = 'sent' and c.replied_at is null and c.no_reply_at is null
                         and c.sent_at > now() - interval '48 hours') then
      return;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object('action', 'cashout_checkin_run'),
      timeout_milliseconds := 60000);
end;
$$;
revoke all on function private.cashout_checkin_tick() from public, anon, authenticated;

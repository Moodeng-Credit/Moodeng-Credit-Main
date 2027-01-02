-- Cash out: one at a time (payAbroadCashOut.ts). A cash-out can now wait, ready to sell, without a buyer: the only buyer is busy
-- with a sale that looks the same, or nobody is buying this minute. The one-minute job must wake up for it too, or it
-- would wait for ever. Everything else is the live function of 20270104024500 as it was.
create or replace function private.pay_abroad_binance_tick()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pay_abroad_orders o
                  where o.status in ('open', 'sent', 'told_seller', 'problem')
                     or (o.status = 'picked' and (o.ready_at is not null or o.binance_order_no is not null)))
     and not exists (select 1 from public.pay_abroad_cash_outs c
                  where c.status in ('selling', 'paid', 'got')
                     or (c.status = 'locked' and (c.adv_no is not null or c.coin_person_at is null))) then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/stableyard-deposit-address',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('payAbroadTick', 'binance'),
    timeout_milliseconds := 40000);
end;
$$;
revoke all on function private.pay_abroad_binance_tick() from public, anon, authenticated;

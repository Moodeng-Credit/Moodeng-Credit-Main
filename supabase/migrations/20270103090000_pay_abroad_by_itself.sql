-- Repay from abroad: fewer taps (George, 2027-01-01: "I don't want to do these taps", "maximize the automatic").
--
-- 1. An order now starts by itself when a borrower asks on their Repay screen, and its seller is read again the moment they
--    tap "I'm ready now" (code only: supabase/functions/_shared/payAbroadOrdersRun.ts).
-- 2. With the owner's READ-ONLY Binance key, the server reads Binance's own trade history and moves an order the way
--    Binance shows: marked paid → "told the seller", released → "arrived" (and the float pays the borrower), cancelled →
--    the card closes or a person is called. For that an order remembers which Binance order it is.
--    Nothing can be bought, confirmed or cancelled with that key, and this job asks Binance for nothing but the history.
--    Without the key the job does nothing.
--
-- Safe to run twice. Rollback: select cron.unschedule('pay-abroad-binance-watch'); delete from private.cron_tasks where
-- jobname = 'pay-abroad-binance-watch'; drop function private.pay_abroad_binance_tick(); drop the three columns;
-- delete from public.team_post_rules where pattern = '^🚨 Binance cancelled a paid order · ';
set lock_timeout = '5s';

alter table public.pay_abroad_orders add column if not exists binance_order_no text;
alter table public.pay_abroad_orders add column if not exists binance_status text;
alter table public.pay_abroad_orders add column if not exists binance_seen_at timestamptz;

-- One Binance order is one order of ours, whatever the code believes.
create unique index if not exists pay_abroad_orders_binance_order_no
  on public.pay_abroad_orders (binance_order_no) where binance_order_no is not null;

comment on column public.pay_abroad_orders.binance_order_no is
  'The order on Binance P2P that is this one, once Binance''s own history showed it (read-only key). Null = not seen.';
comment on column public.pay_abroad_orders.binance_status is
  'That order''s state on Binance when last read: TRADING, BUYER_PAYED, COMPLETED, CANCELLED, IN_APPEAL and so on.';

-- Every minute while an order is running. With no order running it does nothing at all, which is nearly always.
create or replace function private.pay_abroad_binance_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.pay_abroad_orders o
                  where o.status in ('open', 'sent', 'told_seller', 'problem')
                     or (o.status = 'picked' and (o.ready_at is not null or o.binance_order_no is not null))) then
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

do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pay-abroad-binance-watch', '* * * * *', 'select private.pay_abroad_binance_tick()');
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('pay-abroad-binance-watch', 1, 0, null, '* * * * *', 30)
    on conflict (jobname) do nothing;
    perform private.cron_fold('pay-abroad-binance-watch');
  end if;
end
$cron$;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 145, '^🚨 Binance cancelled a paid order · ', 'act', 'binance cancelled a paid order', true, true, 'money_in',
       'payAbroadOrdersRun.ts. The borrower says they paid the seller and the order is cancelled on Binance: appeal now with the receipt'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^🚨 Binance cancelled a paid order · ');

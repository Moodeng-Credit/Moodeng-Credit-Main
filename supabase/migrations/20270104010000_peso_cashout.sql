-- Cash out to a Philippine bank account is back, redesigned (stableyard-deposit-address/cashOut.ts). Four small things:
--
-- 1. ONE switch: the setting peso_cashout, 'on' (everyone in the Philippines) or 'off' (nobody; admins may still open it to
--    test). It starts 'off'. The old switches (bank_payout_public, qr_cashout, bank_payout_ewallets) and the old list of
--    test users (stableyard_qr_testers) are read by nothing any more.
-- 2. Why a payout failed, in the payout partner's words: a new column on the saved price.
-- 3. The 5-minute look at open payouts, for the team's alerts when the borrower closed the app. It runs inside the cron
--    dispatcher and makes no call at all while no payout is open, which is nearly always. It moves no money.
-- 4. What kind of team post those alerts are.
--
-- To let somebody cash out again after Stableyard gave the USDC back in another way than through the payment itself:
--   update public.stableyard_qr_quotes set payout_state = 'refunded' where payment_id = '<payment id>';
--
-- Safe to run twice. Rollback: select cron.unschedule('peso-cashout-watch'); delete from private.cron_tasks where
-- jobname = 'peso-cashout-watch'; drop function private.peso_cashout_watch(); and set the switch to 'off'.
set lock_timeout = '3s';

insert into public.telegram_bot_settings (key, value, description)
values ('peso_cashout', 'off', 'Cash out USDC to a Philippine bank account: on (everyone in the Philippines) | off (nobody, only admins to test)')
on conflict (key) do nothing;

alter table public.stableyard_qr_quotes add column if not exists payout_reason text;
comment on column public.stableyard_qr_quotes.payout_reason is
  'Why the payout failed, in the payout partner''s own words. Links are out and long numbers are cut to their last four.';
comment on column public.stableyard_qr_quotes.payout_state is
  'Last outcome read: succeeded | failed (coming back) | refunded | on_hold | expired | pending. "refunded" is the end and may be written by hand.';
comment on column public.stableyard_qr_quotes.payout_alerted is 'Last team alert posted: failed | on_hold | refunded | stuck.';

-- "One cash-out at a time" looks up a person's sent payouts on every new price.
create index if not exists stableyard_qr_quotes_sent_idx on public.stableyard_qr_quotes (user_id, created_at desc)
  where sent_tx_hash is not null;

create or replace function private.peso_cashout_watch()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  -- Nothing open: no call. A sent payout is watched for 7 days (money that comes back takes about a day), a price nobody
  -- reported as paid for 2 hours. Same rule as watchPayouts() in _shared/payoutWatch.ts.
  if not exists (
    select 1 from public.stableyard_qr_quotes q
     where q.payment_id is not null
       and q.created_at > now() - interval '7 days'
       and (q.payout_state is null
            or q.payout_state not in ('succeeded', 'refunded', 'expired')
            or (q.payout_state = 'expired' and q.sent_tx_hash is not null))
       and (q.sent_tx_hash is not null or q.created_at > now() - interval '2 hours')
  ) then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/stableyard-deposit-address',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('cashOutTick', 'payouts'),
    timeout_milliseconds := 60000);
end;
$$;
revoke all on function private.peso_cashout_watch() from public, anon, authenticated;

do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('peso-cashout-watch', '3-59/5 * * * *', 'select private.peso_cashout_watch()');
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('peso-cashout-watch', 5, 3, null, '3-59/5 * * * *', 30)
    on conflict (jobname) do nothing;
    perform private.cron_fold('peso-cashout-watch');
  end if;
end
$cron$;

-- Before the general "^🚨 " rule (position 10), so these get their own name and mark.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 9, '^(🚨 Cash-out (FAILED|ON HOLD|failed, already refunded)|↩️? Cash-out refunded|⏳ Cash-out not paid)', 'act', 'bank cash-out trouble', true, true,
       'money_out', 'payoutWatch.ts. The pesos did not arrive, are on hold, or came back'
 where not exists (select 1 from public.team_post_rules t where t.label = 'bank cash-out trouble');

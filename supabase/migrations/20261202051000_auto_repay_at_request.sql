-- Auto-pay, faster and earlier (2026-12-02, George: "send money, repaid in one second"; "people should do it
-- when they request a loan, otherwise they will have to do it the first time").
--
-- 1. Set up at the loan REQUEST: an open request (not funded yet, not Indonesia) is listed too, with the BitRepo
--    vault address and what they'll owe. The app does the silent approve + session right after "Send request",
--    while the wallet is unlocked. A request funded from the lending wallet instead of the vault just never uses
--    it (the session can only call the vault). The on-visit setup stays as the fallback.
-- 2. Every 2 minutes instead of 10. The run reads every wallet in ONE Multicall3 call and only looks deeper at
--    wallets whose balance moved since the last run (public.auto_repay_watch), so Alchemy usage stays small.

create or replace function public.auto_repay_pending_grants()
returns table (loan_id uuid, vault_address text, owed numeric, valid_until timestamptz, call_limit integer, session_address text)
language sql stable security definer set search_path = ''
as $$
   select l.id, coalesce(l.vault_address, '0x1a59968e6B5E1c458B2Df429d2c111ed21E01443'),
          round(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 6),
          greatest(coalesce(l.due_date, now()) + interval '45 days', now() + interval '14 days'),
          coalesce(jsonb_array_length(case when jsonb_typeof(l.repayment_schedule) = 'array' then l.repayment_schedule end), 1) + 3,
          (select value from public.telegram_bot_settings where key = 'auto_repay_session_address')
     from public.loans l
     join public.users u on u.id = l.borrower_user_id
    where l.borrower_user_id = auth.uid()
      and private.auto_repay_on_for(auth.uid())
      and u.wallet_provider = 'openfort'
      and lower(u.wallet_address) = lower(l.borrower_wallet)
      and (
         -- funded from the vault, still owing
         (l.vault_address is not null and l.funded_at is not null)
         -- or an open request that the vault will fund (Philippines; Indonesia repays through Walt)
         or (l.funded_at is null and l.loan_status = 'Requested' and u.market is distinct from 'ID')
      )
      and l.repaid_at is null and l.refunded_at is null and l.offplatform_settled_at is null
      and l.total_repayment_amount - coalesce(l.repaid_amount, 0) > 0
      and (select value from public.telegram_bot_settings where key = 'auto_repay_session_address') ~ '^0x[0-9a-fA-F]{40}$'
      and not exists (select 1 from public.auto_repay_grants g
                       where g.loan_id = l.id and g.status = 'active' and g.valid_until > now())
      and (select count(*) from public.auto_repay_grants g
            where g.loan_id = l.id and g.status = 'failed' and g.created_at > now() - interval '24 hours') < 3
   union all
   -- The no-money probe (20261202030000).
   select '00000000-0000-0000-0000-000000000000'::uuid, '0x1a59968e6B5E1c458B2Df429d2c111ed21E01443', 0::numeric,
          now() + interval '2 days', 3,
          (select value from public.telegram_bot_settings where key = 'auto_repay_session_address')
    where auth.uid() is not null
      and auth.uid()::text = any (string_to_array(replace(coalesce(
             (select value from public.telegram_bot_settings where key = 'auto_repay_probe'), ''), ' ', ''), ','))
      and exists (select 1 from public.users u where u.id = auth.uid() and u.wallet_provider = 'openfort')
      and (select value from public.telegram_bot_settings where key = 'auto_repay_session_address') ~ '^0x[0-9a-fA-F]{40}$'
      and not coalesce((select (s.value::jsonb ->> 'user') = auth.uid()::text and (s.value::jsonb ->> 'ok') = 'true'
                          from public.telegram_bot_settings s where s.key = 'auto_repay_probe_result'), false);
$$;
revoke all on function public.auto_repay_pending_grants() from public, anon;
grant execute on function public.auto_repay_pending_grants() to authenticated;

-- Saving a grant no longer needs the loan to be funded from the vault yet (set up at the request).
create or replace function public.auto_repay_save_grant(p_loan uuid, p_status text, p_session_id text, p_allowance numeric,
                                                       p_valid_until timestamptz, p_detail text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
   v_wallet text;
begin
   if p_status not in ('active', 'failed') then return false; end if;
   select l.borrower_wallet into v_wallet from public.loans l
    where l.id = p_loan and l.borrower_user_id = auth.uid() and l.repaid_at is null;
   if v_wallet is null then return false; end if;
   insert into public.auto_repay_grants (loan_id, user_id, wallet, status, session_id, session_address, allowance, valid_until, detail)
   values (p_loan, auth.uid(), v_wallet, p_status, left(p_session_id, 200),
           (select value from public.telegram_bot_settings where key = 'auto_repay_session_address'),
           p_allowance, p_valid_until, left(p_detail, 500));
   return true;
end;
$$;
revoke all on function public.auto_repay_save_grant(uuid, text, text, numeric, timestamptz, text) from public, anon;
grant execute on function public.auto_repay_save_grant(uuid, text, text, numeric, timestamptz, text) to authenticated;

-- The last USDC balance the run saw per wallet: unchanged wallets are skipped (no Alchemy transfer read).
create table if not exists public.auto_repay_watch (
   wallet text primary key,
   balance numeric(18, 6) not null,
   seen_at timestamptz not null default now()
);
alter table public.auto_repay_watch enable row level security;
drop policy if exists auto_repay_watch_admin_read on public.auto_repay_watch;
create policy auto_repay_watch_admin_read on public.auto_repay_watch for select to authenticated
   using (app_private.is_moodeng_admin());

select cron.unschedule('auto-repay') where exists (select 1 from cron.job where jobname = 'auto-repay');
select cron.schedule('auto-repay', '*/2 * * * *', $$select private.auto_repay_tick()$$);

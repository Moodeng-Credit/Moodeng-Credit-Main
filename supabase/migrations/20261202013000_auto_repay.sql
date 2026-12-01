-- Auto-pay (2026-12-01): a borrower sends USDC into their Instant Wallet and forgets to tap Repay.
--
-- 1. Once per open BitRepo-vault loan, the app silently (Instant Wallets sign without a prompt):
--    approves the vault for what's still owed, then grants ONE Moodeng session key an Openfort session
--    whitelisted to the vault contract only (wallet_grantPermissions). The key can't call USDC, so it
--    can't send their money anywhere: the only thing it can do with it is vault.repay (deposit/mint need
--    DEPOSITOR_ROLE, addCover needs OPERATOR_ROLE — OriginatorVault 0.2.0, verified on Sourcify). The
--    ceiling is their own USDC allowance to the vault, set to what they owe.
-- 2. Every 10 min (pg_cron 'auto-repay' → private.auto_repay_tick → admin-messenger auto_repay_run) we
--    look for a fresh USDC deposit into an open-loan Instant Wallet (not the loan money itself). If it
--    covers what's due, the server pays the vault with the session key and records it through
--    confirm-loan-payment (admin replay), then tells them. Too early for their limit → we wait for the
--    2nd half and tell them the day. No grant / not a vault loan → nothing here: the wallet-arrival job
--    (20261202003000_wallet_arrival_nudge.sql) says "money arrived, tap Repay" and skips auto-pay borrowers.
--
-- Switch telegram_bot_settings.auto_repay: off (default) | test (is_test accounts only) | on.
-- The session key is made on the server on first use and only read back through service-role functions.

create table if not exists public.auto_repay_grants (
   id bigint generated always as identity primary key,
   loan_id uuid not null references public.loans(id) on delete cascade,
   user_id uuid not null references public.users(id) on delete cascade,
   wallet text not null,
   -- active = session registered on-chain; failed = the app tried and couldn't (detail says why).
   status text not null check (status in ('active', 'failed')),
   session_id text,
   session_address text,
   allowance numeric(18, 6),
   valid_until timestamptz,
   openfort_account_id text,
   detail text,
   created_at timestamptz not null default now()
);
create index if not exists auto_repay_grants_loan_idx on public.auto_repay_grants (loan_id, created_at desc);
alter table public.auto_repay_grants enable row level security;
drop policy if exists auto_repay_grants_admin_read on public.auto_repay_grants;
create policy auto_repay_grants_admin_read on public.auto_repay_grants for select to authenticated
   using (app_private.is_moodeng_admin());

-- One row per deposit we acted on (unique per loan + deposit tx), its state moving forward:
-- waiting (too early for their limit; paid when the 2nd half starts) → paying → paid | failed.
create table if not exists public.auto_repays (
   id bigint generated always as identity primary key,
   loan_id uuid not null references public.loans(id) on delete cascade,
   user_id uuid not null references public.users(id) on delete cascade,
   deposit_hash text not null,
   deposit_amount numeric(18, 6),
   deposit_at timestamptz,
   status text not null check (status in ('waiting', 'paying', 'paid', 'failed')),
   amount numeric(18, 6),
   pay_from timestamptz,
   intent_id text,
   tx_hash text,
   channel text,
   detail text,
   created_at timestamptz not null default now(),
   updated_at timestamptz not null default now(),
   unique (loan_id, deposit_hash)
);
create index if not exists auto_repays_waiting_idx on public.auto_repays (pay_from) where status = 'waiting';
alter table public.auto_repays enable row level security;
drop policy if exists auto_repays_admin_read on public.auto_repays;
create policy auto_repays_admin_read on public.auto_repays for select to authenticated
   using (app_private.is_moodeng_admin());

-- Session key (server only).
create or replace function public.auto_repay_key()
returns text language sql security definer set search_path = public, vault
as $$
   select decrypted_secret from vault.decrypted_secrets where name = 'AUTO_REPAY_SESSION_KEY' limit 1;
$$;
create or replace function public.set_auto_repay_key(p_key text, p_address text)
returns boolean language plpgsql security definer set search_path = public, vault
as $$
begin
   -- Never overwrite: every borrower's session is granted to the first key's address.
   if exists (select 1 from vault.secrets where name = 'AUTO_REPAY_SESSION_KEY') then
      return false;
   end if;
   perform vault.create_secret(p_key, 'AUTO_REPAY_SESSION_KEY', 'Moodeng auto-pay session key (vault.repay only)');
   insert into public.telegram_bot_settings (key, value) values ('auto_repay_session_address', p_address)
      on conflict (key) do update set value = excluded.value;
   return true;
end;
$$;
revoke all on function public.auto_repay_key() from public, anon, authenticated;
revoke all on function public.set_auto_repay_key(text, text) from public, anon, authenticated;
grant execute on function public.auto_repay_key() to service_role;
grant execute on function public.set_auto_repay_key(text, text) to service_role;

-- Is auto-pay on for this user? (off | test → is_test only | on)
create or replace function private.auto_repay_on_for(p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
   select case coalesce(lower(btrim((select value from public.telegram_bot_settings where key = 'auto_repay'))), 'off')
             when 'on' then true
             when 'test' then coalesce((select is_test from public.users where id = p_user), false)
             else false end;
$$;
revoke all on function private.auto_repay_on_for(uuid) from public, anon, authenticated;

-- The app asks: which of my loans still need the one-time auto-pay setup? Empty when the switch is off
-- for me, I'm not on an Instant Wallet, or the server key isn't made yet.
create or replace function public.auto_repay_pending_grants()
returns table (loan_id uuid, vault_address text, owed numeric, valid_until timestamptz, call_limit integer, session_address text)
language sql stable security definer set search_path = ''
as $$
   select l.id, l.vault_address,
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
      and l.vault_address is not null
      and l.funded_at is not null and l.repaid_at is null and l.refunded_at is null and l.offplatform_settled_at is null
      and l.total_repayment_amount - coalesce(l.repaid_amount, 0) > 0
      and (select value from public.telegram_bot_settings where key = 'auto_repay_session_address') ~ '^0x[0-9a-fA-F]{40}$'
      and not exists (select 1 from public.auto_repay_grants g
                       where g.loan_id = l.id and g.status = 'active' and g.valid_until > now())
      -- Don't retry a failing wallet on every page load: at most 3 tries a day.
      and (select count(*) from public.auto_repay_grants g
            where g.loan_id = l.id and g.status = 'failed' and g.created_at > now() - interval '24 hours') < 3;
$$;
revoke all on function public.auto_repay_pending_grants() from public, anon;
grant execute on function public.auto_repay_pending_grants() to authenticated;

-- The app reports the setup: active (session id, allowance, expiry) or failed (why).
create or replace function public.auto_repay_save_grant(p_loan uuid, p_status text, p_session_id text, p_allowance numeric,
                                                       p_valid_until timestamptz, p_detail text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
   v_wallet text;
begin
   if p_status not in ('active', 'failed') then return false; end if;
   select l.borrower_wallet into v_wallet from public.loans l
    where l.id = p_loan and l.borrower_user_id = auth.uid() and l.vault_address is not null;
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

-- For the repay screen: is auto-pay set up on this loan? (the "Auto-pay is on" line)
create or replace function public.auto_repay_active_loans()
returns setof uuid language sql stable security definer set search_path = ''
as $$
   select distinct g.loan_id from public.auto_repay_grants g
    where g.user_id = auth.uid() and g.status = 'active' and g.valid_until > now()
      and private.auto_repay_on_for(auth.uid());
$$;
revoke all on function public.auto_repay_active_loans() from public, anon;
grant execute on function public.auto_repay_active_loans() to authenticated;

-- Cron: every 10 minutes, only when the switch is test/on.
create or replace function private.auto_repay_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
   if coalesce(lower(btrim((select value from public.telegram_bot_settings where key = 'auto_repay'))), 'off') not in ('test', 'on') then
      return;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object('action', 'auto_repay_run'),
      timeout_milliseconds := 120000);
end;
$$;
revoke all on function private.auto_repay_tick() from public, anon, authenticated;

insert into public.telegram_bot_settings (key, value) values ('auto_repay', 'off') on conflict (key) do nothing;

select cron.unschedule('auto-repay') where exists (select 1 from cron.job where jobname = 'auto-repay');
select cron.schedule('auto-repay', '6,16,26,36,46,56 * * * *', $$select private.auto_repay_tick()$$);

-- Auto-pay probe (2026-12-02): prove the two links nobody has run yet, with no loan and no USDC.
--   1. The app's wallet_grantPermissions really registers our session key (openfort-js 1.5.3).
--   2. Openfort accepts a transaction our SERVER signs with that key (admin-messenger auto_repay_probe sends
--      vault.approve(0xdead, 0): a vault-share approval of nothing, no money moves).
-- Who: user ids in telegram_bot_settings.auto_repay_probe (comma list). Works whatever auto_repay says.
-- The app sees a pending grant with the all-zero loan id, grants the session, and reports it with
-- auto_repay_save_probe → telegram_bot_settings.auto_repay_probe_result (JSON).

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
      and (select count(*) from public.auto_repay_grants g
            where g.loan_id = l.id and g.status = 'failed' and g.created_at > now() - interval '24 hours') < 3
   union all
   -- The probe: no loan, nothing owed, a short session.
   select '00000000-0000-0000-0000-000000000000'::uuid, '0x1a59968e6B5E1c458B2Df429d2c111ed21E01443', 0::numeric,
          now() + interval '2 days', 3,
          (select value from public.telegram_bot_settings where key = 'auto_repay_session_address')
    where auth.uid() is not null
      and auth.uid()::text = any (string_to_array(replace(coalesce(
             (select value from public.telegram_bot_settings where key = 'auto_repay_probe'), ''), ' ', ''), ','))
      and exists (select 1 from public.users u where u.id = auth.uid() and u.wallet_provider = 'openfort')
      and (select value from public.telegram_bot_settings where key = 'auto_repay_session_address') ~ '^0x[0-9a-fA-F]{40}$'
      -- Once it worked for this user, stop (the result is JSON written only by auto_repay_save_probe).
      and not coalesce((select (s.value::jsonb ->> 'user') = auth.uid()::text and (s.value::jsonb ->> 'ok') = 'true'
                          from public.telegram_bot_settings s where s.key = 'auto_repay_probe_result'), false);
$$;
revoke all on function public.auto_repay_pending_grants() from public, anon;
grant execute on function public.auto_repay_pending_grants() to authenticated;

create or replace function public.auto_repay_save_probe(p_session_id text, p_detail text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
   if auth.uid() is null or not (auth.uid()::text = any (string_to_array(replace(coalesce(
         (select value from public.telegram_bot_settings where key = 'auto_repay_probe'), ''), ' ', ''), ','))) then
      return false;
   end if;
   insert into public.telegram_bot_settings (key, value)
   values ('auto_repay_probe_result', jsonb_build_object(
      'user', auth.uid()::text, 'ok', p_session_id is not null, 'session', left(p_session_id, 200),
      'detail', left(p_detail, 500), 'at', now())::text)
   on conflict (key) do update set value = excluded.value;
   return true;
end;
$$;
revoke all on function public.auto_repay_save_probe(text, text) from public, anon;
grant execute on function public.auto_repay_save_probe(text, text) to authenticated;

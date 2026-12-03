-- End of grandfathered food vouchers (George, 2026-12-03: "switch them all").
--
-- The Dec 1 cutover (public.admin_voucher_rewards_cutover) let 16 people keep 28 vouchers they could claim at
-- that moment (public.voucher_grandfathered). Those still showed the Moo-Menu ("Where should we send your
-- GrabMart voucher?") while everyone else earns Pandesal and Limit Spins. Rewards are now only limit raises and
-- Pandesal (no vouchers, no food, no gift codes), so every unclaimed grandfathered voucher becomes Pandesal:
--
--   * first_on_time_repayment / streak_3 / streak_5 / tier_prime / tier_apex: the grandfather row is removed, so
--     the existing rule (app_private.pandesal_sync_rewards) makes the usual "to claim" Pandesal reward
--     (10 / 15 / 25 / 50 / 75, pandesal_economy.rewards) and the voucher disappears from every voucher list.
--   * tier_rising (retired Rising voucher, P50): there is no Pandesal reward kind for it, so 25 Pandesal (the
--     amount the economy uses for a P50 voucher) go straight into "to spend" (ledger kind 'adjust',
--     ref_type 'voucher_swap:tier_rising'), and app_private.voucher_reward_is_pandesal now hides a Rising
--     voucher that was swapped (any mode, so a rollback to vouchers never pays it twice) or that is not
--     grandfathered in pandesal mode (before this, such a voucher was listed and then refused by the gate).
--
-- A voucher already claimed (pending / sent) is left alone. Nothing else changes.
-- ROLLBACK of the function: re-run its body from 20261130150500_pandesal_economy_ledger.sql. The swap itself is
-- not undone (the Pandesal stays).

create or replace function app_private.voucher_reward_is_pandesal(p_user uuid, p_reward text)
returns boolean language sql stable security definer set search_path to '' as $function$
  select (app_private.pandesal_reward_kind(p_reward) is not null
      and (exists (select 1 from public.pandesal_rewards w where w.user_id = p_user and w.kind = app_private.pandesal_reward_kind(p_reward) and w.ref = '')
           or (app_private.voucher_mode_for(p_user) = 'pandesal'
               and not exists (select 1 from public.voucher_grandfathered g where g.user_id = p_user and g.reward = p_reward))))
    or (p_reward = 'tier_rising'
      and (exists (select 1 from public.pandesal_ledger l where l.user_id = p_user and l.kind = 'adjust' and l.ref_type = 'voucher_swap:tier_rising')
           or (app_private.voucher_mode_for(p_user) = 'pandesal'
               and not exists (select 1 from public.voucher_grandfathered g where g.user_id = p_user and g.reward = p_reward))));
$function$;
revoke all on function app_private.voucher_reward_is_pandesal(uuid, text) from public, anon, authenticated;

do $swap$
declare
  r record;
  v_now timestamptz := now();
  v_users uuid[];
  v_u uuid;
begin
  if app_private.pe_setting('voucher_rewards') <> 'pandesal' then
    raise notice 'end_grandfathered_vouchers: voucher_rewards is not pandesal, nothing swapped';
    return;
  end if;

  select coalesce(array_agg(distinct g.user_id), '{}') into v_users from public.voucher_grandfathered g;

  -- Rising: 25 Pandesal into "to spend" for each unclaimed grandfathered Rising voucher.
  for r in
    select g.user_id from public.voucher_grandfathered g
    where g.reward = 'tier_rising'
      and not exists (select 1 from public.voucher_claims c where c.user_id = g.user_id and c.reward = 'tier_rising' and c.status <> 'rejected')
      and not exists (select 1 from public.pandesal_ledger l where l.user_id = g.user_id and l.kind = 'adjust' and l.ref_type = 'voucher_swap:tier_rising')
  loop
    if app_private.pandesal_sync(r.user_id, v_now) is not null then   -- opens the wallet if needed, takes the user lock
      perform app_private.pandesal_post(r.user_id, 'adjust', app_private.pe_units(25), 'voucher_swap:tier_rising', null,
        'Rising food voucher swapped for Pandesal', v_now);
    else
      raise notice 'end_grandfathered_vouchers: no wallet for % (pandesal_spend off?), Rising kept', r.user_id;
    end if;
  end loop;

  -- Every unclaimed grandfathered voucher stops being a voucher (claimed ones keep their row: harmless).
  delete from public.voucher_grandfathered g
  where (g.reward <> 'tier_rising'
         or exists (select 1 from public.pandesal_ledger l where l.user_id = g.user_id and l.kind = 'adjust' and l.ref_type = 'voucher_swap:tier_rising'))
    and not exists (select 1 from public.voucher_claims c where c.user_id = g.user_id and c.reward = g.reward and c.status <> 'rejected');

  -- Make the "to claim" Pandesal rewards now (the app would on the next look anyway).
  foreach v_u in array v_users loop
    perform app_private.pandesal_sync_rewards(v_u, v_now);
  end loop;
end;
$swap$;

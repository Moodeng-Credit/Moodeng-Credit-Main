-- Repay from abroad: Binance sends the borrower's USDC straight to their wallet (George, 2027-01-02: "I'd rather it would
-- just come out of Binance directly and I would just pay the 20-cent fee", "i really think we should send directly to the
-- person").
--
-- Until now the float paid the borrower and the refill put the same money back into the float. That needs the owner to
-- keep USDC in a float wallet and approve it. Now the default is simpler: when the USDT of an order arrived, it is swapped
-- to USDC in Binance and Binance withdraws it on Base STRAIGHT to the wallet on the borrower's loan. No float, no approval.
-- The borrower waits the minutes Binance takes for a withdrawal instead of seconds.
--
-- Which way: setting pay_abroad_pay_from = 'binance' (default) | 'float'. With 'float' everything is as before.
--
-- NEVER TWICE. An order is paid by the float OR by Binance, decided once, in one transaction:
--   · a refill that pays the borrower (`dest = 'borrower'`) is only made when the order has NO payout row yet, and it makes
--     that order's payout row itself, in state `direct`, in the same transaction. The payout row is unique an order and
--     the float only ever claims a row in state `pending`, so the float can never pay this order afterwards;
--   · and the other way round, an order the float has taken (a payout row exists) only ever gets a refill to the float.
-- The amount and the wallet are the same as the float's: what was bought minus Binance's $0.20 sending fee, never under
-- what is owed and at most $0.50 over, to the wallet on the loan.
--
-- Note for the owner: Binance's withdrawal whitelist must be OFF for this way (every borrower is a new address).
--
-- Safe to run twice. Rollback: set pay_abroad_pay_from to 'float'; drop function public.pay_abroad_refill_begin(uuid, boolean);
-- put the payouts state check back without 'direct' (no row may be in it); drop the two columns of pay_abroad_refills;
-- delete from public.team_post_rules where pattern like '^(💸 Paid from Binance%';
set lock_timeout = '5s';

alter table public.pay_abroad_refills add column if not exists dest text not null default 'float';
alter table public.pay_abroad_refills add column if not exists to_wallet text;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.pay_abroad_refills'::regclass and conname = 'pay_abroad_refills_dest_check') then
    alter table public.pay_abroad_refills add constraint pay_abroad_refills_dest_check
      check ((dest = 'float' and to_wallet is null) or (dest = 'borrower' and to_wallet ~ '^0x[0-9a-f]{40}$'));
  end if;
end $$;
comment on column public.pay_abroad_refills.dest is
  'Where the USDC of this order is withdrawn to: float (the float paid the borrower, this puts it back) or borrower (Binance pays the borrower straight, to_wallet).';

alter table public.pay_abroad_payouts drop constraint if exists pay_abroad_payouts_state_check;
alter table public.pay_abroad_payouts add constraint pay_abroad_payouts_state_check
  check (state in ('pending', 'claimed', 'sent', 'by_hand', 'direct'));

insert into public.telegram_bot_settings (key, value, updated_at) values ('pay_abroad_pay_from', 'binance', now())
on conflict (key) do nothing;

-- The same rules as before, and one more choice: p_direct = Binance pays the borrower straight.
create or replace function public.pay_abroad_refill_begin(p_order uuid, p_direct boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pay_abroad_orders;
  v_loan public.loans;
  v_max numeric := public.pay_abroad_float_number('pay_abroad_refill_max', 120);
  v_cap numeric := public.pay_abroad_float_number('pay_abroad_refill_daily_cap', 300);
  v_today numeric;
  v_amount numeric;
  v_dest text;
  v_paid boolean;
begin
  if lower(public.pay_abroad_float_setting('pay_abroad_refill')) = 'off' then return jsonb_build_object('error', 'off'); end if;
  -- The float's lock first, then the refill's: the float decides about the same order under the first one.
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  perform pg_advisory_xact_lock(hashtext('pay_abroad_refill'));
  select x.* into o from public.pay_abroad_orders x where x.id = p_order for update;
  if not found then return jsonb_build_object('error', 'no_order'); end if;
  if exists (select 1 from public.pay_abroad_refills r where r.order_id = p_order) then return jsonb_build_object('ok', true, 'already', true); end if;
  if o.status not in ('arrived', 'done') then return jsonb_build_object('error', 'not_arrived'); end if;
  if o.usdt is null or o.usdt <= 0 or o.usdt > v_max then return jsonb_build_object('error', 'over_max', 'usdt', o.usdt); end if;
  select coalesce(sum(r.usdt), 0) into v_today from public.pay_abroad_refills r where r.created_at > now() - interval '24 hours';
  if v_today + o.usdt > v_cap then return jsonb_build_object('error', 'daily_cap'); end if;
  v_paid := exists (select 1 from public.pay_abroad_payouts p where p.order_id = p_order);

  if not coalesce(p_direct, false) then
    -- Back into the float: only for an order the float took.
    if not v_paid then return jsonb_build_object('error', 'float_did_not_pay'); end if;
    insert into public.pay_abroad_refills (order_id, usdt) values (o.id, o.usdt);
    return jsonb_build_object('ok', true, 'usdt', o.usdt, 'dest', 'float');
  end if;

  -- Straight to the borrower: only for an order nobody has paid or is paying.
  if v_paid then return jsonb_build_object('error', 'float_has_it'); end if;
  select l.* into v_loan from public.loans l where l.id = o.loan_id;
  if not found then return jsonb_build_object('error', 'loan_missing'); end if;
  v_dest := lower(coalesce(v_loan.borrower_wallet, ''));
  if v_dest !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'bad_destination'); end if;
  if v_dest = lower(public.pay_abroad_float_setting('pay_abroad_float_wallet'))
     or v_dest = lower(public.pay_abroad_float_setting('fee_discount_spender_wallet')) then
    return jsonb_build_object('error', 'bad_destination');
  end if;
  v_amount := round(o.usdt - 0.20, 2);
  if v_amount is null or v_amount < o.owed_usd or v_amount > o.owed_usd + 0.50 then
    return jsonb_build_object('error', 'bad_amount', 'amount', v_amount, 'owed', o.owed_usd);
  end if;
  -- The order's ONE payout row, made here: the float can never pay this order after this.
  insert into public.pay_abroad_payouts (order_id, loan_id, user_id, amount, to_wallet, state, needs_person_note)
  values (o.id, o.loan_id, o.user_id, v_amount, v_dest, 'direct', 'paid straight from Binance');
  insert into public.pay_abroad_refills (order_id, usdt, dest, to_wallet) values (o.id, o.usdt, 'borrower', v_dest);
  return jsonb_build_object('ok', true, 'usdt', o.usdt, 'dest', 'borrower', 'to', v_dest);
end $$;

-- The one-argument form stays for whoever still calls it: back into the float.
create or replace function public.pay_abroad_refill_begin(p_order uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.pay_abroad_refill_begin(p_order, false);
$$;

revoke all on function public.pay_abroad_refill_begin(uuid, boolean) from public, anon, authenticated;
grant execute on function public.pay_abroad_refill_begin(uuid, boolean) to service_role;
revoke all on function public.pay_abroad_refill_begin(uuid) from public, anon, authenticated;
grant execute on function public.pay_abroad_refill_begin(uuid) to service_role;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 147, '^(💸 Paid from Binance · |⚠️ Payment from Binance waiting · |🧑‍🔧 Payment from Binance needs a person · )', 'act',
       'paid from binance', true, true, 'money_in',
       'payAbroadRefill.ts. The borrower''s USDC went from Binance straight to their wallet, or could not: read which'
 where not exists (select 1 from public.team_post_rules t where t.pattern like '^(💸 Paid from Binance%');

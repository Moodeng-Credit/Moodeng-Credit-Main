-- Repay from abroad: the owner carries every fee, and the cheap way out of Binance (George, 2027-01-02: "I don't want her
-- to add more friction. I want to cover it. Whatever is the price", "i relaly want the binance bsc 20 thing").
--
-- 1. THE BORROWER PAYS ONLY WHAT THEY OWE. Until now they bought $0.20 more USDT for Binance's sending fee and got that
--    much less. Now they buy what they owe plus the ten cents of room (which stays theirs), and what reaches them is
--    everything they bought. Code: supabase/functions/_shared/payAbroad.ts (SEND_FEE_USD = 0). Here: the amount of a
--    payment is the order's USDT itself, no longer "minus 0.20".
-- 2. THE FEES ARE THE OWNER'S. Binance is asked to send the borrower's USDT PLUS a top-up (cover_usd on the refill) that
--    comes out of the owner's own USDT in Binance: the fees on the way and two cents of room. Never more than $0.50 a
--    payment (payAbroadRefill.ts, COVER_MAX_USD); above that the other way is taken.
-- 3. THE BNB CHAIN WAY. Binance's withdrawal on Base costs $0.20; on BNB Chain about a cent. So the USDT leaves Binance on
--    BNB Chain to a bridge address (Openfort Funding, with the project's publishable key in settings) that delivers USDC
--    on Base to the borrower's wallet: about 7 cents in all for a $33 payment, and no swap in Binance. A refill on that
--    way has one more state, `bridging`: it left Binance and is not delivered yet. If the bridge has no route or anything
--    about it is not sure, the Base way (swap, then USDC on Base) is taken, as before.
--    Setting pay_abroad_route = 'bsc' (default) | 'base'.
--
-- Safe to run twice. Rollback: set pay_abroad_route to 'base'; put "- 0.20" back into pay_abroad_payout_begin and
-- pay_abroad_refill_begin(uuid, boolean) (20270103050000, 20270103140000) together with SEND_FEE_USD = 0.2; put the
-- state check back without 'bridging' (no row may be in it); drop the five columns; put pay_abroad_binance_call back
-- from 20270103110000.
set lock_timeout = '5s';

alter table public.pay_abroad_refills add column if not exists via text;
alter table public.pay_abroad_refills add column if not exists via_address text;
alter table public.pay_abroad_refills add column if not exists via_session text;
alter table public.pay_abroad_refills add column if not exists via_secret text;
alter table public.pay_abroad_refills add column if not exists cover_usd numeric(12, 6);
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.pay_abroad_refills'::regclass and conname = 'pay_abroad_refills_via_check') then
    alter table public.pay_abroad_refills add constraint pay_abroad_refills_via_check
      check ((via is null or via in ('base', 'bsc')) and (cover_usd is null or (cover_usd >= 0 and cover_usd <= 0.5))
             and (via_address is null or via_address ~ '^0x[0-9a-f]{40}$'));
  end if;
end $$;
alter table public.pay_abroad_refills drop constraint if exists pay_abroad_refills_state_check;
alter table public.pay_abroad_refills add constraint pay_abroad_refills_state_check
  check (state in ('new', 'quoted', 'converting', 'converted', 'withdrawing', 'bridging', 'withdrawn', 'by_hand'));
comment on column public.pay_abroad_refills.via is
  'The way out of Binance: base = swap, then USDC on Base; bsc = USDT on BNB Chain to a bridge address (via_address) that delivers USDC on Base.';
comment on column public.pay_abroad_refills.cover_usd is
  'What the owner adds on top of the borrower''s USDT so that every fee on the way is his. At most 0.50.';

insert into public.telegram_bot_settings (key, value, updated_at) values ('pay_abroad_route', 'bsc', now())
on conflict (key) do nothing;

-- ── the amount of a payment is everything the borrower bought ───────────────────────────────────────────
-- The same two functions as before (20270103050000, 20270103140000), with ONE change each: "o.usdt - 0.20" is "o.usdt".
create or replace function public.pay_abroad_payout_begin(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pay_abroad_orders;
  v_loan public.loans;
  v_amount numeric;
  v_dest text;
begin
  if lower(public.pay_abroad_float_setting('pay_abroad_float')) = 'off' then return jsonb_build_object('error', 'off'); end if;
  if lower(public.pay_abroad_float_setting('pay_abroad_float_wallet')) !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'no_float'); end if;
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  select x.* into o from public.pay_abroad_orders x where x.id = p_order for update;
  if not found then return jsonb_build_object('error', 'no_order'); end if;
  if exists (select 1 from public.pay_abroad_payouts p where p.order_id = p_order) then return jsonb_build_object('ok', true, 'already', true); end if;
  if o.status <> 'arrived' then return jsonb_build_object('error', 'not_arrived'); end if;
  select l.* into v_loan from public.loans l where l.id = o.loan_id;
  if not found then return jsonb_build_object('error', 'loan_missing'); end if;
  v_dest := lower(coalesce(v_loan.borrower_wallet, ''));
  if v_dest !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'bad_destination'); end if;
  -- Everything they bought: the fees on the way are the owner's.
  v_amount := round(o.usdt, 2);
  if v_amount is null or v_amount < o.owed_usd or v_amount > o.owed_usd + 0.50 then
    return jsonb_build_object('error', 'bad_amount', 'amount', v_amount, 'owed', o.owed_usd);
  end if;
  insert into public.pay_abroad_payouts (order_id, loan_id, user_id, amount, to_wallet)
  values (o.id, o.loan_id, o.user_id, v_amount, v_dest);
  return jsonb_build_object('ok', true, 'amount', v_amount, 'destination', v_dest);
end $$;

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
    if not v_paid then return jsonb_build_object('error', 'float_did_not_pay'); end if;
    insert into public.pay_abroad_refills (order_id, usdt) values (o.id, o.usdt);
    return jsonb_build_object('ok', true, 'usdt', o.usdt, 'dest', 'float');
  end if;

  if v_paid then return jsonb_build_object('error', 'float_has_it'); end if;
  select l.* into v_loan from public.loans l where l.id = o.loan_id;
  if not found then return jsonb_build_object('error', 'loan_missing'); end if;
  v_dest := lower(coalesce(v_loan.borrower_wallet, ''));
  if v_dest !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'bad_destination'); end if;
  if v_dest = lower(public.pay_abroad_float_setting('pay_abroad_float_wallet'))
     or v_dest = lower(public.pay_abroad_float_setting('fee_discount_spender_wallet')) then
    return jsonb_build_object('error', 'bad_destination');
  end if;
  -- Everything they bought: the fees on the way are the owner's.
  v_amount := round(o.usdt, 2);
  if v_amount is null or v_amount < o.owed_usd or v_amount > o.owed_usd + 0.50 then
    return jsonb_build_object('error', 'bad_amount', 'amount', v_amount, 'owed', o.owed_usd);
  end if;
  insert into public.pay_abroad_payouts (order_id, loan_id, user_id, amount, to_wallet, state, needs_person_note)
  values (o.id, o.loan_id, o.user_id, v_amount, v_dest, 'direct', 'paid straight from Binance');
  insert into public.pay_abroad_refills (order_id, usdt, dest, to_wallet) values (o.id, o.usdt, 'borrower', v_dest);
  return jsonb_build_object('ok', true, 'usdt', o.usdt, 'dest', 'borrower', 'to', v_dest);
end $$;

-- ── the relay: the list of networks can be asked for USDT too ───────────────────────────────────────────
-- The same function as in 20270103110000, with ONE change: for the list of every coin, the coin whose networks are
-- handed back is the one named in the request ("coin=USDT"), USDC when none is named. Binance itself ignores that word.
create or replace function public.pay_abroad_binance_call(p_method text, p_path text, p_query text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_method text := upper(coalesce(p_method, ''));
  v_res extensions.http_response;
  v_body jsonb;
  v_coin text;
begin
  if (v_method, p_path) not in (
       ('POST', '/sapi/v1/convert/getQuote'),
       ('POST', '/sapi/v1/convert/acceptQuote'),
       ('GET',  '/sapi/v1/convert/orderStatus'),
       ('POST', '/sapi/v1/capital/withdraw/apply'),
       ('GET',  '/sapi/v1/capital/withdraw/history'),
       ('GET',  '/sapi/v1/capital/config/getall'),
       ('GET',  '/sapi/v1/localentity/questionnaire-requirements'),
       ('POST', '/sapi/v1/asset/get-funding-asset'),
       ('POST', '/sapi/v3/asset/getUserAsset')) then
    return jsonb_build_object('status', 0, 'error', 'not_allowed');
  end if;
  if coalesce(p_key, '') !~ '^[A-Za-z0-9]{20,128}$'
     or length(coalesce(p_query, '')) not between 1 and 1500 or p_query !~ '^[A-Za-z0-9_.=&%+-]+$' then
    return jsonb_build_object('status', 0, 'error', 'bad_request');
  end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '9000');
  select * into v_res from extensions.http((
    v_method, 'https://api.binance.com' || p_path || '?' || p_query,
    array[extensions.http_header('X-MBX-APIKEY', p_key)],
    case when v_method = 'POST' then 'application/x-www-form-urlencoded' end,
    case when v_method = 'POST' then '' end)::extensions.http_request);
  begin
    v_body := v_res.content::jsonb;
  exception when others then
    return jsonb_build_object('status', v_res.status, 'error', 'not_json', 'text', left(v_res.content, 300));
  end;
  if p_path = '/sapi/v1/capital/config/getall' and jsonb_typeof(v_body) = 'array' then
    v_coin := coalesce(substring(p_query from '(?:^|&)coin=([A-Z]{2,10})(?:&|$)'), 'USDC');
    v_body := coalesce((select c -> 'networkList' from jsonb_array_elements(v_body) c where c ->> 'coin' = v_coin limit 1), '[]'::jsonb);
  end if;
  return jsonb_build_object('status', v_res.status, 'body', v_body);
exception when others then
  return jsonb_build_object('status', 0, 'error', 'no_answer', 'text', left(sqlerrm, 200));
end $$;
revoke all on function public.pay_abroad_binance_call(text, text, text, text) from public, anon, authenticated;
grant execute on function public.pay_abroad_binance_call(text, text, text, text) to service_role;

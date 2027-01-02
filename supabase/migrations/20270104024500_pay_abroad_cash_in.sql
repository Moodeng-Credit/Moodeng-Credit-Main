-- Cash out abroad: the borrower's USDC goes straight into the owner's Binance and becomes the USDT that is sold, by itself
-- (stableyard-deposit-address, _shared/payAbroadCashIn.ts). Five small things:
--
-- 1. How far those coins are, on the cash-out itself (new columns). No value = it went to the float wallet, as before.
-- 2. The switch: setting pay_abroad_cash_to, 'binance' or 'float'. Anything unsure (no key, Binance does not answer) also
--    means the float. A cash-out that has begun keeps the way it began.
-- 3. The database's way out to Binance may now ask four more things: the owner's deposit address, the deposit history, the
--    history of moves, and ONE kind of move: USDT from Spot to Funding, the wallet P2P sells from. No other move.
-- 4. The one-minute job also runs while such coins are on their way.
-- 5. What kind of team post "waits for Binance" is.
--
-- Rollback: set pay_abroad_cash_to to 'float' (new ones use the float at once). The functions as they were:
-- 20270103150000_pay_abroad_bnb_route.sql (relay) and 20270103130000_pay_abroad_cash_out.sql (job).
set lock_timeout = '3s';

alter table public.pay_abroad_cash_outs
  add column if not exists coin_state text
    check (coin_state in ('coming', 'quoted', 'converting', 'changed', 'moving', 'ready', 'by_hand')),
  add column if not exists coin_quote_id text,
  add column if not exists coin_quote_until timestamptz,
  add column if not exists coin_convert_id text,
  add column if not exists coin_usdt numeric(14, 8),
  add column if not exists coin_asked_at timestamptz,
  add column if not exists coin_move_id text,
  add column if not exists coin_attempts integer not null default 0,
  add column if not exists coin_error text,
  add column if not exists coin_person_at timestamptz,
  add column if not exists coin_at timestamptz;
comment on column public.pay_abroad_cash_outs.coin_state is
  'Their USDC on its way to being USDT in the owner''s Binance (payAbroadCashIn.ts). Null = it went to the float wallet.';
-- One move belongs to one cash-out.
create unique index if not exists pay_abroad_cash_outs_coin_move on public.pay_abroad_cash_outs (coin_move_id) where coin_move_id is not null;

insert into public.telegram_bot_settings (key, value, description)
values ('pay_abroad_cash_to', 'binance', 'Cash out abroad: where the borrower''s USDC goes: binance (changed to USDT by itself) | float')
on conflict (key) do nothing;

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
       ('GET',  '/sapi/v1/capital/deposit/address'),
       ('GET',  '/sapi/v1/capital/deposit/hisrec'),
       ('GET',  '/sapi/v1/localentity/questionnaire-requirements'),
       ('GET',  '/sapi/v1/asset/transfer'),
       ('POST', '/sapi/v1/asset/transfer'),
       ('POST', '/sapi/v1/asset/get-funding-asset'),
       ('POST', '/sapi/v3/asset/getUserAsset')) then
    return jsonb_build_object('status', 0, 'error', 'not_allowed');
  end if;
  -- The only move there is: USDT, from Spot to Funding, each named once.
  if p_path = '/sapi/v1/asset/transfer' and v_method = 'POST'
     and (coalesce(p_query, '') !~ '^type=MAIN_FUNDING&asset=USDT&amount=[0-9]{1,5}(\.[0-9]{1,8})?&(recvWindow=[0-9]+&)?timestamp=[0-9]+(&recvWindow=[0-9]+)?&signature=[0-9a-f]+$') then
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

create or replace function private.pay_abroad_binance_tick()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pay_abroad_orders o
                  where o.status in ('open', 'sent', 'told_seller', 'problem')
                     or (o.status = 'picked' and (o.ready_at is not null or o.binance_order_no is not null)))
     and not exists (select 1 from public.pay_abroad_cash_outs c
                  where (c.status in ('locked', 'selling', 'paid', 'got') and c.adv_no is not null)
                     or (c.status = 'locked' and c.coin_person_at is null
                         and c.coin_state in ('coming', 'quoted', 'converting', 'changed', 'moving'))) then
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

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 147, '^🛠️? Cash-out waits for Binance · ', 'act', 'cash-out coins stuck', true, true, 'money_out',
       'payAbroadCashOutRun.ts. Their USDC is in Binance but the program could not change or move it: do it by hand, then tap "The USDT is ready"'
 where not exists (select 1 from public.team_post_rules t where t.label = 'cash-out coins stuck');

-- Repay from abroad: the float refills itself (George, 2027-01-02: "lets switch on trading and lets do it", "lets build
-- all of that").
--
-- After a payment the borrower's USDT sits in the owner's Binance and the float has paid out USDC. Until now the owner
-- swapped the USDT to USDC in Binance and withdrew it to the float wallet by hand. Now, for each order whose USDT arrived:
--   1. the USDT of that order is swapped to USDC inside Binance (Binance Convert), once;
--   2. that USDC is withdrawn on Base to the float wallet, once.
-- So the float goes back to where it was after every payment, with nobody touching Binance.
--
-- HOW IT IS KEPT SAFE
--   · A second Binance key, the owner's to make (function secrets BINANCE_MOVE_KEY / BINANCE_MOVE_SECRET). Binance only lets
--     a key trade and withdraw from a FIXED address, so every call with it goes out through this database, whose address
--     the owner types into Binance (pay_abroad_binance_call below). From anywhere else the key is refused by Binance.
--   · The owner switches on Binance's own withdrawal whitelist with the float wallet on it: Binance then refuses every
--     other destination, whatever our code asks for.
--   · Here: one refill an order (unique), only for an order that reached `arrived`, that order's own USDT and never more,
--     a max a refill, a cap for 24 hours, a switch, and only the Binance addresses listed in the relay.
--   · Every step is written down BEFORE it is asked of Binance, and a step whose answer never came is looked up at Binance
--     (by our own id) before anything is asked again. If it cannot be told how a step ended, the refill stops for a person.
-- Without the second key nothing here runs, and the owner refills by hand as before.
--
-- Safe to run twice. Rollback: drop function public.pay_abroad_binance_call(text, text, text, text),
-- public.pay_abroad_refill_begin(uuid), public.pay_abroad_refills_waiting(), public.pay_abroad_server_address();
-- drop table public.pay_abroad_refills; delete the settings rows pay_abroad_refill%;
-- delete from public.team_post_rules where pattern like '^(🔁 Float refilled%';
set lock_timeout = '5s';

create table if not exists public.pay_abroad_refills (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.pay_abroad_orders (id),
  usdt numeric(12, 6) not null check (usdt > 0 and usdt <= 500),
  state text not null default 'new'
    check (state in ('new', 'quoted', 'converting', 'converted', 'withdrawing', 'withdrawn', 'by_hand')),
  -- the swap
  quote_id text,
  quote_valid_until timestamptz,
  convert_order_id text,
  usdc numeric(12, 6),
  -- the withdrawal
  withdraw_client_id text unique,
  withdraw_amount numeric(12, 6),
  withdraw_wallet smallint,
  withdraw_id text,
  withdraw_tx text,
  withdraw_asked_at timestamptz,
  -- how it is going
  attempts integer not null default 0,
  last_error text,
  alerted_at timestamptz,
  needs_person_at timestamptz,
  needs_person_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz
);
comment on table public.pay_abroad_refills is
  'One row an order of Repay from abroad whose USDT is swapped to USDC in Binance and withdrawn to the float wallet by itself. Written by the edge functions only.';
create index if not exists pay_abroad_refills_open on public.pay_abroad_refills (created_at)
  where state not in ('withdrawn', 'by_hand');

alter table public.pay_abroad_refills enable row level security;
revoke all on public.pay_abroad_refills from public, anon, authenticated;
grant select, insert, update on public.pay_abroad_refills to service_role;

insert into public.telegram_bot_settings (key, value, updated_at) values
  ('pay_abroad_refill', 'on', now()),
  ('pay_abroad_refill_max', '120', now()),
  ('pay_abroad_refill_daily_cap', '300', now())
on conflict (key) do nothing;

-- ── a refill begins ────────────────────────────────────────────────────────────────────────────────────
-- Makes the order's ONE refill row. Nothing is asked of Binance here. Returns {ok} or {error}.
create or replace function public.pay_abroad_refill_begin(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pay_abroad_orders;
  v_max numeric := public.pay_abroad_float_number('pay_abroad_refill_max', 120);
  v_cap numeric := public.pay_abroad_float_number('pay_abroad_refill_daily_cap', 300);
  v_today numeric;
begin
  if lower(public.pay_abroad_float_setting('pay_abroad_refill')) = 'off' then return jsonb_build_object('error', 'off'); end if;
  perform pg_advisory_xact_lock(hashtext('pay_abroad_refill'));
  select x.* into o from public.pay_abroad_orders x where x.id = p_order for update;
  if not found then return jsonb_build_object('error', 'no_order'); end if;
  if exists (select 1 from public.pay_abroad_refills r where r.order_id = p_order) then return jsonb_build_object('ok', true, 'already', true); end if;
  -- Only an order whose USDT is in the owner's Binance: the team said so, or Binance itself showed the release.
  if o.status not in ('arrived', 'done') then return jsonb_build_object('error', 'not_arrived'); end if;
  if o.usdt is null or o.usdt <= 0 or o.usdt > v_max then return jsonb_build_object('error', 'over_max', 'usdt', o.usdt); end if;
  select coalesce(sum(r.usdt), 0) into v_today from public.pay_abroad_refills r where r.created_at > now() - interval '24 hours';
  if v_today + o.usdt > v_cap then return jsonb_build_object('error', 'daily_cap'); end if;
  insert into public.pay_abroad_refills (order_id, usdt) values (o.id, o.usdt);
  return jsonb_build_object('ok', true, 'usdt', o.usdt);
end $$;

-- The retry job's list: refills that are not finished and not waiting for a person.
create or replace function public.pay_abroad_refills_waiting()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select r.order_id from public.pay_abroad_refills r
   where r.state not in ('withdrawn', 'by_hand') and r.needs_person_at is null and r.created_at > now() - interval '3 days'
   order by r.created_at
   limit 20;
$$;

-- ── the relay: our calls to Binance leave from this database's own address ──────────────────────────────
-- Binance lets a key trade and withdraw only from an address the owner typed in. The edge functions have no fixed
-- address; this database does. The function signs nothing and holds no secret: it sends what the edge function signed,
-- to Binance only, and only to the few addresses below. Everything else is refused here.
create or replace function public.pay_abroad_binance_call(p_method text, p_path text, p_query text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_method text := upper(coalesce(p_method, ''));
  v_res extensions.http_response;
  v_body jsonb;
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
    -- Everything is in the query string; a POST still has to carry a body, so it carries an empty one.
    case when v_method = 'POST' then 'application/x-www-form-urlencoded' end,
    case when v_method = 'POST' then '' end)::extensions.http_request);
  begin
    v_body := v_res.content::jsonb;
  exception when others then
    return jsonb_build_object('status', v_res.status, 'error', 'not_json', 'text', left(v_res.content, 300));
  end;
  -- The list of every coin is megabytes: only USDC's networks are handed back.
  if p_path = '/sapi/v1/capital/config/getall' and jsonb_typeof(v_body) = 'array' then
    v_body := coalesce((select c -> 'networkList' from jsonb_array_elements(v_body) c where c ->> 'coin' = 'USDC' limit 1), '[]'::jsonb);
  end if;
  return jsonb_build_object('status', v_res.status, 'body', v_body);
exception when others then
  -- No answer in time, no route: the caller treats it as "not known", never as "not done".
  return jsonb_build_object('status', 0, 'error', 'no_answer', 'text', left(sqlerrm, 200));
end $$;

-- The address our calls to Binance leave from: what the owner types into Binance for the second key.
create or replace function public.pay_abroad_server_address()
returns text language plpgsql security definer set search_path = '' as $$
declare v_res extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '6000');
  select * into v_res from extensions.http(('GET', 'https://api.ipify.org', null, null, null)::extensions.http_request);
  if v_res.status = 200 and btrim(v_res.content) ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' then return btrim(v_res.content); end if;
  return null;
exception when others then
  return null;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.pay_abroad_refill_begin(uuid)', 'public.pay_abroad_refills_waiting()',
    'public.pay_abroad_binance_call(text, text, text, text)', 'public.pay_abroad_server_address()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- The 5-minute job of the float (20270103050000) now also wakes up for a refill that is open.
create or replace function private.pay_abroad_float_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.pay_abroad_payouts p
                  where p.state in ('pending', 'claimed') and p.needs_person_at is null and p.created_at > now() - interval '3 days')
     and not exists (select 1 from public.pay_abroad_refills r
                  where r.state not in ('withdrawn', 'by_hand') and r.needs_person_at is null and r.created_at > now() - interval '3 days') then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/stableyard-deposit-address',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('payAbroadTick', 'float'),
    timeout_milliseconds := 90000);
end;
$$;
revoke all on function private.pay_abroad_float_tick() from public, anon, authenticated;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 146, '^(🔁 Float refilled · |⚠️ Float refill waiting · |🧑‍🔧 Float refill needs a person · )', 'act',
       'float refill', true, true, 'money_in',
       'payAbroadRefill.ts. The USDT of a payment was swapped and sent to the float by itself, or could not be: read which'
 where not exists (select 1 from public.team_post_rules t where t.pattern like '^(🔁 Float refilled%');

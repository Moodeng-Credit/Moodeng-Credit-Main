-- Cash out abroad: the off-ramp (George, 2027-01-02: "we get pinged when someone wants an off-ramp ... it does everything
-- for us, and I press a few buttons").
--
-- A borrower who is abroad turns the USDC in their Moodeng wallet into the money of the country they are in. They ask with an
-- amount, an app and THEIR account; their USDC goes to the float wallet first; the team sells the same USDT on Binance P2P to
-- a buyer who pays that account; the borrower says "I got it" with a screenshot; the team releases. The steps and what each
-- one means are in supabase/functions/_shared/payAbroadCashOut.ts.
--
-- What this file keeps safe, whatever the code believes:
--   · one cash-out a person at a time;
--   · a cash-out is "locked" (= we may sell) ONLY through pay_abroad_cash_out_lock, with a payment Base itself showed, and a
--     payment locks one cash-out once: its hash is unique here, refused when it was already counted somewhere else, and
--     spent so it can never also count as a repayment;
--   · no browser reads or writes the table: the account a borrower typed is for the team's page only, and it is wiped when
--     the cash-out closes.
--
-- Safe to run twice. Rollback: drop function public.pay_abroad_cash_out_lock(uuid, text, text[]); put
-- private.pay_abroad_binance_tick() back from 20270103090000_pay_abroad_by_itself.sql; drop table public.pay_abroad_cash_outs;
-- delete from public.telegram_bot_settings where key = 'pay_abroad_cash_out';
-- delete from public.team_post_rules where pattern like '^(💵 Wants to cash out abroad%';
set lock_timeout = '5s';

create table if not exists public.pay_abroad_cash_outs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  status text not null default 'asked'
    check (status in ('asked', 'locked', 'selling', 'paid', 'got', 'done', 'problem', 'cancelled', 'given_back')),
  problem text check (problem is null or problem in ('buyer_waits', 'amount', 'released_early', 'other')),
  fiat text not null check (fiat ~ '^[A-Z]{3}$'),
  country text,
  usd numeric(12, 2) not null check (usd >= 5 and usd <= 100),
  app text not null,
  -- THEIR account, where the buyer sends the money. Wiped when the cash-out closes.
  pay_to_name text,
  pay_to_number text,
  -- What they get, about: read when they asked and again when their USDC was in the float.
  local_amount numeric(14, 2),
  bank_rate numeric(18, 6),
  extra_usd numeric(12, 2),
  buyer text,
  adv_no text,
  pay_minutes integer,
  -- Their own Moodeng wallet and the float wallet, as they were when they asked: the payment must be exactly between these.
  from_wallet text check (from_wallet is null or from_wallet ~ '^0x[0-9a-f]{40}$'),
  float_wallet text check (float_wallet is null or float_wallet ~ '^0x[0-9a-f]{40}$'),
  tx_hash text unique,
  locked_at timestamptz,
  got_at timestamptz,
  proof_path text,
  -- The sale on Binance that is this cash-out, once Binance's own history showed it (read-only key).
  binance_order_no text,
  binance_status text,
  binance_seen_at timestamptz,
  -- When it was stopped after their USDC was with us: the transaction that sent it back, if the team gave one.
  back_tx text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
comment on table public.pay_abroad_cash_outs is
  'Cash out abroad: one row a borrower who turns USDC into the money of the country they are in, through a Binance P2P buyer who pays their own account. Written by the edge functions only.';

create unique index if not exists pay_abroad_cash_outs_one_live_per_user
  on public.pay_abroad_cash_outs (user_id)
  where status in ('asked', 'locked', 'selling', 'paid', 'got', 'problem');
create unique index if not exists pay_abroad_cash_outs_binance_order_no
  on public.pay_abroad_cash_outs (binance_order_no) where binance_order_no is not null;
create index if not exists pay_abroad_cash_outs_created on public.pay_abroad_cash_outs (created_at desc);

alter table public.pay_abroad_cash_outs enable row level security;
revoke all on public.pay_abroad_cash_outs from public, anon, authenticated;
grant select, insert, update on public.pay_abroad_cash_outs to service_role;

insert into public.telegram_bot_settings (key, value, updated_at)
values ('pay_abroad_cash_out', 'on', now())
on conflict (key) do nothing;

-- ── their USDC is in the float: the ONE way a cash-out becomes "locked" ────────────────────────────────────────────────
-- The edge function has already read the payment on Base (the exact amount, from their wallet, to the float wallet). Here
-- the payment is taken ONCE: p_tx is the transaction, p_spend every hash that stands for it (a smart-account payment has
-- more than one). Returns {ok} or {error}: "used" = that payment already locked another cash-out or was counted elsewhere.
create or replace function public.pay_abroad_cash_out_lock(p_id uuid, p_tx text, p_spend text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.pay_abroad_cash_outs;
  v_tx text := lower(btrim(coalesce(p_tx, '')));
  v_spend text[];
  v_loan uuid;
begin
  if v_tx !~ '^0x[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad_hash'); end if;
  select array_agg(distinct lower(btrim(h))) into v_spend from unnest(coalesce(p_spend, '{}'::text[]) || v_tx) h where btrim(h) <> '';
  perform pg_advisory_xact_lock(hashtext('pay_abroad_cash_out'));
  select x.* into r from public.pay_abroad_cash_outs x where x.id = p_id for update;
  if not found then return jsonb_build_object('error', 'no_order'); end if;
  -- Asked twice with the same payment (the app and the look on Base at once): the first one did it.
  if r.tx_hash = v_tx and r.status <> 'asked' then return jsonb_build_object('ok', true, 'already', true); end if;
  if r.status <> 'asked' then return jsonb_build_object('error', 'not_asked', 'status', r.status); end if;
  if exists (select 1 from public.pay_abroad_cash_outs c where c.tx_hash = any (v_spend) and c.id <> p_id)
     or exists (select 1 from public.used_payment_hashes u where u.hash = any (v_spend)) then
    return jsonb_build_object('error', 'used');
  end if;
  update public.pay_abroad_cash_outs
     set status = 'locked', tx_hash = v_tx, locked_at = now(), updated_at = now()
   where id = p_id;
  -- Spent, so the same payment can never also count as a repayment. That table is kept by loan: their newest one.
  select l.id into v_loan from public.loans l where l.borrower_user_id = r.user_id order by l.created_at desc limit 1;
  if v_loan is not null then
    insert into public.used_payment_hashes (hash, loan_id)
    select h, v_loan from unnest(v_spend) h
    on conflict (hash) do nothing;
  end if;
  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('error', 'used');
end $$;
revoke all on function public.pay_abroad_cash_out_lock(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.pay_abroad_cash_out_lock(uuid, text, text[]) to service_role;

-- ── the one-minute look at Binance (20270103090000) now also wakes up for a cash-out that is being sold ─────────────────
create or replace function private.pay_abroad_binance_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.pay_abroad_orders o
                  where o.status in ('open', 'sent', 'told_seller', 'problem')
                     or (o.status = 'picked' and (o.ready_at is not null or o.binance_order_no is not null)))
     and not exists (select 1 from public.pay_abroad_cash_outs c
                  where c.status in ('locked', 'selling', 'paid', 'got') and c.adv_no is not null) then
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
select 147, '^(💵 Wants to cash out abroad · |🔒 Cash-out ready to sell · |🧾 Cash-out received · |🚨 Cash-out released before they confirmed · )',
       'act', 'cash out abroad', true, true, 'money_in',
       'payAbroadCashOutRun.ts. A borrower abroad is cashing out through a Binance P2P buyer: read which step, and what is yours to tap'
 where not exists (select 1 from public.team_post_rules t where t.pattern like '^(💵 Wants to cash out abroad%');

-- Repay from abroad, the order (George, 2027-01-01: "it is super time consuming to coordinate between binance buyer and
-- borrower on facebook"). A borrower abroad pays a Binance P2P seller in local money for an order the team opened. Until now
-- the seller's name and number, the amount and the receipt went by hand through a chat. Now the order is one row: the team
-- saves the seller's details once (typed, or read from a screenshot of the order), the borrower's app shows a card with the
-- amount, where to send it and a clock, the borrower adds the receipt there, and the team is told with the picture.
--
-- Nothing here buys, confirms or sends anything on Binance: those taps stay with the team member.
--
-- 1. public.pay_abroad_orders: the order. Its states and moves are supabase/functions/_shared/payAbroadOrders.ts.
--    The browser gets NO access to the table: a row holds another person's name and account number. The team reads and
--    writes through the `payAbroad` actions of stableyard-deposit-address (admin + authenticator code), the borrower reads
--    a trimmed card through its `pay_abroad_card` action.
-- 2. One live order a loan.
-- 3. The seller's details are wiped when an order is over (the functions do it on the move; wipe_pay_abroad_details() is
--    the sweep for orders that just ran out).
-- 4. The rule for the team post "receipt is in": it needs a tap in Binance within the seller's minutes, so it keeps its sound.
--
-- Receipts go to the bucket income-docs, in the borrower's own folder (<user id>/pay-abroad/…): its policies already let a
-- borrower upload there and only the team read.
--
-- Safe to run twice. Rollback: drop function app_private.wipe_pay_abroad_details(); drop table public.pay_abroad_orders;
-- delete from public.team_post_rules where pattern = '^🧾 Paid from abroad · ';
set lock_timeout = '5s';

create table if not exists public.pay_abroad_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  loan_id uuid not null references public.loans(id) on delete cascade,
  -- picked → open → sent → told_seller → arrived → done | cancelled | expired
  status text not null default 'picked'
    check (status in ('picked', 'open', 'sent', 'told_seller', 'arrived', 'done', 'cancelled', 'expired')),
  fiat text not null check (fiat ~ '^[A-Z]{3}$'),
  local_amount numeric(14, 2) not null check (local_amount > 0),  -- what the borrower sends, in their money
  usdt numeric(12, 2) not null check (usdt > 0),                  -- what the team buys
  owed_usd numeric(12, 2) not null check (owed_usd > 0),          -- the debt when the order was made
  loan_usd numeric(12, 2) not null check (loan_usd >= 0),
  bank_rate numeric(18, 6) not null check (bank_rate > 0),        -- local money for one dollar that day
  cost jsonb not null default '{}'::jsonb,                        -- lenderFeeUsd, sellerUsd, sendFeeUsd, keptUsd, totalUsd
  seller text not null,                                           -- the seller's name on Binance: the team's side only
  adv_no text not null check (adv_no ~ '^[0-9]{6,30}$'),
  pay_apps text[] not null default '{}',
  pay_minutes integer check (pay_minutes between 1 and 180),
  seller_said_yes boolean not null default false,                 -- "may a friend pay from their own account?"
  pay_to_name text,                                               -- the seller's own details: wiped when the order is over
  pay_to_number text,
  pay_to_note text,
  pay_by timestamptz,                                             -- the borrower's clock
  receipt_path text,                                              -- income-docs/<user id>/pay-abroad/…
  created_by uuid,
  sent_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists pay_abroad_orders_one_live_per_loan
  on public.pay_abroad_orders (loan_id)
  where status in ('picked', 'open', 'sent', 'told_seller', 'arrived');
create index if not exists pay_abroad_orders_user_idx on public.pay_abroad_orders (user_id, created_at desc);

alter table public.pay_abroad_orders enable row level security;
revoke all on public.pay_abroad_orders from public, anon, authenticated;

comment on table public.pay_abroad_orders is
  'Repay from abroad: one Binance P2P order the team opened for a borrower who pays the seller in local money. Server only.';

-- An open order whose clock ran out becomes expired, and every order that is over loses the seller's details. Called by the
-- functions before they read; safe to call at any time.
create or replace function app_private.wipe_pay_abroad_details()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.pay_abroad_orders
     set status = 'expired', updated_at = now()
   where status = 'open' and pay_by is not null and pay_by < now();

  update public.pay_abroad_orders
     set pay_to_name = null, pay_to_number = null, pay_to_note = null,
         closed_at = coalesce(closed_at, now()), updated_at = now()
   where status in ('done', 'cancelled', 'expired')
     and (pay_to_name is not null or pay_to_number is not null or pay_to_note is not null)
     -- An order that ran out keeps them for a day: the team may open the card again with the same seller.
     and (status <> 'expired' or updated_at < now() - interval '24 hours');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function app_private.wipe_pay_abroad_details() from public, anon, authenticated;

-- The server functions call it through the API, which only sees the public schema.
create or replace function public.wipe_pay_abroad_details()
returns integer
language sql
security definer
set search_path = ''
as $$
  select app_private.wipe_pay_abroad_details();
$$;
revoke all on function public.wipe_pay_abroad_details() from public, anon, authenticated;
grant execute on function public.wipe_pay_abroad_details() to service_role;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 141, '^🧾 Paid from abroad · ', 'act', 'receipts from abroad', true, true, 'money_in',
       'payAbroadOrdersRun.ts. The borrower sent local money to a Binance seller: tap "Transferred" in Binance before the seller''s clock ends'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^🧾 Paid from abroad · ');

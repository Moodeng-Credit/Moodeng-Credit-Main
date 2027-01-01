-- Repay from abroad, the borrower's own choice (George, 2027-01-01: "depending on where they live, the second choice is the
-- currency of the country that they live in"). Pesos through GCash or PDAX stay the first way. A borrower whose sign-ins
-- are in another country is also offered that country's money on their Repay screen, when right now a seller on Binance
-- P2P would take it from them. They pick their payment app and ask; the team is told and sets the payment up on
-- Admin → Repay from abroad. From there the order takes over (20270102200000_pay_abroad_orders.sql).
--
-- 1. public.pay_abroad_asks: one row an ask. Server only: the borrower reads and writes through the `payAbroadMine`
--    actions of stableyard-deposit-address, the team through its `payAbroad` actions.
-- 2. One waiting ask a loan. An ask stops waiting when the team makes an order for the loan (handled_at), or after 24
--    hours (supabase/functions/_shared/payAbroadAsk.ts, ASK_HOURS).
-- 3. The rule for the team post "wants to pay from abroad": somebody waits for the team, so it is one to act on.
--
-- Safe to run twice. Rollback: drop table public.pay_abroad_asks;
-- delete from public.team_post_rules where pattern = '^🌏 Wants to pay from abroad · ';
set lock_timeout = '5s';

create table if not exists public.pay_abroad_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  loan_id uuid not null references public.loans(id) on delete cascade,
  fiat text not null check (fiat ~ '^[A-Z]{3}$'),
  app text not null check (char_length(app) between 1 and 80),   -- the payment app they picked, as Binance names it
  local_amount numeric(14, 2) check (local_amount > 0),          -- about what it was when they asked
  handled_at timestamptz,                                        -- an order was made for the loan
  created_at timestamptz not null default now()
);

create unique index if not exists pay_abroad_asks_one_waiting_per_loan
  on public.pay_abroad_asks (loan_id)
  where handled_at is null;
create index if not exists pay_abroad_asks_user_idx on public.pay_abroad_asks (user_id, created_at desc);

alter table public.pay_abroad_asks enable row level security;
revoke all on public.pay_abroad_asks from public, anon, authenticated;

comment on table public.pay_abroad_asks is
  'Repay from abroad: a borrower asked on Repay to pay in the money of the country they are in, with one payment app. Server only.';

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 142, '^🌏 Wants to pay from abroad · ', 'act', 'asks to pay from abroad', false, true, 'money_in',
       'payAbroadAskRun.ts. A borrower abroad asked to pay in local money: open Admin → Repay from abroad and find the seller'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^🌏 Wants to pay from abroad · ');

-- Repay from abroad: a seller we have paid before needs one tap of the team instead of three.
-- (George, 2027-01-02: "find a way to automate this more"; "if it works once they can go back again".)
--
-- The team's middle step of an order (paste the Binance order's screenshot, ask the seller if a friend may pay, tap
-- "the seller said yes") exists because Binance shows the seller's account only on its own order screen. For a seller who
-- already RELEASED for a borrower's payment, both are known. So:
--
-- 1. pay_abroad_seller_details: one row a seller, currency and payment app, with the account the borrower paid into. It is
--    written only when the USDT of an order arrived (the seller released), and it counts for 60 days after that. Another
--    person's account details: read and written by the edge functions only, deleted when past their days.
-- 2. pay_abroad_orders.app: the payment app the borrower asked for, so it is known which of a seller's accounts an order
--    is about. pay_abroad_orders.from_file: the card was opened by itself from the file, not from a screenshot.
-- 3. When Binance's own history shows the team's new order with such a seller, the borrower's card opens by itself
--    (payAbroadOrdersRun.ts, openFromFile) and the team gets a post with the end of the account shown, to compare once.
--
-- Switch: telegram_bot_settings pay_abroad_known_sellers = on | off. Safe to run twice.
-- Rollback: set the switch to off; drop table public.pay_abroad_seller_details, public.pay_abroad_seller_skips; the two
-- columns may stay.
set lock_timeout = '5s';

alter table public.pay_abroad_orders add column if not exists app text;
alter table public.pay_abroad_orders add column if not exists from_file boolean not null default false;

create table if not exists public.pay_abroad_seller_details (
  seller text not null,
  fiat text not null check (fiat ~ '^[A-Z]{3}$'),
  app text not null,
  pay_to_name text not null,
  pay_to_number text not null,
  pay_to_note text,
  proven_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (seller, fiat, app)
);
comment on table public.pay_abroad_seller_details is
  'Repay from abroad: the account of a Binance P2P seller who released for a borrower''s payment into it, kept 60 days so the next order with them opens by itself. Written by the edge functions only.';

alter table public.pay_abroad_seller_details enable row level security;
revoke all on public.pay_abroad_seller_details from public, anon, authenticated;
grant select, insert, update, delete on public.pay_abroad_seller_details to service_role;

-- 4. pay_abroad_seller_skips: a seller whose Binance order was cancelled before anybody paid (they said no to a friend's
--    payment, or never answered) is left out for 7 days, and the next seller is picked by itself.
create table if not exists public.pay_abroad_seller_skips (
  seller text not null,
  fiat text not null check (fiat ~ '^[A-Z]{3}$'),
  skipped_at timestamptz not null default now(),
  primary key (seller, fiat)
);
comment on table public.pay_abroad_seller_skips is
  'Repay from abroad: Binance P2P sellers left out for 7 days because their order was cancelled before anybody paid. Written by the edge functions only.';
alter table public.pay_abroad_seller_skips enable row level security;
revoke all on public.pay_abroad_seller_skips from public, anon, authenticated;
grant select, insert, update, delete on public.pay_abroad_seller_skips to service_role;

insert into public.telegram_bot_settings (key, value, updated_at)
values ('pay_abroad_known_sellers', 'on', now())
on conflict (key) do nothing;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 148, '^🟢 Card opened by itself · ', 'act', 'pay abroad card opened by itself', true, true, 'money_in',
       'payAbroadOrdersRun.ts openFromFile. The team bought from a seller whose account is on file: compare the end of the account with the Binance order once'
 where not exists (select 1 from public.team_post_rules t where t.pattern like '^🟢 Card opened by itself%');

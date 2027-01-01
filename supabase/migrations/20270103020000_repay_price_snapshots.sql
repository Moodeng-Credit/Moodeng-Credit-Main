-- Repay from abroad: the prices of the day (George, 2027-01-01: "can you do a daily snapshot ... to compare?").
--
-- Once a morning fx-daily asks Binance P2P what a $20 payment costs in pesos, and in the money of every country a borrower
-- with an open loan is in, and saves one row a currency here. Over the days that shows what this way of paying really costs.
-- PDAX and GCrypto publish no price (PDAX's website has none, its app shows prices only after sign-in; GCrypto lives inside
-- GCash), so their rows (venue pdax / gcrypto) are written by hand when somebody reads one.
--
-- Its own table ON PURPOSE. The middle of fx_daily_snapshots is the peso rate borrowers are shown
-- (public.get_usd_php_rate takes every PHP row of a day): a seller's price must never be in it.
--
-- Server only. Safe to run twice. Rollback: drop table public.repay_price_snapshots;
set lock_timeout = '5s';

create table if not exists public.repay_price_snapshots (
  snapshot_date date not null,
  fiat text not null check (fiat ~ '^[A-Z]{3}$'),
  venue text not null check (venue in ('binance_p2p', 'pdax', 'gcrypto')),
  market_rate numeric(18, 6) check (market_rate > 0),   -- local money for one dollar at the market's middle rate
  buy_price numeric(18, 6) check (buy_price > 0),       -- the cheapest seller the team may use; null = none that day
  buy_any numeric(18, 6) check (buy_any > 0),           -- the cheapest seller of all that fit, usable or not
  sell_price numeric(18, 6) check (sell_price > 0),     -- what the best usable buyer pays when a borrower cashes out
  usable integer check (usable >= 0),
  fitting integer check (fitting >= 0),
  apps text[] not null default '{}',
  note text,                                            -- for a price read by hand: who read it and where
  captured_at timestamptz not null default now(),
  primary key (snapshot_date, fiat, venue)
);

alter table public.repay_price_snapshots enable row level security;
revoke all on public.repay_price_snapshots from public, anon, authenticated;

comment on table public.repay_price_snapshots is
  'Repay from abroad: what a $20 payment cost that day on Binance P2P (fx-daily), and PDAX / GCrypto prices read by hand. Server only. Never mixed into fx_daily_snapshots.';

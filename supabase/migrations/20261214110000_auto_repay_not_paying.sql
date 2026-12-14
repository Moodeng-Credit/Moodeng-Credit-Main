-- Auto-pay: loans whose wallet LOOKS funded on the Repay screen but that the run is not paying now.
--
-- The Repay screen counts the whole wallet; auto-pay only counts money the borrower sent in since funding
-- (never loan money still sitting there, never money from us). Dec 2026: a cash-out leftover plus the
-- borrower's deposit covered the loan, the deposit alone did not, and the screen sat on "Auto-pay is paying
-- it…" for a payment that never came. The run (_shared/autoRepayRun.ts) now writes one row per such loan with
-- the wallet balance it saw; the screen reads its own rows and shows the Pay button when the balance matches.
create table if not exists public.auto_repay_not_paying (
   loan_id uuid primary key references public.loans (id) on delete cascade,
   user_id uuid not null,
   balance numeric(18, 6) not null,
   reason text,
   seen_at timestamptz not null default now()
);
alter table public.auto_repay_not_paying enable row level security;
drop policy if exists auto_repay_not_paying_admin_read on public.auto_repay_not_paying;
create policy auto_repay_not_paying_admin_read on public.auto_repay_not_paying for select to authenticated
   using (app_private.is_moodeng_admin());

-- The signed-in borrower's own rows: loan + the wallet balance the run saw when it decided not to pay.
create or replace function public.auto_repay_not_paying()
returns table (loan_id uuid, balance numeric) language sql stable security definer set search_path = ''
as $$
   select n.loan_id, n.balance from public.auto_repay_not_paying n where n.user_id = auth.uid();
$$;
revoke all on function public.auto_repay_not_paying() from public, anon;
grant execute on function public.auto_repay_not_paying() to authenticated;

-- One fresh look at every wallet: the run skips wallets whose balance did not move, so loans already stuck
-- on the wait card would otherwise never get their row.
delete from public.auto_repay_watch;

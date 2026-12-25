-- Betting on a photo from Messenger that is not proof of income (George, 2026-12-25: "build the betting alert for messenger
-- receipts").
--
-- One payment receipt is not proof of income, so it is answered and its public.income_documents row is deleted
-- (incomeDocs.dropNotProof). What the photo showed about betting went with it. It is kept here now, by
-- _shared/receiptBets.ts, for the team: the Gambling row and "What doesn't add up" on the person's page, and the post about a
-- loan request.
--
-- FOR THE TEAM TO LOOK AT, NOTHING ELSE. One receipt does not say whose account paid, so no rule that turns down, holds or
-- approves may read this table (app_private.betting_finds does not). The borrower is not told.
--
-- DEPLOY ORDER: this file first, then kyc-cross-check and loan-request-telegram-notification. Alone it changes nothing.
-- ROLLBACK: deploy the two functions without receiptBets.ts, then drop the table.

create table if not exists public.receipt_bets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  -- Fingerprints of the files in the send: the same photo sent again is not posted again.
  hashes text[] not null default '{}',
  -- _shared/betFind.ts BetFind; its "paths" are in the private bucket income-docs. "counts" is always false.
  bet_find jsonb not null,
  created_at timestamptz not null default now(),
  -- When the team got the post. Empty = it reached nobody, so the next read of the same photo posts it.
  told_at timestamptz
);
comment on table public.receipt_bets is
  'Betting on Messenger photos that were not proof of income (receiptBets.ts). For the team to look at: no rule that decides may read it.';
create index if not exists receipt_bets_user on public.receipt_bets (user_id, created_at desc);

alter table public.receipt_bets enable row level security;
revoke all on table public.receipt_bets from anon, authenticated;
grant select on table public.receipt_bets to authenticated;
drop policy if exists "admins read receipt bets" on public.receipt_bets;
create policy "admins read receipt bets" on public.receipt_bets
  for select to authenticated
  using (app_private.is_moodeng_admin());

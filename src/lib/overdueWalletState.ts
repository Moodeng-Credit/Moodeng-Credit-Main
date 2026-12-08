// What an overdue borrower's Moodeng wallet says about their next step, for the status card on
// /account-restricted. Pure: the page reads the balance (the same wallet /repay pays from) and
// this decides which of the four states to show.

export type OverdueWalletState =
   | { kind: 'unknown' } // balance not read (yet): show no number, never a guess
   | { kind: 'empty' } // under $0.01, same cut-off as /repay's "No USDC yet"
   | { kind: 'partial'; have: number; toGo: number; progress: number } // have + toGo = what is owed
   | { kind: 'enough'; have: number };

const cents = (value: number) => Math.round(value * 100) / 100;

export function decideOverdueWalletState(overdueAmount: number, usdcBalance: number | null | undefined): OverdueWalletState {
   if (typeof usdcBalance !== 'number' || !Number.isFinite(usdcBalance) || usdcBalance < 0) return { kind: 'unknown' };
   if (usdcBalance < 0.01) return { kind: 'empty' };

   // Same rounding as /repay's shortfall, so both screens agree on "enough".
   const toGo = Math.max(0, cents(overdueAmount - usdcBalance));
   // Never show more than they have: $19.999 is "$19.99", not "$20.00".
   if (toGo <= 0) return { kind: 'enough', have: Math.floor(usdcBalance * 100 + 1e-6) / 100 };

   const have = cents(overdueAmount - toGo);
   return { kind: 'partial', have, toGo, progress: Math.min(0.99, Math.max(0, have / overdueAmount)) };
}

/** Preview hosts only: `?mockOverdue=17&mockBalance=8` fakes an overdue loan and the wallet's USDC. */
export function parseOverdueMock(search: string, isPreviewHost: boolean): { overdueAmount: number; usdcBalance: number | null } | null {
   if (!isPreviewHost) return null;
   const params = new URLSearchParams(search);
   const overdueText = params.get('mockOverdue');
   const overdueAmount = overdueText === null || overdueText.trim() === '' ? NaN : Number(overdueText);
   if (!Number.isFinite(overdueAmount) || overdueAmount <= 0) return null;
   const balanceText = params.get('mockBalance');
   const balance = balanceText === null || balanceText.trim() === '' ? NaN : Number(balanceText);
   // No (or a broken) mockBalance = the "balance not loaded" state.
   return { overdueAmount, usdcBalance: Number.isFinite(balance) && balance >= 0 ? balance : null };
}

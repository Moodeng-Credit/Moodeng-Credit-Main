import type { PaymentStatus } from '@base-org/account';

/**
 * Base Pay's `pay()` returns only after the popup is approved, then we poll for on-chain
 * confirmation. If that poll times out (approved but not yet confirmed in our window) or the tab
 * is closed mid-poll, the money has moved but the DB write that marks the loan Lent/Paid never
 * happened — a stuck loan (see [[funding-desync-recovery]], [[base-pay-migration]]).
 *
 * This is the client-side safety net: the moment a Base Pay payment is approved we persist just
 * enough to finish the DB write later, and a reconciler replays it on the next load. A backend
 * cron is the follow-up for the "tab closed and never reopened" case.
 *
 * Wagmi (`method: 'wallet'`) payments park here too: once the tx hash exists the money is in
 * flight, so a DB confirm that then fails (network drop, expired session, server hiccup) must be
 * retried rather than stranding a funded/repaid loan that still reads Requested/Unpaid.
 */

const STORAGE_KEY = 'moodeng.pendingBasePayments.v1';
export const PENDING_PAYMENTS_STORAGE_KEY = STORAGE_KEY;

// Don't reconcile an entry until it's older than this: a just-submitted payment is still being
// polled by the live payUsdc call, and we must not race it into a double DB write.
const MIN_RECONCILE_AGE_MS = 2 * 60 * 1000;
// Give up (drop the entry) after this — a payment that never confirms in a day won't now.
const MAX_ENTRY_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The DB completion a confirmed payment still owes. `id` is the payment id (userOp hash, or the
 * tx hash on the wagmi path), stored as the loan `hash`. Kept as a distinct input type (without
 * `createdAt`) so the discriminated union survives — `Omit` over a union collapses the
 * per-variant fields.
 *
 * `method` says how the money was sent. `'base'` (the default, so pre-existing stored entries
 * keep working) entries are polled via Base Pay's payment status before completion; `'wallet'`
 * (wagmi) entries have no Base Pay status to poll, so completion is attempted directly — the
 * confirm-loan-payment Edge Function verifies the on-chain transfer itself and rejects until it
 * has settled.
 */
export type PendingBasePaymentInput = (
   | { kind: 'fund'; id: string; loanId: string; userId: string }
   | { kind: 'repay'; id: string; loanId: string; repaidAmount: number; repaymentStatus: string; userId?: string }
   | { kind: 'interest'; id: string; loanId: string; userId?: string }
   | { kind: 'withdraw'; id: string; userId: string; amount: number; exchange: string; address: string }
) & { method?: 'base' | 'wallet' };

// failedSince: when Base Pay first reported `failed`. It can briefly say that for a payment that then
// settles, so the entry is only dropped once it has stayed failed for FAILED_CONFIRM_MS.
// held: the server has the payment and the team releases it by hand. It is asked about again only once an hour
// (heldCheckedAt), to learn that the team recorded it, and the entry (and
// its hash) stays until it expires, so hasPendingPaymentForLoan still stops a second payment.
export type PendingBasePayment = PendingBasePaymentInput & { createdAt: number; failedSince?: number; held?: boolean; heldCheckedAt?: number };

const FAILED_CONFIRM_MS = 10 * 60 * 1000;
// After this, a Base entry the status endpoints can't confirm is handed to the server to verify.
const SERVER_VERIFY_AGE_MS = 20 * 60 * 1000;

/** True while a payment for this loan is approved but not yet recorded: don't let them pay again. */
export function hasPendingPaymentForLoan(loanId: string | null | undefined): boolean {
   if (!loanId) return false;
   return listPendingBasePayments().some((entry) => 'loanId' in entry && entry.loanId === loanId);
}

function markFailedSince(id: string, at: number) {
   writeAll(listPendingBasePayments().map((entry) => (entry.id === id ? { ...entry, failedSince: entry.failedSince ?? at } : entry)));
}

// The team records a held payment by hand, often within the hour. Asking again that seldom is enough to notice it,
// so the person is not told "don't pay again" for a whole day after it was recorded.
const HELD_RECHECK_MS = 60 * 60 * 1000;

/** Keep a payment the team will check. It is asked about again an hour after `at`, not on every pass. */
export function markPendingBasePaymentHeld(id: string, at: number = Date.now()) {
   writeAll(listPendingBasePayments().map((entry) => (entry.id === id ? { ...entry, held: true, heldCheckedAt: at } : entry)));
}

const isBrowser = () => typeof window !== 'undefined' && !!window.localStorage;

export function listPendingBasePayments(): PendingBasePayment[] {
   if (!isBrowser()) return [];
   try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as PendingBasePayment[]) : [];
   } catch {
      return [];
   }
}

function writeAll(entries: PendingBasePayment[]) {
   if (!isBrowser()) return;
   try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
   } catch {
      // storage full / disabled — reconciliation just degrades to "not persisted"; the live
      // poll is still the primary path.
   }
}

/** Persist a just-approved Base Pay payment so its DB write can be recovered. Idempotent on `id`. */
export function registerPendingBasePayment(entry: PendingBasePaymentInput) {
   const existing = listPendingBasePayments().filter((e) => e.id !== entry.id);
   writeAll([...existing, { ...entry, createdAt: Date.now() }]);
}

/** Remove an entry once its payment has settled (confirmed + written, or failed). */
const PERMANENT_REFUSALS = [
   /already been used/i,
   /contact support for a refund/i,
   /not awaiting repayment/i,
   /not sent to the expected wallet/i,
   /less than required/i,
   /predates the loan/i,
   /invalid transaction hash/i,
   /cannot fund your own/i,
   /only the (borrower|lender) can/i,
   /interest has already been returned/i,
   /no interest to return/i,
   /transaction failed on-chain/i
];

/** The message of a caught payment error. */
export function paymentErrorMessage(error: unknown): string {
   // .unwrap() rejects with a plain serialized object ({ message }), not an Error instance.
   if (error instanceof Error) return error.message;
   if (typeof error === 'string') return error;
   return error && typeof error === 'object' && 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
}

/** True when the payment arrived and waits for the team (confirm-loan-payment `held`): not a failure, and not paid yet. */
export function isPaymentHeld(error: unknown): boolean {
   return (error as { name?: string } | null)?.name === 'PaymentHeldError' || paymentErrorMessage(error) === 'Sent. Our team will check it.';
}

/** True for confirm-loan-payment refusals that will never succeed on retry. */
export function isPermanentPaymentRefusal(error: unknown): boolean {
   const message = paymentErrorMessage(error);
   return PERMANENT_REFUSALS.some((pattern) => pattern.test(message));
}

export function clearPendingBasePayment(id: string) {
   writeAll(listPendingBasePayments().filter((e) => e.id !== id));
}

/** Dispatches for the completions the reconciler can replay, one per payment kind. */
export interface ReconcileHandlers {
   completeFund: (args: { loanId: string; userId: string; wallet?: string; hash: string; method: 'base' | 'wallet' }) => Promise<void>;
   completeRepay: (args: {
      loanId: string;
      repaidAmount: number;
      repaymentStatus: string;
      hash: string;
      method: 'base' | 'wallet';
   }) => Promise<void>;
   completeInterest: (args: { loanId: string; hash: string; method: 'base' | 'wallet' }) => Promise<void>;
   completeWithdraw: (args: { userId: string; amount: number; exchange: string; address: string; hash: string }) => Promise<void>;
   /** The server holds this payment for the team: called once, with its message. */
   onHeld?: (message: string) => void;
}

/**
 * Re-check every persisted payment and finish the ones that have confirmed. Skips entries younger
 * than {@link MIN_RECONCILE_AGE_MS} (still owned by a live poll), completes `completed` ones, and
 * drops `failed`/`not_found` and stale entries. Errors on one entry never block the others.
 */
export async function reconcilePendingBasePayments(
   handlers: ReconcileHandlers,
   now: number = Date.now(),
   // Entries are stored per device: only finish the signed-in user's own payments (the server records
   // the caller as the lender/borrower, so someone else logged in on this device would be wrong).
   currentUserId?: string | null
): Promise<void> {
   for (const entry of listPendingBasePayments()) {
      const age = now - entry.createdAt;
      if (age < MIN_RECONCILE_AGE_MS) continue;
      const owner = 'userId' in entry ? entry.userId : undefined;
      if (owner && currentUserId !== undefined && owner !== currentUserId) continue;

      if (age > MAX_ENTRY_AGE_MS) {
         clearPendingBasePayment(entry.id);
         continue;
      }
      if (entry.held && now - (entry.heldCheckedAt ?? 0) < HELD_RECHECK_MS) continue;

      const method = entry.method ?? 'base';
      let payerWallet: string | undefined;

      // Only Base Pay payments have a status to poll. A wagmi tx hash isn't a Base Pay id, so
      // wallet entries go straight to completion — confirm-loan-payment verifies the transfer
      // on-chain itself, keeps returning retry-later until it settles, and the entry expires at
      // MAX_ENTRY_AGE_MS if the tx never lands.
      if (method === 'base') {
         let status: PaymentStatus | null;
         try {
            // Loaded only here: this file runs for every visitor, and the payment SDK is ~325 KB that only
            // someone with an unfinished payment needs. If it won't load, the catch below handles it.
            const { getBasePaymentStatus } = await import('@/lib/basePay');
            status = await getBasePaymentStatus(entry.id);
         } catch {
            // No status endpoint answered. Past the bundlers' short memory, let the server verify it
            // instead (it also searches the recipient's USDC history); it says retry-later if unsettled.
            if (age >= SERVER_VERIFY_AGE_MS) status = null;
            else continue;
         }

         if (status && status.status === 'failed') {
            // Base Pay can briefly report `failed` for a payment that then settles: only drop the
            // entry once it has stayed failed for a while (the money never moved, nothing to write).
            if (!entry.failedSince) {
               markFailedSince(entry.id, now);
            } else if (now - entry.failedSince >= FAILED_CONFIRM_MS) {
               clearPendingBasePayment(entry.id);
            }
            continue;
         }
         if (status && status.status !== 'completed') {
            // pending / not_found. Bundlers forget a userOp after ~30 minutes, so an older one that
            // still reads not_found goes to the server, which can find it in the recipient's history.
            if (age < SERVER_VERIFY_AGE_MS) continue;
         }
         if (status?.status === 'completed') payerWallet = status.sender;
      }

      try {
         if (entry.kind === 'fund') {
            await handlers.completeFund({ loanId: entry.loanId, userId: entry.userId, wallet: payerWallet, hash: entry.id, method });
         } else if (entry.kind === 'repay') {
            await handlers.completeRepay({
               loanId: entry.loanId,
               repaidAmount: entry.repaidAmount,
               repaymentStatus: entry.repaymentStatus,
               hash: entry.id,
               method
            });
         } else if (entry.kind === 'interest') {
            await handlers.completeInterest({ loanId: entry.loanId, hash: entry.id, method });
         } else {
            await handlers.completeWithdraw({
               userId: entry.userId,
               amount: entry.amount,
               exchange: entry.exchange,
               address: entry.address,
               hash: entry.id
            });
         }
         clearPendingBasePayment(entry.id);
      } catch (error) {
         if (isPaymentHeld(error)) {
            markPendingBasePaymentHeld(entry.id, now);
            // Said once: the hourly look that finds it still held is silent.
            if (!entry.held) handlers.onHeld?.(paymentErrorMessage(error));
            continue;
         }
         // A refusal that retrying can't fix (already recorded, sent to the wrong wallet, the loan was
         // funded by someone else and the team was alerted…): stop retrying it. Anything else (network,
         // a temporary server error) keeps the entry for the next pass.
         if (isPermanentPaymentRefusal(error)) clearPendingBasePayment(entry.id);
      }
   }
}

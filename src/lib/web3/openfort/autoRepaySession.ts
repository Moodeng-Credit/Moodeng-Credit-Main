/**
 * Moodeng's auto-pay key can be registered on a wallet only ONCE: asking again for the borrower's next loan fails
 * with "SessionKey already registered". The first registration still works for later loans (it is for the vault,
 * not for one loan), so look at it first and only renew it when it runs out.
 */
const DAY_MS = 86_400_000;

export type RegisteredSession = { validUntil: Date; callsLeft: number };

/** What the wallet's `sessionKeys(key)` says. null = never registered, or revoked. */
export const readRegisteredSession = (row: readonly [number, number, number, ...unknown[]] | null): RegisteredSession | null =>
   row && Number(row[1]) > 0 ? { validUntil: new Date(Number(row[1]) * 1000), callsLeft: Number(row[2]) } : null;

/**
 * 'reuse' = good for this loan as it is, 'renew' = revoke it and register again, 'register' = nothing there.
 * `validUntil` / `callLimit` are what a new registration would ask for (due day + 45 days, payments + 3). A key is
 * only renewed when it can't do this loan: it ends before due day + 3 days or within 7 days, or has fewer calls
 * left than payments. The server asks for setup again by the same rule (auto_repay_pending_grants,
 * migration 20261222040000), and warns the team about such keys every morning.
 */
export const autoRepaySessionPlan = (
   session: RegisteredSession | null,
   ask: { validUntil: Date; callLimit: number },
   now: number = Date.now()
): 'reuse' | 'renew' | 'register' => {
   if (!session) return 'register';
   const needUntil = Math.max(ask.validUntil.getTime() - 42 * DAY_MS, now + 7 * DAY_MS);
   return session.validUntil.getTime() >= needUntil && session.callsLeft >= Math.max(1, ask.callLimit - 3) ? 'reuse' : 'renew';
};

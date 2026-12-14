import { useSyncExternalStore } from 'react';

import { getCardSwitches, subscribeCardSwitches } from '@/lib/cardSwitches';

/**
 * "Do not say how much the limit will grow" (owner, 2026-12-14). telegram_bot_settings `raise_amount_hidden`
 * off | test | on (+ raise_amount_hidden_test_user_ids), answered by public.card_switches() for the signed-in
 * person (20261215110000_raise_amount_hidden.sql).
 *
 * On = before a repayment the app says WHEN paying grows the limit, never by how many dollars: the dashboard's
 * next-loan card, the Pandesal goal line, the Repay screen's card and chips, and the fast-repay notice.
 * Not touched: what a repayment already earned (the paid screen, the claim card, "your limit is now"), the limit
 * spin wheel's slices, the every-3rd streak, games and the bakery. Off = every screen exactly as before.
 * Presentation only: no rule and no amount is changed, and the server still sends the numbers.
 * Read at call time (not at import), so tests can stub it.
 */
export const isRaiseAmountHidden = (): boolean => getCardSwitches().raiseAmountHidden;

/** isRaiseAmountHidden for a component: re-renders when the switch's answer arrives. Call it before any early return. */
export const useRaiseAmountHidden = (): boolean => useSyncExternalStore(subscribeCardSwitches, isRaiseAmountHidden, isRaiseAmountHidden);

import { useSyncExternalStore } from 'react';

import { getCardSwitches, subscribeCardSwitches } from '@/lib/cardSwitches';

/**
 * "Do not say how much the limit will grow" (owner, 2026-12-14). telegram_bot_settings `raise_amount_hidden`
 * off | test | on (+ raise_amount_hidden_test_user_ids), answered by public.card_switches() for the signed-in
 * person (20261215110000_raise_amount_hidden.sql).
 *
 * On (also while the answer is loading, and on any error) = before a repayment the app says WHEN paying grows the
 * limit, never by how many dollars (George, 2026-12-17: "Yes, hide those"): the dashboard's header and next-loan
 * card, the month bar, the Pandesal goal line, the Repay screen's card and chips, the fast-repay notice, the paid
 * screen's every-3rd streak and the profile's locked levels.
 * A raise already earned is hidden until Claim by its own rule (src/lib/limitGrowth.ts hideWaitingRaise). Not
 * touched: the spin wheel, games and the bakery. Off (a literal false from the server) = the amounts as before.
 * Presentation only: no rule and no amount is changed, and the server still sends the numbers.
 * Read at call time (not at import), so tests can stub it.
 */
export const isRaiseAmountHidden = (): boolean => getCardSwitches().raiseAmountHidden;

/** isRaiseAmountHidden for a component: re-renders when the switch's answer arrives. Call it before any early return. */
export const useRaiseAmountHidden = (): boolean => useSyncExternalStore(subscribeCardSwitches, isRaiseAmountHidden, isRaiseAmountHidden);

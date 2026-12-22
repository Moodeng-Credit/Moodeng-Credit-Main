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
 * Since 2026-12-22 (owner: not how much, nor how high it can go, until they have repaid AND tapped Claim or finished
 * their spin) also: the spin wheels (a star on the winning slices, no path to their top; the slice it lands on and
 * the result show the amount), the bakery ("A small limit boost", no month budget, no "of $35"), the daily wheel, the
 * early-repay card, the games' wins that still wait (Shark Chomp, the golden cap, the weekly lucky try), the claim
 * card's top and the "grew to $N" rows of their own history. Once it has landed or been claimed, the new limit shows.
 * A raise already earned is also hidden until Claim by its own rule (src/lib/limitGrowth.ts hideWaitingRaise).
 * Off (a literal false from the server) = the amounts as before.
 * Presentation only: no rule and no amount is changed, and the server still sends the numbers.
 * Read at call time (not at import), so tests can stub it.
 */
export const isRaiseAmountHidden = (): boolean => getCardSwitches().raiseAmountHidden;

/** isRaiseAmountHidden for a component: re-renders when the switch's answer arrives. Call it before any early return. */
export const useRaiseAmountHidden = (): boolean => useSyncExternalStore(subscribeCardSwitches, isRaiseAmountHidden, isRaiseAmountHidden);

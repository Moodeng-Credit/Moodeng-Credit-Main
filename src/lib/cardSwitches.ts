/**
 * Runtime card switches (supabase/migrations/20261201233000_card_switches.sql): telegram_bot_settings
 * `cards_v2` and `which_loan_card`, each off | test | on with a `<key>_test_user_ids` list. The server answers
 * public.card_switches() for the signed-in person; App.tsx asks once per user (useCardSwitchesLoader) and puts the
 * answer here. Everything else reads it synchronously (isCardsV2Enabled / isWhichLoanCardEnabled) and re-renders
 * through useSyncExternalStore when it lands.
 *
 * `raise_amount_hidden` (20261215110000_raise_amount_hidden.sql) rides the same answer, the other way round: the
 * dollars a repayment will add to the limit are hidden unless the server says a literal false
 * (src/lib/raiseAmountHidden.ts). So they never flash while the answer is on its way, or show after an error.
 *
 * Default (and on any error, signed out, or another person signing in): the cards off, the amounts hidden.
 * No Supabase import here, so the flag readers stay cheap to import (and to test).
 */

export interface CardSwitches {
   cardsV2: boolean;
   whichLoanCard: boolean;
   raiseAmountHidden: boolean;
}

/** Nothing answered (yet): no new cards, and no amounts. */
export const CARD_SWITCHES_OFF: CardSwitches = Object.freeze({ cardsV2: false, whichLoanCard: false, raiseAmountHidden: true });

const isDefault = (value: CardSwitches): boolean => !value.cardsV2 && !value.whichLoanCard && value.raiseAmountHidden;

/** The server's {cards_v2, which_loan_card}: anything but a literal true is off. raise_amount_hidden: only a literal false shows the amounts. */
export function parseCardSwitches(raw: unknown): CardSwitches {
   if (!raw || typeof raw !== 'object') return CARD_SWITCHES_OFF;
   const value = raw as { cards_v2?: unknown; which_loan_card?: unknown; raise_amount_hidden?: unknown };
   const next = {
      cardsV2: value.cards_v2 === true,
      whichLoanCard: value.which_loan_card === true,
      raiseAmountHidden: value.raise_amount_hidden !== false
   };
   return isDefault(next) ? CARD_SWITCHES_OFF : next;
}

let current: CardSwitches = CARD_SWITCHES_OFF;
const listeners = new Set<() => void>();

export const getCardSwitches = (): CardSwitches => current;

export function setCardSwitches(next: CardSwitches): void {
   if (
      next.cardsV2 === current.cardsV2 &&
      next.whichLoanCard === current.whichLoanCard &&
      next.raiseAmountHidden === current.raiseAmountHidden
   ) {
      return;
   }
   current = isDefault(next) ? CARD_SWITCHES_OFF : { ...next };
   for (const listener of [...listeners]) listener();
}

export function subscribeCardSwitches(listener: () => void): () => void {
   listeners.add(listener);
   return () => {
      listeners.delete(listener);
   };
}

// The last answer per person, so the next visit starts on the right cards (no swap mid-load). Per-device
// convenience only: the server's answer always wins once it lands. Storage can be missing or throw.
const CACHE_PREFIX = 'moodeng.cardSwitches.';

export function readCachedCardSwitches(userId: string): CardSwitches {
   try {
      const raw = window.localStorage.getItem(CACHE_PREFIX + userId);
      return raw ? parseCardSwitches(JSON.parse(raw)) : CARD_SWITCHES_OFF;
   } catch {
      return CARD_SWITCHES_OFF;
   }
}

export function writeCachedCardSwitches(userId: string, value: CardSwitches): void {
   try {
      if (!isDefault(value)) {
         window.localStorage.setItem(
            CACHE_PREFIX + userId,
            JSON.stringify({
               cards_v2: value.cardsV2,
               which_loan_card: value.whichLoanCard,
               raise_amount_hidden: value.raiseAmountHidden
            })
         );
      } else {
         window.localStorage.removeItem(CACHE_PREFIX + userId);
      }
   } catch {
      // ignore: the server's answer is still used for this visit
   }
}

import { useSyncExternalStore } from 'react';

import type { LimitCeiling } from '@/hooks/useLimitCeiling';

import { growthRuleFor, MAX_CREDIT_LIMIT } from '@/config/creditTiers';
import { getCardSwitches, subscribeCardSwitches } from '@/lib/cardSwitches';
import { capUsableLimit, isPaceCapping } from '@/lib/pace';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

// "Which loan do you want?" (spec 2026-11-29 section 6b; design scratchpad cards3 E1–E3). A borrower who
// has repaid at least one loan opens the request form on two choices before the amount:
//   - "Grow my limit": borrow the full $X (the amount is set to it). Pay it back and it grows / and spin.
//   - "A smaller loan": borrow less than $X (the amount field opens, capped below it). Limit stays.
// $X = the USABLE limit (the stored limit, capped by the pace engine's my_pace limit: capUsableLimit) minus
// credit in use. The first option only promises growth when the server would really grow it: a full-limit
// loan ("asked for at least the limit they had when they asked", apply_loan_progression), below their top,
// and their own rule known. Otherwise it reads "My full limit" with no promise: at their top, paced (the
// pace engine applies: never promise growth), something already in use (the rest is not a full-limit
// loan), the ceiling not known yet, or nothing left of this month's growth. "Pay it back and spin" is only
// for the first spin ladder (before the switch, creditTiers LADDER5_FROM): on their rule since the switch a
// spin is what an EARLY repayment gets and it usually adds nothing, so it is never the promise; the promise
// is the growth of a loan held and paid on time. Borrowers only ever see their own rule; nothing here says
// that anyone else's differs.
//
// Behind a runtime switch, default OFF: telegram_bot_settings `which_loan_card` off | test | on
// (+ which_loan_card_test_user_ids), read once per signed-in person (src/lib/cardSwitches.ts).
// VITE_WHICH_LOAN_CARD_ENABLED=true at build time still forces it on for everyone. Off = no card, no extra
// request, the form exactly as before.

/** Read at call time (not at import), so tests can stub it. */
export const isWhichLoanCardEnabled = (): boolean =>
   import.meta.env.VITE_WHICH_LOAN_CARD_ENABLED === 'true' || getCardSwitches().whichLoanCard;

/** isWhichLoanCardEnabled for a component: re-renders when the switch's answer arrives. */
export const useWhichLoanCardEnabled = (): boolean =>
   useSyncExternalStore(subscribeCardSwitches, isWhichLoanCardEnabled, isWhichLoanCardEnabled);

export type WhichLoanFull = 'grow' | 'spin' | 'top';
export type WhichLoanModel = { amount: number; full: WhichLoanFull };
export type WhichLoanChoice = 'full' | 'small';

export type WhichLoanInput = {
   enabled: boolean;
   /** True = at least one loan repaid (not refunded). False or null (not known yet) = no card. */
   hasRepaidLoan: boolean | null;
   /** getEffectiveCreditLimit: the limit saved on the account. */
   storedLimit: number;
   /** public.my_pace's limit (null = no answer). */
   paceLimit: number | null;
   /** my_pace offered a quest (only at pace level 1 or more). */
   paceQuest: boolean;
   /** A fresh my_pace answer came back (usePace().known). */
   paceKnown: boolean;
   /** Open requests + funded loans not repaid (the same sum the request board uses). */
   creditInUse: number;
   /** public.my_limit_ceiling (useLimitCeilingState). */
   ceiling: LimitCeiling | null;
   ceilingKnown: boolean;
   /** Any reason the card must not show (Indonesia, guest tour, a resumed draft, the quest's ?amount=). */
   skip?: boolean;
   now?: number;
};

/** Below this there is no "smaller" loan to choose. */
const MIN_CHOICE_AMOUNT = 2;

const roundCents = (value: number) => Math.floor(value * 100 + 1e-6) / 100;

export function whichLoanModel(input: WhichLoanInput): WhichLoanModel | null {
   if (!input.enabled || input.skip || input.hasRepaidLoan !== true) return null;
   const stored = Number(input.storedLimit);
   if (!(stored > 0)) return null;
   const inUse = Math.max(Number(input.creditInUse) || 0, 0);
   const usable = capUsableLimit(stored, input.paceLimit);
   const amount = roundCents(Math.max(usable - inUse, 0));
   if (amount < MIN_CHOICE_AMOUNT) return null;

   const paced = !input.paceKnown || input.paceQuest || isPaceCapping(stored, input.paceLimit);
   const ceiling = input.ceiling;
   const top = ceiling ? Math.min(ceiling.ceiling, MAX_CREDIT_LIMIT) : MAX_CREDIT_LIMIT;
   const noPromise = paced || inUse > 0 || !input.ceilingKnown || !ceiling || stored >= top;
   if (noPromise) return { amount, full: 'top' };

   const rule = growthRuleFor({ mode: ceiling.mode, oldRule: ceiling.prior }, null, input.now ?? Date.now());
   if (rule === 'budget') {
      // Nothing left of this month's growth (or not known) = this repayment can add nothing: no promise.
      return ceiling.budgetLeft != null && ceiling.budgetLeft >= 1 ? { amount, full: 'grow' } : { amount, full: 'top' };
   }
   if (rule === 'old_spin') return { amount, full: 'spin' };
   return { amount, full: 'grow' };
}

/** While a card is waiting for a choice, the form fields are not shown. */
type HasAmount = { amount: number };

export const isWhichLoanPending = (card: HasAmount | null | undefined, choice: WhichLoanChoice | null): boolean =>
   card != null && choice === null;

/** "A smaller loan": the amount must stay strictly below $X. Null = no extra cap (the form as before). */
export const smallLoanCap = (card: HasAmount | null | undefined, choice: WhichLoanChoice | null): number | null =>
   card != null && choice === 'small' ? card.amount : null;

/** True when a typed amount breaks the "smaller loan" cap. */
export const isAboveSmallCap = (amount: number, cap: number | null): boolean => cap != null && Number.isFinite(amount) && amount >= cap;

/** What choosing does to the amount field: the full $X, or empty for them to type less. */
export const amountForChoice = (card: HasAmount, choice: WhichLoanChoice): string => (choice === 'full' ? String(card.amount) : '');

// ── words ────────────────────────────────────────────────────────────────────────────────────────────────
// From the design's strings.json (EN + Filipino). Filipino NEEDS A NATIVE SPEAKER CHECK (spec section 7).
// Never "wallet", "loan shark", "limited", "level".
export type WhichLoanLanguage = 'en' | 'fil';

const money = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

export const WHICH_LOAN_COPY = {
   en: {
      title: 'Which loan do you want?',
      growTag: 'Credit-building',
      growTitle: 'Grow my limit',
      grow: (x: string) => `Borrow your full ${x}. Pay it back and it grows.`,
      spin: (x: string) => `Borrow your full ${x}. Pay it back and spin.`,
      topTitle: 'My full limit',
      top: (x: string) => `Borrow your full ${x}.`,
      smallTag: 'Trust-building',
      smallTitle: 'A smaller loan',
      small: (x: string) => `Borrow less than ${x}. Your limit stays the same.`,
      lessThan: (x: string) => `Less than ${x}`,
      slide: 'Slide to choose',
      tapAgain: 'Tap again to choose',
      chosen: 'Chosen',
      back: 'Back'
   },
   fil: {
      title: 'Aling loan ang gusto mo?',
      growTag: 'Pampalaki ng credit',
      growTitle: 'Palakihin ang limit ko',
      grow: (x: string) => `Hiramin ang buong ${x} mo. Bayaran at lalaki ito.`,
      spin: (x: string) => `Hiramin ang buong ${x} mo. Bayaran at mag-spin.`,
      topTitle: 'Buong limit ko',
      top: (x: string) => `Hiramin ang buong ${x} mo.`,
      smallTag: 'Pampatibay ng tiwala',
      smallTitle: 'Mas maliit na loan',
      small: (x: string) => `Humiram ng mas mababa sa ${x}. Hindi magbabago ang limit mo.`,
      lessThan: (x: string) => `Mas mababa sa ${x}`,
      slide: 'I-slide para pumili',
      tapAgain: 'I-tap ulit para pumili',
      chosen: 'Napili',
      back: 'Bumalik'
   }
} as const;

export type WhichLoanOptionView = { choice: WhichLoanChoice; tag: string | null; title: string; body: string; main: boolean };
export type WhichLoanView = {
   amount: number;
   title: string;
   options: [WhichLoanOptionView, WhichLoanOptionView];
   slide: string;
   tapAgain: string;
   chosen: string;
   back: string;
   lessThan: string;
};

/**
 * The card's words for this borrower. The "Credit-building" tag is itself a growth promise, so it is only
 * on the first option when it promises growth (not in the "My full limit" wording; the E3 design kept it).
 */
export function whichLoanView(model: WhichLoanModel, language: WhichLoanLanguage): WhichLoanView {
   const t = WHICH_LOAN_COPY[language === 'fil' ? 'fil' : 'en'];
   const x = money(model.amount);
   const first: WhichLoanOptionView =
      model.full === 'top'
         ? { choice: 'full', tag: null, title: t.topTitle, body: t.top(x), main: true }
         : { choice: 'full', tag: t.growTag, title: t.growTitle, body: model.full === 'spin' ? t.spin(x) : t.grow(x), main: true };
   return {
      amount: model.amount,
      title: t.title,
      options: [first, { choice: 'small', tag: t.smallTag, title: t.smallTitle, body: t.small(x), main: false }],
      slide: t.slide,
      tapAgain: t.tapAgain,
      chosen: t.chosen,
      back: t.back,
      lessThan: t.lessThan(x)
   };
}

// ── data ─────────────────────────────────────────────────────────────────────────────────────────────────
export const HAS_REPAID_LOAN_QUERY_KEY = ['my-has-repaid-loan'] as const;

/** At least one of their own loans repaid and not refunded. Null when it can't be read (no card then). */
export async function fetchHasRepaidLoan(): Promise<boolean | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const client = getSupabaseBrowserClient();
      const uid = (await client.auth.getSession()).data.session?.user.id;
      if (!uid) return null;
      const { data, error } = await client
         .from('loans')
         .select('id')
         .eq('borrower_user_id', uid)
         .eq('repayment_status', 'Paid')
         .is('refunded_at', null)
         .limit(1);
      if (error || !Array.isArray(data)) return null;
      return data.length > 0;
   } catch {
      return null;
   }
}

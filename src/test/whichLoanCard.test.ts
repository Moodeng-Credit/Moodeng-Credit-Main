import { afterEach, describe, expect, it, vi } from 'vitest';

import { LADDER5_FROM } from '@/config/creditTiers';
import type { LimitCeiling } from '@/hooks/useLimitCeiling';
import {
   amountForChoice,
   isAboveSmallCap,
   isWhichLoanCardEnabled,
   isWhichLoanPending,
   smallLoanCap,
   WHICH_LOAN_COPY,
   type WhichLoanInput,
   whichLoanModel,
   whichLoanView
} from '@/lib/whichLoan';

// "Which loan do you want?" (spec 6b). Made-up numbers, no real people.

const AFTER_SWITCH = LADDER5_FROM + 10 * 86_400_000;

const stepCeiling: LimitCeiling = {
   ceiling: 60,
   source: 'sign_up',
   proofUntil: null,
   answered: true,
   mode: 'step',
   budget: null,
   budgetLeft: null,
   step: null,
   prizes: [],
   earlyDays: null,
   notches: null,
   notchesFor: null,
   prior: 'step',
   hasProof: false,
   incomeAsk: false
};
// On the rule since the switch: step $5, at most $5 in 30 days, $3 of it left.
const budgetCeiling: LimitCeiling = {
   ...stepCeiling,
   ceiling: 35,
   mode: 'budget',
   budget: 5,
   budgetLeft: 3,
   step: 5,
   prizes: [1, 2],
   earlyDays: 7,
   notches: 0,
   notchesFor: 5,
   prior: 'step'
};

const base: WhichLoanInput = {
   enabled: true,
   hasRepaidLoan: true,
   storedLimit: 25,
   paceLimit: 25,
   paceQuest: false,
   paceKnown: true,
   creditInUse: 0,
   ceiling: stepCeiling,
   ceilingKnown: true,
   now: AFTER_SWITCH
};
const model = (over: Partial<WhichLoanInput> = {}) => whichLoanModel({ ...base, ...over });

describe('who sees the card', () => {
   it('a borrower with a repaid loan, below their top, nothing in use: "Grow my limit" for the full limit', () => {
      expect(model()).toEqual({ amount: 25, full: 'grow' });
   });
   it('a first-time borrower (no repaid loan) sees no card; not known yet = no card either', () => {
      expect(model({ hasRepaidLoan: false })).toBeNull();
      expect(model({ hasRepaidLoan: null })).toBeNull();
   });
   it('flag off: no card, whatever else is true', () => {
      expect(model({ enabled: false })).toBeNull();
   });
   it('skipped (Indonesia, a resumed draft, the quest "Request $X" link): no card', () => {
      expect(model({ skip: true })).toBeNull();
   });
   it('nothing (or almost nothing) free to borrow: no card', () => {
      expect(model({ creditInUse: 25 })).toBeNull();
      expect(model({ creditInUse: 24 })).toBeNull();
      expect(model({ storedLimit: 0, paceLimit: null })).toBeNull();
   });
});

describe('$X and the first option', () => {
   it('at their top: "My full limit", no growth promise', () => {
      expect(model({ storedLimit: 60, paceLimit: 60 })).toEqual({ amount: 60, full: 'top' });
      // Never above the highest limit anyone can hold, whatever the ceiling says.
      expect(model({ storedLimit: 135, paceLimit: null, ceiling: { ...stepCeiling, ceiling: 140 } })).toEqual({ amount: 135, full: 'top' });
   });
   it('paced: $X is the paced limit and nothing promises growth', () => {
      // stored $35, paced $25 (spec 6f example)
      expect(model({ storedLimit: 35, paceLimit: 25 })).toEqual({ amount: 25, full: 'top' });
      // paced limit equal to the stored one but a quest is offered (pace level 1+): still no promise
      expect(model({ paceQuest: true })).toEqual({ amount: 25, full: 'top' });
      // no fresh my_pace answer yet: no promise
      expect(model({ paceKnown: false })).toEqual({ amount: 25, full: 'top' });
   });
   it('no pace answer at all (old database) = the stored limit, as the rest of the form', () => {
      expect(model({ paceLimit: null })).toEqual({ amount: 25, full: 'grow' });
   });
   it('credit in use: $X is what is left, and borrowing the rest is not a full-limit loan, so no promise', () => {
      expect(model({ storedLimit: 45, paceLimit: 45, creditInUse: 15 })).toEqual({ amount: 30, full: 'top' });
      expect(model({ storedLimit: 35, paceLimit: 30, creditInUse: 10 })).toEqual({ amount: 20, full: 'top' });
   });
   it('their own rule not known yet (ceiling loading or missing): no promise', () => {
      expect(model({ ceilingKnown: false })).toEqual({ amount: 25, full: 'top' });
      expect(model({ ceiling: null })).toEqual({ amount: 25, full: 'top' });
   });
   // 2026-11-30: was "Pay it back and spin". On the rule since the switch a spin is what an EARLY repayment
   // gets, and it usually adds nothing: the promise is the growth of a loan held and paid on time.
   it('the rule since the switch: "Pay it back and it grows", never "and spin"; the month used up (or unknown) = no promise', () => {
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: budgetCeiling })).toEqual({ amount: 20, full: 'grow' });
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: { ...budgetCeiling, budgetLeft: 1 } })).toEqual({ amount: 20, full: 'grow' });
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: { ...budgetCeiling, budgetLeft: 0 } })).toEqual({ amount: 20, full: 'top' });
      // Less than a whole dollar left adds nothing either.
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: { ...budgetCeiling, budgetLeft: 0.5 } })).toEqual({ amount: 20, full: 'top' });
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: { ...budgetCeiling, budgetLeft: null } })).toEqual({ amount: 20, full: 'top' });
      // The same borrower was on the first spin ladder before: after the switch that changes nothing.
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: { ...budgetCeiling, prior: 'spin' } })).toEqual({ amount: 20, full: 'grow' });
   });
   it('before the switch, a borrower on the first spin ladder also spins', () => {
      const before = Date.parse('2026-12-01T00:00:00+07:00');
      expect(model({ storedLimit: 20, paceLimit: 20, ceiling: { ...stepCeiling, ceiling: 35, prior: 'spin' }, now: before })).toEqual({
         amount: 20,
         full: 'spin'
      });
   });
});

describe('the card words', () => {
   it('grow / spin / at top (EN, from the design strings)', () => {
      const grow = whichLoanView({ amount: 20, full: 'grow' }, 'en');
      expect(grow.title).toBe('Which loan do you want?');
      expect(grow.options[0]).toMatchObject({ title: 'Grow my limit', tag: 'Credit-building', body: 'Borrow your full $20. Pay it back and it grows.' });
      expect(grow.options[1]).toMatchObject({ title: 'A smaller loan', tag: 'Trust-building', body: 'Borrow less than $20. Your limit stays the same.' });
      expect(whichLoanView({ amount: 15, full: 'spin' }, 'en').options[0].body).toBe('Borrow your full $15. Pay it back and spin.');
      const top = whichLoanView({ amount: 35, full: 'top' }, 'en');
      expect(top.options[0]).toMatchObject({ title: 'My full limit', tag: null, body: 'Borrow your full $35.' });
      expect(top.options[1].body).toBe('Borrow less than $35. Your limit stays the same.');
   });
   it('Filipino', () => {
      const grow = whichLoanView({ amount: 20, full: 'grow' }, 'fil');
      expect(grow.title).toBe('Aling loan ang gusto mo?');
      expect(grow.options[0].body).toBe('Hiramin ang buong $20 mo. Bayaran at lalaki ito.');
      expect(grow.options[1].body).toBe('Humiram ng mas mababa sa $20. Hindi magbabago ang limit mo.');
      expect(whichLoanView({ amount: 35, full: 'top' }, 'fil').options[0]).toMatchObject({ title: 'Buong limit ko', body: 'Hiramin ang buong $35 mo.' });
   });
   it('cents are shown as cents', () => {
      expect(whichLoanView({ amount: 12.5, full: 'top' }, 'en').options[0].body).toBe('Borrow your full $12.50.');
   });
   it('the at-top wording never promises growth', () => {
      for (const language of ['en', 'fil'] as const) {
         const first = whichLoanView({ amount: 30, full: 'top' }, language).options[0];
         expect(`${first.title} ${first.body}`.toLowerCase()).not.toMatch(/grow|lalaki|palakihin|spin/);
      }
   });
   it('one main (purple) option per card', () => {
      for (const full of ['grow', 'spin', 'top'] as const) {
         expect(whichLoanView({ amount: 20, full }, 'en').options.filter((o) => o.main)).toHaveLength(1);
      }
   });
   it('no banned words in either language', () => {
      for (const language of ['en', 'fil'] as const) {
         const t = WHICH_LOAN_COPY[language];
         const all = Object.values(t)
            .map((v) => (typeof v === 'function' ? v('$20') : v))
            .join(' ')
            .toLowerCase();
         for (const banned of ['wallet', 'loan shark', 'limited', 'level']) expect(all).not.toContain(banned);
      }
   });
});

describe('what choosing does in the form', () => {
   const card = { amount: 25 };
   it('"Grow my limit" fills in the full $X; "A smaller loan" opens the field empty and capped below $X', () => {
      expect(amountForChoice(card, 'full')).toBe('25');
      expect(amountForChoice(card, 'small')).toBe('');
      expect(smallLoanCap(card, 'small')).toBe(25);
      expect(smallLoanCap(card, 'full')).toBeNull();
      expect(isAboveSmallCap(25, 25)).toBe(true);
      expect(isAboveSmallCap(24.99, 25)).toBe(false);
   });
   it('the fields wait for a choice only when there is a card', () => {
      expect(isWhichLoanPending(card, null)).toBe(true);
      expect(isWhichLoanPending(card, 'full')).toBe(false);
   });
   it('no card (flag off) = nothing pending and no cap: the form is unchanged', () => {
      const off = whichLoanModel({ ...base, enabled: false });
      expect(off).toBeNull();
      expect(isWhichLoanPending(off, null)).toBe(false);
      expect(smallLoanCap(off, null)).toBeNull();
      expect(smallLoanCap(off, 'small')).toBeNull();
      expect(isAboveSmallCap(1000, smallLoanCap(off, null))).toBe(false);
   });
});

describe('the flag', () => {
   afterEach(() => vi.unstubAllEnvs());
   it('is off unless VITE_WHICH_LOAN_CARD_ENABLED is exactly "true"', () => {
      vi.stubEnv('VITE_WHICH_LOAN_CARD_ENABLED', '');
      expect(isWhichLoanCardEnabled()).toBe(false);
      vi.stubEnv('VITE_WHICH_LOAN_CARD_ENABLED', 'false');
      expect(isWhichLoanCardEnabled()).toBe(false);
      vi.stubEnv('VITE_WHICH_LOAN_CARD_ENABLED', '1');
      expect(isWhichLoanCardEnabled()).toBe(false);
      vi.stubEnv('VITE_WHICH_LOAN_CARD_ENABLED', 'true');
      expect(isWhichLoanCardEnabled()).toBe(true);
   });
});

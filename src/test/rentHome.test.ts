import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recheckLines } from '@/components/aboutYou/moneyNowCopy';
import { answersFrom, changeDraft, draftFrom, screenReady } from '@/components/aboutYou/moneyNowDraft';

import { buildHouseholdBudget, homeCostsOf } from '@/app/admin/scorecard/householdBudget';
import { MoneyLeftBlock } from '@/app/admin/scorecard/MoneyLeftBlock';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { saveIntakeCard } from '@/lib/intake/api';
import { cardById, type IntakeAnswers, OPTIONS, RENT_HOMES } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { cardIcons } from '@/lib/intake/icons';
import { type CheckinAnswers, knownCheckin, validCheckin } from '@/lib/loanCheckin';

// "Do you pay rent?" says why there is none (George, 2026-12-30). The reason is for the team; no sum may move.
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let el: HTMLElement;
let root: Root;
beforeEach(() => {
   rpc.mockReset();
   el = document.body.appendChild(document.createElement('div'));
   root = createRoot(el);
});
afterEach(async () => {
   await act(async () => root.unmount());
   el.remove();
});
const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

const NONE = { mode: 'none' as const, amount: null };
/** One payslip for a whole month, ₱18,000. */
const INCOME = {
   payslip: { net: 18000, gross: 20000, periodDays: 30, taken: 0.1, bar: [], detail: 'total', lenders: [] },
   payslips: [],
   missing: [],
   currency: 'PHP'
};
const CHECKIN: CheckinAnswers = {
   work: 'family',
   jobstart: null,
   worktime: null,
   side: { has: 'no', from: [], amount: null },
   rent: NONE,
   bills: { none: false, amount: 1200 },
   debts: { has: 'no', who: [], monthly: null, late: null },
   app: { used: 'no', total: null, why: null, gscore: null },
   payback: 'unsure',
   backup: 'dunno'
};

describe('the sums do not move', () => {
   const intake = (rent: IntakeAnswers['rent']): IntakeAnswers => ({
      work: 'job',
      payday: 'd1530',
      worktime: { type: 'full', days: 6 },
      band: 'u10',
      side: { has: 'no', from: [], amount: null },
      rent,
      bills: { none: false, amount: 1200 },
      debts: { has: 'no', who: [], monthly: null, late: null },
      payback: 'payday',
      backup: 'wait'
   });
   const budget = (rent: unknown) =>
      buildHouseholdBudget({
         user: { family: { kids: 1, others: 1 }, loan_checkin: { answers: { ...CHECKIN, rent } } },
         income: INCOME
      } as never);
   it.each(RENT_HOMES)('%s counts exactly as no rent', (home) => {
      const plain = evaluateIntake(intake(NONE), {});
      expect(plain.leftOverPhp).toEqual(expect.any(Number));
      expect(evaluateIntake(intake({ ...NONE, home }), {})).toEqual(plain);
      const { rentHome, ...costs } = homeCostsOf({ answers: { rent: { ...NONE, home } } });
      expect(rentHome).toBe(home);
      expect(costs).toEqual(homeCostsOf({ answers: { rent: NONE } }));
      const a = budget({ ...NONE, home });
      const b = budget(NONE);
      expect(b?.leftAfterBills).toBe(16800);
      expect({ ...a, costs: null }).toEqual({ ...b, costs: null });
   });
});

describe('the answer', () => {
   it('old answers with no reason stay valid; a reason we do not know is not taken', () => {
      const valid = cardById('rent')!.valid;
      expect(valid(NONE, {})).toBe(true);
      expect(valid({ ...NONE, home: 'job' }, {})).toBe(true);
      expect(valid({ ...NONE, home: 'castle' }, {})).toBe(false);
      expect(validCheckin(CHECKIN)).toBe(true);
      expect(knownCheckin({ rent: { ...NONE, home: 'castle' } }).rent).toEqual(NONE);
      expect(knownCheckin({ rent: { ...NONE, home: 'own' } }).rent).toEqual({ ...NONE, home: 'own' });
   });
   it('every answer on the sign-up card has a picture, each its own', () => {
      const icons = OPTIONS.rentmode.map((o) => cardIcons('rent', {})?.[o.id]);
      expect(icons.every(Boolean)).toBe(true);
      expect(new Set(icons).size).toBe(5);
   });
   it('"Your money now": the reason is kept, a change to paying drops it, an older "no rent" is asked again', () => {
      const own = draftFrom({ ...CHECKIN, rent: { ...NONE, home: 'own' } });
      expect(screenReady(own, 1)).toBe(true);
      expect(answersFrom(own).rent).toEqual({ ...NONE, home: 'own' });
      expect(answersFrom(changeDraft(own, { rentMode: 'pay', rentHome: null, rentAmt: '3000' })).rent).toEqual({
         mode: 'pay',
         amount: 3000
      });
      expect(screenReady(draftFrom(CHECKIN), 1)).toBe(false);
   });
   it('the "Still the same?" line says it', () => {
      const line = (rent: CheckinAnswers['rent'], lang: 'en' | 'fil' = 'en') =>
         recheckLines({ ...CHECKIN, rent }, lang)[1].text.split(' · ')[0];
      expect(line(NONE)).toBe('No rent');
      expect(line({ ...NONE, home: 'own' })).toBe('No rent: I own my home');
      expect(line({ ...NONE, home: 'job' }, 'fil')).toBe('Walang renta: libreng tirahan sa trabaho');
   });
   it('the sign-up card: one tap for no rent; paying opens the amount', async () => {
      const onCommit = vi.fn();
      await act(async () =>
         root.render(h(IntakeCard as never, { card: 'rent', lang: 'en', answers: { work: 'job' }, reads: {}, onCommit } as never))
      );
      expect([...el.querySelectorAll('[role=radio]')].map((b) => b.textContent)).toEqual(OPTIONS.rentmode.map((o) => o.label.en));
      await act(async () => button('I live with family').click());
      expect(onCommit).toHaveBeenCalledWith({ ...NONE, home: 'family' }, true);
      await act(async () => button('I share the rent').click());
      expect(el.querySelector('#intake-rent')).not.toBeNull();
      expect(onCommit).toHaveBeenCalledTimes(1);
   });
});

describe('a database that does not take the reason yet', () => {
   const flush = () => new Promise((r) => setTimeout(r, 0));
   it('the answer is saved as plain no rent', async () => {
      rpc.mockResolvedValueOnce({ error: { message: 'bad_value' } }).mockResolvedValue({ error: null });
      saveIntakeCard('t', 'rent', { ...NONE, home: 'own' });
      await flush();
      expect(rpc.mock.calls.map((c) => c[1].p_value)).toEqual([{ ...NONE, home: 'own' }, NONE]);
   });
   it('one that takes it is asked once', async () => {
      rpc.mockResolvedValue({ error: null });
      saveIntakeCard('t', 'rent', { ...NONE, home: 'own' });
      await flush();
      expect(rpc).toHaveBeenCalledTimes(1);
   });
});

describe('the call sheet', () => {
   const note = async (rent: unknown) => {
      const household = buildHouseholdBudget({ user: { loan_checkin: { answers: { ...CHECKIN, rent } } }, income: INCOME } as never);
      await act(async () => root.render(h(MoneyLeftBlock, { household: household! })));
      const more = [...el.querySelectorAll('button')].find((b) => /more|detail/i.test(b.textContent ?? ''));
      if (more && !el.querySelector('[data-line="rent"]')) await act(async () => more.click());
      return el.querySelector('[data-line="rent"]')?.textContent;
   };
   it('says why under Rent, and stays as it was with no reason', async () => {
      expect(await note({ ...NONE, home: 'own' })).toContain('No rent: owns their home');
      expect(await note({ ...NONE, home: 'family' })).toContain('No rent: lives with family');
      expect(await note({ ...NONE, home: 'job' })).toContain('No rent: the job gives a place');
      expect(await note(NONE)).toContain('they say');
   });
});

// What opens under the Payslip row and the "Money left" row: the month of pay, each payslip, the government part next to the
// official rates, and who lives on the money. Every person, employer and amount here is invented.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildHouseholdBudget, type HouseholdUser } from '@/app/admin/scorecard/householdBudget';
import { buildIncomePicture, type IncomePicture, type PictureDoc } from '@/app/admin/scorecard/incomePicture';
import { MoneyLeftBlock } from '@/app/admin/scorecard/MoneyLeftBlock';
import { PayslipSplit } from '@/app/admin/scorecard/PayslipSplit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Lines = Array<[string, number]>;
const doc = (
   from: string,
   to: string,
   gross: number,
   net: number,
   lines: Lines,
   over: { currency?: string; employer?: string } = {}
): PictureDoc => ({
   created_at: `${to}T03:00:00.000Z`,
   doc_type: 'payslip',
   verdict: 'looks_good',
   extracted: {
      currency: over.currency ?? 'PHP',
      period_start: from,
      period_end: to,
      payslip: {
         employer: over.employer ?? 'Sample Trading Inc.',
         gross_pay: gross,
         net_pay: net,
         total_deductions: gross - net,
         deduction_lines: lines.map(([label, amount]) => ({ label, amount }))
      }
   }
});
const GOV: Lines = [
   ['SSS', 600],
   ['PhilHealth', 300],
   ['Pag-IBIG', 200]
];
const older = (lines: Lines, taken = lines.reduce((n, [, x]) => n + x, 0)) => doc('2026-10-16', '2026-10-31', 12000, 12000 - taken, lines);
const newer = (lines: Lines, taken = lines.reduce((n, [, x]) => n + x, 0)) => doc('2026-11-01', '2026-11-15', 12000, 12000 - taken, lines);
const pictureOf = (docs: PictureDoc[]) => buildIncomePicture({ docs } as Parameters<typeof buildIncomePicture>[0]) as IncomePicture;
const household = (user: HouseholdUser, income: IncomePicture | null = null) => {
   const b = buildHouseholdBudget({ user, income, goes: null });
   if (!b) throw new Error('nothing to say');
   return b;
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});
const show = (income: IncomePicture, user?: HouseholdUser) =>
   act(() => root.render(h(PayslipSplit, { income, household: user ? household(user, income) : null })));
const text = (id: string) => host.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
const verdict = () => host.querySelector<HTMLElement>('[data-testid="gov-check"]')?.dataset.verdict;

describe('PayslipSplit', () => {
   it('two half-month payslips: the month they make, and each on its own line', () => {
      show(pictureOf([older([['Late', 250]]), newer([...GOV, ['SSS Loan', 500]])]));
      expect(text('payslip-month')).toBe('A month of pay: 2 payslips, 16 Oct to 15 Nov₱24,000 pay, ₱22,150 received');
      expect(host.querySelector('[data-part-row="government"]')?.textContent).toContain('₱1,100');
      expect(host.querySelector('[data-part-row="loans"]')?.textContent).toContain('₱500');
      expect(text('payslip-short')).toBeNull();
      const each = [...host.querySelectorAll<HTMLElement>('[data-testid="payslip-each"] li')];
      expect(each.map((li) => li.dataset.inMonth)).toEqual(['true', 'true']);
      expect(each[0].textContent).toBe(
         '1 Nov to 15 Nov, Sample Trading Inc.: ₱12,000 pay, ₱10,400 received (in the month above)Taken: Government and tax ₱1,100, Loans and advances ₱500'
      );
      expect(each[1].textContent).toContain('Taken: Late and absent ₱250');
   });

   it('a payslip of another job with the same days is listed but not marked', () => {
      show(pictureOf([older([]), newer(GOV), doc('2026-11-01', '2026-11-15', 5000, 5000, [], { employer: 'Other Shop' })]));
      const marked = [...host.querySelectorAll<HTMLElement>('[data-testid="payslip-each"] li')].filter((li) => li.dataset.inMonth);
      expect(marked).toHaveLength(2);
      expect(marked.every((li) => li.textContent?.includes('Sample Trading'))).toBe(true);
   });

   it('one of the two payslips: says so, draws it as before, and does not check the government part', () => {
      show(pictureOf([newer(GOV)]));
      expect(text('payslip-short')).toBe('This is 1 of 2 payslips for the month. Contributions are often taken on the other one.');
      expect(host.querySelectorAll('[data-testid="income-bar"] [data-part]')).toHaveLength(2);
      expect(text('payslip-month')).toBeNull();
      expect(text('payslip-each')).toBeNull();
      expect(verdict()).toBeUndefined();
   });

   it('the government part: about the rates, more, less, and not read', () => {
      show(
         pictureOf([
            older([]),
            newer([
               ['SSS', 1200],
               ['PhilHealth', 600],
               ['Pag-IBIG', 200]
            ])
         ])
      );
      expect(verdict()).toBe('about');
      expect(text('gov-check')).toBe(
         'Government deductionsOn the payslips: ₱2,000. By the official rates: about ₱2,175 (SSS ₱1,200, PhilHealth ₱600, Pag-IBIG ₱200, tax ₱175). Our estimate.'
      );
      show(
         pictureOf([
            older([]),
            newer([
               ['SSS', 3000],
               ['PhilHealth', 600],
               ['Pag-IBIG', 200]
            ])
         ])
      );
      expect(verdict()).toBe('more');
      expect(text('gov-check')).toContain(
         '₱1,625 more than the rates explain. Ask what it is: often a loan repaid through SSS or Pag-IBIG.'
      );
      show(pictureOf([older([]), newer([['SSS', 500]])]));
      expect(verdict()).toBe('less');
      expect(text('gov-check')).toContain('Less than the rates.');
      show(pictureOf([older([]), newer([], 1500)]));
      expect(verdict()).toBe('unknown');
      expect(text('gov-check')).toContain('The payslips do not list what was taken. By the official rates: about ₱2,175');
      expect(text('payslip-open')).toContain('Not known: what ₱1,500 of deductions is for.');
   });

   it('a 13th month on a payslip is named, and the rates are worked out without it', () => {
      const bonus = doc('2026-11-01', '2026-11-15', 24000, 22900, GOV);
      (bonus.extracted as { payslip: Record<string, unknown> }).payslip.one_time_pay = [{ label: '13th Month Pay', amount: 12000 }];
      const income = pictureOf([bonus, older(GOV)]);
      expect(income.payslipsMonth).toMatchObject({ gross: 36000, oneTime: { php: 12000, normalNet: 21800 } });
      act(() => root.render(h(PayslipSplit, { income })));
      expect(host.querySelector('[data-testid="payslip-one-time"]')?.textContent).toContain('₱12,000 of it is 13th-month or bonus pay');
      expect(host.querySelector('[data-testid="payslip-one-time"]')?.textContent).toContain('₱21,800 received');
      // ₱24,000 a month, not ₱36,000: SSS ₱1,200, PhilHealth ₱600, Pag-IBIG ₱200, tax ₱175.
      const gov = host.querySelector('[data-testid="gov-check"]');
      expect(gov?.textContent).toContain('about ₱2,175');
      expect(gov?.getAttribute('data-verdict')).toBe('about');
   });
   it('four weekly payslips are four weeks, with the full month said next to them', () => {
      const week = (from: string, to: string) => doc(from, to, 3200, 3000, [['SSS', 200]]);
      const income = pictureOf([
         week('2026-11-22', '2026-11-28'),
         week('2026-11-15', '2026-11-21'),
         week('2026-11-08', '2026-11-14'),
         week('2026-11-01', '2026-11-07')
      ]);
      act(() => root.render(h(PayslipSplit, { income })));
      expect(host.querySelector('[data-testid="payslip-month"]')?.textContent).toContain('4 weeks of pay: 4 payslips');
      expect(host.querySelector('[data-testid="payslip-weeks"]')?.textContent).toContain('about ₱13,000');
   });
   it('a government employee: GSIS, not SSS', () => {
      show(
         pictureOf([
            older([]),
            newer([
               ['GSIS', 2160],
               ['PhilHealth', 600],
               ['Pag-IBIG', 200]
            ])
         ])
      );
      expect(text('gov-check')).toContain('(GSIS ₱2,160,');
      expect(text('gov-check')).not.toContain('SSS');
   });

   it('pay in another currency has no government check', () => {
      const other = { currency: 'SGD' };
      show(
         pictureOf([doc('2026-10-16', '2026-10-31', 900, 900, [], other), doc('2026-11-01', '2026-11-15', 900, 850, [['CPF', 50]], other)])
      );
      expect(text('payslip-month')).toContain('SGD 1,800 pay');
      expect(verdict()).toBeUndefined();
   });

   it('a payslip list with no best one still shows', () => {
      show({ ...pictureOf([newer(GOV)]), payslip: null });
      expect(host.querySelector('[data-testid="income-bar"]')).not.toBeNull();
   });

   it.each([
      [{ about_kids: 2 }, 'them and 2 kids. Other people: not asked yet.'],
      [{ about_kids: 2, about_others: 1 }, 'them, 2 kids and 1 other person.'],
      [{ about_kids: 1, about_others: 0 }, 'them and 1 kid.'],
      [{ about_kids: 0, about_others: 0 }, 'just them.'],
      [{ about_kids: 0 }, 'them, no kids. Other people: not asked yet.']
   ])('who lives on the pay: %o', (user, said) => {
      show(pictureOf([newer(GOV)]), user);
      expect(text('payslip-who')).toContain(`Lives on this money: ${said}`);
      expect(text('payslip-who')?.includes('Children do not change what is taken from pay')).toBe(user.about_kids > 0);
   });

   it('kids never answered: nothing is said about it', () => {
      show(pictureOf([newer(GOV)]), { about_others: 1 });
      expect(text('payslip-who')).toBeNull();
   });
});

describe('MoneyLeftBlock', () => {
   const draw = (user: HouseholdUser) => act(() => root.render(h(MoneyLeftBlock, { household: household(user, pictureOf([newer(GOV)])) })));
   it('kids answered, other people not: at least that many, and never "null"', () => {
      draw({ about_kids: 2 });
      expect(host.querySelector('[data-line="needs"]')?.textContent).toBe(
         'Basics for at least 3 people (our estimate, ₱3,000 each; other people not asked yet)−₱9,000'
      );
      expect(text('household-who')).toBe('Lives on this money: Them + 2 kids. Other people: not asked yet');
      expect(host.textContent).not.toMatch(/null|undefined|NaN/);
   });
   it('both answered: the exact number', () => {
      draw({ about_kids: 2, about_others: 1 });
      expect(host.querySelector('[data-line="needs"]')?.textContent).toContain('Basics for 4 people (our estimate, ₱3,000 each)');
   });
   it('only the other people answered, or nobody asked', () => {
      draw({ about_others: 2 });
      expect(text('household-who')).toBe('Lives on this money: Them + 2 others. Kids: not asked yet');
      draw({});
      expect(text('household-who')).toBe('Lives on this money: Not asked yet');
      expect(host.textContent).not.toMatch(/null|undefined|NaN/);
   });
});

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
const show = (income: IncomePicture, user?: HouseholdUser, narrow = false) =>
   act(() => root.render(h(PayslipSplit, { income, household: user ? household(user, income) : null, narrow })));
/** The boxes on screen, by name, with the title a screen reader says for each. */
const boxes = () =>
   [...host.querySelectorAll<HTMLElement>('[data-testid="fold-box"]')].map((b) => {
      const title = document.getElementById(b.getAttribute('aria-labelledby') ?? '');
      expect(title?.tagName).toBe('H4');
      expect((b.textContent ?? '').length, `${b.dataset.box} is empty`).toBeGreaterThan(title?.textContent?.length ?? 0);
      return [b.dataset.box, title?.textContent];
   });
const moreButton = () => host.querySelector<HTMLButtonElement>('[data-testid="more-detail"] > button');
/** Opens "More detail" when it is there and still closed. */
const openMore = () => {
   if (moreButton()?.getAttribute('aria-expanded') === 'false') act(() => moreButton()?.click());
};
const names = () => boxes().map(([name]) => name);
const columns = () => [...host.querySelectorAll<HTMLElement>('[data-columns]')].map((e) => e.dataset.columns);
const text = (id: string) => host.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
const verdict = () => host.querySelector<HTMLElement>('[data-testid="gov-check"]')?.dataset.verdict;

describe('PayslipSplit', () => {
   it('lines are named as the team says them; the printed words are on hover', () => {
      const printed: Lines = [
         ['SSS CONTRIBUTION EMPLOYEE SHARE', 600],
         ['PHIC CONTRIBUTION EMPLOYEE SHARE', 300],
         ['HDMF CONTRIBUTION EMPLOYEE SHARE', 200],
         ['HDMF MPL (RPY)', 500]
      ];
      show(pictureOf([older(printed), newer(printed)]));
      const names = (part: string) => host.querySelector<HTMLElement>(`[data-stat="${part}"] [data-testid="line-names"]`);
      expect(names('government')?.textContent?.trim()).toBe('SSS, PhilHealth, Pag-IBIG');
      expect(names('government')?.title).toBe(
         'As printed: SSS CONTRIBUTION EMPLOYEE SHARE, PHIC CONTRIBUTION EMPLOYEE SHARE, HDMF CONTRIBUTION EMPLOYEE SHARE'
      );
      expect(names('loans')?.textContent?.trim()).toBe('Pag-IBIG loan');
   });

   it('a line already short has no hover text', () => {
      show(pictureOf([older(GOV), newer(GOV)]));
      const names = host.querySelector<HTMLElement>('[data-stat="government"] [data-testid="line-names"]');
      expect(names?.textContent?.trim()).toBe('SSS, PhilHealth, Pag-IBIG');
      expect(names?.title).toBe('');
   });

   it('two half-month payslips: the month they make, and each on its own line', () => {
      show(pictureOf([older([['Late', 250]]), newer([...GOV, ['SSS Loan', 500]])]));
      // One figure in each small box, its name above it.
      expect(text('payslip-month')).toBe('Received a month₱22,1502 payslips, 16 Oct to 15 Nov');
      expect(host.querySelector('[data-stat="gross"]')?.textContent).toBe('Before deductions₱24,000');
      expect(boxes()[0]).toEqual(['month', 'A month of pay']);
      expect(host.querySelector('[data-stat="government"]')?.textContent).toContain('₱1,100');
      expect(host.querySelector('[data-stat="loans"]')?.textContent).toContain('₱500');
      expect(text('payslip-short')).toBeNull();
      expect(text('payslip-each')).toBeNull();
      openMore();
      const each = [...host.querySelectorAll<HTMLElement>('[data-testid="payslip-each"] li')];
      expect(each.map((li) => li.dataset.inMonth)).toEqual(['true', 'true']);
      expect(each[0].textContent).toBe(
         '1 to 15 Novin the monthPay₱12,000Received₱10,400Taken: Government and tax₱1,100Taken: Loans and advances₱500'
      );
      expect(each[1].textContent).toContain('Taken: Late and absent₱250');
   });

   it('a payslip of another job with the same days is listed but not marked', () => {
      show(pictureOf([older([]), newer(GOV), doc('2026-11-01', '2026-11-15', 5000, 5000, [], { employer: 'Other Shop' })]));
      openMore();
      const marked = [...host.querySelectorAll<HTMLElement>('[data-testid="payslip-each"] li')].filter((li) => li.dataset.inMonth);
      expect(marked).toHaveLength(2);
      expect(marked.every((li) => li.textContent?.includes('Sample Trading'))).toBe(true);
   });

   it('one of the two payslips: says so, draws it as before, and does not check the government part', () => {
      show(pictureOf([newer(GOV)]));
      expect(text('payslip-short')).toBe('Not the whole month1 of 2 payslipsContributions are often taken on the other one.');
      expect(host.querySelectorAll('[data-testid="income-bar"] [data-part]')).toHaveLength(2);
      expect(text('payslip-month')).toBeNull();
      expect(text('payslip-each')).toBeNull();
      expect(verdict()).toBeUndefined();
      expect(boxes()).toEqual([
         ['month', 'One payslip'],
         ['split', 'Where the pay goes']
      ]);
      expect(text('payslip-one')).toBe('Received₱10,9001 to 15 Nov');
   });

   it('at once: the pay, where it goes and what to ask; the rest after "More detail", closed again next time', () => {
      const all = pictureOf([older([]), newer([], 1500)]);
      show(all, { about_kids: 2 });
      expect(boxes()).toEqual([
         ['month', 'A month of pay'],
         ['split', 'Where the pay goes'],
         ['ask', 'To ask']
      ]);
      expect(moreButton()?.textContent).toBe('More detail');
      expect(moreButton()?.getAttribute('aria-expanded')).toBe('false');
      openMore();
      expect(boxes().slice(3)).toEqual([
         ['gov', 'Government deductions'],
         ['each', 'Each payslip'],
         ['who', 'Who lives on this money']
      ]);
      expect(host.querySelector('[data-box="who"]')?.textContent).toContain('Children do not change what is taken.');
      act(() => root.render(null));
      show(all, { about_kids: 2 });
      expect(names()).toEqual(['month', 'split', 'ask']);
      // Nothing to ask and no kids: neither box.
      show(pictureOf([older([]), newer(GOV)]));
      openMore();
      expect(names()).toEqual(['month', 'split', 'gov', 'each']);
      // One payslip, nobody asked who lives on it: nothing more to show, so no button for it.
      show(pictureOf([newer(GOV)]));
      expect(moreButton()).toBeNull();
   });

   it('more than the rates explain: the government box needs no tap, next to the question or above it when narrow', () => {
      const over = pictureOf([older([]), newer([['SSS', 3800]])]);
      show(over);
      expect(verdict()).toBe('more');
      expect(names()).toEqual(['month', 'split', 'gov', 'ask']);
      expect(columns()).toEqual(['2']);
      show(over, undefined, true);
      expect(columns()).toEqual(['1']);
      openMore();
      expect(names()).toEqual(['month', 'split', 'gov', 'ask', 'each']);
   });

   it('some of the payslips list their deductions: what those list, not compared with a whole month', () => {
      show(pictureOf([older([], 1500), newer(GOV)]));
      openMore();
      expect(verdict()).toBe('unknown');
      expect(host.querySelector('[data-stat="government"]')?.textContent).toContain('₱1,100');
      expect(text('gov-check')).toBe(
         'Listed on 1 of 2 payslips₱1,100By the official rates, whole monthabout ₱2,175Our estimateSSS₱1,200PhilHealth₱600Pag-IBIG₱200Tax₱175Not compared: the other payslip shows only a total.'
      );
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
      openMore();
      expect(verdict()).toBe('about');
      expect(text('gov-check')).toBe(
         'On the payslips₱2,000By the official ratesabout ₱2,175Our estimateSSS₱1,200PhilHealth₱600Pag-IBIG₱200Tax₱175'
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
      expect(text('gov-check')).toContain('₱1,625 more than the rates explain.');
      expect(text('payslip-open')).toBe('₱1,625 more than the rates explain. Ask what it is: often a loan repaid through SSS or Pag-IBIG.');
      show(pictureOf([older([]), newer([['SSS', 500]])]));
      openMore();
      expect(verdict()).toBe('less');
      expect(text('gov-check')).toContain('Less than the rates.');
      show(pictureOf([older([]), newer([], 1500)]));
      expect(verdict()).toBe('unknown');
      expect(text('gov-check')).toContain('The payslips do not list what was taken.By the official ratesabout ₱2,175');
      expect(text('payslip-open')).toContain('What ₱1,500 of deductions is for.');
   });

   it('a 13th month on a payslip is named, and the rates are worked out without it', () => {
      const bonus = doc('2026-11-01', '2026-11-15', 24000, 22900, GOV);
      (bonus.extracted as { payslip: Record<string, unknown> }).payslip.one_time_pay = [{ label: '13th Month Pay', amount: 12000 }];
      const income = pictureOf([bonus, older(GOV)]);
      expect(income.payslipsMonth).toMatchObject({ gross: 36000, oneTime: { php: 12000, normalNet: 21800 } });
      act(() => root.render(h(PayslipSplit, { income })));
      // The big figure is the usual month, the one the row says; the bonus is named under it.
      expect(text('payslip-month')).toContain('Received a month₱21,800');
      expect(host.querySelector('[data-stat="gross"]')?.textContent).toBe('Before deductions₱24,000');
      expect(text('payslip-one-time')).toBe('13th month or bonus₱12,000On top. ₱33,800 received with it.');
      openMore();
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
      expect(boxes()[0]).toEqual(['month', '4 weeks of pay']);
      expect(text('payslip-month')).toContain('4 payslips');
      expect(host.querySelector('[data-testid="payslip-weeks"]')?.textContent).toBe('In a full monthabout ₱13,000');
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
      openMore();
      expect(text('gov-check')).toContain('GSIS₱2,160');
      expect(text('gov-check')).not.toContain('SSS');
   });

   it('pay in another currency has no government check', () => {
      const other = { currency: 'SGD' };
      show(
         pictureOf([doc('2026-10-16', '2026-10-31', 900, 900, [], other), doc('2026-11-01', '2026-11-15', 900, 850, [['CPF', 50]], other)])
      );
      expect(host.querySelector('[data-stat="gross"]')?.textContent).toBe('Before deductionsSGD 1,800');
      expect(verdict()).toBeUndefined();
   });

   it('a payslip list with no best one still shows', () => {
      show({ ...pictureOf([newer(GOV)]), payslip: null });
      expect(host.querySelector('[data-testid="income-bar"]')).not.toBeNull();
   });

   it.each([
      [{ about_kids: 2 }, 'them and 2 kidsOthers not asked'],
      [{ about_kids: 2, about_others: 1 }, 'them, 2 kids and 1 other person'],
      [{ about_kids: 1, about_others: 0 }, 'them and 1 kid'],
      [{ about_kids: 0, about_others: 0 }, 'just them'],
      [{ about_kids: 0 }, 'them, no kidsOthers not asked']
   ])('who lives on the pay, in one line of the first box: %o', (user, said) => {
      show(pictureOf([newer(GOV)]), user);
      expect(host.querySelector('[data-box="month"] [data-testid="payslip-who"]')?.textContent).toBe(`Lives on it${said}`);
      openMore();
      expect(names().includes('who')).toBe(user.about_kids > 0);
   });

   it('kids never answered: nothing is said about it', () => {
      show(pictureOf([newer(GOV)]), { about_others: 1 });
      expect(text('payslip-who')).toBeNull();
   });
});

describe('MoneyLeftBlock', () => {
   const draw = (user: HouseholdUser, income: IncomePicture | null = month) =>
      act(() => root.render(h(MoneyLeftBlock, { household: household(user, income) })));
   const paid = (costs: { rent?: number; bills?: number; debts?: boolean }) => ({
      loan_checkin: {
         answers: {
            rent: { mode: 'pay', amount: costs.rent ?? 3000 },
            bills: { none: false, amount: costs.bills ?? 1200 },
            ...(costs.debts === false ? {} : { debts: { has: 'no' } })
         }
      }
   });
   const month = pictureOf([older([]), newer(GOV)]);
   const box = (name: string) => host.querySelector(`[data-box="${name}"]`);
   const payBox = () => host.querySelector('[data-testid="pay-box"]')?.textContent ?? '';
   it('one picture of the same facts: the pay box, and only what it does not have', () => {
      draw({ about_kids: 2, about_others: 1, ...paid({}) });
      expect(names()).toEqual(['after-bills']);
      expect(box('after-bills')?.textContent).toBe('Left after bills₱18,700of ₱22,900 pay, before the family');
      expect(payBox()).toContain('Basics for them, 2 children, 1 otherestimate₱5,890 to ₱11,100');
      expect(payBox()).toContain('From 2 payslips of one month');
      // Nothing more to say, so no "More detail".
      expect(moreButton()).toBeNull();
   });
   it('not every cost was asked: no figure after bills, the box says what is missing', () => {
      draw({ about_kids: 2, ...paid({ debts: false }) });
      expect(names()).toEqual([]);
      expect(payBox()).toContain('Debts they paynot asked');
      expect(payBox()).toContain('What is left, before debts');
      expect(payBox()).toContain('Other people: not asked');
   });
   it('below zero is butter', () => {
      draw(paid({ rent: 30000 }));
      expect(box('after-bills')?.getAttribute('data-tone')).toBe('butter');
   });
   it('one half-month payslip, doubled: "about" on what is made from it, and the source under what lands', () => {
      draw({ about_kids: 2, ...paid({}) }, pictureOf([newer(GOV)]));
      expect(box('after-bills')?.textContent).toBe('Left after billsabout ₱17,600of about ₱21,800 pay, before the family');
      expect(payBox()).toContain('about ₱21,800One half-month payslip, doubled');
   });
   it('what the box cannot show is one tap further: only the other people answered, loans no payslip line names', () => {
      const pay_answers = {
         gross: 25000,
         net: 20000,
         loans: ['sss'],
         loan_month: 1200,
         months_left: 'lt4',
         advance: 0,
         paluwagan: 0,
         remit: 0
      };
      draw({ about_others: 2, pay_answers });
      openMore();
      expect(text('household-who')).toBe('Them + 2 others. Kids: not asked yet');
      expect(box('taken')?.textContent).toBe('Loans the payslip does not showThey told us: SSS loan, ₱1,200 a month, under 4 months left.');
      expect(host.textContent).not.toMatch(/null|undefined|NaN/);
   });
   it('a loan on the payslip they never mentioned: one plain line under "To ask"', () => {
      const pay_answers = { gross: 25000, net: 20000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 };
      const b = household({ about_kids: 0, ...paid({}), pay_answers }, month);
      const parts = [{ key: 'loans', php: 900, lines: [{ label: 'SSS LOAN', php: 900 }] }];
      const slip = { gross: 23800, net: 22900, parts, detail: 'lines', scaled: false };
      const put = (over: object) =>
         act(() => root.render(h(MoneyLeftBlock, { household: { ...b, slip, payGap: null, ...over } as never })));
      put({});
      expect(boxes()[0]).toEqual(['ask', 'To ask']);
      expect(text('household-not-told')).toBe('The payslip shows a loan they did not tell us about: SSS loan, ₱900 a month.');
      put({ pay: null });
      expect(text('household-not-told')).toBeNull();
      expect(names()).not.toContain('ask');
   });
   it('the hidden-loan question is in the box "To ask", word for word', () => {
      const b = household({ about_kids: 0, ...paid({}) }, month);
      const text0 = 'About ₱5,000 a month leaves their pay that the rates do not explain. Most often this is a loan. Ask what it is.';
      act(() => root.render(h(MoneyLeftBlock, { household: { ...b, payGap: { takenPhp: 0, namedPhp: 0, gapPhp: 5000, text: text0 } } })));
      // Right under the pay box, before the two answers.
      expect(boxes()[0]).toEqual(['ask', 'To ask']);
      expect(text('household-pay-gap')).toBe(text0);
   });
   it('no pay known: no sum and no answers', () => {
      act(() => root.render(h(MoneyLeftBlock, { household: household({ about_kids: 2 }) })));
      expect(boxes()).toEqual([['who', 'Who lives on this money']]);
      expect(moreButton()).toBeNull();
   });
});

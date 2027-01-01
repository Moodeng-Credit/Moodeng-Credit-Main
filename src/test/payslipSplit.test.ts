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
   const draw = (user: HouseholdUser) => {
      act(() => root.render(h(MoneyLeftBlock, { household: household(user, pictureOf([newer(GOV)])) })));
      openMore();
   };
   // Without the marks that keep a minus and a "to" next to their amount.
   const needs = () =>
      host
         .querySelector('[data-line="needs"]')
         ?.textContent?.replace(/\u2060/g, '')
         .replace(/\u00a0/g, ' ');
   it('kids answered, other people not: at least that many, and never "null"', () => {
      draw({ about_kids: 2 });
      expect(needs()).toBe(
         'Basics and school for at least 3 people−₱5,160 to −₱9,000our estimate, each person after the first counts for less; other people not asked yet'
      );
      expect(text('household-who')).toBe('Them + 2 kids. Other people: not asked yet');
      expect(host.textContent).not.toMatch(/null|undefined|NaN/);
   });
   it('both answered: the exact number', () => {
      draw({ about_kids: 2, about_others: 1 });
      expect(needs()).toBe('Basics and school for 4 people−₱6,490 to −₱11,100our estimate, each person after the first counts for less');
   });
   it('only the other people answered, or nobody asked', () => {
      draw({ about_others: 2 });
      expect(text('household-who')).toBe('Them + 2 others. Kids: not asked yet');
      draw({});
      expect(text('household-who')).toBe('Not asked yet');
      expect(host.textContent).not.toMatch(/null|undefined|NaN/);
   });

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
   const box = (name: string) => host.querySelector(`[data-box="${name}"]`)?.textContent;
   const both = (user: HouseholdUser, narrow = false) =>
      act(() => root.render(h(MoneyLeftBlock, { household: household(user, month), narrow })));
   it('at once the two answers, side by side on the narrow card too; the sum after "More detail"', () => {
      both({ about_kids: 2, ...paid({}) });
      expect(names()).toEqual(['after-bills', 'after-basics']);
      expect(columns()).toEqual(['fit']);
      openMore();
      expect(boxes()).toEqual([
         ['after-bills', 'Left after bills'],
         ['after-basics', 'Left after basics'],
         ['sum', 'The sum'],
         ['who', 'Who lives on this money']
      ]);
      expect(box('after-bills')).toBe('Left after bills₱18,700of ₱22,900 pay');
      expect(box('after-basics')).toBe('Left after basics₱9,700 to ₱13,540for at least 3 people, with school');
      both({ about_kids: 2, ...paid({}) }, true);
      expect(columns()[0]).toBe('fit');
   });
   it('the sum is one box for each amount, and what is left is said once, in the answers', () => {
      both({ about_kids: 2, ...paid({}) });
      openMore();
      const lines = [...host.querySelectorAll<HTMLElement>('[data-box="sum"] [data-line]')];
      expect(
         lines.map((l) => [
            l.dataset.line,
            l
               .querySelector('.ev-fig')
               ?.textContent?.replace(/\u2060/g, '')
               .replace(/\u00a0/g, ' '),
            l.querySelector('img')?.dataset.art
         ])
      ).toEqual([
         ['pay', '₱22,900', 'pay'],
         ['rent', '−₱3,000', 'home'],
         ['bills', '−₱1,200', 'home'],
         ['debts', '₱0', 'loan'],
         ['needs', '−₱5,160 to −₱9,000', 'family']
      ]);
   });
   it('below zero is butter, else the last figure is the dark one', () => {
      const tones = () => ['after-bills', 'after-basics'].map((n) => host.querySelector<HTMLElement>(`[data-box="${n}"]`)?.dataset.tone);
      both({ about_kids: 2, ...paid({}) });
      expect(tones()).toEqual(['rice', 'nori']);
      // 5 people: −₱5,300 to ₱1,280 left. Not below zero for sure, so nothing alarming.
      both({ about_kids: 4, ...paid({ rent: 12000 }) });
      expect(box('after-basics')).toBe('Left after basics−₱5,300 to ₱1,280for at least 5 people, with school');
      expect(tones()).toEqual(['rice', 'nori']);
      both({ about_kids: 4, ...paid({ rent: 15000 }) });
      expect(box('after-basics')).toBe('Left after basics−₱8,300 to −₱1,720for at least 5 people, with school');
      expect(tones()).toEqual(['rice', 'butter']);
      both(paid({}));
      expect(tones()).toEqual(['nori', 'white']);
   });
   it('an answer that cannot be worked out says what is missing, and the pair stays a pair', () => {
      both({ about_kids: 2, ...paid({ debts: false }) });
      expect(box('after-bills')).toBe('Left after billsNot worked out: debts not asked yet');
      // Not "after basics": the debts are not off it yet.
      expect(box('after-basics')).toBe('Left before debts₱9,700 to ₱13,540basics for at least 3 people, with school');
      both(paid({}));
      expect(box('after-basics')).toBe('Left after basicsNot worked out: kids not asked yet');
      expect(names()).toEqual(['after-bills', 'after-basics']);
   });
   it('one half-month payslip, doubled: "about" on every figure made from it, and the source under the pay', () => {
      const pay = () => host.querySelector('[data-line="pay"]')?.textContent;
      draw({ about_kids: 2, ...paid({}) });
      expect(box('after-bills')).toBe('Left after billsabout ₱17,600of about ₱21,800 pay');
      expect(box('after-basics')).toBe('Left after basicsabout ₱8,600 to ₱12,440for at least 3 people, with school');
      expect(pay()).toBe('Pay after deductionsabout ₱21,800one half-month payslip, doubled');
      both({ about_kids: 2, ...paid({}) });
      expect(pay()).toBe('Pay after deductions₱22,900from 2 payslips of one month');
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

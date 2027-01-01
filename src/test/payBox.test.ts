// "Where their pay goes": the blocks, their heights and the picture. Made-up people.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BillPhoto } from '@/app/admin/scorecard/billPhoto';
import { buildHouseholdBudget, type HouseholdUser } from '@/app/admin/scorecard/householdBudget';
import type { BarPart, IncomePicture } from '@/app/admin/scorecard/incomePicture';
import { loansNotToldOf, loansNotToldText } from '@/app/admin/scorecard/loansNotTold';
import { BOX_PX, MIN_BLOCK_PX, overText, payBoxOf, slicesOf } from '@/app/admin/scorecard/payBox';
import { PayBoxView } from '@/app/admin/scorecard/PayBoxView';

const pay = (gross: number, net: number, over = {}) => ({
   gross,
   net,
   loans: [],
   loan_month: 0,
   months_left: null,
   advance: 0,
   paluwagan: 0,
   remit: 0,
   ...over
});
const costs = (rent: number | null, bills: number | null, debts: number | null) => ({
   answers: {
      ...(rent == null ? {} : { rent: rent ? { mode: 'pay', amount: rent } : { mode: 'none', home: 'family' } }),
      ...(bills == null ? {} : { bills: { none: !bills, amount: bills || null } }),
      ...(debts == null ? {} : { debts: debts ? { has: 'yes', monthly: debts } : { has: 'no' } })
   }
});
const slip = (gross: number, parts: Array<[BarPart['key'], Array<[string, number]>]>): IncomePicture => {
   const bar = parts.map(([key, ls]) => ({
      key,
      label: key,
      php: ls.reduce((n, l) => n + l[1], 0),
      share: 0,
      lines: ls.map(([label, php]) => ({ label, php }))
   }));
   const net = gross - bar.reduce((n, b) => n + b.php, 0);
   const month = { gross, net, taken: 0, bar, detail: 'lines' as const };
   return {
      payslip: { employer: 'Sample Trading', period: '2026-12-31', periodStart: '2026-12-01', periodDays: 31, lenders: [], ...month },
      payslips: [],
      payslipsMonth: { count: 1, days: 31, from: null, to: null, ...month },
      monthShort: null,
      payslipUnreadable: false,
      landing: null,
      history: null,
      agree: null,
      missing: [],
      currency: 'PHP'
   };
};
const boxOf = (user: HouseholdUser, income: IncomePicture | null = null, bills?: BillPhoto[]) => {
   const household = buildHouseholdBudget({ user, income, goes: null, bills });
   return household && payBoxOf(household);
};
const SLIP = slip(20000, [
   [
      'government',
      [
         ['SSS CONTRIBUTION', 1000],
         ['PHILHEALTH', 500]
      ]
   ],
   [
      'loans',
      [
         ['HDMF MPL (RPY)', 900],
         ['CASH ADVANCE', 600]
      ]
   ]
]);
const keys = (b: { key: string }[]) => b.map((x) => x.key);

describe('the blocks', () => {
   it('a payslip: loans by their names, government, and together they make the pay', () => {
      const b = boxOf({ about_kids: 0, about_others: 0, loan_checkin: costs(3000, 1500, 0) }, SLIP)!;
      expect(b).toMatchObject({ topPhp: 20000, lands: 17000, landsSource: 'payslip', about: false, nothing: ['debts'] });
      expect(b.taken.map((x) => [x.label, x.php, x.source])).toEqual([
         ['Pag-IBIG loan, Cash Advance', 1500, 'payslip'],
         ['Government and tax', 1500, 'payslip']
      ]);
      expect(b.taken[1].lines).toEqual([
         { label: 'SSS', text: '₱1,000' },
         { label: 'PhilHealth', text: '₱500' }
      ]);
      expect(b.left).toEqual({ low: 17000 - 4500 - 3000, high: 17000 - 4500 - 1900, before: null });
   });
   it('only their word: the loans they named, the official rates, and what neither explains', () => {
      const b = boxOf({
         about_kids: 0,
         about_others: 0,
         pay_answers: pay(17000, 12000, { loans: ['sss'], loan_month: 900, months_left: 'lt4' })
      })!;
      expect(keys(b.taken)).toEqual(['loans', 'gov', 'unknown']);
      expect(b.taken.map((x) => x.source)).toEqual(['they said', 'estimate', 'they said']);
      expect(b.taken.reduce((n, x) => n + (x.php ?? 0), 0)).toBe(5000);
      expect(b.taken[1].lines.map((l) => l.label)).toEqual(['SSS', 'PhilHealth', 'Pag-IBIG', 'Tax']);
   });
   it('their two numbers leave less than the rates: the block is what is left, and says so; nothing taken is words', () => {
      const less = boxOf({ about_kids: 0, pay_answers: pay(17000, 16500) })!;
      expect(less.taken).toMatchObject([{ key: 'gov', php: 500 }]);
      expect(less.taken[0].notes[0]).toContain('Their own two numbers leave ₱500.');
      const none = boxOf({ about_kids: 0, pay_answers: pay(17000, 17000) })!;
      expect(none.taken).toEqual([]);
      expect(none.nothing).toContain('taken before the pay lands');
   });
   it('never asked is null, never zero; what is left says what is still to come off', () => {
      const b = boxOf({}, SLIP)!;
      expect(b.out.map((x) => [x.key, x.php])).toEqual([
         ['rent', null],
         ['bills', null],
         ['debts', null],
         ['family', null]
      ]);
      expect(b.left).toEqual({ low: 17000, high: 17000, before: 'rent, bills, debts and family' });
   });
   it('one bill on file is said beside the amount they typed, and is not in the sum', () => {
      const photo = {
         kind: 'electricity',
         biller: 'Sample Electric',
         amountPhp: 2900,
         dueDate: null,
         monthsLate: 0,
         monthly: true,
         from: 'sent'
      } as const;
      const typed = boxOf({ about_kids: 0, loan_checkin: costs(0, 1900, 0) }, SLIP, [photo])!;
      expect(typed.out[0]).toMatchObject({ key: 'bills', php: 1900, source: 'they said', small: 'One electricity bill on file: ₱2,900' });
      expect(boxOf({ about_kids: 0, loan_checkin: costs(0, null, 0) }, SLIP, [photo])!.out[0]).toMatchObject({ php: 2900, source: 'bill' });
   });
   it('the family: one figure for each, and they add up to the block', () => {
      const b = boxOf({ about_kids: 3, about_others: 1 }, SLIP)!;
      expect(b.people.map((p) => p.kind)).toEqual(['self', 'adult', 'kid', 'kid', 'kid']);
      const family = b.out.find((x) => x.key === 'family')!;
      expect(b.people.reduce((n, p) => n + p.low, 0)).toBe(family.php);
      expect(b.people.reduce((n, p) => n + p.high, 0)).toBe(family.high);
      expect(family).toMatchObject({ open: ['School: up to ₱900 a child; we have not asked who is in school'] });
      expect(family.small).toBeUndefined();
   });
   it('once they said how many are in school: the cost on those children only', () => {
      const of = (n: number) =>
         boxOf({ about_kids: 3, about_others: 0, about_kids_in_school: n, about_kids_in_school_at: '2027-01-05T00:00:00Z' }, SLIP)!;
      const two = of(2);
      expect(two.out.at(-1)).toMatchObject({ key: 'family', small: 'School costs for 2 of 3 children', open: [] });
      expect(two.people.map((p) => [p.who, p.low, p.high])).toEqual([
         ['Them', 1900, 3000],
         ['In school', 1630, 3000],
         ['In school', 1630, 3000],
         ['Child', 1330, 2100]
      ]);
      expect(new Set(two.people.map((p) => p.key)).size).toBe(4);
      expect(of(0).out.at(-1)).toMatchObject({ small: 'None of the children is in school', php: 5890, high: 9300 });
   });
   it('what they ask about is what the box shows as not explained, and never a loan the box has', () => {
      const user = { about_kids: 0, pay_answers: pay(24000, 17000) };
      const ask = (income: IncomePicture | null) => buildHouseholdBudget({ user, income, goes: null })?.payGap ?? null;
      // Typed: ₱7,000 taken and no loan named. The payslip: the same kind of hole, and it is loans by name.
      expect(ask(null)?.gapPhp).toBe(boxOf(user)!.taken.find((b) => b.key === 'unknown')!.php);
      expect(ask(SLIP)).toBeNull();
      const odd = slip(20000, [
         ['government', [['SSS', 1500]]],
         ['unexplained', [['SC-023', 1800]]]
      ]);
      expect(ask(odd)?.gapPhp).toBe(boxOf(user, odd)!.taken.find((b) => b.key === 'unknown')!.php);
   });
   it('no month of pay, no box', () => expect(boxOf({ about_kids: 1 })).toBeNull());
});

describe('what they said they earn, next to what the paper shows', () => {
   // SLIP lands ₱17,000: the band ₱14,001 to 20,000.
   const see = (intake: object | null, over: HouseholdUser = {}, income: IncomePicture | null = SLIP) =>
      payBoxOf(buildHouseholdBudget({ user: { about_kids: 0, ...over }, income, goes: null, intake })!)!;
   const said = (...a: Parameters<typeof see>) => see(...a).landsSaid?.text ?? null;
   it('the same band: nothing, whatever they typed later', () => {
      expect(said({ band: 'b14' })).toBeNull();
      expect(said({ band: 'b14' }, { pay_answers: pay(40000, 30000) })).toBeNull();
   });
   it.each([
      ['u10', 'They said under ₱10,000 a month.'],
      ['b10', 'They said ₱10,000 to ₱14,000 a month.'],
      ['b20', 'They said ₱20,000 to ₱25,000 a month.'],
      ['b25', 'They said more than ₱25,000 a month.']
   ])('outside the band %s: one line', (band, text) => {
      expect(see({ band }).landsSaid).toEqual({ text, from: 'interview' });
   });
   it('the edges are those of the tiers', () => {
      const lands = (php: number) => slip(php + 1000, [['government', [['SSS', 1000]]]]);
      expect(said({ band: 'b10' }, {}, lands(14000))).toBeNull();
      expect(said({ band: 'b10' }, {}, lands(14001))).toBe('They said ₱10,000 to ₱14,000 a month.');
      expect(said({ band: 'u10' }, {}, lands(10000))).toBe('They said under ₱10,000 a month.');
   });
   it.each([
      ['proof_right', ', then agreed the papers are right.'],
      ['other_account', '; they say the rest is in another account.'],
      ['cash', '; they say the rest comes in cash.'],
      ['sales', '; they say the first figure was sales.'],
      ['not_right', '.']
   ])('what they answered to the difference: %s', (v, end) => {
      expect(said({ band: 'b20', mismatch: { v } })).toBe(`They said ₱20,000 to ₱25,000 a month${end}`);
   });
   it('answered in the interview itself: read when the card has no answer of its own', () => {
      const gap = (v: string) => ({ income_gap: { v, at: '2027-01-04T00:00:00Z' } });
      expect(said({ band: 'b20' }, gap('proof_right'))).toBe('They said ₱20,000 to ₱25,000 a month, then agreed the papers are right.');
      expect(said({ band: 'b20', mismatch: { v: 'not_right' } }, gap('cash'))).toContain('the rest comes in cash');
      expect(said({ band: 'b20', mismatch: { v: 'other_account' } }, gap('cash'))).toContain('in another account');
      expect(said({ band: 'b20' }, { income_gap: null })).toBe('They said ₱20,000 to ₱25,000 a month.');
      // It is about the band: with the same band, or only a typed amount, it is not said.
      expect(said({ band: 'b14' }, gap('cash'))).toBeNull();
      expect(said(null, { ...gap('cash'), pay_answers: pay(40000, 25000) })).toBe('They said ₱25,000 a month.');
   });
   it('asked once more after the other account: the newer answer', () => {
      expect(said({ band: 'b20', mismatch: { v: 'other_account' }, mismatch2: { v: 'cash' } })).toContain('the rest comes in cash');
   });
   it('no band: the amount typed on "Your pay", when it is more than 10% off', () => {
      const typed = (net: number) => see(null, { pay_answers: pay(40000, net) }).landsSaid;
      expect(typed(18800)).toBeNull();
      expect(typed(15500)).toBeNull();
      expect(typed(19000)).toEqual({ text: 'They said ₱19,000 a month.', from: 'Your pay' });
      expect(typed(15400)?.text).toBe('They said ₱15,400 a month.');
   });
   it('the cards did not load: the band of the sign-up answers, without what came after', () => {
      expect(said(null, { loan_checkin: { answers: {}, sign_up: { band: 'b20' } } })).toBe('They said ₱20,000 to ₱25,000 a month.');
   });
   it('no paper: as before, and the sum never changes', () => {
      const own = see({ band: 'b25' }, { pay_answers: pay(20000, 17000) }, null);
      expect(own).toMatchObject({ landsSource: 'they said', landsSaid: null });
      const { landsSaid: _a, ...with_ } = see({ band: 'b25' });
      const { landsSaid: _b, ...without } = see(null);
      expect(with_).toEqual(without);
   });
});

describe('a loan on the payslip they did not tell us about', () => {
   const loans = (...ls: Array<[string, number]>) =>
      slip(24000, [
         ['government', [['SSS', 1200]]],
         ['loans', ls]
      ]);
   const SSS = loans(['SSS SALARY LOAN', 4350]);
   const see = (income: IncomePicture | null, pay_answers: object | null) => {
      const h = buildHouseholdBudget({ user: { about_kids: 0, pay_answers }, income, goes: null })!;
      const block = payBoxOf(h)!.taken.find((b) => b.key === 'loans');
      return { told: loansNotToldOf(h), text: loansNotToldText(h), small: block?.small, open: block?.open, gap: h.payGap };
   };
   const named = (...ls: string[]) =>
      pay(24000, 18000, { loans: ls, loan_month: ls.length ? 1000 : 0, months_left: ls.length ? 'lt4' : null });
   it('mentioned: nothing is said', () => {
      expect(see(SSS, named('sss'))).toMatchObject({ told: [], text: null, small: undefined, open: undefined });
   });
   it('not mentioned: a mark on the block and one line, and no second question about the amount', () => {
      const s = see(SSS, named());
      expect(s).toMatchObject({ small: 'Not mentioned by them', gap: null });
      expect(s.text).toBe('The payslip shows a loan they did not tell us about: SSS salary loan, ₱4,350 a month.');
   });
   it('they named another one: only the one they left out', () => {
      const s = see(loans(['SSS SALARY LOAN', 2450], ['HDMF MPL (RPY)', 900]), named('sss'));
      expect(s.small).toBe('Pag-IBIG loan: not mentioned by them');
      expect(s.text).toBe('The payslip shows a loan they did not tell us about: Pag-IBIG loan, ₱900 a month.');
      expect(see(loans(['SSS SALARY LOAN', 2450], ['HDMF MPL (RPY)', 900]), named('coop')).text).toBe(
         'The payslip shows 2 loans they did not tell us about: SSS salary loan, ₱2,450 a month; Pag-IBIG loan, ₱900 a month.'
      );
   });
   it.each([
      ['a line that does not say whose loan it is', 'SALARY LOAN', 'pagibig', true],
      ['the same, and they named none', 'SALARY LOAN', null, false],
      ['a co-op they called a company loan', 'SAMPLE EMPLOYEES COOP LOAN', 'company', true],
      ['a co-op, and they named SSS only', 'SAMPLE EMPLOYEES COOP LOAN', 'sss', false],
      ['GSIS, which the card does not offer', 'GSIS MPL LOAN', 'company', true],
      ['a cash advance: it has a question of its own', 'CASH ADVANCE', null, true]
   ])('%s', (_why, label, said, quiet) => {
      expect(see(loans([label, 1500]), said ? named(said) : named()).text === null).toBe(quiet);
   });
   it('never asked: says so, and nothing to read under "To ask"', () => {
      expect(see(SSS, null)).toMatchObject({ told: null, text: null, small: undefined, open: ['Loans from pay: not asked'] });
   });
   it('no payslip, or only money with no name on it: never said', () => {
      expect(see(null, named())).toMatchObject({ told: [], text: null });
      expect(see(slip(24000, [['unexplained', [['SC-023', 4350]]]]), named())).toMatchObject({ told: [], text: null });
   });
});

describe('the heights', () => {
   const total = (xs: { px: number }[]) => xs.reduce((n, x) => n + x.px, 0);
   it('as tall as their pesos, and the whole pay fills the box', () => {
      const b = boxOf({ about_kids: 0, about_others: 0, loan_checkin: costs(4000, 2000, 2000) }, SLIP)!;
      const s = slicesOf(b);
      const px = (key: string) => s.above.find((x) => x.key === key)!.px;
      expect(px('rent')).toBe(px('bills') * 2);
      expect(s.below).toEqual([]);
      expect(Math.abs(total(s.taken) + total(s.above) - BOX_PX)).toBeLessThanOrEqual(6);
   });
   it('a small amount still has room for its name', () => {
      const s = slicesOf(boxOf({ about_kids: 0, loan_checkin: costs(200, 0, 0) }, SLIP)!);
      expect(s.above[0]).toMatchObject({ key: 'rent', px: MIN_BLOCK_PX });
   });
   it('more goes out than comes in: cut at the edge, and the rest is past it', () => {
      const b = boxOf({ about_kids: 2, about_others: 1, loan_checkin: costs(9000, 2000, 3000) }, SLIP)!;
      // 17,000 − 14,000 − (5,890 to 11,100)
      expect(b.over).toEqual({ low: 2890, high: 8100 });
      expect(overText(b.over)).toBe('₱2,890 to ₱8,100 more than their pay');
      const s = slicesOf(b);
      expect(keys(s.above)).toEqual(['rent', 'bills', 'debts', 'family']);
      expect(keys(s.below)).toEqual(['family-over', 'family-range']);
      // Its name stands once, above; its people once, on the bigger part.
      expect([...s.above, ...s.below].filter((x) => x.people)).toHaveLength(1);
      expect(s.below.some((x) => x.first)).toBe(false);
   });
   it('only the high end runs over: both are said', () => {
      const b = boxOf({ about_kids: 2, about_others: 1, loan_checkin: costs(6000, 1000, 1000) }, SLIP)!;
      expect(overText(b.over)).toBe('Up to ₱2,100 more than their pay');
      const s = slicesOf(b);
      expect(s.above.filter((x) => x.leftHere)).toHaveLength(1);
      expect(s.above.some((x) => x.kind === 'left')).toBe(false);
      expect(keys(s.below)).toEqual(['family-range-over']);
   });
   it('bills alone are more than the pay: the family is all past the edge and keeps its name', () => {
      const s = slicesOf(boxOf({ about_kids: 0, loan_checkin: costs(15000, 2000, 2000) }, SLIP)!);
      expect(s.below.find((x) => x.key === 'family')).toMatchObject({ first: true, people: true });
   });
});

describe('the picture', () => {
   let root: Root;
   let host: HTMLDivElement;
   beforeEach(() => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   const part = (key: string) => host.querySelector<HTMLButtonElement>(`button[data-part="${key}"]`)!;
   it('a tap opens what stands behind a block, and its paper when there is one', () => {
      const see = vi.fn();
      const paperOf = vi.fn((key: string) => (key === 'payslip' ? see : undefined));
      const box = boxOf({ about_kids: 1, about_others: 0, loan_checkin: costs(3000, null, 0) }, SLIP)!;
      act(() => root.render(h(PayBoxView, { box, paperOf })));
      expect(part('bills')).toBeNull();
      expect(host.querySelector('[data-part="bills"]')?.textContent).toBe('Water and electricitynot asked');
      act(() => part('gov').click());
      expect(part('gov').getAttribute('aria-expanded')).toBe('true');
      const behind = document.getElementById(part('gov').getAttribute('aria-controls')!)!;
      expect(behind.textContent).toContain('PhilHealth₱500');
      act(() => behind.querySelector('button')!.click());
      expect(see).toHaveBeenCalledOnce();
      act(() => part('rent').click());
      expect(host.querySelectorAll('.pb-behind')).toHaveLength(1);
      expect(host.textContent).not.toMatch(/null|undefined|NaN/);
   });
   it('only the high end of the estimate is past the edge: said, and nothing to ask about', () => {
      const box = boxOf({ about_kids: 2, about_others: 1, loan_checkin: costs(6000, 1000, 1000) }, SLIP)!;
      act(() => root.render(h(PayBoxView, { box })));
      const over = host.querySelector<HTMLElement>('[data-testid="pay-box-over"]');
      expect(over?.textContent).toBe('Up to ₱2,100 more than their payOnly if the family costs the most we think it can.');
      expect(over?.dataset.maybe).toBe('true');
   });
   it('what they said stands on "What lands", with where it is from', () => {
      const h1 = buildHouseholdBudget({
         user: { about_kids: 0 },
         income: SLIP,
         goes: null,
         intake: { band: 'b20', mismatch: { v: 'proof_right' } }
      })!;
      act(() => root.render(h(PayBoxView, { box: payBoxOf(h1)! })));
      expect(host.querySelector('.pb-lands')?.textContent).toContain('₱17,000');
      expect(host.querySelector('[data-testid="pay-box-stated"]')?.textContent).toBe(
         'They said ₱20,000 to ₱25,000 a month, then agreed the papers are right.interview'
      );
      act(() => root.render(h(PayBoxView, { box: boxOf({ about_kids: 0 }, SLIP)! })));
      expect(host.querySelector('[data-testid="pay-box-stated"]')).toBeNull();
   });
   it('past the edge is said in words, with what to do', () => {
      const box = boxOf({ about_kids: 2, about_others: 1, loan_checkin: costs(9000, 2000, 3000) }, SLIP)!;
      act(() => root.render(h(PayBoxView, { box, narrow: true })));
      expect(host.querySelector('[data-testid="pay-box-over"]')?.textContent).toContain(
         '₱2,890 to ₱8,100 more than their payAsk how they cover it.'
      );
      expect(host.querySelector('[data-testid="pay-box-left"]')).toBeNull();
      expect(host.querySelectorAll('.pb-person')).toHaveLength(4);
   });
});

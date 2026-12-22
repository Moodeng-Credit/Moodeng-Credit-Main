import { createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ToastSystem/contexts/ToastContext';

import type { LimitGrowth } from '@/lib/limitGrowth';
import { previewMonthGrowth, previewRepayGrowth } from '@/lib/limitGrowthPreview';
import { store } from '@/store/store';
import HomeLimitDial from '@/views/dashboard-v2/components/HomeLimitDial';
import DashboardV2 from '@/views/dashboard-v2/DashboardV2';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import type { DashboardV2Model } from '@/views/dashboard-v2/types';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';

// The borrower home, the whole page, in every state and both languages (design "credit line dial", 2026-12-22): how much
// can I borrow, what do I pay and by when, and nothing about how much the limit could grow. Sample numbers only.

const box = vi.hoisted(() => {
   process.env.TZ = 'Asia/Manila';
   vi.useFakeTimers({ now: new Date('2026-12-22T04:00:00Z'), toFake: ['Date'] });
   return {
      locale: 'en' as 'en' | 'fil',
      model: null as unknown,
      growth: null as unknown,
      gateOpen: true,
      ceiling: null as unknown,
      borrowAgain: 15 as number | null,
      philippines: true
   };
});
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
vi.mock('@/lib/previewHost', () => ({ isPreviewHost: () => false }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => box.philippines }));
vi.mock('@/views/account/WalletBalanceCard', () => ({ default: () => createElement('i', { 'data-stub': 'wallet' }) }));
vi.mock('@/hooks/useIsBorrower', () => ({ useIsBorrower: () => true }));
vi.mock('@/hooks/useBorrowAgain', () => ({ useBorrowAgain: ({ enabled }: { enabled: boolean }) => (enabled ? box.borrowAgain : null) }));
vi.mock('@/hooks/useLimitGrowth', async (orig) => ({ ...(await orig<object>()), useLimitGrowth: () => box.growth }));
vi.mock('@/hooks/useLimitCeiling', async (orig) => ({
   ...(await orig<object>()),
   useLimitCeilingState: () => ({ ceiling: box.ceiling, known: box.ceiling !== null })
}));
vi.mock('@/lib/ladderGate', async (orig) => ({ ...(await orig<object>()), useLadderLive: () => box.gateOpen }));
vi.mock('@/views/dashboard-v2/useDashboardV2Preview', () => ({
   useDashboardV2Preview: () => ({
      model: box.model,
      previewState: 'real',
      isReal: true,
      isSignedIn: true,
      isReady: true,
      language: box.locale,
      previewSearch: '',
      previewParams: false
   })
}));

beforeEach(() => {
   Object.assign(box, { locale: 'en', growth: null, gateOpen: true, ceiling: null, borrowAgain: 15, philippines: true });
});

const page = (): HTMLElement => {
   const host = document.createElement('div');
   host.innerHTML = renderToStaticMarkup(
      createElement(
         Provider,
         { store } as never,
         createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(
               PandesalApiProvider,
               { api: createMockPandesalApi(makeWorld('off')) },
               createElement(
                  MemoryRouter,
                  { initialEntries: ['/dashboard'] },
                  createElement(ToastProvider, null, createElement(DashboardV2) as ReactElement)
               )
            )
         )
      )
   );
   return host;
};
const words = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
/** Everything on the page a person reads or hears. */
const everything = (host: HTMLElement) =>
   [
      words(host),
      ...['aria-label', 'aria-valuetext', 'title', 'alt'].flatMap((name) =>
         [...host.querySelectorAll(`[${name}]`)].map((element) => element.getAttribute(name))
      )
   ].join(' | ');
const find = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const before = (first: Element | null, second: Element | null) =>
   Boolean(first && second && first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

const { verified, noLoan, defaulted, unverified } = SAMPLE_STATES;
const LOAN = verified.dues[0].id;
const allUsed: DashboardV2Model = { ...verified, creditInUse: verified.creditLimit };
/** The server's answer about the loan on screen: it knows their top and what the loan adds, the page may show neither. */
const growthFor = (loanId: string, state: Parameters<typeof previewRepayGrowth>[0]): LimitGrowth => previewRepayGrowth(state, loanId)!;
const HIDDEN_TOP = 47;

const STATES: [string, DashboardV2Model][] = [
   ['no loan', noLoan],
   ['a loan out', verified],
   ['all used', allUsed],
   ['late', defaulted],
   ['not verified', unverified],
   ['a reward waiting', SAMPLE_STATES.rewarded]
];
const ANSWERS: [string, (model: DashboardV2Model) => LimitGrowth | null][] = [
   ['no answer', () => null],
   ...(['early', 'spin', 'same', 'full', 'used', 'top', 'grace', 'late', 'notfull'] as const).map(
      (state): [string, (model: DashboardV2Model) => LimitGrowth | null] => [state, (model) => growthFor(model.dues[0]?.id ?? LOAN, state)]
   )
];

describe('no dollar figure but the limit, what is free, the dues and the loan totals', () => {
   for (const locale of ['en', 'fil'] as const) {
      for (const [name, model] of STATES) {
         it(`${name} (${locale})`, () => {
            const mine = [
               0,
               model.creditLimit,
               Math.max(model.creditLimit - model.creditInUse, 0),
               ...model.dues.map((due) => due.amount),
               ...Object.values(model.summary)
            ]
               .filter((value): value is number => typeof value === 'number')
               .map((value) => value.toFixed(2));
            for (const [answer, growth] of ANSWERS) {
               for (const gateOpen of [true, false]) {
                  Object.assign(box, {
                     locale,
                     model,
                     gateOpen,
                     growth: growth(model),
                     ceiling: { ceiling: HIDDEN_TOP, source: 'sign_up', answered: true, mode: 'budget', step: 2 }
                  });
                  const host = page();
                  // The Shark Fighter row says what a friend who repays earns them: money for inviting, nothing about the limit.
                  const shark = host.querySelector('button[aria-label^="Shark Fighter Card"]');
                  expect(shark).not.toBeNull();
                  shark?.remove();
                  const text = everything(host);
                  const amounts = [...text.matchAll(/\$\s?([\d,]+(?:\.\d+)?)/g)].map((match) =>
                     Number(match[1].replace(/,/g, '')).toFixed(2)
                  );
                  expect(
                     amounts.filter((amount) => !mine.includes(amount)),
                     `${name} ${answer}`
                  ).toEqual([]);
                  expect(text, `${name} ${answer}`).not.toMatch(/\+\s?\$|→ ?\$|\$\d+\+/);
                  expect(text).not.toContain(String(HIDDEN_TOP));
               }
            }
         });
      }
   }
   it('the check can fail: another amount on the page is found', () => {
      Object.assign(box, { model: { ...noLoan, firstName: 'Moo $47' } });
      expect(everything(page())).toMatch(/\$47/);
   });
});

describe('what is said about the limit growing', () => {
   it('one quiet line under the pay button, with no amount, when this repayment can add something', () => {
      for (const [locale, now, onTime] of [
         [
            'en',
            'Pay now and your limit will probably be higher.',
            /^Pay (on time|[A-Z][a-z]{2} \d+.*) and your limit will probably be higher\.$/
         ],
         ['fil', 'Magbayad ngayon, malamang tataas ang limit mo.', /^Magbayad sa .+, malamang tataas ang limit mo\.$/]
      ] as const) {
         Object.assign(box, { locale, model: verified, growth: growthFor(LOAN, 'full') });
         expect(words(find(page(), 'limit-line'))).toBe(now);
         box.growth = growthFor(LOAN, 'early');
         expect(words(find(page(), 'limit-line'))).toMatch(onTime);
      }
   });
   // Late, the month used up, at the top, a small loan, not known, the gate closed: silence, never a reason.
   it.each<[string, DashboardV2Model, LimitGrowth | null, boolean]>([
      ['late', defaulted, growthFor(defaulted.dues[0].id, 'full'), true],
      ['the month is used up', verified, previewMonthGrowth('3', LOAN), true],
      ['at their top', verified, growthFor(LOAN, 'top'), true],
      ['a loan smaller than the limit', verified, growthFor(LOAN, 'notfull'), true],
      ['not known', verified, null, true],
      ['the ladder gate is closed or not read yet', verified, growthFor(LOAN, 'full'), false],
      ['no loan out', noLoan, growthFor(LOAN, 'full'), true]
   ])('nothing at all: %s', (_name, model, growth, gateOpen) => {
      for (const locale of ['en', 'fil'] as const) {
         Object.assign(box, { locale, model, growth, gateOpen });
         const host = page();
         expect(find(host, 'limit-line')).toBeNull();
         expect(words(host)).not.toMatch(/higher|tataas|grow|this month|ngayong buwan|top limit|best days|next loan|Stays the same|spin/i);
         // "Limit $15" under the dial is the only time the word is on the page.
         expect(words(host).match(/limit/gi)).toHaveLength(1);
      }
   });
   it('it never holds space: the pay block has no empty line', () => {
      Object.assign(box, { model: verified, growth: null });
      expect([...page().querySelectorAll('[data-testid="pay-block"] p')].every((line) => words(line) !== '')).toBe(true);
   });
});

describe('what to pay, and by when', () => {
   it('on time: the limit first, then the payment with its amount, its day and one gold button', () => {
      Object.assign(box, { model: verified });
      const host = page();
      const block = find(host, 'pay-block');
      expect(before(find(host, 'limit-dial'), block)).toBe(true);
      expect(block?.hasAttribute('data-late')).toBe(false);
      expect(words(block)).toContain('Next payment');
      expect(words(find(host, 'pay-by'))).toMatch(/^Pay by ?[A-Z][a-z]{2} \d+$/);
      const pay = block!.querySelectorAll('a[href="/repay"]');
      expect(pay).toHaveLength(1);
      expect(words(pay[0])).toBe(`Pay $${verified.dues[0].amount.toFixed(2)}`);
   });
   it('late: the payment stands above the limit, says pay now, and the limit is on hold', () => {
      for (const [locale, payNow, onHold, again] of [
         ['en', 'Pay now', 'On hold', 'Pay to borrow again'],
         ['fil', 'Bayaran na ngayon', 'Naka-hold', 'Magbayad para makahiram ulit']
      ] as const) {
         Object.assign(box, { locale, model: defaulted });
         const host = page();
         const block = find(host, 'pay-block');
         expect(block?.hasAttribute('data-late')).toBe(true);
         expect(before(block, find(host, 'limit-dial'))).toBe(true);
         expect(words(block)).toContain(payNow);
         expect(find(host, 'pay-by')).toBeNull();
         expect(words(host)).toContain(onHold);
         expect(words(host)).toContain(again);
         expect(find(host, 'home-available')).toBeNull();
         // The late loan leads, whatever the order the loans came in.
         const late = defaulted.dues.find((due) => due.isOverdue)!;
         expect(words(block!.querySelector('a[href="/repay"]'))).toContain(`$${late.amount.toFixed(2)}`);
      }
   });
   it('no loan: "Nothing to pay", no payment card, and one way to ask for a loan, only while it would be taken', () => {
      Object.assign(box, { model: noLoan });
      const open = page();
      expect(words(open)).toContain('Nothing to pay');
      expect(find(open, 'pay-block')).toBeNull();
      expect(find(open, 'home-request-loan')?.textContent).toBe('Request a loan');
      box.borrowAgain = null;
      const closed = page();
      expect(words(closed)).toContain('Nothing to pay');
      expect(find(closed, 'home-request-loan')).toBeNull();
      Object.assign(box, { model: verified, borrowAgain: 15 });
      expect(find(page(), 'home-request-loan')).toBeNull();
   });
   it('paid someone who pretended to be us: no pay card, and it says they do not have to pay', () => {
      box.model = { ...verified, dues: [], paidToScammer: true };
      const host = page();
      expect(find(host, 'pay-block')).toBeNull();
      expect(words(find(host, 'paid-to-scammer'))).toContain("You don't have to pay this loan");
      box.model = verified;
      expect(find(page(), 'paid-to-scammer')).toBeNull();
   });
   it('money waiting for them stands above a payment that is far away, below one that is near', () => {
      const dueIn = (daysRemaining: number): DashboardV2Model => ({ ...verified, dues: [{ ...verified.dues[0], daysRemaining }] });
      box.model = dueIn(10);
      const far = page();
      expect(before(far.querySelector('[data-stub="wallet"]'), find(far, 'pay-block'))).toBe(true);
      box.model = dueIn(2);
      const near = page();
      expect(before(find(near, 'pay-block'), near.querySelector('[data-stub="wallet"]'))).toBe(true);
   });
   it('pesos only where the borrower is likely in the Philippines', () => {
      box.model = verified;
      expect(words(find(page(), 'pay-block'))).toMatch(/≈ ₱[\d,]+/);
      box.philippines = false;
      expect(words(page())).not.toContain('₱1');
      expect(words(find(page(), 'pay-block'))).not.toContain('₱');
   });
   it('income proof that ends within 3 weeks: the date and one link, no promise', () => {
      Object.assign(box, { model: verified, ceiling: { ceiling: 35, source: 'proof', proofUntil: '2027-01-08' } });
      const text = words(page());
      expect(text).toContain('Your income proof counts until Jan 8.');
      expect(text).toContain('Send new proof');
      expect(text).not.toMatch(/keep growing/);
      box.ceiling = { ceiling: 35, source: 'proof', proofUntil: '2027-03-08' };
      expect(words(page())).not.toContain('income proof');
   });
});

describe('the limit dial on the home', () => {
   const dial = (over: Partial<DashboardV2Model>, props: Partial<Parameters<typeof HomeLimitDial>[0]> = {}) => {
      const host = document.createElement('div');
      host.innerHTML = renderToStaticMarkup(
         createElement(HomeLimitDial, {
            model: { ...verified, ...over },
            copy: homeCopy('en'),
            onVerify: () => undefined,
            onRequest: null,
            nothingToPay: false,
            ...props
         })
      );
      return host;
   };
   const fraction = (host: HTMLElement) => find(host, 'limit-dial')?.getAttribute('data-fraction');
   it('it drains as they borrow and ends at the limit they have', () => {
      expect(fraction(dial({ creditLimit: 20, creditInUse: 0 }))).toBe('1.000');
      expect(fraction(dial({ creditLimit: 20, creditInUse: 5 }))).toBe('0.750');
      expect(fraction(dial({ creditLimit: 20, creditInUse: 20 }))).toBe('0.000');
      // More in use than the limit (the limit was lowered): empty, never below.
      const over = dial({ creditLimit: 15, creditInUse: 20 });
      expect(fraction(over)).toBe('0.000');
      expect(words(find(over, 'home-available'))).toBe('$0');
      expect(words(over)).toContain('Limit $15');
   });
   it('a meter for a screen reader; the "about" button keeps its own name', () => {
      const host = dial({ creditLimit: 20, creditInUse: 5 });
      const meter = host.querySelector('[role="meter"]')!;
      expect([meter.getAttribute('aria-valuemin'), meter.getAttribute('aria-valuenow'), meter.getAttribute('aria-valuemax')]).toEqual([
         '0',
         '15',
         '20'
      ]);
      expect(meter.getAttribute('aria-valuetext')).toBe('$15 available of your $20 limit');
      const about = host.querySelector('button[aria-label="About your limit"]')!;
      expect(about.closest('[role="meter"]')).toBeNull();
      expect(about.closest('[aria-hidden="true"]')).toBeNull();
      expect(about.getAttribute('aria-expanded')).toBe('false');
   });
   it('not verified: no number at all, one button', () => {
      const host = dial({ isVerified: false, creditLimit: 0, creditInUse: 0, dues: [] });
      expect(words(host)).toBe('No limit yetGet verified');
      expect(host.querySelector('[role="meter"]')).toBeNull();
      expect(host.querySelectorAll('button')).toHaveLength(1);
   });
});

describe('the rest of the home', () => {
   it('one card: a milestone, all milestones, loan totals, insights; one next milestone, not the whole list', () => {
      box.model = verified;
      const host = page();
      const text = words(host);
      for (const part of ['All milestones', 'My loans', `Active $${verified.summary.active.toFixed(2)}`, 'My insights'])
         expect(text).toContain(part);
      expect(host.querySelectorAll('[data-testid="more-milestone"]')).toHaveLength(1);
      expect(host.querySelector('[data-tour-target="dashboard-milestones-heading"]')).not.toBeNull();
      expect(host.querySelector('[data-tour-target="dashboard-credit-level"]')).not.toBeNull();
      expect(host.querySelector('[data-tour-target="dashboard-trust-score-heading"]')).not.toBeNull();
   });
   it('every line has words in both languages, and none names a tier, a score or a bet', () => {
      const flat = (locale: 'en' | 'fil') =>
         Object.entries(homeCopy(locale)).flatMap(([key, value]) =>
            typeof value === 'object' && 'title' in value
               ? [
                    [key, value.title],
                    [key, value.body]
                 ]
               : typeof value === 'object'
                 ? [
                      [key, value.window('Dec 24')],
                      [key, value.now],
                      [key, value.onTime]
                   ]
                 : [[key, typeof value === 'function' ? (value as (...args: string[]) => string)('2', '3') : value]]
         );
      expect(flat('fil').map(([key]) => key)).toEqual(flat('en').map(([key]) => key));
      for (const [key, line] of [...flat('en'), ...flat('fil')]) {
         expect(line, key).toBeTruthy();
         expect(line, key).not.toMatch(/\b(tier|score|bet|gambl\w*|wallet|this month|next limit)\b/i);
      }
   });
});

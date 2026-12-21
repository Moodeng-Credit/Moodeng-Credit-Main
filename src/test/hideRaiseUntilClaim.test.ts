import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/test/showRaiseAmounts';

import { growthPaced, hideWaitingRaise } from '@/lib/limitGrowth';
import { previewMonthGrowth, previewPaidGrowth, previewRepayGrowth } from '@/lib/limitGrowthPreview';
import { getLimitClaimCardView } from '@/views/dashboard-v2/components/LimitClaimCard';
import { showMonthBar } from '@/views/dashboard-v2/components/MonthGrowthBar';
import PaidCarousel, { getLimitStreakView } from '@/views/repay/PaidCarousel';
import PaidGrowthCard from '@/views/repay/PaidGrowthCard';
import { getRepayGrowthView } from '@/views/repay/RepayGrowthChoice';

// George, 2026-12-17: a borrower never sees how much a raise is before they tap "Claim" (or spin). Nothing on the
// claim card, the paid screen or the month bar may say it or let them work it out. Made-up numbers.

const state = { locale: 'en', claims: { total: 2, sureWaiting: false } as Record<string, unknown> };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: state.locale }) }));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: () => ({ claims: state.claims, known: true }),
   useClaimLimitIncrease: () => ({ isPending: false, isError: false, mutate: () => undefined })
}));
vi.mock('@/hooks/useRefreshLimitClaims', () => ({ useRefreshLimitClaims: () => () => undefined }));
vi.mock('@/views/pandesal/entry', () => ({ TradePandesalLink: () => null }));

const MONEY = /\$\s*\d|₱\s*\d/;
const LANGS = ['en', 'fil'] as const;
beforeEach(() => {
   state.locale = 'en';
   state.claims = { total: 2, sureWaiting: false };
});

describe('the claim card says no amount before the tap', () => {
   const base = { total: 7, claimedLimit: null, busy: false, failed: false };
   const parts = { income: true, history: false, bill: false, incomeKind: 'payslip' as const };
   const states: Record<string, Partial<Parameters<typeof getLimitClaimCardView>[0]>> = {
      claim: {},
      busy: { busy: true },
      failed: { failed: true },
      'proof to send': { proof: 'send' },
      'three proofs': { proof: 'send', parts },
      reading: { proof: 'checking' },
      overdue: { wait: { reason: 'overdue', remaining: 7 } },
      hold: { wait: { reason: 'hold', remaining: 7 } },
      ceiling: { wait: { reason: 'ceiling', remaining: 7 } },
      'proof after the tap': { wait: { reason: 'proof', remaining: 7 } }
   };
   it.each(Object.entries(states))('%s', (_name, over) => {
      for (const locale of LANGS) {
         const view = getLimitClaimCardView({ ...base, ...over, locale });
         expect(view.kind).not.toBe('none');
         expect(JSON.stringify(view)).not.toMatch(MONEY);
      }
   });
   it('after the tap the new limit shows; what still waits has no number', () => {
      for (const locale of LANGS) {
         const view = getLimitClaimCardView({ ...base, claimedLimit: 25, wait: { reason: 'ceiling', remaining: 7 }, locale });
         expect(view).toMatchObject({ kind: 'claimed', line: expect.stringContaining('$25') });
         expect(view.kind === 'claimed' ? view.rest : '$1').not.toMatch(MONEY);
      }
   });
});

describe('the paid screen', () => {
   const card = (param: string, locale: string) => {
      const p = previewPaidGrowth(param)!;
      state.locale = locale;
      return renderToStaticMarkup(
         createElement(PaidGrowthCard, { growth: p.growth, paid: p.repayGrowth, flags: p.levelUp, locale, enabled: true })
      );
   };
   it.each(['one', 'full', 'grace'])('%s: no amount and no month bar while the raise waits', (param) => {
      for (const locale of LANGS) {
         const html = card(param, locale);
         expect(html).toContain(locale === 'en' ? 'Claim' : 'Kunin');
         expect(html).not.toMatch(MONEY);
      }
   });
   it('proof still missing, or not now: no amount either', () => {
      for (const locale of LANGS) {
         for (const proof of ['send', 'checking']) {
            state.claims = { total: 2, sureWaiting: false, proof };
            expect(card('full', locale)).not.toMatch(MONEY);
         }
      }
   });
   it('a raise that is already on the limit still says the new limit', () => {
      expect(card('auto', 'en')).toContain('$17');
   });
   it('the every-3rd extra, once earned: a tick instead of the amount', () => {
      const slide = (param: string, locale: string) =>
         renderToStaticMarkup(
            createElement(PaidCarousel, {
               slides: ['limitStreak'],
               limitStreak: getLimitStreakView(previewPaidGrowth(param)!.growth, locale),
               spin: null,
               isPreview: true,
               locale
            })
         );
      for (const locale of LANGS) expect(slide('full', locale)).not.toMatch(MONEY);
   });
});

describe('the month numbers while a raise waits (hideWaitingRaise)', () => {
   it('no month bar and no totals; what the open loan can earn stays', () => {
      const month = previewMonthGrowth('1', 'loan-1')!;
      expect(showMonthBar(month)).toBe(true);
      const hidden = hideWaitingRaise(month, true);
      expect(showMonthBar(hidden)).toBe(false);
      expect(growthPaced(hidden)).toBe(true);
      expect(hidden.openLoan).toBe(month.openLoan);
   });
   it('Repay: the chip keeps its words without the total; month-used and top notes wait', () => {
      const view = (param: string) =>
         getRepayGrowthView({
            growth: hideWaitingRaise(previewRepayGrowth(param, 'loan-1')!, true),
            paysInFull: true,
            loanId: 'loan-1',
            locale: 'en'
         });
      expect(view('full')).toEqual({ kind: 'chip', state: 'full', text: '🎁 Pay today: limit +$2' });
      expect(view('used')).toBeNull();
      expect(view('top')).toBeNull();
   });
   it('nothing waiting: unchanged', () => {
      const month = previewMonthGrowth('1', 'loan-1')!;
      expect(hideWaitingRaise(month, false)).toBe(month);
   });
});

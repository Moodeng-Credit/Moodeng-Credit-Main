import { createElement, type FunctionComponent } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FeeDiscountLine } from '@/components/feeDiscount/FeeDiscountLine';

import { whichLoanView } from '@/lib/whichLoan';
import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { ShowIncomeCardView } from '@/views/dashboard-v2/components/ShowIncomeCard';
import { getLostSpinView, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';

// Cards v2 ships dark behind VITE_CARDS_V2. These snapshots were taken on the base branch
// (release/tiers-data-games 557c63aac) BEFORE any cards v2 code existed: with the flag unset or 'false', every
// screen must render exactly this markup. Made-up numbers.

const state = { locale: 'en', claims: { total: 0, sureWaiting: false }, pending: false, failed: false };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: state.locale }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => true }));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: () => ({ claims: state.claims, known: true }),
   useClaimLimitIncrease: () => ({ isPending: state.pending, isError: state.failed, mutate: () => undefined })
}));
vi.mock('@/hooks/useLimitCeiling', () => ({
   useLimitCeilingState: () => ({ ceiling: null, known: true }),
   useLimitCeiling: () => null,
   LIMIT_CEILING_QUERY_KEY: ['my-limit-ceiling']
}));

const html = (type: unknown, props: Record<string, unknown> = {}) =>
   renderToStaticMarkup(createElement(type as FunctionComponent<Record<string, unknown>>, props));

afterEach(() => {
   vi.unstubAllEnvs();
   Object.assign(state, { locale: 'en', claims: { total: 0, sureWaiting: false }, pending: false, failed: false });
});

const FLAG_OFF = ['unset', 'false'] as const;

describe.each(FLAG_OFF)('cards v2 flag %s: today’s markup', (flag) => {
   const setFlag = () => {
      if (flag === 'false') vi.stubEnv('VITE_CARDS_V2', 'false');
   };

   it('limit claim card: claim, busy + error, nothing waiting', () => {
      setFlag();
      state.claims = { total: 3, sureWaiting: false };
      expect(html(LimitClaimCard)).toMatchSnapshot('claim');
      state.pending = true;
      state.failed = true;
      state.locale = 'fil';
      expect(html(LimitClaimCard)).toMatchSnapshot('claim busy fil');
      state.claims = { total: 0, sureWaiting: false };
      expect(html(LimitClaimCard)).toBe('');
   });

   it('spin wheel: first ladder, own slices, lost without slices, bonus only', () => {
      setFlag();
      expect(html(LimitSpinWheel, { amount: 3, toLimit: 18, ceiling: 35 })).toMatchSnapshot('first ladder');
      expect(
         html(LimitSpinWheel, {
            amount: 2,
            toLimit: 17,
            ceiling: 25,
            sliceValues: tierWheelSlices([1, 2], 2),
            teaser: false,
            sharkOffer: false
         })
      ).toMatchSnapshot('own slices');
      const lost = getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, locale: 'en' });
      expect(html(LimitSpinWheel, { amount: 0, toLimit: 15, lost })).toMatchSnapshot('lost no wheel');
      expect(html(LimitSpinWheel, { amount: 0, bonus: 1, toLimit: 16, ceiling: 35 })).toMatchSnapshot('bonus only');
   });

   it('fee discount line', () => {
      setFlag();
      expect(html(FeeDiscountLine, { amount: 20, total: 22, discount: 1 })).toMatchSnapshot('fee line');
      expect(html(FeeDiscountLine, { amount: 20, total: 22, discount: 0 })).toBe('');
   });

   it('which loan card: grow, spin, top', () => {
      setFlag();
      for (const full of ['grow', 'spin', 'top'] as const) {
         expect(html(WhichLoanCard, { view: whichLoanView({ amount: 20, full }, 'en'), onChoose: () => undefined })).toMatchSnapshot(full);
      }
   });

   it('next loan card at the ceiling, and the income card', () => {
      setFlag();
      expect(html(NextLoanCard, { dues: [], limit: 35, nextLimit: 45, atCeiling: true, ceiling: 35 })).toMatchSnapshot('at ceiling');
      expect(
         renderToStaticMarkup(
            createElement(MemoryRouter, null, createElement(ShowIncomeCardView, { language: 'en', onLater: () => undefined }))
         )
      ).toMatchSnapshot('income card');
   });
});

import { createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';

import { getIncomeNextLimit } from '@/config/creditTiers';
import * as staging from '@/config/creditTiersStaging';
import { evaluateCreditProgression as evaluateLive } from '@/lib/creditLeveling';
import { evaluateCreditProgression as evaluateStaging } from '@/lib/creditLevelingStaging';
import { isLadderLiveAnswer, LIMIT_NOTICE_QUERY_KEY, useLadderLive } from '@/lib/ladderGate';

// Switches-off review 2026-11-30 (V1): with the ladder gate CLOSED the server grows limits with staging's
// code. The home then says nothing about the limit growing (borrowerHome.test.ts, 'the ladder gate is closed'); what
// the page still works out from staging's numbers ("at the top") is checked here. The oracle is staging's own function
// (src/config/creditTiersStaging.ts, a word-for-word copy of origin/staging's creditTiers.ts); the expected
// numbers below are the ones the switches-off browser run saw on today's website (REPORT.md, V1 table).

const OCT = '2026-10-15T00:00:00+07:00'; // joined Oct 2026 (Track B)
const OCT1 = '2026-10-01T00:00:00+07:00';
const SEPT = '2026-09-15T00:00:00+07:00'; // joined Sept 2026 (Track A on staging; not legacy in the release)
const AUG = '2026-08-01T00:00:00+07:00'; // legacy joiner
const FUNDED_SPIN = '2026-11-29T10:00:00+07:00'; // from INCOME_LADDER_FROM
const FUNDED_OLD = '2026-11-10T10:00:00+07:00'; // before the Nov 14 switch

describe('ladder gate signal (my_limit_notice)', () => {
   it('is open only when the answer carries a boolean "late" (the ladder body); anything else is closed', () => {
      expect(isLadderLiveAnswer({ show: false, late: false })).toBe(true);
      expect(isLadderLiveAnswer({ show: true, limit: 20, since: null, late: true, late_since: null })).toBe(true);
      // staging's body never sends "late"; errors, nulls and odd shapes are closed
      expect(isLadderLiveAnswer({ show: false })).toBe(false);
      expect(isLadderLiveAnswer({ show: true, limit: 15, since: '2026-11-20' })).toBe(false);
      expect(isLadderLiveAnswer({ show: false, late: 'false' })).toBe(false);
      expect(isLadderLiveAnswer(null)).toBe(false);
      expect(isLadderLiveAnswer(undefined)).toBe(false);
      expect(isLadderLiveAnswer('late')).toBe(false);
   });
});

describe('useLadderLive: signed out never calls my_limit_notice', () => {
   it('reads closed and leaves the query disabled with no signed-in user, even with an open answer cached', () => {
      const client = new QueryClient();
      client.setQueryData(LIMIT_NOTICE_QUERY_KEY, { show: false, late: false });
      let seen: boolean | null = null;
      const Probe = () => {
         seen = useLadderLive();
         return null;
      };
      const store = { getState: () => ({ auth: { user: { id: '' } } }), subscribe: () => () => undefined, dispatch: (a: unknown) => a };
      renderToStaticMarkup(createElement(Provider, { store: store as never, children: createElement(QueryClientProvider, { client }, createElement(Probe)) }));
      expect(seen).toBe(false);
      const signedIn = { ...store, getState: () => ({ auth: { user: { id: 'u1' } } }) };
      renderToStaticMarkup(createElement(Provider, { store: signedIn as never, children: createElement(QueryClientProvider, { client }, createElement(Probe)) }));
      expect(seen).toBe(true);
   });
});

describe('gate closed: the next limit is staging\'s for every borrower', () => {
   // [limit, ceiling, joinedAt, open full-limit loan fundedAt, what today's website shows]
   const table: [number, number | null, string, string | null, number][] = [
      [20, 35, OCT, null, 22], // low income: Limit Spin minimum
      [20, 35, OCT, FUNDED_SPIN, 22],
      [20, 35, OCT, FUNDED_OLD, 35], // pre-Nov-14 loan: the promised old step ($40), capped by the ceiling
      [33, 35, OCT, null, 35],
      [35, 35, OCT, null, 35],
      [40, 60, OCT1, null, 45], // joined 2026-10-01, $40 → $45
      [40, 60, OCT1, FUNDED_SPIN, 45],
      [40, 60, SEPT, null, 60], // Sept joiner: old ladder
      [20, 60, SEPT, null, 40],
      [20, 60, AUG, null, 40],
      [15, 60, OCT, null, 25],
      [15, null, OCT, null, 25],
      [20, 60, OCT, FUNDED_OLD, 40], // pre-switch loan keeps the promised old step
      [60, 140, AUG, null, 80],
      [130, 140, OCT, null, 135]
   ];
   it.each(table)('limit %s, ceiling %s, joined %s, funded %s → %s', (limit, ceiling, joined, funded, expected) => {
      expect(staging.getIncomeNextLimit(limit, ceiling, joined, funded)).toBe(expected);
   });

   it('the gate-open function differs for the report\'s borrowers (so the closed path is what restores them)', () => {
      expect(getIncomeNextLimit(20, 35, OCT, null)).toBe(30);
      expect(getIncomeNextLimit(40, 60, OCT1, null)).toBe(50);
      expect(getIncomeNextLimit(40, 60, SEPT, null)).toBe(50);
   });

   it('staging still lets a LATE full-limit repayment grow the limit (the server does too while closed); the open rule does not', () => {
      const input = {
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 22,
         totalRepaymentAmount: 22,
         loanAmount: 20,
         dueDate: '2026-11-20T00:00:00+08:00',
         dueTimezone: 'Asia/Manila',
         paidAt: '2026-11-25T10:00:00+08:00',
         fundedAt: '2026-10-21T10:00:00+08:00',
         joinedAt: OCT
      };
      expect(evaluateStaging(input).shouldLevelUp).toBe(true);
      expect(evaluateLive(input).shouldLevelUp).toBe(false);
   });
});

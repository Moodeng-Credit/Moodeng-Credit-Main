import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EarlyPayerMedal } from '@/components/feeDiscount/EarlyPayerMedal';

import '@/test/showRaiseAmounts';
import LimitSpinPrompt from '@/views/dashboard-v2/components/LimitSpinPrompt';
import { AffiliateUnlockedCard } from '@/views/referral/AffiliateUnlockedCard';

// Cards v2 ships dark behind VITE_CARDS_V2. These snapshots were taken on the base branch
// (release/tiers-data-games 557c63aac) BEFORE any cards v2 code existed: with the flag unset or 'false', the
// spin countdown, the "Spread the word" card and the Early Payer medal must render exactly this markup.
// Made-up numbers.

const queries: Record<string, unknown> = {};
// (the real module for the rest: the Pandesal entry points, merged in the same release, make a QueryClient)
vi.mock('@tanstack/react-query', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@tanstack/react-query')>()),
   useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => {
      const key = String(queryKey[0]) + (queryKey[1] ? `/${String(queryKey[1])}` : '');
      return { data: queries[key], isError: false, isFetchedAfterMount: true };
   },
   useQueryClient: () => ({ invalidateQueries: async () => undefined })
}));
vi.mock('react-redux', () => ({
   useDispatch: () => () => undefined,
   useSelector: (pick: (state: unknown) => unknown) => pick({ auth: { user: { id: 'user-1' } } })
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => () => undefined }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/hooks/useLimitCeiling', () => ({
   useLimitCeilingState: () => ({ ceiling: { ceiling: 35, mode: 'step' }, known: true }),
   LIMIT_CEILING_QUERY_KEY: ['my-limit-ceiling']
}));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: () => ({ claims: { total: 0, sureWaiting: false }, known: true }),
   useClaimLimitIncrease: () => ({ isPending: false, isError: false, mutate: () => undefined }),
   LIMIT_CLAIMS_QUERY_KEY: ['my-limit-claims']
}));
vi.mock('@/hooks/useFriendReferrals', () => ({
   useFriendReferrals: () => ({ inviteCode: 'SAMPLE123', rewards: { streak: { current: 2 } } })
}));
const fee = vi.fn();
vi.mock('@/lib/feeDiscountApi', () => ({ fetchMyFeeDiscount: () => fee() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) }),
   isSupabaseBrowserConfigured: () => true
}));

const FIXED_NOW = Date.parse('2026-12-01T02:00:00Z');

beforeEach(() => {
   for (const key of Object.keys(queries)) delete queries[key];
});
afterEach(() => {
   vi.unstubAllEnvs();
   vi.useRealTimers();
});

describe.each(['unset', 'false'] as const)('cards v2 flag %s: today’s markup', (flag) => {
   const setFlag = () => {
      if (flag === 'false') vi.stubEnv('VITE_CARDS_V2', 'false');
   };

   it('spin countdown (resting)', () => {
      setFlag();
      vi.useFakeTimers();
      vi.setSystemTime(FIXED_NOW);
      queries['my-unseen-limit-spin'] = null;
      queries['my-next-limit-spin'] = { unlocks_at: '2026-12-04T00:00:00Z' };
      expect(renderToStaticMarkup(createElement(LimitSpinPrompt))).toMatchSnapshot('countdown');
   });

   it('spread the word card', () => {
      setFlag();
      queries['friend-referrals/interest-refunds'] = {
         isAffiliate: true,
         stamps: 3,
         bonusEvery: 10,
         bonusUsd: 20,
         rewardUsd: 2,
         friends: []
      };
      expect(renderToStaticMarkup(createElement(AffiliateUnlockedCard))).toMatchSnapshot('affiliate');
   });

   it('early payer medal', async () => {
      setFlag();
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      fee.mockResolvedValue({ enabled: true, earned_at: new Date().toISOString(), earned_amount: 1 });
      const container = document.createElement('div');
      document.body.appendChild(container);
      let root: Root | null = null;
      await act(async () => {
         root = createRoot(container);
         root.render(createElement(EarlyPayerMedal));
      });
      await act(async () => {
         await Promise.resolve();
      });
      expect(container.innerHTML).toMatchSnapshot('medal');
      act(() => (root as Root | null)?.unmount());
      container.remove();
   });
});

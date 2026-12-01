import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EarlyPayerMedal } from '@/components/feeDiscount/EarlyPayerMedal';

import LimitSpinPrompt from '@/views/dashboard-v2/components/LimitSpinPrompt';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { AffiliateUnlockedCard } from '@/views/referral/AffiliateUnlockedCard';

// The cards v2 hooks inside today's components, with VITE_CARDS_V2=true: the countdown becomes B3, the
// "Spread the word" card becomes D1 (only for borrowers whose friends can earn them money), the medal C1, and
// "Your next loan" drops its at-ceiling note (the dashboard shows A2/B4 instead). Made-up numbers.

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
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => true }));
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
   vi.stubEnv('VITE_CARDS_V2', 'true');
});
afterEach(() => {
   vi.unstubAllEnvs();
   vi.useRealTimers();
});

describe('cards v2 hooks, flag on', () => {
   it('the countdown is the resting card, with the same date and today’s bonus line', () => {
      vi.useFakeTimers();
      vi.setSystemTime(FIXED_NOW);
      queries['my-unseen-limit-spin'] = null;
      queries['my-next-limit-spin'] = { unlocks_at: '2026-12-04T00:00:00Z' };
      const html = renderToStaticMarkup(createElement(LimitSpinPrompt));
      expect(html).toContain('data-testid="limit-spin-countdown"');
      expect(html).toContain('data-testid="cards2-chalk"');
      expect(html).toContain('Earn a bonus for it while you wait');
      expect(html).not.toContain('🎡');
   });

   it('the spin is its own painted card: no white frame around it', () => {
      queries['my-unseen-limit-spin'] = { id: 'spin-1', drawn: 3, from_limit: 15, to_limit: 18, kind: null };
      const html = renderToStaticMarkup(createElement(LimitSpinPrompt));
      expect(html).toContain('data-testid="cards2-wheel"');
      expect(html).not.toContain('bg-white px-4 py-5');
   });

   it('the earn card for a borrower who can be paid; nothing for one who can’t yet', () => {
      queries['friend-referrals/interest-refunds'] = {
         isAffiliate: true,
         stamps: 13,
         bonusEvery: 10,
         bonusUsd: 20,
         rewardUsd: 2,
         friends: []
      };
      const html = renderToStaticMarkup(createElement(AffiliateUnlockedCard));
      expect(html).toContain('data-testid="cards2-earn"');
      expect(html).toContain('/invite/SAMPLE123');
      // 13 stamps on cards of 10: 3 on this card.
      expect(html.split('class="stamps"')[2]?.match(/<li class="on"/g)?.length).toBe(3);
      queries['friend-referrals/interest-refunds'] = { isAffiliate: false, stamps: 0, friends: [] };
      expect(renderToStaticMarkup(createElement(AffiliateUnlockedCard))).toBe('');
   });

   it('the medal is card C1 with the server’s earned amount', async () => {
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
      expect(container.querySelector('[data-testid="early-payer-medal"]')?.className).toContain('medalc');
      expect(container.textContent).toContain('−$1');
      act(() => (root as Root | null)?.unmount());
      container.remove();
   });

   it('"Your next loan" leaves the at-ceiling note to the at-top card', () => {
      const html = renderToStaticMarkup(createElement(NextLoanCard, { dues: [], limit: 35, nextLimit: 45, atCeiling: true, ceiling: 35 }));
      expect(html).toContain('data-testid="next-loan-card"');
      expect(html).not.toContain('href="/documents"');
   });
});

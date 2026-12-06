import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { type LimitGrowth, parseLimitGrowth } from '@/lib/limitGrowth';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';

/**
 * "+$1 per on-time repayment" (spec design-plus-one §0): the ONE gate for every new limit-growth screen.
 * Reads public.my_limit_growth(p_loan) (migration 20261206190000). Answers the parsed growth only when the
 * server says `on: true`; missing, loading, errored, or `on: false` (tier 1, legacy joiners, Indonesia, switch
 * off) = null, and every screen renders exactly as before.
 *
 * Query key ['my-limit-growth', userId, loanId]: invalidate with the prefix LIMIT_GROWTH_QUERY_KEY after a
 * repayment (confirmLoanPayment) and after a claim (claim_limit_increase).
 */
export const LIMIT_GROWTH_QUERY_KEY = ['my-limit-growth'] as const;

/** A growth answer that turns the new screens on (pure). */
export const growthOn = (growth: LimitGrowth | null | undefined): growth is LimitGrowth => Boolean(growth && growth.on === true);

export const useLimitGrowth = ({
   enabled,
   loanId = null,
   preview
}: {
   enabled: boolean;
   /** The loan the screen is about (Repay: the picked loan). Null = the loan due first. */
   loanId?: string | null;
   /** Sample screens: this answer instead of a read (undefined = read the server). */
   preview?: LimitGrowth | null;
}): LimitGrowth | null => {
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const { data } = useQuery({
      queryKey: [...LIMIT_GROWTH_QUERY_KEY, userId, loanId ?? null],
      queryFn: async (): Promise<LimitGrowth> => {
         const { data: raw, error } = await getSupabaseBrowserClient().rpc('my_limit_growth', loanId ? { p_loan: loanId } : {});
         if (error) throw error;
         return parseLimitGrowth(raw);
      },
      enabled: enabled && preview === undefined && Boolean(userId),
      retry: false,
      staleTime: 60_000
   });
   if (preview !== undefined) return growthOn(preview) ? preview : null;
   if (!enabled) return null;
   return growthOn(data) ? data : null;
};

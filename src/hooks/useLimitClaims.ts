import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDispatch } from 'react-redux';

import { LIMIT_CEILING_QUERY_KEY } from '@/hooks/useLimitCeiling';
import { PACE_QUERY_KEY } from '@/hooks/usePace';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import { type LimitClaims, parseClaimResult, parseLimitClaims } from '@/views/dashboard-v2/limitSpinDisplay';

/**
 * Raises the borrower has EARNED and not claimed yet (spec 6p; public.my_limit_claims, migration
 * 20261129100000). The server writes a waiting row for every earned raise; the stored limit only moves when
 * they tap "Claim" (public.claim_limit_increase, safe to tap twice). The total is the server's: nothing here
 * works out an amount.
 *
 * A failed read (the function is not deployed yet, the network) is "nothing waiting": the card stays hidden
 * and the screens keep their old presentation. One try, no retries: a missing function must not be asked
 * again and again. When claims are switched off on the server nothing is ever waiting, so nothing shows.
 */
export const LIMIT_CLAIMS_QUERY_KEY = ['my-limit-claims'] as const;

const NOTHING: LimitClaims = { total: 0, sureWaiting: false };

const limitClaimsQuery = (enabled: boolean) => ({
   queryKey: LIMIT_CLAIMS_QUERY_KEY,
   queryFn: async (): Promise<LimitClaims> => {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_limit_claims');
      if (error) throw error;
      return parseLimitClaims(data);
   },
   enabled,
   retry: false,
   // A raise is earned on the server (a repayment, a spin, the game): always ask when a screen opens.
   staleTime: 0
});

/** `known` is false until a read has answered (or while it failed): don't say a limit moved, or didn't, on a guess. */
export const useLimitClaims = (enabled: boolean): { claims: LimitClaims; known: boolean } => {
   const { data, isError } = useQuery(limitClaimsQuery(enabled));
   return { claims: data ?? NOTHING, known: enabled && data !== undefined && !isError };
};

/**
 * The "Claim" tap: every waiting raise moves onto their limit. Answers the new limit, or null when nothing
 * was claimed (already claimed in another tab): then there is nothing to celebrate, only a fresh read.
 * Afterwards everything that shows the limit is read again: what is waiting, the ceiling answer (what is
 * left of the month), the usable limit (my_pace) and the account itself.
 */
export const useClaimLimitIncrease = () => {
   const queryClient = useQueryClient();
   const dispatch = useDispatch<AppDispatch>();
   return useMutation({
      mutationFn: async (): Promise<{ claimed: number; newLimit: number } | null> => {
         const { data, error } = await getSupabaseBrowserClient().rpc('claim_limit_increase');
         if (error) throw error;
         return parseClaimResult(data);
      },
      retry: false,
      // The server answered: nothing is waiting any more (also when another tab had claimed it first). Shown
      // at once, so the button can't be tapped again while the fresh read is on its way.
      onSuccess: () => {
         queryClient.setQueryData(LIMIT_CLAIMS_QUERY_KEY, NOTHING);
      },
      onSettled: () => {
         void queryClient.invalidateQueries({ queryKey: LIMIT_CLAIMS_QUERY_KEY });
         void queryClient.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY });
         void queryClient.invalidateQueries({ queryKey: PACE_QUERY_KEY });
         void dispatch(fetchUser());
      }
   });
};

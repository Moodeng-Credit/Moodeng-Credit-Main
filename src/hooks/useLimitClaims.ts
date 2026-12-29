import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDispatch } from 'react-redux';

import { LIMIT_CEILING_QUERY_KEY } from '@/hooks/useLimitCeiling';
import { PACE_QUERY_KEY, paceQueryOptions } from '@/hooks/usePace';

import { capUsableLimit } from '@/lib/pace';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import { type ClaimResult, type LimitClaims, parseClaimResult, parseLimitClaims } from '@/views/dashboard-v2/limitSpinDisplay';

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

/**
 * `known` is false until a read has answered (or while it failed): don't say a limit moved, or didn't, on a guess.
 * `settled` is true once there is nothing to wait for: it answered, it failed, or it is off.
 */
export const useLimitClaims = (enabled: boolean): { claims: LimitClaims; known: boolean; settled: boolean } => {
   const { data, isError } = useQuery(limitClaimsQuery(enabled));
   return { claims: data ?? NOTHING, known: enabled && data !== undefined && !isError, settled: !enabled || data !== undefined || isError };
};

/**
 * What is waiting after the server answered a "Claim" tap (pure, for tests). Whatever the server says still
 * waits stays on screen (a refused or partly claimed raise is never lost from view); nothing left = nothing
 * waiting, at once, so the button can't be tapped again while the fresh read is on its way. An answer that
 * can't be read changes nothing: the fresh read decides.
 */
export const claimsAfterClaim = (before: LimitClaims | undefined, result: ClaimResult | null): LimitClaims | undefined => {
   if (!result) return before;
   // (the saved +$1 count is not changed by a claim: keep it until the fresh read)
   const banked = before?.banked ? { banked: before.banked } : {};
   // What the server just said about their income proof wins; without a word on it, what was known stays.
   const proofNow = result.waiting === 'proof' ? (result.proof ?? 'send') : result.claimed > 0 ? undefined : before?.proof;
   const partsNow = result.waiting === 'proof' ? (result.parts ?? before?.parts) : result.claimed > 0 ? undefined : before?.parts;
   const proof = proofNow ? { proof: proofNow, ...(partsNow ? { parts: partsNow } : {}) } : {};
   return result.remaining > 0
      ? { total: result.remaining, sureWaiting: before?.sureWaiting ?? false, ...banked, ...proof }
      : { ...NOTHING, ...banked };
};

/**
 * The limit to SHOW after a claim (review 2026-11-30, S10): the limit the server answered, cut to the usable
 * limit when the pace engine holds it lower (capUsableLimit, the rule every other screen uses), so the card
 * says the same number as the rest of the dashboard. `paceLimit` must come from a read made AFTER the claim:
 * an answer from before it holds the old usable limit and would hide the raise. No pace answer = the claim's
 * own number. Nothing claimed = unchanged.
 */
export const withUsableLimit = (result: ClaimResult, paceLimit: number | null | undefined): ClaimResult =>
   result.claimed > 0 && result.newLimit !== null ? { ...result, newLimit: capUsableLimit(result.newLimit, paceLimit) } : result;

/**
 * The "Claim" tap: every waiting raise moves onto their limit. Answers what the server said: how much was
 * claimed and the new limit to show (the usable one, withUsableLimit), what still waits, and why
 * (parseClaimResult); null when it can't be read.
 * Nothing claimed and nothing waiting (already claimed in another tab): nothing to celebrate, only a fresh read.
 * Afterwards everything that shows the limit is read again: what is waiting, the ceiling answer (what is
 * left of the month), the usable limit (my_pace) and the account itself.
 */
export const useClaimLimitIncrease = () => {
   const queryClient = useQueryClient();
   const dispatch = useDispatch<AppDispatch>();
   return useMutation({
      mutationFn: async (): Promise<ClaimResult | null> => {
         const { data, error } = await getSupabaseBrowserClient().rpc('claim_limit_increase');
         if (error) throw error;
         const result = parseClaimResult(data);
         if (!result || !(result.claimed > 0)) return result;
         // Something landed: read the usable limit again NOW (never a cached answer from before the claim),
         // and answer with the number the rest of the dashboard will show. The button says "One moment…"
         // until both are done. A failed read is null: the claim's own number is shown.
         const pace = await queryClient.fetchQuery({ ...paceQueryOptions(true), staleTime: 0 }).catch(() => null);
         return withUsableLimit(result, pace?.limit);
      },
      retry: false,
      // The server answered: show at once what it says still waits (claimsAfterClaim).
      onSuccess: (result) => {
         queryClient.setQueryData<LimitClaims>(LIMIT_CLAIMS_QUERY_KEY, (before) => claimsAfterClaim(before, result));
      },
      onSettled: () => {
         void queryClient.invalidateQueries({ queryKey: LIMIT_CLAIMS_QUERY_KEY });
         void queryClient.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY });
         void queryClient.invalidateQueries({ queryKey: PACE_QUERY_KEY });
         void dispatch(fetchUser());
      }
   });
};

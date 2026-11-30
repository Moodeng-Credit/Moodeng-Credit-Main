import { useCallback } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { fetchMyPace, type PaceInfo } from '@/lib/pace';

/**
 * The signed-in borrower's usable limit and quest (public.my_pace, spec 6f). Same shape as useLimitCeiling,
 * with three differences the server needs: my_pace() WRITES (it saves their state when they look), so it is
 * always asked again on mount and never cached across a repayment (PACE_QUERY_KEY, invalidated by Repay and
 * after a quest); and a failed read (old database without the function, network) is an answer, null, never
 * an error: every screen then falls back silently to today's numbers.
 */
export const PACE_QUERY_KEY = ['my-pace'] as const;

export const paceQueryOptions = (enabled: boolean) => ({
   queryKey: PACE_QUERY_KEY,
   queryFn: (): Promise<PaceInfo | null> => fetchMyPace(),
   enabled,
   staleTime: 0,
   refetchOnMount: 'always' as const,
   retry: false
});

export type PaceState = {
   /** Null = no answer (not enabled, loading, failed, old database): use today's limit. */
   pace: PaceInfo | null;
   /**
    * True once a read made after this screen mounted has answered (or the hook is off). Until then a form
    * must not settle its amount: a cached answer may be from before a repayment.
    */
   known: boolean;
   /** Ask the server again and wait for it (call right before opening the request form). */
   refresh: () => Promise<PaceInfo | null>;
};

/** Known = off, or a fresh read came back. Pure, for tests. */
export const isPaceKnown = (enabled: boolean, isFetchedAfterMount: boolean): boolean => !enabled || isFetchedAfterMount;

export const usePace = (enabled: boolean): PaceState => {
   const queryClient = useQueryClient();
   const { data, isFetchedAfterMount } = useQuery(paceQueryOptions(enabled));
   const refresh = useCallback(async (): Promise<PaceInfo | null> => {
      if (!enabled) return null;
      return queryClient.fetchQuery({ ...paceQueryOptions(true), staleTime: 0 }).catch(() => null);
   }, [enabled, queryClient]);
   return { pace: enabled ? (data ?? null) : null, known: isPaceKnown(enabled, isFetchedAfterMount), refresh };
};

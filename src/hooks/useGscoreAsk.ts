import { useQuery } from '@tanstack/react-query';

import { fetchGscoreAsk, GSCORE_ASK_OFF, type GscoreAskState } from '@/lib/evidence/gscoreAsk';

/**
 * Does the loan form ask this borrower for their GScore (switch gscore_ask; the rules are in
 * @/lib/evidence/gscoreAsk and public.gscore_ask_state)? Loading or any failure reads as "don't ask".
 * `fresh` = read since this screen mounted and not mid-refetch (the cached value can be from before they answered).
 */
export function useGscoreAsk(enabled: boolean): GscoreAskState & { fresh: boolean } {
   const { data, isFetchedAfterMount, isFetching } = useQuery({
      queryKey: ['gscore-ask'],
      queryFn: fetchGscoreAsk,
      enabled,
      staleTime: 0,
      refetchOnMount: 'always'
   });
   return { ...(data ?? GSCORE_ASK_OFF), fresh: isFetchedAfterMount && !isFetching };
}

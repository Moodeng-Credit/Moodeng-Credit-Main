import { useCallback } from 'react';

import { useQueryClient } from '@tanstack/react-query';

/** The key of public.my_limit_claims (the same one useLimitClaims reads; kept here so this file needs nothing from it). */
const LIMIT_CLAIMS_KEY = ['my-limit-claims'] as const;

/** Read what is waiting again (after a proof was sent from the raise card, so its tick shows at once). */
export const useRefreshLimitClaims = () => {
   const queryClient = useQueryClient();
   return useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: LIMIT_CLAIMS_KEY });
   }, [queryClient]);
};

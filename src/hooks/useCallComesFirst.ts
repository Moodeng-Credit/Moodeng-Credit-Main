import { useQuery } from '@tanstack/react-query';

import { isUserVerified } from '@/lib/isUserVerified';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { User } from '@/types/authTypes';

/** An error (function not there yet, network) reads as "no": the page then does what it did before. */
export const fetchCallComesFirst = async (): Promise<boolean> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_call_comes_first');
   return !error && data === true;
};

/**
 * ID already checked, but the team said yes to a call only (public.call_comes_first). The pre-KYC gate lets them
 * through, so /onboarding/connect asks this before it sends anyone on to the loan form.
 */
export function useCallComesFirst(user: User | null | undefined): { callFirst: boolean; isLoading: boolean } {
   const status = user?.loanAccessStatus ?? 'none';
   const enabled = Boolean(user?.id) && isUserVerified(user) && (status === 'none' || status === 'pending');
   const { data, isLoading } = useQuery({
      queryKey: ['call-comes-first', user?.id, status],
      queryFn: fetchCallComesFirst,
      enabled,
      staleTime: 0,
      retry: false
   });
   return { callFirst: enabled && data === true, isLoading: enabled && isLoading };
}

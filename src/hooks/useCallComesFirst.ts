import { useQuery } from '@tanstack/react-query';

import { isUserVerified } from '@/lib/isUserVerified';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { User } from '@/types/authTypes';

export const fetchCallComesFirst = async (): Promise<boolean> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_call_comes_first');
   // Thrown, not "no": a failed second look (back from Messenger on a weak line) then keeps the last answer.
   if (error) throw error;
   return data === true;
};

/**
 * ID already checked, but the team said yes to a call only (public.call_comes_first). The pre-KYC gate lets them
 * through, so /onboarding/connect asks this before it sends anyone on to the loan form.
 * A first look that fails (function not there yet, network) counts as "no": the page does what it did before.
 */
export function useCallComesFirst(user: User | null | undefined): { callFirst: boolean; isLoading: boolean } {
   const status = user?.loanAccessStatus ?? 'none';
   const enabled = Boolean(user?.id) && isUserVerified(user) && (status === 'none' || status === 'pending');
   const { data, isLoading } = useQuery({
      // Without the status: right after booking (none -> pending) the known answer stays while it is asked again.
      queryKey: ['call-comes-first', user?.id],
      queryFn: fetchCallComesFirst,
      enabled,
      staleTime: 0,
      retry: false
   });
   return { callFirst: enabled && data === true, isLoading: enabled && isLoading };
}

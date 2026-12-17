import { useQuery } from '@tanstack/react-query';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** public.my_borrow_again()'s answer → whole dollars, or null (they can't ask right now, not known, unreadable). */
export const parseBorrowAgain = (raw: unknown): number | null => {
   const n = typeof raw === 'number' || typeof raw === 'string' ? Math.floor(Number(raw)) : Number.NaN;
   return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * What the borrower can borrow again right now (public.my_borrow_again, migration 20261217210000): the limit the loan
 * form would offer, and null when a request would be refused. Read after the repayment (keyed by the repaid loan, so
 * never an answer from before it). Any error = null: the paid screen then leaves the line out. The claim card asks it
 * too (key 'claim-card'), only for yes / no: may they request a loan right now.
 */
export const useBorrowAgain = ({
   enabled,
   loanId,
   preview
}: {
   enabled: boolean;
   loanId: string | null;
   /** Sample screens: this answer, no read (undefined = read the server). */
   preview?: number | null;
}): number | null => {
   const { data } = useQuery({
      queryKey: ['my-borrow-again', loanId],
      queryFn: async (): Promise<number | null> => {
         const { data: raw, error } = await getSupabaseBrowserClient().rpc('my_borrow_again' as never);
         return error ? null : parseBorrowAgain(raw);
      },
      enabled: enabled && preview === undefined && Boolean(loanId),
      staleTime: 0,
      retry: false
   });
   if (!enabled) return null;
   return preview !== undefined ? preview : (data ?? null);
};

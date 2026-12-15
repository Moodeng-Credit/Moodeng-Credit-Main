import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { type ClosedKind, closedKindOf, type ClosedLoan } from '../../../supabase/functions/_shared/closedWords';

/** We can't lend to them: which words fit, and the day they can ask again when the team closed it only for now. */
export type ClosedAccount = { kind: ClosedKind; retryAt: string | null };

/**
 * Is this borrower turned down? Read fresh (not from the signed-in user in memory), because the check of what
 * they just sent can be what closed it. Null when they aren't, or when it couldn't be read.
 */
export const fetchClosedAccount = async (): Promise<ClosedAccount | null> => {
   try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth?.user?.id;
      if (!userId) return null;
      const { data: user, error } = await supabase
         .from('users')
         .select('loan_access_status, loan_access_retry_at')
         .eq('id', userId)
         .maybeSingle();
      const row = user as { loan_access_status?: string | null; loan_access_retry_at?: string | null } | null;
      if (error || row?.loan_access_status !== 'rejected') return null;
      const { data: loans, error: loansError } = await supabase
         .from('loans')
         .select('loan_status, repayment_status, refunded_at, offplatform_settled_at')
         .eq('borrower_user_id', userId)
         .eq('loan_status', 'Lent');
      return { kind: closedKindOf(loansError ? null : (loans as ClosedLoan[] | null)), retryAt: row.loan_access_retry_at ?? null };
   } catch {
      return null;
   }
};

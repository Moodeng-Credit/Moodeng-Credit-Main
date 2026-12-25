// Admin → Loans → All loans: how many loans the database has for a filter. The table reads the newest 500; this says
// whether that was all of them. Same table and conditions as listAdminLoans.
import type { LoanExplorerStatus } from '@/app/admin/adminSupabase';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** How many loans listAdminLoans reads at most. */
export const LOAN_READ_LIMIT = 500;

/** Loans the read could have returned before its limit. Active and overdue share one read, so both count together. */
export async function countAdminLoans(status: LoanExplorerStatus, includeTest: boolean): Promise<number> {
   let query = getSupabaseBrowserClient().from('loans').select('id', { count: 'exact', head: true });
   if (!includeTest) query = query.eq('is_test', false);
   if (status === 'requested') query = query.eq('loan_status', 'Requested');
   else if (status === 'active' || status === 'overdue') {
      query = query.eq('loan_status', 'Lent').in('repayment_status', ['Unpaid', 'Partial']);
   } else if (status === 'repaid') query = query.eq('loan_status', 'Lent').eq('repayment_status', 'Paid');
   const { count, error } = await query;
   if (error) throw error;
   return count ?? 0;
}

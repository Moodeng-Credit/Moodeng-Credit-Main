import type { AutoPayKeyRow, RepayLoanRow } from '@/app/admin/repaymentModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** Funded, real loans with their borrower, and every saved auto-pay key. Admins only (row access rules). Throws. */
export async function loadRepayment(): Promise<{ rows: RepayLoanRow[]; keys: AutoPayKeyRow[] }> {
   const db = getSupabaseBrowserClient();
   const [loans, keys] = await Promise.all([
      db
         .from('loans')
         .select(
            'id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, repayment_schedule, funded_at, due_date, due_timezone, due_moved_days, repaid_at, borrower:users!loans_borrower_user_id_fkey(username, created_at, is_test)'
         )
         .eq('is_test', false)
         .is('refunded_at', null)
         .is('offplatform_settled_at', null)
         .not('funded_at', 'is', null)
         .order('funded_at', { ascending: false })
         .limit(5000),
      db
         .from('auto_repay_grants')
         .select('loan_id, valid_until')
         .eq('status', 'active')
         .gt('valid_until', new Date().toISOString())
         .limit(5000)
   ]);
   if (loans.error) throw loans.error;
   if (keys.error) throw keys.error;
   return { rows: (loans.data ?? []) as unknown as RepayLoanRow[], keys: (keys.data ?? []) as unknown as AutoPayKeyRow[] };
}

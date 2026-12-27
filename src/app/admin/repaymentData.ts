import type { NotCountedKind } from '@/app/admin/loanLabels';
import type { AutoPayKeyRow, LeaveOut, RepayLoanRow } from '@/app/admin/repaymentModel';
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

/**
 * Who does not belong in the numbers: people who got scammed (both groups of public.borrower_categories) and the loans
 * the team marked "not counted". Throws: the panel then counts everyone, and says so.
 */
export async function loadLeaveOut(): Promise<LeaveOut> {
   const db = getSupabaseBrowserClient();
   const [people, loans] = await Promise.all([
      db
         .from('borrower_categories' as never)
         .select('user_id')
         .limit(5000),
      db
         .from('loan_not_counted' as never)
         .select('loan_id, kind')
         .limit(5000)
   ]);
   if (people.error) throw people.error;
   if (loans.error) throw loans.error;
   return {
      scammed: new Set(((people.data ?? []) as unknown as Array<{ user_id: string }>).map((p) => p.user_id)),
      marked: new Map(((loans.data ?? []) as unknown as Array<{ loan_id: string; kind: NotCountedKind }>).map((l) => [l.loan_id, l.kind]))
   };
}

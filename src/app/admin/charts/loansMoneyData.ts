import type { LineLoan } from '@/app/admin/charts/creditLineChartModel';
import type { ChartLoan } from '@/app/admin/charts/loansMoneyModel';
import { loadLoanLabels, type LoanLabels } from '@/app/admin/loanLabels';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Reads for the money charts, from the same tables Home and Credit line read. Admins only (row access rules).
// A failed read throws, so a chart says "Couldn't load" and never draws a zero.

/**
 * Every funded, real loan. Test, refunded and test-account loans are left out. Our own team's loans stay in: they are
 * real money, and Home's "with borrowers" number counts them.
 */
export async function loadMoneyLoans(): Promise<{ loans: ChartLoan[]; labels: LoanLabels }> {
   const [{ data, error }, labels] = await Promise.all([
      getSupabaseBrowserClient()
         .from('loans')
         .select(
            'id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, repayment_schedule, funded_at, due_date, due_timezone, repaid_at, offplatform_settled_at, borrower:users!loans_borrower_user_id_fkey(is_test)'
         )
         .eq('is_test', false)
         .is('refunded_at', null)
         .not('funded_at', 'is', null)
         .order('funded_at', { ascending: false })
         .limit(5000),
      loadLoanLabels()
   ]);
   if (error) throw error;
   const rows = (data ?? []) as unknown as Array<ChartLoan & { borrower: { is_test: boolean | null } | null }>;
   return { loans: rows.filter((row) => !row.borrower?.is_test), labels };
}

const ID_CHUNK = 100;

/** The loans of the first credit line (the one the page opens on), or of `facilityId`. Refunded ones are left out. */
export async function loadLineLoans(facilityId?: string): Promise<{ loans: LineLoan[]; refunded: number }> {
   const db = getSupabaseBrowserClient();
   let id = facilityId;
   if (!id) {
      const first = await db.from('credit_facilities').select('id').order('created_at').limit(1);
      if (first.error) throw first.error;
      id = (first.data?.[0] as { id: string } | undefined)?.id;
   }
   if (!id) return { loans: [], refunded: 0 };
   const links = await db.from('credit_facility_loans').select('loan_id').eq('facility_id', id);
   if (links.error) throw links.error;
   const ids = ((links.data ?? []) as Array<{ loan_id: string }>).map((link) => link.loan_id);
   const chunks = Array.from({ length: Math.ceil(ids.length / ID_CHUNK) }, (_, i) => ids.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK));
   const parts = await Promise.all(
      chunks.map(async (chunk) => {
         const { data, error } = await db
            .from('loans')
            .select('id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, funded_at, repaid_at, refunded_at')
            .in('id', chunk)
            .not('funded_at', 'is', null);
         if (error) throw error;
         return (data ?? []) as unknown as Array<LineLoan & { refunded_at: string | null }>;
      })
   );
   const rows = parts.flat();
   const loans = rows.filter((row) => !row.refunded_at);
   return { loans, refunded: rows.length - loans.length };
}

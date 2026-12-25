import type { ForecastInput, ForecastLoanRow } from '@/app/admin/moneyForecastModel';
import { loadOldLoanPlans } from '@/app/admin/oldLoanPlans';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const FORECAST_SELECT =
   'id, borrower_user_id, total_repayment_amount, repaid_amount, repayment_schedule, funded_at, due_date, due_timezone, repaid_at, refunded_at, borrower:users!loans_borrower_user_id_fkey(created_at, is_test, redeemed_referral_code_id)';

/** Every funded, real loan, and which old ones we closed ourselves. Admins only (row access rules). Throws. */
export async function loadForecast(): Promise<ForecastInput> {
   const db = getSupabaseBrowserClient();
   const [loans, code, plans, marks] = await Promise.all([
      db.from('loans').select(FORECAST_SELECT, { count: 'exact' }).eq('is_test', false).not('funded_at', 'is', null).limit(5000),
      db.from('referral_codes').select('id').eq('code', 'MAHJID').single(),
      loadOldLoanPlans(),
      db.from('loan_not_counted').select('loan_id')
   ]);
   if (loans.error) throw loans.error;
   if (code.error) throw code.error;
   // Without the "not counted" marks those loans would be in the late money.
   if (marks.error) throw marks.error;
   // A cut-off list would give a wrong number without any sign of it.
   if ((loans.count ?? 0) > loans.data.length) throw new Error(`Only ${loans.data.length} of ${loans.count} loans were read`);
   return {
      rows: loans.data as unknown as ForecastLoanRow[],
      covered: new Map(plans.flatMap((p) => (p.started_at ? [[p.old_loan.id, p.started_at] as const] : []))),
      mahjidCodeId: code.data.id,
      leftOut: new Set((marks.data ?? []).map((mark: { loan_id: string }) => mark.loan_id))
   };
}

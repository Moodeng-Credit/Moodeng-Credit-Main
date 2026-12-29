import { parseOldLoanPlan } from '@/lib/oldLoanPlan';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { CLOSED_WORDS, type ClosedKind, closedKindOf, type ClosedLoan } from '../../../supabase/functions/_shared/closedWords';

/** We can't lend to them: which words fit, and the day they can ask again when the team closed it only for now. */
export type ClosedAccount = { kind: ClosedKind; retryAt: string | null };

/** The words on every closed card: the title, the answer under it, and what (if anything) is left to do. Pure. */
export const closedText = ({ kind, retryAt }: ClosedAccount): { title: string; answer: string; next: string; owing: boolean } => {
   const owing = kind === 'owing';
   const retryMs = retryAt ? Date.parse(retryAt) : NaN;
   if (Number.isNaN(retryMs)) {
      const { title, lines } = CLOSED_WORDS[kind];
      return { title, answer: lines[0], next: lines[1], owing };
   }
   // Closed only for now: the day they can ask again, and no final-sounding words.
   // The date in English whatever the phone's language: the whole line is translated by its English words.
   const day = new Date(retryMs).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
   return {
      title: "We can't offer you a loan yet",
      answer: `You can ask again from ${day}.`,
      next: owing
         ? 'Please repay your current loan by its due date.'
         : kind === 'old_loan'
           ? 'Your old loan is still to be repaid.'
           : "You don't need to send anything until then.",
      owing
   };
};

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
      const [{ data: loans, error: loansError }, { data: plan, error: planError }] = await Promise.all([
         supabase
            .from('loans')
            .select('loan_status, repayment_status, refunded_at, offplatform_settled_at')
            .eq('borrower_user_id', userId)
            .eq('loan_status', 'Lent'),
         supabase.rpc('my_old_loan_plan' as never, { p_loan: null } as never)
      ]);
      // An old loan we closed for them reads "Paid" in their loans, while they still pay it off.
      const old = parseOldLoanPlan(plan);
      const oldLoanLeft = planError ? null : old?.status === 'active' && old.left > 0;
      return {
         kind: closedKindOf(loansError ? null : (loans as ClosedLoan[] | null), oldLoanLeft),
         retryAt: row.loan_access_retry_at ?? null
      };
   } catch {
      return null;
   }
};

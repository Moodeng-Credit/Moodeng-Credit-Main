import { useQuery } from '@tanstack/react-query';

import { isOpenOverdueLoan } from '@/utils/loanOverdue';

import { fetchIncomeDocStatus } from '@/app/documents/incomeDocUpload';
import {
   incomeAskCeiling,
   type IncomeAskCeiling,
   type IncomeAskDecision,
   type IncomeAskDocStatus,
   incomeAskDocStatus,
   readIncomeAskLater,
   shouldAskForIncomeProof
} from '@/lib/incomeAsk';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Should this borrower be invited to show their income (shouldAskForIncomeProof)? Reads their ceiling
 * (my_limit_ceiling: its `source`, the server's own `has_proof` and the server switch `income_ask`) and,
 * only when that says "switched on, sign-up answer, no proof shown", their latest proof-of-income send.
 * Loading or a failed read is "don't ask".
 *
 * `docStatus`: pass it when the caller already knows (the loan form reads it for its own gate), and
 * the document read is skipped.
 *
 * `hasOpenOverdueLoan`: pass it when the caller already knows (the dashboard has their loans; null =
 * not known yet). Leave it out (the loan form) and their open funded loans are read here, only when
 * the ceiling says "sign-up answer", with the dashboard's own overdue rule (isOpenOverdueLoan).
 */
export function useIncomeAsk(options: {
   enabled: boolean;
   userId: string | null | undefined;
   verified: boolean;
   joinedAt?: string | number | Date | null;
   hasOpenOverdueLoan?: boolean | null;
   locale?: string;
   docStatus?: IncomeAskDocStatus | null;
}): IncomeAskDecision {
   const { enabled, userId, verified } = options;
   const inPhilippines = isLikelyPhilippines(options.locale);
   const on = enabled && Boolean(userId) && verified && inPhilippines;

   const { data: ceiling } = useQuery({
      queryKey: ['income-ask-ceiling', userId],
      queryFn: async (): Promise<IncomeAskCeiling> => {
         const { data, error } = await getSupabaseBrowserClient().rpc('my_limit_ceiling');
         return error ? { known: false } : incomeAskCeiling(data);
      },
      enabled: on,
      staleTime: 60_000
   });
   const knownCeiling: IncomeAskCeiling = ceiling ?? { known: false };
   // The same exits as shouldAskForIncomeProof, so the two reads below never run for someone who is not asked
   // anyway: the server switch off, proof already shown, a team or approved-document ceiling, no answer yet.
   const askable =
      on &&
      knownCeiling.known &&
      knownCeiling.incomeAsk === true &&
      knownCeiling.hasProof !== true &&
      knownCeiling.source === 'sign_up' &&
      knownCeiling.answered;
   const needsDoc = askable && options.docStatus === undefined;

   const overdueRead = useQuery({
      queryKey: ['income-ask-open-overdue', userId],
      queryFn: async (): Promise<boolean> => {
         const { data, error } = await getSupabaseBrowserClient()
            .from('loans')
            .select('id, loan_status, repayment_status, refunded_at, due_date, due_timezone')
            .eq('borrower_user_id', userId ?? '')
            .eq('loan_status', 'Lent')
            .is('refunded_at', null);
         if (error) throw new Error(error.message);
         const now = new Date();
         return (data ?? []).some((row) =>
            isOpenOverdueLoan(
               {
                  loanStatus: row.loan_status,
                  repaymentStatus: row.repayment_status,
                  refundedAt: row.refunded_at,
                  dueDate: row.due_date,
                  dueTimezone: row.due_timezone
               },
               now
            )
         );
      },
      enabled: askable && options.hasOpenOverdueLoan === undefined,
      staleTime: 0,
      refetchOnMount: 'always'
   });
   // Loading, failed, refreshing, or only an old cached answer: unknown (the rule then does not ask).
   const hasOpenOverdueLoan =
      options.hasOpenOverdueLoan !== undefined
         ? (options.hasOpenOverdueLoan ?? undefined)
         : overdueRead.isFetchedAfterMount && overdueRead.status === 'success' && !overdueRead.isFetching
           ? overdueRead.data
           : undefined;

   const { data: doc, isFetchedAfterMount } = useQuery({
      queryKey: ['income-ask-doc', userId],
      queryFn: async () => incomeAskDocStatus((await fetchIncomeDocStatus())?.stage),
      enabled: needsDoc,
      staleTime: 0,
      refetchOnMount: 'always'
   });
   const docStatus = options.docStatus !== undefined ? options.docStatus : isFetchedAfterMount ? (doc ?? null) : null;

   return shouldAskForIncomeProof({
      signedIn: Boolean(userId),
      verified,
      inPhilippines,
      joinedAt: options.joinedAt,
      ceiling: knownCeiling,
      docStatus,
      hasOpenOverdueLoan,
      lastAskedAt: userId ? readIncomeAskLater(userId) : null
   });
}

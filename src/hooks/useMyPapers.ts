import { useCallback, useContext, useEffect, useState } from 'react';

import { QueryClientContext } from '@tanstack/react-query';

import { fetchMyPapers } from '@/lib/papersApi';
import type { MyPapers } from '@/lib/papersStep';

/**
 * Whether the loan form's papers step (papers_rule) is on for this borrower, asked each time the form opens
 * (my_papers does not depend on the reason for on / off). `off` = the form is exactly as before: no papers
 * check at the send, the IncomeAskStep as today. `known` = the answer came (or failed: then not off, and the
 * send asks again with the reason). `refreshIncomeFacts` = re-read the form's proof-of-income facts after a
 * send from the step, so the income gate after it does not act on an old read.
 * Plain state, not a query: the form also renders where no query client is mounted.
 */
export function useMyPapersAtOpen(enabled: boolean) {
   const queryClient = useContext(QueryClientContext);
   const [answer, setAnswer] = useState<{ value: MyPapers | null } | null>(null);
   useEffect(() => {
      if (!enabled) {
         setAnswer(null);
         return;
      }
      let live = true;
      void fetchMyPapers('').then((value) => {
         if (live) setAnswer({ value });
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   const refreshIncomeFacts = useCallback(async () => {
      await queryClient?.refetchQueries({ queryKey: ['income-doc-requirement'] }).catch(() => undefined);
   }, [queryClient]);
   // Over this amount they would need a longer history than we have: said at the amount field, before the rest of the form.
   const two =
      answer?.value?.on === true && answer.value.papers.some((p) => p.id === 'papers_history') ? answer.value.twoMonths : undefined;
   return {
      twoMonthsOver: two && !two.have ? two.over : null,
      off: answer?.value?.on === false,
      on: answer?.value?.on === true,
      known: answer !== null,
      refreshIncomeFacts
   };
}

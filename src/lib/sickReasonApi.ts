import { useEffect, useState } from 'react';

import { type SickAnswers } from '@/lib/sickReason';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Saving and reading the "someone is sick" answers (see sickReason.ts). The table itself has no client access.

/** The switch (telegram_bot_settings.sick_questions). Off, loading or unreadable = not asked, the form as before. */
export function useSickQuestions(enabled: boolean): boolean {
   const [on, setOn] = useState(false);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void Promise.resolve(getSupabaseBrowserClient().rpc('sick_questions_on' as never))
         .then(({ data, error }) => live && setOn(!error && data === true))
         .catch(() => undefined);
      return () => {
         live = false;
      };
   }, [enabled]);
   return enabled && on;
}

/** Saves them with the request that was just created; the server posts them under the team card. Quiet on failure. */
export const saveSickAnswers = async (loanId: string, a: SickAnswers): Promise<boolean> => {
   const args = {
      p_loan_id: loanId,
      p_what_happened: a.what_happened ?? null,
      p_who: a.who,
      p_severity: a.severity,
      p_more_costs: a.more_costs,
      p_payer: a.payer
   };
   for (let attempt = 0; attempt < 2; attempt++) {
      try {
         const { error } = await getSupabaseBrowserClient().rpc('save_loan_sick_answers' as never, args as never);
         if (!error) return true;
         console.error('sick answers not saved', error.message);
      } catch (err) {
         console.error('sick answers not saved', err);
      }
   }
   return false;
};

export type LoanSickInfo = { reason: string | null; answers: SickAnswers | null };

/** Admins only (Fund popup): the request's reason and their answers. */
export const getLoanSickInfo = async (loanId: string): Promise<LoanSickInfo | null> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_loan_sick_answers' as never, { p_loan_id: loanId } as never);
   if (error) throw new Error(error.message);
   return (data ?? null) as LoanSickInfo | null;
};

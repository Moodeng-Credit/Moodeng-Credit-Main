import { useEffect, useState } from 'react';

import { MAX_BYTES } from '@/app/documents/incomeDocUpload';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { cleanWhyNowNote, type WhyNowAnswer } from '@/lib/whyNowCopy';

// "Why now?" card (see whyNowCopy.ts): asks the server whether to show it, and saves the answer once the
// request exists. The modal collects the answer before the request is sent; RequestBoard saves it right
// after createLoan with the new loan id (save_loan_request_context checks the caller owns that request).
// Every failure is quiet: the request itself is never held up or blocked by this.

/** why_now_card_state(): true only when the switch is on and they repaid in the last 48h. Error → false. */
export const fetchWhyNowCardState = async (): Promise<boolean> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('why_now_card_state' as never);
   return !error && data === true;
};

/** Asked each time the form opens (enabled turns true). Undefined while loading (= hidden). */
export function useWhyNowCardState(enabled: boolean): boolean | undefined {
   const [state, setState] = useState<boolean | undefined>(undefined);
   useEffect(() => {
      if (!enabled) {
         setState(undefined);
         return;
      }
      let live = true;
      void fetchWhyNowCardState()
         .catch(() => false)
         .then((show) => live && setState(show));
      return () => {
         live = false;
      };
   }, [enabled]);
   return enabled ? state : false;
}

let pending: WhyNowAnswer | null = null;

/** The modal hands the answer over here; RequestBoard takes it after the request is created. */
export const setPendingWhyNow = (answer: WhyNowAnswer | null) => {
   pending = answer;
};

export const takePendingWhyNow = (): WhyNowAnswer | null => {
   const a = pending;
   pending = null;
   return a;
};

/**
 * Saves the answer for this request. The photo goes to the borrower's own folder in the private
 * income-docs bucket (same bucket and rules as proof of income: `${userId}/…`, ≤ 10 MB), under why-now/.
 */
export const saveWhyNowAnswer = async (loanId: string, answer: WhyNowAnswer): Promise<boolean> => {
   try {
      const supabase = getSupabaseBrowserClient();
      const save = (photoPath: string | null) =>
         supabase.rpc(
            'save_loan_request_context' as never,
            {
               p_loan_id: loanId,
               p_category: answer.category,
               p_note: cleanWhyNowNote(answer.note) || null,
               p_photo_path: photoPath
            } as never
         );
      // The answer first (saving it posts it under the team card; the card never waits for it), then the photo.
      const { error } = await save(null);
      if (error) return false;
      if (answer.photo && answer.photo.size <= MAX_BYTES) {
         const { data: auth } = await supabase.auth.getUser();
         const userId = auth.user?.id;
         if (userId) {
            const safeName = answer.photo.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'photo';
            const path = `${userId}/why-now/${crypto.randomUUID()}-${safeName}`;
            const { error: uploadError } = await supabase.storage
               .from('income-docs')
               .upload(path, answer.photo, { contentType: answer.photo.type, upsert: false });
            if (!uploadError) await save(path);
         }
      }
      return true;
   } catch {
      return false;
   }
};

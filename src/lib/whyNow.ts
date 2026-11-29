import { useEffect, useState } from 'react';

import { MAX_BYTES } from '@/app/documents/incomeDocUpload';
import { isQuickQuestion, type QuickQuestion } from '@/lib/quickQuestions';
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

export type WhyNowCardInfo = { show: boolean; question: QuickQuestion | null };

/** why_now_card_info() → {show, question}. Pure: anything unreadable = hidden, no question. */
export const parseWhyNowCardInfo = (raw: unknown): WhyNowCardInfo => {
   const v = raw && typeof raw === 'object' ? (raw as { show?: unknown; question?: unknown }) : {};
   const show = v.show === true;
   return { show, question: show && isQuickQuestion(v.question) ? v.question : null };
};

/**
 * Show the card, and which quick question (data first)? why_now_card_info(); when that RPC is not there
 * yet (migration 20261130120000 not applied) the older why_now_card_state() answers, with no question.
 */
export const fetchWhyNowCardInfo = async (): Promise<WhyNowCardInfo> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('why_now_card_info' as never);
   if (!error) return parseWhyNowCardInfo(data);
   return { show: await fetchWhyNowCardState().catch(() => false), question: null };
};

/** Asked each time the form opens (enabled turns true). show undefined while loading (= hidden). */
export function useWhyNowCard(enabled: boolean): { show: boolean | undefined; question: QuickQuestion | null } {
   const [state, setState] = useState<WhyNowCardInfo | undefined>(undefined);
   useEffect(() => {
      if (!enabled) {
         setState(undefined);
         return;
      }
      let live = true;
      void fetchWhyNowCardInfo()
         .catch(() => ({ show: false, question: null }))
         .then((info) => live && setState(info));
      return () => {
         live = false;
      };
   }, [enabled]);
   if (!enabled) return { show: false, question: null };
   return { show: state?.show, question: state?.question ?? null };
}

/** The older yes/no form of useWhyNowCard. */
export function useWhyNowCardState(enabled: boolean): boolean | undefined {
   return useWhyNowCard(enabled).show;
}

let pending: WhyNowAnswer | null = null;

/** The modal hands the answer over here; RequestBoard takes it after the request is created. */
export const setPendingWhyNow = (answer: WhyNowAnswer | null) => {
   pending = answer;
};

/** The answer waiting to be saved, without taking it (the form keeps it when it reopens to send). */
export const peekPendingWhyNow = (): WhyNowAnswer | null => pending;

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
      // The quick answer rides along only when there is one, so the call is the same 4 arguments as before
      // otherwise (an older server keeps working).
      const save = (photoPath: string | null, withQuick = true) =>
         supabase.rpc(
            'save_loan_request_context' as never,
            {
               p_loan_id: loanId,
               p_category: answer.category,
               p_note: cleanWhyNowNote(answer.note) || null,
               p_photo_path: photoPath,
               ...(withQuick && answer.quick ? { p_quick_question: answer.quick.question, p_quick_answer: answer.quick.answer } : {})
            } as never
         );
      // The answer first (saving it posts it under the team card; the card never waits for it), then the photo.
      let { error } = await save(null);
      // A refused quick answer (a stale question, an older server) never loses the main answer: once more without it.
      if (error && answer.quick) ({ error } = await save(null, false));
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

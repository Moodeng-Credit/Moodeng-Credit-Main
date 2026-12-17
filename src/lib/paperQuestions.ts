import { answerIncomeDocQuestion, answerIncomeDocQuestionWithPhoto } from '@/app/documents/incomeDocUpload';
import { answerPaperQuestion } from '@/lib/papersApi';
import { type PaperAsk, parsePaperAsk } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The AI's open questions about a paper, whatever form it was sent from (migration 20261217170000): asked on the home
// screen, because the form itself is closed by the time the read is done.

/** paper = the loan form's row it was sent for (its answers close with the form's own rule), or null. */
export type PaperQuestions = PaperAsk & { sentAt: string; paper: string | null };

export const parsePaperQuestions = (raw: unknown): PaperQuestions | null => {
   const ask = parsePaperAsk(raw);
   if (!ask) return null;
   const r = raw as Record<string, unknown>;
   return {
      ...ask,
      sentAt: typeof r.sent_at === 'string' ? r.sent_at : '',
      paper: typeof r.paper === 'string' && r.paper ? r.paper : null
   };
};

/** Null = nothing to ask. undefined = could not look (network, older database). Never throws. */
export const fetchPaperQuestions = async (): Promise<PaperQuestions | null | undefined> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_paper_questions' as never);
      return error ? undefined : parsePaperQuestions(data);
   } catch {
      return undefined;
   }
};

/** One answer, in words or with a screenshot. False = not saved. Never throws. */
export const answerQuestion = async (
   ask: Pick<PaperQuestions, 'doc' | 'paper'>,
   questionId: string,
   answer: string | File
): Promise<boolean> => {
   if (ask.paper) return answerPaperQuestion(ask.doc, questionId, answer);
   try {
      const left =
         typeof answer === 'string'
            ? await answerIncomeDocQuestion(ask.doc, questionId, answer)
            : await answerIncomeDocQuestionWithPhoto(ask.doc, questionId, answer);
      return left !== null && left >= 0;
   } catch {
      return false;
   }
};

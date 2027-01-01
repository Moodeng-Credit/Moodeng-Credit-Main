import { answerIncomeDocQuestion, answerIncomeDocQuestionWithPhoto } from '@/app/documents/incomeDocUpload';
import { inTime, SAVE_LIMIT_MS } from '@/lib/inTime';
import { answerPaperQuestion } from '@/lib/papersApi';
import { type PaperAsk, parsePaperAsk } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { uploadTwice } from '@/lib/upload/keptUpload';

// The AI's open questions about a paper (or what came in on a proof link, migration 20261217190000), whatever form it was sent from (migration 20261217170000): asked on the home
// screen, because the form itself is closed by the time the read is done.

/** paper = the loan form's row it was sent for (its answers close with the form's own rule), or null. */
/** link = it came through a proof link (moodeng.app/proof/<link>): answered there, or here with the same call. */
export type PaperQuestions = PaperAsk & { sentAt: string; paper: string | null; link?: string | null };

export const parsePaperQuestions = (raw: unknown): PaperQuestions | null => {
   const ask = parsePaperAsk(raw);
   if (!ask) return null;
   const r = raw as Record<string, unknown>;
   return {
      ...ask,
      sentAt: typeof r.sent_at === 'string' ? r.sent_at : '',
      paper: typeof r.paper === 'string' && r.paper ? r.paper : null,
      link: typeof r.link === 'string' && r.link ? r.link : null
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
   ask: Pick<PaperQuestions, 'doc' | 'paper' | 'link'>,
   questionId: string,
   answer: string | File
): Promise<boolean> => {
   if (ask.link) return answerLinkQuestion(ask.link, questionId, typeof answer === 'string' ? answer : [answer]);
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

/** What the link's own page asks. reading = our AI is still at it. canAdd = it still takes files (add_more_proof). undefined = could not look. Never throws. */
export const fetchLinkQuestions = async (
   token: string
): Promise<{ ask: PaperAsk | null; reading: boolean; canAdd: boolean } | undefined> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('proof_link_questions' as never, { p_token: token } as never);
      if (error) return undefined;
      const r = (data ?? {}) as { ask?: unknown; reading?: unknown; can_add?: unknown };
      return { ask: parsePaperAsk(r.ask), reading: r.reading === true, canAdd: r.can_add === true };
   } catch {
      return undefined;
   }
};

const LINK_FILE = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;
export const LINK_MAX_FILES = 6;
const LINK_MAX_BYTES = 10 * 1024 * 1024;
type LinkFile = { path: string; name: string; mime: string; size: number };
/** Every file up in the link's own folder, or null: the wrong kind, too many, or one did not go. */
const uploadToLink = async (token: string, folder: string, picked: File[]): Promise<LinkFile[] | null> => {
   if (!picked.length || picked.length > LINK_MAX_FILES || picked.some((f) => !LINK_FILE.test(f.type) || f.size > LINK_MAX_BYTES))
      return null;
   const files: LinkFile[] = [];
   for (const f of picked) {
      const path = await uploadTwice({
         bucket: 'proof-requests',
         file: f,
         makePath: () => `${token}/${folder}/${crypto.randomUUID()}-${f.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'file'}`,
         contentType: f.type
      });
      if (!path) return null;
      files.push({ path, name: f.name.slice(0, 200), mime: f.type, size: f.size });
   }
   return files;
};

/** One more paper on a link that was sent already ("submit it to the same link"). False = not saved. Never throws. */
export const addMoreProof = async (token: string, item: string, picked: File[]): Promise<boolean> => {
   try {
      const files = await uploadToLink(token, 'more', picked);
      if (!files) return false;
      const { error } = await getSupabaseBrowserClient().rpc(
         'add_more_proof' as never,
         { p_token: token, p_item: item, p_files: files } as never
      );
      return !error;
   } catch {
      return false;
   }
};

/** One answer on a proof link, in words or with more files. No sign-in: the token is the key. False = not saved. Never throws. */
export const answerLinkQuestion = async (token: string, questionId: string, answer: string | File[]): Promise<boolean> => {
   try {
      const supabase = getSupabaseBrowserClient();
      const files = typeof answer === 'string' ? [] : await uploadToLink(token, 'answers', answer);
      if (!files) return false;
      const { data, error } = await inTime(
         supabase.rpc(
            'answer_proof_question' as never,
            {
               p_token: token,
               p_question: questionId,
               p_answer: typeof answer === 'string' ? answer : null,
               p_files: files.length ? files : null
            } as never
         ),
         SAVE_LIMIT_MS
      );
      return !error && typeof data === 'number' && data >= 0;
   } catch {
      return false;
   }
};

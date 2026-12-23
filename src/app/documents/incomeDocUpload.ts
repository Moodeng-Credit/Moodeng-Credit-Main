import { paperBatches } from '@/lib/paperBatches';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Proof-of-income sending, shared by /documents (src/app/documents/page.tsx) and the Indonesia
// onboarding's income step (src/views/indonesia/steps/IncomeStep.tsx). Files go to the private
// income-docs bucket; submit_income_document() records the send and pings the team.

export const MAX_FILES = 6;
export const MAX_BYTES = 10 * 1024 * 1024;
export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
export const ACCEPTED = new Set(ACCEPT.split(','));

/**
 * One question about their send, in their language: 'text' = typed answer, 'file' = "can you add more?"
 * (a new send), 'photo' = one screenshot attached as the answer (payslips: the chat they got it in).
 */
export type IncomeDocQuestion = { id: string; q: string; kind: 'text' | 'file' | 'photo' };

export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

export type IncomeDocStatus = {
   id: string;
   stage: 'checking' | 'resend' | 'in_review' | 'approved' | 'declined';
   questions: IncomeDocQuestion[];
   file_count: number;
   sent_at: string;
   reason: string | null;
} | null;

/** Their latest proof-of-income send (get_my_income_document), or null when none / on error. */
export const fetchIncomeDocStatus = async (): Promise<IncomeDocStatus> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('get_my_income_document');
   if (error) return null;
   const row = (Array.isArray(data) ? data[0] : data) as IncomeDocStatus | undefined;
   return row ? { ...row, questions: Array.isArray(row.questions) ? row.questions : [] } : null;
};

/**
 * Their answer to one of the AI's questions (answer_my_income_doc_question). Returns how many are still
 * open, or null when it couldn't be saved. The last answer sends them all to the team with a fresh AI read.
 */
export const answerIncomeDocQuestion = async (docId: string, questionId: string, answer: string): Promise<number | null> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('answer_my_income_doc_question', {
      p_doc: docId,
      p_qid: questionId,
      p_answer: answer
   });
   return error || typeof data !== 'number' || data < 0 ? null : data;
};

/**
 * A screenshot as the answer to a 'photo' question: uploaded to their own folder in income-docs, then
 * saved as `photo:<path>` (the check reads it from there). Same return as answerIncomeDocQuestion.
 */
export const answerIncomeDocQuestionWithPhoto = async (
   docId: string,
   questionId: string,
   file: File,
   save: (docId: string, questionId: string, answer: string) => Promise<number | null> = answerIncomeDocQuestion
): Promise<number | null> => {
   const supabase = getSupabaseBrowserClient();
   const { data: auth } = await supabase.auth.getUser();
   const userId = auth.user?.id;
   if (!userId || file.size > MAX_BYTES) return null;
   const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'screenshot';
   const path = `${userId}/answers/${crypto.randomUUID()}-${safeName}`;
   const { error } = await supabase.storage.from('income-docs').upload(path, file, { contentType: file.type, upsert: false });
   if (error) return null;
   return save(docId, questionId, `photo:${path}`);
};

type UploadedFile = { path: string; name: string; mime: string; size: number };
const UPLOAD_AGAIN_MS = 1000;

/** One try at one file. A new path every time: a try whose answer got lost may have left the file there. */
const uploadOnce = async (userId: string, file: File): Promise<UploadedFile | null> => {
   const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'document';
   const path = `${userId}/${crypto.randomUUID()}-${safeName}`;
   try {
      const { error } = await getSupabaseBrowserClient()
         .storage.from('income-docs')
         .upload(path, file, { contentType: file.type, upsert: false });
      return error ? null : { path, name: file.name.slice(0, 200), mime: file.type, size: file.size };
   } catch {
      return null;
   }
};

/**
 * Uploads the files to the private income-docs bucket and records the send (submit_income_document),
 * which pings the team and starts the automatic checks. All or nothing: a file that fails is tried once more, and if
 * it fails again nothing is submitted (a send with a page missing looked fine to them and came back as "not enough").
 * `onFileDone` ticks once per file. `paper`: sent from
 * the loan form's papers step (submit_my_paper: the same send, plus which paper it was for). `id` = the send.
 */
export const uploadIncomeDocuments = async (
   files: File[],
   options: { note?: string; amount?: number | null; repay?: number | null; onFileDone?: () => void; paper?: string } = {}
): Promise<
   | { ok: true; count: number; id: string | null }
   | { ok: false; error: 'signin' | 'too_many' | 'failed'; /** Files that did go in before it failed. */ sent?: number }
> => {
   const supabase = getSupabaseBrowserClient();
   const { data: auth } = await supabase.auth.getUser();
   const userId = auth.user?.id;
   if (!userId) return { ok: false, error: 'signin' };
   const uploaded: UploadedFile[] = [];
   for (const file of files) {
      let sent = await uploadOnce(userId, file);
      if (!sent) {
         await new Promise<void>((resolve) => setTimeout(resolve, UPLOAD_AGAIN_MS));
         sent = await uploadOnce(userId, file);
      }
      if (!sent) return { ok: false, error: 'failed' };
      uploaded.push(sent);
      options.onFileDone?.();
   }
   if (options.paper && uploaded.length) {
      // Everything is uploaded first, so the sends go in back to back and the server reads them as one.
      let sent = 0;
      let id: string | null = null;
      for (const files of paperBatches(uploaded)) {
         const { data, error } = await supabase.rpc(
            'submit_my_paper' as never,
            { p_paper: options.paper, p_files: files, p_amount: options.amount ?? null, p_repay: options.repay ?? null } as never
         );
         if (error) return { ok: false, error: /too many/i.test(error.message) ? 'too_many' : 'failed', ...(sent ? { sent } : {}) };
         sent += files.length;
         id = typeof data === 'string' ? data : null;
      }
      return { ok: true, count: sent, id };
   }
   const { data: sentId, error: submitError } = !uploaded.length
      ? { data: null, error: new Error('nothing uploaded') }
      : await supabase.rpc('submit_income_document', {
           p_files: uploaded,
           p_note: options.note?.trim() || null,
           p_amount: options.amount ?? null,
           p_repay: options.repay ?? null
        });
   if (submitError) return { ok: false, error: /too many/i.test(submitError.message) ? 'too_many' : 'failed' };
   return { ok: true, count: uploaded.length, id: typeof sentId === 'string' ? sentId : null };
};

/** What the password box on the locked-PDF card gets back. `left` = wrong passwords still allowed. */
export type IncomeDocPasswordReply = { opened: true } | { opened: false; left: number } | { failed: true; gone?: boolean };

/**
 * The password of their locked PDF, tried on the file we hold (check-loan-input kind income_doc_password).
 * It goes only in this request's body: never stored here or there. `gone` = the document no longer waits for one.
 */
export const sendIncomeDocPassword = (docId: string, password: string): Promise<IncomeDocPasswordReply> =>
   sendPdfPassword({ kind: 'income_doc_password', doc_id: docId, password });

/** The same for a locked PDF sent through a proof link: the link's token is the key, no sign-in. */
export const sendProofPdfPassword = (token: string, password: string): Promise<IncomeDocPasswordReply> =>
   sendPdfPassword({ kind: 'proof_pdf_password', token, password });

const sendPdfPassword = async (body: Record<string, string>): Promise<IncomeDocPasswordReply> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('check-loan-input', { body });
      const reply = data as { ok?: boolean; opened?: boolean; left?: number; error?: string } | null;
      if (error || !reply) return { failed: true };
      if (reply.ok !== true) return { failed: true, gone: reply.error === 'not_waiting' };
      return reply.opened ? { opened: true } : { opened: false, left: typeof reply.left === 'number' ? reply.left : 0 };
   } catch {
      return { failed: true };
   }
};

import { inTime, SAVE_LIMIT_MS, SUBMIT_LIMIT_MS } from '@/lib/inTime';
import { paperBatches } from '@/lib/paperBatches';
import { parseQuestionItems, type QuestionItem } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetKept, keptUpload, stillUsable } from '@/lib/upload/keptUpload';

// Proof-of-income sending, shared by /documents (src/app/documents/page.tsx) and the Indonesia
// onboarding's income step (src/views/indonesia/steps/IncomeStep.tsx). Files go to the private
// income-docs bucket; submit_income_document() records the send and pings the team.

/** What one send takes (submit_income_document, since 2026-12-23), the same as /send. */
export const MAX_FILES = 10;
export const MAX_BYTES = 10 * 1024 * 1024;
/** What the picker asks for: what the paper reader can open. Without HEIC here an iPhone hands its photo over as a JPEG. */
export const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
/** What we take when it is picked anyway (some Androids): the check then says which kind of photo to send instead. */
export const ACCEPTED = new Set([...ACCEPT.split(','), 'image/heic', 'image/heif']);

/**
 * One question about their send, in their language: 'text' = typed answer, 'file' = "can you add more?"
 * (a new send), 'photo' = one screenshot attached as the answer (payslips: the chat they got it in).
 */
/** again = on each question here, not on the list: they sent the same paper before and left its question open. */
export type IncomeDocQuestion = { id: string; q: string; kind: 'text' | 'file' | 'photo'; items?: QuestionItem[]; again?: boolean };

export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

export type IncomeDocStatus = {
   id: string;
   stage: 'checking' | 'resend' | 'in_review' | 'approved' | 'declined';
   questions: IncomeDocQuestion[];
   file_count: number;
   sent_at: string;
   reason: string | null;
   /** One word about the paper itself, beside the reason (sawWhy); none on an older server. */
   why?: string | null;
} | null;

/** Their latest proof-of-income send (get_my_income_document), or null when none / on error. */
export const fetchIncomeDocStatus = async (): Promise<IncomeDocStatus> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('get_my_income_document');
   if (error) return null;
   const row = (Array.isArray(data) ? data[0] : data) as IncomeDocStatus | undefined;
   return row
      ? { ...row, questions: Array.isArray(row.questions) ? row.questions.map((q) => ({ ...q, items: parseQuestionItems(q.items) })) : [] }
      : null;
};

/**
 * Their answer to one of the AI's questions (answer_my_income_doc_question). Returns how many are still
 * open, or null when it couldn't be saved. The last answer sends them all to the team with a fresh AI read.
 */
export const answerIncomeDocQuestion = async (docId: string, questionId: string, answer: string): Promise<number | null> => {
   const { data, error } = await inTime(
      getSupabaseBrowserClient().rpc('answer_my_income_doc_question', { p_doc: docId, p_qid: questionId, p_answer: answer }),
      SAVE_LIMIT_MS
   );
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

/** Too late, or the line broke: we can't tell if it was recorded (stillUsable says no). */
const noAnswer = () => ({ data: null, error: { message: 'no answer' } });

export type UploadedFile = { path: string; name: string; mime: string; size: number };

/** One file into their own folder, or the place it is already at from a send that failed on another file. */
export const uploadPaper = async (userId: string, file: File): Promise<UploadedFile | null> => {
   const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'document';
   const path = await keptUpload(userId, {
      bucket: 'income-docs',
      file,
      makePath: () => `${userId}/${crypto.randomUUID()}-${safeName}`,
      contentType: file.type
   });
   return path ? { path, name: file.name.slice(0, 200), mime: file.type, size: file.size } : null;
};

/**
 * Files that are up already → the sends of one paper, ten at a time (submit_my_paper). Everything is uploaded first, so the sends go
 * in back to back and the server reads them as one (app_private.history_batch). `onIn` = these are recorded.
 */
export const submitPaperBatches = async (
   paper: string,
   uploaded: readonly UploadedFile[],
   terms: { amount?: number | null; repay?: number | null } = {},
   onIn?: (from: number, count: number) => void
): Promise<{ ok: true; count: number; id: string | null } | { ok: false; error: 'too_many' | 'failed'; sent?: number }> => {
   let sent = 0;
   let id: string | null = null;
   for (const batch of paperBatches(uploaded)) {
      const { data, error } = await inTime(
         getSupabaseBrowserClient().rpc(
            'submit_my_paper' as never,
            { p_paper: paper, p_files: batch, p_amount: terms.amount ?? null, p_repay: terms.repay ?? null } as never
         ),
         SUBMIT_LIMIT_MS
      ).catch(noAnswer);
      if (!error || !stillUsable(error)) onIn?.(sent, batch.length);
      if (error) return { ok: false, error: /too many/i.test(error.message) ? 'too_many' : 'failed', ...(sent ? { sent } : {}) };
      sent += batch.length;
      id = typeof data === 'string' ? data : null;
   }
   return { ok: true, count: sent, id };
};

/**
 * Uploads the files to the private income-docs bucket and records the send (submit_income_document),
 * which pings the team and starts the automatic checks. All or nothing: a file that fails is tried once more, and if
 * it fails again nothing is submitted (a send with a page missing looked fine to them and came back as "not enough").
 * Sending the same files again uploads only the ones that did not go up.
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
   const auth = await inTime(supabase.auth.getUser(), SAVE_LIMIT_MS).catch(() => null);
   if (!auth) return { ok: false, error: 'failed' };
   const userId = auth.data.user?.id;
   if (!userId) return { ok: false, error: 'signin' };
   const uploaded: UploadedFile[] = [];
   for (const file of files) {
      const sent = await uploadPaper(userId, file);
      if (!sent) return { ok: false, error: 'failed' };
      uploaded.push(sent);
      options.onFileDone?.();
   }
   if (options.paper && uploaded.length)
      return submitPaperBatches(options.paper, uploaded, options, (from, n) => forgetKept(files.slice(from, from + n)));
   const { data: sentId, error: submitError } = !uploaded.length
      ? { data: null, error: new Error('nothing uploaded') }
      : await inTime(
           supabase.rpc('submit_income_document', {
              p_files: uploaded,
              p_note: options.note?.trim() || null,
              p_amount: options.amount ?? null,
              p_repay: options.repay ?? null
           }),
           SUBMIT_LIMIT_MS
        ).catch(noAnswer);
   if (!submitError || !stillUsable(submitError)) forgetKept(files);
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

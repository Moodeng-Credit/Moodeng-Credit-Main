import { answerIncomeDocQuestionWithPhoto, MAX_BYTES, uploadIncomeDocuments } from '@/app/documents/incomeDocUpload';
import type { BillNameAnswer } from '@/lib/billName';
import { readSendFile, SEND_MAX_BYTES, type SendPurpose, type SendReply, uploadSendFile } from '@/lib/evidence/cardSend';
import { inTime, LIST_LIMIT_MS, SAVE_LIMIT_MS } from '@/lib/inTime';
import { HISTORY_MAX_FILES } from '@/lib/paperBatches';
import {
   type MyPapers,
   type PaperId,
   paperRoute,
   parseMyPapers,
   parsePaperNotes,
   type PayslipPaid,
   SKIPPED_ANSWER
} from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The loan form's papers step talking to the server (pure logic: @/lib/papersStep). Every send goes through a
// pipeline that already exists, so the AI reads it and my_papers turns the paper done by itself:
//   history, payslips, where the pay arrives → the /documents send (submit_my_paper = submit_income_document + which paper)
//   the bill, the GScore → the evidence card read (check-loan-input evidence_card_read; its gate opens while papers_rule is on)

/** "I'm paid in cash" on the "Where your pay arrives" row (say_paid_in_cash): true when the server saved it. Never throws. */
export async function sayPaidInCash(): Promise<boolean> {
   try {
      const { data, error } = await inTime(getSupabaseBrowserClient().rpc('say_paid_in_cash' as never), SAVE_LIMIT_MS);
      return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
   } catch {
      return false;
   }
}

/** How often they are paid, tapped on the payslips card: true when the server saved it. Never throws. */
export async function savePaidOften(paid: PayslipPaid): Promise<boolean> {
   try {
      const { data, error } = await inTime(
         getSupabaseBrowserClient().rpc('save_paid_often' as never, { p_paid: paid } as never),
         SAVE_LIMIT_MS
      );
      return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
   } catch {
      return false;
   }
}

/**
 * my_papers(reason) for the signed-in borrower. Null on any error: the request may go out, the backstop checks it.
 * `amount` = what they ask for on the form: over $20 the history is two months. No amount (null) = the list as it is.
 */
export async function fetchMyPapers(reason: string, amount?: number | null): Promise<MyPapers | null> {
   try {
      const { data, error } = await inTime(
         getSupabaseBrowserClient().rpc('my_papers_for' as never, { p_reason: reason ?? '', p_amount: amount || null } as never),
         LIST_LIMIT_MS
      );
      return error ? null : parseMyPapers(data);
   } catch {
      return null;
   }
}

/** Their words for one question about a paper. Returns how many the form still asks about it, or null when it did not save. */
const savePaperAnswer = async (doc: string, questionId: string, answer: string): Promise<number | null> => {
   const { data, error } = await inTime(
      getSupabaseBrowserClient().rpc('answer_my_paper_question' as never, { p_doc: doc, p_qid: questionId, p_answer: answer } as never),
      SAVE_LIMIT_MS
   );
   return error || typeof data !== 'number' || data < 0 ? null : data;
};

/** Answer one of our AI's questions about a paper, in words or with a screenshot. False = not saved. Never throws. */
export async function answerPaperQuestion(doc: string, questionId: string, answer: string | File): Promise<boolean> {
   try {
      const left =
         typeof answer === 'string'
            ? await savePaperAnswer(doc, questionId, answer)
            : await answerIncomeDocQuestionWithPhoto(doc, questionId, answer, savePaperAnswer);
      return left !== null;
   } catch {
      return false;
   }
}

/** The request goes out with these left open: saved as skipped, one after the other (the last one starts the read of their answers). Never throws. */
export async function skipPaperQuestions(open: ReadonlyArray<{ doc: string; id: string }>): Promise<void> {
   for (const q of open) await answerPaperQuestion(q.doc, q.id, SKIPPED_ANSWER);
}

/** The notes they can still change (my_paper_notes), by paper. Nothing on any error: the box just starts empty. */
export async function fetchPaperNotes(): Promise<Partial<Record<PaperId, string>>> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_paper_notes' as never);
      return error ? {} : parsePaperNotes(data);
   } catch {
      return {};
   }
}

/** The signed-in account, from this phone's own session. null = none, or it did not answer. */
export async function sessionUserId(): Promise<string | null> {
   try {
      return (await getSupabaseBrowserClient().auth.getSession()).data.session?.user?.id ?? null;
   } catch {
      return null;
   }
}

const NOTE_TRY_MS = 12_000;
const NOTE_AGAIN_MS = 1500;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Save the note next to one paper ('' takes it back), for the account `who` that wrote it. For the team to read; it
 * never makes a paper done. Two tries with a short wait between them (a note saved on the way out has nobody left to
 * try again), each with a time limit. Never throws.
 */
export async function savePaperNote(id: PaperId, note: string, who: string | null): Promise<boolean> {
   const once = async () => {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), NOTE_TRY_MS);
      try {
         if (who == null || (await sessionUserId()) !== who) return false;
         const { data, error } = await getSupabaseBrowserClient()
            .rpc('save_paper_note' as never, { p_paper: id, p_note: note } as never)
            .abortSignal(stop.signal);
         return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
      } catch {
         return false;
      } finally {
         clearTimeout(timer);
      }
   };
   if (await once()) return true;
   await pause(NOTE_AGAIN_MS);
   return once();
}

export type PaperSendResult =
   /** id = the send, as the row's `doc` will name it. */
   | { ok: true; id?: string | null }
   | {
        ok: false;
        error: 'too_many' | 'too_many_files' | 'too_big' | 'failed' | 'signin' | 'limit';
        /** Files that did go in. */ sent?: number;
     }
   /** A bill / GScore read that came back: the row can say the exact fix at once. */
   | { ok: true; card: SendReply };

/** "I don't have one" on the electric bill row, with how they pay for it (say_no_electric_bill): true when saved. Never throws. */
export async function sayNoElectricBill(how: string): Promise<boolean> {
   try {
      const { data, error } = await inTime(
         getSupabaseBrowserClient().rpc('say_no_electric_bill' as never, { p_how: how } as never),
         SAVE_LIMIT_MS
      );
      return !error && (data as { ok?: boolean } | null)?.ok === true;
   } catch {
      return false;
   }
}

/**
 * "I can't get this": the paper and why (say_cant_get_paper). A note for the team, it changes no paper. Gives back the note as
 * saved (what they wrote there earlier today stays in it), null when it was not saved. Never throws.
 */
export async function sayCantGetPaper(id: PaperId, why: string): Promise<string | null> {
   try {
      const { data, error } = await inTime(
         getSupabaseBrowserClient().rpc('say_cant_get_paper' as never, { p_paper: id, p_why: why } as never),
         SAVE_LIMIT_MS
      );
      const said = data as { ok?: boolean; note?: string } | null;
      return !error && said?.ok === true ? (said.note ?? `Can't get this: ${why}`) : null;
   } catch {
      return null;
   }
}

/** Who the name on a bill is to them (say_bill_name): true when saved. Never throws. */
export async function sayBillName(key: string, answer: BillNameAnswer): Promise<boolean> {
   try {
      const { data, error } = await inTime(
         getSupabaseBrowserClient().rpc(
            'say_bill_name' as never,
            { p_key: key, p_who: answer.who, p_name: answer.name ?? null, p_words: answer.words ?? null } as never
         ),
         SAVE_LIMIT_MS
      );
      return !error && (data as { ok?: boolean } | null)?.ok === true;
   } catch {
      return false;
   }
}

/** Send one paper's files, 10 a send (paperBatches). */
export async function sendPaper(
   id: PaperId,
   files: File[],
   terms: { amount?: number | null; repay?: number | null; medical?: boolean; onFileDone?: () => void } = {}
): Promise<PaperSendResult> {
   const route = paperRoute(id);
   if (route.kind === 'document') {
      if (files.some((f) => f.size > MAX_BYTES)) return { ok: false, error: 'too_big' };
      // Never a part of what they picked: a month left out without a word looks like a month we did not get.
      if (files.length > HISTORY_MAX_FILES) return { ok: false, error: 'too_many_files' };
      const result = await uploadIncomeDocuments(files, {
         paper: id,
         amount: terms.amount ?? null,
         repay: terms.repay ?? null,
         onFileDone: terms.onFileDone
      });
      return result.ok ? { ok: true, id: result.id } : result;
   }
   // The bill / GScore read takes one file at a time: read each until one is good.
   let last: SendReply | null = null;
   for (const file of files.slice(0, 3)) {
      if (file.size > SEND_MAX_BYTES) return { ok: false, error: 'too_big' };
      const purpose: { purpose?: SendPurpose } =
         id === 'papers_electric' ? { purpose: 'electric' } : route.card === 'bill' && terms.medical ? { purpose: 'medical' } : {};
      const path = await uploadSendFile(route.card, file, purpose);
      if (!path) return { ok: false, error: 'failed' };
      last = await readSendFile(route.card, path, purpose);
      if (last.reason === 'limit') return { ok: false, error: 'limit' };
      if (last.readable) break;
   }
   return last ? { ok: true, card: last } : { ok: false, error: 'failed' };
}

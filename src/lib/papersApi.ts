import { MAX_BYTES, MAX_FILES, uploadIncomeDocuments } from '@/app/documents/incomeDocUpload';
import { readSendFile, SEND_MAX_BYTES, type SendReply, uploadSendFile } from '@/lib/evidence/cardSend';
import { type MyPapers, type PaperId, paperRoute, parseMyPapers, parsePaperNotes } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The loan form's papers step talking to the server (pure logic: @/lib/papersStep). Every send goes through a
// pipeline that already exists, so the AI reads it and my_papers turns the paper done by itself:
//   history, payslips, where the pay arrives → the /documents send (submit_my_paper = submit_income_document + which paper)
//   the bill, the GScore → the evidence card read (check-loan-input evidence_card_read; its gate opens while papers_rule is on)

/** "I'm paid in cash" on the "Where your pay arrives" row (say_paid_in_cash): true when the server saved it. Never throws. */
export async function sayPaidInCash(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('say_paid_in_cash' as never);
      return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
   } catch {
      return false;
   }
}

/** my_papers(reason) for the signed-in borrower. Null on any error: the request may go out, the backstop checks it. */
export async function fetchMyPapers(reason: string): Promise<MyPapers | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_papers' as never, { p_reason: reason ?? '' } as never);
      return error ? null : parseMyPapers(data);
   } catch {
      return null;
   }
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

/** Save the note next to one paper ('' takes it back). For the team to read; it never makes a paper done. Never throws. */
export async function savePaperNote(id: PaperId, note: string): Promise<boolean> {
   const once = async () => {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('save_paper_note' as never, { p_paper: id, p_note: note } as never);
         return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
      } catch {
         return false;
      }
   };
   // Once more for a dropped connection: a note saved on the way out has nobody left to try again.
   return (await once()) || once();
}

export type PaperSendResult =
   | { ok: true }
   | { ok: false; error: 'too_many' | 'too_big' | 'failed' | 'signin' | 'limit' }
   /** A bill / GScore read that came back: the row can say the exact fix at once. */
   | { ok: true; card: SendReply };

/** Send one paper's files (one send per paper, with all its files: the /documents cap is 5 sends a day). */
export async function sendPaper(
   id: PaperId,
   files: File[],
   terms: { amount?: number | null; repay?: number | null; medical?: boolean } = {}
): Promise<PaperSendResult> {
   const route = paperRoute(id);
   if (route.kind === 'document') {
      const picked = files.slice(0, MAX_FILES);
      if (picked.some((f) => f.size > MAX_BYTES)) return { ok: false, error: 'too_big' };
      const result = await uploadIncomeDocuments(picked, { paper: id, amount: terms.amount ?? null, repay: terms.repay ?? null });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
   }
   // The bill / GScore read takes one file at a time: read each until one is good.
   let last: SendReply | null = null;
   for (const file of files.slice(0, 3)) {
      if (file.size > SEND_MAX_BYTES) return { ok: false, error: 'too_big' };
      const purpose = route.card === 'bill' && terms.medical ? { purpose: 'medical' as const } : {};
      const path = await uploadSendFile(route.card, file, purpose);
      if (!path) return { ok: false, error: 'failed' };
      last = await readSendFile(route.card, path, purpose);
      if (last.reason === 'limit') return { ok: false, error: 'limit' };
      if (last.readable) break;
   }
   return last ? { ok: true, card: last } : { ok: false, error: 'failed' };
}

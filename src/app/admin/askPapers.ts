// "Ask for what's missing" on an opened request (George, 2026-12-18). Pure: what DeepSeek is shown, what the team sees
// before Send, and what they wrote on our links. The papers themselves come from the server (admin_ask_papers).
import type { AdminProofRequest, AskDraft } from '@/app/admin/adminSupabase';
import type { PaperFiles } from '@/app/admin/documentChecks';
import { type AskMissing, bkk } from '@/app/admin/requestPipeline';
import type { SentItem } from '@/app/admin/user/files/filesModel';

export type LinkAnswer = { key: string; asked: string; text: string; cant: boolean; at: string; looked: boolean };

/** Every answer they typed on a proof link, newest first: "I can't get this" has no file, so nothing else shows it. Pure. */
export function linkAnswers(
   proofs: readonly Pick<AdminProofRequest, 'id' | 'items' | 'answers' | 'submitted_at' | 'reviewed_at'>[]
): LinkAnswer[] {
   return proofs
      .flatMap((p) =>
         (p.items ?? []).flatMap((i) => {
            const a = p.answers?.[i.id];
            const text = a?.text?.trim();
            return text && p.submitted_at
               ? [
                    {
                       key: `${p.id}|${i.id}`,
                       asked: i.label,
                       text,
                       cant: a?.missing === true,
                       at: p.submitted_at,
                       looked: Boolean(p.reviewed_at && p.reviewed_at >= p.submitted_at)
                    }
                 ]
               : [];
         })
      )
      .sort((a, b) => b.at.localeCompare(a.at));
}

/** What DeepSeek gets: no name, no account, only the papers, their words and the list of files. Pure. */
export const askFacts = (ask: AskMissing, answers: readonly LinkAnswer[], items: readonly SentItem[]) => ({
   papers: ask.papers,
   answers: answers.map(({ asked, text, cant }) => ({ asked, text, cant })),
   files: items.map((i) => ({ name: i.name, place: i.place, day: bkk(i.at) }))
});

/** One line under a paper before Send. `file` = the file to open first. */
export type AskHint = { words: string; file: string | null; ai: boolean };

/**
 * What to look at before asking: DeepSeek's note, else what we know ourselves (files under this paper that don't count).
 * `items` is the list the AI was given, so its file numbers fit. Pure.
 */
export function askHint(
   paperId: string,
   draft: AskDraft | null,
   items: readonly SentItem[],
   papers: readonly PaperFiles[]
): AskHint | null {
   const note = draft?.notes.find((n) => n.paper === paperId);
   if (note?.kind === 'sent') {
      const file = items[(note.file ?? 0) - 1];
      if (file) return { words: `They may have sent this already. ${note.words}`, file: file.key, ai: true };
   }
   if (note?.kind === 'said') return { words: note.words, file: null, ai: true };
   const own = papers.find((p) => p.paper.id === paperId)?.items[0];
   return own ? { words: `They sent ${own.name} on ${bkk(own.at)}, but it doesn’t count for this loan.`, file: own.key, ai: false } : null;
}

/** The papers to start unticked: DeepSeek found a file that may be it, so a person looks before they are asked twice. Pure. */
export const alreadySent = (draft: AskDraft | null): string[] => (draft?.notes ?? []).filter((n) => n.kind === 'sent').map((n) => n.paper);

/** The words that go to their phone (proofRequests.ts sendMessage), so the team knows what they read. Pure. */
export const askPreview = (labels: readonly string[]) => `Your request is waiting, not rejected. Please send: ${labels.join(', ')}.`;

export const afterAsk = (name: string, asked: string, removeAt: string | null) =>
   `${name}: asked for ${asked}. ${
      removeAt ? `If nothing comes, the request is removed ${bkk(removeAt)}.` : 'Their request stays until you decide.'
   }`;

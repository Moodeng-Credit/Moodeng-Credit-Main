import type { EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import { PAPER_IDS, type PaperId } from '@/lib/papersStep';

// What a borrower wrote next to a paper on the loan form (public.paper_notes), shown on that paper's row of the evidence
// card. Their words, not evidence: it changes no row's state, number or decision. Pure.

/** `at` = the day in Manila, YYYY-MM-DD. */
export type TeamPaperNote = { paper: PaperId; note: string; at: string };

const ROW: Record<PaperId, EvidenceKey | null> = {
   papers_history: 'history',
   papers_payslips: 'payslip',
   papers_pay_lands: 'landing',
   papers_bill: 'bills',
   papers_electric: 'bills',
   // the card has no GScore row
   papers_gscore: null
};
const NAME: Record<PaperId, string> = {
   papers_history: 'history',
   papers_payslips: 'payslips',
   papers_pay_lands: 'where the pay arrives',
   papers_bill: 'bill',
   papers_electric: 'electric bill',
   papers_gscore: 'GScore'
};

/** admin_paper_notes' answer: known papers with words in them. Pure. */
export function teamPaperNotes(raw: unknown): TeamPaperNote[] {
   if (!Array.isArray(raw)) return [];
   return raw.flatMap((x: unknown) => {
      const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      const paper = PAPER_IDS.find((id) => id === r.paper);
      const note = typeof r.note === 'string' ? r.note.trim() : '';
      const at = typeof r.at === 'string' ? Date.parse(r.at) : NaN;
      return paper && note && Number.isFinite(at) ? [{ paper, note, at: new Date(at + 8 * 3_600_000).toISOString().slice(0, 10) }] : [];
   });
}

/** The note for one row of the card; `null` = the ones no row shows. Pure. */
export const notesForRow = (notes: readonly TeamPaperNote[] | undefined, key: EvidenceKey | null): TeamPaperNote[] =>
   (notes ?? []).filter((n) => ROW[n.paper] === key);
export const noteAbout = (n: TeamPaperNote): string => NAME[n.paper];

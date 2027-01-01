// The loan form's cards on the other doors (2026-12-31): /documents, a send link, a proof link and Home met the same wrong papers with one
// line, or none. Here: which card a door may show, from what that door knows. A row of their list (my_papers) = the whole card. A door that
// only has the check's reason (no sign-in, so it never sees their list) = the plain card for that paper. Never a guess. Pure.
import { documentFault, type FaultCardWords, type FaultPaper, heldMonth, type PaperFault, paperFault } from '@/lib/paperFaults';
import type { MyPapers, Paper, PaperCode, PaperId, PapersLanguage, SawWhy } from '@/lib/papersStep';
import { type BeforeCard, payslipsBefore } from '@/lib/payslipsBefore';
import { TWO_MONTHS_LABEL, twoMonthsFrom } from '@/lib/twoMonths';

/** fault = something they sent needs a fix, or some of the days are here; before = which payslips to send, nothing sent yet. */
export type DoorCard =
   | { row: FaultPaper; fault: PaperFault; before?: undefined }
   | { row: FaultPaper; before: BeforeCard; fault?: undefined };
export const doorWords = (card: DoorCard): FaultCardWords => card.fault ?? card.before;

/** The card for one row of their list, or null: nothing to fix, with us, a question first, or its own password box is on the page. Pure. */
export function rowCard(row: Paper | null | undefined, lang: PapersLanguage, now = new Date()): DoorCard | null {
   if (!row || row.ask || row.checking || row.code === 'locked_pdf') return null;
   const held = heldMonth(row);
   const faulty: FaultPaper | null = held ?? (row.state === 'not_enough' && row.code ? row : null);
   const fault = faulty && paperFault(faulty, lang, now);
   if (faulty && fault) return { row: faulty, fault };
   const before = payslipsBefore(row, lang, null);
   // "How often are you paid?" is asked on the loan form only: there the answer changes the row.
   return before && before.variant !== 'ask' ? { row, before } : null;
}

/** The row a link's item stands for: the papers rule gives both the same id. Any other item: none. Pure. */
export const rowOfItem = (papers: MyPapers | null, id: string): Paper | null =>
   papers?.on ? (papers.papers.find((p) => p.id === id) ?? null) : null;
/** Home's list of what we need has no ids, only the same words the row has. Two rows with the same words: none. Pure. */
export const rowOfLabel = (papers: MyPapers | null, label: string): Paper | null => {
   const same = papers?.on ? papers.papers.filter((p) => p.label === label) : [];
   return same.length === 1 ? same[0] : null;
};
/** The row their newest send on /documents was read for. Pure. */
export const rowOfDoc = (papers: MyPapers | null, doc: string | null): Paper | null =>
   (doc && papers?.on && papers.papers.find((p) => p.doc === doc)) || null;

/** The check's own reasons (get_send_link) that say something about the paper that was asked; the rest is about the file. */
const REASON_CODE: Partial<Record<string, PaperCode>> = {
   unreadable: 'unreadable',
   cut_off: 'cut_off',
   not_financial: 'wrong_paper',
   old_document: 'old_history',
   short_history: 'short_history',
   no_income: 'no_money'
};
const FILE_REASONS: ReadonlySet<string | null> = new Set(['scanned_pdf', 'unsupported_file']);
const HISTORIES: ReadonlySet<string> = new Set<PaperId>(['papers_history', 'papers_pay_lands']);
const LABEL: Partial<Record<PaperId, string>> = {
   papers_history: 'One month of GCash or bank history',
   papers_payslips: 'Payslips for the whole month'
};

/**
 * A send link: no sign-in, so only the reason, and which paper the link was made for. With both, that paper's plain card; else the card
 * for a paper nobody asked for by name. `why` = the server's one word about the paper. `two` = the link of somebody who needs two months. Pure.
 */
export function linkCard(
   reason: string | null,
   paper: string | null,
   lang: PapersLanguage,
   two = false,
   now = new Date(),
   why: SawWhy | null = null
): { row: FaultPaper | null; fault: PaperFault } {
   // With a word about the paper, a file we could not read is that card too.
   const code = REASON_CODE[reason ?? ''] ?? (why && FILE_REASONS.has(reason) ? 'unreadable' : undefined);
   const label = LABEL[paper as PaperId];
   const isHistory = HISTORIES.has(paper ?? '');
   // Too old, too short, no money in it: said of a history. Of a payslip the check means something this page cannot tell.
   const fits = code && (isHistory || (label && code !== 'old_history' && code !== 'short_history' && code !== 'no_money'));
   // A page without its list: that, also on a link for where the pay arrives.
   const noList = code === 'no_money' && why === 'no_rows' && paper !== 'papers_history';
   if (code && fits && !noList) {
      const row: FaultPaper = {
         id: paper as PaperId,
         code,
         days: null,
         label: two && paper === 'papers_history' ? TWO_MONTHS_LABEL : (label ?? ''),
         hint: '',
         ...(why ? { saw: { why } } : {}),
         ...(two && paper === 'papers_history' ? { from: twoMonthsFrom(now) } : {})
      };
      const fault = paperFault(row, lang, now);
      if (fault) return { row, fault };
   }
   const fault = documentFault(reason, lang, why);
   // This page has no password box, so nothing was tried yet: never "still locked".
   if (reason === 'password_protected') fault.title = lang === 'fil' ? 'May password ang PDF mo' : 'Your PDF has a password'; // FIL: native check
   return { row: null, fault };
}

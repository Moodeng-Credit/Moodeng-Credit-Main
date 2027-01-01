// The PDF of a money history first, screenshots second (George, 2026-12-31). Measured on live over 30 days: a PDF shows the whole
// month nearly every time, two of three histories sent as screenshots are too short or have holes. Here: when a card may say
// "Easier: get the PDF", what the empty row says first, and how the newest file was sent. The routes: @/lib/papersHowTo.
import type { FaultPaper, PaperFault } from '@/lib/paperFaults';
import { paperApp } from '@/lib/paperFaults';
import { hasPdf } from '@/lib/papersHowTo';
import { type PapersLanguage, SAW_APPS, type SawApp } from '@/lib/papersStep';

// ── how it was sent ─────────────────────────────────────────────────────────────────────────────────────────────────
export type SentAs = 'photos' | 'pdf';
/** Every file a photo = photos; one PDF among them = pdf. Pure. */
export const sentAs = (files: ReadonlyArray<Pick<File, 'type' | 'name'>>): SentAs =>
   files.some((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) ? 'pdf' : 'photos';

const SENT_KEY = (person: string) => `papers_history_sent_as:${person}`;
/** Kept with the id the server gave the send, so it never speaks about another file (a link, Messenger, another phone). */
export function saveSentAs(person: string | null | undefined, doc: string | null, as: SentAs): void {
   if (!person || !doc) return;
   try {
      window.localStorage.setItem(SENT_KEY(person), `${as}:${doc}`);
   } catch {
      // Storage blocked: the card says nothing about the PDF.
   }
}
/** How the file this row speaks of was sent, or null: we do not know. */
export function readSentAs(person: string | null | undefined, doc: string | null): SentAs | null {
   if (!person || !doc) return null;
   try {
      const saved = window.localStorage.getItem(SENT_KEY(person));
      return saved === `photos:${doc}` ? 'photos' : saved === `pdf:${doc}` ? 'pdf' : null;
   } catch {
      return null;
   }
}

/**
 * How the file this card speaks of was sent: the server's word, for a file from any door (a link, Messenger, another phone), else
 * what this phone kept. `held` = the days we have of a month, with no fault on a file: the window says it then.
 */
export const paperSentAs = (paper: Pick<FaultPaper, 'saw' | 'window' | 'late'>, kept: SentAs | null): SentAs | null =>
   (paper.late ? paper.window?.as : paper.saw?.as) ?? kept;

// ── the line on the card ────────────────────────────────────────────────────────────────────────────────────────────
const LINE_ON: ReadonlySet<string> = new Set(['dates', 'gap', 'so_far']);
/**
 * The app whose PDF is the easier way, or null = no such line: it was a PDF, or we do not know how it was sent, or which app, or
 * that app makes no PDF for the days we ask. Pure.
 */
export function easierPdf(
   paper: FaultPaper,
   fault: Pick<PaperFault, 'code' | 'variant'>,
   as: SentAs | null,
   now = new Date()
): SawApp | null {
   if (paper.id !== 'papers_history' || fault.code !== 'short_history' || !LINE_ON.has(fault.variant) || as !== 'photos') return null;
   const app = paperApp(paper);
   return app && hasPdf(app, paper, now) === 'one' ? app : null;
}

export const PDF_COPY = {
   en: { easier: (app: SawApp) => `Easier: get the PDF from ${SAW_APPS[app]}. One file, no gaps.` },
   fil: { easier: (app: SawApp) => `Mas madali: kunin ang PDF sa ${SAW_APPS[app]}. Isang file, walang kulang.` } // FIL: native check
} as const satisfies Record<PapersLanguage, unknown>;

// ── before anything is sent ─────────────────────────────────────────────────────────────────────────────────────────
/** The server's two hints for one month, with the PDF named first. Any other hint: null, as it is. Pure. */
export function pdfHint(hint: string, lang: PapersLanguage): string | null {
   const fil = lang === 'fil';
   if (hint === 'The last 30 days, or last month’s full statement, with the dates showing')
      return fil
         ? 'Mas sigurado ang PDF: huling 30 araw o buong nakaraang buwan. O screenshots.' // FIL: native check
         : 'Best: a PDF of the last 30 days or all of last month. Or screenshots with the dates.';
   const same = /^From the same (GCash|Maya) as last time: all of the last 30 days, with the dates showing$/.exec(hint)?.[1];
   // Maya makes no PDF on the day itself.
   if (same !== 'GCash') return null;
   return fil
      ? 'Sa parehong GCash tulad ng dati. Mas sigurado ang PDF ng huling 30 araw. O screenshots.' // FIL: native check
      : 'From the same GCash as last time. Best: a PDF of the last 30 days. Or screenshots with the dates.';
}
/** The example sheet's line under its title, for one month. */
export const PDF_SHEET: Record<PapersLanguage, string> = {
   en: 'Best: the PDF from your app. Or screenshots: scroll down, screenshot again.',
   fil: 'Pinakasigurado: ang PDF mula sa app mo. O screenshots: scroll pababa, screenshot ulit.' // FIL: native check
};

// "No answer" is never "a clean paper" (2026-12-31). A made-up payslip with "SAMPLE PAYSLIP - NOT AN OFFICIAL PAYROLL DOCUMENT" printed on it was
// approved by itself in one of five runs: the look for such words got no answer that time, and no answer ended the same way as nothing found.
//
// A look at a photo that gets no answer is asked again while there is time (askAgain). Still none: the send gets an orange flag of its own, as
// gambling_not_checked is for the betting look (incomeDocPhotos.ts): a person looks, nothing approves itself, "Not AI-made" is not a ✅.
// It is our failure, not theirs: no points off, not told to the AI opinion (what that asks goes to the borrower), and they are told and asked
// nothing because of it. lateLooks.ts looks again later and takes the flag away. Pure.
//
// Waiting for Claude's batch (claudeLine.ts) is not "no answer": it is never asked again in the same run, and the caller is told.
import { waitsForClaude } from './claudeLine.ts';

export const SAMPLE_UNCHECKED_FLAG = 'sample_not_checked';
export const GARBLED_UNCHECKED_FLAG = 'garbled_not_checked';
/** Not an AI look: our question whether another account sent the same paper (othersLook.ts). */
export const OTHERS_UNCHECKED_FLAG = 'other_accounts_not_checked';
/** Changed numbers on a picture (changedNumbers.ts). */
export const NUMBERS_UNCHECKED_FLAG = 'numbers_not_checked';
/** The looks that are asked again later (lateLooks.ts). */
export const LATER_LOOKS: ReadonlySet<string> = new Set([SAMPLE_UNCHECKED_FLAG, GARBLED_UNCHECKED_FLAG, OTHERS_UNCHECKED_FLAG, NUMBERS_UNCHECKED_FLAG]);
/**
 * Claude is the reader and these pictures were read by the backup reader: the batch did not come for 20 hours, or Claude could not (claudeLine.ts). That
 * one does not see a number that was changed (a made-up statement with digits out of line passed it), so nobody has looked for that: a person does.
 * No later look takes this one away.
 */
export const BACKUP_READER_FLAG = 'backup_reader_only';
export const backupReaderFlag = (): { code: string; severity: 'orange'; detail: string } => ({
   code: BACKUP_READER_FLAG,
   severity: 'orange',
   detail: 'Read by the backup reader, which does not see changed numbers: look at the pictures. Nothing the borrower did.'
});
export const NOT_LOOKED: ReadonlySet<string> = new Set([...LATER_LOOKS, BACKUP_READER_FLAG]);
export const notLooked = (flags: ReadonlyArray<{ code: string }> | null | undefined): boolean =>
   (flags ?? []).some((f) => NOT_LOOKED.has(f.code));

const WHAT: Record<string, string> = {
   [SAMPLE_UNCHECKED_FLAG]: 'words that say the paper is a sample',
   [GARBLED_UNCHECKED_FLAG]: 'printed words that came out wrong',
   [NUMBERS_UNCHECKED_FLAG]: 'numbers that look changed'
};
/** `files` = the names of the files nobody looked at. */
export const notLookedFlag = (code: string, files: readonly string[]): { code: string; severity: 'orange'; detail: string } => {
   const names = [...new Set(files)];
   const which = names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
   return {
      code,
      severity: 'orange',
      detail: `Not looked at for ${WHAT[code]}: ${which}. Our check gave no answer, nothing the borrower did. Please open ${names.length === 1 ? 'it' : 'them'} yourself.`
   };
};

export const othersNotCheckedFlag = (): { code: string; severity: 'orange'; detail: string } => ({
   code: OTHERS_UNCHECKED_FLAG,
   severity: 'orange',
   detail: 'Not checked whether another account sent the same paper: our database gave no answer, nothing the borrower did. It is checked again by itself.'
});

/**
 * The same on the papers that have no flags: a saved copy (document_scans.doc_checks.not_looked: a link, a bill, a history page) and the
 * sign-up grade (grade.not_looked). `files` = their paths, for the later look. app_private.papers_not_looked reads both.
 */
export type NotLooked = {
   /** LATER_LOOKS codes that are open. */
   codes: string[];
   files: string[];
   /** The team's line. */
   line: string;
   /** Since when it is open, the later looks so far, and when the last one began. */
   since?: string;
   tries?: number;
   at?: string;
};
export const NOT_LOOKED_MARK = '🔎 Not looked at';
const nameOf = (path: string) => path.split('/').pop() || path;
/** `files` = the paths nobody looked at, for each code. Null = all was looked at. Pure. */
export const notLookedOf = (open: ReadonlyArray<{ code: string; files: readonly string[] }>, nameFor: (path: string) => string = nameOf): NotLooked | null => {
   const left = open.filter((o) => o.code === OTHERS_UNCHECKED_FLAG || o.files.length);
   if (!left.length) return null;
   const files = [...new Set(left.flatMap((o) => o.files))];
   const parts = left.map((o) => {
      if (o.code === OTHERS_UNCHECKED_FLAG) return 'whether another account sent the same paper';
      const names = [...new Set(o.files.map(nameFor))];
      return `${WHAT[o.code]} (${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''})`;
   });
   return { codes: left.map((o) => o.code), files, line: `${NOT_LOOKED_MARK}: ${parts.join('; ')}. Our check gave no answer, nothing the borrower did. We look again by ourselves.` };
};

/** One look of a send, kept on the "Not AI-made" check: how many photos, and how many got an answer. */
export type LookAnswer = { look: 'sample' | 'garbled' | 'numbers'; photos: number; answered: number };

/** How often one question is asked, and how long is waited before the next time. */
export const LOOK_TRIES = 3;
const WAITS_MS = [1_500, 4_000];
/** No try is started with less time than this left. */
const LEAST_MS = 8_000;
export type LookTime = {
   /** When everything must be done (ms). */ until: number;
   now?: () => number;
   sleep?: (ms: number) => Promise<void>;
};

/** Photos looked at per send by each look: as many as a proof link holds. The form takes 20, and a long history of good screenshots must
 *  still be able to approve itself. More than this = the rest is open. */
export const LOOK_MAX_PHOTOS = 30;
/** Of those, how many at the same time: each is held in memory as text while it is asked, and the two looks run next to each other. */
export const LOOK_SIDE_BY_SIDE = 12;
/** `one` for every item, at most `n` at a time, the answers in the order of the items. The next starts as soon as one is done. */
export const sideBySide = async <T, R>(items: readonly T[], n: number, one: (item: T, i: number) => Promise<R>): Promise<R[]> => {
   const out = new Array<R>(items.length);
   let next = 0;
   const run = async () => {
      while (next < items.length) {
         const i = next++;
         out[i] = await one(items[i], i);
      }
   };
   await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
   return out;
};

/** Does this error say that the question waits for Claude's batch? Pure. */
export const isWaiting = (err: unknown): boolean => waitsForClaude(err instanceof Error ? err.message : String(err));

/**
 * `ask` again while it gives no answer (null, or it throws). It gets the time it may take. Throws only when the question waits for
 * Claude's batch, at once: nothing changes in a few seconds, and a wait is no failure. Only a look that names its line can wait.
 */
export const askAgain = async <T>(ask: (ms: number) => Promise<T | null>, most: number, t: LookTime): Promise<T | null> => {
   const now = t.now ?? Date.now;
   const sleep = t.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
   for (let i = 0; i < LOOK_TRIES; i++) {
      if (i && t.until - now() < WAITS_MS[i - 1] + LEAST_MS) return null;
      if (i) await sleep(WAITS_MS[i - 1]);
      const left = t.until - now();
      const got = await ask(Math.max(1_000, Math.min(most, left))).catch((err) => {
         if (isWaiting(err)) throw err;
         return null;
      });
      if (got !== null) return got;
   }
   return null;
};

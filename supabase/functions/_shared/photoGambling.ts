// What the team is told about betting in a money history that came as PHOTOS (2026-12-16).
//
// 2026-12-13: an applicant's GCash screenshots showed a listed betting site on many lines. Gemini, the AI that looks
// for betting on screenshots, was out of credit that week, and the amount reader (DeepSeek) saved "betting ₱0" for the
// same photos, so the statement looked clean. Now every history photo gets the Gemini line read
// (statementGambling.checkPhotosForGambling) next to the amount read, wherever it is sent, and what came out of it is
// kept on the file itself (borrower_statements.files[].gambling). This file only READS those marks and words them:
// "₱0" is only ever said when the photos were really checked.
//
// Pure, no imports: the edge functions (team cards, risk check) and the admin pages use the same rules.

/**
 * One photo file's mark (a screenshot, a photo, or a scanned PDF).
 *   ok    = every line was read (false: the AI was down, the reply was empty, the file could not be read);
 *   names = names on the team's list, printed on the photo;
 *   ai    = names only the AI calls betting (not on the list): for the team to look at, never an automatic reject.
 *   bets  = the betting rows on it (late reads only, lateBets.ts).
 * No mark on an image = a read from before this check, or a file nobody's AI read.
 */
export type PhotoMark = { ok: boolean; names?: string[]; ai?: string[]; bets?: PhotoBet[] };
/** One betting row: the name on our list, the pesos (null = not read), money back from it, the time printed for it. */
export type PhotoBet = { n: string; a: number | null; in?: true; w?: string };
export type MarkedFile = { path?: string; mime?: string | null; problem?: string | null; gambling?: PhotoMark | null };

/** Files that are not part of the history (the same list as statement_save_read's files_count). */
export const NOT_COUNTED = new Set(['locked', 'upload_failed', 'wrong_doc', 'unreadable']);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []);
const uniq = (v: string[]) => [...new Set(v)];

/** A statement row (files with their marks), or the risk check's facts (counted in SQL: statement_facts). */
export type BettingFacts = {
   bet_total_php?: number | null;
   bet_names?: string[] | null;
   files?: MarkedFile[] | null;
   gambling_photos?: number | null;
   gambling_unchecked?: number | null;
   gambling_ai?: string[] | null;
};
export type BettingView = {
   /** Betting money in the rows that were read. */
   total: number;
   /** Listed names found, in the rows or on the photos. */
   names: string[];
   /** For the team to look at: names only the AI calls betting, and listed names on a photo that is not a history. */
   maybe: string[];
   /** History photos in the statement, and how many of them were not checked line by line. */
   photos: number;
   unchecked: number;
};

/** What is known about betting in one statement. Pure. */
export const bettingView = (s: BettingFacts): BettingView => {
   const names = uniq(list(s.bet_names));
   const total = Math.max(0, Math.round(Number(s.bet_total_php) || 0));
   if (!Array.isArray(s.files)) {
      const unchecked = Math.max(0, Number(s.gambling_unchecked) || 0);
      return { total, names, maybe: uniq(list(s.gambling_ai)).filter((n) => !names.includes(n)), photos: Math.max(unchecked, Number(s.gambling_photos) || 0), unchecked };
   }
   let photos = 0;
   let unchecked = 0;
   const maybe: string[] = [];
   for (const f of s.files) {
      const mark = f?.gambling ?? null;
      maybe.push(...list(mark?.ai), ...list(mark?.names));
      if (NOT_COUNTED.has(f?.problem ?? '') || !(mark || /^image\//i.test(f?.mime ?? ''))) continue;
      photos += 1;
      if (mark?.ok !== true) unchecked += 1;
   }
   return { total, names, maybe: uniq(maybe).filter((n) => !names.includes(n)), photos, unchecked };
};

/** Betting was found (money in the rows, or a listed name). Pure. */
export const bettingFound = (v: BettingView): boolean => v.total > 0 || v.names.length > 0;

/** "2 of 3 photos couldn’t be checked for gambling", or null when all were. Pure. */
export const notCheckedWords = (v: Pick<BettingView, 'photos' | 'unchecked'>): string | null => {
   if (!v.unchecked) return null;
   const which = v.photos > 1 ? `${v.unchecked} of ${v.photos} photos` : 'the photo';
   return `${which} couldn’t be checked for gambling`;
};

/**
 * The words for a one-line summary. `instead` replaces "betting ₱0" when that would be wrong (a name was found but no
 * amount, or photos were not checked); null = the amount can be said as it is. `more` comes after it. Pure.
 */
export const bettingNotes = (v: BettingView): { instead: string | null; more: string[] } => {
   const open = notCheckedWords(v);
   const named = !v.total && v.names.length ? `betting found: ${v.names.slice(0, 3).join(', ')} (amount not read)` : null;
   const instead = named ?? (v.total ? null : open);
   return {
      instead,
      more: [
         ...(open && instead !== open ? [open] : []),
         ...(v.maybe.length ? [`🎰 may be betting, please look: ${v.maybe.slice(0, 3).join(', ')}`] : [])
      ]
   };
};

/** What the photos of a history that was not used ("other proof given") say about betting: nothing when they are read and clean. Pure. */
export const unusedPhotoNotes = (s: BettingFacts): string[] => {
   const n = bettingNotes(bettingView(s));
   return [...(n.instead ? [n.instead] : []), ...n.more];
};

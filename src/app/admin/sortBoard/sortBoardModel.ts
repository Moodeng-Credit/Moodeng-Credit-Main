import type { SortMove, SortResult } from '@/app/admin/applicantSorting';

import type { Applicant } from '../../../../supabase/functions/_shared/newApplicantsList';

// The sort board's words and sums, with no React and no network: which side a person is on, the moves Confirm sends,
// and the day they applied in Bangkok time.

/** wait = not moved (stays waiting), yes = Approve (good fit, book a call), no = Reject (not a fit). */
export type Side = 'wait' | 'yes' | 'no';
export type Sides = Record<string, 'yes' | 'no'>;
export type Reasons = Record<string, string>;

export const SIDE_NAME: Record<Side, string> = { wait: 'Waiting', yes: 'Approve', no: 'Reject' };
/** Left to right, the same on a phone and on a computer. */
export const SIDE_ORDER: readonly Side[] = ['no', 'wait', 'yes'];

export const YES_MEANS = 'They get a message to book their 15-minute call. This does not let them borrow yet.';
export const NO_MEANS = 'Their account is turned down and they get a kind message now. This is final: you cannot undo it from this board.';

export const sideOf = (sides: Sides, userId: string): Side => sides[userId] ?? 'wait';

/** A person with no pre-screening to decide on can be seen but not moved. */
export const canSort = (a: Applicant): boolean => Boolean(a.screenId);

/** What Confirm sends: the approved first, then the others, each in the order of the list. */
export const movesOf = (people: Applicant[], sides: Sides, reasons: Reasons): SortMove[] => {
   const moves: SortMove[] = [];
   for (const side of ['yes', 'no'] as const) {
      for (const a of people) {
         if (sides[a.userId] !== side || !a.screenId) continue;
         moves.push({
            userId: a.userId,
            screenId: a.screenId,
            name: a.name,
            side,
            reason: side === 'no' ? (reasons[a.userId] ?? null) : null
         });
      }
   }
   return moves;
};

/** After a move the keyboard goes to the next person of the same list, else the one before. Null = the list is empty. */
export const neighbour = (ids: string[], id: string): string | null => {
   const at = ids.indexOf(id);
   if (at < 0) return null;
   return ids[at + 1] ?? ids[at - 1] ?? null;
};

const ZONE = 'Asia/Bangkok';
const bangkokDay = (at: Date): string => at.toLocaleDateString('en-CA', { timeZone: ZONE });
const noon = (day: string): number => Date.parse(`${day}T12:00:00+07:00`);

/** From this many days on, the wait is shown as a warning. */
const LONG_WAIT_DAYS = 14;

/** "Applied today", "Applied Tue 22 Dec, 2 days ago", "Waiting 37 days, since Tue 17 Nov". Days are Bangkok days. */
export const appliedLine = (a: Pick<Applicant, 'appliedAt' | 'signedUpAt'>, now = new Date()): { text: string; long: boolean } => {
   const iso = a.appliedAt ?? a.signedUpAt;
   const at = new Date(iso);
   if (Number.isNaN(at.getTime())) return { text: 'Day not known', long: false };
   const verb = a.appliedAt ? 'Applied' : 'Signed up';
   const days = Math.max(0, Math.round((noon(bangkokDay(now)) - noon(bangkokDay(at))) / 86_400_000));
   const date = at.toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
   if (days === 0) return { text: `${verb} today`, long: false };
   if (days === 1) return { text: `${verb} yesterday`, long: false };
   if (days >= LONG_WAIT_DAYS) return { text: `Waiting ${days} days, since ${date}`, long: true };
   return { text: `${verb} ${date}, ${days} days ago`, long: false };
};

/** "1 person", "3 people" */
export const people = (n: number): string => (n === 1 ? '1 person' : `${n} people`);

/** What came back, for every move that was sent. A move with no answer is shown as not done, never as done. */
export const settle = (moves: SortMove[], got: Record<string, SortResult>, missing: string): Record<string, SortResult> => {
   const all: Record<string, SortResult> = {};
   for (const m of moves) all[m.userId] = got[m.userId] ?? { userId: m.userId, ok: false, text: missing };
   return all;
};

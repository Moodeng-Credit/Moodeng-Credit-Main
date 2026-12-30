import type { SortMove, SortResult } from '@/app/admin/applicantSorting';

import { ASK_MIN, type AskDraft, type AskQuestion } from '../../../../supabase/functions/_shared/applicantAskWords';
import type { Applicant } from '../../../../supabase/functions/_shared/newApplicantsList';

// The sort board's words and sums, with no React and no network: which side a person is on, the moves Confirm sends,
// and the day they applied in Bangkok time.

/** wait = not moved (stays waiting), yes = Approve (for a call; for a loan when they are all clean), no = Reject (not a fit), ask = one question. */
export type Side = 'wait' | 'yes' | 'no' | 'ask';
export type Sides = Record<string, Exclude<Side, 'wait'>>;
export type Reasons = Record<string, string>;

export const SIDE_NAME: Record<Side, string> = { wait: 'Waiting', yes: 'Approve for call', no: 'Reject', ask: 'Ask them' };
/** Left to right, the same on a phone and on a computer. */
export const SIDE_ORDER: readonly Side[] = ['no', 'wait', 'ask', 'yes'];

export const YES_MEANS = 'They get a message to book their 15-minute call. This does not let them borrow yet.';
/** Before Confirm, for people whose spending account we have not seen (spendingSeen.ts). `may` = this admin can make the exception. */
export const notSeenWarning = (names: string[], may = false): string =>
   `${names.length === 1 ? names[0] : `${names.length} people`}: we have not seen the account ${names.length === 1 ? 'they' : 'these people'} spend from. ${may ? 'A call before that is often for nothing. You can still confirm.' : `${names.length === 1 ? 'They stay' : 'They all stay'} on the list. Only George can make an exception.`}`;
export const LOAN_MEANS = 'Everything is in and nothing looks odd, so no call. They are told now that they can borrow.';
export const NO_MEANS = 'Their account is turned down and they get a kind message now. This is final: you cannot undo it from this board.';

/** Everything is in and checked and nothing is odd: their yes is for a loan, without a call (public.admin_clean_for_loan). */
export type Clean = ReadonlySet<string>;
export const NOBODY: Clean = new Set();
/** The yes list has one name for both kinds, and never a plain "Approve". */
export const sideName = (side: Side, anyLoan: boolean): string =>
   side === 'yes' && anyLoan ? 'Approve for call or loan' : SIDE_NAME[side];

export const ASK_MEANS = 'They get this question now, with a link to answer. They stay waiting until you say yes or no.';

/** The question for one person in Ask them. `ask` null = the one they never answered goes out again. */
export type AskBox =
   | { state: 'writing' }
   /** picked = they chose typed answer or photo by hand, so their words no longer change it. */
   | { state: 'ready'; options: AskQuestion[]; ask: AskQuestion; failed?: boolean; picked?: boolean; answered?: string }
   | { state: 'again'; asked: string; items: string[] }
   | { state: 'blocked'; why: string };
export type AskBoxes = Record<string, AskBox>;

const NO_WORDS: AskQuestion = { en: '', local: null, kind: 'question' };
/** What the AI wrote, or an empty box to type in when it could not. */
export const boxOf = (draft: AskDraft | null): AskBox => {
   if (!draft) return { state: 'ready', options: [], ask: NO_WORDS, failed: true };
   if (!draft.ok) return { state: 'blocked', why: draft.why };
   if (draft.again) return { state: 'again', ...draft.again };
   const answered = draft.answered ? { answered: draft.answered } : {};
   return draft.options.length
      ? { state: 'ready', options: draft.options, ask: draft.options[0], ...answered }
      : { state: 'ready', options: [], ask: NO_WORDS, failed: true, ...answered };
};
/**
 * A draft came in for someone who may have a box already. Their own words stay, unless this person cannot be asked
 * something new now (asked today, or a question of ours is still open).
 */
export const mergeBox = (old: AskBox | undefined, box: AskBox): AskBox => {
   if (old?.state !== 'ready' || box.state !== 'ready') return box;
   return { ...old, ...(old.options.length ? {} : { options: box.options }), ...(box.answered ? { answered: box.answered } : {}) };
};
export const canAsk = (box: AskBox | undefined): boolean =>
   box?.state === 'again' || (box?.state === 'ready' && box.ask.en.trim().length >= ASK_MIN);

export const sideOf = (sides: Sides, userId: string): Side => sides[userId] ?? 'wait';

/** A person with no pre-screening to decide on can be seen but not moved. */
export const canSort = (a: Applicant): boolean => Boolean(a.screenId);

/** What Confirm sends: the approved first, then the questions, then the others, each in the order of the list. */
export const movesOf = (people: Applicant[], sides: Sides, reasons: Reasons, boxes: AskBoxes = {}, clean: Clean = NOBODY): SortMove[] => {
   const moves: SortMove[] = [];
   for (const side of ['yes', 'ask', 'no'] as const) {
      for (const a of people) {
         if (sides[a.userId] !== side || !a.screenId) continue;
         const box = boxes[a.userId];
         // No question yet, or not now: they stay where they are.
         if (side === 'ask' && !canAsk(box)) continue;
         moves.push({
            userId: a.userId,
            screenId: a.screenId,
            name: a.name,
            side,
            reason: side === 'no' ? (reasons[a.userId] ?? null) : null,
            ...(side === 'yes' && clean.has(a.userId) ? { loan: true as const } : {}),
            ...(side === 'ask' ? { ask: box?.state === 'ready' ? box.ask : null } : {})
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

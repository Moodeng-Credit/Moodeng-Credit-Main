// Repay check-in (2026-11-29), the pure part: texts, the reply parser and the "send it?" rule.
// When a borrower repays before their loan's 2nd half for the 2nd time in 30 days, we ask once on
// Messenger whether everything is okay (_shared/repayCheckIn.ts sends it and reads the answer).
// No Supabase, no Deno: vitest (src/test/repayCheckIn.test.ts) runs this too.
import { isTooEarlyRepay } from './creditAndPoints.ts';
import { rewardDueDate } from './rewardDueDate.ts';

const DAY = 86_400_000;
export const CHECK_IN_EVERY_DAYS = 30;
/** A bare 1 / 2 / 3 only counts as an answer this long after the check-in went out. */
export const CHECK_IN_REPLY_HOURS = 48;

export const CHECK_IN_TEXT = "Thanks for paying! Is everything okay? Reply 1 – All good · 2 – Money is tight · 3 – I'd like a call";
// Messenger quick replies (≤ 20 chars). A tap comes back as an ordinary message whose text is the title
// (sendpulseEvents.ts: isButtonTap true, isPostback false), so the parser below reads the titles too.
export const CHECK_IN_QUICK_REPLIES = ['1 All good', '2 Money is tight', "3 I'd like a call"];

export type CheckInAnswer = 1 | 2 | 3;

export const CHECK_IN_REPLIES: Record<CheckInAnswer, string> = {
   1: 'Glad to hear it.',
   2: "Thank you for telling us. We're here to help, a teammate will message you.",
   3: 'Okay, a teammate will message you to set a time.'
};

export const CHECK_IN_LABEL: Record<CheckInAnswer, string> = { 1: 'All good', 2: 'Money is tight', 3: "I'd like a call" };

const WORDS: Array<[RegExp, CheckInAnswer]> = [
   [/^all good$/, 1],
   [/^money is tight$/, 2],
   [/^i'?d like a call$/, 3]
];

/**
 * 1 / 2 / 3 from their reply: the number alone ("2", "2.", "2️⃣"), the number then its words ("2 Money is
 * tight", "2 – money is tight", a quick-reply tap), or the words alone. Anything else → null. Pure.
 */
export const parseCheckInReply = (text: string | null | undefined): CheckInAnswer | null => {
   const t = String(text ?? '')
      .trim()
      .toLowerCase()
      .replace(/[’`]/g, "'")
      .replace(/[⃣️]/g, '')
      .replace(/[.!?]+$/, '')
      .trim();
   if (!t) return null;
   const m = /^([123])(?:\s*[-–—:.)]?\s*(.*))?$/.exec(t);
   if (m) {
      const n = Number(m[1]) as CheckInAnswer;
      const rest = (m[2] ?? '').trim();
      if (!rest) return n;
      const word = WORDS.find(([re]) => re.test(rest));
      return word && word[1] === n ? n : null;
   }
   return WORDS.find(([re]) => re.test(t))?.[1] ?? null;
};

export type CheckInLoan = {
   id: string;
   repayment_status: string | null;
   funded_at: string | null;
   due_date: string | null;
   due_timezone?: string | null;
   /** "Move my due date": days the borrower moved it themselves (loans.due_moved_days); the reward day leaves them out. */
   due_moved_days?: number | null;
   repaid_at?: string | null;
   updated_at?: string | null;
   refunded_at?: string | null;
   is_test?: boolean | null;
};

/** Repaid too early to grow the limit (isTooEarlyRepay: before the 2nd half; paid from EARLY_RULE_ALL_FROM also
 * before day 7, whatever the funding date; paid before it, loans funded before 2026-11-27: within 48h). Pure. */
export const repaidBeforeSecondHalf = (l: CheckInLoan) =>
   l.repayment_status === 'Paid' &&
   !l.refunded_at &&
   !l.is_test &&
   isTooEarlyRepay(l.funded_at, l.repaid_at ?? l.updated_at ?? null, rewardDueDate(l.due_date, l.due_moved_days, l.due_timezone), l.due_timezone);

/**
 * Send the check-in for this repayment? Only when THIS loan was repaid early, it's at least the 2nd early
 * repayment in the last 30 days, and they haven't had a check-in in the last 30 days. Pure.
 */
export const shouldSendCheckIn = (args: { loanId: string; loans: CheckInLoan[]; lastCheckInAt: string | null; now: number }) => {
   const self = args.loans.find((l) => l.id === args.loanId);
   if (!self || !repaidBeforeSecondHalf(self)) return false;
   if (args.lastCheckInAt && args.now - Date.parse(args.lastCheckInAt) < CHECK_IN_EVERY_DAYS * DAY) return false;
   const since = args.now - CHECK_IN_EVERY_DAYS * DAY;
   const early = args.loans.filter((l) => {
      const paid = Date.parse(l.repaid_at ?? l.updated_at ?? '');
      return repaidBeforeSecondHalf(l) && Number.isFinite(paid) && paid >= since;
   });
   return early.length >= 2;
};

/** The team line for a "2" or "3". Pure. */
export const checkInTeamLine = (who: string, answer: CheckInAnswer, raw: string) =>
   `🩺 Check-in: ${who} replied ${answer} – ${CHECK_IN_LABEL[answer]}${raw.trim() && !/^[123]$/.test(raw.trim()) ? ` (“${raw.trim().slice(0, 120)}”)` : ''}. They repaid early twice in 30 days. Please message them.`;

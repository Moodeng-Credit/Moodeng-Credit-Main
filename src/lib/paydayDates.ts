/**
 * Due dates on payday + 1 (George, 2026-12-13: "we need to improve the system so it matches your payday +1").
 *
 * A borrower's payday is one or two days of the month (users.payday_days; 31 = the last day of the month, and a
 * 29/30 in a short month is that month's last day). A loan is due the day AFTER a payday, so the salary is in.
 *
 *   * One payment: the LATEST payday + 1 that is 7..31 days from today (the pick range, PICK_MIN_DAYS..PICK_MAX_DAYS),
 *     so the loan runs as close to a month as their paydays allow, and not longer (George, 2026-12-28; was 40 days).
 *     Paid once a month and the next payday + 1 is under a week away: nothing fits in that window, so it is the
 *     payday + 1 after that one, 32 to 37 days out (lastPickDay). 31 days flat would be due just BEFORE their salary.
 *   * Two parts: the last part is the loan's due date (above). The first part is the payday + 1 between them that
 *     is closest to halfway, at least SPLIT_FIRST_PART_MIN_DAYS from today and a week before the last part. When
 *     none fits (paid once a month, payday under a week away), 2 parts is not offered: splitFitsPaydays. With no
 *     payday on file the first part goes halfway, as before.
 *   * Any other day can still be picked; the form then recommends the payday + 1 (paydayDueSuggestion).
 *
 * Mirrored by app_private.payday_due_at (20261228043000_one_month_max.sql); src/test/paydayDates.test.ts checks both.
 */
import { PICK_MAX_DAYS, PICK_MIN_DAYS } from '@/lib/loanPricing';
import { buildTwoPartSchedule, type RepaymentMilestone } from '@/lib/repaymentSchedule';

/** Due the day after payday. Was 2 (payday_due, 12-01) and 3 (salary day on the form, 12-03). */
export const PAYDAY_DUE_BUFFER_DAYS = 1;
/** The first of 2 parts is never sooner than this after the request. */
export const SPLIT_FIRST_PART_MIN_DAYS = 7;
/** ...and at least this long before the last part. */
export const SPLIT_PART_GAP_MIN_DAYS = 7;

const DAY_MS = 86400000;
const toUtc = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDaysIso = (day: string, n: number) => toDay(toUtc(day) + n * DAY_MS);
const daysFrom = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
const isIsoDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day.slice(0, 10)) && !Number.isNaN(toUtc(day));

/** Their payday days, cleaned: whole days 1..31, no repeats, at most 2, in order. Anything else is dropped. */
export function cleanPaydays(raw: unknown): number[] {
   if (!Array.isArray(raw)) return [];
   const days = raw.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
   return [...new Set(days)].sort((a, b) => a - b).slice(0, 2);
}

/** The payday in a given month: day `day`, or the month's last day when the month is shorter. */
const paydayIn = (year: number, month: number, day: number) => {
   const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
   return toDay(Date.UTC(year, month, Math.min(day, last)));
};

/** Every payday (not + 1) from `fromDay` to `toDay`, both included, in order. */
export function paydaysBetween(paydays: number[], fromDay: string, toDayIso: string): string[] {
   const days = cleanPaydays(paydays);
   if (!days.length || !isIsoDay(fromDay) || !isIsoDay(toDayIso)) return [];
   const start = new Date(toUtc(fromDay));
   const out = new Set<string>();
   for (let m = -1; m <= 3; m++) {
      const year = start.getUTCFullYear();
      const month = start.getUTCMonth() + m;
      for (const d of days) {
         const y = year + Math.floor(month / 12);
         const mo = ((month % 12) + 12) % 12;
         const pay = paydayIn(y, mo, d);
         if (pay >= fromDay.slice(0, 10) && pay <= toDayIso.slice(0, 10)) out.add(pay);
      }
   }
   return [...out].sort();
}

/** Every payday + 1 from `fromDay` to `toDay`, both included, in order. */
export function paydayDueDaysBetween(paydays: number[], fromDay: string, toDayIso: string): string[] {
   if (!isIsoDay(fromDay) || !isIsoDay(toDayIso)) return [];
   return paydaysBetween(paydays, addDaysIso(fromDay, -PAYDAY_DUE_BUFFER_DAYS), addDaysIso(toDayIso, -PAYDAY_DUE_BUFFER_DAYS)).map((d) =>
      addDaysIso(d, PAYDAY_DUE_BUFFER_DAYS)
   );
}

/**
 * The last day a borrower can pick: 31 days from today. Only when no payday + 1 is 7..31 days out (paid once a month,
 * the next one under a week away) it is the first payday + 1 after that, never more than 37 days out.
 */
export function lastPickDay(paydays: number[], todayDay: string): string {
   const last = addDaysIso(todayDay, PICK_MAX_DAYS);
   if (paydayDueDaysBetween(paydays, addDaysIso(todayDay, PICK_MIN_DAYS), last).length) return last;
   return paydayDueDaysBetween(paydays, last, addDaysIso(last, PICK_MIN_DAYS))[0] ?? last;
}

/** Every payday + 1 a borrower can pick (7 days from today up to lastPickDay), in order. Marked in the calendar. */
export function paydayDueOptions(paydays: number[], todayDay: string): string[] {
   if (!isIsoDay(todayDay)) return [];
   return paydayDueDaysBetween(paydays, addDaysIso(todayDay, PICK_MIN_DAYS), lastPickDay(paydays, todayDay));
}

/** The one-payment due day: the latest payday + 1 a borrower can pick. null = no payday on file. */
export function paydayDueDay(paydays: number[], todayDay: string): string | null {
   const options = paydayDueOptions(paydays, todayDay);
   return options.length ? options[options.length - 1] : null;
}

/**
 * They may pick any day (George, 2026-12-13: "if they try to change it we tell them we recommend they follow their
 * own paydays"). A day that is not 1 or 2 days after a payday (George, 2026-12-28: "payday + 2 days" is fine too) gets
 * one suggestion: the first payday + 1 on or after it, else the last one. null = the day fits already, or there is no
 * payday on file.
 */
export function paydayDueSuggestion(paydays: number[], todayDay: string, pickedDay: string): string | null {
   const options = paydayDueOptions(paydays, todayDay);
   const picked = pickedDay.slice(0, 10);
   if (!options.length || !isIsoDay(picked) || options.includes(picked) || options.includes(addDaysIso(picked, -1))) return null;
   return options.find((d) => d >= picked) ?? options[options.length - 1];
}

/**
 * 2 parts with a payday on file: only when the first part can go on a payday + 1 as well ("the repayment dates
 * should come after their payday"). Paid once a month and the payday is under a week away: no payday + 1 fits
 * between, so it is all at once. No payday on file ("it changes"): always, halfway as before.
 */
export function splitFitsPaydays(paydays: number[] | null | undefined, todayDay: string, finalDay: string): boolean {
   const days = cleanPaydays(paydays ?? []);
   if (!days.length) return true;
   if (!isIsoDay(todayDay) || !isIsoDay(finalDay)) return false;
   return (
      paydayDueDaysBetween(days, addDaysIso(todayDay, SPLIT_FIRST_PART_MIN_DAYS), addDaysIso(finalDay, -SPLIT_PART_GAP_MIN_DAYS))
         .length > 0
   );
}

/** The payday that a payday + 1 due day comes after (for loans.salary_day). */
export const paydayBefore = (dueDay: string) => addDaysIso(dueDay, -PAYDAY_DUE_BUFFER_DAYS);

/**
 * Where the first of 2 parts goes: the payday + 1 closest to halfway between today and the last part (at least
 * SPLIT_FIRST_PART_MIN_DAYS out, SPLIT_PART_GAP_MIN_DAYS before the last part), or halfway when there is none.
 */
export function splitFirstDueDay(paydays: number[], todayDay: string, finalDay: string): string {
   const half = addDaysIso(todayDay, Math.round(daysFrom(todayDay, finalDay) / 2));
   const options = paydayDueDaysBetween(paydays, addDaysIso(todayDay, SPLIT_FIRST_PART_MIN_DAYS), addDaysIso(finalDay, -SPLIT_PART_GAP_MIN_DAYS));
   if (!options.length) return half;
   return options.reduce((best, d) => (Math.abs(daysFrom(half, d)) < Math.abs(daysFrom(half, best)) ? d : best));
}

/** Two equal parts (amounts exactly as buildTwoPartSchedule), the first on a payday + 1 where one fits. */
export function buildPaydaySplit(total: number, todayDay: string, finalDay: string, paydays: number[] | null | undefined): RepaymentMilestone[] {
   const [first, last] = buildTwoPartSchedule(total, todayDay, finalDay);
   return [{ ...first, due: splitFirstDueDay(paydays ?? [], todayDay, finalDay) }, last];
}

const ordinal = (n: number) => {
   const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
   return `${n}${s}`;
};

/** "20th", "15th & 30th", "10th & last day", "Last day". */
export function paydayLabel(paydays: number[]): string {
   const days = cleanPaydays(paydays);
   // Paid in halves (kinsenas/katapusan): say it the way they do, as on the button.
   if (days.length === 2 && days[0] === 15 && days[1] === 31) return '15th & 30th';
   const words = days.map((d) => (d === 31 ? 'last day' : ordinal(d)));
   const text = words.join(' & ');
   return text ? text[0].toUpperCase() + text.slice(1) : '';
}

/**
 * The bio form's payday answer (BorrowerContextState.paydayWindow), now the exact day(s): 'days:20', 'days:15,31',
 * or 'varies' ("My pay day changes"). Older values ('1_5', '25_30' ... from drafts and old profiles) are ranges:
 * not exact, so the form asks the day again.
 */
export const paydayWindowFromDays = (paydays: number[]): string => {
   const days = cleanPaydays(paydays);
   return days.length ? `days:${days.join(',')}` : 'varies';
};

export function readPaydayWindow(value: string | null | undefined): { paydays: number[]; noFixed: boolean; exact: boolean } {
   if (value === 'varies') return { paydays: [], noFixed: true, exact: true };
   if (value?.startsWith('days:')) {
      const paydays = cleanPaydays(value.slice(5).split(','));
      return { paydays, noFixed: false, exact: paydays.length > 0 };
   }
   return { paydays: [], noFixed: false, exact: false };
}

/**
 * Due dates on payday + 2 (George, 2026-12-13: "we need to improve the system so it matches your payday +1"; 2 days since 2026-12-31).
 *
 * A borrower's payday is one or two days of the month (users.payday_days; 31 = the last day of the month, and a
 * 29/30 in a short month is that month's last day). A loan is due 2 days AFTER a payday, so the salary is in.
 *
 *   * One payment: the LATEST payday + 2 that is 7..31 days from today (the pick range, PICK_MIN_DAYS..PICK_MAX_DAYS),
 *     so the loan runs as close to a month as their paydays allow, and not longer (George, 2026-12-28; was 40 days).
 *     Paid once a month and the next payday + 2 is under a week away: nothing fits in that window, so it is the
 *     payday + 2 after that one, 32 to 37 days out (lastPickDay). 31 days flat would be due just BEFORE their salary.
 *   * Two parts: the last part is the loan's due date (above). The first part is the payday + 2 between them that
 *     is closest to halfway, at least SPLIT_FIRST_PART_MIN_DAYS from today and a week before the last part. When
 *     none fits (paid once a month, payday under a week away), 2 parts is not offered: splitFitsPaydays. With no
 *     payday on file the first part goes halfway, as before.
 *   * Any other day can still be picked; the form then recommends the payday + 2 (paydayDueSuggestion).
 *   * Never on a big holiday or their own birthday (George, 2026-12-31): those days can't be picked, and a payday + 2 on
 *     one of them moves to the next free day (nextDueDay), so it can be a few days past the 31. The server says which
 *     days (my_payday_due -> no_days); there is no second list here. `noDays` below is that answer.
 *
 * Mirrored by app_private.payday_due_at and payday_split_first (20261231233000_no_due_on_holidays.sql);
 * src/test/paydayDates.test.ts and supabase/tests/no_due_on_holidays.test.sql check the same cases.
 */
import { PICK_MAX_DAYS, PICK_MIN_DAYS } from '@/lib/loanPricing';
import { buildTwoPartSchedule, type RepaymentMilestone } from '@/lib/repaymentSchedule';

/** Due 2 days after payday: salaries sometimes come in late (George, 2026-12-31). Was 1 (2026-12-13), before that 2 and 3. */
export const PAYDAY_DUE_BUFFER_DAYS = 2;
/** The first of 2 parts is never sooner than this after the request. */
export const SPLIT_FIRST_PART_MIN_DAYS = 7;
/** ...and at least this long before the last part. */
export const SPLIT_PART_GAP_MIN_DAYS = 7;

const DAY_MS = 86400000;
const toUtc = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDaysIso = (day: string, n: number) => toDay(toUtc(day) + n * DAY_MS);
const daysFrom = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
const isIsoDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day.slice(0, 10)) && !Number.isNaN(toUtc(day));

/** A day nobody repays on, as the server says it (app_private.no_due_days). */
export type NoDueDay = { day: string; why: 'holiday' | 'birthday'; /** The holiday, in English: "New Year's Day". */ name?: string };
/** The longest a due day can move: Maundy Thursday to Easter Sunday, with a birthday right after it. */
export const NO_DUE_MAX_MOVE_DAYS = 5;

/** Why this day can't be picked; null = it can. */
export const noDueReason = (day: string, noDays: NoDueDay[]): NoDueDay['why'] | null =>
   noDays.find((d) => d.day === day.slice(0, 10))?.why ?? null;

/** The day itself, or the first free day after it. */
export function nextDueDay(day: string, noDays: NoDueDay[] = []): string {
   let free = day.slice(0, 10);
   while (noDueReason(free, noDays)) free = addDaysIso(free, 1);
   return free;
}

/** The nearest free day that is not past `lastDay`: the next one, else the one before. */
export function freeDueDay(day: string, lastDay: string, noDays: NoDueDay[] = []): string {
   const next = nextDueDay(day, noDays);
   if (next <= lastDay || !isIsoDay(day)) return next;
   let free = lastDay < day ? lastDay : day.slice(0, 10);
   while (noDueReason(free, noDays)) free = addDaysIso(free, -1);
   return free;
}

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

/** Every payday + 2 (moved off `noDays`) from `fromDay` to `toDay`, both included, in order. */
export function paydayDueDaysBetween(paydays: number[], fromDay: string, toDayIso: string, noDays: NoDueDay[] = []): string[] {
   if (!isIsoDay(fromDay) || !isIsoDay(toDayIso)) return [];
   const from = fromDay.slice(0, 10);
   const to = toDayIso.slice(0, 10);
   // One from just before the range can move into it.
   const early = noDays.length ? NO_DUE_MAX_MOVE_DAYS : 0;
   const days = paydaysBetween(paydays, addDaysIso(from, -PAYDAY_DUE_BUFFER_DAYS - early), addDaysIso(to, -PAYDAY_DUE_BUFFER_DAYS)).map((d) =>
      nextDueDay(addDaysIso(d, PAYDAY_DUE_BUFFER_DAYS), noDays)
   );
   return [...new Set(days)].filter((d) => d >= from && d <= to);
}

/**
 * Every payday + 2 a borrower can pick, in order: the ones 7..31 days out. None there (paid once a month, the next one
 * under a week away): the first one after that, at most 37 days out. Which ones count is decided BEFORE a day moves off
 * a holiday or their birthday, as on the server. Marked in the calendar.
 */
export function paydayDueOptions(paydays: number[], todayDay: string, noDays: NoDueDay[] = []): string[] {
   if (!isIsoDay(todayDay)) return [];
   const last = addDaysIso(todayDay, PICK_MAX_DAYS);
   const inReach = paydayDueDaysBetween(paydays, addDaysIso(todayDay, PICK_MIN_DAYS), last);
   const days = inReach.length ? inReach : paydayDueDaysBetween(paydays, last, addDaysIso(last, PICK_MIN_DAYS)).slice(0, 1);
   return [...new Set(days.map((d) => nextDueDay(d, noDays)))];
}

/** The last day a borrower can pick: 31 days from today, or their last payday + 2 (paydayDueOptions) when that is later. */
export function lastPickDay(paydays: number[], todayDay: string, noDays: NoDueDay[] = []): string {
   const last = addDaysIso(todayDay, PICK_MAX_DAYS);
   const due = paydayDueDay(paydays, todayDay, noDays);
   return due && due > last ? due : last;
}

/** The one-payment due day: the latest payday + 2 a borrower can pick. null = no payday on file. */
export function paydayDueDay(paydays: number[], todayDay: string, noDays: NoDueDay[] = []): string | null {
   const options = paydayDueOptions(paydays, todayDay, noDays);
   return options.length ? options[options.length - 1] : null;
}

/**
 * They may pick any day (George, 2026-12-13: "if they try to change it we tell them we recommend they follow their
 * own paydays"). A day that is not 1 or 2 days after a payday gets one suggestion: the first payday + 2 on or after it,
 * else the last one. null = the day fits already, or there is no payday on file.
 */
export function paydayDueSuggestion(paydays: number[], todayDay: string, pickedDay: string, noDays: NoDueDay[] = []): string | null {
   const options = paydayDueOptions(paydays, todayDay, noDays);
   const picked = pickedDay.slice(0, 10);
   if (!options.length || !isIsoDay(picked) || options.includes(picked)) return null;
   // The day after a payday is fine too, also when 2 days after it is a holiday or too far away.
   const dayBefore = addDaysIso(picked, -1);
   if (paydaysBetween(paydays, dayBefore, dayBefore).length) return null;
   return options.find((d) => d >= picked) ?? options[options.length - 1];
}

/**
 * 2 parts with a payday on file: only when the first part can go on a payday + 2 as well ("the repayment dates
 * should come after their payday"). Paid once a month and the payday is under a week away: no payday + 2 fits
 * between, so it is all at once. No payday on file ("it changes"): always, halfway as before.
 */
export function splitFitsPaydays(
   paydays: number[] | null | undefined,
   todayDay: string,
   finalDay: string,
   noDays: NoDueDay[] = []
): boolean {
   const days = cleanPaydays(paydays ?? []);
   if (!days.length) return true;
   if (!isIsoDay(todayDay) || !isIsoDay(finalDay)) return false;
   return (
      paydayDueDaysBetween(days, addDaysIso(todayDay, SPLIT_FIRST_PART_MIN_DAYS), addDaysIso(finalDay, -SPLIT_PART_GAP_MIN_DAYS), noDays)
         .length > 0
   );
}

/** The payday that a payday + 2 due day comes after (for loans.salary_day); a moved day comes a few days after it. */
export const paydayBefore = (dueDay: string, paydays: number[] = []) => {
   const payday = addDaysIso(dueDay, -PAYDAY_DUE_BUFFER_DAYS);
   return paydaysBetween(paydays, addDaysIso(payday, -NO_DUE_MAX_MOVE_DAYS), payday).pop() ?? payday;
};

/** The blocked day a due day would have been on, for the sentence that says why it moved. */
export type MovedFrom = NoDueDay & { /** Both a holiday and their birthday were in the way. */ both: boolean };

/**
 * What moved this due day off its usual day; null = nothing did. The usual day is 2 days after their payday, or
 * `usualDay` when there is no payday to count from (30 days from today, halfway for the first of 2 parts).
 */
export function movedFrom(dueDay: string, paydays: number[], noDays: NoDueDay[], usualDay?: string): MovedFrom | null {
   const usual = usualDay ?? addDaysIso(paydayBefore(dueDay, paydays), PAYDAY_DUE_BUFFER_DAYS);
   const blocked = usual === dueDay ? undefined : noDays.find((d) => d.day === usual);
   if (!blocked) return null;
   const [first, last] = usual < dueDay ? [usual, dueDay] : [dueDay, usual];
   const passed = new Set(noDays.filter((d) => d.day >= first && d.day <= last).map((d) => d.why));
   return { ...blocked, both: passed.size > 1 };
}

/**
 * Where the first of 2 parts goes: the payday + 2 closest to halfway between today and the last part (at least
 * SPLIT_FIRST_PART_MIN_DAYS out, SPLIT_PART_GAP_MIN_DAYS before the last part), or halfway when there is none.
 */
export function splitFirstDueDay(paydays: number[], todayDay: string, finalDay: string, noDays: NoDueDay[] = []): string {
   const half = addDaysIso(todayDay, Math.round(daysFrom(todayDay, finalDay) / 2));
   const options = paydayDueDaysBetween(
      paydays,
      addDaysIso(todayDay, SPLIT_FIRST_PART_MIN_DAYS),
      addDaysIso(finalDay, -SPLIT_PART_GAP_MIN_DAYS),
      noDays
   );
   if (!options.length) return nextDueDay(half, noDays);
   return options.reduce((best, d) => (Math.abs(daysFrom(half, d)) < Math.abs(daysFrom(half, best)) ? d : best));
}

/** Two equal parts (amounts exactly as buildTwoPartSchedule), the first on a payday + 2 where one fits. */
export function buildPaydaySplit(
   total: number,
   todayDay: string,
   finalDay: string,
   paydays: number[] | null | undefined,
   noDays: NoDueDay[] = []
): RepaymentMilestone[] {
   const [first, last] = buildTwoPartSchedule(total, todayDay, finalDay);
   return [{ ...first, due: splitFirstDueDay(paydays ?? [], todayDay, finalDay, noDays) }, last];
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

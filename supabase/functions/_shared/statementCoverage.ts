// Statement step (spec 3.11 update): which of the last 30 days the borrower's statement files cover.
// Coverage counts the days a document SPANS (its printed period, else its first and last row), not days with
// a transaction: a quiet account never reaches 28 "active" days (HANDOFF section 7). Known weakness, stated
// on the team card: a range proves the document spans those days, not that every row is shown (a cropped
// screenshot). Calendar-month statements are fine: this month + last month together cover the window, and last
// month's full statement (a PDF) is enough on its own (monthShown): many banks have no file for this month yet.
// An account with nothing new for a while: the 30 days end on the newest day shown (quietUntil).
// Dates are Manila days (Asia/Manila, UTC+8, no DST). Pure: no Deno, no npm, so vitest imports it too.

export type Range = { from: string; to: string };
export type Coverage = {
   /** Covered days inside the last `lookbackDays`, capped at `windowDays`. */
   days: number;
   /** days ≥ minDays AND the last covered day is within RECENT_DAYS of today (the most recent week is shown). */
   complete: boolean;
   /** Every day of the last `windowDays` is covered. */
   all: boolean;
   /** Covered runs inside the window, oldest first. */
   seen: Range[];
   /** Missing runs inside the window, oldest first. */
   need: Range[];
   window: Range;
   /** Enough only because last month's full statement was sent (monthShown): that month. Absent otherwise. */
   month?: Range;
   /** The month looked at ends before today, on the newest day shown (quietUntil): that month, enough or not. */
   quiet?: Range;
};
export const WINDOW_DAYS = 30;
export const LOOKBACK_DAYS = 35;
/** A month may miss 4 of its 30 days (George, 2027-01-02). The setting statement_min_days_covered says the same. */
export const MIN_DAYS_DEFAULT = 26;
export const REFRESH_DAYS_DEFAULT = 30;
/** The last covered day must be within this many days of today (Manila) for "complete" (the last week is never all missing). */
export const RECENT_DAYS = 7;

/**
 * QUIET DAYS between two pages (a bank app's screenshots): one screenshot ends on 23 Nov, the next starts on 25 Nov,
 * and nothing happened on the 24th, so no page can ever "span" it. A gap of at most this many days with covered
 * days on BOTH sides counts as covered. Longer gaps, and the days before the first or after the last page, never do.
 */
export const QUIET_GAP_DAYS = 3;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const isoOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const isIsoDay = (v: unknown): v is string => typeof v === 'string' && ISO.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
export const addDays = (iso: string, n: number) => isoOf(dayNo(iso) + n);
export const daysBetween = (a: string, b: string) => dayNo(b) - dayNo(a);

/** Today in Manila (UTC+8), as YYYY-MM-DD. */
export const manilaToday = (now: Date | number = Date.now()) => new Date((typeof now === 'number' ? now : now.getTime()) + 8 * 3_600_000).toISOString().slice(0, 10);

/**
 * A MISREAD YEAR IN THE PAST (2026-12-02: one GCash screenshot of 28 Nov to 2 Dec was read as "28 Nov 2025" to
 * "2 Dec 2026", so one photo counted as the whole month and the history passed with about a week shown). On a
 * PHOTO, rows before a gap of more than this many days are strays, not history: only the rows after the last such
 * gap count, and a printed start more than this many days before them is not used. A PDF keeps its printed period
 * and all its rows (a quiet account's three-month statement with one row last week is real).
 */
export const STRAY_GAP_DAYS = 60;
/** The longest one photo can span with no rows to back it (the migration 20261221110000 uses the same). */
export const PHOTO_MAX_SPAN_DAYS = 120;

/**
 * One file's range: the statement's printed period when it has one, else its first and last row date.
 * Dates after today are cut to today (a misread year); on a photo, stray early dates are not used
 * (STRAY_GAP_DAYS); a range with no usable date is null. Pure.
 */
export const fileRange = (
   period: { start?: string | null; end?: string | null },
   rowDates: readonly string[],
   today: string,
   opts: { photo?: boolean } = {}
): Range | null => {
   let rows = rowDates.map((d) => String(d).slice(0, 10)).filter(isIsoDay).sort();
   let start = isIsoDay(period.start) ? period.start : null;
   if (opts.photo) {
      let keep = 0;
      for (let i = 1; i < rows.length; i++) if (dayNo(rows[i]) - dayNo(rows[i - 1]) > STRAY_GAP_DAYS) keep = i;
      rows = rows.slice(keep);
      if (start && rows.length && dayNo(rows[0]) - dayNo(start) > STRAY_GAP_DAYS) start = null;
      // No rows to check it with: no phone screen shows four months, so a printed start that far back is not used.
      if (start && !rows.length && isIsoDay(period.end) && dayNo(period.end) - dayNo(start) > PHOTO_MAX_SPAN_DAYS) start = null;
   }
   let from = start ?? rows[0] ?? null;
   let to = isIsoDay(period.end) ? period.end : (rows[rows.length - 1] ?? null);
   if (!from && to) from = to;
   if (!to && from) to = from;
   if (!from || !to) return null;
   if (from > to) [from, to] = [to, from];
   if (from > today) return null;
   if (to > today) to = today;
   return { from, to };
};

/** Last calendar month, first to last day. Pure. */
export const lastMonthOf = (today: string): Range => {
   const to = addDays(`${today.slice(0, 7)}-01`, -1);
   return { from: `${to.slice(0, 7)}-01`, to };
};

/**
 * LAST MONTH'S FULL STATEMENT IS ENOUGH (George, 2026-12-23: SeaBank has no December statement until January, so she
 * had nothing newer to send). Only one PDF that covers the whole of last month: screenshots can always show this
 * week, so they still must. Returns last month, or null. Pure.
 */
export const monthShown = (files: ReadonlyArray<{ mime: string; range: Range | null }>, today: string): Range | null => {
   const m = lastMonthOf(today);
   return files.some((f) => f.mime === 'application/pdf' && f.range && f.range.from <= m.from && f.range.to >= m.to) ? m : null;
};

/**
 * THE DAY THE MONTH ENDS ON, for this step: app_private.history_quiet_until (a test and month_end_leftovers.sh compare the
 * two, day by day). An account with no rows for some days cannot send those days, so the newest day shown ends the month
 * when it is at most QUIET_DAYS before today. The loan form's rule (history_until) also takes the end of last month, for
 * screenshots too. Not here: only a PDF of the whole last month is enough (monthShown, George 2026-12-23). Pure.
 */
export const QUIET_DAYS = 14;
export const quietUntil = (shown: string, today: string): string => (shown >= addDays(today, -QUIET_DAYS) ? shown : today);
/** Days we asked for stay good this many days, also when the month has moved on (app_private.history_ask_good_days). */
export const ASK_GOOD_DAYS = 3;
/**
 * A file's days. on = the day we read it: an ask can only be about files we had (absent = today). prints = the last day it is
 * for, when its last pages were not sent: those days are there, so the month never ends before them.
 */
export type ReadRange = Range & { on?: string; prints?: string };

const runs = (days: number[], on: Set<number>, want: boolean): Range[] => {
   const out: Range[] = [];
   let start: number | null = null;
   for (let i = 0; i <= days.length; i++) {
      const hit = i < days.length && on.has(days[i]) === want;
      if (hit && start === null) start = days[i];
      if (!hit && start !== null) {
         out.push({ from: isoOf(start), to: isoOf(days[i - 1]) });
         start = null;
      }
   }
   return out;
};

/**
 * Which days of the month the files cover: the `windowDays` days up to today (Manila), or up to the newest day shown when
 * the account has nothing after it (quietUntil). Pure.
 */
export const coverageOf = (
   files: ReadonlyArray<ReadRange | null>,
   today: string,
   opts: { minDays?: number; windowDays?: number; lookbackDays?: number; quietGapDays?: number; month?: Range | null } = {}
): Coverage => {
   const windowDays = opts.windowDays ?? WINDOW_DAYS;
   const lookback = Math.max(windowDays, opts.lookbackDays ?? LOOKBACK_DAYS);
   const minDays = Math.min(windowDays, Math.max(1, opts.minDays ?? MIN_DAYS_DEFAULT));
   const t = dayNo(today);
   const usable = files.filter((f): f is ReadRange => Boolean(f && isIsoDay(f.from) && isIsoDay(f.to) && f.from <= today));
   /** Where the month ended on a day we may have asked: today, or up to ASK_GOOD_DAYS before it, with the files of then. */
   const endOn = (day: string): number | null => {
      const newest = usable.filter((f) => (f.on ?? today) <= day).map((f) => [f.prints ?? f.to, day].sort()[0]).sort().pop();
      return newest ? dayNo(quietUntil(newest, day)) : null;
   };
   const ends = Array.from({ length: ASK_GOOD_DAYS + 1 }, (_, back) => endOn(isoOf(t - back))).filter((e): e is number => e !== null);
   const oldest = Math.min(t - lookback + 1, ...ends.map((e) => e - windowDays + 1));
   const covered = new Set<number>();
   for (const f of usable) {
      const a = Math.max(dayNo(f.from), oldest);
      const b = Math.min(dayNo(f.to), t);
      for (let d = a; d <= b; d++) covered.add(d);
   }
   // Quiet days between two pages: a short gap with covered days on both sides is covered.
   const quiet = Math.max(0, opts.quietGapDays ?? QUIET_GAP_DAYS);
   const sorted = [...covered].sort((x, y) => x - y);
   for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i] - sorted[i - 1] - 1;
      if (gap > 0 && gap <= quiet) for (let d = sorted[i - 1] + 1; d < sorted[i]; d++) covered.add(d);
   }
   const upTo = (end: number) => Array.from({ length: windowDays }, (_, i) => end - windowDays + 1 + i);
   const held = (end: number) => upTo(end).filter((d) => covered.has(d)).length;
   const lately = Math.min(windowDays, [...covered].filter((d) => d >= t - lookback + 1).length);
   const last = covered.size ? Math.max(...covered) : Number.NEGATIVE_INFINITY;
   const recent = lately >= minDays && last >= t - (RECENT_DAYS - 1);
   // The last 30 days are not all here, but last month's full statement is: its own days count.
   const month = !recent && opts.month ? opts.month : null;
   // Else the month up to the newest day shown, or the one we asked for in the last days when only that one is whole.
   const now = ends[0] ?? t;
   const end = month ? t : !recent && held(now) < minDays ? (ends.find((e) => held(e) >= minDays) ?? now) : now;
   const windowList = upTo(end);
   const days = recent || end === t ? lately : held(end);
   return {
      days: month ? Math.max(days, Math.min(windowDays, daysBetween(month.from, month.to) + 1)) : days,
      complete: recent || Boolean(month) || (end !== t && days >= minDays),
      all: windowList.every((d) => covered.has(d)),
      seen: runs(windowList, covered, true),
      need: runs(windowList, covered, false),
      window: { from: isoOf(windowList[0]), to: isoOf(end) },
      ...(month ? { month } : {}),
      ...(end !== t ? { quiet: { from: isoOf(windowList[0]), to: isoOf(end) } } : {})
   };
};

/** A file that lies wholly before the window (last month's statement only). Pure. */
export const isOld = (r: Range | null, today: string, windowDays = WINDOW_DAYS) => Boolean(r && r.to < addDays(today, -(windowDays - 1)));

/** The two longest runs, back in date order (the sentence names at most two). Pure. */
export const twoLongest = (list: Range[]): Range[] =>
   list.length <= 2
      ? list
      : [...list]
           .sort((a, b) => daysBetween(b.from, b.to) - daysBetween(a.from, a.to) || a.from.localeCompare(b.from))
           .slice(0, 2)
           .sort((a, b) => a.from.localeCompare(b.from));

/** Is a statement submitted at `submittedAt` still fresh `now` (fewer than `refreshDays` days old)? Pure. */
export const isFresh = (submittedAt: string | null | undefined, now: number, refreshDays = REFRESH_DAYS_DEFAULT) => {
   const at = submittedAt ? Date.parse(submittedAt) : Number.NaN;
   return Number.isFinite(at) && now - at < Math.max(1, refreshDays) * DAY_MS;
};

/** A statement that covers fewer days than this cannot stand in for a month of income. */
export const PROOF_MIN_DAYS = 14;
/** A statement whose last row is older than this many days cannot stand in for the income proof. */
export const PROOF_MAX_AGE_DAYS = 14;
export type Thin = { why: 'short' | 'old'; days: number };
/**
 * TOO THIN TO BE THE PROOF (a few screenshots of two days, a month old, were read as a full
 * month's pay and counted as proven income). `spanDays` = days from the first row to the last, `lastDay` = the last
 * row's date. Short wins over old (days = the days covered); old: days = how long ago it ends. Null = fine. Pure.
 */
export const thinStatement = (spanDays: number | null | undefined, lastDay: string | null | undefined, today: string): Thin | null => {
   const span = Number.isFinite(spanDays) ? Math.max(0, Math.round(spanDays as number)) : 0;
   if (span < PROOF_MIN_DAYS) return { why: 'short', days: span };
   if (lastDay && isIsoDay(lastDay) && isIsoDay(today)) {
      const age = dayNo(today) - dayNo(lastDay);
      if (age > PROOF_MAX_AGE_DAYS) return { why: 'old', days: age };
   }
   return null;
};

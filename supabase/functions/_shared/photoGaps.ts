// How many days of a money history its photos really show (George, 2026-12-16). A history sent as screenshots was
// counted from its oldest date to its newest one, so one photo from last year and one from this week read as "401 days
// on file", a month of history, when the borrower had shown ten days. The days BETWEEN two photos that no photo shows
// are kept on the read (`unseen`) and taken off every count of days.
//   - A stretch with no rows INSIDE one photo is a quiet account, not a missing page: it counts.
//   - A PDF's printed period counts whole: a statement covers its quiet days. Except when its own money says pages are
//     missing at the end (tailCut, 2026-12-24: page 1 of 7 counted as 29 days).
//   - Two pages whose running balance joins up have nothing missing between them, however far apart their dates.
//   - Under PHOTO_GAP_DAYS is never a hole. The statement step uses 3 days because it reads every photo on its own;
//     here photos are read together and a row two photos share is listed once, so where a photo starts is less sure.
//     7 is what the borrower is asked about as a missing stretch (proofGaps.longestGapOf).
// The SQL counts (app_private.paper_span_days, paper_days_in_window) take the same days off. Pure: no Deno, no npm.
import { addDays, daysBetween, isIsoDay, type Range } from './statementCoverage.ts';

export const PHOTO_GAP_DAYS = 7;

export type GapRow = { date?: string | null; amount?: number | null; balance?: number | null; page?: number | null };

const wider = (a: Range, b: Range): Range => ({ from: a.from < b.from ? a.from : b.from, to: a.to > b.to ? a.to : b.to });

/** The dates one file covers: from the earliest to the latest of its printed period and its rows. Null = no date. Pure. */
export const datesOf = (reads: ReadonlyArray<{ period_start?: string | null; period_end?: string | null; transactions: readonly GapRow[] }>): Range | null => {
   const days = reads.flatMap((r) => [r.period_start, r.period_end, ...r.transactions.map((t) => t.date)]).filter(isIsoDay).sort();
   return days.length ? { from: days[0], to: days[days.length - 1] } : null;
};

/** What one picture shows by itself: its days, and the rows at its two ends (day and amount). */
export type PageDays = Range & { ends: [string, string] };
const rowKey = (r: { date: string; amount?: number | null }) => `${r.date}|${Math.round((r.amount ?? 0) * 100)}`;
/**
 * The days of every picture, from its own rows BEFORE rows that two pictures share are counted once. Screenshots overlap, and the shared
 * row stays on one of them only: the other one then looked shorter than it is, and the days in between were called missing, in a bank
 * list that prints no balance to join them by (2026-12-31). Pure.
 */
export const pageDays = (rows: readonly (GapRow & { date_unsure?: unknown })[]): Map<number, PageDays> => {
   const out = new Map<number, PageDays>();
   for (const r of rows) {
      if (!isIsoDay(r.date) || r.page == null || r.date_unsure === true) continue;
      const row = { date: r.date, amount: r.amount };
      const had = out.get(r.page);
      if (!had) out.set(r.page, { from: r.date, to: r.date, ends: [rowKey(row), rowKey(row)] });
      else {
         if (r.date < had.from) Object.assign(had, { from: r.date, ends: [rowKey(row), had.ends[1]] });
         if (r.date > had.to) Object.assign(had, { to: r.date, ends: [had.ends[0], rowKey(row)] });
      }
   }
   return out;
};

/**
 * The stretches between photos that no photo shows, oldest first. `whole` = pages whose dates are known better than
 * their rows say (every page of a PDF has the PDF's dates). `shown` = pageDays of the same read. Pure.
 */
export const photoGaps = (rows: readonly GapRow[], whole: ReadonlyMap<number, Range> = new Map(), shown: ReadonlyMap<number, PageDays> = new Map()): Range[] => {
   const dated = rows.flatMap((r) => (isIsoDay(r.date) ? [{ ...r, date: r.date, page: r.page ?? 0 }] : []));
   const pages = new Map<number, Range>();
   for (const r of dated) {
      const day = { from: r.date, to: r.date };
      const known = pages.get(r.page) ?? whole.get(r.page);
      pages.set(r.page, known ? wider(known, day) : day);
   }
   const keys = new Set(dated.map(rowKey));
   for (const [page, days] of shown) {
      const had = pages.get(page);
      if (had) pages.set(page, wider(had, days));
      // All its rows stayed on other pictures: it joins them, when both its ends are rows of this account.
      else if (keys.has(days.ends[0]) && keys.has(days.ends[1])) pages.set(page, { from: days.from, to: days.to });
   }
   const ranges = [...pages.values()].sort((a, b) => a.from.localeCompare(b.from));
   const joins = (last: string, next: string) =>
      dated.some(
         (a) =>
            a.date === last &&
            a.balance != null &&
            dated.some((b) => b.date === next && b.balance != null && b.amount != null && Math.abs((a.balance as number) + b.amount - b.balance) <= 1)
      );
   const gaps: Range[] = [];
   let end = ranges[0]?.to ?? '';
   for (const r of ranges.slice(1)) {
      if (daysBetween(end, r.from) - 1 >= PHOTO_GAP_DAYS && !joins(end, r.from)) gaps.push({ from: addDays(end, 1), to: addDays(r.from, -1) });
      if (r.to > end) end = r.to;
   }
   return gaps;
};

/**
 * The end of a statement that was not sent: its rows stop PHOTO_GAP_DAYS or more before the last day printed on it, no row of
 * their last day has the closing balance, and opening + rows is not the closing balance either. All three, so a quiet end of
 * the month still counts, and one misread row takes nothing off. No balances printed = not known, nothing off. Pure.
 */
export const tailCut = (d: {
   period_end?: string | null;
   opening_balance?: number | null;
   closing_balance?: number | null;
   transactions: readonly GapRow[];
}): Range | null => {
   const days = d.transactions.map((t) => t.date).filter(isIsoDay).sort();
   const last = days[days.length - 1];
   const { opening_balance: open, closing_balance: close } = d;
   if (!last || !isIsoDay(d.period_end) || open == null || close == null || daysBetween(last, d.period_end) < PHOTO_GAP_DAYS) return null;
   if (d.transactions.some((t) => t.date === last && t.balance != null && Math.abs(t.balance - close) <= 1)) return null;
   if (Math.abs(open + d.transactions.reduce((sum, t) => sum + (t.amount ?? 0), 0) - close) <= 1) return null;
   return { from: addDays(last, 1), to: d.period_end };
};

/** How many of those days fall inside [from, to]. Takes the saved value as it is (older reads have none). Pure. */
export const unseenDays = (gaps: unknown, from: string, to: string): number =>
   (Array.isArray(gaps) ? (gaps as Array<Partial<Range> | null>) : []).reduce((sum, g) => {
      if (!g || !isIsoDay(g.from) || !isIsoDay(g.to)) return sum;
      const a = g.from > from ? g.from : from;
      const b = g.to < to ? g.to : to;
      return sum + Math.max(0, daysBetween(a, b) + 1);
   }, 0);

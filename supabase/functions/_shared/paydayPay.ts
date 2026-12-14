// Pay on the days they said they're paid (George, 2026-12-04, after a statement read put a ₱25k+ earner on tier 1).
// A salary often reaches the statement as a transfer of a different amount each payday (₱16,811 on the 14th,
// ₱8,520 on the 30th), so "the same amount in two months" never finds it. They told us their payday: the
// biggest deposit within a few days of each payday in the statement is their pay. Worked out on the server
// from the rows (intakeRead.toIntakeRead) and saved on the read as payday_php; the income questions pick the
// figure for the payday they answered (intakeCards.statementShownPhp). Pure.

export type PaydayOption = 'd1530' | 'end';
export const PAYDAY_OPTIONS: PaydayOption[] = ['d1530', 'end'];

/** A payday moves for weekends and holidays (the 15th paid on the 14th). */
export const PAYDAY_WINDOW_DAYS = 3;
/** Smaller than this is not a pay deposit. */
export const MIN_PAY_PHP = 1000;

const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}/;
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** The paydays from `from` to `to` (YYYY-MM-DD, inclusive): the 15th and 30th (or the month's last day), or the last day. */
export const paydaysIn = (from: string, to: string, option: PaydayOption): string[] => {
   if (!ISO.test(from) || !ISO.test(to) || from > to) return [];
   const out: string[] = [];
   let y = Number(from.slice(0, 4));
   let m = Number(from.slice(5, 7)) - 1;
   for (let guard = 0; guard < 24; guard++) {
      const end = lastDay(y, m);
      const days = option === 'd1530' ? [15, Math.min(30, end)] : [end];
      for (const d of days) {
         const day = iso(y, m, d);
         if (day >= from.slice(0, 10) && day <= to.slice(0, 10)) out.push(day);
      }
      if (iso(y, m, end) >= to.slice(0, 10)) break;
      m += 1;
      if (m > 11) {
         m = 0;
         y += 1;
      }
   }
   return out;
};

/**
 * Monthly pay from the deposits on their paydays: for each payday, the biggest deposit of ₱1,000+ within 3 days
 * (each deposit counts once). A payday with nothing counts as no pay that day, except one whose window runs past
 * the statement's ends (the pay may simply not be on it yet). Null when no payday shows a deposit.
 */
export const paydayPayPhp = (
   rows: Array<{ date: string; amount: number }>,
   from: string | null,
   to: string | null,
   option: PaydayOption
): number | null => {
   const dated = rows.filter((r) => r.amount > 0 && ISO.test(String(r.date ?? '')));
   const start = from && ISO.test(from) ? from.slice(0, 10) : dated.map((r) => r.date.slice(0, 10)).sort()[0];
   const end =
      to && ISO.test(to)
         ? to.slice(0, 10)
         : dated
              .map((r) => r.date.slice(0, 10))
              .sort()
              .at(-1);
   if (!start || !end) return null;
   const startMs = Date.parse(start);
   const endMs = Date.parse(end);
   const used = new Set<number>();
   let total = 0;
   let found = 0;
   let expected = 0;
   for (const day of paydaysIn(start, end, option)) {
      const t = Date.parse(day);
      let best = -1;
      dated.forEach((r, i) => {
         if (used.has(i) || r.amount < MIN_PAY_PHP) return;
         const rt = Date.parse(r.date.slice(0, 10));
         if (Math.abs(rt - t) > PAYDAY_WINDOW_DAYS * DAY_MS) return;
         if (best < 0 || r.amount > dated[best].amount) best = i;
      });
      if (best >= 0) {
         used.add(best);
         total += dated[best].amount;
         found += 1;
         expected += 1;
      } else if (t - PAYDAY_WINDOW_DAYS * DAY_MS >= startMs && t + PAYDAY_WINDOW_DAYS * DAY_MS <= endMs) {
         expected += 1;
      }
   }
   if (!found || total <= 0) return null;
   const perMonth = option === 'd1530' ? 2 : 1;
   return Math.round((total / expected) * perMonth);
};

/** The figure for each payday answer, for the read (only the ones with a figure). */
export const paydayPayAll = (
   rows: Array<{ date: string; amount: number }>,
   from: string | null,
   to: string | null
): Partial<Record<PaydayOption, number>> => {
   const out: Partial<Record<PaydayOption, number>> = {};
   for (const option of PAYDAY_OPTIONS) {
      const php = paydayPayPhp(rows, from, to, option);
      if (php != null) out[option] = php;
   }
   return out;
};

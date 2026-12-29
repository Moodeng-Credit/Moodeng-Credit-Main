// Pay on the days they said they're paid (George, 2026-12-04, after a statement read put a ₱25k+ earner on tier 1).
// A salary often reaches the statement as a transfer of a different amount each payday (₱17,240 on the 14th,
// ₱9,310 on the 30th), so "the same amount in two months" never finds it. They told us their payday: the
// biggest deposit within a few days of each payday in the statement is their pay. Worked out on the server
// from the rows (intakeRead.toIntakeRead) and saved on the read as payday_php; the income questions pick the
// figure for the payday they answered (intakeCards.statementShownPhp). Pure.
//
// 2026-12-24 (some people were read at about half their pay):
//   - A payday with no deposit is "no pay" only when their papers SHOW those days. Days no paper shows say nothing.
//   - Deposits that say payroll / salary are pay on whatever day they land (the 5th and 20th, the 10th and 25th),
//     and two payroll lines for one payday are added up. A 13th-month payday is left out of the month.
//   - They can tell us their real paydays ("5th and 20th"): payOnDays works the figure out from the same deposits.

export type PaydayOption = 'd1530' | 'end';
export const PAYDAY_OPTIONS: PaydayOption[] = ['d1530', 'end'];
export type PayRow = {
   date: string;
   amount: number;
   /** The line itself says payroll or salary (and is not a loan or an advance). */
   named?: boolean;
};
export type SeenRange = { from: string; to: string };

/** A payday moves for weekends and holidays (the 15th paid on the 14th). */
export const PAYDAY_WINDOW_DAYS = 3;
/** Smaller than this is not a pay deposit. */
export const MIN_PAY_PHP = 1000;
/** Pay older than this says little about pay now. */
export const PAY_LOOKBACK_DAYS = 120;
/** Payroll lines this close together are one payday (pay on Friday, the allowance on Tuesday). */
const ONE_PAYDAY_DAYS = 5;
/** A payroll payday this many times the usual one has a 13th month or a bonus in it: not a normal month's pay. */
const BONUS_TIMES = 2.5;
/** Payroll lines under this share of the money in are not their income (the same rule as incomeDocs' pay line). */
const NAMED_MIN_SHARE = 0.1;
const DAYS_IN_MONTH = 30.4;

const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}/;
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
const apart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);

/** The days of the month each payday answer means (31 = the month's last day). */
const OPTION_DAYS: Record<PaydayOption, number[]> = { d1530: [15, 30], end: [31] };

/** The paydays from `from` to `to` (YYYY-MM-DD, inclusive): the 15th and 30th (or the month's last day), the last day, or the days given. */
export const paydaysIn = (from: string, to: string, option: PaydayOption | readonly number[]): string[] => {
   if (!ISO.test(from) || !ISO.test(to) || from > to) return [];
   const on = typeof option === 'string' ? OPTION_DAYS[option] : option;
   const out: string[] = [];
   let y = Number(from.slice(0, 4));
   let m = Number(from.slice(5, 7)) - 1;
   for (let guard = 0; guard < 24; guard++) {
      const end = lastDay(y, m);
      for (const d of [...new Set(on.map((x) => Math.min(x, end)))].sort((a, b) => a - b)) {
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

/** The days of [from, to] that some paper shows, as day strings. */
const daysSeen = (seen: readonly SeenRange[], from: string, to: string): number => {
   let n = 0;
   for (let d = from; d <= to; d = plus(d, 1)) if (seen.some((r) => d >= r.from && d <= r.to)) n += 1;
   return n;
};
const allSeen = (seen: readonly SeenRange[], from: string, to: string) => daysSeen(seen, from, to) === apart(from, to) + 1;

/** Their dated deposits, and the days their papers show (given, else the statement's dates, else the rows' own). */
const prepare = (rows: readonly PayRow[], from: string | null, to: string | null, seen?: readonly SeenRange[] | null) => {
   const dated = rows
      .filter((r) => r.amount > 0 && ISO.test(String(r.date ?? '')))
      .map((r) => ({ ...r, date: r.date.slice(0, 10) }))
      .sort((a, b) => a.date.localeCompare(b.date));
   const given = (seen ?? []).filter((r) => ISO.test(r.from) && ISO.test(r.to) && r.from <= r.to).map((r) => ({ from: r.from.slice(0, 10), to: r.to.slice(0, 10) }));
   const start = from && ISO.test(from) ? from.slice(0, 10) : dated[0]?.date;
   const end = to && ISO.test(to) ? to.slice(0, 10) : dated.at(-1)?.date;
   const shown = given.length ? given : start && end && start <= end ? [{ from: start, to: end }] : [];
   if (!shown.length) return null;
   return { dated, shown, start: shown.map((r) => r.from).sort()[0], end: shown.map((r) => r.to).sort().at(-1) as string };
};

/**
 * For each payday: the biggest deposit of ₱1,000+ within 3 days (each deposit counts once), and the paydays that had
 * none. `payroll` = when lines near the payday say payroll, those on the day nearest to it are the pay, added up (a
 * 13th month the day after is not, nor is a bigger transfer).
 */
const onDays = (p: NonNullable<ReturnType<typeof prepare>>, days: readonly string[], payroll = false) => {
   const used = new Set<number>();
   const paid: number[] = [];
   let expected = 0;
   for (const day of days) {
      const near = p.dated.flatMap((r, i) =>
         !used.has(i) && r.amount >= MIN_PAY_PHP && Math.abs(apart(day, r.date)) <= PAYDAY_WINDOW_DAYS ? [{ ...r, i, off: Math.abs(apart(day, r.date)) }] : []
      );
      const says = payroll ? near.filter((r) => r.named).sort((a, b) => a.off - b.off) : [];
      const take = says.length ? says.filter((r) => r.date === says[0].date) : near.reduce<typeof near>((best, r) => (!best.length || r.amount > best[0].amount ? [r] : best), []);
      if (take.length) {
         for (const r of take) used.add(r.i);
         paid.push(take.reduce((s, r) => s + r.amount, 0));
         expected += 1;
      } else if (allSeen(p.shown, plus(day, -PAYDAY_WINDOW_DAYS), plus(day, PAYDAY_WINDOW_DAYS))) {
         expected += 1;
      }
   }
   return { paid, total: paid.reduce((s, x) => s + x, 0), found: paid.length, expected };
};
/** A payroll line this close to the usual one is the pay itself; the line beside it is something else. */
const SAME_PAY_SHARE = 0.3;
/**
 * The payroll lines without a one-time extra: two lines on ONE payday, while every other payday has one, and one of the
 * two is about the usual pay (₱10,000 + ₱6,200 on the 27th, ₱9,200 on the 11th). In November and December that is mostly
 * the 13th month. Counted as pay it came back twice a month. Two lines on two or more paydays (pay and allowance) stay
 * added up, and so does a sum they also got on another payday, and anything we cannot tell apart. Lines must be payroll lines, oldest first. Pure.
 */
export const withoutOneTime = <T extends PayRow>(lines: readonly T[]): T[] => {
   const paydays: T[][] = [];
   for (const r of lines) {
      const last = paydays.at(-1);
      if (last && apart(last[last.length - 1].date, r.date) <= ONE_PAYDAY_DAYS) last.push(r);
      else paydays.push([r]);
   }
   const split = paydays.filter((p) => p.length > 1);
   const single = paydays.filter((p) => p.length === 1).map((p) => p[0].amount).sort((a, b) => a - b);
   if (split.length !== 1 || !single.length) return [...lines];
   const both = split[0].reduce((n, r) => n + r.amount, 0);
   if (single[single.length - 1] >= both * (1 - SAME_PAY_SHARE)) return [...lines];
   const usual = single[Math.floor((single.length - 1) / 2)];
   const off = (r: T) => Math.abs(r.amount - usual);
   const pay = split[0].reduce((best, r) => (off(r) < off(best) ? r : best));
   if (off(pay) > SAME_PAY_SHARE * usual) return [...lines];
   const extra = new Set(split[0].filter((r) => r !== pay));
   return lines.filter((r) => !extra.has(r));
};
/** The usual payday, and the ones that are not a 13th month or a bonus. */
const withoutBonus = (paid: readonly number[]): number[] => {
   const usual = [...paid].sort((a, b) => a - b)[Math.floor((paid.length - 1) / 2)];
   return paid.filter((x) => x <= BONUS_TIMES * usual);
};

/**
 * Monthly pay from the deposits that SAY payroll or salary, on whatever days they land. Lines within 5 days of each
 * other are one payday. The month = the usual payday × how many there are in a month; a payday with a 13th month in
 * it is left out, and a payday that is missing from days we can see counts as no pay. Null when there are fewer than
 * two, when they are too small a part of the money in, or when they come about weekly (the caller's rule then). Pure.
 */
export const namedPayPhp = (
   rows: readonly PayRow[],
   from: string | null,
   to: string | null,
   option: PaydayOption,
   seen?: readonly SeenRange[] | null
): number | null => {
   const p = prepare(rows, from, to, seen);
   if (!p) return null;
   const lines = p.dated.filter((r) => r.named && r.amount >= MIN_PAY_PHP);
   const moneyIn = p.dated.reduce((s, r) => s + r.amount, 0);
   if (!lines.length || lines.reduce((s, r) => s + r.amount, 0) < NAMED_MIN_SHARE * moneyIn) return null;
   const events: Array<{ date: string; php: number }> = [];
   for (const r of withoutOneTime(lines)) {
      const last = events.at(-1);
      if (last && apart(last.date, r.date) <= ONE_PAYDAY_DAYS) last.php += r.amount;
      else events.push({ date: r.date, php: r.amount });
   }
   // One payday alone does not say what is usual (a 13th month in December, doubled): the rule for any deposit then.
   if (events.length < 2) return null;
   const gaps = events.slice(1).map((e, i) => apart(events[i].date, e.date));
   const middle = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)];
   if (middle != null && middle < 10) return null;
   // Twice a month when the deposits come that often, whatever they answered; otherwise as they answered.
   const twice = middle != null && middle <= 20 ? true : option === 'd1530';
   const every = twice ? DAYS_IN_MONTH / 2 : DAYS_IN_MONTH;
   const kept = withoutBonus(events.map((e) => e.php));
   let missed = 0;
   events.slice(1).forEach((e, i) => {
      missed += Math.max(0, Math.round((daysSeen(p.shown, plus(events[i].date, 1), plus(e.date, -1)) + 1) / every) - 1);
   });
   const edge = (n: number) => Math.max(0, Math.floor((n - PAYDAY_WINDOW_DAYS - 1) / every));
   missed += edge(daysSeen(p.shown, p.start, plus(events[0].date, -1)));
   missed += edge(daysSeen(p.shown, plus((events.at(-1) as { date: string }).date, 1), p.end));
   const total = kept.reduce((s, x) => s + x, 0);
   return Math.round((total / (kept.length + missed)) * (twice ? 2 : 1));
};

/**
 * Monthly pay from the deposits on their paydays: the ones that say payroll or salary when there are any
 * (namedPayPhp), else for each payday the biggest deposit of ₱1,000+ within 3 days (each deposit counts once). A
 * payday with nothing counts as no pay that day, except one whose days are not all on their papers (the pay may
 * simply not be on them). `seen` = the stretches their papers show, when they are not one whole period. Null when no
 * payday shows a deposit. Pure.
 */
export const paydayPayPhp = (
   rows: readonly PayRow[],
   from: string | null,
   to: string | null,
   option: PaydayOption,
   seen?: readonly SeenRange[] | null
): number | null => {
   const named = namedPayPhp(rows, from, to, option, seen);
   if (named != null) return named;
   const p = prepare(rows, from, to, seen);
   if (!p) return null;
   const r = onDays(p, paydaysIn(p.start, p.end, option));
   if (!r.found || r.total <= 0) return null;
   return Math.round((r.total / r.expected) * (option === 'd1530' ? 2 : 1));
};

/** The figure for each payday answer, for the read (only the ones with a figure). */
export const paydayPayAll = (
   rows: readonly PayRow[],
   from: string | null,
   to: string | null,
   seen?: readonly SeenRange[] | null
): Partial<Record<PaydayOption, number>> => {
   const out: Partial<Record<PaydayOption, number>> = {};
   for (const option of PAYDAY_OPTIONS) {
      const php = paydayPayPhp(rows, from, to, option, seen);
      if (php != null) out[option] = php;
   }
   return out;
};

// ── the deposits kept on the read ───────────────────────────────────────────────────────────────────
/** One deposit of ₱1,000+ kept on the read, so the paydays they tell us later can be worked out: day, pesos, says payroll. */
export type KeptPay = { d: string; php: number; n?: 1 };
export const KEPT_PAY_ROWS = 24;

/** The biggest deposits of the last 120 days, oldest first (no names, no text), and the stretches the papers show. Pure. */
export const keptPay = (rows: readonly PayRow[], seen: readonly SeenRange[]): { pay_rows: KeptPay[]; pay_seen: SeenRange[] } => ({
   pay_rows: rows
      .filter((r) => r.amount >= MIN_PAY_PHP && ISO.test(String(r.date ?? '')))
      .sort((a, b) => Number(Boolean(b.named)) - Number(Boolean(a.named)) || b.amount - a.amount)
      .slice(0, KEPT_PAY_ROWS)
      .map((r) => ({ d: r.date.slice(0, 10), php: Math.round(r.amount), ...(r.named ? { n: 1 as const } : {}) }))
      .sort((a, b) => a.d.localeCompare(b.d)),
   pay_seen: seen.map((r) => ({ from: r.from, to: r.to })).slice(0, 20)
});

/**
 * Monthly pay from the paydays THEY told us ("I'm paid on the 5th and 20th"), found in their own deposits: for each
 * of those days the payroll lines nearest to it, else the biggest deposit within 3 days. A 13th month is left out.
 * Counts only with a deposit on at least TWO paydays (one on its own could be any transfer): null = their papers do
 * not show it. Pure.
 */
export const payOnDays = (
   kept: { pay_rows?: readonly KeptPay[] | null; pay_seen?: readonly SeenRange[] | null },
   days: readonly number[]
): { php: number; paydays: number } | null => {
   const on = [...new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 31))];
   if (!on.length || on.length > 4) return null;
   const p = prepare(
      (kept.pay_rows ?? []).map((r) => ({ date: r.d, amount: r.php, ...(r.n ? { named: true } : {}) })),
      null,
      null,
      kept.pay_seen
   );
   if (!p) return null;
   // The one-time extra is not the pay of that day (withoutOneTime), here as well.
   const says = p.dated.filter((x) => x.named && x.amount >= MIN_PAY_PHP);
   const left = new Set(withoutOneTime(says));
   const r = onDays({ ...p, dated: p.dated.filter((x) => !says.includes(x) || left.has(x)) }, paydaysIn(p.start, p.end, on), true);
   if (r.found < 2) return null;
   const pay = withoutBonus(r.paid);
   const paydays = r.expected - (r.found - pay.length);
   return { php: Math.round((pay.reduce((s, x) => s + x, 0) / paydays) * on.length), paydays: r.found };
};

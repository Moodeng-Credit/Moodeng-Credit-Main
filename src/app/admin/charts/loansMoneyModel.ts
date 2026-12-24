// Admin charts: money lent, paid back and late over time, rebuilt from each loan's funded, due and repaid dates. Pure.
// "Late" is lateRule.ts's rule: a loan is late once its due day is over where the borrower lives, and a loan paid in
// parts goes by its parts. Only the last payment of a loan has a saved date (repaid_at): a part payment on a loan that
// is still open has none, and neither do the earlier parts of a loan that is fully paid.
import { addDays, DAY_MS, dollars, manilaDay, plural, shortDay, weekStart } from '@/app/admin/charts/chartModel';
import { DEFAULT_LOAN_TIMEZONE, getDueDayEnd, getLoanTimezone } from '@/lib/loanDeadline';
import { parseRepaymentSchedule } from '@/lib/repaymentSchedule';

type Num = number | string | null;

/** A funded loan as the money charts read it (loansMoneyData.ts leaves out test, refunded and unfunded ones). */
export interface ChartLoan {
   id: string;
   loan_amount: Num;
   total_repayment_amount: Num;
   repaid_amount: Num;
   repayment_status: string | null;
   repayment_schedule?: unknown;
   funded_at: string;
   due_date: string | null;
   due_timezone: string | null;
   repaid_at: string | null;
   offplatform_settled_at?: string | null;
}

const num = (v: Num | undefined) => Number(v ?? 0) || 0;
const cents = (n: number) => Math.round(n * 100) / 100;

interface Part {
   /** The calendar day it is due. */
   day: string;
   amount: number;
   /** The moment it becomes late. */
   lateFrom: number;
}
interface Timeline {
   from: number;
   /** When it was paid in full; never for an open loan. */
   until: number;
   total: number;
   /** Paid so far on an open loan (no date saved). */
   part: number;
   parts: Part[];
}

function timeline(loan: ChartLoan): Timeline {
   const zone = getLoanTimezone({ dueTimezone: loan.due_timezone }, DEFAULT_LOAN_TIMEZONE);
   const total = num(loan.total_repayment_amount);
   const paid = loan.repayment_status === 'Paid';
   const lastPart = loan.due_date ? [{ due: loan.due_date, amount: total }] : [];
   // Fully paid: when the earlier parts came in is not saved, so only the last due day can make it late.
   const parts = (paid ? null : parseRepaymentSchedule(loan.repayment_schedule)) ?? lastPart;
   const paidAt = loan.repaid_at ?? loan.offplatform_settled_at ?? loan.due_date ?? loan.funded_at;
   return {
      from: Date.parse(loan.funded_at),
      until: paid ? Date.parse(paidAt) : Infinity,
      total,
      part: paid ? 0 : Math.min(total, num(loan.repaid_amount)),
      parts: parts.map(({ due, amount }) => ({ day: due.slice(0, 10), amount, lateFrom: getDueDayEnd(due, zone).getTime() }))
   };
}

/** The last moment of a Manila day. */
const endOfDay = (day: string) => Date.parse(`${addDays(day, 1)}T00:00:00+08:00`) - 1;

export interface MoneyOutPoint {
   date: string;
   /** Still to be paid by borrowers at the end of that day (today: now), fees included. */
   out: number;
   /** The part of it that was late. */
   late: number;
}

/**
 * What borrowers owed at the end of each of the last `days` days, and how much of it was late. Today's numbers are
 * Home's (homeMoney): a loan the team marked "not counted" is owed, never late. A part payment comes off from the day
 * of the loan.
 */
export function moneyOut(
   loans: ChartLoan[],
   now: number,
   days: number,
   countsLate: (loan: ChartLoan) => boolean = () => true
): MoneyOutPoint[] {
   const lines = loans.map((loan) => ({ ...timeline(loan), counts: countsLate(loan) }));
   const today = manilaDay(now);
   return Array.from({ length: days }, (_, i) => {
      const date = addDays(today, i - days + 1);
      const at = date === today ? now : endOfDay(date);
      let out = 0;
      let late = 0;
      for (const line of lines) {
         if (line.from > at || line.until <= at) continue;
         const left = Math.max(0, line.total - line.part);
         out += left;
         if (!line.counts) continue;
         const due = line.parts.reduce((sum, part) => (part.lateFrom <= at ? sum + part.amount : sum), 0);
         late += Math.min(left, Math.max(0, due - line.part));
      }
      return { date, out: cents(out), late: cents(late) };
   });
}

/** "$1,544 is with borrowers now, and $620 of it (40%) is late. 30 days ago $410 was late." */
export function moneyOutTakeaway(points: MoneyOutPoint[]): string {
   const now = points[points.length - 1];
   if (!now) return '';
   if (now.out <= 0) return 'No money is with borrowers now.';
   const say =
      now.late > 0
         ? `${dollars(now.out)} is with borrowers now, and ${dollars(now.late)} of it (${Math.round((now.late / now.out) * 100)}%) is late.`
         : `${dollars(now.out)} is with borrowers now, and none of it is late.`;
   const back = Math.min(30, points.length - 1);
   if (back < 1) return say;
   const then = points[points.length - 1 - back].late;
   return `${say} ${plural(back, 'day')} ago ${then > 0 ? dollars(then) : 'nothing'} was late.`;
}

export type FlowUnit = 'dollars' | 'loans';
export interface FlowTotals {
   /** Money sent out, and money that came back (fees included). */
   lent: number;
   back: number;
   /** What came due and is still not paid today, by the day it was due. */
   unpaid: number;
}
export interface FlowWeek extends FlowTotals {
   /** The Monday it starts. */
   week: string;
   label: string;
   /** This week: not over yet. */
   soFar: boolean;
}
export interface LoansFlow {
   weeks: FlowWeek[];
   totals: FlowTotals;
   /** Part payments on open loans: no saved date, so they are in no week. */
   undated: number;
}

/**
 * Per week (Monday to Sunday, Manila), in dollars or in number of loans, the last `count` weeks up to this one. A loan
 * the team marked "not counted" is in lent and paid back, never in `unpaid`.
 */
export function loansFlow(
   loans: ChartLoan[],
   now: number,
   count: number,
   unit: FlowUnit,
   countsLate: (loan: ChartLoan) => boolean = () => true
): LoansFlow {
   const thisWeek = weekStart(manilaDay(now));
   const weeks: FlowWeek[] = Array.from({ length: count }, (_, i) => {
      const week = addDays(thisWeek, (i - count + 1) * 7);
      return { week, label: shortDay(week), soFar: week === thisWeek, lent: 0, back: 0, unpaid: 0 };
   });
   const byWeek = new Map(weeks.map((week) => [week.week, week]));
   const add = (day: string, key: keyof FlowTotals, money: number) => {
      const week = byWeek.get(weekStart(day));
      if (week) week[key] = cents(week[key] + (unit === 'dollars' ? money : 1));
   };
   let undated = 0;
   for (const loan of loans) {
      const line = timeline(loan);
      add(manilaDay(line.from), 'lent', num(loan.loan_amount));
      if (line.until !== Infinity) {
         add(manilaDay(line.until), 'back', num(loan.repaid_amount) || line.total);
         continue;
      }
      undated += line.part;
      if (!countsLate(loan)) continue;
      let due = 0;
      let counted = false;
      for (const part of line.parts) {
         due += part.amount;
         const missing = Math.min(part.amount, cents(due - line.part));
         if (part.lateFrom > now || missing <= 0) continue;
         // A loan with two missed parts is still one loan.
         if (unit === 'dollars' || !counted) add(part.day, 'unpaid', missing);
         counted = true;
      }
   }
   const sum = (key: keyof FlowTotals) => cents(weeks.reduce((total, week) => total + week[key], 0));
   return { weeks, totals: { lent: sum('lent'), back: sum('back'), unpaid: sum('unpaid') }, undated: cents(undated) };
}

export function loansFlowTakeaway({ weeks, totals }: LoansFlow, unit: FlowUnit): string {
   const start = `In the last ${weeks.length} weeks`;
   if (unit === 'loans') {
      const left =
         totals.unpaid > 0
            ? `${totals.unpaid} came due and ${totals.unpaid === 1 ? 'is' : 'are'} still not paid.`
            : 'Everything that came due is paid.';
      return `${start} we gave ${plural(totals.lent, 'loan')} and ${totals.back} ${totals.back === 1 ? 'was' : 'were'} paid back. ${left}`;
   }
   const left = totals.unpaid > 0 ? `${dollars(totals.unpaid)} came due and is still not paid.` : 'Everything that came due is paid.';
   return `${start} we lent ${dollars(totals.lent)} and ${dollars(totals.back)} came back. ${left}`;
}

/** Whole days from the first loan to today, for a "since the start" range. */
export const daysSinceFirst = (loans: ReadonlyArray<{ funded_at: string }>, now: number): number =>
   loans.length
      ? Math.max(1, Math.floor((endOfDay(manilaDay(now)) - Math.min(...loans.map((l) => Date.parse(l.funded_at)))) / DAY_MS) + 1)
      : 1;

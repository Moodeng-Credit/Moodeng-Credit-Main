// Admin → Home → "Are people paying us back?" (2026-12-22, George). Pure maths for the four numbers and their
// charts, from the loans, their borrowers and the auto-pay keys. The charts are the usual ones from R:
// a survival curve (survival::survfit), rates with a 95% range (binom, method "wilson") and a dot strip (ggplot2).
import type { NotCountedKind } from '@/app/admin/loanLabels';
import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone } from '@/lib/loanDeadline';
import { parseRepaymentSchedule } from '@/lib/repaymentSchedule';

/** Loans given from here on (00:00 Manila), and "new borrower" = signed up from here on. */
export const REPAY_SINCE = '2026-11-01T00:00:00+08:00';
const DAY_MS = 86_400_000;

/** Our own team's accounts (first 8 characters of the id): they are not a test of whether borrowers pay. */
const TEAM_ACCOUNTS = new Set(['56c16e1c', '57c83280', '866534c9']);

export interface RepayLoanRow {
   id: string;
   borrower_user_id: string;
   loan_amount: number | string | null;
   total_repayment_amount: number | string | null;
   repaid_amount: number | string | null;
   repayment_status: string | null;
   repayment_schedule: unknown;
   funded_at: string;
   due_date: string | null;
   due_timezone: string | null;
   due_moved_days: number | null;
   repaid_at: string | null;
   borrower: { username: string | null; created_at: string; is_test: boolean | null } | null;
}
export interface AutoPayKeyRow {
   loan_id: string;
   valid_until: string | null;
}

export type RepayGroup = 'new_first' | 'new_later' | 'older';
export const GROUP_LABEL: Record<RepayGroup, string> = {
   new_first: 'New, first loan',
   new_later: 'New, later loan',
   older: 'Older borrowers'
};
export const REPAY_GROUPS: RepayGroup[] = ['new_first', 'new_later', 'older'];

export interface RepayLoan {
   id: string;
   userId: string;
   name: string;
   group: RepayGroup;
   lent: number;
   /** What had to be back by now, how much of it came back, and the lent part of it. */
   dueNow: number;
   backNow: number;
   lentNow: number;
   /** What is late now (only the missed part of a loan in parts). */
   late: number;
   /** The due day has ended (for a loan in parts: the last part, or a missed one). */
   cameDue: boolean;
   paid: boolean;
   /** Days from the due day to the payment, or to today while unpaid. Negative = before the due day. */
   day: number;
   due: string;
   movedDays: number;
}

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const utcDay = (day: string) => `${day}T00:00:00Z`;

/** Loans since Nov 1 as the charts read them. Test and team accounts are left out. */
export function repayLoans(rows: RepayLoanRow[], now: number): RepayLoan[] {
   const since = Date.parse(REPAY_SINCE);
   const firstLoan = new Map<string, RepayLoanRow>();
   for (const row of rows) {
      const first = firstLoan.get(row.borrower_user_id);
      if (!first || Date.parse(row.funded_at) < Date.parse(first.funded_at)) firstLoan.set(row.borrower_user_id, row);
   }
   return rows.flatMap((row) => {
      const joined = row.borrower ? Date.parse(row.borrower.created_at) : NaN;
      if (!row.due_date || !row.borrower || row.borrower.is_test || TEAM_ACCOUNTS.has(row.borrower_user_id.slice(0, 8))) return [];
      if (Date.parse(row.funded_at) < since) return [];
      const zone = getLoanTimezone({ dueTimezone: row.due_timezone }, DEFAULT_LOAN_TIMEZONE);
      const lent = num(row.loan_amount);
      const total = num(row.total_repayment_amount);
      const repaid = Math.min(num(row.repaid_amount), total);
      const paid = row.repayment_status === 'Paid' || Boolean(row.repaid_at);
      const parts = parseRepaymentSchedule(row.repayment_schedule) ?? [{ due: row.due_date, amount: total }];

      let dueNow = 0;
      let missed: string | null = null;
      for (const part of parts) {
         const due = part.due.length === 10 ? utcDay(part.due) : part.due;
         if (getDaysUntilDueDay(due, zone, now) >= 0) break;
         dueNow += part.amount;
         if (!paid && !missed && repaid + 0.005 < dueNow) missed = due;
      }
      const due = missed ?? row.due_date;
      const cameDue = Boolean(missed) || getDaysUntilDueDay(row.due_date, zone, now) < 0;
      return [
         {
            id: row.id,
            userId: row.borrower_user_id,
            name: row.borrower.username || 'No username',
            group: joined < since ? 'older' : firstLoan.get(row.borrower_user_id) === row ? 'new_first' : 'new_later',
            lent,
            dueNow,
            backNow: paid ? dueNow : Math.min(repaid, dueNow),
            lentNow: total > 0 ? (lent * dueNow) / total : 0,
            late: paid ? 0 : Math.max(0, dueNow - Math.min(repaid, dueNow)),
            cameDue,
            paid,
            day: 0 - getDaysUntilDueDay(due, zone, paid && row.repaid_at ? Date.parse(row.repaid_at) : now),
            due,
            movedDays: row.due_moved_days ?? 0
         } satisfies RepayLoan
      ];
   });
}

export interface Rate {
   paid: number;
   of: number;
   rate: number | null;
   low: number;
   high: number;
}
/** Share paid with its 95% range (Wilson; same as R's binom.confint(x, n, methods = "wilson")). */
export function paidRate(paid: number, of: number): Rate {
   if (!of) return { paid, of, rate: null, low: 0, high: 1 };
   const z = 1.959964;
   const p = paid / of;
   const scale = 1 + (z * z) / of;
   const mid = (p + (z * z) / (2 * of)) / scale;
   const half = (z / scale) * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of));
   return { paid, of, rate: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}
export const loansRate = (loans: RepayLoan[]) => paidRate(loans.filter((l) => l.paid).length, loans.length);

export interface CurvePoint {
   day: number;
   paid: number;
   atRisk: number;
}
/**
 * Kaplan-Meier, turned the right way up: the share paid back by each day. An unpaid loan counts only up to the
 * day it has been watched to, so a loan 2 days late doesn't pull down "paid by day 10". Same as 1 - survfit()$surv.
 */
export function paidCurve(items: Array<{ day: number; paid: boolean }>): CurvePoint[] {
   const days = [...new Set(items.map((i) => i.day))].sort((a, b) => a - b);
   let open = 1;
   return days.map((day) => {
      const atRisk = items.filter((i) => i.day >= day).length;
      const paidNow = items.filter((i) => i.paid && i.day === day).length;
      open *= 1 - paidNow / atRisk;
      return { day, paid: 1 - open, atRisk };
   });
}

export type CurveRow = { day: number } & Record<RepayGroup, number | null>;
/** One row per day for the chart. A group's line stops at the last day any of its loans has been watched to. */
export function curveRows(loans: RepayLoan[]): CurveRow[] {
   if (!loans.length) return [];
   const from = Math.min(0, ...loans.map((l) => l.day)) - 1;
   const to = Math.max(1, ...loans.map((l) => l.day));
   const curves = REPAY_GROUPS.map((g) => ({ g, points: paidCurve(loans.filter((l) => l.group === g)) }));
   return Array.from({ length: to - from + 1 }, (_, i) => {
      const day = from + i;
      const row = { day } as CurveRow;
      for (const { g, points } of curves) {
         const last = points.at(-1);
         row[g] = !last || day > last.day ? null : (points.filter((p) => p.day <= day).at(-1)?.paid ?? 0);
      }
      return row;
   });
}

export type Standing = 'paid_all' | 'paid_then_late' | 'never_paid';
export const STANDINGS: Standing[] = ['paid_all', 'paid_then_late', 'never_paid'];
export const STANDING_LABEL: Record<Standing, string> = {
   paid_all: 'Paid everything due',
   paid_then_late: 'Paid before, late now',
   never_paid: 'Never paid'
};
export interface PersonStanding {
   userId: string;
   name: string;
   standing: Standing;
   loans: RepayLoan[];
   lent: number;
   late: number;
}
/** New borrowers with at least one loan come due, each counted once by where they stand today. */
export function newBorrowers(loans: RepayLoan[]): PersonStanding[] {
   const byUser = new Map<string, RepayLoan[]>();
   for (const loan of loans) if (loan.group !== 'older') byUser.set(loan.userId, [...(byUser.get(loan.userId) ?? []), loan]);
   return [...byUser.values()]
      .filter((mine) => mine.some((l) => l.cameDue))
      .map((mine) => {
         const late = mine.filter((l) => l.cameDue && !l.paid);
         return {
            userId: mine[0].userId,
            name: mine[0].name,
            standing: !late.length ? 'paid_all' : mine.some((l) => l.paid) ? 'paid_then_late' : 'never_paid',
            loans: mine,
            lent: mine.reduce((sum, l) => sum + l.lent, 0),
            late: late.reduce((sum, l) => sum + l.late, 0)
         } satisfies PersonStanding;
      });
}

export interface MoneyBack {
   due: number;
   back: number;
   share: number | null;
   /** The share that must come back just to recover what was lent (100 ÷ 110 = 91% at a 10% fee). */
   breakEven: number | null;
}
export function moneyBack(loans: RepayLoan[]): MoneyBack {
   const due = loans.reduce((sum, l) => sum + l.dueNow, 0);
   const back = loans.reduce((sum, l) => sum + l.backNow, 0);
   const lent = loans.reduce((sum, l) => sum + l.lentNow, 0);
   return { due, back, share: due ? back / due : null, breakEven: due ? lent / due : null };
}

export interface AutoPayLoan {
   loanId: string;
   userId: string;
   name: string;
   left: number;
   due: string;
   keyEnds: string;
   /** Whole days the key still works after the due day. Negative = it stops before. */
   spare: number;
   endsEarly: boolean;
}
/** The auto-pay key of every open loan given since Nov 1, team accounts left out. "Ends early" is the rule of auto_repay_key_needed_until (20261222040000). */
export function autoPayLoans(rows: RepayLoanRow[], keys: AutoPayKeyRow[], now: number): { open: number; withKey: AutoPayLoan[] } {
   const best = new Map<string, number>();
   for (const key of keys) {
      const ends = key.valid_until ? Date.parse(key.valid_until) : NaN;
      if (ends > now && ends > (best.get(key.loan_id) ?? 0)) best.set(key.loan_id, ends);
   }
   const since = Date.parse(REPAY_SINCE);
   const open = rows.filter(
      (r) =>
         r.repayment_status !== 'Paid' &&
         !r.repaid_at &&
         r.due_date &&
         r.borrower &&
         !r.borrower.is_test &&
         !TEAM_ACCOUNTS.has(r.borrower_user_id.slice(0, 8)) &&
         Date.parse(r.funded_at) >= since
   );
   const withKey = open.flatMap((r) => {
      const ends = best.get(r.id);
      if (!ends || !r.due_date) return [];
      const zone = getLoanTimezone({ dueTimezone: r.due_timezone }, DEFAULT_LOAN_TIMEZONE);
      return [
         {
            loanId: r.id,
            userId: r.borrower_user_id,
            name: r.borrower?.username || 'No username',
            left: Math.max(0, num(r.total_repayment_amount) - num(r.repaid_amount)),
            due: r.due_date,
            keyEnds: new Date(ends).toISOString(),
            spare: 0 - getDaysUntilDueDay(r.due_date, zone, ends),
            endsEarly: ends < Math.max(Date.parse(r.due_date) + 3 * DAY_MS, now + 7 * DAY_MS)
         }
      ];
   });
   return { open: open.length, withKey: withKey.sort((a, b) => a.spare - b.spare) };
}

// ── Who is not in the numbers (George 2026-12-27: "remove people who got scammed etc.") ──
// A person who gave money to a scammer: all their loans, the paid ones too, so the share is not made to look better.
// A loan the team marked "not counted" (loanLabels.ts): only that loan.

export interface LeaveOut {
   scammed: ReadonlySet<string>;
   marked: ReadonlyMap<string, NotCountedKind>;
}
export const LEAVE_NOBODY_OUT: LeaveOut = { scammed: new Set(), marked: new Map() };
export type LeftOutWhy = 'scammed' | NotCountedKind;
const whyLeftOut = (loanId: string, userId: string, out: LeaveOut): LeftOutWhy | null =>
   out.scammed.has(userId) ? 'scammed' : (out.marked.get(loanId) ?? null);

export interface LeftOutPerson {
   userId: string;
   name: string;
   why: LeftOutWhy;
   /** Loans given since Nov 1 that are not in the numbers, how many of them came due, and how many of those are paid. */
   loans: number;
   cameDue: number;
   paid: number;
}
const WHY_ORDER: LeftOutWhy[] = ['scammed', 'separate', 'written_down', 'scam'];

export interface RepaymentPicture {
   due: RepayLoan[];
   people: PersonStanding[];
   /** `earlyLeftOut` = loans that are not in the numbers and whose key still ends too early: somebody has to see those. */
   auto: { open: number; withKey: AutoPayLoan[]; earlyLeftOut: AutoPayLoan[] };
   leftOut: LeftOutPerson[];
}
/** Everything the panel shows, worked out once after loading. */
export function repaymentPicture(
   rows: RepayLoanRow[],
   keys: AutoPayKeyRow[],
   now: number,
   out: LeaveOut = LEAVE_NOBODY_OUT
): RepaymentPicture {
   // Worked out from every loan first: "first loan" stays the person's real first one.
   const all = repayLoans(rows, now);
   const loans = all.filter((l) => !whyLeftOut(l.id, l.userId, out));
   const leftOut = new Map<string, LeftOutPerson>();
   for (const loan of all) {
      const why = whyLeftOut(loan.id, loan.userId, out);
      if (!why) continue;
      const mine = leftOut.get(`${loan.userId} ${why}`) ?? { userId: loan.userId, name: loan.name, why, loans: 0, cameDue: 0, paid: 0 };
      mine.loans += 1;
      if (loan.cameDue) mine.cameDue += 1;
      if (loan.cameDue && loan.paid) mine.paid += 1;
      leftOut.set(`${loan.userId} ${why}`, mine);
   }
   const isOut = (r: RepayLoanRow) => Boolean(whyLeftOut(r.id, r.borrower_user_id, out));
   const auto = autoPayLoans(
      rows.filter((r) => !isOut(r)),
      keys,
      now
   );
   return {
      due: loans.filter((l) => l.cameDue),
      people: newBorrowers(loans),
      auto: { ...auto, earlyLeftOut: autoPayLoans(rows.filter(isOut), keys, now).withKey.filter((k) => k.endsEarly) },
      leftOut: [...leftOut.values()].sort((a, b) => WHY_ORDER.indexOf(a.why) - WHY_ORDER.indexOf(b.why) || a.name.localeCompare(b.name))
   };
}

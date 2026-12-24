// Admin → Credit line: money lent from the line over time, and how much of it came back. Pure. Built from the line's
// loans, not from its ledger: the ledger only has what was typed in by hand, and no vault loans.
import { addDays, dollars, manilaDay, shortDay } from '@/app/admin/charts/chartModel';
import { daysSinceFirst } from '@/app/admin/charts/loansMoneyModel';

type Num = number | string | null;
export interface LineLoan {
   id: string;
   loan_amount: Num;
   total_repayment_amount: Num;
   repaid_amount: Num;
   repayment_status: string | null;
   funded_at: string;
   repaid_at: string | null;
}

export interface LinePoint {
   date: string;
   /** Lent so far = paid back + still out. */
   lent: number;
   back: number;
   out: number;
}

const num = (v: Num) => Number(v ?? 0) || 0;
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * The amount lent only, no fees, day by day since the line's first loan. The same rules as the page (buildFacilityLoans): a
 * closed loan is all back, an open one is out less what was paid. A part payment has no saved date, so it comes off
 * from the day of the loan.
 */
export function creditLineSeries(loans: LineLoan[], now: number): LinePoint[] {
   if (!loans.length) return [];
   const today = manilaDay(now);
   const lines = loans.map((loan) => {
      const amount = num(loan.loan_amount);
      const repaid = num(loan.repaid_amount);
      const closed = loan.repayment_status === 'Paid' || repaid >= num(loan.total_repayment_amount);
      const from = manilaDay(loan.funded_at);
      return { from, amount, back: closed ? amount : Math.min(amount, repaid), backOn: closed && loan.repaid_at ? manilaDay(loan.repaid_at) : from };
   });
   const days = daysSinceFirst(loans, now);
   return Array.from({ length: days }, (_, i) => {
      const date = addDays(today, i - days + 1);
      let lent = 0;
      let back = 0;
      for (const line of lines) {
         if (line.from <= date) lent += line.amount;
         if (line.backOn <= date) back += line.back;
      }
      return { date, lent: cents(lent), back: cents(back), out: cents(lent - back) };
   });
}

/** "$2,400 lent since Sep 19: $1,700 is back and $700 is still out. The most out at once was $900, on Dec 2." */
export function creditLineTakeaway(points: LinePoint[]): string {
   const now = points[points.length - 1];
   if (!now) return '';
   const top = points.reduce((most, point) => (point.out > most.out ? point : most), points[0]);
   const say = `${dollars(now.lent)} lent since ${shortDay(points[0].date)}: ${dollars(now.back)} is back and ${dollars(now.out)} is still out.`;
   return Math.round(top.out) > Math.round(now.out)
      ? `${say} The most out at once was ${dollars(top.out)}, on ${shortDay(top.date)}.`
      : `${say} That is as high as it has ever been.`;
}

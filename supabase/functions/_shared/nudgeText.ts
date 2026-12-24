// What the admin's Nudge button says (admin-loan-notify, kind 'nudge'): the reminder to the borrower and the line the
// team gets. A loan paid back in parts goes by its next payment, as on the Repay page ("Payment 2 of 6"): that payment's
// day and money, not the whole loan's last day (George 2026-12-24). A loan with one payment reads as it always did.
//
// Pure (no Deno.*, no npm: imports) so vitest runs it too.
import { borrowerOwes, type FeeDiscountLoan } from './feeDiscountAmount.ts';
import { dueDayBounds } from './loanDeadline.ts';
import { nextMilestone, parseRepaymentSchedule } from './repaymentSchedule.ts';

export type NudgeLoan = FeeDiscountLoan & { tracking_id?: string | null; due_date?: string | null };

export interface NudgeText {
   subject: string;
   intro: string;
   /** The day the message is about, in the shape of loans.due_date. */
   dueDate: string | null;
   /** For the team's line, after the due day: what we asked for. */
   teamMoney: string;
}

const money = (value: number) => `$${Number(value || 0).toFixed(2)}`;
const day = (iso: string | null | undefined) => {
   const at = iso ? new Date(iso) : null;
   return !at || Number.isNaN(at.getTime())
      ? '—'
      : at.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
};
const isOver = (iso: string | null | undefined, zone: string, now: number) => (iso ? now >= dueDayBounds(iso, zone).end.getTime() : false);

export function nudgeText(loan: NudgeLoan, zone: string, now: number): NudgeText {
   const owed = borrowerOwes(loan);
   const parts = parseRepaymentSchedule(loan.repayment_schedule);
   const next = parts && nextMilestone(parts, Number(loan.repaid_amount ?? 0));

   if (!parts || !next) {
      const overdue = isOver(loan.due_date, zone, now);
      return {
         subject: overdue ? 'Your Moodeng loan is overdue' : 'Your Moodeng loan is coming due',
         intro: overdue
            ? `This is a reminder that your loan ${loan.tracking_id} was due on ${day(loan.due_date)} and still has ${money(owed)} outstanding. Please repay as soon as you can.`
            : `This is a friendly reminder that your loan ${loan.tracking_id} is due on ${day(loan.due_date)}, with ${money(owed)} outstanding. Please make sure you're ready to repay on time.`,
         dueDate: loan.due_date ?? null,
         teamMoney: `Outstanding: ${money(owed)}`
      };
   }

   const dueDate = `${next.due}T00:00:00.000Z`;
   // Every payment whose day is over and is not paid in full; the first of them may be partly paid.
   const missed = parts.slice(next.index).filter((part) => isOver(`${part.due}T00:00:00.000Z`, zone, now));
   const later = missed.slice(1).reduce((sum, part) => sum + part.amount, 0);
   const asked = Math.min(owed, next.amountLeft + later);
   const name = `payment ${next.index + 1} of ${next.count}`;
   const rest = next.index + Math.max(1, missed.length) < next.count ? ' The rest of your loan is not due yet.' : '';

   let what = `This is a friendly reminder that ${name} on your loan ${loan.tracking_id} is due on ${day(dueDate)}: ${money(asked)}. Please make sure you're ready to repay on time.`;
   if (missed.length === 1) {
      what = `This is a reminder that ${name} on your loan ${loan.tracking_id} was due on ${day(dueDate)}. Please pay ${money(asked)} as soon as you can.`;
   } else if (missed.length > 1) {
      what = `This is a reminder that ${missed.length} payments on your loan ${loan.tracking_id} are overdue, the first since ${day(dueDate)}. Please pay ${money(asked)} as soon as you can.`;
   }

   return {
      subject: missed.length ? 'Your Moodeng payment is overdue' : 'Your Moodeng payment is coming due',
      intro: what + rest,
      dueDate,
      teamMoney: `Payment ${next.index + 1} of ${next.count}, asked for ${money(asked)} · Whole loan: ${money(owed)}`
   };
}

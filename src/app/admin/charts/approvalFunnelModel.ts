import { type CallStamps, cameToCall, DAY_MS, isRealAccount, percent, timeOf } from '@/app/admin/charts/peopleChartsModel';
import { isLoanLate, type LateLoan } from '@/app/admin/lateRule';

// "Where do new people get stuck?": of the people who signed up in the last 30 or 90 days, how many reached each step.
// Steps can be skipped (approved without a call, a call before pre-screening existed), so someone who got further counts
// at every step before it. That way a step never has more people than the one above it. Pure: no I/O, no clock.

export type FunnelRange = '30' | '90';
export type FunnelStep = 'signed_up' | 'screened' | 'booked' | 'came' | 'approved' | 'loan' | 'paid_back';

/** The steps in order, and what is true of the people who stopped just before each one. */
export const FUNNEL_STEPS: ReadonlyArray<{ key: FunnelStep; label: string; stuck: string }> = [
   { key: 'signed_up', label: 'Signed up', stuck: '' },
   { key: 'screened', label: 'Sent pre-screening', stuck: 'signed up but have not sent their pre-screening' },
   { key: 'booked', label: 'Booked a call', stuck: 'sent their pre-screening but have no call booked' },
   { key: 'came', label: 'Showed up', stuck: 'booked a call but have not shown up' },
   { key: 'approved', label: 'Approved', stuck: 'came to their call but are not approved' },
   { key: 'loan', label: 'Got a first loan', stuck: 'are approved but have not had a loan' },
   { key: 'paid_back', label: 'Paid it back', stuck: 'got a first loan and are late paying it back' }
];

export interface FunnelPerson extends CallStamps {
   id: string;
   created_at: string | null;
   user_role: string | null;
   is_test: boolean | null;
   loan_access_status: string | null;
   loan_access_approved_at: string | null;
}
export interface FunnelLoan extends LateLoan {
   borrower_user_id: string | null;
   funded_at: string | null;
   repayment_status: string | null;
   /** Closed by the team without the money coming back. */
   offplatform_settled_at: string | null;
}
export interface FunnelFacts {
   people: FunnelPerson[];
   /** Sent their pre-screening. */
   screened: string[];
   /** Booked or asked for a call at any time, also when it was cancelled later. */
   booked: string[];
   /** Funded real loans, refunded ones left out. */
   loans: FunnelLoan[];
}

export interface FunnelRow {
   key: FunnelStep;
   label: string;
   count: number;
   /** Of the step before, 0 to 1. Null on the first step, or when nobody was left. */
   fromBefore: number | null;
   /** Of everyone who signed up, 0 to 1. */
   ofAll: number;
   /** Stopped just before this step. On the last step only people who are late: the others still have time. */
   lost: number;
}
export interface Funnel {
   rows: FunnelRow[];
   biggestDrop: FunnelRow | null;
   /** First loans still open and not late. */
   stillPaying: number;
}

export function approvalFunnel(facts: FunnelFacts, days: number, now: number): Funnel {
   const since = now - days * DAY_MS;
   const people = facts.people.filter((p) => isRealAccount(p.id, p.is_test) && p.user_role !== 'lender' && timeOf(p.created_at) >= since);
   const screened = new Set(facts.screened);
   const booked = new Set(facts.booked);
   const firstLoan = new Map<string, FunnelLoan>();
   for (const loan of facts.loans) {
      if (!loan.borrower_user_id || !loan.funded_at) continue;
      const known = firstLoan.get(loan.borrower_user_id);
      if (!known || timeOf(loan.funded_at) < timeOf(known.funded_at)) firstLoan.set(loan.borrower_user_id, loan);
   }

   const counts = FUNNEL_STEPS.map(() => 0);
   let late = 0;
   let stillPaying = 0;
   for (const p of people) {
      const loan = firstLoan.get(p.id);
      const paidBack = loan?.repayment_status === 'Paid' && !loan.offplatform_settled_at;
      const reached = [
         true,
         screened.has(p.id),
         booked.has(p.id) || Boolean(p.video_call_starts_at),
         cameToCall(p),
         p.loan_access_status === 'approved' || Boolean(p.loan_access_approved_at),
         Boolean(loan),
         paidBack
      ].lastIndexOf(true);
      for (let i = 0; i <= reached; i += 1) counts[i] += 1;
      if (loan && !paidBack && !loan.offplatform_settled_at) {
         if (isLoanLate(loan, now)) late += 1;
         else stillPaying += 1;
      }
   }

   const rows = FUNNEL_STEPS.map(({ key, label }, i): FunnelRow => {
      const before = i ? counts[i - 1] : 0;
      return {
         key,
         label,
         count: counts[i],
         fromBefore: before ? counts[i] / before : null,
         ofAll: people.length ? counts[i] / people.length : 0,
         lost: key === 'paid_back' ? late : i ? before - counts[i] : 0
      };
   });
   const worst = rows.reduce((a, b) => (b.lost > a.lost ? b : a));
   return { rows, biggestDrop: worst.lost > 0 ? worst : null, stillPaying };
}

export function funnelTakeaway({ rows, biggestDrop }: Funnel): string {
   if (!rows[0].count) return '';
   if (!biggestDrop) return 'Nobody has dropped out yet.';
   const at = rows.indexOf(biggestDrop);
   const before = rows[at - 1].count;
   return `Biggest drop: ${biggestDrop.lost} of ${before} (${percent(biggestDrop.lost, before)}) ${FUNNEL_STEPS[at].stuck}.`;
}

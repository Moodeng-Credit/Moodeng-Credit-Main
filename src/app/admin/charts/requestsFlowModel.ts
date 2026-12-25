import { dayIndex, dayLabel, durationText, isRealAccount, median, percent, plural, timeOf } from '@/app/admin/charts/peopleChartsModel';

// Loan requests per day for the last 30 days, by what became of them. A removed request is deleted from the loans table,
// so it comes from the changes log instead. The log does not say who removed it (the borrower, the team or one of our
// rules), so the chart says "Removed", never "Declined". Pure: no I/O, no clock.

export const REQUEST_DAYS = 30;

export interface RequestLoan {
   borrower_user_id: string | null;
   created_at: string | null;
   funded_at: string | null;
   borrower: { is_test: boolean | null } | null;
}
export interface RemovedRequest {
   user_id: string | null;
   /** "LOAN-1700000000000-abc1234": the number is the moment they asked. */
   tracking_id: string | null;
   is_test: boolean | null;
}
export interface RequestFacts {
   loans: RequestLoan[];
   removed: RemovedRequest[];
}

export type RequestResult = 'approved' | 'removed' | 'waiting';
export const REQUEST_RESULTS: ReadonlyArray<{ key: RequestResult; label: string }> = [
   { key: 'approved', label: 'Approved' },
   { key: 'removed', label: 'Removed' },
   { key: 'waiting', label: 'Still waiting' }
];

export interface RequestDay extends Record<RequestResult, number> {
   day: number;
   label: string;
}
export interface RequestsFlow {
   days: RequestDay[];
   totals: Record<RequestResult, number>;
   total: number;
   /** Middle time from asking to the money, approved requests only. */
   medianMs: number | null;
}

/** When a removed request was sent, from its tracking id. NaN when the id has another shape. */
export const askedAt = (trackingId: string | null | undefined): number => {
   const found = /^LOAN-(\d{13})-/.exec(trackingId ?? '');
   return found ? Number(found[1]) : NaN;
};

export function requestsFlow(facts: RequestFacts, now: number): RequestsFlow {
   const today = dayIndex(now);
   const first = today - REQUEST_DAYS + 1;
   const days: RequestDay[] = Array.from({ length: REQUEST_DAYS }, (_, i) => ({
      day: first + i,
      label: dayLabel(first + i),
      approved: 0,
      removed: 0,
      waiting: 0
   }));
   const totals: Record<RequestResult, number> = { approved: 0, removed: 0, waiting: 0 };
   const add = (asked: number, result: RequestResult): boolean => {
      const day = Number.isFinite(asked) ? days[dayIndex(asked) - first] : undefined;
      if (!day) return false;
      day[result] += 1;
      totals[result] += 1;
      return true;
   };

   const waits: number[] = [];
   for (const loan of facts.loans) {
      if (!isRealAccount(loan.borrower_user_id, loan.borrower?.is_test)) continue;
      const asked = timeOf(loan.created_at);
      const funded = timeOf(loan.funded_at);
      const counted = add(asked, Number.isFinite(funded) ? 'approved' : 'waiting');
      if (counted && funded >= asked) waits.push(funded - asked);
   }
   for (const gone of facts.removed) {
      if (isRealAccount(gone.user_id, gone.is_test)) add(askedAt(gone.tracking_id), 'removed');
   }
   return { days, totals, total: totals.approved + totals.removed + totals.waiting, medianMs: median(waits) };
}

export function requestsTakeaway({ totals, total, medianMs }: RequestsFlow): string {
   if (!total) return '';
   const share = `${totals.approved} of ${plural(total, 'request')} approved (${percent(totals.approved, total)}).`;
   const speed = medianMs == null ? '' : ` Half of those had the money within ${durationText(medianMs)} of asking.`;
   const waiting = totals.waiting ? ` ${totals.waiting} still waiting.` : '';
   return share + speed + waiting;
}

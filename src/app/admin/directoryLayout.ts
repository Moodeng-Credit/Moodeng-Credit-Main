// Admin → Directory layout helpers: the Filters count and the one-line row.
// Built only from numbers the page has already loaded.
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';

/** How many of the five dropdown filters are set (the stage tabs are not counted). */
export function activeDirectoryFilterCount(filters: {
   joined: string;
   verification: string;
   country: string;
   status: string;
   role: string;
}): number {
   return [
      filters.joined !== 'any',
      filters.verification !== 'all',
      filters.country !== 'all',
      filters.status !== 'all',
      filters.role !== 'all'
   ].filter(Boolean).length;
}

const dollars = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

type RowFactsUser = Pick<
   AdminDirectoryUser,
   'outstandingDue' | 'activeLoanCount' | 'openRequestCount' | 'paidLoanCount' | 'borrowedLoanCount' | 'lentLoanCount'
>;

/** The one or two facts that matter most on a person's line, e.g. ["$40 owed", "asked for a loan"]. */
export function directoryRowFacts(user: RowFactsUser): string[] {
   const facts: string[] = [];
   if (user.outstandingDue > 0) facts.push(`${dollars(user.outstandingDue)} owed`);
   else if (user.activeLoanCount > 0) facts.push(`${user.activeLoanCount} active`);
   if (user.openRequestCount > 0) facts.push('asked for a loan');
   if (facts.length < 2 && user.paidLoanCount > 0) facts.push(`${user.paidLoanCount} repaid`);
   if (facts.length < 2 && user.lentLoanCount > 0) facts.push(`${user.lentLoanCount} funded`);
   if (!facts.length && user.borrowedLoanCount === 0) facts.push('no loans');
   return facts.slice(0, 2);
}

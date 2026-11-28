// Admin → Directory layout helpers: the "Needs you" strip, the Filters count and the one-line row.
// Built only from numbers the page has already loaded.
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';

export interface NeedsYouChip {
   id: 'requests' | 'overdue' | 'calls' | 'daily';
   label: string;
   count: number;
   /** Admin tab the chip opens; null = nothing to open (just a number). */
   tab: 'requests' | 'defaults' | 'calls' | null;
   tone: 'danger' | 'warning' | 'default';
}

export interface NeedsYouInput {
   openRequests: number;
   overdueLoans: number;
   /** Known only after the Calls screen has loaded; 0 until then. */
   callDecisions: number;
   dailyCheckIssues: number;
   /** Status of the latest daily data check, if one has run. */
   dailyCheckStatus: string | null | undefined;
}

/** Chips for the strip, most urgent first. Anything at zero is left out. */
export function needsYouChips(input: NeedsYouInput): NeedsYouChip[] {
   const chips: NeedsYouChip[] = [
      { id: 'overdue', label: 'Overdue loans', count: input.overdueLoans, tab: 'defaults', tone: 'danger' },
      { id: 'calls', label: 'Call decisions', count: input.callDecisions, tab: 'calls', tone: 'warning' },
      { id: 'requests', label: 'Open requests', count: input.openRequests, tab: 'requests', tone: 'default' },
      {
         id: 'daily',
         label: 'Daily check',
         count: input.dailyCheckStatus && input.dailyCheckStatus !== 'success' ? input.dailyCheckIssues : 0,
         tab: null,
         tone: 'warning'
      }
   ];
   return chips.filter((chip) => chip.count > 0);
}

/** How many of the five dropdown filters are set (the role pills are not counted). */
export function activeDirectoryFilterCount(filters: {
   joined: string;
   verification: string;
   country: string;
   status: string;
   loans: string;
}): number {
   return [
      filters.joined !== 'any',
      filters.verification !== 'all',
      filters.country !== 'all',
      filters.status !== 'all',
      filters.loans !== 'all'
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

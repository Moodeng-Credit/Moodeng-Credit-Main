import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import { ADMIN_STATUS_META, type AdminStatus, deriveBorrowerStatus } from '@/app/admin/adminStatus';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import type { BentoTone } from '@/app/admin/bento/Bento';
import { directoryName } from '@/app/admin/directoryLoanFilter';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { agoText, type CellKey, type Verdict } from '@/app/admin/scorecard/scorecardModel';
import type { StoredScorecard } from '@/app/admin/scorecard/scorecardStore';
import { formatMoney } from '@/app/admin/usersDirectory/directoryFormat';
import { inStage, type StageKey } from '@/app/admin/usersDirectory/directoryStages';
import { getEffectiveCreditLimit } from '@/lib/creditLeveling';
import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone } from '@/lib/loanDeadline';

// Admin → Users: what one person's row and the "Late right now" box show, worked out from what the page already
// loads (the directory row, the loans' due dates, the stored scorecard, the AI read). Pure: no I/O, no React.

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/* When their open loans are due. */

export interface PersonDue {
   /** The due date of the open loan that is due first. */
   date: string;
   /** Whole days until then: 0 = today, below 0 = late. A loan is late once its due day has ended. */
   days: number;
   openLoans: number;
   /** Still owed on the loans that are late (not on the others). */
   lateAmount: number;
}

/** Each borrower's open loans (real ones: the page leaves out test and refunded loans). Pure. */
export function dueByPerson(loans: readonly MoneyLoan[] | null | undefined, now: number): Map<string, PersonDue> {
   const out = new Map<string, PersonDue>();
   for (const loan of loans ?? []) {
      if (loan.repayment_status === 'Paid' || !loan.funded_at || !loan.due_date || Number.isNaN(Date.parse(loan.due_date))) continue;
      const left = Math.max(0, Number(loan.total_repayment_amount ?? 0) - Number(loan.repaid_amount ?? 0));
      if (left <= 0) continue;
      const days = getDaysUntilDueDay(loan.due_date, getLoanTimezone({ dueTimezone: loan.due_timezone }, DEFAULT_LOAN_TIMEZONE), now);
      const before = out.get(loan.borrower_user_id);
      const first = !before || days < before.days;
      out.set(loan.borrower_user_id, {
         date: first ? loan.due_date : before.date,
         days: first ? days : before.days,
         openLoans: (before?.openLoans ?? 0) + 1,
         lateAmount: (before?.lateAmount ?? 0) + (days < 0 ? left : 0)
      });
   }
   return out;
}

export type DueState = 'late' | 'today' | 'later' | 'none';

/** Where they are with their open loans. Without the loans' dates, the list's own overdue count decides. Pure. */
export function dueState(u: Pick<AdminDirectoryUser, 'activeLoanCount' | 'overdueLoanCount'>, due: PersonDue | undefined): DueState {
   if (u.activeLoanCount <= 0) return 'none';
   if (!due) return u.overdueLoanCount > 0 ? 'late' : 'later';
   return due.days < 0 ? 'late' : due.days === 0 ? 'today' : 'later';
}

/**
 * The person with the late count the rows go by, so nobody sits under Overdue while their row says "Due today".
 * Without the loans' dates the list's own count stays. Pure.
 */
export function withLateCount(u: AdminDirectoryUser, due: PersonDue | undefined): AdminDirectoryUser {
   if (!due || u.activeLoanCount <= 0) return u;
   const count = due.days < 0 ? Math.max(1, u.overdueLoanCount) : 0;
   return count === u.overdueLoanCount ? u : { ...u, overdueLoanCount: count };
}

export const lateText = (due: PersonDue | undefined): string => (due ? `${plural(-due.days, 'day')} late` : 'Late');

/* The "Late right now" box. */

export interface LateNow {
   /** The part that is late; null when the data cannot say (someone also has a loan that is not late yet). */
   total: number | null;
   people: Array<{ id: string; name: string; days: number | null }>;
}

/** Everyone late, most days late first; null when nobody is. A test loan has no due date here and is left out. Pure. */
export function lateNow(users: readonly AdminDirectoryUser[], dues: ReadonlyMap<string, PersonDue>): LateNow | null {
   const known = dues.size > 0;
   const late = users.filter((u) => dueState(u, dues.get(u.id)) === 'late' && (!known || dues.has(u.id)));
   if (!late.length) return null;
   const people = late
      .map((u) => ({ u, days: known ? -(dues.get(u.id)?.days ?? 0) : null }))
      .sort((a, b) => (b.days ?? 0) - (a.days ?? 0) || b.u.outstandingDue - a.u.outstandingDue)
      .map(({ u, days }) => ({ id: u.id, name: directoryName(u).trim().split(/\s+/)[0], days }));
   const exact = known || late.every((u) => u.overdueLoanCount === u.activeLoanCount);
   const total = late.reduce((sum, u) => sum + (known ? (dues.get(u.id)?.lateAmount ?? 0) : Number(u.outstandingDue) || 0), 0);
   return { total: exact ? total : null, people };
}

/** "Jomar, 4 days · Marites, 1 day and 3 more". Pure. */
export function lateNames(people: LateNow['people'], show = 3): string {
   const names = people.slice(0, show).map((p) => (p.days == null ? p.name : `${p.name}, ${plural(p.days, 'day')}`));
   const more = people.length - show;
   return `${names.join(' · ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/* One row. */

export interface RowCell {
   label: string;
   main: string;
   /** Said more quietly after it. */
   sub?: string;
   /** money = the big number; count = its first word is the number; late / today = a pill; state = icon and words; quiet = nothing yet. */
   kind?: 'money' | 'count' | 'late' | 'today' | 'state' | 'quiet';
   tone?: BentoTone;
}

/** The three columns between the name and the buttons. Stages with no loan show what is known there instead. */
export const ROW_COLUMNS: Record<StageKey, readonly [string, string, string]> = {
   owe: ['Owes', 'Due', 'Borrowed'],
   overdue: ['Owes', 'Due', 'Borrowed'],
   asked: ['Owes', 'Last loan activity', 'Borrowed'],
   can_borrow: ['Limit', 'Last loan', 'Borrowed'],
   signing_up: ['Joined', 'Step', 'Last seen'],
   rejected: ['Joined', 'Borrowed', 'Last seen'],
   lenders: ['Funded', 'Last loan', 'Joined'],
   everyone: ['Loans', 'Now', 'Joined']
};

const STATUS_TONE: Partial<Record<AdminStatus, BentoTone>> = {
   approved: 'good',
   verified: 'good',
   repaid: 'good',
   in_review: 'warn',
   watchlist: 'warn',
   declined: 'bad',
   duplicate: 'bad',
   banned: 'bad',
   overdue: 'bad'
};

/** The same status word every admin tab uses, with its icon tone. Pure. */
export const statusView = (user: AdminDirectoryUser): { label: string; tone: BentoTone } => {
   const status = deriveBorrowerStatus(user);
   return { label: ADMIN_STATUS_META[status].label, tone: STATUS_TONE[status] ?? 'plain' };
};

/** "Dec 28", or "Dec 28, 2025" in another year (a near January needs no year). `day` = a plain date, not a moment. */
export function shortDate(iso: string | null | undefined, now: number, day = false): string | null {
   const at = iso ? new Date(iso) : null;
   if (!at || Number.isNaN(at.getTime())) return null;
   const far = Math.abs(at.getTime() - now) > 300 * 86_400_000;
   return at.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(far ? { year: 'numeric' as const } : {}),
      ...(day ? { timeZone: 'UTC' } : {})
   });
}

function owesCell(u: AdminDirectoryUser): RowCell {
   const owed = Number(u.outstandingDue) || 0;
   return owed > 0 ? { label: 'Owes', main: formatMoney(owed), kind: 'money' } : { label: 'Owes', main: 'Nothing', kind: 'quiet' };
}

function dueCell(u: AdminDirectoryUser, due: PersonDue | undefined, now: number): RowCell {
   const state = dueState(u, due);
   const sub = u.activeLoanCount > 1 ? plural(u.activeLoanCount, 'loan') : undefined;
   if (state === 'none') return { label: 'Due', main: 'No open loan', kind: 'quiet' };
   if (state === 'late') return { label: 'Due', main: lateText(due), sub, kind: 'late', tone: 'bad' };
   if (state === 'today') return { label: 'Due', main: 'Due today', sub, kind: 'today', tone: 'warn' };
   const date = shortDate(due?.date, now, true);
   return date ? { label: 'Due', main: date, sub } : { label: 'Due', main: 'Not due yet', sub, kind: 'quiet' };
}

/**
 * Loans they really had: a request that is still open, or one that was sent back, is not borrowing. `closed` = old loans
 * we closed for them in the Mahjid program: stored like a sent-back loan, but they did borrow that money.
 */
function borrowedCell(u: AdminDirectoryUser, closed: number): RowCell {
   const times = u.activeLoanCount + u.paidLoanCount + closed;
   if (times <= 0) return { label: 'Borrowed', main: 'Not yet', kind: 'quiet' };
   // The total also counts open requests and refunded loans, so it only shows when there are none of those.
   const total = times === u.borrowedLoanCount ? Number(u.totalBorrowedAmount) || 0 : 0;
   return {
      label: 'Borrowed',
      main: times === 1 && u.activeLoanCount === 1 ? 'First loan' : plural(times, 'time'),
      kind: 'count',
      sub: total > 0 ? `${formatMoney(total)} in all` : undefined
   };
}

const dateCell = (label: string, iso: string | null, now: number, none: string): RowCell => {
   const main = shortDate(iso, now);
   return main ? { label, main } : { label, main: none, kind: 'quiet' };
};

const seenCell = (u: AdminDirectoryUser, now: number): RowCell => {
   const ago = agoText(u.lastSeenAt, now);
   return ago ? { label: 'Last seen', main: ago.replace(/^t/, 'T') } : { label: 'Last seen', main: 'Not known', kind: 'quiet' };
};

function stepCell(u: AdminDirectoryUser, now: number): RowCell {
   const { label, tone } = statusView(u);
   const call = deriveBorrowerStatus(u) === 'call_booked' ? shortDate(u.video_call_starts_at, now) : null;
   return { label: 'Step', main: label, sub: call ?? undefined, kind: 'state', tone };
}

const fundedCell = (u: AdminDirectoryUser): RowCell =>
   u.lentLoanCount > 0
      ? { label: 'Funded', main: plural(u.lentLoanCount, 'loan'), kind: 'count' }
      : { label: 'Funded', main: 'None yet', kind: 'quiet' };

/** Everyone is a mixed list, so each cell says in words what it is. */
function loansCell(u: AdminDirectoryUser, closed: number): RowCell {
   const label = 'Loans';
   if (Number(u.outstandingDue) > 0) return { ...owesCell(u), label, sub: 'owed' };
   if (u.paidLoanCount > 0) return { label, main: `${u.paidLoanCount} repaid`, kind: 'count' };
   if (closed > 0) return { label, main: `${closed} closed by us`, kind: 'count' };
   if (u.lentLoanCount > 0) return { label, main: `${u.lentLoanCount} funded`, kind: 'count' };
   return { label, main: 'None yet', kind: 'quiet' };
}

function nowCell(u: AdminDirectoryUser, due: PersonDue | undefined, now: number): RowCell {
   const label = 'Now';
   const state = dueState(u, due);
   const status = deriveBorrowerStatus(u);
   if (state === 'late') return { ...dueCell(u, due, now), label };
   if (status === 'banned' || status === 'watchlist') return { ...stepCell(u, now), label };
   if (state !== 'none') {
      const cell = dueCell(u, due, now);
      return { ...cell, label, main: cell.kind ? cell.main : `Due ${cell.main}` };
   }
   if (inStage(u, 'asked')) return { label, main: 'Asked for a loan', kind: 'state', tone: 'plain' };
   if (inStage(u, 'can_borrow')) return { label, main: 'Can borrow', kind: 'state', tone: 'good' };
   if (inStage(u, 'rejected')) return { label, main: 'Rejected', kind: 'state', tone: 'bad' };
   if (inStage(u, 'lenders')) return { label, main: 'Lender', kind: 'quiet' };
   return { ...stepCell(u, now), label };
}

/**
 * A person's three cells under a tab, in the order of ROW_COLUMNS. Never an empty zero. `closed` = how many of their old
 * loans the Mahjid program closed. Pure.
 */
export function rowCells(
   u: AdminDirectoryUser,
   stage: StageKey,
   due: PersonDue | undefined,
   now: number,
   closed = 0
): [RowCell, RowCell, RowCell] {
   const joined = dateCell('Joined', u.created_at, now, 'Not known');
   switch (stage) {
      case 'owe':
      case 'overdue':
         return [owesCell(u), dueCell(u, due, now), borrowedCell(u, closed)];
      case 'asked':
         return [owesCell(u), dateCell('Last loan activity', u.lastLoanAt, now, 'Not known'), borrowedCell(u, closed)];
      case 'can_borrow':
         return [
            { label: 'Limit', main: formatMoney(getEffectiveCreditLimit(u.cs, true)), kind: 'money' },
            dateCell('Last loan', u.lastLoanAt, now, 'None yet'),
            borrowedCell(u, closed)
         ];
      case 'signing_up':
         return [joined, stepCell(u, now), seenCell(u, now)];
      case 'rejected':
         return [joined, borrowedCell(u, closed), seenCell(u, now)];
      case 'lenders':
         return [fundedCell(u), dateCell('Last loan', u.lastLoanAt, now, 'None yet'), joined];
      case 'everyone':
         return [loansCell(u, closed), nowCell(u, due, now), joined];
   }
}

/** The line under the name when there is no AI "who" line: what the row does not already say. Pure. */
export function whoFallback(u: Pick<AdminDirectoryUser, 'user_role' | 'openRequestCount' | 'created_at'>, now: number): string {
   const joined = agoText(u.created_at, now);
   const line = [
      u.user_role === 'lender' ? 'lender' : u.user_role === 'unset' ? 'no role' : null,
      u.openRequestCount > 0 ? 'asked for a loan' : null,
      joined ? `joined ${joined}` : null
   ]
      .filter(Boolean)
      .join(', ');
   return line.charAt(0).toUpperCase() + line.slice(1);
}

/* The checks, inside Manage. */

/** Whether a person has checks at all: borrowers only. */
export const showsNumbers = (u: Pick<AdminDirectoryUser, 'user_role'>): boolean => u.user_role === 'borrower';

/**
 * True when the stored ambition rests on the AI read: there is an AI ambition and the stored number is exactly
 * that × 20 (no host tap made it). Kept simple on purpose. Pure.
 */
export function ambitionIsAi(row: StoredScorecard | undefined, ai: AiRead | undefined): boolean {
   return ai?.ambition != null && row?.ambition != null && row.ambition === ai.ambition * 20;
}

/** With none of these known, "go" only means nothing bad was found yet (scorecardModel nothingYet). */
const KNOWS_SOMETHING: CellKey[] = ['gambling', 'job', 'ambition', 'income_proof', 'adds_up', 'answers', 'call'];
/** The stored risk verdict; an empty account is never "go". */
export const riskVerdict = (row: StoredScorecard | undefined): 'go' | 'careful' | 'stop' | 'none' => {
   const verdict: Verdict | null | undefined = row?.verdict;
   if (verdict === 'go' && !KNOWS_SOMETHING.some((k) => typeof row?.[k] === 'number')) return 'none';
   return verdict ?? 'none';
};

export const VERDICT_VIEW: Record<'go' | 'careful' | 'stop' | 'none', { label: string; tone: BentoTone }> = {
   go: { label: 'Go', tone: 'good' },
   careful: { label: 'Careful', tone: 'warn' },
   stop: { label: 'Stop', tone: 'bad' },
   none: { label: 'Not checked yet', tone: 'plain' }
};

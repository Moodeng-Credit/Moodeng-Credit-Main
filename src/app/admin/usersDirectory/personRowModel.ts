import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { agoText, type CellKey, type Verdict } from '@/app/admin/scorecard/scorecardModel';
import type { StoredScorecard } from '@/app/admin/scorecard/scorecardStore';

// Admin → Users: what one person's row shows, worked out from what the list already loads (the directory row, the
// stored scorecard numbers, the AI read). Pure: no I/O, no React.

/** The row grid on xl screens; the header uses the same one so the columns line up down the page. */
export const ROW_GRID = 'xl:grid xl:grid-cols-[minmax(0,1.6fr)_12rem_13rem_minmax(8rem,1fr)_auto] xl:gap-x-5';

export const ROW_MUSTS: readonly CellKey[] = ['gambling', 'job', 'ambition'];
export const ROW_OTHERS: readonly CellKey[] = ['income_proof', 'adds_up', 'answers', 'call', 'identity', 'accounts', 'fraud', 'repays'];

/** The short names on a row (boxes, dots, tooltips). */
export const ROW_LABEL: Record<CellKey, string> = {
   gambling: 'Gambling',
   job: 'Job',
   ambition: 'Ambition',
   income_proof: 'Income proof',
   adds_up: 'Story adds up',
   answers: 'Answers',
   call: 'Call',
   identity: 'ID and face',
   accounts: 'Other accounts',
   fraud: 'Fraud signals',
   repays: 'Repays on time'
};

/** "Maria Test Santos" → "MS"; "testuser" → "TE"; nothing usable → "?". Pure. */
export function initials(name: string): string {
   const words = name
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);
   if (!words.length) return '?';
   if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
   return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
}

const dollars2 = (n: number) => `$${n.toFixed(2)}`;
const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export type MoneyPerson = Pick<
   AdminDirectoryUser,
   | 'user_role'
   | 'outstandingDue'
   | 'activeLoanCount'
   | 'overdueLoanCount'
   | 'paidLoanCount'
   | 'borrowedLoanCount'
   | 'totalBorrowedAmount'
   | 'lentLoanCount'
>;

export interface MoneyView {
   /** The bold first line: "Owes $44.00", "2 loans repaid", "No loans yet", "3 loans funded". */
   main: string;
   /** "· 1 overdue", drawn red; null when nothing is overdue. */
   overdue: string | null;
   /** The muted second line: "3 loans · $120 borrowed"; null when there is nothing to add. */
   sub: string | null;
   /** True for "No loans yet" (drawn muted). */
   quiet: boolean;
}

/** The row's money block. Lenders and people with no role: how many loans they funded. Pure. */
export function moneyView(u: MoneyPerson): MoneyView {
   if (u.user_role !== 'borrower' && u.borrowedLoanCount === 0) {
      return { main: `${plural(u.lentLoanCount, 'loan')} funded`, overdue: null, sub: null, quiet: u.lentLoanCount === 0 };
   }
   const sub =
      u.borrowedLoanCount > 0 ? `${plural(u.borrowedLoanCount, 'loan')} · ${dollars(Number(u.totalBorrowedAmount) || 0)} borrowed` : null;
   const overdue = u.overdueLoanCount > 0 ? `· ${u.overdueLoanCount} overdue` : null;
   const owed = Number(u.outstandingDue) || 0;
   if (u.activeLoanCount > 0 || owed > 0) return { main: `Owes ${dollars2(owed)}`, overdue, sub, quiet: false };
   if (u.borrowedLoanCount > 0) return { main: `${plural(u.paidLoanCount, 'loan')} repaid`, overdue, sub, quiet: false };
   return { main: 'No loans yet', overdue: null, sub: null, quiet: true };
}

/**
 * The muted line under the name when there is no AI "who" line: only what the money block beside it does not
 * already say (their role if not a borrower, "asked for a loan"), then when they joined. Pure.
 */
export function whoFallback(u: Pick<AdminDirectoryUser, 'user_role' | 'openRequestCount' | 'created_at'>, now: number): string {
   const joined = agoText(u.created_at, now);
   return [
      u.user_role === 'lender' ? 'lender' : u.user_role === 'unset' ? 'no role' : null,
      u.openRequestCount > 0 ? 'asked for a loan' : null,
      joined ? `joined ${joined}` : null
   ]
      .filter(Boolean)
      .join(' · ');
}

/** Whether a row shows the musts and dots at all: borrowers only. */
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
/** The avatar's tint comes from the stored verdict; an empty account is never green. */
export const avatarTone = (row: StoredScorecard | undefined): 'go' | 'careful' | 'stop' | 'none' => {
   const verdict: Verdict | null | undefined = row?.verdict;
   if (verdict === 'go' && !KNOWS_SOMETHING.some((k) => typeof row?.[k] === 'number')) return 'none';
   return verdict ?? 'none';
};

/** The coloured dots for the other eight numbers: only the ones that have a value, in card order. Pure. */
export function otherDots(row: StoredScorecard | undefined): Array<{ key: CellKey; value: number; title: string }> {
   if (!row) return [];
   return ROW_OTHERS.flatMap((k) => {
      const v = row[k];
      return typeof v === 'number' && Number.isFinite(v) ? [{ key: k, value: v, title: `${ROW_LABEL[k]} ${v}` }] : [];
   });
}

/** "7 of 11 seen" from a stored row (null = not worked out yet). Pure. */
export function seenWords(row: StoredScorecard | undefined): string | null {
   if (!row) return null;
   const n = [...ROW_MUSTS, ...ROW_OTHERS].filter((k) => typeof row[k] === 'number').length;
   return `${n} of ${ROW_MUSTS.length + ROW_OTHERS.length} seen`;
}

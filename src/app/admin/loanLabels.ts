import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import { recall, remember } from '@/app/admin/adminPageCache';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin: two labels on an open loan (20261225200000_loans_not_counted.sql), George 2026-12-25.
//  - Whose money it is, worked out by the database: BitRepo's, our own, or a lender's on the app.
//  - "Not counted": a mark the team sets by hand (Users → Manage). Such a loan is left out of "Late right now" (named
//    under the number with why), Home's late money, every overdue count, Call today, the follow-up lists and the daily
//    "Loans due" post (20261225210000_marked_loans_skipped.sql). Nothing changes for the borrower: the loan, what is
//    owed, its due date and its reminders stay as they are.
// Team only. Without the labels (the read failed) every loan counts and no label shows.

export type MoneyKind = 'bitrepo' | 'own' | 'lender';
export type NotCountedKind = 'separate' | 'written_down' | 'scam';

export interface LoanLabel {
   money: MoneyKind | null;
   notCounted: NotCountedKind | null;
}
export type LoanLabels = ReadonlyMap<string, LoanLabel>;
export const NO_LABELS: LoanLabels = new Map();

/** `title` says it in full, for the hover and for screen readers. */
export const MONEY_VIEW: Record<MoneyKind, { label: string; title: string }> = {
   bitrepo: { label: 'BitRepo', title: 'Lent from BitRepo’s money' },
   own: { label: 'Own money', title: 'Lent from our own money, not BitRepo’s' },
   lender: { label: 'Lender', title: 'Funded by a lender on the app' }
};
export const MONEY_KINDS = Object.keys(MONEY_VIEW) as MoneyKind[];

/** `words` = how it reads after a name ("Ana, written down"). */
export const NOT_COUNTED_VIEW: Record<NotCountedKind, { label: string; words: string; title: string }> = {
   separate: { label: 'Separate', words: 'separate', title: 'Kept apart from the other loans. Not in the overdue counts or call lists.' },
   written_down: {
      label: 'Written down',
      words: 'written down',
      title: 'We no longer expect this back. Not in the overdue counts or call lists.'
   },
   scam: { label: 'Scam', words: 'scam', title: 'We count this loan as a scam on us. Not in the overdue counts or call lists.' }
};
export const NOT_COUNTED_KINDS = Object.keys(NOT_COUNTED_VIEW) as NotCountedKind[];

const isMoney = (value: unknown): value is MoneyKind => typeof value === 'string' && value in MONEY_VIEW;
const isNotCounted = (value: unknown): value is NotCountedKind => typeof value === 'string' && value in NOT_COUNTED_VIEW;

/** The label of one loan; a loan read without its id has none. Pure. */
export const labelOf = (loan: Pick<MoneyLoan, 'id'>, labels: LoanLabels): LoanLabel | undefined =>
   loan.id ? labels.get(loan.id) : undefined;

/** Does this loan count in the overdue numbers? Everything does, unless the team marked it. Pure. */
export const countsLate = (loan: Pick<MoneyLoan, 'id'>, labels: LoanLabels): boolean => !labelOf(loan, labels)?.notCounted;

/** The rows of admin_loan_labels() as a map by loan. Anything unknown is dropped, never guessed. Pure. */
export function readLoanLabels(rows: unknown): LoanLabels {
   const out = new Map<string, LoanLabel>();
   for (const row of Array.isArray(rows) ? rows : []) {
      const r = row as { loan_id?: unknown; money?: unknown; not_counted?: unknown } | null;
      if (!r || typeof r.loan_id !== 'string') continue;
      out.set(r.loan_id, { money: isMoney(r.money) ? r.money : null, notCounted: isNotCounted(r.not_counted) ? r.not_counted : null });
   }
   return out;
}

/** Every open loan's labels. Throws when they can't be read: without the marks the late number would be too high. */
export async function loadLoanLabels(): Promise<LoanLabels> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_loan_labels' as never);
   if (error) throw new Error((error as { message: string }).message);
   return readLoanLabels(data);
}

/** For a list that must open either way: when the marks can't be read now, the last ones this tab read. Never throws. */
export const loanLabelsOrLast = (): Promise<LoanLabels> =>
   loadLoanLabels().then(
      (labels) => remember('loanLabels', labels),
      () => recall<LoanLabels>('loanLabels') ?? NO_LABELS
   );

/** Mark one loan as not counted, or (null) count it again. */
export async function setLoanNotCounted(loanId: string, kind: NotCountedKind | null): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc('admin_set_loan_not_counted' as never, { p_loan: loanId, p_kind: kind } as never);
   if (error) throw new Error((error as { message: string }).message);
}

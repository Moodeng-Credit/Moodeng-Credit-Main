import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';

// Admin → Users: the stage tabs (Owe now, Overdue, Asked for a loan, …) and each tab's "Smart order". Built only
// from what the list already loads per person (loan counts, money owed, loan_access_status, role, dates). The tabs
// are filters, not a partition: someone overdue is in Owe now and in Overdue. Pure: no I/O, no clock, no React.

export type StageKey = 'owe' | 'overdue' | 'asked' | 'can_borrow' | 'signing_up' | 'rejected' | 'lenders' | 'everyone';

export type StagePerson = Pick<
   AdminDirectoryUser,
   | 'id'
   | 'user_role'
   | 'activeLoanCount'
   | 'overdueLoanCount'
   | 'openRequestCount'
   | 'borrowedLoanCount'
   | 'loan_access_status'
   | 'outstandingDue'
   | 'lastLoanAt'
   | 'created_at'
>;

/** The tabs, in this order. `tone: 'danger'` = the count is drawn red. */
export const STAGES: ReadonlyArray<{ key: StageKey; label: string; tone?: 'danger' }> = [
   { key: 'owe', label: 'Owe now' },
   { key: 'overdue', label: 'Overdue', tone: 'danger' },
   { key: 'asked', label: 'Asked for a loan' },
   { key: 'can_borrow', label: 'Can borrow' },
   { key: 'signing_up', label: 'Signing up' },
   { key: 'rejected', label: 'Rejected' },
   { key: 'lenders', label: 'Lenders' },
   { key: 'everyone', label: 'Everyone' }
];

/** The tab the list opens on. */
export const DEFAULT_STAGE: StageKey = 'owe';

/** True when this person shows under this tab. Pure. */
export function inStage(u: StagePerson, stage: StageKey): boolean {
   switch (stage) {
      case 'owe':
         return u.activeLoanCount > 0;
      case 'overdue':
         return u.overdueLoanCount > 0;
      case 'asked':
         return u.openRequestCount > 0;
      case 'can_borrow':
         return u.loan_access_status === 'approved' && u.activeLoanCount === 0 && u.openRequestCount === 0;
      case 'signing_up':
         return (
            u.user_role === 'borrower' &&
            u.borrowedLoanCount === 0 &&
            (u.loan_access_status == null || u.loan_access_status === 'none' || u.loan_access_status === 'pending')
         );
      case 'rejected':
         return u.loan_access_status === 'rejected' && u.activeLoanCount === 0;
      case 'lenders':
         return u.user_role === 'lender';
      case 'everyone':
         return true;
   }
}

/** Every tab this person shows under (Everyone always last). Pure. */
export const stagesOf = (u: StagePerson): StageKey[] => STAGES.map((s) => s.key).filter((k) => inStage(u, k));

/** How many people each tab shows. Pure. */
export function stageCounts(users: readonly StagePerson[]): Record<StageKey, number> {
   const counts = Object.fromEntries(STAGES.map((s) => [s.key, 0])) as Record<StageKey, number>;
   for (const u of users) for (const k of stagesOf(u)) counts[k] += 1;
   return counts;
}

const time = (iso: string | null | undefined): number => {
   const t = iso ? Date.parse(iso) : NaN;
   return Number.isFinite(t) ? t : -Infinity;
};

/**
 * A tab's "Smart order": Owe now and Overdue = overdue people first, then the most owed; Asked for a loan = the
 * newest loan activity first; every other tab = newest joined first. People with no date go last; ties keep the
 * order they came in. Returns a new array. Pure.
 */
export function stageOrder<T extends StagePerson>(users: readonly T[], stage: StageKey): T[] {
   const indexed = users.map((u, i) => ({ u, i }));
   const byDateDesc = (pick: (u: T) => string | null | undefined) => (a: { u: T; i: number }, b: { u: T; i: number }) => {
      const [ta, tb] = [time(pick(a.u)), time(pick(b.u))];
      return ta === tb ? a.i - b.i : tb > ta ? 1 : -1;
   };
   if (stage === 'owe' || stage === 'overdue') {
      indexed.sort((a, b) => {
         const late = Number(b.u.overdueLoanCount > 0) - Number(a.u.overdueLoanCount > 0);
         if (late) return late;
         const owed = (Number(b.u.outstandingDue) || 0) - (Number(a.u.outstandingDue) || 0);
         return owed || a.i - b.i;
      });
   } else if (stage === 'asked') {
      indexed.sort(byDateDesc((u) => u.lastLoanAt));
   } else {
      indexed.sort(byDateDesc((u) => u.created_at));
   }
   return indexed.map((x) => x.u);
}

/** The words for a tab's Smart order, for the line under the tabs ("66 people · overdue first, then most owed"). */
export function stageOrderText(stage: StageKey): string {
   if (stage === 'owe' || stage === 'overdue') return 'overdue first, then most owed';
   if (stage === 'asked') return 'newest request first';
   return 'newest joined first';
}

/** "1 person" / "66 people". */
export const peopleText = (n: number): string => `${n} ${n === 1 ? 'person' : 'people'}`;

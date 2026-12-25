import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { bandHref, type BookRow, whenWords } from '@/app/admin/collect/lateBook';
import type { LateCounts } from '@/app/admin/collect/useLateCounts';
import { usd } from '@/app/admin/creditLineUi';
import { directoryName } from '@/app/admin/directoryLoanFilter';
import type { HomeWorkGroup, HomeWorkItem } from '@/app/admin/home/homeWorkModel';

type Named = Pick<AdminDirectoryUser, 'id' | 'username' | 'display_name' | 'facebook_name'>;

/**
 * The late people as lines of Home's list, each person once, the longest late first (the order of `rows`). Someone whose
 * name is not loaded yet is left out here, never out of the count. Pure.
 */
export function lateItems(rows: readonly BookRow[], users: readonly Named[]): HomeWorkItem[] {
   const byId = new Map(users.map((user) => [user.id, user]));
   const seen = new Set<string>();
   return rows.flatMap((row) => {
      const user = byId.get(row.userId);
      if (!user || seen.has(row.userId)) return [];
      seen.add(row.userId);
      const loans = rows.filter((other) => other.userId === row.userId);
      const dollars = loans.reduce((sum, loan) => sum + loan.dueDollars, 0);
      return [
         {
            id: row.userId,
            title: directoryName(user),
            detail: `${usd(dollars)}, ${whenWords(row.daysLate)}${loans.length > 1 ? `, ${loans.length} loans` : ''}`,
            userId: row.userId,
            href: bandHref(row.band)
         }
      ];
   });
}

/**
 * The late people as one group of Home's list. It is there from the start, also while the number is on its way or could
 * not be read: only then can Home not say "Nothing needs you right now." about people it does not know of yet. Pure.
 */
export function lateGroup({ late, state, reload }: LateCounts, users: readonly Named[]): HomeWorkGroup {
   const people = late?.latePeople ?? 0;
   return {
      key: 'late',
      title: 'People late on a loan',
      short: people === 1 ? 'Person late' : 'People late',
      items: lateItems(late?.lateRows ?? [], users),
      total: people,
      seeAllHref: bandHref('late'),
      state,
      tone: 'now',
      retry: reload
   };
}

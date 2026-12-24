import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { bandHref, type BookRow, whenWords } from '@/app/admin/collect/lateBook';
import { usd } from '@/app/admin/creditLineUi';
import { directoryName } from '@/app/admin/directoryLoanFilter';
import type { HomeWorkItem } from '@/app/admin/home/homeWorkModel';

/**
 * The late people as lines of Home's list, each person once, the longest late first (the order of `rows`). Someone whose
 * name is not loaded yet is left out here, never out of the count. Pure.
 */
export function lateItems(
   rows: readonly BookRow[],
   users: ReadonlyArray<Pick<AdminDirectoryUser, 'id' | 'username' | 'display_name' | 'facebook_name'>>
): HomeWorkItem[] {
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

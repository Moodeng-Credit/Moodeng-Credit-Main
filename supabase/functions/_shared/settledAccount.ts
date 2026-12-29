// Accounts with nothing left to decide or ask about at sign-up: turned down, blocked for good, or already approved to
// borrow. A pre-screening can still be undecided then (the team can approve the loan itself), so everything automatic
// that works through undecided pre-screenings looks here too. Before this, someone approved to borrow was asked the same
// sign-up questions again ten minutes later (2026-12-25).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

/** Which of these accounts are settled. A failed read = none. */
export const settledUsers = async (svc: SupabaseClient, ids: string[]): Promise<Set<string>> => {
   if (!ids.length) return new Set();
   const { data } = await svc.from('users').select('id, loan_access_status, blocked_for_good_at').in('id', ids);
   return new Set(
      ((data ?? []) as Array<{ id: string; loan_access_status: string | null; blocked_for_good_at: string | null }>)
         .filter((u) => u.loan_access_status === 'rejected' || u.loan_access_status === 'approved' || u.blocked_for_good_at)
         .map((u) => u.id)
   );
};

/** The same for one account. No account = not settled. */
export const isSettled = async (svc: SupabaseClient, userId: string | null | undefined): Promise<boolean> =>
   !!userId && (await settledUsers(svc, [userId])).has(userId);

/** Without the people whose account is settled. Rows with no account stay. */
export async function notSettled<T extends { user_id: string | null }>(svc: SupabaseClient, rows: T[]): Promise<T[]> {
   const settled = await settledUsers(svc, [...new Set(rows.flatMap((r) => r.user_id ?? []))]);
   return rows.filter((r) => !r.user_id || !settled.has(r.user_id));
}

import { shareInFlight } from '@/app/admin/sharedLoads';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Empty second accounts (public.admin_empty_twins): the same person has an account with something in it. The admin
// search, the Users list and the user picker show only that one. Nothing is deleted: the empty account's page still
// opens by its link, and its email or username finds the person on their real account. Team only.

export type EmptyTwin = { empty_id: string; main_id: string; main_username: string | null; main_email: string | null };

/** A failed read hides nobody: two accounts on the list are confusing, a missing person is worse. */
export const loadEmptyTwins = (): Promise<EmptyTwin[]> =>
   shareInFlight('empty_twins', async () => {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('admin_empty_twins' as never);
         return error || !Array.isArray(data) ? [] : (data as EmptyTwin[]);
      } catch {
         return [];
      }
   });

type Person = {
   id: string;
   username?: string | null;
   email?: string | null;
   display_name?: string | null;
   facebook_name?: string | null;
   wallet_address?: string | null;
};

/** What the hidden accounts were called, kept on the real one so a search for them still lands there. */
export type WithHidden<T> = T & { hiddenAccounts?: Array<{ username: string | null; find: string[] }> };

/**
 * The list without the empty second accounts. One stays when its real account is not on this list (the person would
 * be gone) or when it is `keepId` (a link opened exactly that account). Pure.
 */
export function hideEmptyTwins<T extends Person>(people: T[], twins: EmptyTwin[], keepId?: string | null): Array<WithHidden<T>> {
   if (!twins.length) return people;
   const onList = new Set(people.map((p) => p.id));
   const mainOf = new Map(twins.filter((t) => onList.has(t.main_id) && t.empty_id !== keepId).map((t) => [t.empty_id, t.main_id]));
   const hidden = new Map<string, Array<{ username: string | null; find: string[] }>>();
   for (const p of people) {
      const main = mainOf.get(p.id);
      if (!main) continue;
      const find = [p.username, p.email, p.display_name, p.facebook_name, p.wallet_address, p.id].filter((x): x is string => Boolean(x));
      hidden.set(main, [...(hidden.get(main) ?? []), { username: p.username ?? null, find }]);
   }
   return people.filter((p) => !mainOf.has(p.id)).map((p) => (hidden.has(p.id) ? { ...p, hiddenAccounts: hidden.get(p.id) } : p));
}

/** Picker rows: an empty second account becomes the real one, shown once. Pure. */
export function swapEmptyTwins<T extends { id: string; username: string | null; email: string | null }>(
   rows: T[],
   twins: EmptyTwin[]
): T[] {
   const byEmpty = new Map(twins.map((t) => [t.empty_id, t]));
   const seen = new Set<string>();
   return rows
      .map((r) => {
         const t = byEmpty.get(r.id);
         return t ? { ...r, id: t.main_id, username: t.main_username, email: t.main_email } : r;
      })
      .filter((r) => !seen.has(r.id) && Boolean(seen.add(r.id)));
}

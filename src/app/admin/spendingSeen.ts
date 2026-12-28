import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "No call until we have seen a month of the account they spend from" (George, 2026-12-28). The rule itself is in the
// database (public.spending_states → app_private.spending_state), and nothing comes back while its switch is off. Here it is
// only said beside a yes: a person may still say yes.

/** Person → what is missing, in plain words. Somebody who is not in it is fine. */
export type NotSeen = ReadonlyMap<string, string>;
export const ALL_SEEN: NotSeen = new Map();

const AT_ONCE = 100;
type Row = { user_id: string; state: string; words: string | null };

/** "Account they spend from not seen: …" Pure. */
export const notSeenLine = (row: Pick<Row, 'state' | 'words'>): string | null =>
   row.state === 'seen'
      ? null
      : row.state === 'checking'
        ? `Account they spend from: still checking${row.words ? ` (${row.words})` : ''}`
        : `Account they spend from not seen${row.words ? `: ${row.words}` : ''}`;

/** Quiet on failure: the buttons then look as they did before this rule, the automatic yes still waits. */
export async function loadNotSeen(userIds: readonly string[]): Promise<NotSeen> {
   const ids = [...new Set(userIds)];
   const parts = Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, i) => ids.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
   const got = await Promise.all(
      parts.map(async (p_users) => {
         try {
            const { data } = await getSupabaseBrowserClient().rpc('spending_states' as never, { p_users } as never);
            return Array.isArray(data) ? (data as Row[]) : [];
         } catch {
            return [];
         }
      })
   );
   return new Map(
      got.flat().flatMap((row) => {
         const line = notSeenLine(row);
         return line ? [[row.user_id, line] as const] : [];
      })
   );
}

export function useNotSeen(userIds: string[]): NotSeen {
   const [open, setOpen] = useState<NotSeen>(ALL_SEEN);
   const key = [...new Set(userIds)].sort().join(',');
   useEffect(() => {
      if (!key) return;
      let cancelled = false;
      void loadNotSeen(key.split(',')).then((next) => {
         if (!cancelled) setOpen(next);
      });
      return () => {
         cancelled = true;
      };
   }, [key]);
   return open;
}

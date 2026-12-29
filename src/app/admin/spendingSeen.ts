import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "No call until we have seen a month of the account they spend from" (George, 2026-12-28). The rule itself is in the
// database (public.spending_states → app_private.spending_state), and nothing comes back while its switch is off. Here it is
// said beside a yes, and since 2026-12-29 the yes for a call or a loan is locked without it (the server refuses it too): only
// the people in telegram_bot_settings.spending_exception_by can go on (public.may_skip_spending).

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

/** Why "Approve for call" cannot be pressed. */
export const CALL_LOCKED = 'No yes for a call until it is here. Only George can make an exception.';
/** The same for "Approve for loan" (the server refuses it: _shared/spendingRule.ts loanLock). */
export const LOAN_LOCKED = 'No yes for a loan until it is here. Only George can make an exception.';
/** Both buttons on one page. */
export const YES_LOCKED = 'No yes for a call or a loan until it is here. Only George can make an exception.';
/** What decide_pre_screening answers when it refuses for this. Pure. */
export const isSpendingLocked = (error: { message?: string; hint?: string | null } | null | undefined): boolean =>
   error?.hint === 'spending_locked' || /spending account not seen/i.test(error?.message ?? '');

/** May this admin say yes without it? A look that fails = no: the database decides anyway. */
export async function maySkipSpending(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('may_skip_spending' as never);
      return !error && data === true;
   } catch {
      return false;
   }
}

/** Asked once, and only when somebody on the page is locked. */
export function useMaySkipSpending(needed: boolean): boolean {
   const [may, setMay] = useState(false);
   useEffect(() => {
      if (!needed) return;
      let cancelled = false;
      void maySkipSpending().then((yes) => {
         if (!cancelled) setMay(yes);
      });
      return () => {
         cancelled = true;
      };
   }, [needed]);
   return may;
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

// "No call until we have seen a month of the account they spend from" (George, 2026-12-28): the one rule, read from the
// database (app_private.spending_state, switch spending_first), and the words for the team. What we saw is worked out in
// spendingAccount.ts. Its own small file, so telegram-webhook does not carry the whole paper reader for one question.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type SpendingState = { state: 'seen' | 'missing' | 'checking'; words: string };
/**
 * What the one rule in the database says (public.spending_states). null = the rule is off, or nothing to say about them.
 * A look that fails is "checking": an automatic yes then waits, a person can still go on.
 */
export const spendingState = async (svc: Pick<SupabaseClient, 'rpc'>, userId: string | null): Promise<SpendingState | null> => {
   if (!userId) return null;
   try {
      const { data, error } = await svc.rpc('spending_states', { p_users: [userId] });
      if (error) throw new Error(error.message);
      const row = ((data ?? []) as Array<{ state?: string; words?: string | null }>)[0];
      if (!row) return null;
      return { state: row.state === 'seen' || row.state === 'missing' ? row.state : 'checking', words: row.words ?? '' };
   } catch (err) {
      console.warn('spending account: rule not read', err instanceof Error ? err.message : String(err));
      return { state: 'checking', words: 'we could not check which account they spend from' };
   }
};
/** The line under a Telegram card when an automatic yes waits for this. Pure. */
export const noCallYetLine = (s: SpendingState): string =>
   s.state === 'checking'
      ? '⏸ No call yet: their money history is still being read.'
      : `⏸ No call yet, the answers are good: ${s.words}. Ask for the last 30 days of the account they spend from (like GCash).`;

/** ✅ on a card while this is open: it says what is missing and asks once more. A person may still say yes. Pure. */
export const callAnywayRows = (id: string): Array<Array<{ text: string; callback_data: string }>> => [
   [
      { text: '📞 Approve for call anyway', callback_data: `ps:call:${id}` },
      { text: '↩️ Back', callback_data: `ps:back:${id}` }
   ]
];
/** Telegram cuts a button's answer at 200 characters. Pure. */
export const callAnywayAsk = (s: SpendingState): string =>
   (s.state === 'checking' ? 'Their money history is still being read. Approve for a call anyway?' : `Not seen yet: ${s.words}. Approve for a call anyway?`).slice(0, 200);

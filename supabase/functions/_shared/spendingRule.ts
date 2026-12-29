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

/** ✅ on a card while this is open: no yes (George, 2026-12-29). Telegram cuts a button's answer at 200 characters. Pure. */
export const callLockedLine = (s: SpendingState): string => {
   const end = ' Only George can make an exception, on their page in Admin.';
   const why = s.state === 'checking' ? 'No call yet: their money history is still being read. Try again in 15 minutes.' : `No call yet: ${s.words}.`;
   return `${why.length + end.length > 200 ? `${why.slice(0, 199 - end.length)}…` : why}${end}`;
};

/** May this admin say yes without it? The user ids in telegram_bot_settings.spending_exception_by. A look that fails = no. */
export const maySkipSpending = async (svc: Pick<SupabaseClient, 'from'>, adminId: string | null | undefined): Promise<boolean> => {
   if (!adminId) return false;
   try {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'spending_exception_by').maybeSingle();
      const ids = String((data as { value?: string | null } | null)?.value ?? '').toLowerCase().replace(/\s/g, '').split(',');
      return ids.includes(adminId.toLowerCase());
   } catch {
      return false;
   }
};

/** Why nobody can be let in to borrow yet. Pure. */
export const loanLockedLine = (s: SpendingState): string =>
   `${s.state === 'checking' ? 'Not approved for a loan yet: their money history is still being read. Try again in 15 minutes.' : `Not approved for a loan yet: ${s.words}.`} Only George can make an exception, on their page in Admin.`;

/**
 * No yes for a loan before we have seen the account they spend from (George, 2026-12-29), the same rule as the yes for a
 * call. null = go on: it was seen, the rule is off, they can borrow already, or they are not in the Philippines (their own
 * papers). `skip` = somebody who may make the exception said yes.
 */
export const loanLock = async (svc: Pick<SupabaseClient, 'rpc' | 'from'>, userId: string | null | undefined, skip = false): Promise<string | null> => {
   if (skip || !userId) return null;
   const s = await spendingState(svc, userId);
   if (!s || s.state === 'seen') return null;
   const { data } = await svc.from('users').select('market, loan_access_status').eq('id', userId).maybeSingle();
   const u = data as { market?: string | null; loan_access_status?: string | null } | null;
   if (u && ((u.market ?? 'PH') !== 'PH' || u.loan_access_status === 'approved')) return null;
   return loanLockedLine(s);
};

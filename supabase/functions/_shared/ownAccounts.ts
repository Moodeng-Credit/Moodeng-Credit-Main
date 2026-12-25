import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// A paper on two accounts is a fraud sign, unless both accounts are the same person (2026-12-25): a borrower made a second
// account by mistake, sent her bank statement there, then on her real one, and every check called it somebody else's paper.
//
// public.own_other_accounts (migration 20261226020000) says which accounts are the borrower's OWN: proven by the same verified
// Messenger, the same verified WhatsApp or phone, or the same person in the ID check. The same internet or phone is no proof
// (a family shares those). An account that was rejected, blocked, or ever asked for a loan is never "own" here: the same
// paper used to borrow twice stays a fraud sign.

/** The flag for such a paper: only for reading, it decides nothing. */
export const OWN_ACCOUNT_FLAG = 'sent_on_own_account';
export const ownAccountFlag = () => ({
   code: OWN_ACCOUNT_FLAG,
   severity: 'info' as const,
   detail: 'Also sent on their own second account (proven the same person, never borrowed there). Not a fraud sign.'
});

/** Those of `others` that are not the borrower's own. No answer from the database = all of them, so a warning is never lost. */
export const notTheirOwn = async (svc: unknown, userId: string, others: readonly string[]): Promise<Set<string>> => {
   const all = new Set(others.filter((id) => id && id !== userId));
   if (!all.size) return all;
   try {
      const { data, error } = await (svc as Pick<SupabaseClient, 'rpc'>).rpc('own_other_accounts', { p_user: userId, p_others: [...all] });
      if (error) throw new Error(error.message);
      for (const id of Array.isArray(data) ? data : []) all.delete(id);
   } catch (err) {
      console.warn('own accounts: not known, every other account counts', err instanceof Error ? err.message : String(err));
   }
   return all;
};

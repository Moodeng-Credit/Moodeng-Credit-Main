// Gambling in a proof of income → rejected automatically (Emma + George, 2026-12-13: "Reject automatically.
// Don't get fooled by her profession."). Until now the 🎰 flag (incomeDocs.gamblingFlag) only stopped the
// automatic approval and waited for the team; in the 45 days before this the team had rejected every one of the
// 5 people it found, whatever the line count.
//
//   Not approved yet, no funded loan → the real reject (rejectUser: message, call cancelled, cards stamped,
//                                      Discord line), reason 'gambling'. They are told the application is closed,
//                                      not why. /reopen undoes it.
//   Approved, or has a funded loan   → never automatic: a ⚠️ line on the team's card, the team decides
//                                      (the same skip autoBlockLinked makes; rejectUser refuses an approved
//                                      account anyway).
//   Already rejected / blocked       → nothing (the card says so already).
//   Let back in by the team          → never automatic again (/reopen or ✅ Approve after all stamp
//                                      linked_account_alerts.team_cleared_at, as for call strikes and linked
//                                      accounts): otherwise the same file would reject them again at once.
//
// Setting income_doc_gambling_reject: reject (default) | observe (say what it would do) | off.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { REJECT_LABEL } from './callStrikes.ts';
import { rejectUser } from './loanAccess.ts';

export const GAMBLING_REJECT_KEY = 'income_doc_gambling_reject';
/** income_documents.decided_by for a send declined by this rule. */
export const GAMBLING_DECIDED_BY = 'auto (gambling)';

export type GamblingRejectMode = 'reject' | 'observe' | 'off';
/** The setting's value: anything but observe / off is reject (the default). Pure. */
export const gamblingRejectMode = (value: string | null | undefined): GamblingRejectMode => {
   const v = (value ?? '').trim().toLowerCase();
   return v === 'observe' || v === 'off' ? v : 'reject';
};

export type GamblingRejectUser = {
   username?: string | null;
   loan_access_status?: string | null;
   account_status?: string | null;
   loan_requests_blocked?: boolean | null;
   blocked_for_good_at?: string | null;
};
export type GamblingRejectPlan = 'none' | 'keep' | 'observe' | 'reject';
/**
 * What to do with someone whose proof of income has gambling lines. Pure.
 * none: switched off, or they are rejected / blocked already. keep: approved or has a funded loan, the team decides.
 */
export const gamblingRejectPlan = (
   mode: GamblingRejectMode,
   user: GamblingRejectUser | null | undefined,
   fundedLoans: number,
   reopened = false
): GamblingRejectPlan => {
   if (mode === 'off' || !user) return 'none';
   if (user.loan_access_status === 'rejected' || (user.account_status ?? 'active') !== 'active' || user.loan_requests_blocked === true || user.blocked_for_good_at) return 'none';
   if (user.loan_access_status === 'approved' || fundedLoans > 0 || reopened) return 'keep';
   return mode === 'observe' ? 'observe' : 'reject';
};

export type GamblingRejectResult = { done: 'rejected' | 'observed' | 'kept'; line: string };
/** The team's line for each outcome. Pure. */
export const gamblingRejectLine = (
   done: GamblingRejectResult['done'],
   user: GamblingRejectUser | null | undefined,
   userId: string,
   fundedLoans = 0,
   reopened = false
): string => {
   const handle = user?.username ? `@${user.username}` : userId;
   if (done === 'rejected') return `🤖 Rejected automatically: gambling in their proof of income. They were told their application is closed (not why).\nWrong? /reopen ${handle}`;
   if (done === 'observed') return '👀 Gambling in their proof of income: would be rejected automatically (observe only, nothing done).';
   return `⚠️ Gambling in their proof of income, but they ${fundedLoans > 0 ? 'have a funded loan' : user?.loan_access_status === 'approved' ? 'are already approved' : reopened ? 'were let back in by the team' : 'are already approved'}: NOT rejected automatically. You decide.`;
};

/**
 * Runs the rule for one borrower. Null when nothing was done and there is nothing to say. Never throws: a
 * failed reject leaves the send waiting for the team, as before.
 */
export const rejectForGambling = async (svc: SupabaseClient, userId: string, user: GamblingRejectUser | null | undefined): Promise<GamblingRejectResult | null> => {
   try {
      const [{ data: setting }, { data: mark, error: markError }, { count, error: loansError }] = await Promise.all([
         svc.from('telegram_bot_settings').select('value').eq('key', GAMBLING_REJECT_KEY).maybeSingle(),
         svc.from('linked_account_alerts').select('team_cleared_at').eq('user_id', userId).maybeSingle(),
         svc.from('loans').select('id', { count: 'exact', head: true }).eq('borrower_user_id', userId).not('funded_at', 'is', null)
      ]);
      // Loans or the reopen mark unread: don't guess that there are none.
      if (loansError) throw new Error(loansError.message);
      if (markError) throw new Error(markError.message);
      const funded = count ?? 0;
      const reopened = !!(mark as { team_cleared_at?: string | null } | null)?.team_cleared_at;
      const plan = gamblingRejectPlan(gamblingRejectMode((setting as { value?: string | null } | null)?.value), user, funded, reopened);
      if (plan === 'none') return null;
      if (plan === 'keep') return { done: 'kept', line: gamblingRejectLine('kept', user, userId, funded, reopened) };
      if (plan === 'observe') return { done: 'observed', line: gamblingRejectLine('observed', user, userId) };
      const result = await rejectUser(svc, userId, REJECT_LABEL.gambling, { strikeReason: 'gambling' });
      if (!result.ok) {
         console.log('income doc gambling: auto reject skipped for', userId, result.summary);
         return null;
      }
      return { done: 'rejected', line: gamblingRejectLine('rejected', user, userId) };
   } catch (err) {
      console.error('income doc gambling: auto reject failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
};

// Gambling in a borrower's history → turned down automatically.
//   2026-12-13, Emma + George: "Reject automatically. Don't get fooled by her profession." (proof of income, new people)
//   2026-12-13 later, George: "do it for all future ones, if someone wants a new loan or new users": pre-screening
//   histories too (preScreeningAsk.gamblingNotFit), and people we already approved or lent to.
//
//   Not approved yet, no funded loan → the real reject (rejectUser: message, call cancelled, cards stamped,
//                                      Discord line), reason 'gambling'. They are told the application is closed,
//                                      not why. /reopen undoes it.
//   Approved, or has a funded loan   → no new loans (loanAccess.stopNewLoans): loan access goes to rejected, so a
//                                      new request is refused. Their open loan is not touched; they are told it
//                                      stays the same and to repay it. /reopen then /approve undoes it.
//   Already rejected / blocked       → nothing (the card says so already).
//   Let back in by the team          → never automatic again (/reopen or ✅ Approve after all stamp
//                                      linked_account_alerts.team_cleared_at, as for call strikes and linked
//                                      accounts): otherwise the same file would reject them again at once.
//
// Where it runs: a proof of income (incomeDocs.ts), a pre-screening history (preScreeningAsk.gamblingNotFit) and the
// 30-day money history asked before a loan request (statementCard.statementGamblingNames).
// Only a find made now counts: nobody already in is looked at again by this rule.
// Setting income_doc_gambling_reject (both places): reject (default) | observe (say what it would do) | off.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { REJECT_LABEL } from './callStrikes.ts';
import { rejectUser, stopNewLoans } from './loanAccess.ts';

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
export type GamblingRejectPlan = 'none' | 'keep' | 'observe' | 'reject' | 'stop';
/**
 * What to do with someone whose history has gambling lines. Pure.
 * none: switched off, or they are rejected / blocked already. keep: the team let them back in, the team decides.
 * reject: a new person. stop: approved or has a funded loan, so no new loans (their open loan is not touched).
 */
export const gamblingRejectPlan = (
   mode: GamblingRejectMode,
   user: GamblingRejectUser | null | undefined,
   fundedLoans: number,
   reopened = false
): GamblingRejectPlan => {
   if (mode === 'off' || !user) return 'none';
   if (
      user.loan_access_status === 'rejected' ||
      (user.account_status ?? 'active') !== 'active' ||
      user.loan_requests_blocked === true ||
      user.blocked_for_good_at
   )
      return 'none';
   if (reopened) return 'keep';
   if (mode === 'observe') return 'observe';
   return user.loan_access_status === 'approved' || fundedLoans > 0 ? 'stop' : 'reject';
};

/** Where the lines were found, for the team's line. */
export type GamblingWhere = 'proof of income' | 'pre-screening history' | 'money history';
export type GamblingRejectResult = { done: 'rejected' | 'stopped' | 'observed' | 'kept'; line: string };
/** Did this result turn them down (a new person rejected, or a borrower stopped from new loans)? Pure. */
export const closedForGambling = (r: GamblingRejectResult | null | undefined): boolean => r?.done === 'rejected' || r?.done === 'stopped';
/** The team's line for each outcome. Pure. */
export const gamblingRejectLine = (
   done: GamblingRejectResult['done'],
   user: GamblingRejectUser | null | undefined,
   userId: string,
   fundedLoans = 0,
   where: GamblingWhere = 'proof of income',
   owing = false
): string => {
   const handle = user?.username ? `@${user.username}` : userId;
   if (done === 'rejected')
      return `🤖 Rejected automatically: gambling in their ${where}. They were told their application is closed (not why).\nWrong? /reopen ${handle}`;
   if (done === 'stopped')
      return `🤖 No new loans, automatically: gambling in their ${where}, and they ${fundedLoans > 0 ? 'already have a funded loan' : 'were already approved'}. They were told we can't offer a new loan (not why)${owing ? ', and to repay the loan they have' : ''}. Their open loan is not touched.\nWrong? /reopen ${handle} then /approve ${handle}`;
   if (done === 'observed') return `👀 Gambling in their ${where}: would be turned down automatically (observe only, nothing done).`;
   return `⚠️ Gambling in their ${where}, but they were let back in by the team: NOT turned down automatically. You decide.`;
};

/** The setting (reject unless it says observe or off). Unread → reject is NOT assumed: throws. */
export const loadGamblingRejectMode = async (svc: SupabaseClient): Promise<GamblingRejectMode> => {
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', GAMBLING_REJECT_KEY).maybeSingle();
   if (error) throw new Error(error.message);
   return gamblingRejectMode((data as { value?: string | null } | null)?.value);
};

/**
 * Runs the rule for one borrower. Null when nothing was done and there is nothing to say. Never throws: a
 * failed reject leaves the send waiting for the team, as before.
 */
export const rejectForGambling = async (
   svc: SupabaseClient,
   userId: string,
   user: GamblingRejectUser | null | undefined,
   where: GamblingWhere = 'proof of income'
): Promise<GamblingRejectResult | null> => {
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
      if (plan === 'keep') return { done: 'kept', line: gamblingRejectLine('kept', user, userId, funded, where) };
      if (plan === 'observe') return { done: 'observed', line: gamblingRejectLine('observed', user, userId, funded, where) };
      if (plan === 'stop') {
         const stopped = await stopNewLoans(svc, userId, REJECT_LABEL.gambling, 'gambling');
         if (!stopped.ok) {
            console.log('gambling: stop new loans skipped for', userId, stopped.summary);
            return null;
         }
         return { done: 'stopped', line: gamblingRejectLine('stopped', user, userId, funded, where, stopped.owing) };
      }
      const result = await rejectUser(svc, userId, REJECT_LABEL.gambling, { strikeReason: 'gambling' });
      if (!result.ok) {
         console.log('income doc gambling: auto reject skipped for', userId, result.summary);
         return null;
      }
      return { done: 'rejected', line: gamblingRejectLine('rejected', user, userId, funded, where) };
   } catch (err) {
      console.error('income doc gambling: auto reject failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
};

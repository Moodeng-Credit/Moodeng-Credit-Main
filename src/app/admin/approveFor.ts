import { runMoves, type SortResult } from '@/app/admin/applicantSorting';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { loadNotSeen, maySkipSpending } from '@/app/admin/spendingSeen';
import { rejectReasonText } from '@/app/admin/user/personFacts';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Two different yeses, never one word for both: "Approve for call" = the good fit of the pre-screening (told to book
// their call, cannot borrow yet), "Approve for loan" = loan access (told now that they can borrow). This file is the call
// side for one person: may it be given now, and give it, by the same decision as New applicants → Sort.

export type CallScreen = {
   id: string;
   team_decision: 'good' | 'not_fit' | null;
   team_decided_at: string | null;
};
export type CallUser = {
   loan_access_status: string | null;
   loan_access_reject_reason?: string | null;
   video_call_booking_uid: string | null;
   video_call_starts_at: string | null;
   video_call_outcome: string | null;
   market?: string | null;
};
/** ask = the button; said = no button,
 * and why; none = nothing to say (their call is done). `called` = the call was, or its time passed and nobody marked it, so
 * a loan is not "without a call". On all three: `notSeen` = we have not seen the account they spend from, `locked` = and
 * this admin cannot say yes without it, for a call or for a loan. */
export type CallStep = (
   { kind: 'ask'; screenId: string } | { kind: 'said'; text: string; called?: boolean } | { kind: 'none' }
) & { notSeen?: string; locked?: true };
export const hadCall = (step: CallStep | null) => step?.kind === 'none' || (step?.kind === 'said' && step.called === true);

const bkk = (iso: string, more: Intl.DateTimeFormatOptions = {}) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', ...more });

/** Pure. `screen` = their newest finished pre-screening. */
export const callStepOf = (screen: CallScreen | null, user: CallUser, now = Date.now()): CallStep => {
   // A rejected account cannot book a call: only a loan approval opens it again.
   if (user.loan_access_status === 'rejected') {
      // The reason first: "Rejected" alone sent the team looking for it (Cheilo, 2026-12-27).
      const why = rejectReasonText(user.loan_access_reject_reason);
      return {
         kind: 'said',
         text: why ? `Reason: ${why}. They cannot book a call.` : 'Rejected, so they cannot book a call.',
         called: user.video_call_outcome === 'attended'
      };
   }
   if (user.video_call_outcome === 'attended') return { kind: 'none' };
   if (user.video_call_booking_uid && !user.video_call_outcome) {
      const at = user.video_call_starts_at;
      if (!at) return { kind: 'said', text: 'Call booked' };
      const when = `${bkk(at, { hour: '2-digit', minute: '2-digit' })} Bangkok`;
      return Date.parse(at) <= now
         ? { kind: 'said', text: `Call time was ${when}. Nobody marked if they came.`, called: true }
         : { kind: 'said', text: `Call booked: ${when}` };
   }
   if (!screen)
      return {
         kind: 'said',
         text:
            user.video_call_outcome === 'no_show'
               ? 'They missed their call and can book again.'
               : 'No call approval yet: they have not finished the sign-up questions.'
      };
   if (screen.team_decision === 'not_fit') return { kind: 'said', text: 'Turned down on the sign-up questions.' };
   if (screen.team_decision === 'good') {
      const on = screen.team_decided_at ? ` on ${bkk(screen.team_decided_at)}` : '';
      return {
         kind: 'said',
         text: `Approved for call${on}. ${user.video_call_outcome === 'no_show' ? 'They missed it and can book again.' : 'Not booked yet.'}`
      };
   }
   return { kind: 'ask', screenId: screen.id };
};

export const loadCallStep = async (userId: string): Promise<CallStep> => {
   const supabase = getSupabaseBrowserClient();
   const [screens, users] = await Promise.all([
      supabase
         .from('pre_screenings')
         .select('id, team_decision, team_decided_at')
         .eq('user_id', userId)
         .neq('status', 'open')
         .order('created_at', { ascending: false })
         .limit(1),
      supabase
         .from('users')
         .select('loan_access_status, loan_access_reject_reason, video_call_booking_uid, video_call_starts_at, video_call_outcome, market')
         .eq('id', userId)
         .limit(1)
   ]);
   const user = ((users.data ?? []) as unknown as CallUser[])[0];
   if (screens.error || users.error || !user) return { kind: 'said', text: 'Could not check their call. Reload the page.' };
   const step = callStepOf(((screens.data ?? []) as unknown as CallScreen[])[0] ?? null, user);
   // Outside the Philippines a loan has its own papers, so only the yes for a call reads this rule.
   if (user.loan_access_status === 'approved' || (step.kind !== 'ask' && (user.market ?? 'PH') !== 'PH')) return step;
   const notSeen = (await loadNotSeen([userId])).get(userId);
   if (!notSeen) return step;
   return (await maySkipSpending()) ? { ...step, notSeen } : { ...step, notSeen, locked: true };
};

export const approveForCall = async (userId: string, screenId: string, name: string): Promise<{ ok: boolean; summary: string }> => {
   const [result]: SortResult[] = await runMoves([{ userId, screenId, name, side: 'yes', reason: null }]);
   // The pre-screening list and its "waiting for you" line do not hear about this by themselves.
   if (result.ok) homeWorkDone('pre-screening');
   return { ok: result.ok, summary: result.text };
};

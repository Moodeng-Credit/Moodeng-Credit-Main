import { runMoves, type SortResult } from '@/app/admin/applicantSorting';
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
   video_call_booking_uid: string | null;
   video_call_starts_at: string | null;
   video_call_outcome: string | null;
};
/** ask = the button; said = no button, and why; none = nothing to say (their call is done). */
export type CallStep = { kind: 'ask'; screenId: string } | { kind: 'said'; text: string } | { kind: 'none' };

const bkk = (iso: string, more: Intl.DateTimeFormatOptions = {}) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', ...more });

/** Pure. `screen` = their newest finished pre-screening. */
export const callStepOf = (screen: CallScreen | null, user: CallUser): CallStep => {
   if (user.video_call_outcome === 'attended') return { kind: 'none' };
   if (user.video_call_booking_uid && !user.video_call_outcome) {
      const at = user.video_call_starts_at;
      return { kind: 'said', text: at ? `Call booked: ${bkk(at, { hour: '2-digit', minute: '2-digit' })} Bangkok` : 'Call booked' };
   }
   if (!screen) return { kind: 'said', text: 'No call yet: they have not finished the sign-up questions.' };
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
      supabase.from('users').select('video_call_booking_uid, video_call_starts_at, video_call_outcome').eq('id', userId).limit(1)
   ]);
   const user = ((users.data ?? []) as unknown as CallUser[])[0];
   if (screens.error || users.error || !user) return { kind: 'said', text: 'Could not check their call. Reload the page.' };
   return callStepOf(((screens.data ?? []) as unknown as CallScreen[])[0] ?? null, user);
};

export const approveForCall = async (userId: string, screenId: string, name: string): Promise<{ ok: boolean; summary: string }> => {
   const [result]: SortResult[] = await runMoves([{ userId, screenId, name, side: 'yes', reason: null }]);
   return { ok: result.ok, summary: result.text };
};

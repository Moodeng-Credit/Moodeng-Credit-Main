// "Override reject" in the admin panel (George, 2026-12-29): the team already said yes, looks a second time, and takes the
// yes back. A plain Reject never undoes an approval; this does, on purpose, and says which yes it takes back:
//
//    loan   they could borrow: no new loans (stopNewLoans, with its kind words; a loan they owe stays the same)
//    call   only their call was approved: the same reject as the button for someone undecided (rejectUser), and the
//           pre-screening no longer says "good"
//
// Both also cancel a booked call and take away a request nobody funded yet: a request left behind could still be funded.
// The way back is Telegram: /reopen, then /approve. The removed request is kept whole in admin_audit_logs.
import { cancelUpcomingCall } from './callCancel.ts';
import { rejectUser, stopNewLoans } from './loanAccess.ts';
import { stampPreScreenPost } from './teamPostStamp.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export type OverrideWas = 'call' | 'loan';
export const isOverrideWas = (v: unknown): v is OverrideWas => v === 'call' || v === 'loan';

const PRE_SCREEN_REASON = 'Override reject: the team took the yes back';
const live = { cancelUpcomingCall, rejectUser, stopNewLoans, stampPreScreenPost };

/** Never throws: the person is already rejected by then, so what went wrong is said instead. */
const step = async (what: string, work: () => Promise<string>): Promise<string> => {
   try {
      return await work();
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('overrideReject:', what, why);
      return `⚠️ ${what}: ${why}`;
   }
};

/** Takes away every request nobody funded. Each one is saved whole first; not saved means not removed. */
const removeOpenRequests = async (svc: SupabaseClient, userId: string, actorId: string): Promise<string> => {
   const { data, error } = await svc
      .from('loans')
      .select('*')
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Requested')
      .is('lender_user_id', null)
      .is('funded_at', null);
   if (error) throw new Error(error.message);
   const lines: string[] = [];
   for (const loan of (data ?? []) as Array<Record<string, unknown> & { id: string; tracking_id: string | null }>) {
      const name = loan.tracking_id ?? 'Their request';
      lines.push(
         await step(`${name} was NOT removed, remove it by hand`, async () => {
            const { error: saveError } = await svc.from('admin_audit_logs').insert({
               actor_user_id: actorId,
               action: 'loan_request_snapshot',
               target_table: 'loans',
               target_id: loan.id,
               target_user_id: userId,
               metadata: { via: 'override_reject', loan }
            });
            if (saveError) throw new Error(saveError.message);
            const { data: gone, error: deleteError } = await svc
               .from('loans')
               .delete()
               .eq('id', loan.id)
               .eq('loan_status', 'Requested')
               .is('lender_user_id', null)
               .is('funded_at', null)
               .select('id');
            if (deleteError) throw new Error(deleteError.message);
            if (!gone?.length) throw new Error('it was funded or changed just now');
            return `🗑️ ${name} was removed.`;
         })
      );
   }
   return lines.join('\n');
};

/** `was` = the yes the presser saw. When that is no longer how things stand, nothing happens and they are told to reload. */
export const overrideReject = async (
   svc: SupabaseClient,
   input: { userId: string; was: OverrideWas; by: string; actorId: string },
   deps: typeof live = live
): Promise<{ ok: boolean; summary: string }> => {
   const { userId, was, by, actorId } = input;
   const no = (summary: string) => ({ ok: false, summary });

   const { data: user, error } = await svc.from('users').select('id, loan_access_status').eq('id', userId).maybeSingle();
   if (error) throw new Error(error.message);
   if (!user) return no('Borrower not found.');
   if (user.loan_access_status === 'rejected') return no('Already rejected: nothing changed.');

   let screenId: string | null = null;
   if (was === 'loan') {
      if (user.loan_access_status !== 'approved') return no('They are not approved for a loan any more. Reload the page.');
   } else {
      if (user.loan_access_status === 'approved') return no('They are approved for a loan now. Reload the page and look again.');
      const { data: screen, error: screenError } = await svc
         .from('pre_screenings')
         .select('id, team_decision')
         .eq('user_id', userId)
         .neq('status', 'open')
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      if (screenError) throw new Error(screenError.message);
      if (screen?.team_decision !== 'good') return no('They are not approved for a call any more. Reload the page.');
      screenId = screen.id;
   }

   const done =
      was === 'loan' ? await deps.stopNewLoans(svc, userId, by, 'team_request') : await deps.rejectUser(svc, userId, by);
   if (!done.ok) return no(done.summary);

   const notes: string[] = [];
   // The request first: left behind, it could still be funded, and pressing again says "already rejected".
   notes.push(await step('Their open request was NOT looked at, check it by hand', () => removeOpenRequests(svc, userId, actorId)));
   if (screenId) {
      const id = screenId;
      notes.push(
         await step('Their pre-screening still says "good"', async () => {
            const now = new Date().toISOString();
            // team_rejected_at too: they were just told, so a later ❌ on the card must not tell them again.
            const { error: screenError } = await svc
               .from('pre_screenings')
               .update({ team_decision: 'not_fit', team_reason: PRE_SCREEN_REASON, team_decided_by: by, team_decided_at: now, team_rejected_at: now })
               .eq('id', id)
               .eq('team_decision', 'good');
            if (screenError) throw new Error(screenError.message);
            await deps.stampPreScreenPost(svc, id, 'not_fit', by, now, PRE_SCREEN_REASON);
            return '';
         })
      );
   } else {
      // rejectUser cancels the call itself; stopNewLoans does not.
      notes.push(
         await step('Their booked call was NOT cancelled, cancel it on Cal.com', async () => {
            const why = await deps.cancelUpcomingCall(svc, userId, `${by} (override reject)`, { stamp: false });
            if (!why) return '🗑️ Their booked call was cancelled.';
            return why === 'No upcoming call.' ? '' : `⚠️ Their booked call was NOT cancelled: ${why}`;
         })
      );
   }
   notes.push(
      await step('Not written to the log', async () => {
         const { error: logError } = await svc.from('admin_audit_logs').insert({
            actor_user_id: actorId,
            action: 'override_reject',
            target_table: 'users',
            target_id: userId,
            target_user_id: userId,
            metadata: { was, by, notes: notes.filter(Boolean) }
         });
         if (logError) throw new Error(logError.message);
         return '';
      })
   );
   return { ok: true, summary: [done.summary, ...notes].filter(Boolean).join('\n') };
};

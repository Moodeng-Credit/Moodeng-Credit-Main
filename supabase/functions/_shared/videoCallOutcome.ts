// "Did they show up?" — the post-call attendance loop for borrower video calls.
//
// ~20 min after a call starts, video-call-reminders asks the admin Telegram channel. Which buttons:
//   * the borrower has a pending 'call' loan-access request → the request's own la: buttons;
//   * otherwise → vc: buttons that record the outcome on users.video_call_outcome.
// "Showed up" only says that they came (George, 2026-12-29). Nobody hears anything and nothing goes on the board: the
// card then asks "Approve for loan" or "Reject" (loanDecisionButtons). A no-show goes back to none and is asked to rebook.
// Commands work too: /showed <@username> and /noshow <@username or request id>.
//
// With Zoom wired up (zoom-webhook), the card carries the evidence ("✅ joined 11:02, stayed 14 min"
// / "❌ never joined"), and a borrower Zoom never saw is marked a no-show automatically an hour in
// if nobody has tapped by then (autoMarkNoShow).

import { cameAfterAllButtons, type CardStamp, openInAdminButton, personName, sendAdminCard, stampCardsCounted, stampDecisionCards } from './adminCards.ts';
import { ATTENDANCE_COLUMNS, type AttendanceFields, describeAttendance, zoomActiveForHost } from './attendance.ts';
import { autoRejectForStrikes, loadCallStrikes, logCallEvent, type StrikeReason, strikeVerdict } from './callStrikes.ts';
import { postDiscord } from './discord.ts';
import { describeHeldRequests } from './loanRequestHold.ts';
import {
   BORROWER_COLUMNS,
   type BorrowerRow,
   decideLoanAccess,
   decisionKeyboard,
   getAdminChatId,
   getCallChangesChatId,
   loanAccessStampHeader,
   loanDecisionButtons,
   notifyBorrower,
   PAGE_INBOX_URL,
   rememberDecision,
   REQUEST_COLUMNS,
   type RequestRow,
   who
} from './loanAccess.ts';
import { needsPreKycGate } from './preKycGate.ts';
import { idApprovalBlock, isIdTrackUser, sendIdTelegram } from './idTrack.ts';
import { loanLock } from './spendingRule.ts';
import { sendTelegramMessage } from './telegram.ts';
import { formatCallTimeForTeam } from './videoCall.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export type CallOutcome = 'attended' | 'no_show';

// callback_data "vc:<a|n>:<user uuid>:<call key>" — the open-flow attendance buttons. The call key
// (the call's start, in base-36 minutes) ties a card to ONE call: after a rebook, tapping yesterday's
// card must not record an outcome for the new call that hasn't happened yet.
export const callKeyFor = (startsAt: string | null | undefined): string =>
   startsAt && !Number.isNaN(Date.parse(startsAt)) ? Math.floor(Date.parse(startsAt) / 60000).toString(36) : '';
export const buildOutcomeCallback = (outcome: CallOutcome, userId: string, startsAt?: string | null) => {
   const key = callKeyFor(startsAt);
   return `vc:${outcome === 'attended' ? 'a' : 'n'}:${userId}${key ? `:${key}` : ''}`;
};
export const parseOutcomeCallback = (data?: string | null): { outcome: CallOutcome; userId: string; callKey: string | null } | null => {
   const match = (data ?? '').match(/^vc:([an]):([0-9a-f-]{36})(?::([0-9a-z]+))?$/i);
   if (!match) return null;
   return { outcome: match[1].toLowerCase() === 'a' ? 'attended' : 'no_show', userId: match[2], callKey: match[3]?.toLowerCase() ?? null };
};

type OutcomeUser = BorrowerRow &
   AttendanceFields & { video_call_outcome?: string | null; video_call_host?: string | null };

// Auto no-show fires this long after the start when Zoom never saw them and nobody tapped.
export const AUTO_NO_SHOW_AFTER_MIN = 60;

const loadUser = async (svc: SupabaseClient, userId: string): Promise<OutcomeUser | null> => {
   const { data } = await svc
      .from('users')
      .select(`${BORROWER_COLUMNS}, video_call_outcome, ${ATTENDANCE_COLUMNS}`)
      .eq('id', userId)
      .maybeSingle();
   return (data as OutcomeUser | null) ?? null;
};

export const findPendingCallRequest = async (svc: SupabaseClient, userId: string): Promise<RequestRow | null> => {
   const { data } = await svc
      .from('loan_access_requests')
      .select(REQUEST_COLUMNS)
      .eq('user_id', userId)
      .eq('status', 'pending')
      .eq('kind', 'call')
      .maybeSingle();
   return (data as RequestRow | null) ?? null;
};

// Posted when the call starts (starting: true) so the host can tap ✅ the moment they hang up, and
// again ~20 min in only if nobody has decided yet (the reminders cron skips decided calls).
export const promptAdminsForAttendance = async (svc: SupabaseClient, userId: string, opts: { starting?: boolean } = {}) => {
   const user = await loadUser(svc, userId);
   if (!user?.video_call_starts_at || user.loan_access_status === 'rejected') return;
   const chat = await getAdminChatId(svc);
   if (!chat) return;

   const request = await findPendingCallRequest(svc, userId);
   const zoomActive = await zoomActiveForHost(svc, user.video_call_host);
   // Both cards go out while the call is still on (at the start and ~20 min in).
   const callOver = Date.now() - Date.parse(user.video_call_starts_at) >= AUTO_NO_SHOW_AFTER_MIN * 60000;
   const evidence = describeAttendance(user, zoomActive, callOver);
   const autoAt = new Date(Date.parse(user.video_call_starts_at) + AUTO_NO_SHOW_AFTER_MIN * 60000).toLocaleTimeString('en-US', {
      timeZone: 'Asia/Bangkok',
      hour: 'numeric',
      minute: '2-digit'
   });
   const lines = [
      opts.starting
         ? `📞 ${who(user, request?.display_name)}'s call is starting — tap below as soon as you're done (or in the admin panel → Call approvals).`
         : `📞 Did ${who(user, request?.display_name)} show up?`,
      `Call was: ${formatCallTimeForTeam(user.video_call_starts_at, user.video_call_timezone)}`,
      evidence,
      user.video_call_confirmed_at ? "They'd tapped ✅ I'll be there." : 'They never confirmed.',
      user.loan_access_status === 'approved'
         ? 'They are approved for a loan already. This only says whether they came.'
         : 'Showed up = they came, nothing more. The yes or no for a loan is the next tap. No-show = they have to book again.',
      zoomActive && !user.video_call_arrived_at && user.video_call_meeting_id
         ? `No tap by ${autoAt} (Bangkok) → I'll mark them a no-show automatically.`
         : null
   ].filter(Boolean);

   // Remembered with the borrower's other loan_access cards, so the call-start card and the 20-min
   // card both get stamped however the outcome is recorded.
   await sendAdminCard(svc, chat, {
      kind: 'loan_access',
      refId: userId,
      text: lines.join('\n'),
      keyboard: [
         ...(request
            ? decisionKeyboard(request)
            : [
                 [
                    { text: '✅ Showed up', callback_data: buildOutcomeCallback('attended', userId, user.video_call_starts_at) },
                    { text: '❌ No-show', callback_data: buildOutcomeCallback('no_show', userId, user.video_call_starts_at) }
                 ]
              ]),
         [{ text: '💬 Open Page inbox', url: PAGE_INBOX_URL }, openInAdminButton(userId, user.username)]
      ]
   });
};

type OutcomeResult = { ok: boolean; summary: string; stamp?: CardStamp; retry?: boolean; autoRejected?: StrikeReason };

// How long a request may wait for the yes or no once they came (it would else expire a week after the call).
const DECIDE_WITHIN_DAYS = 30;

/** They came: from now on they wait for our yes or no. Never touches somebody approved or rejected. */
const waitForDecision = async (svc: SupabaseClient, userId: string) => {
   const { error } = await svc
      .from('users')
      .update({ loan_access_status: 'pending' })
      .eq('id', userId)
      .or('loan_access_status.is.null,loan_access_status.eq.none');
   if (error) throw new Error(error.message);
   await svc
      .from('loan_access_requests')
      .update({ expires_at: new Date(Date.now() + DECIDE_WITHIN_DAYS * 86400000).toISOString() })
      .eq('user_id', userId)
      .eq('status', 'pending');
};

/** A no-show that was wrong: it no longer counts against them, and a request it closed is open again. */
const undoNoShow = async (svc: SupabaseClient, userId: string, decidedBy: string, approved: boolean) => {
   const { data: lastStrike } = await svc
      .from('video_call_no_shows')
      .select('id')
      .eq('user_id', userId)
      .eq('active', true)
      .eq('kind', 'no_show')
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (lastStrike) await svc.from('video_call_no_shows').update({ active: false }).eq('id', (lastStrike as { id: string }).id);
   // Turned down only because of missed calls, and this was one they came to.
   await svc
      .from('users')
      .update({ loan_access_status: 'pending', loan_access_reject_reason: null })
      .eq('id', userId)
      .eq('loan_access_status', 'rejected')
      .eq('loan_access_reject_reason', 'missed_calls');
   // Only a recent no-show is this call's; an old, unrelated one stays as it was.
   const { data: lastNoShow } = await svc
      .from('loan_access_requests')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'no_show')
      .gte('decided_at', new Date(Date.now() - 7 * 86400000).toISOString())
      .order('decided_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (!lastNoShow) return;
   const { error } = await svc
      .from('loan_access_requests')
      .update(approved ? { status: 'approved', decided_by: `${decidedBy} (corrected no-show)` } : { status: 'pending', decided_at: null, decided_by: null })
      .eq('id', (lastNoShow as { id: string }).id);
   if (error) console.error('videoCallOutcome: the no-show request was not reopened', error.message);
};

/** "Showed up": that they came, who saw them and when. The yes for a loan is a press of its own (approveUser). */
const recordShowedUp = async (svc: SupabaseClient, userId: string, decidedBy: string): Promise<OutcomeResult> => {
   const correcting = (await loadUser(svc, userId))?.video_call_outcome === 'no_show';
   const { data: updated, error } = await svc
      .from('users')
      .update({ video_call_outcome: 'attended', video_call_outcome_at: new Date().toISOString() })
      .eq('id', userId)
      .or('video_call_outcome.is.null,video_call_outcome.eq.no_show')
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (updated) {
      await rememberDecision(svc, userId, 'came', decidedBy);
      if (correcting) await undoNoShow(svc, userId, decidedBy, (updated as BorrowerRow).loan_access_status === 'approved');
   }
   await waitForDecision(svc, userId);
   const user = await loadUser(svc, userId);
   if (user?.video_call_outcome !== 'attended') return { ok: false, summary: 'Borrower not found.' };

   const name = personName(user);
   const approved = user.loan_access_status === 'approved';
   if (!updated && (approved || user.loan_access_status === 'rejected'))
      return { ok: false, summary: `Already marked as came, and ${approved ? 'approved for a loan' : 'rejected'} — nothing changed.` };
   if (user.loan_access_status === 'rejected') {
      const stamp: CardStamp = { header: `✅ SHOWED UP — ${name} came, and stays rejected`, by: decidedBy };
      await stampDecisionCards(svc, 'loan_access', userId, stamp);
      return { ok: true, summary: `✅ Showed up: ${who(user)}. They stay rejected. — by ${decidedBy}`, stamp };
   }

   // Why the yes for a loan has to wait. Indonesia: Didit's check of their ID. Philippines: the account they spend from.
   const idBlocked = approved ? null : await idApprovalBlock(svc, userId);
   const waits = approved ? null : (idBlocked ?? (await loanLock(svc, userId)));
   if (updated && idBlocked) await sendIdTelegram(svc, userId, 'attended_kyc_pending');
   else if (correcting) await notifyBorrower(svc, user, approved ? 'no_show_corrected' : 'no_show_corrected_waiting');

   const stamp: CardStamp = {
      header: loanAccessStampHeader(approved ? (correcting ? 'corrected' : 'attended') : 'came', name),
      detail: waits,
      by: decidedBy,
      ...(approved ? {} : { buttons: loanDecisionButtons(userId) })
   };
   // Not decided yet: the cards stay remembered, so the yes or no stamps them all again.
   const cards = await stampCardsCounted(svc, 'loan_access', userId, stamp, { final: approved });
   if (!updated) return { ok: true, summary: `${who(user)} was already marked as came. Still to decide: approve for a loan, or reject.`, stamp };
   const summary = `✅ Showed up: ${who(user)} — by ${decidedBy}${approved ? '' : '\nStill to decide: approve for a loan, or reject.'}${waits ? `\n${waits}` : ''}`;
   // Only when their card on Discord doesn't say it already.
   if (!cards.discord) await postDiscord({ content: `📞 Video call ${summary}` }, { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] });
   return { ok: true, summary, stamp };
};

// Did they come? Idempotent — the first recorded outcome wins, so two admins tapping can't flip it back and forth.
// The one exception: "Showed up" corrects a no-show (a wrong Zoom auto-mark or a mis-tap).
export const recordCallOutcome = async (
   svc: SupabaseClient,
   userId: string,
   outcome: CallOutcome,
   decidedBy: string,
   // From a card's button: the call it was sent for. A mismatch means they've rebooked since.
   expectedCallKey?: string | null
): Promise<OutcomeResult> => {
   if (expectedCallKey) {
      const current = await loadUser(svc, userId);
      if (callKeyFor(current?.video_call_starts_at) !== expectedCallKey) {
         return {
            ok: false,
            summary: "This card is for an earlier call — they've rebooked since, so nothing was changed.",
            stamp: { header: "ℹ️ OLD CARD — they've rebooked since, so nothing was changed", verb: 'Tapped by', by: decidedBy }
         };
      }
   }
   if (outcome === 'attended') return await recordShowedUp(svc, userId, decidedBy);

   // A pending call request closes with the no-show instead of staying pending.
   const pendingRequest = await findPendingCallRequest(svc, userId);
   if (pendingRequest) {
      const decided = await decideLoanAccess(svc, pendingRequest.id, 'no_show', decidedBy);
      return {
         ok: decided.ok,
         summary: decided.summary,
         stamp: decided.stamp,
         retry: (decided as { retry?: boolean }).retry,
         autoRejected: (decided as { autoRejected?: StrikeReason }).autoRejected
      };
   }
   const { data: updated, error } = await svc
      .from('users')
      .update({ video_call_outcome: 'no_show', video_call_outcome_at: new Date().toISOString() })
      .eq('id', userId)
      .is('video_call_outcome', null)
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!updated) {
      const current = await loadUser(svc, userId);
      return {
         ok: false,
         summary: current?.video_call_outcome ? `Already marked ${current.video_call_outcome.replace('_', '-')} — nothing changed.` : 'Borrower not found.'
      };
   }

   const borrower = updated as BorrowerRow;
   const { data: flowData } = await svc.rpc('get_loan_flow');
   const gateOn = (await needsPreKycGate(svc, userId)) || (await isIdTrackUser(svc, userId)) || (typeof flowData === 'string' && flowData !== 'open');
   // A no-show parks their open request (database trigger); say which one, to them and the team.
   const held = await describeHeldRequests(svc, userId);
   // Their 2nd missed call (and never attended one): rejected just below instead of "book again".
   const strikeOut = strikeVerdict(await loadCallStrikes(svc, userId));
   const noShowMessage = () =>
      notifyBorrower(
         svc,
         borrower,
         gateOn && borrower.loan_access_status !== 'approved' ? 'no_show' : held.includes('until they attend') ? 'missed_call_request_waiting' : held ? 'missed_call_request_paused' : 'missed_call'
      );
   if (!strikeOut) await noShowMessage();

   const name = personName(borrower);
   const stamp: CardStamp = { header: loanAccessStampHeader('no_show', name), detail: held || null, by: decidedBy, buttons: cameAfterAllButtons(userId) };
   // A no-show keeps its cards remembered, so "They came after all" can stamp them all again later.
   const cards = await stampCardsCounted(svc, 'loan_access', userId, stamp, { final: false });

   let summary = `❌ No-show: ${who(borrower)} — by ${decidedBy}${held ? `\n${held}` : ''}`;
   if (!cards.discord) await postDiscord({ content: `📞 Video call ${summary}` }, { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] });
   const autoRejected = strikeOut ? await autoRejectForStrikes(svc, userId) : null;
   if (autoRejected) {
      summary += '\n🤖 That was their 2nd missed call, so they were rejected automatically and told why.';
      return { ok: true, summary, stamp: { header: `${loanAccessStampHeader('rejected', name)} (missed 2 calls)`, by: decidedBy }, autoRejected };
   }
   if (strikeOut) await noShowMessage();
   return { ok: true, summary, stamp };
};

// An hour in, Zoom never saw them and nobody tapped: record the no-show exactly as the ❌ button
// would (gated flow: close their request, back to 'none', "book a new time"), then tell the admins.
export const autoMarkNoShow = async (svc: SupabaseClient, userId: string): Promise<string | null> => {
   const decidedBy = 'auto (never joined Zoom)';
   const request = await findPendingCallRequest(svc, userId);
   if (!request) {
      // Never overrule an admin: a borrower they already decided on is left alone.
      const user = await loadUser(svc, userId);
      if (!user || user.loan_access_status === 'rejected' || user.video_call_outcome) return null;
   }
   const result = request ? await decideLoanAccess(svc, request.id, 'no_show', decidedBy) : await recordCallOutcome(svc, userId, 'no_show', decidedBy);
   if (!result.ok) return null;
   if ((result as { autoRejected?: StrikeReason }).autoRejected) return result.summary;
   // Approved already: their loan request goes back on the board. Else the yes or no is still to come.
   const approved = (await loadUser(svc, userId))?.loan_access_status === 'approved';
   const text = `🤖 ${result.summary}\nZoom never saw them join, so they've been asked to book a new time. If they did make it, send /showed ${userId}${approved ? ' and their request goes back on the board' : ', then say yes or no to the loan'}.`;
   try {
      const chat = await getAdminChatId(svc);
      if (chat) await sendTelegramMessage(chat, text, { inlineKeyboard: cameAfterAllButtons(userId) });
   } catch (err) {
      console.error('videoCallOutcome: auto no-show telegram failed', err instanceof Error ? err.message : err);
   }
   return result.summary;
};

// The slot was freed because they never confirmed: close a pending call request (gated flows) so
// they're not stuck on "see you on the call", then tell them and the admins. Mirrors a Cal.com cancel.
export const closeReleasedCall = async (svc: SupabaseClient, userId: string, whenForTeam: string) => {
   const { data: closed } = await svc
      .from('loan_access_requests')
      .update({ status: 'expired', decided_at: new Date().toISOString(), decided_by: 'unconfirmed-slot-released' })
      .eq('user_id', userId)
      .eq('status', 'pending')
      .eq('kind', 'call')
      .select('id');
   if (closed?.length) {
      await svc.from('users').update({ loan_access_status: 'none' }).eq('id', userId).eq('loan_access_status', 'pending');
   }
   const { data: borrower } = await svc.from('users').select(BORROWER_COLUMNS).eq('id', userId).maybeSingle();
   if (!borrower) return;
   // A freed slot is a missed call. Their 2nd: rejected automatically (and told why) instead.
   await logCallEvent(svc, userId, 'unconfirmed', (borrower as BorrowerRow).video_call_starts_at ?? null);
   if (await autoRejectForStrikes(svc, userId)) return;
   const cards = await stampCardsCounted(svc, 'loan_access', userId, {
      header: `🗓️ SLOT FREED — ${personName(borrower as BorrowerRow)} never confirmed and was asked to pick a new time`,
      by: 'auto (never confirmed)'
   });
   await notifyBorrower(svc, borrower as BorrowerRow, 'spot_released');

   const text = `🗓️ Freed ${who(borrower as BorrowerRow)}'s slot (${whenForTeam}) — they didn't confirm in the hour before, so the call was cancelled. They've been asked to pick a new time.`;
   try {
      const chat = await getCallChangesChatId(svc);
      if (chat) await sendTelegramMessage(chat, text);
   } catch (err) {
      console.error('videoCallOutcome: release telegram failed', err instanceof Error ? err.message : err);
   }
   if (!cards.discord) await postDiscord({ content: text }, { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] });
};

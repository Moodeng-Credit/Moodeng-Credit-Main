// Why a loan request is held off the lenders' board (loans.on_hold_reason), in the team's words. Pure: read by the admin
// pages (src/app/admin/loanRequestHold.ts) and by the team's new-request card, so both say the same thing.
//
// What hides a request is loans.on_hold_since, not the reason. Two reasons are written with on_hold_since empty, so
// lenders still see the request: 'rebooked' and 'id_payout_in_progress'. Ask holdWords only about a request that is held.

/** Who has to do something next. system = our own software finishes it. */
export type HoldWhose = 'them' | 'us' | 'system';
export type HoldWords = {
   badge: string;
   /** One or two sentences for the request's own panel. */
   text: string;
   /** A few words that finish "off the board: ...". */
   why: string;
   whose: HoldWhose;
};

const HOLD: Record<string, HoldWords> = {
   awaiting_proof: {
      badge: 'Waiting for papers',
      text: 'Lenders can’t see it yet. They still owe us something we asked for, or nobody has looked at what they sent.',
      why: 'papers are missing, or nobody has looked at them',
      whose: 'them'
   },
   awaiting_call: {
      badge: 'Waiting for the call',
      text: 'Lenders can’t see it yet. It goes up when we say yes to a loan after their video call.',
      why: 'their video call is not done',
      whose: 'them'
   },
   // 20261229210000_after_the_call.sql: they came, and nobody has said yes or no to a loan yet.
   awaiting_yes: {
      badge: 'Waiting for our yes or no',
      text: 'Lenders can’t see it yet. They came to the call. It goes up when you approve them for a loan: Calls, After the call.',
      why: 'they came to the call, and nobody has said yes or no to a loan yet',
      whose: 'us'
   },
   no_show: {
      badge: 'Missed the call',
      text: 'Lenders can’t see it. They missed their video call. It goes back up when they book a new one.',
      why: 'they missed their video call',
      whose: 'them'
   },
   // Booking again clears the hold and leaves this mark, so cancelling can hold it again. Held AND rebooked is not expected.
   rebooked: {
      badge: 'Call booked again',
      text: 'They missed their call and booked a new one. That puts it back on the board, so if it is still hidden a person must look.',
      why: 'they booked a new call, so it should be back up: a person must look',
      whose: 'us'
   },
   team_check: {
      badge: 'A person must look',
      text: 'Lenders can’t see it. There is something about betting in their history: see it in Requests, then approve or remove it.',
      why: 'something about betting in their history, a person must decide',
      whose: 'us'
   },
   over_cap: {
      badge: 'Over their cap',
      text: 'Lenders can’t see it. They asked for more than their cap allows.',
      why: 'they asked for more than their cap',
      whose: 'us'
   },
   not_sent: {
      badge: 'Turned down by a rule',
      text: 'Lenders can’t see it. A rule turned it down: it closes by itself. Still here after an hour? A person must look.',
      why: 'a rule turned it down, it closes by itself',
      whose: 'system'
   },
   // Indonesia: lenders can't fund it whatever the board shows (record_loan_payment refuses). The mark only says a payout
   // was started: a failed or released one keeps it, so the words ask to check.
   id_payout_in_progress: {
      badge: 'Payout started',
      text: 'Lenders can’t fund it. Moodeng started paying it out (Indonesia). Check that it went out: if it failed, a person must pay it by hand.',
      why: 'a payout was started (Indonesia), check that it went out',
      whose: 'us'
   },
   paid_scammer: {
      badge: 'Old scam hold',
      text: 'Lenders can’t see it. We stopped using this hold on Dec 22, so nothing lifts it by itself. A person must look.',
      why: 'an old scam hold we stopped using, a person must look',
      whose: 'us'
   },
   team_hidden: {
      badge: 'Hidden by the team',
      text: 'Lenders can’t see it. Our team hid it, and they are not told: they see a normal request. A person must remove it or put it back.',
      why: 'our team hid it and they are not told, a person must remove it or put it back',
      whose: 'us'
   },
   risk_stop: {
      badge: 'Risk check: stop',
      text: 'Lenders can’t see it. Our risk check says stop. A person must decide.',
      why: 'our risk check says stop, a person must decide',
      whose: 'us'
   }
};

/** Words for a held request. A reason nobody wrote words for (or none saved) says so and asks for a person. */
export const holdWords = (reason: string | null): HoldWords => {
   if (reason && Object.hasOwn(HOLD, reason)) return HOLD[reason];
   // 'on_hold' is what the admin list passes when a held request has no reason saved.
   const code = reason && reason !== 'on_hold' ? reason : 'no reason saved';
   return {
      badge: `Held: ${code}`,
      text: 'Lenders can’t see it. A person must look.',
      why: `held (${code}), a person must look`,
      whose: 'us'
   };
};

/**
 * The line above the team's new-request card for a request that was sent before we had read its papers
 * (public.request_read_message, migration 20261231235500). null = not one of those: the card's own words. Pure.
 */
export const readWaitCardNote = (state: unknown): string | null =>
   state === 'unread'
      ? '⏸ Claude still has to read their papers (next batch). Not on the board yet: it goes up by itself when they are good. Nothing to do.\n\n'
      : state === 'needs' || state === 'question'
        ? '⏸ Not on the board yet: their proof of income is not enough so far, and the app asks them. It goes up by itself when it is. Nothing to do.\n\n'
        : null;

/** The line above the team's new-request card for a held request without a note of its own. */
export const holdCardNote = (reason: string | null): string =>
   reason === 'no_show'
      ? '⏸ On hold (missed their video call): not shown to lenders until they book a new call.\n\n'
      : `⏸ On hold, not shown to lenders: ${holdWords(reason).why}.\n\n`;

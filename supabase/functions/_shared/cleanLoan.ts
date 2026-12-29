// "Approve for loan", no call (George, 2026-12-27): everything they had to send is in, checked, and nothing is odd. A call
// is for people with something to talk about. One rule says who that is, public.clean_for_loan (migration
// 20261227181500), read again at the moment somebody presses, so an old card or an open page can never approve anyone whose
// papers changed since. A person always presses; nothing here decides by itself.
//   Telegram: ps:loan → ps:loan_yes (preScreeningDecision.ts), on the card and on the note this file posts under it.
//   Admin: the sort board and the pre-screening list (admin-call-approvals { action: 'approve_loan_no_call' }).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { stampDecisionCards } from './adminCards.ts';
import { loadCountedLinks } from './linkedRead.ts';
import { approveUser } from './loanAccess.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';

export type CleanLook = {
   clean: boolean;
   /** What stops it, in the team's words. */
   why: string | null;
   /** Everything else is clean; only our check for warnings has to run first (loanOffer.ts). */
   needsCheck: boolean;
};

export const LOAN_STAMP = '🔓 APPROVED FOR LOAN, no call';
const UNKNOWN: CleanLook = { clean: false, why: 'their papers could not be checked just now', needsCheck: false };
const UUID = /^[0-9a-f-]{36}$/i;

/** Are they all clean right now? Anything we cannot read = no. Never throws. */
export async function cleanForLoan(svc: Pick<SupabaseClient, 'rpc'>, userId: string | null): Promise<CleanLook> {
   if (!userId) return { ...UNKNOWN, why: 'they have no account yet' };
   try {
      const { data, error } = await svc.rpc('clean_for_loan', { p_user: userId });
      const d = data as { clean?: unknown; why?: unknown; needs_check?: unknown } | null;
      if (error || typeof d?.clean !== 'boolean') return UNKNOWN;
      return { clean: d.clean, why: typeof d.why === 'string' ? d.why : null, needsCheck: d.needs_check === true };
   } catch (err) {
      console.error('clean for loan: look failed', err instanceof Error ? err.message : err);
      return UNKNOWN;
   }
}

/** For someone all clean: loan, or a call after all. With a yes for a call already there is only the loan. Pure. */
export const loanChoiceRows = (id: string, undecided: boolean): TelegramInlineKeyboard => [
   [{ text: '🔓 Approve for loan', callback_data: `ps:loan:${id}` }],
   ...(undecided
      ? [
           [
              { text: '📞 Approve for call', callback_data: `ps:call:${id}` },
              { text: '↩️ Back', callback_data: `ps:back:${id}` }
           ]
        ]
      : [])
];
/** It tells them at once, so it asks once more. Pure. */
export const loanConfirmRows = (id: string): TelegramInlineKeyboard => [
   [{ text: '🔓 Yes, they can borrow now', callback_data: `ps:loan_yes:${id}` }],
   [{ text: '↩️ Back', callback_data: `ps:loan_back:${id}` }]
];

/** The note under the card. Pure. */
export const loanOfferText = (name: string, undecided: boolean) =>
   `🟢 ${name}: everything is in and checked, and nothing looks odd. No call needed: you can approve them for a loan.${
      undecided ? '' : '\nThey have a yes for a call and no time booked yet.'
   }`;

type Card = { chat: number | string; msg: number };

/** Tells the team once per person. True = it is under the card now. Never throws. */
export async function postLoanOffer(
   svc: SupabaseClient,
   row: { id: string; name: string | null },
   card: Card,
   undecided: boolean
): Promise<boolean> {
   try {
      const { data: mine } = await svc
         .from('pre_screenings')
         .update({ loan_offer_at: new Date().toISOString() })
         .eq('id', row.id)
         .is('loan_offer_at', null)
         .select('id')
         .maybeSingle();
      if (!mine) return false;
      try {
         await sendTelegramMessage(card.chat, loanOfferText(row.name ?? 'They', undecided), {
            replyToMessageId: card.msg,
            inlineKeyboard: loanChoiceRows(row.id, undecided)
         });
         return true;
      } catch (err) {
         // Nobody saw it: the next run says it.
         await svc.from('pre_screenings').update({ loan_offer_at: null }).eq('id', row.id);
         throw err;
      }
   } catch (err) {
      console.error('clean for loan: note failed', err instanceof Error ? err.message : err);
      return false;
   }
}

type Decided = {
   id: string;
   user_id: string | null;
   team_decision: 'good' | 'not_fit' | null;
   loan_no_call_at: string | null;
};

/** Linked to an account that did not pay or was turned down, read now: that can change with no new paper. Unreadable = stop. */
const linkedNow = async (svc: SupabaseClient, userId: string): Promise<string | null> => {
   try {
      // The words of linkedRedFlag, without its file: linkedAccounts.ts pulls the whole pre-screening into the admin function.
      const bad = (await loadCountedLinks(svc, userId)).filter((a) => a.bad);
      return bad.length
         ? `linked to ${bad.length === 1 ? 'a bad account' : `${bad.length} bad accounts`}: ${bad
              .slice(0, 3)
              .map((a) => (a.username ? `@${a.username}` : a.user_id.slice(0, 8)))
              .join(', ')}`
         : null;
   } catch (err) {
      console.error('clean for loan: linked accounts failed', err instanceof Error ? err.message : err);
      return 'we could not check for linked accounts just now, try again';
   }
};

/**
 * A person pressed "Approve for loan" for someone all clean: looked at once more, then let in to borrow like any other
 * approval (approveUser), with words that do not thank them for a call. If that does not go through, nothing is kept.
 */
export async function approveCleanForLoan(
   svc: SupabaseClient,
   id: string,
   by: string,
   use: { approve?: typeof approveUser; linked?: typeof linkedNow; skipSpending?: boolean } = {}
): Promise<{ ok: boolean; summary: string }> {
   if (!UUID.test(id)) return { ok: false, summary: 'Couldn’t find that pre-screening.' };
   const { data } = await svc.from('pre_screenings').select('id, user_id, team_decision, loan_no_call_at').eq('id', id).maybeSingle();
   const row = data as Decided | null;
   if (!row) return { ok: false, summary: 'Couldn’t find that pre-screening.' };
   if (row.loan_no_call_at) return { ok: false, summary: 'Already approved for a loan. Nothing changed.' };
   const look = await cleanForLoan(svc, row.user_id);
   const why = !look.clean || !row.user_id ? (look.why ?? 'something is still open') : await (use.linked ?? linkedNow)(svc, row.user_id);
   if (why || !row.user_id) return { ok: false, summary: `Not approved, nothing was sent: ${why}` };

   // Taken by one press only. With no yes yet this is the yes too, or they would stay on the lists as undecided.
   const at = new Date().toISOString();
   const first = row.team_decision === null;
   const claim = svc
      .from('pre_screenings')
      .update({
         loan_no_call_at: at,
         loan_no_call_by: by,
         ...(first ? { team_decision: 'good', team_decided_by: by, team_decided_at: at, team_reason: null } : {})
      })
      .eq('id', id)
      .is('loan_no_call_at', null);
   const { data: mine } = await (first ? claim.is('team_decision', null) : claim.eq('team_decision', 'good')).select('id').maybeSingle();
   if (!mine) return { ok: false, summary: 'Someone decided at the same moment. Nothing changed.' };

   const undo = () =>
      svc
         .from('pre_screenings')
         .update({
            loan_no_call_at: null,
            loan_no_call_by: null,
            ...(first ? { team_decision: null, team_decided_by: null, team_decided_at: null } : {})
         })
         .eq('id', id)
         .eq('loan_no_call_at', at);
   let result: { ok: boolean; summary: string };
   try {
      result = await (use.approve ?? approveUser)(svc, row.user_id, by, { noCall: true, ...(use.skipSpending ? { skipSpending: true } : {}) });
   } catch (err) {
      console.error('clean for loan: approve failed', err instanceof Error ? err.message : err);
      const { data: u } = await svc.from('users').select('loan_access_status').eq('id', row.user_id).maybeSingle();
      if ((u as { loan_access_status?: string | null } | null)?.loan_access_status === 'approved') {
         return { ok: true, summary: 'Approved for a loan, but we could not check that the message reached them. Write to them.' };
      }
      await undo();
      return { ok: false, summary: 'That did not work, nothing changed. Try again.' };
   }
   if (!result.ok) {
      await undo();
      return result;
   }
   await stampDecisionCards(svc, 'prescreen', id, LOAN_STAMP, { by, at: new Date(at), final: true });
   return { ok: true, summary: 'Approved for a loan, no call. They were told they can borrow now.' };
}

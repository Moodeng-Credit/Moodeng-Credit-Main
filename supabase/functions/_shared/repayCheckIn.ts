// Repay check-in on Messenger (2026-11-29). Switch: telegram_bot_settings 'repay_check_in' = on (anything
// else, or missing, = off: nothing is sent and no reply is read).
//
//   sendRepayCheckIn     after a repayment (loan-repayment-received-notification): the 2nd early repay
//                        (before the 2nd half) in 30 days → ONE Messenger message with 1 / 2 / 3. Plain text
//                        only: outside Meta's 24h window sendMessengerMessage sends nothing, and no template
//                        is tried. At most one per borrower per 30 days. Saved in repay_check_ins.
//   handleCheckInReply   in sendpulse-events, before the cash-out and loan-timing handlers: a 1 / 2 / 3 (typed
//                        or a quick-reply tap, which arrives as its title text) within 48h of the check-in,
//                        unless a loan was funded after it (then a bare number is the cash-out answer).
//                        Saves the answer, replies with one kind line, and 2 / 3 go to the team chat.
import { getAdminChatId } from './loanAccess.ts';
import {
   CHECK_IN_QUICK_REPLIES,
   CHECK_IN_REPLIES,
   CHECK_IN_REPLY_HOURS,
   CHECK_IN_TEXT,
   type CheckInLoan,
   checkInTeamLine,
   parseCheckInReply,
   shouldSendCheckIn
} from './repayCheckInText.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type CheckInDeps = {
   send?: typeof sendMessengerMessage;
   post?: (chatId: string, text: string, opts: { aboutUserIds: string[] }) => Promise<unknown>;
   adminChat?: (svc: Svc) => Promise<string | null>;
   now?: number;
};

export const checkInEnabled = async (svc: Svc) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'repay_check_in').maybeSingle();
   return (
      String((data as { value?: string } | null)?.value ?? '')
         .trim()
         .toLowerCase() === 'on'
   );
};

/** Returns what happened (for logs/tests). Never throws. */
export async function sendRepayCheckIn(svc: Svc, loanId: string, deps: CheckInDeps = {}): Promise<string> {
   try {
      if (!(await checkInEnabled(svc))) return 'off';
      const now = deps.now ?? Date.now();
      const { data: loan } = await svc.from('loans').select('id, borrower_user_id, is_test, market').eq('id', loanId).maybeSingle();
      if (!loan?.borrower_user_id || loan.is_test || loan.market === 'ID') return 'skip';
      const uid = loan.borrower_user_id as string;
      const [{ data: loans }, { data: last }, { data: user }] = await Promise.all([
         svc
            .from('loans')
            // The whole row: due_moved_days ("Move my due date") is read when the column exists; missing = 0 days.
            .select('*')
            .eq('borrower_user_id', uid),
         svc
            .from('repay_check_ins')
            .select('sent_at, loan_id')
            .eq('user_id', uid)
            .order('sent_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
         svc.from('users').select('messenger_psid').eq('id', uid).maybeSingle()
      ]);
      if (!shouldSendCheckIn({ loanId, loans: (loans ?? []) as CheckInLoan[], lastCheckInAt: last?.sent_at ?? null, now }))
         return 'not_due';
      const psid = (user as { messenger_psid?: string | null } | null)?.messenger_psid;
      if (!psid) return 'no_messenger';
      const res = await (deps.send ?? sendMessengerMessage)(psid, { text: CHECK_IN_TEXT, quickReplies: CHECK_IN_QUICK_REPLIES, label: 'repay_check_in' });
      if (!res.ok) return `not_sent:${res.reason ?? '?'}`;
      const { error } = await svc.from('repay_check_ins').insert({ user_id: uid, loan_id: loanId, sent_at: new Date(now).toISOString() });
      if (error) console.error('repay-check-in: sent but not saved', error.message);
      return 'sent';
   } catch (err) {
      console.error('repay-check-in: failed', loanId, err instanceof Error ? err.message : err);
      return 'error';
   }
}

/** True when the message was their check-in answer and we handled it (so it isn't also a ticket). */
export async function handleCheckInReply(
   svc: Svc,
   userId: string,
   contactId: string,
   text: string,
   deps: CheckInDeps = {}
): Promise<boolean> {
   try {
      const answer = parseCheckInReply(text);
      if (!answer) return false;
      if (!(await checkInEnabled(svc))) return false;
      const now = deps.now ?? Date.now();
      const since = new Date(now - CHECK_IN_REPLY_HOURS * 3_600_000).toISOString();
      const { data: pending } = await svc
         .from('repay_check_ins')
         .select('id, sent_at')
         .eq('user_id', userId)
         .is('answer', null)
         .gte('sent_at', since)
         .order('sent_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      if (!pending) return false;
      // A loan funded after the check-in: its "How will you cash out? 1 or 2" question is the newer one.
      const { data: funded } = await svc
         .from('loans')
         .select('funded_at')
         .eq('borrower_user_id', userId)
         .not('funded_at', 'is', null)
         .order('funded_at', { ascending: false })
         .limit(1);
      const fundedAt = (funded as Array<{ funded_at: string }> | null)?.[0]?.funded_at;
      if (fundedAt && Date.parse(fundedAt) > Date.parse(pending.sent_at)) return false;

      const { error } = await svc
         .from('repay_check_ins')
         .update({ answer, raw_text: text.slice(0, 500), answered_at: new Date(now).toISOString() })
         .eq('id', pending.id)
         .is('answer', null);
      if (error) console.error('repay-check-in: answer not saved', error.message);
      await (deps.send ?? sendMessengerMessage)(contactId, { text: CHECK_IN_REPLIES[answer], answers: true });

      if (answer !== 1) {
         const { data: user } = await svc.from('users').select('username, display_name').eq('id', userId).maybeSingle();
         const who = user?.username ? `@${user.username}` : (user?.display_name ?? userId);
         const chat = await (deps.adminChat ?? getAdminChatId)(svc);
         if (chat) {
            const post = deps.post ?? ((c: string, t: string, o: { aboutUserIds: string[] }) => sendTelegramMessage(c, t, o));
            await Promise.resolve(post(chat, checkInTeamLine(who, answer, text), { aboutUserIds: [userId] })).catch((err: unknown) =>
               console.error('repay-check-in: team post failed', err instanceof Error ? err.message : err)
            );
         }
      }
      return true;
   } catch (err) {
      console.error('repay-check-in: reply failed', err instanceof Error ? err.message : err);
      return false;
   }
}

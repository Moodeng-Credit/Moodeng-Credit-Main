// "Repaid early 🎉 ... play to grow" on Messenger (owner, 2026-12-01). A repayment too early to grow the limit
// (migration 20261202080000_early_rule_all.sql: for every loan repaid from the cutover, nothing before 7 days and,
// on the step rule, the 2nd half) earns NO raise, so the borrower must never read "your +$X is waiting" for it
// (that text only ever follows a limit_claims row, which the database no longer writes for such a repayment).
// Instead: ONE honest line inviting them to play, sent by loan-repayment-received-notification. When this month's
// growth is used up (public.month_growth_used) it is a plain thank you: no raise is possible, and we don't say when.
//
// Switch: telegram_bot_settings 'early_repay_play_msg' = on (anything else, or missing, = off: nothing is read or
// sent). Once per loan (loan_notifications 'early_repay_play'). Plain Messenger text: outside Meta's 24h window
// sendMessengerMessage sends nothing (no template is tried), and nothing is recorded. Not for Indonesia (their own
// Telegram track), test loans, or when the 2nd-early-repay check-in just went out (one message is enough).
// The pure part (text + the decision) is earlyRepayPlayText.ts, tested by vitest (src/test/earlyRepayPlay.test.ts).
import { growthRuleFor, ladderGroup, type LadderGroupId } from './creditAndPoints.ts';
import { earlyPlayLang, earlyPlayRaised, earlyRepayPlayText, monthUsedText, shouldSendEarlyPlay } from './earlyRepayPlayText.ts';
import { sendMessengerMessage } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const earlyPlayEnabled = async (svc: Svc) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'early_repay_play_msg').maybeSingle();
   return (
      String((data as { value?: string } | null)?.value ?? '')
         .trim()
         .toLowerCase() === 'on'
   );
};

export type EarlyPlayDeps = { send?: typeof sendMessengerMessage };

/** Returns what happened (for logs/tests). Never throws. */
export async function sendEarlyRepayPlay(svc: Svc, loanId: string, deps: EarlyPlayDeps = {}): Promise<string> {
   try {
      if (!(await earlyPlayEnabled(svc))) return 'off';
      const { data: loan } = await svc
         .from('loans')
         .select(
            'id, borrower_user_id, repayment_status, funded_at, repaid_at, updated_at, due_date, due_timezone, due_moved_days, refunded_at, is_test, market'
         )
         .eq('id', loanId)
         .maybeSingle();
      const uid = (loan?.borrower_user_id as string | undefined) ?? null;
      if (!loan || !uid) return 'skip';
      const [{ data: sent }, { data: marker }, { data: claim }, { data: spin }, { data: plusOne }, { data: info }, { data: user }] =
         await Promise.all([
            svc
               .from('loan_notifications')
               .select('id')
               .eq('loan_id', loanId)
               .eq('user_id', uid)
               .eq('notification_type', 'early_repay_play')
               .limit(1)
               .maybeSingle(),
            svc.from('loan_progressions').select('from_limit, to_limit').eq('loan_id', loanId).maybeSingle(),
            svc.from('limit_claims').select('id').eq('ref', loanId).limit(1).maybeSingle(),
            svc.from('limit_boost_spins').select('from_limit, to_limit').eq('loan_id', loanId).maybeSingle(),
            // The +$1 for an on-time repayment (migration 20261206190000): a paced +$1 writes no claim, only this row.
            svc.from('limit_budget_extras').select('id').eq('kind', 'repay').eq('ref', loanId).limit(1).maybeSingle(),
            svc.rpc('limit_ceiling_for', { p_user: uid }),
            svc.from('users').select('messenger_psid, preferred_locale').eq('id', uid).maybeSingle()
         ]);
      if (sent) return 'already';
      const raised = earlyPlayRaised({ marker, claim, spin, plusOne });
      const ladder = (info ?? null) as { group?: string | null; old_rule?: string } | null;
      const rule = growthRuleFor(
         {
            group: (ladderGroup(ladder?.group)?.id ?? null) as LadderGroupId | null,
            oldRule: ladder?.old_rule === 'spin' ? 'spin' : 'step'
         },
         loan.funded_at
      );
      if (!shouldSendEarlyPlay({ loan, lowIncome: rule !== 'step', raised })) return 'not_early';
      const psid = (user as { messenger_psid?: string | null } | null)?.messenger_psid;
      if (!psid) return 'no_messenger';
      const lang = earlyPlayLang((user as { preferred_locale?: string | null } | null)?.preferred_locale);
      // "Play to earn small raises" only when that is known to be possible: this month's growth used up (or not
      // readable) = the plain thank you.
      const { data: monthUsed } = await svc.rpc('month_growth_used', { p_user: uid });
      const text = monthUsed === false ? earlyRepayPlayText(lang) : monthUsedText(lang);
      const res = await (deps.send ?? sendMessengerMessage)(psid, { text });
      if (!res.ok) return `not_sent:${res.reason ?? '?'}`;
      const { error } = await svc
         .from('loan_notifications')
         .insert({ loan_id: loanId, user_id: uid, notification_type: 'early_repay_play' });
      if (error) console.error('early-repay-play: sent but not saved', error.message);
      return 'sent';
   } catch (err) {
      console.error('early-repay-play: failed', loanId, err instanceof Error ? err.message : err);
      return 'error';
   }
}

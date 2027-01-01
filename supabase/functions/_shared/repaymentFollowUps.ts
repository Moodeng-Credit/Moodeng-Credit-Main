// What happens after a repayment is recorded (public.record_loan_payment 'repay'), shared by
// confirm-loan-payment (the app's Pay button) and _shared/idRepayments.ts (Indonesians paying from Walt
// straight to the lender through Relay), so both paths run exactly the same follow-ups:
//
//   Paid    → credit progression (_shared/creditProgression.ts decides; public.apply_loan_progression
//             raises users.cs or saves a Limit Spin, once per loan)
//             + the +$1 for an on-time repayment that earned no raise (_shared/repayPlusOne.ts; its switch is
//               telegram_bot_settings 'repay_plus_one_from', off until set)
//             + loan-repayment-received-notification
//             (borrower/lender/team messages, the Indonesian 'repaid' Telegram)
//   Partial → the borrower's "we got $X, $Y left" (email/push/Messenger) + the team feed line
//   always  → the Discord repay feed line
//
// Never throws; side-effect failures come back in `errors` (the payment is recorded either way).
import { toNumber } from './creditAndPoints.ts';
import { applyCreditProgression as applyCreditProgressionWith } from './creditProgression.ts';
import type { CreditLevelUp, SideEffectError } from './creditProgression.ts';
import { postDiscord } from './discord.ts';
import { feeDiscountTeamNote } from './feeDiscountAmount.ts';
import { withFeeDiscount } from './feeDiscountRows.ts';
import { limitNote, sendMoneyNote } from './moneyNote.ts';
import { notifyBorrowerPartialRepayment } from './partialRepaymentNotice.ts';
import { applyRepayPlusOne, type RepayGrowth } from './repayPlusOne.ts';
import { postPartialRepaymentToTeam } from './teamLoanFeed.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

export type { CreditLevelUp, SideEffectError } from './creditProgression.ts';
export type { RepayGrowth } from './repayPlusOne.ts';

// On a fully-repaid full-limit loan, level up the borrower's credit limit (or, low income, save their
// Limit Spin). The rules live in _shared/creditProgression.ts; here it only gets the team's alert: on
// Discord, and since 2027-01-01 on Telegram, because that Discord channel is not set up and nobody was told.
export const applyCreditProgression = (admin: Admin, loan: Record<string, unknown>) =>
   applyCreditProgressionWith(admin, loan, {
      alert: (content) => Promise.all([postDiscord({ content }, { prefer: ['DISCORD_REPAY_WEBHOOK_URL'] }), sendMoneyNote(admin, limitNote(content, loan))])
   });

// Posts one repayment line to a Discord channel via DISCORD_REPAY_WEBHOOK_URL; no-ops when unset.
// Deliberately no fallback to the login webhook — #logins is login events only. Red embed for in-app
// browsers (the users who may get stuck on Base), green otherwise. Never throws.
export const postRepayFeed = async (details: {
   username: string | null;
   email: string | null;
   repaidAmount: number;
   totalAmount: number;
   coin: string;
   trackingId: string | null;
   fullyRepaid: boolean;
   browser: { label: string; isInApp: boolean };
   userAgent: string | null;
   /** Fee discount: both sides, e.g. " ($21.00 from borrower + $1.00 top-up, not sent yet)". */
   note?: string;
}) => {
   const webhook = Deno.env.get('DISCORD_REPAY_WEBHOOK_URL');
   if (!webhook) return;

   const { username, email, repaidAmount, totalAmount, coin, trackingId, fullyRepaid, browser, userAgent } = details;
   const embed = {
      title: `💸 Repayment — ${username ?? 'unknown user'}`,
      color: browser.isInApp ? 0xe74c3c : 0x2ecc71,
      fields: [
         { name: 'User', value: `${username ?? '—'}\n${email ?? '—'}`, inline: true },
         {
            name: 'Amount',
            value: `$${repaidAmount.toFixed(2)} / $${totalAmount.toFixed(2)} ${coin}${fullyRepaid ? ' ✅ paid in full' : ' (partial)'}${details.note ?? ''}`,
            inline: true
         },
         { name: 'Browser', value: `${browser.isInApp ? '🚩 ' : ''}${browser.label}`, inline: true },
         { name: 'Loan', value: trackingId ?? '—', inline: false }
      ],
      footer: { text: (userAgent ?? 'no user-agent').slice(0, 180) },
      timestamp: new Date().toISOString()
   };

   try {
      await fetch(webhook, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ embeds: [embed] })
      });
   } catch {
      // Best-effort — the repay feed must never affect the payment.
   }
};

/**
 * The follow-ups for one recorded repayment. `updatedLoan` is the row record_loan_payment returned
 * (after the rupiah peg trigger, so a pegged loan that the peg closed comes back 'Paid').
 */
export const runRepaymentFollowUps = async (
   admin: Admin,
   args: {
      loanId: string;
      updatedLoan: Record<string, unknown>;
      /** USDC paid by this payment (human units). */
      paidNow: number;
      /** For the Discord repay feed. */
      browser: { label: string; isInApp: boolean };
      userAgent: string | null;
   }
): Promise<{ errors: SideEffectError[]; creditLevelUp: CreditLevelUp | null; growth: RepayGrowth | null }> => {
   const { loanId, paidNow } = args;
   // record_loan_payment hands back the loans row; its fee discount (loan_fee_discounts) is merged on here.
   const updatedLoan = (await withFeeDiscount(admin, args.updatedLoan)) ?? args.updatedLoan;
   const errors: SideEffectError[] = [];
   let creditLevelUp: CreditLevelUp | null = null;
   // What this repayment added to the limit (0 allowed) and why not; null while the +$1 switch is off.
   let growth: RepayGrowth | null = null;
   try {
      if (updatedLoan.repayment_status === 'Paid') {
         const progression = await applyCreditProgression(admin, updatedLoan);
         errors.push(...progression.errors);
         // The +$1 (only when the growth step raised nothing; the database decides). Before the notification:
         // the "repaid early, play to grow" line must see it. Never throws.
         const plusOne = await applyRepayPlusOne(admin, loanId, progression);
         if (plusOne.error) errors.push({ type: 'credit_progression', message: plusOne.error });
         creditLevelUp = plusOne.levelUp;
         growth = plusOne.growth;
         const { error: notifyError } = await admin.functions.invoke('loan-repayment-received-notification', { body: { loanId } });
         if (notifyError) errors.push({ type: 'loan_notification', message: notifyError.message });
      } else if (updatedLoan.repayment_status === 'Partial') {
         // A payment that leaves a balance: tell the borrower what was paid and what's left (and how to
         // reach us if it was a mistake), and post it to the team. Both never throw.
         await Promise.all([
            notifyBorrowerPartialRepayment(admin, updatedLoan as Parameters<typeof notifyBorrowerPartialRepayment>[1], paidNow),
            postPartialRepaymentToTeam(admin, loanId, paidNow)
         ]);
      }

      const { data: borrowerRow } = await admin
         .from('users')
         .select('username, email')
         .eq('id', updatedLoan.borrower_user_id)
         .maybeSingle();
      await postRepayFeed({
         username: borrowerRow?.username ?? null,
         email: borrowerRow?.email ?? null,
         repaidAmount: toNumber(updatedLoan.repaid_amount as number | string | null),
         totalAmount: toNumber(updatedLoan.total_repayment_amount as number | string | null),
         coin: (updatedLoan.coin as string | null)?.trim() || 'USDC',
         trackingId: (updatedLoan.tracking_id as string | null) ?? null,
         fullyRepaid: updatedLoan.repayment_status === 'Paid',
         note: feeDiscountTeamNote(updatedLoan),
         browser: args.browser,
         userAgent: args.userAgent
      });
   } catch (err) {
      errors.push({ type: 'loan_notification', message: err instanceof Error ? err.message : String(err) });
   }
   return { errors, creditLevelUp, growth };
};

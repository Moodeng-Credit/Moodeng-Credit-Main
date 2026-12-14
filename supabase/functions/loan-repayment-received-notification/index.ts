import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { getTelegramBotSettingEnabled } from '../_shared/borrowerNotificationDelivery.ts';
import { sendEarlyRepayPlay } from '../_shared/earlyRepayPlayMessage.ts';
import { sendEmail } from '../_shared/email.ts';
import { feeDiscountBorrowerPaidView, feeDiscountLenderView, feeDiscountSides } from '../_shared/feeDiscountAmount.ts';
import { withFeeDiscount } from '../_shared/feeDiscountRows.ts';
import { sendIdTelegramTo } from '../_shared/idTrack.ts';
import { isServerCaller } from '../_shared/internalAuth.ts';
import {
   buildLenderRepaymentEmail,
   buildLenderRepaymentTelegram,
   buildLoanNotificationEmail,
   buildRepaymentTeamFeedMessage,
   LoanNotificationType
} from '../_shared/loanNotifications.ts';
import { isPlaceholderEmail } from '../_shared/placeholderEmail.ts';
import { sendPushToUser } from '../_shared/pushDelivery.ts';
import { buildRepaymentReceivedPushPayload } from '../_shared/pushMessages.ts';
import { sendRepayCheckIn } from '../_shared/repayCheckIn.ts';
import { postRepayNextLoanRead } from '../_shared/repayNextLoanRead.ts';
import { loadGraceTeamLines, loadRewardTiming, repaidTimingLines } from '../_shared/rewardTiming.ts';
import { postLoanRepaidToTeam } from '../_shared/teamLoanFeed.ts';
import { postTeamDueAfterRepay } from '../_shared/teamLoansDueRows.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { calculateTrustPointRewardDelta, markLoansUnpaid } from '../_shared/trustPointRewards.ts';
import type { TrustPointMilestoneDefinition, TrustPointRewardLoan } from '../_shared/trustPointRewards.ts';
import { loadRewardUnits } from '../_shared/voucherRewardsMode.ts';

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

type SupabaseClient = any;
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
type MilestoneCompletionRow = { milestone_id: string; completed_at: string };

const hasNotificationBeenSent = async (
   supabase: SupabaseClient,
   payload: { loanId: string; userId: string; type: LoanNotificationType }
) => {
   const { data } = await supabase
      .from('loan_notifications')
      .select('id')
      .eq('loan_id', payload.loanId)
      .eq('user_id', payload.userId)
      .eq('notification_type', payload.type)
      .maybeSingle();

   return Boolean(data);
};

const getSetting = async (supabase: SupabaseClient, key: string): Promise<string | undefined> => {
   const { data } = await supabase.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return data?.value as string | undefined;
};

// Same operator group the new-request feed posts to (team_group_chat_id / TEAM_TELEGRAM_CHAT_ID).
const getTeamChatId = async (supabase: SupabaseClient): Promise<string | undefined> =>
   (await getSetting(supabase, 'team_group_chat_id')) ?? Deno.env.get('TEAM_TELEGRAM_CHAT_ID');

const getLenderDirectNotificationsEnabled = async (supabase: SupabaseClient) => {
   const envValue = Deno.env.get('LENDER_TELEGRAM_NOTIFICATIONS_ENABLED') ?? Deno.env.get('TELEGRAM_DIRECT_MESSAGES_ENABLED');
   if (envValue) {
      return envValue === 'true';
   }

   return getTelegramBotSettingEnabled(supabase, 'lender_direct_notifications_enabled');
};

const loadTrustPointRewardData = async (supabase: SupabaseClient, borrowerId: string, paidAt: Date) => {
   const { data: loans, error: loansError } = await supabase
      .from('loans')
      .select(
         'id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, due_date, funded_at, lender_user_id, loan_status, repayment_status, repaid_at, refunded_at, is_test, due_timezone, credit_limit_at_repayment, updated_at'
      )
      .eq('borrower_user_id', borrowerId);

   if (loansError) {
      throw new Error(loansError.message);
   }

   const { data: completions, error: completionsError } = await supabase
      .from('user_milestone_completions')
      .select('milestone_id, completed_at')
      .eq('user_id', borrowerId);

   if (completionsError) {
      throw new Error(completionsError.message);
   }

   const { data: milestoneDefinitions, error: milestoneDefinitionsError } = await supabase
      .from('milestone_definitions')
      .select('id, points_awarded, is_active')
      .eq('is_active', true);

   if (milestoneDefinitionsError) {
      throw new Error(milestoneDefinitionsError.message);
   }

   const completionRows = (completions ?? []) as MilestoneCompletionRow[];

   return {
      loans: (loans ?? []) as TrustPointRewardLoan[],
      completedMilestoneIdsBeforePayment: new Set(
         completionRows
            .filter((completion) => new Date(completion.completed_at).getTime() < paidAt.getTime())
            .map((completion) => completion.milestone_id)
      ),
      milestoneDefinitions: (milestoneDefinitions ?? []) as TrustPointMilestoneDefinition[]
   };
};

serve(async (req) => {
   if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
   }

   if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
   }

   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   // Server only (confirm-loan-payment / Indonesia repayments invoke this with the service-role key).
   if (!(await isServerCaller(supabase, req))) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders });
   }

   // feeDiscountLenderNote: the hourly job's "tell the lender now" for a discounted loan whose top-up is still on its way.
   // feeDiscountLenderOnly: a second look for the lender only (the borrower's email and the team posts were
   // handled by the first run, which may still be in flight).
   const { loanId, feeDiscountLenderNote, feeDiscountLenderOnly } = await req.json().catch(() => ({}));
   const lenderOnly = feeDiscountLenderOnly === true;

   if (!loanId) {
      return new Response(JSON.stringify({ error: 'loanId is required' }), { status: 400, headers: corsHeaders });
   }

   const { data: loanRow, error: loanError } = await supabase.from('loans').select('*').eq('id', loanId).maybeSingle();
   // The fee discount lives in loan_fee_discounts (team only), merged on under its old names.
   const loan = await withFeeDiscount(supabase, loanRow);

   if (loanError) {
      return new Response(JSON.stringify({ error: loanError.message }), { status: 500, headers: corsHeaders });
   }

   if (!loan) {
      return new Response(JSON.stringify({ error: 'Loan not found' }), { status: 404, headers: corsHeaders });
   }

   if (loan.repayment_status !== 'Paid') {
      return new Response(JSON.stringify({ error: 'Loan is not fully repaid' }), { status: 400, headers: corsHeaders });
   }

   if (!loan.borrower_user_id) {
      return new Response(JSON.stringify({ error: 'Loan borrower is missing' }), { status: 400, headers: corsHeaders });
   }

   const { data: borrower, error: borrowerError } = await supabase
      .from('users')
      .select(
         'id, username, display_name, telegram_username, email, cs, is_world_id, is_didit, chat_id, market, preferred_locale, facebook_name, facebook_profile_url'
      )
      .eq('id', loan.borrower_user_id)
      .maybeSingle();

   if (borrowerError) {
      return new Response(JSON.stringify({ error: borrowerError.message }), { status: 500, headers: corsHeaders });
   }

   if (!borrower) {
      return new Response(JSON.stringify({ error: 'Borrower not found' }), { status: 404, headers: corsHeaders });
   }

   const { data: lender, error: lenderError } = loan.lender_user_id
      ? await supabase
           .from('users')
           .select('id, username, telegram_username, email, chat_id, notif_push, notif_transaction_activity')
           .eq('id', loan.lender_user_id)
           .maybeSingle()
      : { data: null, error: null };

   if (lenderError) {
      return new Response(JSON.stringify({ error: lenderError.message }), { status: 500, headers: corsHeaders });
   }

   if (!borrower?.email && !lender) {
      return new Response(JSON.stringify({ error: 'Repayment notification target not found' }), { status: 404, headers: corsHeaders });
   }

   const { data: trustPoints } = await supabase.from('user_trust_points').select('points_total').eq('user_id', borrower.id).maybeSingle();

   const borrowerPayload = {
      ...borrower,
      trust_points_total: trustPoints?.points_total ?? 0
   };

   // Indonesia track: the borrower hears on Telegram (Bahasa), whatever their email looks like.
   const idTrack = borrower?.market === 'ID';
   const borrowerAlreadySent =
      !lenderOnly && (borrower?.email || idTrack)
         ? await hasNotificationBeenSent(supabase, { loanId: loan.id, userId: borrower.id, type: 'repayment_received' })
         : true;
   // Fee discount (spec 6k). The borrower paid total − discount; the reserve sends the rest to the lender.
   //   borrower: is told what THEY paid, with the discount line;
   //   lender:   is told once our part has landed (the full amount). While it is still on its way the notice
   //             waits; after 10 minutes the hourly job asks again with feeDiscountLenderNote and the lender
   //             hears "$21 received, $1 on its way". No discount on the loan = nothing here changes.
   const feeDiscount = feeDiscountSides(loan);
   const lenderWaitsForTopUp = feeDiscount?.state === 'top_up_pending' && feeDiscountLenderNote !== true;
   const borrowerLoan = feeDiscountBorrowerPaidView(loan);
   const lenderLoan = feeDiscountLenderView(loan);
   if (feeDiscount && !lenderWaitsForTopUp) {
      // This run tells the lender (or finds they were told): the hourly job need not ask again.
      await supabase.rpc('fee_discount_stamp', { p_loan_id: loan.id, p_what: 'lender_notified' }).then(
         () => undefined,
         () => undefined
      );
   }
   const lenderAlreadySent =
      lender?.id && !lenderWaitsForTopUp
         ? await hasNotificationBeenSent(supabase, { loanId: loan.id, userId: lender.id, type: 'repayment_received' })
         : true;

   // Team-group repayment feed. Runs independently of the borrower/lender DMs (and before their
   // early-return below) so the operator group always gets exactly one "loan repaid" post per loan.
   // Idempotency keyed on (loan, borrower, 'repayment_team_feed'); a Telegram failure here must not
   // block the borrower/lender notifications, so it's isolated in its own try/catch.
   let teamFeedSent = false;
   try {
      const teamFeedEnabled = (await getSetting(supabase, 'repayment_team_feed_enabled')) === 'true';
      const teamChatId = await getTeamChatId(supabase);
      const teamAlreadySent = await hasNotificationBeenSent(supabase, {
         loanId: loan.id,
         userId: borrower.id,
         type: 'repayment_team_feed'
      });
      if (teamFeedEnabled && teamChatId && !teamAlreadySent && !lenderOnly) {
         const { text: feedText, actionUrl } = buildRepaymentTeamFeedMessage(loan, borrower, lender);
         // How long they held it; before the halfway day it earns no voucher, and the team can unlock it.
         const unlockHandle = borrower.username && !/\s/.test(borrower.username) ? `@${borrower.username}` : borrower.id;
         // Food voucher or Pandesal for this borrower (never throws: any failure = the voucher wording).
         const pandesal = (await loadRewardUnits(supabase, [borrower.id])).get(borrower.id)?.kind === 'pandesal';
         const timingLines = repaidTimingLines(await loadRewardTiming(supabase, loan.id), unlockHandle, pandesal);
         // Paid late but within the 48-hour grace (the growth step ran before this card): half step.
         const graceLines = await loadGraceTeamLines(supabase, loan.id);
         const text = [feedText, ...timingLines, ...graceLines].join('\n');
         const card = await sendTelegramMessage(teamChatId, text, {
            inlineKeyboard: [[{ text: 'View loan', url: actionUrl }]]
         });
         await supabase
            .from('loan_notifications')
            .insert({ loan_id: loan.id, user_id: borrower.id, notification_type: 'repayment_team_feed' });
         teamFeedSent = true;
         // DeepSeek "ready for the next loan?" read, as a reply under the card. Runs after the response
         // so the borrower/lender messages aren't held up by the AI call.
         if (!loan.is_test) {
            const replyTo = (card as { message_id?: number } | null)?.message_id;
            const work = postRepayNextLoanRead(supabase, loan, teamChatId, replyTo);
            if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
            else await work;
         }
         // The loans-due list again, without them, so the team sees who is left (once per loan: only
         // when this card went out). After the response, like the read above.
         const refresh = postTeamDueAfterRepay(supabase, loan, borrower).then((result) => console.log('loans-due refresh:', result));
         if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(refresh);
         else await refresh;
      }
   } catch (teamFeedError) {
      console.error('repayment team feed failed', teamFeedError instanceof Error ? teamFeedError.message : teamFeedError);
   }

   if (!lenderOnly) await postLoanRepaidToTeam(supabase, loan.id);

   // "Is everything okay?" on Messenger after a 2nd early repay in 30 days (switch repay_check_in, default
   // off: one settings read, nothing sent). Own try/catch inside; never blocks the messages below.
   // Not on the fee discount's lender-only second look: the first run asks, and it may still be in flight.
   // "Repaid early 🎉 ... play to grow" on Messenger when this repayment was too early to grow the limit and earned
   // no raise (switch early_repay_play_msg; once per loan). Not right after the check-in above (one message is enough).
   if (!loan.is_test && !lenderOnly) {
      const checkIn = await sendRepayCheckIn(supabase, loan.id);
      console.log('repay-check-in:', checkIn);
      if (checkIn !== 'sent') console.log('early-repay-play:', await sendEarlyRepayPlay(supabase, loan.id));
   }

   if (borrowerAlreadySent && lenderAlreadySent) {
      return new Response(JSON.stringify({ message: 'Notification already sent', teamFeedSent }), { status: 200, headers: corsHeaders });
   }

   let emailSent = false;
   let telegramSent = false;
   let pushSent = false;
   const notificationRows: Array<{ loan_id: string; user_id: string; notification_type: LoanNotificationType }> = [];

   // A made-up address (Telegram/LINE/phone sign-up) can't be emailed; this send isn't in a try/catch.
   if (borrower?.email && !isPlaceholderEmail(borrower.email) && !borrowerAlreadySent) {
      const parsedPaidAt = loan.updated_at ? new Date(loan.updated_at) : new Date();
      const paidAt = Number.isNaN(parsedPaidAt.getTime()) ? new Date() : parsedPaidAt;
      const trustPointRewardData = await loadTrustPointRewardData(supabase, borrower.id, paidAt);
      const trustPointsReward = calculateTrustPointRewardDelta({
         beforeLoans: markLoansUnpaid(trustPointRewardData.loans, [loan.id]),
         afterLoans: trustPointRewardData.loans,
         user: borrower,
         milestoneDefinitions: trustPointRewardData.milestoneDefinitions,
         completedMilestoneIds: trustPointRewardData.completedMilestoneIdsBeforePayment,
         referenceDate: paidAt
      });

      const { subject, text, html } = buildLoanNotificationEmail('repayment_received', borrowerLoan, {
         ...borrowerPayload,
         trust_points_reward: trustPointsReward,
         trust_points_reward_kind: 'earned'
      });

      await sendEmail(borrowerPayload.email, subject, text, html);
      emailSent = true;
      notificationRows.push({
         loan_id: loan.id,
         user_id: borrower.id,
         notification_type: 'repayment_received'
      });
   }

   let idTelegramSent = false;
   if (idTrack && !borrowerAlreadySent) {
      idTelegramSent = await sendIdTelegramTo(borrower, 'repaid', {
         amount: loan.repaid_amount ?? loan.total_repayment_amount,
         amountIdr: loan.repay_idr ?? null
      });
      // Recorded once per loan, like the email (which a Telegram sign-up's placeholder address never gets).
      if (idTelegramSent && !emailSent) {
         notificationRows.push({ loan_id: loan.id, user_id: borrower.id, notification_type: 'repayment_received' });
      }
   }

   const lenderTelegramEnabled = await getLenderDirectNotificationsEnabled(supabase);
   if (lender?.chat_id && lenderTelegramEnabled && !lenderAlreadySent) {
      const { text, actionUrl } = buildLenderRepaymentTelegram(lenderLoan, lender, borrower);
      await sendTelegramMessage(lender.chat_id, text, {
         inlineKeyboard: [[{ text: 'Open Dashboard', url: actionUrl }]]
      });
      telegramSent = true;
      notificationRows.push({
         loan_id: loan.id,
         user_id: lender.id,
         notification_type: 'repayment_received'
      });
   }

   // "X USDC repaid to you" on the lender's phone. Recorded like the Telegram DM (once per loan), so a
   // lender without Telegram still isn't pinged twice.
   if (lender?.id && lender.notif_push !== false && !lenderAlreadySent) {
      try {
         const amount = Number(lenderLoan.repaid_amount ?? lenderLoan.total_repayment_amount ?? 0);
         const result = await sendPushToUser(supabase, lender.id, (locale) => buildRepaymentReceivedPushPayload({ amount }, locale), {
            urgency: 'normal'
         });
         pushSent = result.sent > 0;
         if (pushSent && !telegramSent) {
            notificationRows.push({ loan_id: loan.id, user_id: lender.id, notification_type: 'repayment_received' });
         }
      } catch (error) {
         console.error('Lender repayment push failed', error instanceof Error ? error.message : String(error));
      }
   }

   // Lender email. Telegram is opt-in and web push only reaches a device that's awake, so a lender with
   // neither (most of them) used to hear nothing at all when they got paid back.
   let lenderEmailSent = false;
   if (lender?.email && lender.notif_transaction_activity !== false && !lenderAlreadySent) {
      try {
         const { subject, text, html } = buildLenderRepaymentEmail(lenderLoan, lender, borrower);
         await sendEmail(lender.email, subject, text, html);
         lenderEmailSent = true;
         if (!telegramSent && !pushSent) {
            notificationRows.push({ loan_id: loan.id, user_id: lender.id, notification_type: 'repayment_received' });
         }
      } catch (error) {
         console.error('Lender repayment email failed', error instanceof Error ? error.message : String(error));
      }
   }

   if (!emailSent && !telegramSent && !pushSent && !lenderEmailSent && !idTelegramSent) {
      return new Response(JSON.stringify({ message: 'No eligible borrower/lender target', teamFeedSent }), {
         status: 200,
         headers: corsHeaders
      });
   }

   if (notificationRows.length) {
      const { error: insertError } = await supabase.from('loan_notifications').insert(notificationRows);

      if (insertError) {
         return new Response(JSON.stringify({ error: insertError.message }), { status: 500, headers: corsHeaders });
      }
   }

   return new Response(
      JSON.stringify({ message: 'Notification sent', emailSent, telegramSent, pushSent, lenderEmailSent, teamFeedSent, idTelegramSent }),
      { status: 200, headers: corsHeaders }
   );
});

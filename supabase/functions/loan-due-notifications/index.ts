import { askToPay } from '../_shared/paidScammerHold.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   getBorrowerTelegramNotificationsEnabled,
   isPlaceholderEmail,
   sendBorrowerLoanNotification
} from '../_shared/borrowerNotificationDelivery.ts';
import { feeDiscountView } from '../_shared/feeDiscountAmount.ts';
import { withFeeDiscounts } from '../_shared/feeDiscountRows.ts';
import { sumRemainingIdr } from '../_shared/fxRates.ts';
import { dueDayBounds, loanTimezone, localHour, QUIET_HOURS_END, resolveTimezone } from '../_shared/loanDeadline.ts';
import { loadBorrowerTimezones, postDueTeamFeed } from '../_shared/loanDueTeamFeed.ts';
import {
   getLoanOutstandingAmount,
   getReminderWindows,
   LoanNotificationLoan,
   LoanNotificationRecipient,
   LoanNotificationType
} from '../_shared/loanNotifications.ts';
import { loadPushSubscriptions } from '../_shared/pushDelivery.ts';
import { reminderRowCounts, reminderView, type ScheduleView } from '../_shared/repaymentSchedule.ts';
import { maybeCallNudge } from '../_shared/callQueue.ts';
import { loadReminderAnswerPeople, sendFromHour } from '../_shared/reminderAnswerWords.ts';
import { parseRepayRewardPreview, type RepayRewardPreview } from '../_shared/repayReward.ts';
import { postUpcomingDueDigest } from '../_shared/teamLoanFeed.ts';
import { calculateTrustPointRewardDelta, markLoansRepaid } from '../_shared/trustPointRewards.ts';
import type { TrustPointMilestoneDefinition, TrustPointRewardLoan, TrustPointRewardUser } from '../_shared/trustPointRewards.ts';
import { loadRewardUnits } from '../_shared/voucherRewardsMode.ts';

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

type SupabaseClient = any;

type BorrowerRecord = LoanNotificationRecipient & TrustPointRewardUser & { id: string };
type TrustPointRow = { user_id: string; points_total: number | string | null };
type MilestoneCompletionRow = { user_id: string; milestone_id: string };
type SentLoanNotificationRow = { loan_id: string };

type TrustPointRewardContext = {
   /** What paying on time is worth per borrower (food voucher / streak). Empty if the lookup fails. */
   repayRewardByBorrowerId: Map<string, RepayRewardPreview>;
   loansByBorrowerId: Map<string, TrustPointRewardLoan[]>;
   completedMilestoneIdsByBorrowerId: Map<string, Set<string>>;
   milestoneDefinitions: TrustPointMilestoneDefinition[];
};

const getRequestSecret = (req: Request) => {
   const authorization = req.headers.get('Authorization') ?? '';
   const bearerToken = authorization.replace(/^Bearer\s+/i, '').trim();
   return bearerToken || req.headers.get('x-notification-secret');
};

const authorizeInternalRequest = async (supabase: SupabaseClient, req: Request) => {
   const requestSecret = getRequestSecret(req);
   if (!requestSecret) {
      return { authorized: false, status: 401, error: 'Unauthorized' };
   }

   const expectedSecret = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('TELEGRAM_NOTIFICATION_SECRET');
   if (expectedSecret && requestSecret === expectedSecret) {
      return { authorized: true, status: 200, error: null };
   }

   const { data, error } = await supabase.rpc('verify_internal_notification_secret', { candidate: requestSecret });
   if (error) {
      return { authorized: false, status: 500, error: error.message };
   }

   if (data !== true) {
      return { authorized: false, status: 401, error: 'Unauthorized' };
   }

   return { authorized: true, status: 200, error: null };
};

const loadBorrowers = async (supabase: SupabaseClient, userIds: string[]): Promise<Map<string, BorrowerRecord>> => {
   if (!userIds.length) {
      return new Map<string, BorrowerRecord>();
   }

   const { data, error } = await supabase
      .from('users')
      .select(
         'id, username, telegram_username, email, cs, is_world_id, is_didit, chat_id, notif_transaction_activity, notif_push, messenger_psid, whatsapp_contact_id, notif_whatsapp, viber_number, notif_viber, market, preferred_locale'
      )
      .in('id', userIds);

   if (error || !data) {
      throw new Error(error?.message ?? 'Failed to load borrowers');
   }

   const { data: trustPoints, error: trustPointsError } = await supabase
      .from('user_trust_points')
      .select('user_id, points_total')
      .in('user_id', userIds);

   if (trustPointsError) {
      throw new Error(trustPointsError.message);
   }

   const trustPointRows = (trustPoints ?? []) as TrustPointRow[];
   const borrowerRows = data as BorrowerRecord[];
   const trustPointsByUserId = new Map(trustPointRows.map((row) => [row.user_id, row.points_total]));

   return new Map<string, BorrowerRecord>(
      borrowerRows.map((borrower) => [
         borrower.id,
         {
            ...borrower,
            trust_points_total: trustPointsByUserId.get(borrower.id) ?? 0
         }
      ])
   );
};

const loadTrustPointRewardContext = async (supabase: SupabaseClient, userIds: string[]): Promise<TrustPointRewardContext> => {
   if (!userIds.length) {
      return {
         repayRewardByBorrowerId: new Map(),
         loansByBorrowerId: new Map(),
         completedMilestoneIdsByBorrowerId: new Map(),
         milestoneDefinitions: []
      };
   }

   const { data: loans, error: loansError } = await supabase
      .from('loans')
      .select(
         'id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, due_date, funded_at, lender_user_id, loan_status, repayment_status, repaid_at, refunded_at, is_test, due_timezone, credit_limit_at_repayment, updated_at'
      )
      .in('borrower_user_id', userIds);

   if (loansError) {
      throw new Error(loansError.message);
   }

   const { data: completions, error: completionsError } = await supabase
      .from('user_milestone_completions')
      .select('user_id, milestone_id')
      .in('user_id', userIds);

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

   const loansByBorrowerId = new Map<string, TrustPointRewardLoan[]>();
   for (const loan of (loans ?? []) as TrustPointRewardLoan[]) {
      if (!loan.borrower_user_id) {
         continue;
      }

      const borrowerLoans = loansByBorrowerId.get(loan.borrower_user_id) ?? [];
      borrowerLoans.push(loan);
      loansByBorrowerId.set(loan.borrower_user_id, borrowerLoans);
   }

   const completedMilestoneIdsByBorrowerId = new Map<string, Set<string>>();
   for (const completion of (completions ?? []) as MilestoneCompletionRow[]) {
      const completedIds = completedMilestoneIdsByBorrowerId.get(completion.user_id) ?? new Set<string>();
      completedIds.add(completion.milestone_id);
      completedMilestoneIdsByBorrowerId.set(completion.user_id, completedIds);
   }

   // The reward line is a nice-to-have: a failed lookup must never stop the reminders themselves.
   const repayRewardByBorrowerId = new Map<string, RepayRewardPreview>();
   const { data: previews, error: previewsError } = await supabase.rpc('repay_reward_previews', { p_user_ids: userIds });
   if (previewsError) {
      console.error('[loan-due-notifications] repay_reward_previews failed', previewsError.message);
   }
   // Food voucher or Pandesal: the same switch as the screens (voucher_rewards); any failure = food voucher text.
   const rewardUnits = await loadRewardUnits(supabase, userIds);
   for (const row of (previews ?? []) as Array<{ user_id: string; preview: unknown }>) {
      const preview = parseRepayRewardPreview(row.preview);
      const unit = rewardUnits.get(row.user_id);
      if (preview) repayRewardByBorrowerId.set(row.user_id, unit ? { ...preview, unit } : preview);
   }

   return {
      repayRewardByBorrowerId,
      loansByBorrowerId,
      completedMilestoneIdsByBorrowerId,
      milestoneDefinitions: (milestoneDefinitions ?? []) as TrustPointMilestoneDefinition[]
   };
};

const loadSentLoanIds = async (
   supabase: SupabaseClient,
   payload: { loanIds: string[]; userId: string; type: LoanNotificationType; countAfterByLoanId?: Map<string, string | null | undefined> }
) => {
   if (!payload.loanIds.length) {
      return new Set<string>();
   }

   const { data, error } = await supabase
      .from('loan_notifications')
      .select('loan_id, email_sent_at')
      .in('loan_id', payload.loanIds)
      .eq('user_id', payload.userId)
      .eq('notification_type', payload.type);

   if (error) {
      throw new Error(error.message);
   }

   // Split loans: a reminder sent for an earlier payment doesn't count for the next one.
   return new Set(
      ((data ?? []) as Array<SentLoanNotificationRow & { email_sent_at?: string | null }>)
         .filter((item) => reminderRowCounts(item.email_sent_at, payload.countAfterByLoanId?.get(item.loan_id)))
         .map((item) => item.loan_id)
   );
};

const recordNotification = async (supabase: SupabaseClient, borrowerId: string, type: LoanNotificationType, loanIds: string[]) => {
   if (!loanIds.length) {
      return;
   }

   // These loans were pending, so any row already here is an earlier payment's (split loans). The unique
   // index (loan, user, type) would refuse the new row, leaving the reminder unrecorded and re-sent every run.
   const { error: clearError } = await supabase
      .from('loan_notifications')
      .delete()
      .in('loan_id', loanIds)
      .eq('user_id', borrowerId)
      .eq('notification_type', type);
   if (clearError) {
      throw new Error(clearError.message);
   }

   const { error } = await supabase.from('loan_notifications').insert(
      loanIds.map((loanId) => ({
         loan_id: loanId,
         user_id: borrowerId,
         notification_type: type
      }))
   );

   if (error) {
      throw new Error(error.message);
   }
};

const formatHoursAsDueLabel = (hours: number) => {
   if (hours > 0 && hours % 24 === 0) {
      const days = hours / 24;
      return `${days} ${days === 1 ? 'day' : 'days'}`;
   }

   return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};

const getNextDueDate = (loans: Array<LoanNotificationLoan & { id: string }>) =>
   loans
      .map((loan) => loan.due_date)
      .filter((dueDate): dueDate is string => Boolean(dueDate))
      .sort((first, second) => new Date(first).getTime() - new Date(second).getTime())[0] ?? null;

const notifyBorrower = async (
   supabase: SupabaseClient,
   borrower: BorrowerRecord,
   loans: Array<LoanNotificationLoan & { id: string }>,
   type: LoanNotificationType,
   dueLabel: string,
   rewardContext: TrustPointRewardContext,
   referenceDate: Date,
   telegramEnabled: boolean,
   /** Switch reminder_answers on for them: "Can't pay on time?" closes the reminder (borrowerNotificationDelivery.ts). */
   reminderAnswers = false
) => {
   const loanIds = loans.map((loan) => loan.id);
   const countAfterByLoanId = new Map(loans.map((loan) => [loan.id, (loan as ScheduleView<typeof loan>).reminders_count_after]));
   const sentLoanIds = await loadSentLoanIds(supabase, { loanIds, userId: borrower.id, type, countAfterByLoanId });
   const pendingLoans = loans.filter((loan) => !sentLoanIds.has(loan.id));

   if (!pendingLoans.length) {
      return false;
   }

   const aggregate = {
      count: pendingLoans.length,
      totalAmount: pendingLoans.reduce((sum, loan) => sum + getLoanOutstandingAmount(loan), 0),
      dueLabel,
      nextDueDate: getNextDueDate(pendingLoans),
      // Indonesia rupiah peg: rupiah left (only when every loan here is pegged).
      totalIdr: sumRemainingIdr(pendingLoans),
      // Food vouchers are for the Philippines: Indonesian borrowers get no reward line.
      reward: (borrower as any).market === 'ID' ? null : (rewardContext.repayRewardByBorrowerId.get(borrower.id) ?? null)
   };
   const borrowerLoans = rewardContext.loansByBorrowerId.get(borrower.id) ?? [];
   const trustPointsReward = calculateTrustPointRewardDelta({
      beforeLoans: borrowerLoans,
      afterLoans: markLoansRepaid(
         borrowerLoans,
         pendingLoans.map((loan) => loan.id),
         referenceDate
      ),
      user: borrower,
      milestoneDefinitions: rewardContext.milestoneDefinitions,
      completedMilestoneIds: rewardContext.completedMilestoneIdsByBorrowerId.get(borrower.id),
      referenceDate
   });

   const delivery = await sendBorrowerLoanNotification(
      type,
      null,
      {
         ...borrower,
         trust_points_reward: trustPointsReward,
         trust_points_reward_kind: 'potential'
      },
      aggregate,
      {
         telegramEnabled,
         notifEnabled: (borrower as any).notif_transaction_activity !== false,
         // Push for the ≤24h final reminder ("due tomorrow") and the same-day
         // "due today" nudge — the moments the borrower actually needs to act on.
         // Not the ≤72h urgent one. Email and Telegram still go out at every
         // window as before; only the lock-screen interruption is gated here.
         push: type === 'final_reminder' || type === 'due_today' ? { supabase, userId: borrower.id } : undefined,
         reminderAnswers
      }
   );

   // A push that landed counts as delivered on its own, so a borrower who has the
   // app on their phone but no email on file still gets the reminder recorded —
   // otherwise the hourly cron would re-send it every hour.
   if (
      !delivery.emailSent &&
      !delivery.telegramSent &&
      !delivery.pushSent &&
      !delivery.messengerSent &&
      !delivery.whatsappSent &&
      !delivery.viberQueued
   ) {
      return false;
   }

   await recordNotification(
      supabase,
      borrower.id,
      type,
      pendingLoans.map((loan) => loan.id)
   );

   return true;
};

serve(async (req) => {
   if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
   }

   if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
   }

   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
   const authorization = await authorizeInternalRequest(supabase, req);
   if (!authorization.authorized) {
      return new Response(JSON.stringify({ error: authorization.error }), {
         status: authorization.status,
         headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
   }

   const body = await req.json().catch(() => ({}));
   const urgentReminderHours = Number.parseInt(Deno.env.get('URGENT_REMINDER_HOURS') ?? `${body.urgentReminderHours ?? 72}`, 10);
   const finalReminderHours = Number.parseInt(Deno.env.get('FINAL_REMINDER_HOURS') ?? `${body.finalReminderHours ?? 24}`, 10);
   const referenceDate = body.referenceDate ? new Date(body.referenceDate) : new Date();

   const { data: loanRows, error } = await supabase
      .from('loans')
      .select('*' /* the fee discount is merged on below (loan_fee_discounts) */)
      .eq('loan_status', 'Lent')
      .in('repayment_status', ['Unpaid', 'Partial'])
      // Test loans don't get borrower reminders or team posts.
      .or('is_test.is.null,is_test.eq.false')
      .not('due_date', 'is', null);

   if (error) {
      return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
   }

   // Split loans (2 payments) are reminded about their next payment: its day and its amount.
   const loans = (await withFeeDiscounts(supabase, (loanRows ?? []).filter(askToPay))).map((loan) => reminderView(feeDiscountView(loan))); // fee discount: the borrower's side

   const borrowerIds = Array.from(new Set((loans ?? []).map((loan) => loan.borrower_user_id).filter(Boolean))) as string[];
   const borrowers = await loadBorrowers(supabase, borrowerIds);
   const timezones = await loadBorrowerTimezones(supabase, borrowerIds);
   const trustPointRewardContext = await loadTrustPointRewardContext(supabase, borrowerIds);
   const telegramEnabled = await getBorrowerTelegramNotificationsEnabled(supabase);
   // Borrowers reachable by push only — no email, no Telegram — still have to get
   // past the reachability gate below.
   const pushableBorrowerIds = new Set((await loadPushSubscriptions(supabase, borrowerIds)).keys());
   // Switch reminder_answers (off = empty): who gets "Can't pay on time?", and who works nights.
   const answerPeople = await loadReminderAnswerPeople(supabase, borrowerIds);

   const { final, urgent } = getReminderWindows(
      referenceDate,
      Number.isNaN(urgentReminderHours) ? 72 : urgentReminderHours,
      Number.isNaN(finalReminderHours) ? 24 : finalReminderHours
   );
   const urgentDueLabel = formatHoursAsDueLabel(Number.isNaN(urgentReminderHours) ? 72 : urgentReminderHours);
   const finalDueLabel = formatHoursAsDueLabel(Number.isNaN(finalReminderHours) ? 24 : finalReminderHours);

   const borrowerBuckets = new Map<
      string,
      {
         urgent: Array<LoanNotificationLoan & { id: string }>;
         final: Array<LoanNotificationLoan & { id: string }>;
         dueToday: Array<LoanNotificationLoan & { id: string }>;
      }
   >();

   for (const loan of loans ?? []) {
      if (!loan.borrower_user_id || !loan.due_date) {
         continue;
      }

      // The due day is a calendar day in the BORROWER'S timezone (see _shared/loanDeadline.ts), not
      // midnight UTC: read as an instant, the stored date is already morning in Manila and Bangkok.
      // The zone saved on the loan when it was posted; older loans fall back to the borrower's.
      const zone = loanTimezone(loan, timezones.get(loan.borrower_user_id) ?? resolveTimezone(null, null));
      const { start: dueStart, end: dueEnd } = dueDayBounds(loan.due_date, zone);

      // "Due today" wins over the ≤24h final window, so a borrower whose due day has begun gets a
      // gentle same-day nudge rather than a repeat of the "due tomorrow" final. Once the day is
      // over, the overdue cron takes the loan.
      const isDueToday = referenceDate.getTime() >= dueStart.getTime() && referenceDate.getTime() < dueEnd.getTime();
      const isFinalWindow = !isDueToday && dueStart.getTime() >= final.start.getTime() && dueStart.getTime() <= final.end.getTime();
      const isUrgentWindow = !isDueToday && dueStart.getTime() > urgent.start.getTime() && dueStart.getTime() <= urgent.end.getTime();

      if (!isDueToday && !isFinalWindow && !isUrgentWindow) {
         continue;
      }

      const bucket = borrowerBuckets.get(loan.borrower_user_id) ?? { urgent: [], final: [], dueToday: [] };
      if (isDueToday) {
         bucket.dueToday.push(loan);
      } else if (isFinalWindow) {
         bucket.final.push(loan);
      } else if (isUrgentWindow) {
         bucket.urgent.push(loan);
      }

      borrowerBuckets.set(loan.borrower_user_id, bucket);
   }

   let sentCount = 0;
   let failedCount = 0;

   for (const [borrowerId, bucket] of borrowerBuckets.entries()) {
      const borrower = borrowers.get(borrowerId);
      if (!borrower) {
         continue;
      }

      // Never wake someone at 3 AM: hold until their local morning. Nothing is recorded, so the
      // next hourly run picks it up.
      // Night shift (the reach card, switch reminder_answers): hold until 17:00 their time instead.
      const answers = answerPeople.get(borrowerId);
      if (localHour(referenceDate, timezones.get(borrowerId) ?? resolveTimezone(null, null)) < sendFromHour(QUIET_HOURS_END, answers?.night === true)) {
         continue;
      }

      // Reachable on at least one channel. Push counts, so a borrower with the
      // app on their phone but no email or Telegram on file still gets reminded.
      // Messenger counts as a channel too (same as the overdue job), so Messenger-only borrowers get reminders.
      if (
         (!borrower.email || isPlaceholderEmail(borrower.email)) &&
         !borrower.chat_id &&
         !borrower.messenger_psid &&
         !borrower.whatsapp_contact_id &&
         !borrower.viber_number &&
         !pushableBorrowerIds.has(borrowerId)
      ) {
         continue;
      }

      // "Due within N days", measured to the real deadline (end of the soonest due day in their zone),
      // not the fixed reminder window: a short loan entering the window early, or a final reminder
      // sent the day before, no longer says "3 days" / "24 hours" when that isn't true.
      const dueWithin = (loans: Array<{ due_date?: string | null; due_timezone?: string | null }>, fallback: string) => {
         const zone = timezones.get(borrowerId) ?? resolveTimezone(null, null);
         const ends = loans
            .filter((loan) => loan.due_date)
            .map((loan) => dueDayBounds(loan.due_date as string, loanTimezone(loan, zone)).end.getTime());
         if (!ends.length) return fallback;
         const days = Math.max(1, Math.ceil((Math.min(...ends) - referenceDate.getTime()) / (24 * 60 * 60 * 1000)));
         return `${days} ${days === 1 ? 'day' : 'days'}`;
      };

      // One borrower's delivery failure must not abort the run for everyone after them. An
      // unrecorded reminder is simply retried on the next hourly run.
      try {
         if (bucket.urgent.length) {
            const wasSent = await notifyBorrower(
               supabase,
               borrower,
               bucket.urgent,
               'urgent_reminder',
               dueWithin(bucket.urgent, urgentDueLabel),
               trustPointRewardContext,
               referenceDate,
               telegramEnabled,
               answers?.on === true
            );
            if (wasSent) {
               sentCount += 1;
            }
         }

         if (bucket.final.length) {
            const wasSent = await notifyBorrower(
               supabase,
               borrower,
               bucket.final,
               'final_reminder',
               dueWithin(bucket.final, finalDueLabel),
               trustPointRewardContext,
               referenceDate,
               telegramEnabled,
               answers?.on === true
            );
            if (wasSent) {
               sentCount += 1;
            }
         }

         if (bucket.dueToday.length) {
            const wasSent = await notifyBorrower(
               supabase,
               borrower,
               bucket.dueToday,
               'due_today',
               'today',
               trustPointRewardContext,
               referenceDate,
               telegramEnabled,
               answers?.on === true
            );
            if (wasSent) {
               sentCount += 1;
            }
         }
      } catch (error) {
         failedCount += 1;
         console.error('Due reminder failed for borrower', {
            borrowerId,
            error: error instanceof Error ? error.message : String(error)
         });
      }
   }

   // Tell the team about everything due today, once per loan and whether or not the borrower was
   // reachable. Same local-morning gate as the borrower reminders.
   const dueTodayLoans = Array.from(borrowerBuckets.entries())
      .filter(([borrowerId]) => localHour(referenceDate, timezones.get(borrowerId) ?? resolveTimezone(null, null)) >= QUIET_HOURS_END)
      .flatMap(([, bucket]) => bucket.dueToday);
   const announced = await postDueTeamFeed(
      supabase,
      'team_due_today',
      dueTodayLoans as Parameters<typeof postDueTeamFeed>[2],
      new Map(Array.from(borrowers.entries()).map(([id, borrower]) => [id, borrower.username ?? null])),
      timezones,
      referenceDate
   );

   // #loans: once a day, everything coming due in the next 3 days.
   const digestLoans = await postUpcomingDueDigest(supabase, referenceDate);

   // 📞 "Call today" page (switch call_queue): from 15:00 Manila, once a day, the calls still not made. Outside 15:00–17:59
   // nothing is read; switch off = one cached setting read. A run with a referenceDate (by hand, dry run) only counts.
   const callNudge = await maybeCallNudge(supabase, referenceDate, Boolean(body.referenceDate));

   return new Response(
      JSON.stringify({
         message: 'Notifications processed',
         sent: sentCount,
         failed: failedCount,
         teamAnnounced: announced,
         digestLoans,
         ...(callNudge == null ? {} : { callNudge })
      }),
      {
         status: 200,
         headers: corsHeaders
      }
   );
});

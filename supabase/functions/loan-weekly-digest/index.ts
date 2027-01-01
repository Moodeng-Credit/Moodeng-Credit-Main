import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   getBorrowerTelegramNotificationsEnabled,
   sendBorrowerLoanNotification
} from '../_shared/borrowerNotificationDelivery.ts';
import {
   getLoanOutstandingAmount,
   LoanNotificationLoan,
   LoanNotificationRecipient
} from '../_shared/loanNotifications.ts';
import {
   calculateTrustPointRewardDelta,
   markLoansRepaid
} from '../_shared/trustPointRewards.ts';
import type {
   TrustPointMilestoneDefinition,
   TrustPointRewardLoan,
   TrustPointRewardUser
} from '../_shared/trustPointRewards.ts';

import { isInternalRequest } from '../_shared/internalAuth.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { billingLines, type DeepSeekBalance, fetchDeepSeekBalance } from '../_shared/billingAlerts.ts';
import { type AiCostSummary, aiCostLines, buildSignalReport, type SignalRow } from '../_shared/signalReport.ts';
import { bangkokDay, bangkokWeek, buildTeamLoansDue } from '../_shared/teamLoansDue.ts';
import { loadTeamDueRows } from '../_shared/teamLoansDueRows.ts';
import { sendMoneyDay } from '../_shared/moneyDay.ts';
import { callTodayText, loadCallToday } from '../_shared/reminderAnswers.ts';
import { callQueueOn, loadCallQueueCount } from '../_shared/callQueue.ts';
import { feeDiscountView } from '../_shared/feeDiscountAmount.ts';
import { withFeeDiscounts } from '../_shared/feeDiscountRows.ts';
import { buildUnsentRequestMessage, UNSENT_ADMIN_URL, UNSENT_IDLE_MINUTES, UNSENT_MAX_AGE_HOURS } from '../_shared/unsentLoanRequests.ts';
import { postFileFinds } from '../_shared/fileFindPosts.ts';
import { checkBackupCredit, checkGeminiCredit } from '../_shared/geminiCredit.ts';
import { runPaperLine } from '../_shared/paperLineApi.ts';
import { BILLS_ADMIN_URL, buildBillsText, type BillsDueRow } from '../_shared/billsDigest.ts';
import { readVaultLoansDue } from '../_shared/billsDigestRead.ts';
import { ALCHEMY_BASE_URL } from '../_shared/usdcTransfer.ts';
import { VAULT_ADDRESS } from '../_shared/vaultWatch.ts';
import { liveLessons, loadBaseRate, reviewBorrower } from '../_shared/borrowerAiReview.ts';
import { runBrainLearn } from '../_shared/aiBrainLearn.ts';
import { runUploadLearn } from '../_shared/uploadLessons.ts';
import { geminiOnly } from '../_shared/mainAi.ts';
import { type AskLink, ASK_LINK_FIELDS } from '../_shared/applicantAskWords.ts';
import { APPLICANTS_URL, applicantButtons, applicantsText, type ApplicantsDay, type BettingRow, isWaiting, postParts, rankApplicants, SORT_URL, withAsks, withBetting } from '../_shared/newApplicants.ts';
import type { Applicant } from '../_shared/newApplicantsList.ts';

// One batch of AI borrower reads: at most `limit` (default 8, max 40) and at most ~110 seconds, 3 at a
// time. Skips (returns at once) when the switch is off, unless force.
// deno-lint-ignore no-explicit-any
const runReviewBatch = async (svc: any, body: Record<string, unknown>) => {
   if (body.force !== true) {
      const { data: sw } = await svc.from('telegram_bot_settings').select('value').eq('key', 'ai_review_batch').maybeSingle();
      if (sw?.value !== 'on') return { ok: true, skipped: 'switched_off' };
   }
   const limit = Math.max(1, Math.min(40, Number(body.limit) || 8));
   const days = Math.max(1, Math.min(60, Number(body.days) || 7));
   const { data: due, error } = await svc.rpc('borrower_reviews_due', { p_limit: limit, p_days: days });
   if (error) throw new Error(error.message);
   const ids = ((due ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);
   if (body.dry === true || !ids.length) return { ok: true, due: ids.length, dry: body.dry === true };
   const [lessons, baseRate] = await Promise.all([liveLessons(svc), loadBaseRate(svc)]);
   const started = Date.now();
   let done = 0;
   const failed: string[] = [];
   const queue = [...ids];
   const worker = async () => {
      while (queue.length && Date.now() - started < 110_000) {
         const id = queue.shift() as string;
         const res = await reviewBorrower(svc, id, { madeBy: 'batch', lessons, baseRate });
         if (res.ok) done += 1;
         else failed.push(`${id.slice(0, 8)}: ${res.error}`);
      }
   };
   await Promise.all([worker(), worker(), worker()]);
   return { ok: true, due: ids.length, done, failed, left: queue.length };
};

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

type SupabaseClient = any;

type BorrowerRecord = LoanNotificationRecipient & TrustPointRewardUser & { id: string };
type TrustPointRow = { user_id: string; points_total: number | string | null };
type MilestoneCompletionRow = { user_id: string; milestone_id: string };

type TrustPointRewardContext = {
   loansByBorrowerId: Map<string, TrustPointRewardLoan[]>;
   completedMilestoneIdsByBorrowerId: Map<string, Set<string>>;
   milestoneDefinitions: TrustPointMilestoneDefinition[];
};

// { event: 'unsent_requests', test? }: one Telegram card per loan request a borrower started but left
// untouched for 30 min (see _shared/unsentLoanRequests.ts), cron every 15 min. Each row is claimed
// (alerted_at) before sending, so overlapping runs never double-post; a failed send un-claims it to
// retry next run. test:true posts a sample card (made-up borrower) and touches nothing.
const sendUnsentRequestAlerts = async (supabase: SupabaseClient, test: boolean) => {
   const { data: settings } = await supabase.from('telegram_bot_settings').select('key, value').in('key', ['unsent_requests_chat_id', 'kyc_alert_chat_id']);
   const setting = (key: string) => ((settings ?? []).find((row: { key: string }) => row.key === key)?.value as string | undefined)?.trim();
   const chatId = setting('unsent_requests_chat_id') || setting('kyc_alert_chat_id');
   if (!chatId) return { ok: false, error: 'unsent_requests_chat_id / kyc_alert_chat_id not set' };
   const keyboard = [[{ text: 'Open in admin', url: UNSENT_ADMIN_URL }]];

   if (test) {
      const now = new Date().toISOString();
      await sendTelegramMessage(
         chatId,
         `🧪 Test\n${buildUnsentRequestMessage({ amount: 100, repay: 115, reason: 'Sample: school fees before payday', due_date: '2026-12-01', stopped_at: 'left_for_documents', started_at: now, updated_at: now, user: { username: 'sample_borrower', display_name: 'Sample Borrower' } })}`,
         { inlineKeyboard: keyboard }
      );
      return { ok: true, test: true, chatId };
   }

   const now = new Date();
   const idleBefore = new Date(now.getTime() - UNSENT_IDLE_MINUTES * 60_000).toISOString();
   const notOlderThan = new Date(now.getTime() - UNSENT_MAX_AGE_HOURS * 3_600_000).toISOString();
   const { data: drafts, error } = await supabase
      .from('loan_request_drafts')
      .select('user_id, amount, repay, reason, due_date, stopped_at, started_at, updated_at, user:users!loan_request_drafts_user_id_fkey(username, display_name)')
      .is('sent_at', null)
      .is('alerted_at', null)
      .lte('updated_at', idleBefore)
      .gte('updated_at', notOlderThan)
      .order('updated_at', { ascending: true })
      .limit(20);
   if (error) throw error;

   let sent = 0;
   let skipped = 0;
   for (const d of drafts ?? []) {
      // Claim it first: only the run that flips alerted_at sends.
      const { data: claimed } = await supabase
         .from('loan_request_drafts')
         .update({ alerted_at: now.toISOString() })
         .eq('user_id', d.user_id)
         .is('alerted_at', null)
         .is('sent_at', null)
         .lte('updated_at', idleBefore)
         .select('user_id');
      if (!claimed?.length) continue;
      // Backstop: they've sent a loan since (the loans trigger should already have marked it sent).
      const { count } = await supabase.from('loans').select('id', { count: 'exact', head: true }).eq('borrower_user_id', d.user_id).gte('created_at', d.updated_at);
      if (count) {
         skipped += 1;
         continue;
      }
      try {
         await sendTelegramMessage(chatId, buildUnsentRequestMessage(d), { inlineKeyboard: keyboard });
         sent += 1;
      } catch (err) {
         console.error('unsent_requests send failed', err instanceof Error ? err.message : err);
         await supabase.from('loan_request_drafts').update({ alerted_at: null }).eq('user_id', d.user_id);
      }
   }
   return { ok: true, sent, skipped, candidates: drafts?.length ?? 0 };
};

// { event: 'team_due', force?, dry? }: the daily team list of unpaid loans due in the next 7 days + still
// overdue, to telegram_bot_settings.loans_due_chat_id (cron daily 09:00 Bangkok). Once per Bangkok day:
// the day sent is remembered in loans_due_last_day, so a repeat call that day does nothing unless forced.
// dry = return the text without sending; with said: true also with the promises while they are switched off. The "what predicts repayment" report still goes once a week
// (first send of each week, i.e. Mondays), tracked in loans_due_last_week.
const sendTeamLoansDue = async (supabase: SupabaseClient, force: boolean, dry = false, said = false) => {
   const now = new Date();
   const week = bangkokWeek(now);
   const today = bangkokDay(now);
   const { data: settings } = await supabase
      .from('telegram_bot_settings')
      .select('key, value')
      .in('key', ['loans_due_chat_id', 'loans_due_last_week', 'loans_due_last_day', 'loans_due_promises']);
   const setting = (key: string) => (settings ?? []).find((row: { key: string }) => row.key === key)?.value as string | undefined;
   const chatId = setting('loans_due_chat_id');
   if (!chatId) return { ok: false, error: 'loans_due_chat_id is not set' };
   if (!force && !dry && setting('loans_due_last_day') === today.key) return { ok: true, skipped: 'already sent today' };

   const rows = await loadTeamDueRows(supabase, now, { said: (dry && said) || setting('loans_due_promises')?.trim().toLowerCase() === 'on' });

   const built = buildTeamLoansDue(rows, now);
   const keyboard = built.keyboard;
   // DeepSeek stops us when it runs dry. SendPulse was removed on 2026-12-29: billingLines still words it, so it is cut out.
   const deepseek: DeepSeekBalance | 'off' | null = (await geminiOnly()) ? 'off' : await fetchDeepSeekBalance();
   const billing = deepseek === 'off' ? '' : billingLines(null, deepseek).join('\n').replace('SendPulse ❓ could not check · ', '');
   // While the "Call today" page is on (switch call_queue): the count is the last line of the list, its button opens the page.
   // Nobody to call, or the count unreadable: no line. Nothing is marked as listed (the page keeps its own "tried today").
   const queueOn = await callQueueOn(supabase);
   const callCount = queueOn ? await loadCallQueueCount(supabase) : null;
   const calls = callCount ?? 0;
   const list = calls > 0 ? `${built.text}\n\n📞 ${calls} ${calls === 1 ? 'call' : 'calls'} not made today` : built.text;
   const withBilling = billing ? `${list}\n\n${billing}` : list;
   // A long due list leaves no room: then the balances go as their own message right after.
   const fits = withBilling.length <= 4096;
   const text = fits ? withBilling : list;
   // "📞 Call today" (switch reminder_answers): late 3+ days with no reply on the lines we can see since the due day
   // (again after 7 days). Its own message right after the list, so a long list never cuts it, and read only after the
   // list went out (switch off = no read at all). Marked as listed only after it went out.
   // Only while the "Call today" page is off: with it on, the line above is all.
   if (dry) {
      const dryCall = queueOn ? null : callTodayText(await loadCallToday(supabase));
      return { ok: true, dry: true, day: today.key, loans: rows.length, text: fits ? text : `${text}\n\n---\n${billing}`, call_today: dryCall };
   }
   await sendTelegramMessage(chatId, text, { entities: built.entities, ownFacebookNames: true, ...(keyboard.length ? { inlineKeyboard: keyboard } : {}) });
   if (!fits) await sendTelegramMessage(chatId, billing).catch((err) => console.error('billing line failed', err instanceof Error ? err.message : err));
   const callRows = queueOn ? [] : await loadCallToday(supabase);
   const callText = callTodayText(callRows);
   if (callText) {
      try {
         await sendTelegramMessage(chatId, callText.length > 4000 ? `${callText.slice(0, 3990)}\n…` : callText);
         const { error: markError } = await supabase.rpc('call_today_mark', { p_loans: callRows.map((r) => r.loan_id) });
         if (markError) console.error('call_today_mark failed', markError.message);
      } catch (err) {
         console.error('call today list failed', err instanceof Error ? err.message : err);
      }
   }
   await supabase.from('telegram_bot_settings').upsert({ key: 'loans_due_last_day', value: today.key }, { onConflict: 'key' });
   // The number of calls this list said: the afternoon line (call_queue_nudge) only comes when it is another one by then.
   if (callCount !== null) {
      await supabase.from('telegram_bot_settings').upsert({ key: 'call_queue_morning', value: JSON.stringify({ day: today.key, n: callCount }) }, { onConflict: 'key' });
   }
   // Then, once a week, the "what predicts repayment" report to the same chat. Never breaks the due list.
   let signalReport: boolean | null = null;
   if (setting('loans_due_last_week') !== week.key) {
      await supabase.from('telegram_bot_settings').upsert({ key: 'loans_due_last_week', value: week.key }, { onConflict: 'key' });
      const report = await sendSignalReport(supabase, chatId, false).catch((err) => {
         console.error('signal report failed', err instanceof Error ? err.message : err);
         return { ok: false };
      });
      signalReport = report.ok;
   }
   return { ok: true, day: today.key, loans: rows.length, signal_report: signalReport };
};

// { event: 'bills', dry? }: Sundays 18:00 Bangkok, what the team owes now (BitRepo vault loans borrowers
// repaid that the vault still shows late, affiliate payouts whose payday came, lenders whose borrower is
// 7+ days late) to loans_due_chat_id with a button to Admin → Finance → Bills. Nothing due = no message.
const sendBillsDue = async (supabase: SupabaseClient, dry: boolean) => {
   const { data, error } = await supabase.rpc('bills_due_for_digest');
   if (error) throw new Error(`bills_due: ${error.message}`);
   const due = data as BillsDueRow;
   const vault = await readVaultLoansDue(
      Deno.env.get('BASE_RPC_URL')?.trim() || ALCHEMY_BASE_URL,
      VAULT_ADDRESS,
      due.vault_loans.map((r) => r.id)
   );
   const text = buildBillsText(due, vault);
   if (!text) return { ok: true, skipped: 'nothing due' };
   if (dry) return { ok: true, dry: true, text };
   const { data: chat } = await supabase.from('telegram_bot_settings').select('value').eq('key', 'loans_due_chat_id').maybeSingle();
   const chatId = (chat?.value as string | undefined)?.trim();
   if (!chatId) return { ok: false, error: 'loans_due_chat_id is not set' };
   await sendTelegramMessage(chatId, text, { inlineKeyboard: [[{ text: 'Open Bills', url: BILLS_ADMIN_URL }]] });
   return { ok: true, sent: true };
};

// { event: 'new_applicants', day?, dry?, force? }: 09:00 Bangkok, yesterday's new people ranked with what is good and what
// to watch (_shared/newApplicants.ts), to new_applicants_chat_id (else the pre-screening group). Once per day: the last
// day sent is remembered in new_applicants_last_day. Nobody new = no message. dry = return the text, send nothing.
const isDay = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
const sendNewApplicants = async (supabase: SupabaseClient, opts: { day?: unknown; dry: boolean; force: boolean }) => {
   const now = new Date();
   const day = isDay(opts.day) ? opts.day : bangkokDay(new Date(now.getTime() - 86_400_000)).key;
   const { data: settings } = await supabase.from('telegram_bot_settings').select('key, value').in('key', ['new_applicants_chat_id', 'prescreen_chat_id', 'new_applicants_last_day']);
   const setting = (key: string) => ((settings ?? []).find((row: { key: string }) => row.key === key)?.value as string | undefined)?.trim();
   if (!opts.dry && !opts.force && (setting('new_applicants_last_day') ?? '') >= day) return { ok: true, skipped: 'already sent', day };
   const { data, error } = await supabase.rpc('admin_new_applicants', { p_day: day, p_days: 1 });
   if (error) throw new Error(`admin_new_applicants: ${error.message}`);
   const list = rankApplicants((data as ApplicantsDay).people, now.getTime());
   const text = applicantsText(list, day);
   if (opts.dry) return { ok: true, dry: true, day, people: list.length, text };
   if (text) {
      const chatId = setting('new_applicants_chat_id') || setting('prescreen_chat_id');
      if (!chatId) return { ok: false, error: 'new_applicants_chat_id / prescreen_chat_id not set' };
      const parts = postParts(text);
      const keyboard = [
         [
            { text: 'Open the full list', url: `${APPLICANTS_URL}?day=${day}` },
            { text: 'Approve or reject', url: SORT_URL }
         ],
         ...applicantButtons(list)
      ];
      for (const [i, part] of parts.entries()) await sendTelegramMessage(chatId, part, i === parts.length - 1 ? { inlineKeyboard: keyboard } : {});
   }
   // An older day sent again by hand never moves it back.
   if (day > (setting('new_applicants_last_day') ?? '')) await supabase.from('telegram_bot_settings').upsert({ key: 'new_applicants_last_day', value: day }, { onConflict: 'key' });
   return { ok: true, day, people: list.length, sent: Boolean(text) };
};

// { event: 'new_applicants', view: true, waiting: true }: only the days that still have someone undecided are read.
const waitingApplicants = async (caller: SupabaseClient, today: ApplicantsDay) => {
   const { data, error } = await caller
      .from('pre_screenings')
      .select('sent_at')
      .neq('status', 'open')
      .is('team_decision', null)
      .not('user_id', 'is', null)
      .not('sent_at', 'is', null)
      .order('sent_at', { ascending: false })
      .limit(500);
   if (error) throw new Error(`pre_screenings: ${error.message}`);
   const days = new Set((data ?? []).map((row: { sent_at: string }) => bangkokDay(new Date(row.sent_at)).key));
   days.delete(today.day);
   const others = await Promise.all(
      [...days].map(async (day) => {
         const got = await caller.rpc('admin_new_applicants', { p_day: day, p_days: 1 });
         if (got.error) throw new Error(`admin_new_applicants: ${got.error.message}`);
         return (got.data as ApplicantsDay).people;
      })
   );
   return [today.people, ...others].flat().filter(isWaiting);
};

/** What was asked through a link and what came back (withAsks). The list still shows when this cannot be read. */
const addAsks = async (caller: SupabaseClient, list: Applicant[]): Promise<Applicant[]> => {
   const ids = list.filter((a) => a.group === 'good' || a.group === 'ask').map((a) => a.userId);
   if (!ids.length) return list;
   const [{ data, error }, betting] = await Promise.all([
      caller.from('proof_requests').select(ASK_LINK_FIELDS).in('user_id', ids).limit(1000),
      caller.from('betting_goals').select('user_id, matter, state, goals, asked_at, ended_at').in('user_id', ids).order('created_at', { ascending: false })
   ]);
   if (error) console.error('new_applicants: links not read', error.message);
   if (betting.error) console.error('new_applicants: betting questions not read', betting.error.message);
   const links = (data ?? []) as unknown as AskLink[];
   return withBetting(withAsks(list, links, Date.now()), (betting.data ?? []) as unknown as BettingRow[], links, Date.now());
};

// { event: 'new_applicants', view: true, ask: 'draft' | 'send', id, question? }: "Ask them" on the sorting board. This only
// checks that an admin is asking; kyc-cross-check writes the question and sends the link (_shared/applicantAsk.ts).
const askApplicant = async (req: Request, body: Record<string, unknown>): Promise<{ status: number; value: unknown }> => {
   const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
   const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
   const { data: who } = token ? await svc.auth.getUser(token) : { data: null };
   const adminId = who?.user?.id;
   if (!adminId) return { status: 401, value: { error: 'Sign in first' } };
   // The same people as app_private.is_moodeng_admin.
   const { data: admin } = await svc
      .from('admin_users')
      .select('display_name')
      .eq('user_id', adminId)
      .eq('active', true)
      .in('role', ['owner', 'admin', 'support'])
      .maybeSingle();
   if (!admin) return { status: 403, value: { error: 'Admins only' } };
   if (needsAuthenticatorCode(token, who?.user?.factors)) return { status: 403, value: MFA_REQUIRED };
   if ((body.ask !== 'draft' && body.ask !== 'send') || typeof body.id !== 'string') return { status: 400, value: { error: 'bad ask' } };
   const { data: user } = await svc.from('users').select('display_name, username').eq('id', adminId).maybeSingle();
   const res = await fetch(`${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/kyc-cross-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': Deno.env.get('ADMIN_API_TOKEN') ?? '' },
      body: JSON.stringify({
         applicant_ask: body.ask,
         id: body.id,
         ...(body.ask === 'send' ? { ask: body.question ?? null, by: admin.display_name || user?.display_name || user?.username || 'the team' } : {})
      }),
      signal: AbortSignal.timeout(90_000)
   });
   const value = await res.json().catch(() => null);
   return res.ok && value ? { status: 200, value } : { status: 502, value: { error: 'failed' } };
};

// { event: 'signal_report', dry? }: which signals at funding (AI pre-screen, income doc, call, referral…)
// went with on-time repayment (public.loan_signal_rows, _shared/signalReport.ts). Sent every Monday after
// the due list; dry = return the text without sending.
const sendSignalReport = async (supabase: SupabaseClient, chatId: string | undefined, dry: boolean) => {
   const { data, error } = await supabase.rpc('loan_signal_rows');
   if (error) throw new Error(error.message);
   // What the AI cost this week (ai_usage), under the report. Never breaks it.
   const { data: cost } = await supabase.rpc('ai_cost_summary', { p_days: 7 }).then(
      (r: { data: unknown }) => r,
      () => ({ data: null })
   );
   const text = [buildSignalReport((data ?? []) as SignalRow[]), '', ...aiCostLines(cost as AiCostSummary | null)].join('\n').slice(0, 4000);
   if (dry || !chatId) return { ok: true, dry: true, text };
   await sendTelegramMessage(chatId, text);
   return { ok: true, sent: true };
};

const loadBorrowers = async (supabase: SupabaseClient, userIds: string[]): Promise<Map<string, BorrowerRecord>> => {
   if (!userIds.length) {
      return new Map<string, BorrowerRecord>();
   }

   const { data, error } = await supabase
      .from('users')
      .select('id, username, telegram_username, email, cs, is_world_id, is_didit, chat_id, notif_transaction_activity, market, preferred_locale')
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

const loadTrustPointRewardContext = async (
   supabase: SupabaseClient,
   userIds: string[]
): Promise<TrustPointRewardContext> => {
   if (!userIds.length) {
      return {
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

   return {
      loansByBorrowerId,
      completedMilestoneIdsByBorrowerId,
      milestoneDefinitions: (milestoneDefinitions ?? []) as TrustPointMilestoneDefinition[]
   };
};

const hasWeeklyDigestBeenSent = async (supabase: SupabaseClient, payload: { userId: string; sentAfter: string }) => {
   const { data, error } = await supabase
      .from('loan_notifications')
      .select('id')
      .eq('user_id', payload.userId)
      .eq('notification_type', 'weekly_digest')
      .gte('email_sent_at', payload.sentAfter)
      .limit(1)
      .maybeSingle();

   if (error) {
      throw new Error(error.message);
   }

   return Boolean(data);
};

const recordWeeklyDigest = async (supabase: SupabaseClient, borrowerId: string, loanIds: string[]) => {
   if (!loanIds.length) {
      return;
   }

   const { error } = await supabase.from('loan_notifications').insert(
      loanIds.map((loanId) => ({
         loan_id: loanId,
         user_id: borrowerId,
         notification_type: 'weekly_digest'
      }))
   );

   if (error) {
      throw new Error(error.message);
   }
};

const getNextDueDate = (loans: Array<LoanNotificationLoan & { id: string }>) =>
   loans
      .map((loan) => loan.due_date)
      .filter((dueDate): dueDate is string => Boolean(dueDate))
      .sort((first, second) => new Date(first).getTime() - new Date(second).getTime())[0] ?? null;

serve(async (req) => {
   if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
   }

   if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
   }

   const body = await req.json().catch(() => ({}));
   // Admin → New applicants: read with the admin's own sign-in, so public.admin_new_applicants decides who may see it.
   if (body.event === 'new_applicants' && body.view === true) {
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      try {
         if (body.ask !== undefined) {
            const { status, value } = await askApplicant(req, body);
            return json(value, status);
         }
         const caller = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
            global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
         });
         const { data, error } = await caller.rpc('admin_new_applicants', { p_day: isDay(body.day) ? body.day : bangkokDay(new Date()).key });
         if (error) return json({ error: error.code === '42501' ? 'Admins only' : 'failed' }, error.code === '42501' ? 403 : 500);
         const got = data as ApplicantsDay;
         // The sorting board: everyone who still waits for a yes or no, whatever day they finished.
         if (body.waiting === true) return json({ day: got.day, days: got.days, waiting: true, people: await addAsks(caller, rankApplicants(await waitingApplicants(caller, got), Date.now())) });
         return json({ day: got.day, days: got.days, people: await addAsks(caller, rankApplicants(got.people, Date.now())) });
      } catch (err) {
         console.error('new_applicants page failed', err instanceof Error ? err.message : err);
         return json({ error: 'failed' }, 500);
      }
   }

   // Scheduler only: with the public anon key, anyone could re-send the digest to every borrower.
   const authClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
   if (!(await isInternalRequest(authClient, req))) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders });
   }

   if (body.event === 'unsent_requests') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      // This runs every 15 minutes, so it also watches the credit of Gemini (once an hour) and the backup AI, and tells the
      // team about new files with a find. Never throws.
      if (body.test !== true) await Promise.all([checkGeminiCredit(svc), checkBackupCredit(svc), postFileFinds(svc)]);
      try {
         return new Response(JSON.stringify(await sendUnsentRequestAlerts(svc, body.test === true)), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('unsent_requests failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   // Gemini's credit now, without saving or posting.
   if (body.event === 'gemini_credit') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return new Response(JSON.stringify(await checkGeminiCredit(svc, { dry: true })), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
   }
   // The same for the backup AI.
   if (body.event === 'backup_credit') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return new Response(JSON.stringify(await checkBackupCredit(svc, { dry: true })), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
   }
   // Papers that wait too long for Claude's batch: the Claude API answers them (paperLineApi.ts). It answers this call at once and
   // works on. {"try": "<hash>"} = one question, the answer comes back here and nothing is saved.
   if (body.event === 'paper_line') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const work = runPaperLine(svc, typeof body.try === 'string' ? { tryHash: body.try } : {});
      if (typeof body.try !== 'string') {
         (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(work);
         return new Response(JSON.stringify({ ok: true, started: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify(await work), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
   }
   // New files with a find: only shows what it would post. dry: false posts them now.
   if (body.event === 'file_finds') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return new Response(JSON.stringify(await postFileFinds(svc, { dry: body.dry !== false })), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
   }
   if (body.event === 'signal_report') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         const { data: chat } = await svc.from('telegram_bot_settings').select('value').eq('key', 'loans_due_chat_id').maybeSingle();
         return new Response(JSON.stringify(await sendSignalReport(svc, chat?.value as string | undefined, body.dry !== false)), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      } catch (err) {
         console.error('signal_report failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   // AI borrower reads (_shared/borrowerAiReview.ts): a few borrowers per call, never-read first, then
   // anyone whose last read is older than a week. pg_cron 'ai-review-batch' (switch ai_review_batch);
   // {force:true} runs with the switch off (a one-off run), {dry:true} only counts who is due.
   if (body.event === 'ai_review_batch') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         return new Response(JSON.stringify(await runReviewBatch(svc, body)), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('ai_review_batch failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   // The AI brain's weekly learning (_shared/aiBrainLearn.ts): proposes lessons from finished loans and posts
   // them to the team chat; nothing goes live until approved in Admin → AI brain. {dry:true} = no save, no post.
   if (body.event === 'ai_brain_learn') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         return new Response(JSON.stringify(await runBrainLearn(svc, { dry: body.dry === true })), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('ai_brain_learn failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   // Daily learning from refused uploads (_shared/uploadLessons.ts): wording lessons go live for the Messenger
   // reply, proof rules are only proposed. {dry:true} = no save, no post; {force:true} = run with nothing new.
   if (body.event === 'upload_lessons_learn') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         return new Response(JSON.stringify(await runUploadLearn(svc, { dry: body.dry === true, force: body.force === true })), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('upload_lessons_learn failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   if (body.event === 'bills') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         return new Response(JSON.stringify(await sendBillsDue(svc, body.dry === true)), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('bills failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   if (body.event === 'new_applicants') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         return new Response(JSON.stringify(await sendNewApplicants(svc, { day: body.day, dry: body.dry === true, force: body.force === true })), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('new_applicants failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   // { event: 'money_day', dry?, at?, force? }: the money of the day at 21:06 Bangkok (_shared/moneyDay.ts). dry = its text, also while off.
   // A missed day for real: { event: 'money_day', at: '<any moment after its 21:00 and before the next>', force: true }.
   if (body.event === 'money_day') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         const done = await sendMoneyDay(svc, { dry: body.dry === true, force: body.force === true, at: typeof body.at === 'string' ? body.at : undefined });
         return new Response(JSON.stringify(done), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('money_day failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   if (body.event === 'team_due') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      try {
         return new Response(JSON.stringify(await sendTeamLoansDue(svc, body.force === true, body.dry === true, body.said === true)), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } catch (err) {
         console.error('team_due failed', err instanceof Error ? err.message : err);
         return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'failed' }), { status: 500, headers: corsHeaders });
      }
   }
   const referenceDate = body.referenceDate ? new Date(body.referenceDate) : new Date();
   const lookbackDays = Number.parseInt(Deno.env.get('WEEKLY_DIGEST_LOOKBACK_DAYS') ?? `${body.lookbackDays ?? 7}`, 10);
   const sentAfter = new Date(referenceDate);
   sentAfter.setUTCDate(sentAfter.getUTCDate() - (Number.isNaN(lookbackDays) ? 7 : lookbackDays));

   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   const { data: loanRows, error } = await supabase
      .from('loans')
      .select(
         '*' /* the fee discount is merged on below (loan_fee_discounts) */
      )
      .eq('loan_status', 'Lent')
      .in('repayment_status', ['Unpaid', 'Partial']);

   if (error) {
      return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
   }
   const loans = await withFeeDiscounts(supabase, loanRows ?? []);

   const borrowerIds = Array.from(new Set((loans ?? []).map((loan) => loan.borrower_user_id).filter(Boolean))) as string[];
   const borrowers = await loadBorrowers(supabase, borrowerIds);
   const trustPointRewardContext = await loadTrustPointRewardContext(supabase, borrowerIds);
   const telegramEnabled = await getBorrowerTelegramNotificationsEnabled(supabase);

   const borrowerBuckets = new Map<string, Array<LoanNotificationLoan & { id: string }>>();

   for (const loan of loans ?? []) {
      if (!loan.borrower_user_id) {
         continue;
      }

      const bucket = borrowerBuckets.get(loan.borrower_user_id) ?? [];
      bucket.push(feeDiscountView(loan)); // fee discount: the borrower's side
      borrowerBuckets.set(loan.borrower_user_id, bucket);
   }

   let sentCount = 0;

   for (const [borrowerId, borrowerLoans] of borrowerBuckets.entries()) {
      try {
         const borrower = borrowers.get(borrowerId);
         if (!borrower?.email && !borrower?.chat_id) {
            continue;
         }

         const alreadySent = await hasWeeklyDigestBeenSent(supabase, { userId: borrower.id, sentAfter: sentAfter.toISOString() });
         if (alreadySent) {
            continue;
         }

         const aggregate = {
            count: borrowerLoans.length,
            totalAmount: borrowerLoans.reduce((sum, loan) => sum + getLoanOutstandingAmount(loan), 0),
            nextDueDate: getNextDueDate(borrowerLoans)
         };
         const allBorrowerLoans = trustPointRewardContext.loansByBorrowerId.get(borrower.id) ?? [];
         const trustPointsReward = calculateTrustPointRewardDelta({
            beforeLoans: allBorrowerLoans,
            afterLoans: markLoansRepaid(
               allBorrowerLoans,
               borrowerLoans.map((loan) => loan.id),
               referenceDate
            ),
            user: borrower,
            milestoneDefinitions: trustPointRewardContext.milestoneDefinitions,
            completedMilestoneIds: trustPointRewardContext.completedMilestoneIdsByBorrowerId.get(borrower.id),
            referenceDate
         });

         const delivery = await sendBorrowerLoanNotification(
            'weekly_digest',
            null,
            {
               ...borrower,
               trust_points_reward: trustPointsReward,
               trust_points_reward_kind: 'potential'
            },
            aggregate,
            { telegramEnabled, notifEnabled: (borrower as any).notif_transaction_activity !== false }
         );

         if (!delivery.emailSent && !delivery.telegramSent) {
            continue;
         }

         await recordWeeklyDigest(
            supabase,
            borrower.id,
            borrowerLoans.map((loan) => loan.id)
         );

         sentCount += 1;
      } catch (sendError) {
         console.error('weekly digest failed for borrower', sendError instanceof Error ? sendError.message : sendError);
      }
   }

   return new Response(JSON.stringify({ message: 'Weekly digests sent', sent: sentCount }), { status: 200, headers: corsHeaders });
});

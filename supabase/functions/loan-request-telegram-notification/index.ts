import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminUserUrl } from '../_shared/adminCards.ts';
import { withProfileButton } from '../_shared/adminProfile.ts';
import { capStatus } from '../_shared/loanCap.ts';
import { fundingLinksNote, loadFundingLinks } from '../_shared/fundingLinks.ts';
import { householdRequestLines, loadHousehold } from '../_shared/householdLinks.ts';
import { riskVerdictText, runRiskVerdict } from '../_shared/riskVerdict.ts';
import { loadDecline, observeLine, requestButton, runRequestDecline, teamCheckNote } from '../_shared/requestDecline.ts';
import { postReminderAnswerCard } from '../_shared/reminderAnswers.ts';
import { postDueMovedLine } from '../_shared/dueMove.ts';
import { postPaidExtendedLine } from '../_shared/paidExtension.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { sickFollowUp } from '../_shared/sickReason.ts';
import { composeAdminMessage } from '../_shared/repeatAutoEligible.ts';
import { statementForRequest } from '../_shared/statementTeam.ts'; // HOOK: statement step
import { readSwitches, rememberRequestCard, repeatRequestLines, whyNowFollowUp } from '../_shared/repeatAutoEligibleLoad.ts';
import { postDiscord } from '../_shared/discord.ts';
import { askOnRequest, requestAskLines, sameAsk } from '../_shared/askMore.ts';
import { missedByAi, paperAiWords, recordMisses } from '../_shared/checkMisses.ts';
import { doubtPostLines } from '../_shared/notAddingUp.ts';
import { loadDoubts } from '../_shared/notAddingUpLoad.ts';
import { loadPaydayGap } from '../_shared/paydayGap.ts';
import { loadPayRouteLines } from '../_shared/payRouteLine.ts';
import { tier1RequestNote } from '../_shared/incomeLadder.ts';
import { editRequestCard, keepRequestCard, lastPostedRisk, onBoardNote, sameRiskResult, standingRequestCard } from '../_shared/requestCard.ts';
import { buildTelegramLoanRequestMessage } from '../_shared/telegramLoanNotifications.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { sendIdTelegram } from '../_shared/idTrack.ts';
import { holdCardNote, readWaitCardNote } from '../_shared/requestHoldWords.ts';

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

type SupabaseClient = ReturnType<typeof createClient<any>>;

const getSetting = async (supabase: SupabaseClient, key: string) => {
   const { data, error } = await supabase.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   if (error) throw new Error(error.message);
   return data?.value as string | undefined;
};

const getRequestSecret = (req: Request) => {
   const authorization = req.headers.get('Authorization') ?? '';
   const bearerToken = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length).trim() : null;
   return bearerToken ?? req.headers.get('x-notification-secret');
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

/** A signed-in, active Moodeng admin (as in admin-loan-notify), or one who still has to enter their code. */
const adminCaller = async (supabase: SupabaseClient, req: Request): Promise<'yes' | 'no' | 'mfa_required'> => {
   const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
   // A user's session is a JWT; anything else is not worth asking the auth server about.
   if (token.split('.').length !== 3) return 'no';
   const { data, error } = await supabase.auth.getUser(token);
   const id = data?.user?.id;
   if (error || !id) return 'no';
   const { data: admin } = await supabase
      .from('admin_users')
      .select('user_id')
      .eq('user_id', id)
      .eq('active', true)
      .in('role', ['owner', 'admin', 'support'])
      .maybeSingle();
   if (!admin) return 'no';
   return needsAuthenticatorCode(token, data.user?.factors) ? 'mfa_required' : 'yes';
};

const INCOME_DOCS_URL = 'https://moodeng.app/admin/income-docs';

type IncomeDoc = { status: string; verdict: string | null; decision: string | null; files: unknown[] | null; created_at: string };

// The team's view of the borrower's proof of income, for the admin copy only (lenders never see it):
// "📄 Income proof: 5 files · ⚠️ needs review (AI couldn't read) · today". Null when we couldn't look.
const incomeProofLine = async (supabase: SupabaseClient, userId: string): Promise<{ line: string; doc: boolean } | null> => {
   const { data, error } = await supabase
      .from('income_documents')
      .select('status, verdict, decision, files, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1);
   if (error) {
      console.error('loan-request: income proof lookup failed:', error.message);
      return null;
   }
   const doc = (data?.[0] ?? null) as IncomeDoc | null;
   if (!doc) return { line: '📄 Income proof: none', doc: false };
   const count = Array.isArray(doc.files) ? doc.files.length : 0;
   const state =
      doc.decision === 'approved'
         ? '✅ approved'
         : doc.decision === 'declined'
           ? '❌ declined'
           : doc.status === 'pending' || doc.status === 'processing'
             ? '⏳ AI still checking'
             : doc.verdict === 'looks_good'
               ? '👍 AI: looks good'
               : doc.verdict === 'resend'
                 ? '🔁 asked to send again'
                 : doc.status === 'failed'
                   ? "⚠️ needs review (AI couldn't read)"
                   : '⚠️ needs review';
   const days = Math.floor((Date.now() - new Date(doc.created_at).getTime()) / 86400000);
   const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days}d ago`;
   return { line: `📄 Income proof: ${count} file${count === 1 ? '' : 's'} · ${state} · ${when}`, doc: true };
};

const buildLoanUrl = (loanId: string) => {
   const siteUrl = Deno.env.get('VITE_SITE_URL') ?? Deno.env.get('MOODENG_APP_URL') ?? Deno.env.get('SITE_URL') ?? 'https://moodeng.app';
   return `${siteUrl.replace(/\/$/, '')}/request-board?highlight=${loanId}`;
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
   // Admin → Loan requests shows the team's post about a request. An admin's own sign-in may only READ it: below, their
   // call is always a dry run, so it can never post to Telegram or Discord.
   const admin = authorization.authorized ? 'no' : await adminCaller(supabase, req);
   if (admin === 'mfa_required') {
      return new Response(JSON.stringify(MFA_REQUIRED), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
   }
   const readOnly = admin === 'yes';
   if (!authorization.authorized && !readOnly) {
      return new Response(JSON.stringify({ error: authorization.error }), {
         status: authorization.status,
         headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
   }

   try {
      const body = await req.json().catch(() => ({}));
      const { loanId } = body;
      const mock = !readOnly && Boolean(body.mock);
      const action = readOnly ? undefined : body.action;
      const dryRun = readOnly || Boolean(body.dryRun);

      // The borrower just saved their "Why now?" answer (save_loan_request_context, switch why_now_card):
      // post it under the request's team card and refresh the stored verdict. Switch off → nothing.
      if (action === 'why_now') {
         if (!loanId) {
            return new Response(JSON.stringify({ error: 'loanId is required' }), { status: 400, headers: corsHeaders });
         }
         const result = await whyNowFollowUp(supabase, loanId, {
            send: (chatId, text, replyTo) => sendTelegramMessage(chatId, text, replyTo ? { replyToMessageId: replyTo } : {}),
            cap: (id) => capStatus(supabase, id)
         });
         return new Response(JSON.stringify(result), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      // Their answers to "someone is sick" (save_loan_sick_answers): one line under the request's team card. Team only.
      if (action === 'sick_answers') {
         if (!loanId) {
            return new Response(JSON.stringify({ error: 'loanId is required' }), { status: 400, headers: corsHeaders });
         }
         const result = await sickFollowUp(supabase, loanId, {
            send: (chatId, text, replyTo) => sendTelegramMessage(chatId, text, replyTo ? { replyToMessageId: replyTo } : {})
         });
         return new Response(JSON.stringify(result), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      // "Can't pay on time?" — a new "I need more days" / "Call me" (the reminder_answers trigger, migration
      // 20261220130000): one short card to the admins' channel with ✅ Done. dryRun returns the text only.
      if (action === 'reminder_answer') {
         const answerId = typeof body.answerId === 'string' ? body.answerId : '';
         const result = await postReminderAnswerCard(
            supabase,
            answerId,
            (chatId, text, keyboard) => sendTelegramMessage(chatId, text, { inlineKeyboard: keyboard }),
            dryRun
         );
         return new Response(JSON.stringify(result), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      // "Move my due date" — a borrower moved their own due date (the loan_due_moves trigger, migration
      // 20261220210000): one line to the admins' channel. dryRun returns the text only.
      if (action === 'due_moved') {
         const moveId = typeof body.moveId === 'string' ? body.moveId : '';
         const result = await postDueMovedLine(
            supabase,
            moveId,
            (chatId, text, keyboard) => sendTelegramMessage(chatId, text, { inlineKeyboard: keyboard }),
            dryRun
         );
         return new Response(JSON.stringify(result), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      // "Paid extension" — a due date pushed a month for a fee (the loan_paid_extensions trigger, migration
      // 20261221220000): one line to the admins' channel. dryRun returns the text only.
      if (action === 'paid_extended') {
         const extensionId = typeof body.extensionId === 'string' ? body.extensionId : '';
         const result = await postPaidExtendedLine(
            supabase,
            extensionId,
            (chatId, text, keyboard) => sendTelegramMessage(chatId, text, { inlineKeyboard: keyboard }),
            dryRun
         );
         return new Response(JSON.stringify(result), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      if (mock) {
         const mockLoan = {
            id: 'mock-loan-id',
            tracking_id: 'MOCK-001',
            loan_amount: 20,
            coin: 'USDC',
            due_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
            created_at: new Date().toISOString(),
            reason: 'Groceries and transport for the week',
            borrower_user_id: 'mock-borrower',
            loan_status: 'Requested'
         };
         const mockBorrower = { username: 'alex_borrower', mal: 3 };
         const mockHistory = [
            {
               id: 'prev-loan-1',
               loan_amount: 15,
               created_at: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString(),
               funded_at: new Date(Date.now() - 44 * 24 * 60 * 60 * 1000).toISOString(),
               updated_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
               loan_status: 'Lent',
               repayment_status: 'Paid',
               lender_user_id: 'lender-a',
               is_deleted: false
            },
            {
               id: 'prev-loan-2',
               loan_amount: 20,
               created_at: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
               funded_at: new Date(Date.now() - 19 * 24 * 60 * 60 * 1000).toISOString(),
               updated_at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
               loan_status: 'Lent',
               repayment_status: 'Paid',
               lender_user_id: 'lender-b',
               is_deleted: false
            }
         ];
         const mockUrl = buildLoanUrl('mock-loan-id');
         const message = buildTelegramLoanRequestMessage(mockLoan, mockHistory, mockBorrower, mockUrl);
         return new Response(JSON.stringify({ message, loanUrl: mockUrl }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      if (!loanId) {
         return new Response(JSON.stringify({ error: 'loanId is required' }), { status: 400, headers: corsHeaders });
      }

      const { data: loan, error: loanError } = await supabase
         .from('loans')
         .select('id, tracking_id, loan_amount, total_repayment_amount, coin, due_date, created_at, reason, borrower_user_id, loan_status, on_hold_since, on_hold_reason, market, repayment_schedule')
         .eq('id', loanId)
         .maybeSingle();

      if (loanError) throw new Error(loanError.message);
      if (!loan) {
         return new Response(JSON.stringify({ error: 'Loan not found' }), { status: 404, headers: corsHeaders });
      }

      // A dry run sends nothing, so it may also build the post of a past loan: how the team reads the whole card between requests.
      if (loan.loan_status !== 'Requested' && !dryRun) {
         return new Response(JSON.stringify({ message: 'Loan is not an active request.' }), { status: 200, headers: corsHeaders });
      }

      // Declined by the request check (switch request_decline 'on', 20261221100000): tell them and the team, remove it.
      // No request card, no lender ping.
      if (loan.on_hold_reason === 'not_sent') {
         const result = await runRequestDecline(supabase, loan.id, { dry: dryRun });
         return new Response(JSON.stringify({ declined: true, ...result }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      // Switch on 'observe': the request goes on as normal; the team card says it would have been declined.
      const declineRow = await loadDecline(supabase, loan.id).catch(() => null);
      const observeLines = declineRow?.mode === 'observe' ? [observeLine(declineRow)] : [];

      const { data: borrower } = loan.borrower_user_id
         ? await supabase.from('users').select('username, mal').eq('id', loan.borrower_user_id).maybeSingle()
         : { data: null };

      const { data: history, error: historyError } = loan.borrower_user_id
         ? await supabase
              .from('loans')
              .select('id, loan_amount, created_at, funded_at, updated_at, loan_status, repayment_status, lender_user_id')
              .eq('borrower_user_id', loan.borrower_user_id)
              .order('created_at', { ascending: true })
         : { data: [], error: null };

      if (historyError) throw new Error(historyError.message);

      const loanUrl = buildLoanUrl(loan.id);
      // A request on hold isn't shown to lenders yet: tell the team why, and don't broadcast it.
      const cap = loan.borrower_user_id ? await capStatus(supabase, loan.id).catch(() => null) : null;
      // Sent before we had read their papers: our software's turn, not "they have not sent the info".
      const readWait =
         loan.on_hold_since && loan.on_hold_reason === 'awaiting_proof'
            ? await supabase.rpc('request_read_message', { p_loan: loan.id, p_kind: 'state' }).then(
                 ({ data }) => readWaitCardNote((data as { state?: unknown } | null)?.state),
                 () => null
              )
            : null;
      const holdNote =
         readWait ? readWait :
         loan.on_hold_since && loan.on_hold_reason === 'over_cap'
            ? `🚧 OVER THEIR CAP: cap $${cap?.cap ?? '?'}, $${cap?.inUse ?? '?'} already in use, asking $${loan.loan_amount}.` +
              (cap?.note ? ` Cap note: ${cap.note}` : '') +
              '\nHidden from lenders. To fund it: Fund on the board → Override → write why.\n\n'
            : loan.on_hold_since && loan.on_hold_reason === 'awaiting_call'
            ? '⏸ On hold until their video call: not shown to lenders. It goes live (and lenders are pinged) when you approve them for a loan after it.\n\n'
            : loan.on_hold_since && loan.on_hold_reason === 'awaiting_proof'
            ? '⏸ PARKED: they have not sent the info we asked for (or it is not reviewed yet). Not on the board. It goes up when you tap ✅ Looks good in Admin → Proof requests.\n\n'
            : loan.on_hold_since && loan.on_hold_reason === 'team_check'
            ? teamCheckNote(declineRow)
            : loan.on_hold_since
              ? holdCardNote(loan.on_hold_reason)
              : '';
      const request = buildTelegramLoanRequestMessage(loan, history ?? [], borrower, loanUrl);
      const message = holdNote + request;
      // Admin copy (team Telegram + Discord) also says what proof of income they sent; the lender copy doesn't.
      const income = loan.borrower_user_id ? await incomeProofLine(supabase, loan.borrower_user_id).catch(() => null) : null;
      // Soft cap: the request still goes to lenders and the borrower isn't told; only the team copy says so.
      const softCapNote =
         cap?.soft && cap.over
            ? `⚠️ OVER THEIR SOFT CAP: cap $${cap.cap}, $${cap.inUse} already in use, asking $${loan.loan_amount}.` +
              (cap.note ? ` Cap note: ${cap.note}` : '') +
              '\nStill shown to lenders and the borrower is not told. Check before anyone funds it.\n\n'
            : '';
      // Observe-only lines (switches repeat_autofund / why_now_card; both off → none, card unchanged).
      const switches = loan.borrower_user_id ? await readSwitches(supabase).catch(() => null) : null;
      const repeatLines = await repeatRequestLines(supabase, loan, cap, { dry: Boolean(dryRun), ...(switches ? { switches } : {}) });
      // Payday gap (2026-12-01): same "waiting for salary" reason, asked again right after repaying, a payment
      // that eats a big part of one payday. Team-only, never blocks.
      const autoLines = [...(await loadPaydayGap(supabase, loan)), ...repeatLines];
      // Tier 1 (proven income under ₱10,000): flagged for the team's harsh check; never blocked, never shown to
      // the borrower or to lenders. Indonesia has no tiers. A failed read says nothing rather than guess.
      let tierInfo: { group?: string | null; tier1_pass?: boolean | null } | null = null;
      if (loan.borrower_user_id && loan.market !== 'ID') {
         try {
            const { data: ceilingRow, error: ceilingError } = await supabase.rpc('limit_ceiling_for', { p_user: loan.borrower_user_id });
            if (!ceilingError) tierInfo = (ceilingRow ?? null) as { group?: string | null; tier1_pass?: boolean | null } | null;
         } catch {
            tierInfo = null;
         }
      }
      // HOOK statement step (switch statement_required): 🧾 the 30-day history line; links the fresh statement to this
      // request. Not asked (switch off, test list, Indonesia) → no line. No fresh one (an old app) → said, never blocked.
      const statement = await statementForRequest(supabase, loan.borrower_user_id, dryRun ? null : loan.id);
      // Final check: other accounts on the same WhatsApp / Facebook / phone / cash-out address (mule case 12-01).
      const fundingLinks = loan.borrower_user_id ? await loadFundingLinks(supabase, loan.borrower_user_id) : [];
      const linksNote = fundingLinksNote(fundingLinks);
      // 🏠 Someone else in their home has an open loan, a request or an application (team copy only).
      const homeLines = householdRequestLines(
         await loadHousehold(supabase, loan.borrower_user_id),
         (fundingLinks ?? []).map((l) => l.user_id)
      );
      // 💰 "How do you get paid?": what they said and what their history shows (team copy only). Nothing until they answer.
      const payLines = await loadPayRouteLines(supabase, loan.borrower_user_id);
      const teamCopy = (extra: string[], said = message) =>
         composeAdminMessage(linksNote + tier1RequestNote(tierInfo) + softCapNote, income?.line, [...observeLines, ...homeLines, ...payLines, ...autoLines, ...(statement.line ? [statement.line] : []), ...extra], said);
      // 🔎 What they said against their own papers: the same lines as the box on their profile (notAddingUp.ts). Left out
      // when the post would get too long for Telegram (4,096): the request itself must always go out.
      const found = await loadDoubts(supabase, loan.borrower_user_id);
      const doubts = found ? doubtPostLines(found) : [];
      const shownDoubts = teamCopy(doubts).length <= 3900 ? doubts : [];
      const adminMessage = teamCopy(shownDoubts);

      if (dryRun) {
         // What the app would ask them about it, from our own checks (the risk check's questions need its AI read).
         const asks = loan.borrower_user_id ? await askOnRequest(supabase, { userId: loan.borrower_user_id, doubts: found, ai: [], dry: true }) : null;
         return new Response(JSON.stringify({ message, adminMessage, loanUrl, asks }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      // 1) Admin fan-out — fires on EVERY new request, independent of the public lender broadcast
      //    toggle: the admins-only Telegram channel (kyc_alert_chat_id) and the team Discord channel.
      //    Both are best-effort so neither can block the other or the lender broadcast below.
      const adminChatId = await getSetting(supabase, 'kyc_alert_chat_id');
      if (adminChatId) {
         // 👤 Open profile: where each "doesn't add up" line opens the paper it came from.
         const keyboard = withProfileButton(
            [
               // Waits for one of us: their request on the dashboard first, with every day and paper.
               ...(loan.on_hold_since && loan.on_hold_reason === 'team_check' && loan.borrower_user_id ? [[requestButton(loan.borrower_user_id)]] : []),
               [{ text: 'View request', url: loanUrl }, ...(income?.doc ? [{ text: '📄 Income proof', url: INCOME_DOCS_URL }] : [])]
            ],
            loan.borrower_user_id
         );
         // The request has its card already: its hold ended, or changed. That card says so now, no second one (requestCard.ts).
         const bare = teamCopy(shownDoubts, request);
         const edited = await editRequestCard(supabase, loan.id, await standingRequestCard(supabase, loan.id, adminChatId), {
            text: (loan.on_hold_since ? '' : onBoardNote(new Date())) + adminMessage,
            bare,
            keyboard
         });
         let cardId = edited ?? undefined;
         if (!edited) {
            const sent = await sendTelegramMessage(adminChatId, adminMessage, { inlineKeyboard: keyboard }).catch((err) =>
               console.error('loan-request admin Telegram failed:', err instanceof Error ? err.message : err)
            );
            cardId = (sent as { message_id?: number } | null | undefined)?.message_id;
            // Kept: answers and the risk check go under it, and it changes when the hold ends or the loan is funded.
            if (sent) {
               await rememberRequestCard(supabase, loan.id, adminChatId, sent);
               await keepRequestCard(supabase, loan.id, adminChatId, sent, { bare, keyboard });
            }
         }
         // FINAL warning before funding: the one risk check (_shared/riskVerdict.ts) as a reply under the card.
         // Saved with this loan, so the Fund window shows the same read. Never blocks the request.
         if (loan.borrower_user_id) {
            try {
               // Read before the new one is saved.
               const before = edited ? await lastPostedRisk(supabase, loan.id) : null;
               const v = await runRiskVerdict(supabase, loan.borrower_user_id, { stage: 'pre_fund', loanId: loan.id });
               // What is still open is asked in the app now, and the team reads what was asked (askMore.ts, 2026-12-24).
               const asks = await askOnRequest(supabase, { userId: loan.borrower_user_id, doubts: found, ai: v?.ai?.ask_borrower ?? [] });
               const askLines = requestAskLines(asks).join('\n');
               // What our own code found and the AI had read past: kept, so the Monday post can say what to teach it.
               const misses = missedByAi(found, await paperAiWords(supabase, loan.borrower_user_id));
               await recordMisses(supabase, loan.borrower_user_id, loan.id, misses);
               if (v?.ai) v.ai = { ...v.ai, ask_on_call: v.ai.ask_on_call.filter((q) => !asks.asked.some((a) => sameAsk(q, a.en))) };
               // Under a card that only changed: nothing when it says what the one above it says.
               if ((v || askLines) && !sameRiskResult(before, v)) {
                  const who = borrower?.username ? `@${borrower.username}` : null;
                  const text = [v ? riskVerdictText(v, who).slice(0, 3980 - askLines.length) : null, askLines || null].filter(Boolean).join('\n\n');
                  await sendTelegramMessage(adminChatId, text, {
                     replyToMessageId: cardId,
                     aboutUserIds: [loan.borrower_user_id]
                  });
               }
            } catch (err) {
               console.error('loan-request: risk check failed', err instanceof Error ? err.message : err);
            }
         }
      }
      await postDiscord(
         {
            embeds: [
               {
                  title: loan.market === 'ID' ? '🇮🇩 New loan request · Indonesia' : '💸 New loan request',
                  description: income?.doc ? `${adminMessage}\n[📄 Income proof](${INCOME_DOCS_URL})` : adminMessage,
                  // Title links to the borrower in the admin panel (👤 Open in admin).
                  ...(loan.borrower_user_id ? { url: adminUserUrl(loan.borrower_user_id, borrower?.username) } : {}),
                  color: 0x5865f2,
                  timestamp: new Date().toISOString()
               }
            ]
         },
         // Remembered: edited to FUNDED / OVERDUE / REPAID / DELETED / EXPIRED (state-events-dispatch).
         { prefer: ['DISCORD_REQUESTS_WEBHOOK_URL'], ref: { svc: supabase, kind: 'loan', refId: loan.id } }
      );

      // Indonesia track: tell the borrower on Telegram that their request is up (Bahasa). A request on
      // hold isn't visible to lenders yet, so not then.
      if (loan.market === 'ID' && loan.borrower_user_id && !holdNote) {
         await sendIdTelegram(supabase, loan.borrower_user_id, 'loan_posted', { amount: loan.loan_amount });
      }

      if (holdNote) {
         return new Response(JSON.stringify({ message: 'Team notified; request is on hold, so no lender broadcast' }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      // 2) Public lender-group broadcast — only when explicitly enabled.
      const enabled = (await getSetting(supabase, 'lender_notifications_enabled')) === 'true';
      if (!enabled) {
         return new Response(JSON.stringify({ message: 'Admin + Discord notified; lender broadcast disabled.' }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      const chatId =
         (await getSetting(supabase, 'lender_group_chat_id')) ??
         Deno.env.get('TELEGRAM_LENDER_GROUP_CHAT_ID') ??
         Deno.env.get('STAGING_TELEGRAM_LENDER_GROUP_CHAT_ID');

      if (!chatId) {
         throw new Error('lender_group_chat_id is not configured.');
      }

      await sendTelegramMessage(chatId, message, {
         inlineKeyboard: [[{ text: 'Fund this loan', url: loanUrl }]]
      });

      return new Response(JSON.stringify({ message: 'Telegram lender notification sent' }), {
         status: 200,
         headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
   } catch (error) {
      console.error('loan-request-telegram-notification failed:', error instanceof Error ? error.message : error);
      return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Telegram lender notification failed' }), {
         status: 500,
         headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
   }
});

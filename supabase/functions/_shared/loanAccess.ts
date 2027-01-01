// Connect → Approve → Apply: the shared pieces used by the loan-access edge function (submit +
// expiry), telegram-webhook (admin buttons / commands) and the post-call attendance prompt.
// See docs/HANDOFF_BORROWER_VERIFICATION.md §13.
//
// State lives in two places, always written together by the service role:
//   users.loan_access_status      none | pending | approved | rejected            (the gate the app reads)
//   loan_access_requests.status   pending | approved | rejected | no_show | expired (one row per reach-out)
// A request's kind is 'approval' (admin decides directly) or 'call' (decided by attendance at the
// booked video call: Showed up → approved, No-show → back to none so they can rebook).
//
// Every notification here is best-effort: the decision is persisted first, and a failed push,
// Telegram or Discord ping is logged, never thrown.

import { photoCheckLine } from './fbPhotoCheck.ts';
import {
   adminUserUrl,
   cameAfterAllButtons,
   type CardStamp,
   OPEN_IN_ADMIN_TEXT,
   openInAdminButton,
   personName,
   sendAdminCard,
   stampCardsCounted,
   stampDecisionCards
} from './adminCards.ts';
import { postDiscord } from './discord.ts';
import { loadOnboardingTimeline, signupLines, timelineLines } from './onboardingTimeline.ts';
import { sendPushToUser } from './pushDelivery.ts';
import type { PushLocale, PushPayload } from './pushMessages.ts';
import { getMessengerContact, messengerDisplayName, sendMessengerMessage, sendWhatsAppTemplate, setMessengerContactEnabled, type MessengerCard } from './sendpulse.ts';
import { NOT_LOOKED_MARK } from './notLooked.ts';
import { getTelegramBotSettingEnabled } from './borrowerNotificationDelivery.ts';
import { type CashOutLang, cashOutVideoUrl } from './messengerCashOutHelp.ts';
import { callTelegramApi, sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';
import { changeTimeLinkButton } from './callReschedule.ts';
import { cancelCallButton, cancelUpcomingCall } from './callCancel.ts';
import { formatCallTimeForTeam } from './videoCall.ts';
import { describeHeldRequests } from './loanRequestHold.ts';
import { sendEmail } from './email.ts';
import { isPlaceholderEmail } from './placeholderEmail.ts';
import { FB_GROUP_URL } from './facebookSteps.ts';
import { sendFacebookSteps } from './facebookStepsSend.ts';
import { loadNeedsIdCheck } from './preKycGate.ts';
import { testAccountRow } from './testAccount.ts';
import { idApprovalBlock, type IdEvent, isIdTrackUser, sendIdTelegram } from './idTrack.ts';
import { ladderGateOf } from './adminCreditLevel.ts';
import { autoRejectForStrikes, loadCallStrikes, REJECT_LABEL, type StrikeReason, strikeVerdict } from './callStrikes.ts';
import { BETS_SETTING_KEY, smallBetsUnder } from './betSize.ts';
import { CLOSED_WORDS, closedBody, closedKindOf, type ClosedKind, type ClosedLoan } from './closedWords.ts';
import { HOME_HOLD_BODY, HOME_HOLD_TITLE, isOnLinkedHold } from './linkedHoldGate.ts';
import { saidPayText } from './saidPay.ts';
import { loadSignUpPay } from './saidPayLoad.ts';
import { loanLock } from './spendingRule.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

// 'no_show' only applies to 'call' requests: back to none, so they can book again.
export type LoanAccessDecision = 'approved' | 'rejected' | 'no_show';

// The borrower app lives at moodeng.app (app.moodeng.credit doesn't resolve) — the fallback only
// matters if none of the env vars are set.
export const SITE_URL = (Deno.env.get('VITE_SITE_URL') ?? Deno.env.get('MOODENG_APP_URL') ?? Deno.env.get('SITE_URL') ?? 'https://moodeng.app').replace(/\/$/, '');
// Opens the loan-request flow straight away (RequestBoard reads ?applyLoan=1).
export const APPLY_URL = `${SITE_URL}/request-board?applyLoan=1`;
// Pre-KYC gate (preKycGate.ts): where an unverified borrower books / rebooks, and where approval
// sends them next (ID verification).
export const CONNECT_URL = `${SITE_URL}/onboarding/connect`;
export const VERIFY_URL = `${SITE_URL}/verify-world-id`;
// Where admins actually talk to the borrower: the Moodeng Credit Page inbox (SendPulse mirrors it).
export const PAGE_INBOX_URL = 'https://business.facebook.com/latest/inbox/messenger?asset_id=1148756028310286';

// Telegram callback_data for the admin buttons: "la:<a|r|n>:<request uuid>".
export const LOAN_ACCESS_CALLBACK_PREFIX = 'la:';
const DECISION_CODE: Record<LoanAccessDecision, string> = { approved: 'a', rejected: 'r', no_show: 'n' };
const CODE_DECISION: Record<string, LoanAccessDecision> = { a: 'approved', r: 'rejected', n: 'no_show' };
export const buildDecisionCallback = (decision: LoanAccessDecision, requestId: string) =>
   `${LOAN_ACCESS_CALLBACK_PREFIX}${DECISION_CODE[decision]}:${requestId}`;
export const parseDecisionCallback = (data?: string | null): { decision: LoanAccessDecision; requestId: string } | null => {
   const match = (data ?? '').match(/^la:([arn]):([0-9a-f-]{36})$/i);
   if (!match) return null;
   return { decision: CODE_DECISION[match[1].toLowerCase()], requestId: match[2] };
};

// After the call (George, 2026-12-29): "Showed up" only says that they came. The yes for a loan is a press of its own.
// callback_data "ld:<y|n>:<user uuid>".
export const loanDecisionButtons = (userId: string) => [
   [
      { text: '🔓 Approve for loan', callback_data: `ld:y:${userId}` },
      { text: '🚫 Reject', callback_data: `ld:n:${userId}` }
   ]
];
export const parseLoanDecisionCallback = (data?: string | null): { yes: boolean; userId: string } | null => {
   const match = (data ?? '').match(/^ld:([yn]):([0-9a-f-]{36})$/i);
   return match ? { yes: match[1].toLowerCase() === 'y', userId: match[2].toLowerCase() } : null;
};

/** Keeps who said it and when (loan_decisions), for Admin → Calls → After the call. Never stops the decision itself. */
export const rememberDecision = async (svc: SupabaseClient, userId: string, what: 'came' | 'loan_yes', by: string) => {
   try {
      const { error } = await svc.from('loan_decisions').insert({ user_id: userId, what, by_name: by });
      if (error) console.error('loanAccess: who decided was not kept', what, userId, error.message);
   } catch (err) {
      console.error('loanAccess: who decided was not kept', what, userId, err instanceof Error ? err.message : err);
   }
};

// The admin buttons for a request: attendance for a 'call' request, approve/reject otherwise.
export const decisionKeyboard = (request: { id: string; kind?: string | null }) =>
   request.kind === 'call'
      ? [
           [
              { text: '✅ Showed up', callback_data: buildDecisionCallback('approved', request.id) },
              { text: '❌ No-show', callback_data: buildDecisionCallback('no_show', request.id) }
           ],
           [{ text: '🚫 Reject', callback_data: buildDecisionCallback('rejected', request.id) }]
        ]
      : [
           [
              { text: '✅ Approve', callback_data: buildDecisionCallback('approved', request.id) },
              { text: '❌ Reject', callback_data: buildDecisionCallback('rejected', request.id) }
           ]
        ];

// Admin approval cards go to the admins-only KYC channel (same place KYC alerts land), falling back
// to the private team channel. Never the lender or support group.
export const getAdminChatId = async (svc: SupabaseClient): Promise<string | null> => {
   const { data } = await svc
      .from('telegram_bot_settings')
      .select('key, value')
      .in('key', ['kyc_alert_chat_id', 'team_group_chat_id']);
   const byKey = new Map<string, string>((data ?? []).map((row: { key: string; value: string }) => [row.key, row.value]));
   return byKey.get('kyc_alert_chat_id') || Deno.env.get('TEAM_TELEGRAM_CHAT_ID') || byKey.get('team_group_chat_id') || null;
};

// Call changes (moved, cancelled, slot freed) go to their own group — setting call_changes_chat_id,
// registered with /chatid — so the team sees every rearranged call in one place. Admin chat until set.
export const getCallChangesChatId = async (svc: SupabaseClient): Promise<string | null> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'call_changes_chat_id').maybeSingle();
   return (data as { value?: string } | null)?.value || (await getAdminChatId(svc));
};

export type RequestRow = {
   id: string;
   user_id: string;
   kind?: string | null;
   display_name: string | null;
   reason: string | null;
   referral_code: string | null;
   channel: string;
   status: string;
   created_at: string;
};

export type BorrowerRow = {
   id: string;
   username: string | null;
   email: string | null;
   display_name: string | null;
   chat_id: string | number | null;
   notif_account_activity: boolean | null;
   is_didit: string | null;
   didit_id_status: string | null;
   messenger_psid: string | null;
   messenger_verified_at: string | null;
   whatsapp_verified_at: string | null;
   whatsapp_contact_id?: string | null;
   notif_whatsapp?: boolean | null;
   loan_access_status: string | null;
   is_world_id?: string | null;
   video_call_starts_at?: string | null;
   video_call_timezone?: string | null;
   video_call_confirmed_at?: string | null;
   video_call_booking_uid?: string | null;
   is_test?: boolean | null;
};

export const BORROWER_COLUMNS =
   'id, username, email, display_name, chat_id, notif_account_activity, is_didit, is_world_id, didit_id_status, messenger_psid, messenger_verified_at, whatsapp_verified_at, whatsapp_contact_id, notif_whatsapp, loan_access_status, video_call_starts_at, video_call_timezone, video_call_confirmed_at, video_call_booking_uid, is_test';
export const REQUEST_COLUMNS = 'id, user_id, kind, display_name, reason, referral_code, channel, status, created_at';

export const shortId = (id: string) => id.slice(0, 8);

export const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

export const who = (u: Pick<BorrowerRow, 'display_name' | 'username' | 'email' | 'id'>, fallbackName?: string | null) =>
   [fallbackName || u.display_name, u.username ? `@${u.username}` : null, u.email].filter(Boolean).join(' · ') || u.id;

// ---- Admin ping (on submit) -------------------------------------------------------------------

/**
 * Call prep from their pre-screening (if they did one): what they typed, what their proof of income
 * showed, and what to ask on the call (the AI's flags). Short, so the call card stays readable.
 */
const preScreeningCallPrep = async (svc: SupabaseClient, userId: string): Promise<string[]> => {
   const { data } = await svc
      .from('pre_screenings')
      .select('id, questions, grade')
      .eq('user_id', userId)
      .neq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const row = data as {
      id: string;
      questions: Array<{ id: string; text: string; kind?: string }> | null;
      grade: {
         summary?: string;
         flags?: string[];
         answers?: Array<{ q: string; transcript: string | null }>;
         income?: { read?: { readable?: boolean; doc_type?: string | null; monthly_income_usd?: number | null; holder_name?: string | null } | null } | null;
      } | null;
   } | null;
   if (!row?.grade) return [];
   const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
   const answers = (row.questions ?? [])
      .map((q) => {
         const said = row.grade?.answers?.find((a) => a.q === q.id)?.transcript;
         return said ? `  • ${clip(q.text, 40)} — “${clip(said, 140)}”` : null;
      })
      .filter((l): l is string => Boolean(l));
   const read = row.grade.income?.read;
   const income = read?.readable
      ? `  • Proof of income: ${[read.doc_type?.replace(/_/g, ' '), read.holder_name, read.monthly_income_usd != null ? `~$${Math.round(read.monthly_income_usd)}/month` : null].filter(Boolean).join(' · ')}`
      : null;
   const ask = (row.grade.flags ?? []).filter((f) => !f.startsWith(NOT_LOOKED_MARK)).slice(0, 3).map((f) => `  • ${clip(f, 160)}`);
   return [
      '',
      '📝 Their pre-screening:',
      ...answers,
      ...(income ? [income] : []),
      ...(ask.length ? ['❓ Ask on the call:', ...ask] : []),
      `  ▶️ Full answers + video: ${SITE_URL}/admin/pre-screening?screen=${row.id}`,
      ''
   ];
};

export const notifyAdminsOfRequest = async (svc: SupabaseClient, request: RequestRow, borrower: BorrowerRow) => {
   const kyc = borrower.is_didit ?? borrower.didit_id_status ?? 'unknown';
   // The Facebook profile name, straight from SendPulse — compare it with the KYC name.
   const fbName = borrower.messenger_psid ? messengerDisplayName(await getMessengerContact(borrower.messenger_psid)) : null;
   // Every chat app they verified (not the LINE app — "Line" used to mean "contact line" here).
   const verified = [
      borrower.messenger_verified_at ? `Messenger ✅${fbName ? ` (Facebook name: ${fbName})` : ''}` : null,
      borrower.whatsapp_verified_at ? 'WhatsApp ✅' : null
   ].filter(Boolean);
   const contact = verified.length ? verified.join(' · ') : 'no verified chat app';
   const onboarding = await loadOnboardingTimeline(svc, borrower.id);
   // The bio they filled in the Connect filter — so you know their situation before the call.
   const { data: bio } = await svc
      .from('users')
      .select('profession, income_type, income_description, monthly_income, monthly_expenses, payday_type')
      .eq('id', borrower.id)
      .maybeSingle();
   const work = [bio?.profession, bio?.income_type, bio?.income_description].filter(Boolean).join(' · ');
   // The pay they said, or our own band said as ours (saidPay.ts).
   const pay = bio?.monthly_income ? (saidPayText(bio.monthly_income, await loadSignUpPay(svc, borrower.id)) ?? bio.monthly_income) : null;
   const money = [
      pay ? `income ${pay}` : null,
      bio?.monthly_expenses ? `expenses ${bio.monthly_expenses}` : null,
      bio?.payday_type ? `payday ${bio.payday_type}` : null
   ]
      .filter(Boolean)
      .join(' · ');

   // Referred borrowers' calls are Emma's setup calls (local exchange: deposit, cash out, repay).
   const { data: ref } = await svc.from('users').select('redeemed_referral_code_id, facebook_name').eq('id', borrower.id).maybeSingle();
   const { data: refCode } = ref?.redeemed_referral_code_id
      ? await svc.from('referral_codes').select('code').eq('id', ref.redeemed_referral_code_id).maybeSingle()
      : { data: null };
   const referral = refCode?.code ?? request.referral_code ?? null;

   // Affiliate link + pre-screening: "Pre-screen: 🟢 Good · 86/100 · from X's link" or "⚠️ … no pre-screening".
   const { data: screening } = await svc.rpc('team_screening_line', { p_user_id: borrower.id });
   const prep = await preScreeningCallPrep(svc, borrower.id).catch(() => [] as string[]);

   const isCall = request.kind === 'call';
   // Not KYC'd yet → this is the pre-KYC gate: Showed up unlocks ID verification, not the loan.
   const preKyc = await loadNeedsIdCheck(svc, borrower.id, borrower);
   const lines = [
      isCall
         ? referral
            ? '📞 Referred borrower booked their setup call with Emma'
            : '📞 New borrower booked their intro call'
         : '🤝 New borrower wants to connect',
      borrower.is_test ? '🧪 Test account' : null,
      preKyc ? '🪪 Not ID-verified yet — after you approve them they apply, and verify their ID as the last step.' : null,
      `Who: ${who(borrower, request.display_name)}`,
      `KYC: ${kyc}`,
      `Contact: ${contact}`,
      ...signupLines(onboarding),
      work ? `Work: ${work}` : null,
      money ? `Money: ${money}` : null,
      isCall && borrower.video_call_starts_at ? `Call: ${formatCallTimeForTeam(borrower.video_call_starts_at, borrower.video_call_timezone)}` : null,
      referral ? `Referral: ${referral}` : null,
      typeof screening === 'string' && screening ? screening : null,
      ...prep,
      `Why: ${request.reason?.trim() || '—'}`,
      photoCheckLine(ref?.facebook_name),
      ...timelineLines(onboarding),
      '',
      isCall
         ? `After the call, tap Showed up or No-show. Showed up only says they came: the yes for a loan comes after it. Or type /showed ${shortId(request.id)} · /noshow ${shortId(request.id)}`
         : `Chat with them in the Page inbox, then decide. Or type /approve ${shortId(request.id)} · /reject ${shortId(request.id)}`
   ].filter((l) => l !== null) as string[];
   const text = lines.join('\n');

   const adminChat = await getAdminChatId(svc);
   if (adminChat) {
      try {
         // Remembered as the borrower's loan_access card: whoever decides (here, /approve, the admin
         // panel, the call cards, auto no-show) stamps its after-state.
         await sendAdminCard(svc, adminChat, {
            kind: 'loan_access',
            refId: borrower.id,
            text,
            keyboard: [
               ...decisionKeyboard(request),
               [{ text: '💬 Open Page inbox', url: PAGE_INBOX_URL }, openInAdminButton(borrower.id, borrower.username)],
               // Move or drop the call from right here (callReschedule.ts / callCancel.ts).
               ...(isCall && borrower.video_call_booking_uid ? [[await changeTimeLinkButton(borrower.id), cancelCallButton(borrower.id)]] : []),
               ...testAccountRow(borrower.id, borrower.is_test)
            ]
         });
      } catch (err) {
         console.error('loanAccess: admin telegram ping failed', err instanceof Error ? err.message : err);
      }
   }

   // Discord webhooks can't carry working buttons, so Discord is notify-only — remembered under the
   // same loan_access ref, so the decision (from anywhere) edits it to APPROVED / REJECTED / NO-SHOW.
   await postDiscord(
      {
         content: `${lines.slice(0, -2).join('\n')}\nDecide in the Telegram admin channel.\n${OPEN_IN_ADMIN_TEXT}: <${adminUserUrl(borrower.id, borrower.username)}>`
      },
      { prefer: ['DISCORD_KYC_WEBHOOK_URL'], ref: { svc, kind: 'loan_access', refId: borrower.id } }
   );
};

// ---- Borrower notification (on decision / expiry) ---------------------------------------------

const BORROWER_MESSAGES = {
   // Emma's "Post-meeting recap".
   approved: {
      title: "🎉 You're approved!",
      body: 'Great meeting you! Tap to request your first loan.\n⚠️ Pay on time: missed payments are flagged and close your account.\nPS: reply here with your other social media so we can reach you.',
      url: APPLY_URL
   },
   // Rejected after the call. Rejected is final, so no "contact Emma for funding" line; invite them
   // to the Voices Against Unfair Loan group instead, and the button opens it (George, 2026-11-14).
   rejected: {
      title: 'About your Moodeng application',
      body: "We're sorry — your application has been closed. You're welcome to join our Facebook group, Voices Against Unfair Loan, for tips on avoiding unfair loans: facebook.com/groups/voicesunfairloan",
      url: FB_GROUP_URL
   },
   // Rejected before any screening call (no call attended, none missed): point them to other PH
   // lenders instead (George, 2026-11-11). Sent without a button — there's no next step with us.
   rejected_pre_call: {
      title: 'Thank you for your interest in Moodeng Credit',
      body:
         "We're sorry, we're not the right fit for you right now. These apps may be able to help:\n" +
         '• Tala: tala.ph\n' +
         '• Maya: maya.ph\n' +
         '• GCash (GLoan / GCredit): gcash.com\n' +
         '• BillEase: billease.ph\n' +
         'We wish you all the best! 🦛',
      url: SITE_URL
   },
   // Automatic rejections (callStrikes.ts): just the reason, no button (George, 2026-11-19).
   rejected_missed_calls: {
      title: 'About your Moodeng application',
      body: "We're sorry — you missed 2 of your booked calls, so your application has been closed.",
      url: SITE_URL
   },
   // Pre-screening: costs still to come are too high for their income. Never mentions health.
   rejected_income: {
      title: 'About your Moodeng application',
      body: "Thank you for your answers. We're sorry, we can't offer you a loan right now: your monthly costs are high compared with your income, and we don't want a loan to make things harder for you. We wish you all the best 🦛",
      url: SITE_URL
   },
   // Income questions said "Not yet" (student, nothing coming in, an allowance). Kind, no amounts, no other
   // lenders: come back when there is money they earn or that comes in every month.
   rejected_not_yet: {
      title: 'Not yet',
      body: "Thank you for your answers. Our loans need money you earn, or money that comes in every month. Come back when you have that — we'd love to help then. 🦛",
      url: SITE_URL
   },
   // Same person as an account we already turned down. Says nothing about how we know.
   rejected_linked: {
      title: CLOSED_WORDS.applied.title,
      body: closedBody('applied'),
      url: SITE_URL
   },
   // A new sign-up who never sent a money paper after two reminders (signupNoPapers.ts). Words from GAPS2.md C.
   rejected_no_papers: {
      title: 'About your Moodeng application',
      body: "We closed your application because we didn't get your papers. Thank you for your time.",
      url: SITE_URL
   },
   // Someone we already approved or lent to, stopped from new loans (gambling in their history, stopNewLoans).
   // Never says why. Which one is picked from their loans (closedWords.ts): repaid everything, still owing
   // (asked to repay it), or approved but never borrowed.
   no_new_loans: {
      title: CLOSED_WORDS.repaid.title,
      body: closedBody('repaid'),
      url: SITE_URL
   },
   // An old loan we closed for them is still being paid off: never "you don't owe us anything".
   no_new_loans_old_loan: {
      title: CLOSED_WORDS.old_loan.title,
      body: closedBody('old_loan'),
      url: SITE_URL
   },
   // Their old loan plan couldn't be read: words that are true for everyone.
   no_new_loans_unknown: {
      title: CLOSED_WORDS.unknown.title,
      body: closedBody('unknown'),
      url: SITE_URL
   },
   no_new_loans_never_borrowed: {
      title: CLOSED_WORDS.applied.title,
      body: closedBody('applied'),
      url: SITE_URL
   },
   no_new_loans_owing: {
      title: CLOSED_WORDS.owing.title,
      body: closedBody('owing'),
      url: `${SITE_URL}/repay`
   },
   // One new borrower per home (linkedHold.ts): someone they live with is still new. Never names who.
   linked_hold: {
      title: 'Not yet 🦛',
      body: "We start with one borrower per home. Once the first one has repaid on time, we'll message you to book your call.",
      url: SITE_URL
   },
   // The same hold when someone in their home was turned down for sending no papers: no loan to wait for.
   linked_hold_home: {
      title: HOME_HOLD_TITLE,
      body: HOME_HOLD_BODY,
      url: SITE_URL
   },
   linked_hold_released: {
      title: 'You can continue 🦛',
      body: 'Good news — you can book your call with our team now.',
      url: CONNECT_URL
   },
   rejected_reschedules: {
      title: 'About your Moodeng application',
      body: "We're sorry — your call was rescheduled too many times, so your application has been closed.",
      url: SITE_URL
   },
   // Emma's "Decline the loan request" script (no-show).
   no_show: {
      title: 'We missed you on the call',
      body: "We're sorry we missed you — your application can't go ahead without the meeting. If you have any questions, please let us know. Should you wish to pursue funding, tap to book a new call, or connect directly with Emma Moodeng on Facebook: facebook.com/emmamoodengcredit",
      url: APPLY_URL
   },
   // Their call was cancelled (e.g. via Cal.com's email link) before it happened — let them rebook.
   call_cancelled: {
      title: 'Your Moodeng call was cancelled',
      body: 'No problem — tap to pick a new time for your 15-minute call. Your application continues right after it.',
      url: APPLY_URL
   },
   // They never tapped "I'll be there" in the hour before, so the call was cancelled.
   spot_released: {
      title: 'Your Moodeng call was cancelled',
      body: "You didn't confirm your call in the hour before, so it was cancelled. No problem — tap to pick a new time that works for you.",
      url: APPLY_URL
   },
   // Open flow: their request is already on the board, so this is just "please talk to us".
   missed_call: {
      title: 'We missed you on the call',
      body: "Your Moodeng video call didn't happen. Message us on Messenger to set a new time.",
      url: `${SITE_URL}/request-board`
   },
   // Same, when their open request was put on hold by the no-show.
   missed_call_request_paused: {
      title: 'We missed you on the call',
      body: "Your Moodeng video call didn't happen, so your loan request is paused for now. Book a new time and it goes straight back on the board.",
      url: `${SITE_URL}/request-board`
   },
   // Unreferred first-timer: their request only goes up once they've attended a call.
   missed_call_request_waiting: {
      title: 'We missed you on the call',
      body: "Your Moodeng video call didn't happen, so your loan request isn't showing to lenders yet. Tap to book a new time — once we've met on the call, your request goes on the board.",
      url: APPLY_URL
   },
   // A no-show that was a mistake (Zoom missed them, or a mis-tap), corrected to "Showed up".
   no_show_corrected: {
      title: 'Sorry for the mix-up',
      body: "We've confirmed you made it to your Moodeng call — thank you. Please ignore our earlier message about booking a new time. If you have a loan request, lenders can see it again.",
      url: `${SITE_URL}/request-board`
   },
   // The same, while nobody has said yes or no to a loan yet.
   no_show_corrected_waiting: {
      title: 'You made it to your call',
      body: "We've confirmed you were on your Moodeng call, thank you. Please ignore our earlier message about booking a new time. Our team is deciding now, and we'll message you.",
      url: `${SITE_URL}/request-board`
   },
   expired: {
      title: 'Still want to borrow with Moodeng?',
      body: "We didn't get to finish connecting. Tap Apply for a loan to reach out again — it only takes a minute.",
      url: APPLY_URL
   }
} as const;

type BorrowerMessageKind = keyof typeof BORROWER_MESSAGES;
const STRIKE_MESSAGE: Record<StrikeReason, BorrowerMessageKind> = {
   missed_calls: 'rejected_missed_calls',
   too_many_reschedules: 'rejected_reschedules',
   income_costs: 'rejected_income',
   linked_account: 'rejected_linked',
   no_income: 'rejected_not_yet',
   // Gambling in their history: closed, and nothing about how we know (the same words as a linked account).
   gambling: 'rejected_linked',
   no_papers: 'rejected_no_papers',
   // The same closed words as betting: nothing about how we know.
   sample_paper: 'rejected_linked'
};
// What the borrower is told on a reject: the strike reason, else before/after the call.
const rejectMessage = (preCall: boolean, strikeReason?: StrikeReason | null): BorrowerMessageKind =>
   strikeReason ? STRIKE_MESSAGE[strikeReason] : preCall ? 'rejected_pre_call' : 'rejected';
type BorrowerMessage = { title: string; body: string; url: string };
/** What a turned-down borrower is told (before any pre-KYC swap): for tests of the automatic reasons. */
export const rejectedMessageFor = (preCall: boolean, strikeReason?: StrikeReason | null) => {
   const kind = rejectMessage(preCall, strikeReason);
   return { kind, message: BORROWER_MESSAGES[kind], preKycSwap: Boolean(PRE_KYC_MESSAGES[kind]) };
};

// Pre-KYC gate: the borrower isn't ID-verified yet, so approval unlocks ID verification (not the
// loan), and anything that sends them back sends them to book again on /onboarding/connect.
const PRE_KYC_MESSAGES: Partial<Record<BorrowerMessageKind, BorrowerMessage>> = {
   approved: {
      title: "🎉 You're approved!",
      body: 'Great meeting you! Tap to request your first loan (last step: a 2-min ID check).\n⚠️ Pay on time: missed payments are flagged and close your account.',
      url: APPLY_URL
   },
   no_show: {
      title: 'We missed you 😢',
      body: 'No problem: tap to pick a new time. We need to meet before you can borrow.',
      url: CONNECT_URL
   },
   call_cancelled: {
      title: 'Your Moodeng call was cancelled',
      body: 'No problem: tap to pick a new time.',
      url: CONNECT_URL
   },
   spot_released: {
      title: 'Your Moodeng call was cancelled',
      body: "You didn't tap ✅ in time, so it was cancelled. Tap to pick a new time.",
      url: CONNECT_URL
   },
   expired: {
      title: 'Still want to borrow with Moodeng?',
      body: "We didn't get to meet yet. Tap to book a 15-minute call with the team — it's the first step to your loan.",
      url: CONNECT_URL
   }
};

// The pre-KYC messages that matter enough to also email (Messenger only lands inside Meta's 24h
// window, and the call can be days after they connected).
const PRE_KYC_EMAIL: ReadonlySet<BorrowerMessageKind> = new Set(['approved', 'no_show']);

// Sent on Messenger after the approval message: one card (was a wall of links), in their language.
// Cash out: our own spoken videos (George, 2026-12-28), Tagalog or English on the page itself.
// No Coins.ph videos: it is gone (George, 2026-12-16). There is no newer repay video yet.
export const approvedVideos = (lang: CashOutLang): { text: string; card: MessengerCard } => ({
   text: lang === 'fil' ? '📺 Panoorin mo muna ang mga ito 👇' : '📺 Watch these first 👇',
   card: {
      title: lang === 'fil' ? '📺 3 maikling video' : '📺 3 short videos',
      subtitle: lang === 'fil' ? 'Bago ang first loan mo: simula at cash out.' : 'Before your first loan: start, cash out.',
      button: { title: lang === 'fil' ? '▶️ Paano magsimula' : '▶️ Get started', url: 'https://www.youtube.com/shorts/G4hibvp-T9g' },
      moreButtons: [
         { title: '▶️ Cash out: GCrypto', url: cashOutVideoUrl('gcrypto', lang) },
         { title: '▶️ Cash out: PDAX', url: cashOutVideoUrl('pdax', lang) }
      ]
   }
});

// The button under the message: same wording on Messenger and Telegram.
const ctaLabel = (msg: BorrowerMessage, kind: BorrowerMessageKind) =>
   msg.url === VERIFY_URL
      ? 'Verify my ID'
      : kind === 'linked_hold_released'
        ? 'Book my call'
      : msg.url === CONNECT_URL || kind === 'no_show' || kind === 'call_cancelled' || kind === 'spot_released'
        ? 'Pick a new time'
        : kind === 'approved' && msg.url === APPLY_URL
          ? 'Request my loan'
          : msg.url === FB_GROUP_URL
            ? 'Join the group'
            : 'Open Moodeng';

// "You're approved" on WhatsApp, for when Messenger can't reach them. Template `moodeng_approved`
// (Utility, en): "Hi {{1}}, your Moodeng Credit account is approved. You can now request your first
// loan. Tap below to get started." with a static "Request a loan" button. Off until Meta approves it.
export const APPROVED_WHATSAPP_SETTING_KEY = 'approved_whatsapp_enabled';
export const buildApprovedWhatsAppTemplate = (firstName: string | null | undefined) => ({
   name: 'moodeng_approved',
   language: { code: 'en' },
   components: [{ type: 'body' as const, parameters: [{ type: 'text' as const, text: firstName?.trim() || 'there' }] }]
});

// Indonesia track: every kind in Bahasa on Telegram (their one channel), always — whatever
// notif_account_activity says. The English Telegram copy below is skipped for them.
const ID_EVENT: Partial<Record<BorrowerMessageKind, IdEvent>> = {
   approved: 'access_approved',
   rejected: 'access_rejected',
   rejected_pre_call: 'access_rejected',
   rejected_missed_calls: 'access_rejected',
   rejected_reschedules: 'access_rejected',
   rejected_income: 'access_rejected',
   rejected_not_yet: 'access_rejected',
   rejected_linked: 'access_rejected',
   no_show: 'call_no_show',
   call_cancelled: 'call_cancelled',
   spot_released: 'call_released',
   missed_call: 'call_no_show',
   missed_call_request_paused: 'call_no_show',
   missed_call_request_waiting: 'call_no_show',
   no_show_corrected: 'no_show_corrected',
   no_show_corrected_waiting: 'no_show_corrected',
   expired: 'access_expired'
};

/**
 * Their own first-loan amount (whole US dollars), or null when we can't be sure of it: the lookup failed,
 * no group on file (members from before the groups), or the group is only the default for someone who
 * never gave their income (which is also what a missing account reads as). Null = say no number at all.
 */
export const knownFirstLoanUsd = async (svc: SupabaseClient, userId: string): Promise<number | null> => {
   try {
      const { data, error } = await svc.rpc('limit_ceiling_for', { p_user: userId });
      if (error) return null;
      const ladder = data as { start?: number | string; group?: string | null; source?: string; answered?: boolean } | null;
      if (!ladder?.group || (ladder.source === 'sign_up' && ladder.answered !== true)) return null;
      const start = Number(ladder.start);
      return Number.isInteger(start) && start > 0 ? start : null;
   } catch {
      return null;
   }
};
/** Staging's approved message named this amount for everyone; it still does while the ladder gate is closed. */
export const STAGING_FIRST_LOAN_USD = 15;
/** Is the ladder gate positively closed (ladder_deploy_state.functions_deployed_at unset, or no such table yet)? */
export const approvalGateClosed = async (svc: SupabaseClient): Promise<boolean> => {
   try {
      const { data, error } = await svc.from('ladder_deploy_state').select('functions_deployed_at').limit(1).maybeSingle();
      return ladderGateOf(data as { functions_deployed_at?: string | null } | null, error) === 'closed';
   } catch {
      return false;
   }
};
/** "your first loan" → "your first $10 loan" (their own amount), for the approved message. */
export const withFirstLoanAmount = (body: string, usd: number) => body.replace('your first loan', () => `your first $${usd} loan`);

/** What we know about someone the moment they are approved. */
export type ApprovedFacts = {
   /** The request of theirs that is waiting right now, in dollars. */
   requestUsd?: number | null;
   /** They were lent money before. */
   borrowedBefore: boolean;
   /** A loan of theirs is still to be repaid. */
   owing: boolean;
   /** Their limit now. */
   limitUsd?: number | null;
};
const APPROVED_PAY_ON_TIME = '⚠️ Pay on time: missed payments are flagged and close your account.';
const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
/**
 * "You're approved" for someone who is not new (George, 2026-12-23: a borrower with a $29 request was told about "your
 * first $15 loan" and asked why 15). Null = a new person with nothing asked yet: the first-loan message. It never says
 * their request is through, because that can still wait for a paper. Pure.
 */
export const returningApprovedMessage = (f: ApprovedFacts): BorrowerMessage | null => {
   if (f.requestUsd && f.requestUsd > 0)
      return {
         title: "🎉 You're approved!",
         body: `We have your ${dollars(f.requestUsd)} loan request. You don't need to make a new one.\n${APPROVED_PAY_ON_TIME}`,
         url: `${SITE_URL}/request-board`
      };
   if (!f.borrowedBefore) return null;
   const next = f.owing
      ? 'You can ask for your next loan once you repay the one you have.'
      : f.limitUsd && f.limitUsd > 0
        ? `You can borrow again, up to ${dollars(f.limitUsd)}.`
        : 'You can borrow again.';
   return {
      title: "🎉 You're approved!",
      body: `Welcome back! ${next}\n${APPROVED_PAY_ON_TIME}`,
      url: f.owing ? `${SITE_URL}/request-board` : APPLY_URL
   };
};
/** Reads those facts. Null = they could not be read: the message stays the one for new people. */
export const loadApprovedFacts = async (svc: SupabaseClient, userId: string): Promise<ApprovedFacts | null> => {
   try {
      const [{ data: loans, error }, { data: user, error: userError }] = await Promise.all([
         svc
            .from('loans')
            .select('loan_amount, loan_status, repayment_status, funded_at, refunded_at, offplatform_settled_at, on_hold_reason, created_at')
            .eq('borrower_user_id', userId)
            .order('created_at', { ascending: false }),
         svc.from('users').select('cs').eq('id', userId).maybeSingle()
      ]);
      if (error || userError || !Array.isArray(loans)) return null;
      type Row = ClosedLoan & { loan_amount?: number | string | null; funded_at?: string | null; on_hold_reason?: string | null; created_at?: string | null };
      const rows = loans as Row[];
      const lent = rows.filter((l) => l.loan_status === 'Lent' && !l.refunded_at);
      // One we turned down (not_sent), or past its 7 days, is not a request of theirs any more.
      const open = rows.find(
         (l) => l.loan_status === 'Requested' && !l.funded_at && l.on_hold_reason !== 'not_sent' && Date.parse(l.created_at ?? '') > Date.now() - 7 * 86_400_000
      );
      return {
         requestUsd: open ? Number(open.loan_amount) || null : null,
         borrowedBefore: lent.length > 0,
         owing: closedKindOf(lent, false) === 'owing',
         limitUsd: Number((user as { cs?: number | string | null } | null)?.cs) || null
      };
   } catch {
      return null;
   }
};

/** Approved with everything in and no call: we never met them. Pure. */
export const withoutTheCall = (body: string) => body.replace(/^Great meeting you! /, 'We checked everything you sent and it looks good, so you don’t need a call. ');

/**
 * Leave the loan apps out of the goodbye? Yes for betting at or over the line of betSize.ts, in all their papers (George
 * 2026-12-29). Also when it can't be read: the closed words are true for everyone, a list of loan apps is not kind to everyone.
 */
export const leaveLoanAppsOut = async (svc: SupabaseClient, userId: string): Promise<boolean> => {
   try {
      const [size, setting] = await Promise.all([
         svc.rpc('betting_size', { p_user: userId }),
         svc.from('telegram_bot_settings').select('value').eq('key', BETS_SETTING_KEY).maybeSingle()
      ]);
      if (size.error) throw new Error(size.error.message);
      const php = Number((size.data as { php?: number | string | null } | null)?.php ?? 0);
      return php > 0 && php >= smallBetsUnder((setting.data as { value?: string | null } | null)?.value);
   } catch (err) {
      console.error('loanAccess: betting not read, goodbye without the loan apps', userId, err instanceof Error ? err.message : err);
      return true;
   }
};

/** Tells the borrower; answers the channels that took it (push, Messenger, Telegram, email) and which words went out. */
export const notifyBorrower = async (
   svc: SupabaseClient,
   borrower: BorrowerRow,
   requestedKind: BorrowerMessageKind,
   opts: { noCall?: boolean } = {}
): Promise<{ ways: string[]; kind: BorrowerMessageKind }> => {
   const ways: string[] = [];
   const idTrack = await isIdTrackUser(svc, borrower.id);
   // The other-lenders list is Philippine apps: Indonesia-track people keep the plain closed message. Someone with a lot of
   // betting gets the closed words the automatic reject sends, without the apps and without a reason.
   const kind: BorrowerMessageKind =
      requestedKind !== 'rejected_pre_call' ? requestedKind : idTrack ? 'rejected' : (await leaveLoanAppsOut(svc, borrower.id)) ? 'rejected_linked' : requestedKind;
   // No button under the pre-call or automatic rejections: there's nothing for them to do on Moodeng.
   const noButton =
      kind === 'rejected_pre_call' || kind === 'rejected_missed_calls' || kind === 'rejected_reschedules' || kind === 'rejected_income' || kind === 'rejected_not_yet' || kind === 'rejected_linked' || kind === 'rejected_no_papers' || kind === 'no_new_loans' || kind === 'no_new_loans_never_borrowed' || kind === 'linked_hold' || kind === 'linked_hold_home';
   const idEvent = ID_EVENT[kind];
   if (idTrack && idEvent) await sendIdTelegram(svc, borrower.id, idEvent);
   const preKycMsg = PRE_KYC_MESSAGES[kind] && (await loadNeedsIdCheck(svc, borrower.id, borrower)) ? PRE_KYC_MESSAGES[kind] : undefined;
   const usual: BorrowerMessage = preKycMsg ?? BORROWER_MESSAGES[kind];
   const baseMsg: BorrowerMessage = kind === 'approved' && opts.noCall ? { ...usual, body: withoutTheCall(usual.body) } : usual;
   // "Your first loan" carries their own amount only when their group is known; otherwise no number.
   // Ladder gate CLOSED: staging's exact text, "your first $15 loan", for everyone (final review 2026-11-30).
   const gateClosed = kind === 'approved' ? await approvalGateClosed(svc) : false;
   // Someone who borrowed before, or has a request in, is not told about a first loan. ID check still to do: that message.
   const facts = kind === 'approved' && !idTrack && !preKycMsg ? await loadApprovedFacts(svc, borrower.id) : null;
   const returning = facts ? returningApprovedMessage(facts) : null;
   const firstLoanUsd = returning ? null : gateClosed ? STAGING_FIRST_LOAN_USD : kind === 'approved' && !idTrack ? await knownFirstLoanUsd(svc, borrower.id) : null;
   const msg: BorrowerMessage = firstLoanUsd ? { ...baseMsg, body: withFirstLoanAmount(baseMsg.body, firstLoanUsd) } : (returning ?? baseMsg);
   if (preKycMsg && PRE_KYC_EMAIL.has(kind) && borrower.email) {
      try {
         await sendEmail(borrower.email, msg.title, `${msg.body}\n\n${msg.url}`);
         ways.push('email');
      } catch (err) {
         console.error('loanAccess: email failed for', borrower.id, err instanceof Error ? err.message : err);
      }
   }
   try {
      const buildPayload = (_locale: PushLocale): PushPayload => ({
         type: 'loan_access_decision',
         title: msg.title,
         body: msg.body,
         url: msg.url,
         tag: 'loan-access',
         requireInteraction: kind === 'approved'
      });
      const pushed = await sendPushToUser(svc, borrower.id, buildPayload, { urgency: 'high' });
      if ((pushed as { sent?: number } | undefined)?.sent) ways.push('push');
   } catch (err) {
      console.error('loanAccess: push failed for', borrower.id, err instanceof Error ? err.message : err);
   }

   // Messenger too (lands only inside Meta's 24h window — e.g. they chatted around the call).
   const messenger = await sendMessengerMessage(borrower.messenger_psid, {
      text: `${msg.title}\n${msg.body}`,
      ...(noButton ? {} : { card: { title: '👉 Next step', button: { title: ctaLabel(msg, kind), url: msg.url } } }),
      ...(kind === 'approved' ? { byTeam: true } : { label: `loan_access_${kind}` })
   });
   if (messenger.ok) ways.push('Messenger');
   if (!messenger.ok && messenger.reason !== 'no_contact') console.log('loanAccess: messenger skipped for', borrower.id, messenger.reason);
   // Approved but Messenger couldn't tell them (outside its 24h window): the WhatsApp template.
   // Its fixed words say "your first loan", like the videos below: only for someone new. (The text picks its own words.)
   if (kind === 'approved' && !returning && !messenger.ok && borrower.whatsapp_contact_id && borrower.notif_whatsapp !== false) {
      if (await getTelegramBotSettingEnabled(svc, APPROVED_WHATSAPP_SETTING_KEY).catch(() => false)) {
         const firstName = (borrower.display_name ?? '').trim().split(/\s+/)[0] || borrower.username || null;
         const sent = await sendWhatsAppTemplate(borrower.whatsapp_contact_id, buildApprovedWhatsAppTemplate(firstName));
         console.log('loanAccess: whatsapp approved for', borrower.id, sent.ok ? 'sent' : `not sent (${sent.reason})`);
      }
   }
   // No real email (phone / TikTok sign-up): the email above was skipped, so they also get a text —
   // otherwise an approval outside Messenger's 24h window can reach them by push only (2026-11-23).
   if (kind === 'approved' && isPlaceholderEmail(borrower.email)) {
      const { data: sms } = await svc.rpc('approved_sms', { p_user: borrower.id }).then(
         (r: { data: unknown }) => r,
         () => ({ data: 'failed' })
      );
      console.log('loanAccess: approved text for', borrower.id, sms);
   }
   // Approved: add Emma + join the group, right after "You're approved" and only for approved people,
   // so nobody rejected asks to join (George, 2026-11-15). Once per call; Indonesia track skipped.
   if (kind === 'approved' && !idTrack) {
      const steps = await sendFacebookSteps(svc, { ...borrower, video_call_starts_at: borrower.video_call_starts_at ?? null }, { force: false }).catch((err) => ({
         ok: false as const,
         reason: err instanceof Error ? err.message : String(err)
      }));
      if (!steps.ok) console.log('loanAccess: facebook steps not sent for', borrower.id, steps.reason);
   }
   // Approved: the how-to videos right after, so they know how to get started and cash out
   // before their first loan (George, 2026-10-13). Not for Indonesia: these are GCrypto and PDAX, pesos.
   if (kind === 'approved' && !returning && !idTrack && messenger.ok) {
      const { data: account } = await svc.from('users').select('preferred_locale').eq('id', borrower.id).maybeSingle();
      const lang: CashOutLang = (account as { preferred_locale?: string | null } | null)?.preferred_locale === 'fil' ? 'fil' : 'en';
      const videos = await sendMessengerMessage(borrower.messenger_psid, { ...approvedVideos(lang), byTeam: true });
      if (!videos.ok) console.log('loanAccess: approval videos skipped for', borrower.id, videos.reason);
   }

   if (borrower.chat_id && borrower.notif_account_activity !== false && !idTrack) {
      try {
         await sendTelegramMessage(borrower.chat_id, `${msg.title}\n\n${msg.body}`, noButton ? {} : {
            inlineKeyboard: [
               [
                  {
                     text:
                        msg.url === VERIFY_URL
                           ? 'Verify my ID'
                           : msg.url === CONNECT_URL
                             ? 'Book a call'
                             : msg.url === APPLY_URL
                               ? kind === 'no_show' || kind === 'call_cancelled' || kind === 'spot_released'
                                  ? 'Book a new time'
                                  : 'Apply for a loan'
                               : msg.url === FB_GROUP_URL
                                 ? 'Join the group'
                                 : 'Open Moodeng',
                     url: msg.url
                  }
               ]
            ]
         });
         ways.push('Telegram');
      } catch (err) {
         console.error('loanAccess: telegram failed for', borrower.id, err instanceof Error ? err.message : err);
      }
   }
   return { ways, kind };
};

// ---- Decide (admin Approve / Reject) ----------------------------------------------------------

// True when a Reject comes before any screening call: they never attended one, never missed one
// (no no-show on record, and no booked call whose start time has passed). Those get the kind
// "other lenders" message; everyone else (no-shows, rejected after the call) keeps the old one.
const isBeforeAnyCall = async (svc: SupabaseClient, borrower: BorrowerRow): Promise<boolean> => {
   if (borrower.video_call_starts_at && Date.parse(borrower.video_call_starts_at) <= Date.now()) return false;
   const [{ data: user }, { count: noShows }] = await Promise.all([
      svc.from('users').select('video_call_outcome').eq('id', borrower.id).maybeSingle(),
      svc.from('loan_access_requests').select('id', { count: 'exact', head: true }).eq('user_id', borrower.id).eq('status', 'no_show')
   ]);
   return !user?.video_call_outcome && !noShows;
};

// `stamp` is the after-state written on the person's admin cards (adminCards.ts).
export type DecideResult =
   | { ok: true; request: RequestRow; borrower: BorrowerRow; summary: string; stamp: CardStamp; autoRejected?: StrikeReason }
   // retry: nothing changed and the card keeps its buttons (e.g. an Indonesian whose KYC isn't approved yet).
   | { ok: false; summary: string; stamp?: CardStamp; retry?: boolean };

// The header of a decided loan-access / call card: the decision, then what it means for the person.
// came = they were on the call, and nobody has said yes or no to a loan yet.
export const loanAccessStampHeader = (decision: LoanAccessDecision | 'attended' | 'corrected' | 'came', name: string) =>
   decision === 'approved'
      ? `🔓 CAN BORROW — ${name} is approved and can now apply for a loan`
      : decision === 'came'
        ? `✅ SHOWED UP — ${name} came to the call. No yes for a loan yet`
      : decision === 'rejected'
        ? `❌ REJECTED — ${name}'s application is closed`
        : decision === 'no_show'
          ? `🚫 NO-SHOW — ${name} was asked to book a new call`
          : decision === 'corrected'
            ? `✅ SHOWED UP — no-show corrected; ${name} was told to ignore the rebook message`
            : `✅ SHOWED UP — ${name}'s attendance is recorded`;

// Resolves "/approve <arg>" arguments: a request-id prefix (from the card) or the borrower's
// @username. Only pending requests are considered.
export const findPendingRequest = async (svc: SupabaseClient, arg: string): Promise<RequestRow | null | 'ambiguous'> => {
   const clean = arg.trim().replace(/^@/, '');
   if (!clean) return null;

   const { data: pending } = await svc
      .from('loan_access_requests')
      .select(REQUEST_COLUMNS)
      .eq('status', 'pending');
   const rows = (pending ?? []) as RequestRow[];

   const byId = rows.filter((r) => r.id.toLowerCase().startsWith(clean.toLowerCase()));
   if (byId.length === 1) return byId[0];
   if (byId.length > 1) return 'ambiguous';

   // Case-insensitive exact match: escape ilike's wildcards, since usernames often contain "_".
   const { data: user } = await svc.from('users').select('id').ilike('username', escapeLike(clean)).maybeSingle();
   return rows.find((r) => r.user_id === user?.id) ?? null;
};

/** When they came to the call this request is about, if somebody pressed "Showed up" already. */
const cameToCallAt = async (svc: SupabaseClient, requestId: string): Promise<string | null> => {
   const { data } = await svc
      .from('loan_access_requests')
      .select('users!inner(video_call_outcome, video_call_outcome_at)')
      .eq('id', requestId)
      .eq('status', 'pending')
      .eq('kind', 'call')
      .maybeSingle();
   const user = (data as { users?: { video_call_outcome?: string | null; video_call_outcome_at?: string | null } } | null)?.users;
   return user?.video_call_outcome === 'attended' ? (user.video_call_outcome_at ?? null) : null;
};

export const decideLoanAccess = async (
   svc: SupabaseClient,
   requestId: string,
   decision: LoanAccessDecision,
   decidedBy: string,
   // An automatic reject (callStrikes.ts): its own message, and the reason recorded on the user.
   // noCall: approved with everything in and checked, and no call (cleanLoan.ts).
   // skipSpending: said by somebody who may let them borrow before we saw the account they spend from (spendingRule.ts).
   opts: { strikeReason?: StrikeReason | null; noCall?: boolean; skipSpending?: boolean } = {}
): Promise<DecideResult> => {
   const now = new Date().toISOString();

   // Indonesia track: no ✅ until Didit has approved their ID. Nothing is decided; a "Showed up" still
   // records that they attended, so the auto no-show can't mark them absent meanwhile.
   if (decision === 'approved') {
      const { data: target } = await svc.from('loan_access_requests').select('user_id, kind, status').eq('id', requestId).maybeSingle();
      const blocked = target?.status === 'pending' ? await idApprovalBlock(svc, target.user_id) : null;
      if (blocked) {
         if (target.kind === 'call') {
            const { data: marked } = await svc
               .from('users')
               .update({ video_call_outcome: 'attended', video_call_outcome_at: now })
               .eq('id', target.user_id)
               .is('video_call_outcome', null)
               .select('id');
            if (marked?.length) await sendIdTelegram(svc, target.user_id, 'attended_kyc_pending');
         }
         return { ok: false, retry: true, summary: `${blocked}${target.kind === 'call' ? ' Attendance is recorded; approve once KYC is approved.' : ''}` };
      }
      // The same for the account they spend from. "Showed up" is a press of its own and never waits for this.
      const locked = target?.status === 'pending' ? await loanLock(svc, target.user_id, opts.skipSpending) : null;
      if (locked) return { ok: false, retry: true, summary: locked };
   }

   // Someone already saw them on the call: a late No-show tap on an old card changes nothing.
   const cameAt = decision === 'rejected' ? null : await cameToCallAt(svc, requestId);
   if (decision === 'no_show' && cameAt) return { ok: false, summary: 'Already marked as came to the call — nothing changed.' };

   // Conditional on still-pending, so two admins tapping at once can't double-decide.
   const { data: request, error } = await svc
      .from('loan_access_requests')
      .update({ status: decision, decided_at: now, decided_by: decidedBy })
      .eq('id', requestId)
      .eq('status', 'pending')
      .select(REQUEST_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);

   if (!request) {
      const { data: existing } = await svc.from('loan_access_requests').select('status, decided_by').eq('id', requestId).maybeSingle();
      return {
         ok: false,
         summary: existing
            ? `Already ${existing.status}${existing.decided_by ? ` by ${existing.decided_by}` : ''} — nothing changed.`
            : 'That request no longer exists.'
      };
   }

   // A no-show goes back to 'none' so they can book again; a call request also records attendance.
   const attendance =
      request.kind === 'call' && decision !== 'rejected'
         ? // When they came stays as it was pressed; the yes has its own time.
           { video_call_outcome: decision === 'approved' ? 'attended' : 'no_show', video_call_outcome_at: cameAt ?? now }
         : {};
   const { data: borrower, error: userError } = await svc
      .from('users')
      .update({
         loan_access_status: decision === 'no_show' ? 'none' : decision,
         ...(decision === 'approved' ? { loan_access_approved_at: now, loan_access_seen_at: null } : {}),
         ...(decision === 'rejected' ? { loan_access_reject_reason: opts.strikeReason ?? null } : {}),
         ...attendance
      })
      .eq('id', request.user_id)
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (userError) throw new Error(userError.message);
   if (!borrower) return { ok: false, summary: 'Borrower account not found.' };
   if (decision === 'approved') await rememberDecision(svc, request.user_id, 'loan_yes', decidedBy);

   // A no-show parks any open request they have (database trigger); say which one.
   const held = decision === 'no_show' ? await describeHeldRequests(svc, request.user_id) : '';

   // Flip every card about this person (request card, call-start and "Did they show up?" cards) to
   // its after-state before the slower borrower messages go out.
   let stamp: CardStamp = {
      header: loanAccessStampHeader(decision, personName(borrower, request.display_name)),
      detail: held || null,
      by: decidedBy,
      ...(decision === 'no_show' ? { buttons: cameAfterAllButtons(request.user_id) } : {}),
      // Rejected: the card then asks for how long (for good until someone picks), and can undo it.
      ...(decision === 'rejected'
         ? { detail: REJECT_FOLLOW_UP_ASK, buttons: rejectFollowUpButtons(request.user_id) }
         : {})
   };
   // A no-show keeps its cards remembered, so "They came after all" can stamp them all again later; a
   // reject keeps them for its follow-up buttons (for good / for now / approve after all).
   const cards = await stampCardsCounted(svc, 'loan_access', request.user_id, stamp, { final: decision === 'approved' });

   const preCall = decision === 'rejected' && (await isBeforeAnyCall(svc, borrower));

   // Rejected is final: a call they still have booked comes off Cal.com (its Zoom meeting and the
   // hosts' calendar events go with it), so nobody turns up for it. Never blocks the reject itself.
   let callNote = '';
   if (decision === 'rejected') {
      try {
         const why = await cancelUpcomingCall(svc, request.user_id, `${decidedBy} (rejected)`, { stamp: false });
         if (!why) callNote = '\n🗑️ Their booked call was cancelled.';
         else if (why !== 'No upcoming call.') callNote = `\n⚠️ Their booked call was NOT cancelled: ${why}`;
      } catch (err) {
         console.error('loanAccess: cancel call on reject failed', err instanceof Error ? err.message : err);
         callNote = '\n⚠️ Their booked call was NOT cancelled — cancel it on Cal.com.';
      }
   }

   // A no-show that is their 2nd missed call: no "book a new time" — they're rejected just below.
   const strikeOut = decision === 'no_show' ? strikeVerdict(await loadCallStrikes(svc, request.user_id)) : null;
   const told = strikeOut ? null : await notifyBorrower(svc, borrower, decision === 'rejected' ? rejectMessage(preCall, opts.strikeReason) : decision, { noCall: opts.noCall });

   const verb =
      decision === 'approved'
         ? `✅ Approved for a loan${opts.noCall ? ', no call' : ''}:`
         : decision === 'no_show'
           ? '❌ No-show:'
           : opts.strikeReason
             ? `🚫 Rejected automatically (${REJECT_LABEL[opts.strikeReason].replace(/^auto: /, '')}):`
             : preCall
             ? `🚫 Rejected before the call${told?.kind === 'rejected_pre_call' ? ' (sent other lenders)' : ''}:`
             : '🚫 Rejected';
   let summary = `${verb} ${who(borrower, request.display_name)} — by ${decidedBy}${held ? `\n${held}` : ''}${callNote}`;
   // The card on Discord says it already. A call that could not be cancelled is not on the card, so that is still posted.
   if (!cards.discord || callNote.includes('⚠️')) await postDiscord({ content: `🤝 Loan access ${summary}` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   const autoRejected = strikeOut ? await autoRejectForStrikes(svc, request.user_id) : null;
   if (autoRejected) {
      summary += '\n🤖 That was their 2nd missed call, so they were rejected automatically and told why.';
      stamp = { header: `${loanAccessStampHeader('rejected', personName(borrower, request.display_name))} (missed 2 calls)`, detail: REJECT_FOLLOW_UP_ASK, by: decidedBy, buttons: rejectFollowUpButtons(request.user_id) };
   } else if (strikeOut) {
      // The reject didn't go through after all: send the no-show message we held back.
      await notifyBorrower(svc, borrower, decision);
   }
   return { ok: true, request, borrower, summary, stamp, ...(autoRejected ? { autoRejected } : {}) };
};

/**
 * Reject a person from the admin panel (the call sheet's "Lend to them?" = 1). Their pending request
 * goes through decideLoanAccess, exactly like Telegram's Reject; with no pending request they are
 * rejected directly with the same card stamp, call cancel, message and Discord line. Never undoes
 * an approval — that stays a deliberate team decision.
 */
export const rejectUser = async (
   svc: SupabaseClient,
   userId: string,
   decidedBy: string,
   // flipped: the database already set them to rejected, in the same transaction as its own checks
   // (signup_no_papers_reject); only what follows a reject happens here: cards, call, message, Discord.
   opts: { strikeReason?: StrikeReason | null; flipped?: boolean } = {}
): Promise<{ ok: boolean; summary: string; ways?: string[]; stamp?: CardStamp }> => {
   if (opts.flipped) {
      const { data: flipped, error: flippedError } = await svc
         .from('users')
         .select(BORROWER_COLUMNS)
         .eq('id', userId)
         .eq('loan_access_status', 'rejected')
         .eq('loan_access_reject_reason', opts.strikeReason ?? '')
         .maybeSingle();
      if (flippedError) throw new Error(flippedError.message);
      if (!flipped) return { ok: false, summary: 'Not rejected: nothing to tell them.' };
      return afterReject(svc, userId, flipped as BorrowerRow, decidedBy, opts);
   }
   const { data: pending } = await svc
      .from('loan_access_requests')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (pending) {
      const result = await decideLoanAccess(svc, (pending as { id: string }).id, 'rejected', decidedBy, opts);
      return { ok: result.ok, summary: result.summary, stamp: result.stamp };
   }

   const { data: borrower, error } = await svc
      .from('users')
      .update({ loan_access_status: 'rejected', loan_access_reject_reason: opts.strikeReason ?? null })
      .eq('id', userId)
      .or('loan_access_status.is.null,loan_access_status.not.in.(approved,rejected)')
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!borrower) {
      const { data: current } = await svc.from('users').select('loan_access_status').eq('id', userId).maybeSingle();
      return {
         ok: false,
         summary:
            current?.loan_access_status === 'approved'
               ? 'They are already approved — not rejected. Reject them from Telegram if you mean it.'
               : current?.loan_access_status === 'rejected'
                 ? 'Already rejected — nothing changed.'
                 : 'Borrower not found.'
      };
   }

   return afterReject(svc, userId, borrower as BorrowerRow, decidedBy, opts);
};

/** What follows a reject with no pending request: cards stamped, a booked call cancelled, their message, Discord. */
const afterReject = async (
   svc: SupabaseClient,
   userId: string,
   borrower: BorrowerRow,
   decidedBy: string,
   opts: { strikeReason?: StrikeReason | null }
): Promise<{ ok: boolean; summary: string; ways: string[]; stamp: CardStamp }> => {
   const stamp: CardStamp = { header: loanAccessStampHeader('rejected', personName(borrower)), detail: REJECT_FOLLOW_UP_ASK, by: decidedBy, buttons: rejectFollowUpButtons(userId) };
   const cards = await stampCardsCounted(svc, 'loan_access', userId, stamp, { final: false });
   let callNote = '';
   try {
      const why = await cancelUpcomingCall(svc, userId, `${decidedBy} (rejected)`, { stamp: false });
      if (!why) callNote = '\n🗑️ Their booked call was cancelled.';
      else if (why !== 'No upcoming call.') callNote = `\n⚠️ Their booked call was NOT cancelled: ${why}`;
   } catch (err) {
      console.error('loanAccess: cancel call on reject failed', err instanceof Error ? err.message : err);
      callNote = '\n⚠️ Their booked call was NOT cancelled — cancel it on Cal.com.';
   }
   const preCall = await isBeforeAnyCall(svc, borrower as BorrowerRow);
   const told = await notifyBorrower(svc, borrower as BorrowerRow, rejectMessage(preCall, opts.strikeReason));
   const summary = `🚫 Rejected${opts.strikeReason ? ' automatically' : ''} ${who(borrower as BorrowerRow)} — by ${decidedBy}${callNote}`;
   if (!cards.discord || callNote.includes('⚠️')) await postDiscord({ content: `🤝 Loan access ${summary}` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   return { ok: true, summary, ways: told.ways, stamp };
};

/** Is money still to pay on an old loan we closed for them (20261224100000_old_loan_plan.sql)? null = couldn't be read. */
export const oldLoanLeft = async (svc: SupabaseClient, userId: string): Promise<boolean | null> => {
   try {
      const { data: plans, error } = await svc.from('old_loan_plans').select('id, owed').eq('user_id', userId).eq('status', 'active');
      if (error || !Array.isArray(plans)) return null;
      const plan = plans[0] as { id: string; owed: number | string } | undefined;
      if (!plan) return false;
      const { data: parts, error: partsError } = await svc
         .from('old_loan_plan_loans')
         .select('amount, loans(repayment_status, refunded_at)')
         .eq('plan_id', plan.id);
      if (partsError || !Array.isArray(parts)) return null;
      // Paid = the extra on each new loan they fully repaid (app_private.old_loan_plan_sums).
      type Part = { amount: number | string; loans: { repayment_status?: string | null; refunded_at?: string | null } | null };
      const paid = (parts as unknown as Part[])
         .filter((p) => p.loans?.repayment_status === 'Paid' && !p.loans.refunded_at)
         .reduce((sum, p) => sum + Number(p.amount), 0);
      const left = Number(plan.owed) - paid;
      return Number.isFinite(left) ? left > 0 : null;
   } catch {
      return null;
   }
};

const NO_NEW_LOANS: Record<ClosedKind, BorrowerMessageKind> = {
   repaid: 'no_new_loans',
   owing: 'no_new_loans_owing',
   old_loan: 'no_new_loans_old_loan',
   applied: 'no_new_loans_never_borrowed',
   unknown: 'no_new_loans_unknown'
};

/**
 * No new loans for someone we already approved or lent to (George 2026-12-13: gambling in their history, "if
 * someone wants a new loan"). rejectUser never undoes an approval; this does, on purpose: loan access goes to
 * 'rejected' (the loans insert then refuses a new request), with the reason on the user. Their open loan is not
 * touched: they are told it stays the same and to repay it. /reopen then /approve undoes it (reopen also
 * stops the rule from firing on them again). No change when already rejected.
 * reason 'team_request' (2026-12-18): the team turned down a request from Admin → Requests ("Started, not sent"),
 * with the same kind words (George: "Send kind message").
 */
export const stopNewLoans = async (
   svc: SupabaseClient,
   userId: string,
   decidedBy: string,
   reason: StrikeReason | 'team_request'
): Promise<{ ok: boolean; summary: string; owing: boolean }> => {
   const { data: borrower, error } = await svc
      .from('users')
      .update({ loan_access_status: 'rejected', loan_access_reject_reason: reason })
      .eq('id', userId)
      .or('loan_access_status.is.null,loan_access_status.neq.rejected')
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!borrower) return { ok: false, summary: 'Already rejected, or not found: nothing changed.', owing: false };
   const { data: loans, error: loansError } = await svc
      .from('loans')
      .select('loan_status, repayment_status, refunded_at, offplatform_settled_at')
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Lent');
   // Unread loans: say the careful thing (the message that asks them to repay).
   const closed = loansError ? 'owing' : closedKindOf((loans ?? []) as ClosedLoan[], await oldLoanLeft(svc, userId));
   const owing = closed === 'owing';
   await notifyBorrower(svc, borrower as BorrowerRow, NO_NEW_LOANS[closed]);
   const summary = `🚫 No new loans${reason === 'team_request' ? ' (request turned down)' : ' (automatic)'} for ${who(borrower as BorrowerRow)} — by ${decidedBy}${owing ? '. They still have a loan to repay.' : closed === 'old_loan' ? '. Their old loan is still to be repaid.' : ''}`;
   await postDiscord({ content: `🤝 Loan access ${summary}` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   return { ok: true, summary, owing };
};

// ---- After a Reject: for good / for now / approve after all ------------------------------------
//
// A rejected borrower can't book a call or reach out again (callBooking.prepare, loan-access submit).
// The rejected card keeps three buttons ("lr:<g|t|a>:<user id>"):
//    🚫 For good            the default — nothing lets them back in but the team
//    ⏳ For now (30 days)   users.loan_access_retry_at = that day; an hourly job (migration
//                           loan_access_retry_at) then puts them back to 'none' so they can ask again
//    ✅ Approve after all   we changed our minds: approved, and they get the "You're approved" message

export const REJECT_RETRY_DAYS = 30;
export type RejectFollowUp = 'for_good' | 'for_now' | 'approve';
const FOLLOW_UP_CODE: Record<RejectFollowUp, string> = { for_good: 'g', for_now: 't', approve: 'a' };
const CODE_FOLLOW_UP: Record<string, RejectFollowUp> = { g: 'for_good', t: 'for_now', a: 'approve' };
const REJECT_FOLLOW_UP_ASK = `For good or for now? It's for good until someone picks. They can't book a call or ask again.`;

export const buildRejectFollowUpCallback = (step: RejectFollowUp, userId: string) => `lr:${FOLLOW_UP_CODE[step]}:${userId}`;
export const parseRejectFollowUpCallback = (data?: string | null): { step: RejectFollowUp; userId: string } | null => {
   const match = (data ?? '').match(/^lr:([gta]):([0-9a-f-]{36})$/i);
   if (!match) return null;
   return { step: CODE_FOLLOW_UP[match[1].toLowerCase()], userId: match[2].toLowerCase() };
};

/** The rejected card's buttons; `picked` drops the choice already made. */
export const rejectFollowUpButtons = (userId: string, picked?: 'for_good' | 'for_now'): TelegramInlineKeyboard => [
   [
      ...(picked === 'for_good' ? [] : [{ text: '🚫 For good', callback_data: buildRejectFollowUpCallback('for_good', userId) }]),
      ...(picked === 'for_now' ? [] : [{ text: `⏳ For now (${REJECT_RETRY_DAYS} days)`, callback_data: buildRejectFollowUpCallback('for_now', userId) }])
   ],
   [{ text: '✅ Approve after all', callback_data: buildRejectFollowUpCallback('approve', userId) }]
];

// The team reads these in Bangkok time.
const retryDayText = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short', month: 'short', day: 'numeric' });

export const decideRejectFollowUp = async (
   svc: SupabaseClient,
   userId: string,
   step: RejectFollowUp,
   by: string,
   now = new Date(),
   opts: { skipSpending?: boolean } = {}
): Promise<{ ok: boolean; summary: string; stamp?: CardStamp; retry?: boolean }> => {
   const notRejected = { ok: false, summary: "They aren't rejected any more — nothing changed." };

   if (step === 'approve') {
      // Indonesia: same rule as a first approval — not before Didit has approved their ID.
      const blocked = (await idApprovalBlock(svc, userId)) ?? (await loanLock(svc, userId, opts.skipSpending));
      if (blocked) return { ok: false, retry: true, summary: blocked };
      // Conditional on still-rejected, so two taps approve (and message the borrower) only once.
      const { data: borrower, error } = await svc
         .from('users')
         .update({ loan_access_status: 'approved', loan_access_approved_at: now.toISOString(), loan_access_seen_at: null, loan_access_retry_at: null })
         .eq('id', userId)
         .eq('loan_access_status', 'rejected')
         .select(BORROWER_COLUMNS)
         .maybeSingle();
      if (error) throw new Error(error.message);
      if (!borrower) return notRejected;
      // The team let them back in: no automatic rule turns them down for the same thing again (as /reopen does).
      const { error: clearedError } = await svc.from('linked_account_alerts').upsert({ user_id: userId, team_cleared_at: now.toISOString() });
      if (clearedError) console.error('loanAccess: let back in, not marked', userId, clearedError.message);
      await rememberDecision(svc, userId, 'loan_yes', by);
      const stamp: CardStamp = { header: `🔓 CAN BORROW (approved after all) — ${personName(borrower)} can now apply for a loan`, by };
      const cards = await stampCardsCounted(svc, 'loan_access', userId, stamp);
      await notifyBorrower(svc, borrower, 'approved');
      const summary = `✅ Approved after all (was rejected): ${who(borrower)} — by ${by}`;
      if (!cards.discord) await postDiscord({ content: `🤝 Loan access ${summary}` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
      return { ok: true, summary, stamp };
   }

   const retryAt = step === 'for_now' ? new Date(now.getTime() + REJECT_RETRY_DAYS * 86400000).toISOString() : null;
   const { data: borrower, error } = await svc
      .from('users')
      .update({ loan_access_retry_at: retryAt })
      .eq('id', userId)
      .eq('loan_access_status', 'rejected')
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!borrower) return notRejected;
   const name = personName(borrower);
   const stamp: CardStamp = {
      header: retryAt
         ? `⏳ REJECTED FOR NOW — ${name} can ask again from ${retryDayText(retryAt)}`
         : `🚫 REJECTED FOR GOOD — ${name} can't book a call or ask again`,
      by,
      buttons: rejectFollowUpButtons(userId, step)
   };
   await stampDecisionCards(svc, 'loan_access', userId, stamp, { final: false });
   const summary = retryAt
      ? `⏳ Rejected for now: ${who(borrower)} can ask again from ${retryDayText(retryAt)} — by ${by}`
      : `🚫 Rejected for good: ${who(borrower)} — by ${by}`;
   return { ok: true, summary, stamp };
};

/**
 * Approve someone who isn't rejected (the admin panel's Directory / call-sheet approve): decides their
 * pending request if they have one, else approves them directly. Approving means the team cleared
 * them, so it also counts as the intro call — without video_call_outcome = 'attended' the loan form
 * asked them to book a second call and hold_request_until_first_call hid their request from lenders.
 * Conditional, so a double tap approves (and messages the borrower) only once.
 */
export const approveUser = async (svc: SupabaseClient, userId: string, by: string, opts: { noCall?: boolean; skipSpending?: boolean } = {}): Promise<{ ok: boolean; summary: string; retry?: boolean }> => {
   // Indonesia track: not before Didit has approved their ID. Philippines: not before we saw the account they spend from.
   const blocked = (await idApprovalBlock(svc, userId)) ?? (await loanLock(svc, userId, opts.skipSpending));
   if (blocked) return { ok: false, retry: true, summary: blocked };
   const { data: pendingRequest } = await svc
      .from('loan_access_requests')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (pendingRequest) {
      const result = await decideLoanAccess(svc, (pendingRequest as { id: string }).id, 'approved', by, opts);
      return { ok: result.ok, summary: result.summary };
   }
   const approvedAt = new Date().toISOString();
   // Pressed "Showed up" before: when they came stays as it is.
   const { data: call } = await svc.from('users').select('video_call_outcome').eq('id', userId).maybeSingle();
   const { data: approved, error } = await svc
      .from('users')
      .update({
         loan_access_status: 'approved',
         loan_access_approved_at: approvedAt,
         loan_access_seen_at: null,
         ...(call?.video_call_outcome === 'attended' ? {} : { video_call_outcome: 'attended', video_call_outcome_at: approvedAt })
      })
      .eq('id', userId)
      .or('loan_access_status.is.null,loan_access_status.neq.approved')
      .select(BORROWER_COLUMNS)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!approved) return { ok: false, summary: 'Already approved — nothing changed.' };
   const borrower = approved as BorrowerRow;
   await rememberDecision(svc, userId, 'loan_yes', by);
   const cards = await stampCardsCounted(svc, 'loan_access', userId, loanAccessStampHeader('approved', personName(borrower)), { by });
   await notifyBorrower(svc, borrower, 'approved', opts);
   const summary = `✅ Approved${opts.noCall ? ' for a loan, no call' : ''}: ${who(borrower)} — by ${by}`;
   if (!cards.discord) await postDiscord({ content: `🔓 Loan access ${summary}` }, { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] });
   return { ok: true, summary };
};

/**
 * /reopen: a rejected borrower goes back to 'none', so they can book a call and reach out again.
 * Rejected is otherwise final (no booking, no new request). We don't message them — the admin does.
 */
export const reopenLoanAccess = async (svc: SupabaseClient, userId: string, by: string): Promise<{ ok: boolean; summary: string }> => {
   const { data: reopened, error } = await svc
      .from('users')
      .update({ loan_access_status: 'none', loan_access_retry_at: null })
      .eq('id', userId)
      .eq('loan_access_status', 'rejected')
      .select('id, username, email, display_name')
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!reopened) {
      // On the one-borrower-per-home hold (linkedHold.ts): /reopen lets them go now, and the hold never comes back.
      if (await isOnLinkedHold(svc, userId)) {
         const now = new Date().toISOString();
         await svc.from('linked_account_alerts').update({ hold_released_at: now, team_cleared_at: now }).eq('user_id', userId);
         const { data: held } = await svc.from('users').select(BORROWER_COLUMNS).eq('id', userId).maybeSingle();
         if (held) await notifyBorrower(svc, held as BorrowerRow, 'linked_hold_released');
         const summary = `▶️ Hold lifted: ${held ? who(held as BorrowerRow) : userId} — they were told they can book their call. — by ${by}`;
         await postDiscord({ content: `🤝 Loan access ${summary}` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
         return { ok: true, summary };
      }
      return { ok: false, summary: "They aren't rejected or on hold — nothing to reopen." };
   }
   // The team let them back in: the linked-accounts auto-reject leaves them alone from now on.
   await svc.from('linked_account_alerts').upsert({ user_id: userId, team_cleared_at: new Date().toISOString() });
   const cards = await stampCardsCounted(svc, 'loan_access', userId, { header: `🔓 REOPENED — ${personName(reopened)} can book a call and ask again`, by });
   const summary = `🔓 Reopened ${who(reopened)} — they can book a call and ask again. We didn't message them. — by ${by}`;
   if (!cards.discord) await postDiscord({ content: `🤝 Loan access ${summary}` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   return { ok: true, summary };
};

// ---- Ghost: a quiet reject ---------------------------------------------------------------------
//
// /ghost @username — for a borrower we don't want to tell anything (begging, pushy, suspicious).
// Every account on the same Facebook (messenger_psid) becomes rejected with no message, card or
// Discord line; pending requests close; a booked call is cancelled; and the SendPulse bot is turned
// off for their Messenger contact, so the menu/welcome flows and all our sends stop. Their messages
// still reach the inbox. /unghost turns the bot back on (they stay rejected; /reopen to let them back).

type GhostRow = { id: string; username: string | null; email: string | null; display_name: string | null; messenger_psid: string | null; loan_access_status: string | null };

const ghostFamily = async (svc: SupabaseClient, userId: string): Promise<GhostRow[]> => {
   const cols = 'id, username, email, display_name, messenger_psid, loan_access_status';
   const { data: me } = await svc.from('users').select(cols).eq('id', userId).maybeSingle();
   if (!me) return [];
   if (!me.messenger_psid) return [me as GhostRow];
   const { data: all } = await svc.from('users').select(cols).eq('messenger_psid', me.messenger_psid);
   return ((all ?? []) as GhostRow[]).length ? (all as GhostRow[]) : [me as GhostRow];
};

export const ghostUser = async (svc: SupabaseClient, userId: string, by: string): Promise<{ ok: boolean; summary: string }> => {
   const family = await ghostFamily(svc, userId);
   if (!family.length) return { ok: false, summary: 'Borrower not found.' };
   const now = new Date().toISOString();
   const ids = family.map((u) => u.id);
   await svc
      .from('loan_access_requests')
      .update({ status: 'rejected', decided_at: now, decided_by: `${by} (ghosted)` })
      .in('user_id', ids)
      .eq('status', 'pending');
   const { error } = await svc
      .from('users')
      .update({ loan_access_status: 'rejected', loan_access_retry_at: null, ghosted_at: now, ghosted_by: by })
      .in('id', ids);
   if (error) throw new Error(error.message);

   const notes: string[] = [];
   for (const u of family) {
      try {
         const why = await cancelUpcomingCall(svc, u.id, `${by} (ghosted)`, { stamp: false });
         if (!why) notes.push(`🗑️ ${who(u)}'s booked call was cancelled.`);
         else if (why !== 'No upcoming call.') notes.push(`⚠️ ${who(u)}'s call was NOT cancelled: ${why}`);
      } catch (err) {
         notes.push(`⚠️ ${who(u)}'s call cancel failed — cancel it on Cal.com.`);
         console.error('ghostUser: cancel call failed', err instanceof Error ? err.message : err);
      }
   }
   const psids = [...new Set(family.map((u) => u.messenger_psid).filter((x): x is string => !!x))];
   for (const psid of psids) {
      const res = await setMessengerContactEnabled(psid, false);
      notes.push(res.ok ? '🤖 Messenger bot turned off for them (no menu, no replies).' : `⚠️ Couldn't turn off the Messenger bot (${res.reason}) — pause it in SendPulse.`);
   }
   if (!psids.length) notes.push('No Messenger linked, so no bot to turn off.');
   const names = family.map((u) => who(u)).join(', ');
   return { ok: true, summary: `👻 Ghosted ${names} — rejected quietly, nothing sent to them. — by ${by}\n${notes.join('\n')}\nUndo bot: /unghost · let back in: /reopen` };
};

export const unghostUser = async (svc: SupabaseClient, userId: string, by: string): Promise<{ ok: boolean; summary: string }> => {
   const family = await ghostFamily(svc, userId);
   if (!family.length) return { ok: false, summary: 'Borrower not found.' };
   // blocked_for_good_at too: their WhatsApp number stops blocking new accounts (🚫 Block for good).
   await svc
      .from('users')
      .update({ ghosted_at: null, ghosted_by: null, blocked_for_good_at: null })
      .in(
         'id',
         family.map((u) => u.id)
      );
   const psids = [...new Set(family.map((u) => u.messenger_psid).filter((x): x is string => !!x))];
   const notes: string[] = [];
   for (const psid of psids) {
      const res = await setMessengerContactEnabled(psid, true);
      notes.push(res.ok ? '🤖 Messenger bot back on for them.' : `⚠️ Couldn't turn the bot back on (${res.reason}) — do it in SendPulse.`);
   }
   return { ok: true, summary: `🔈 Unghosted ${family.map((u) => who(u)).join(', ')} — still rejected (use /reopen to let them ask again). — by ${by}\n${notes.join('\n')}` };
};

// ---- Telegram plumbing for the admin card -----------------------------------------------------

export const answerCallback = async (callbackQueryId: string, text: string) => {
   try {
      await callTelegramApi('answerCallbackQuery', { callback_query_id: callbackQueryId, text: text.slice(0, 190) });
   } catch (err) {
      console.error('loanAccess: answerCallbackQuery failed', err instanceof Error ? err.message : err);
   }
};

// Swap just the card's buttons — "⏳ Saving…" the moment one is tapped, or the original buttons back
// if the decision failed — so the tap is visibly acknowledged before the slow work runs.
export const setCardButtons = async (chatId: number | string, messageId: number, keyboard: TelegramInlineKeyboard) => {
   try {
      await callTelegramApi('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: keyboard } });
   } catch (err) {
      console.error('loanAccess: editMessageReplyMarkup failed', err instanceof Error ? err.message : err);
   }
};

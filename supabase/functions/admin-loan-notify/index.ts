import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { sendEmail } from '../_shared/email.ts';
import { borrowerOwes } from '../_shared/feeDiscountAmount.ts';
import { withFeeDiscount } from '../_shared/feeDiscountRows.ts';
import { dueDayBounds, formatDeadlineForTeam, loanTimezone } from '../_shared/loanDeadline.ts';
import { getTeamTimezone, loadBorrowerTimezones } from '../_shared/loanDueTeamFeed.ts';
import { buildConnectEmail } from '../_shared/loanNotifications.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';

// Usernames, names and admin-typed reasons go into the HTML email: escape them.
const escapeHtml = (value: string) =>
   value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Admin-triggered borrower notifications for the /admin "Coming due" + "Loan extensions" tabs.
//   kind='extension' — a loan's due date was pushed out (admin_extend_loan already ran).
//   kind='nudge'     — a reminder that a loan is coming due / overdue.
//   kind='connect'   — a no-pressure check-in, deliberately NOT about the amount owed: offers a
//                      Telegram DM, a free 30-min call, and the referral/feedback-video earn
//                      offer. Meant as a warmer follow-up when a nudge goes unanswered, or any
//                      time the team wants to open a line to a borrower without chasing them.
// Borrowers get email + Telegram (lenders are intentionally NOT notified). A team Telegram
// channel (George + Emma) gets a heads-up copy so the team can follow up. Every borrower email
// from this function is also CC'd to the team inbox below.

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const SUPPORT_EMAIL = 'support@moodeng.app';
const SUPPORT_TELEGRAM = 'https://t.me/jimmymoodengcredit';
const SUPPORT_CALENDLY = 'https://calendly.com/moodengcredit/30min';
// Every borrower email this function sends is CC'd here so the team sees outreach as it happens.
const TEAM_CC_EMAIL = 'georgemlerner@gmail.com';

const siteUrl = () => {
   const configured = Deno.env.get('VITE_SITE_URL') ?? Deno.env.get('MOODENG_APP_URL');
   const url = configured && /^https?:\/\//.test(configured) ? configured : 'https://moodeng.app';
   return url.replace(/\/$/, '');
};

const money = (value: number) => `$${Number(value || 0).toFixed(2)}`;
const shortDate = (iso: string | null) => {
   if (!iso) return '—';
   const d = new Date(iso);
   return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};
const dayWord = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   // --- Verify the caller is an active Moodeng admin (mirrors app_private.is_moodeng_admin) ---
   const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
   if (!token) return json({ error: 'Missing authorization token' }, 401);

   const { data: userData, error: userError } = await supabase.auth.getUser(token);
   const callerId = userData?.user?.id;
   if (userError || !callerId) return json({ error: 'Invalid session' }, 401);

   const { data: adminRow } = await supabase
      .from('admin_users')
      .select('user_id')
      .eq('user_id', callerId)
      .eq('active', true)
      .in('role', ['owner', 'admin', 'support'])
      .maybeSingle();
   if (!adminRow) return json({ error: 'Forbidden: admin account required' }, 403);

   const body = await req.json().catch(() => ({}));
   const kind: 'extension' | 'nudge' | 'connect' = body.kind;
   const loanId: string | undefined = body.loanId;
   if (kind !== 'extension' && kind !== 'nudge' && kind !== 'connect') return json({ error: 'Invalid kind' }, 400);
   if (!loanId) return json({ error: 'Missing loanId' }, 400);

   const { data: loanRow, error: loanError } = await supabase
      .from('loans')
      .select('*' /* the fee discount is merged on below (loan_fee_discounts) */)
      .eq('id', loanId)
      .maybeSingle();
   const loan = await withFeeDiscount(supabase, loanRow);
   if (loanError || !loan) return json({ error: 'Loan not found' }, 404);

   const borrowerId = loan.borrower_user_id;
   if (!borrowerId) return json({ error: 'Loan has no borrower' }, 400);

   const { data: borrower } = await supabase
      .from('users')
      .select('id, username, display_name, email, chat_id')
      .eq('id', borrowerId)
      .maybeSingle();

   const outstanding = borrowerOwes(loan); // total − repaid (− an attached fee discount)
   const dueLabel = shortDate(loan.due_date);
   // The due day ends at midnight in the borrower's zone (saved on the loan). The team sees that
   // moment on the borrower's clock and on its own; the borrower just sees the date.
   const borrowerZone = loanTimezone(
      loan,
      (await loadBorrowerTimezones(supabase, [borrowerId]).catch(() => new Map())).get(borrowerId) ?? 'Asia/Manila'
   );
   const teamDueLabel = loan.due_date ? formatDeadlineForTeam(loan.due_date, borrowerZone, await getTeamTimezone(supabase)) : '—';
   const isPastDueDay = loan.due_date ? Date.now() >= dueDayBounds(loan.due_date, borrowerZone).end.getTime() : false;
   const repayUrl = `${siteUrl()}/repay`;

   // --- Compose borrower copy ---
   let subject: string;
   let emailText: string;
   let emailHtml: string;
   let telegramText: string;
   const signOff = '— The Moodeng Credit team';
   // Prefer a real first name for the greeting (display name), then username, then "there" — the
   // raw username slug (e.g. "jessacalipes41-25eb47") reads badly in a human check-in email.
   const firstName = borrower?.display_name?.trim().split(/\s+/)[0] || borrower?.username || 'there';
   const name = borrower?.username ?? 'there';

   if (kind === 'connect') {
      // Deliberately NOT a repayment reminder — no amount owed, no due date, no repay button.
      // Uses the shared branded email shell (hippo header/footer), same as the loan emails.
      const connectEmail = buildConnectEmail(firstName);
      subject = connectEmail.subject;
      emailText = connectEmail.text;
      emailHtml = connectEmail.html;
      telegramText = connectEmail.text;
   } else {
      let intro: string;
      if (kind === 'extension') {
         const prev = shortDate(body.previousDueDate ?? null);
         const days = Number(body.daysExtended || 0);
         const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null;
         subject = 'Your Moodeng loan due date has been extended';
         intro =
            `Good news — we've extended your loan ${loan.tracking_id}. ` +
            `Your new due date is ${dueLabel}${prev !== '—' ? ` (moved from ${prev}` : ''}${days > 0 ? `, ${dayWord(days)} more` : ''}${prev !== '—' ? ')' : ''}.` +
            (reason ? `\n\nNote: ${reason}` : '') +
            `\n\nYou still owe ${money(outstanding)}.`;
      } else {
         const overdue = isPastDueDay;
         subject = overdue ? 'Your Moodeng loan is overdue' : 'Your Moodeng loan is coming due';
         intro = overdue
            ? `This is a reminder that your loan ${loan.tracking_id} was due on ${dueLabel} and still has ${money(outstanding)} outstanding. Please repay as soon as you can.`
            : `This is a friendly reminder that your loan ${loan.tracking_id} is due on ${dueLabel}, with ${money(outstanding)} outstanding. Please make sure you're ready to repay on time.`;
      }

      const helpLine = `If you're having any trouble repaying, please reach out — we're here to help. Email ${SUPPORT_EMAIL} or message us on Telegram at ${SUPPORT_TELEGRAM}.`;
      emailText = `Hi ${name},\n\n${intro}\n\n${helpLine}\n\nRepay here: ${repayUrl}\n\n${signOff}`;
      emailHtml =
         `<div style="font-family:system-ui,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a">` +
         `<p>Hi ${escapeHtml(name)},</p>` +
         `<p>${escapeHtml(intro).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>` +
         `<p><a href="${repayUrl}" style="display:inline-block;background:#8336f0;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:700">Repay now</a></p>` +
         `<p>${helpLine.replace(SUPPORT_EMAIL, `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`).replace(SUPPORT_TELEGRAM, `<a href="${SUPPORT_TELEGRAM}">Telegram</a>`)}</p>` +
         `<p>${signOff}</p></div>`;
      telegramText = `${subject}\n\n${intro}\n\n${helpLine}`;
   }

   let borrowerEmailSent = false;
   let borrowerTelegramSent = false;
   const errors: string[] = [];

   if (borrower?.email?.trim()) {
      try {
         await sendEmail(borrower.email.trim(), subject, emailText, emailHtml, TEAM_CC_EMAIL);
         borrowerEmailSent = true;
      } catch (e) {
         errors.push(`email: ${e instanceof Error ? e.message : String(e)}`);
      }
   }

   if (borrower?.chat_id) {
      try {
         const keyboard =
            kind === 'connect'
               ? [[{ text: 'Message us', url: SUPPORT_TELEGRAM }], [{ text: 'Book a free call', url: SUPPORT_CALENDLY }]]
               : [[{ text: 'Open Repay', url: repayUrl }]];
         await sendTelegramMessage(borrower.chat_id, telegramText, { inlineKeyboard: keyboard });
         borrowerTelegramSent = true;
      } catch (e) {
         errors.push(`telegram: ${e instanceof Error ? e.message : String(e)}`);
      }
   }

   // --- Team channel heads-up (George + Emma). No-op if the channel isn't configured yet. ---
   let teamNotified = false;
   const teamChatId = Deno.env.get('TEAM_TELEGRAM_CHAT_ID');
   if (teamChatId) {
      const who = borrower?.username ?? borrowerId;
      const notifiedLabel =
         [borrowerEmailSent ? 'email' : null, borrowerTelegramSent ? 'telegram' : null].filter(Boolean).join(' + ') || 'none';
      const teamText =
         kind === 'extension'
            ? `📅 Loan extended\n${loan.tracking_id} · ${who}\nNew due date: ${teamDueLabel}${body.daysExtended ? ` (+${dayWord(Number(body.daysExtended))})` : ''}\nOutstanding: ${money(outstanding)}${body.reason ? `\nReason: ${String(body.reason).trim()}` : ''}\nBorrower notified: ${notifiedLabel}`
            : kind === 'connect'
              ? `💚 Connect sent\n${loan.tracking_id} · ${who}\nOutstanding: ${money(outstanding)}\nBorrower notified: ${notifiedLabel}`
              : `🔔 Nudge sent\n${loan.tracking_id} · ${who}\nDue: ${teamDueLabel} · Outstanding: ${money(outstanding)}\nBorrower notified: ${notifiedLabel}`;
      try {
         const threadId = Deno.env.get('TEAM_TELEGRAM_THREAD_ID');
         await sendTelegramMessage(teamChatId, teamText, threadId ? { messageThreadId: Number(threadId) } : {});
         teamNotified = true;
      } catch (e) {
         errors.push(`team: ${e instanceof Error ? e.message : String(e)}`);
      }
   }

   return json({
      borrowerEmailSent,
      borrowerTelegramSent,
      teamNotified,
      teamConfigured: Boolean(teamChatId),
      errors
   });
});

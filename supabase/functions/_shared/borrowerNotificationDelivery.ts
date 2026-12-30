import { sendEmail } from './email.ts';
import {
   buildLoanNotificationEmail,
   buildLoanNotificationTelegram,
   getLoanOutstandingAmount,
   LoanNotificationAggregate,
   LoanNotificationLoan,
   LoanNotificationRecipient,
   LoanNotificationType
} from './loanNotifications.ts';
import { CASH_OUT_BUTTON, type CashOutLang, cashOutQuestion, watchButton } from './messengerCashOutHelp.ts';
import { payOnlyInAppShort, payOnlyLine } from './payOnlyInApp.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { buildRepayRewardLine } from './repayReward.ts';
import { CANT_PAY_LINE, cantPayLine, REMINDER_TAP_TITLES } from './reminderAnswerWords.ts';
import { logWhatsAppContact } from './whatsappContactLog.ts';
import {
   buildDuePushPayload,
   buildFundedPushPayload,
   buildRepaymentReceivedPushPayload,
   buildRequestExpiredPushPayload,
   type PushLocale,
   type PushPayload
} from './pushMessages.ts';
import { type MessengerCard, sendMessengerMessage, sendWhatsAppTemplate, type WhatsAppTemplate } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { remainingIdr } from './fxRates.ts';
import { type IdEvent, sendIdTelegramTo } from './idTrack.ts';

// WhatsApp reminders: the Meta-approved Utility templates (created in SendPulse → WhatsApp bot →
// Templates). Every template takes the same three body variables: {{1}} name, {{2}} amount in USDC,
// {{3}} when: "tomorrow" / "today" for the due ones, how late for overdue ("2 days", read as
// "… is overdue (2 days late)"), and has a static "Repay now" URL button to https://moodeng.app/repay.
// "Due in 3 days" gets no WhatsApp: push, email and Messenger cover it, and every message costs money.
export const WHATSAPP_REMINDER_TEMPLATES: Partial<Record<LoanNotificationType, string>> = {
   final_reminder: 'moodeng_due_tomorrow',
   due_today: 'moodeng_due_today',
   overdue: 'moodeng_overdue'
};

// Kill switch, starts 'false': WhatsApp only goes out once the templates are approved and someone turns
// it on (telegram_bot_settings, like the Telegram one).
export const BORROWER_WHATSAPP_SETTING_KEY = 'borrower_whatsapp_enabled';

// "Funded" on WhatsApp: only when Messenger couldn't tell them (outside its 24h window, or never
// linked). Template `moodeng_loan_funded` (Utility, en): "Hi {{1}}, good news! Your Moodeng loan of
// {{2}} USDC has been funded and sent to your wallet. Tap below to see it and your due date." with a
// static "Open Moodeng" button. Own switch, off until Meta approves the template.
export const FUNDED_WHATSAPP_TEMPLATE = 'moodeng_loan_funded';
export const FUNDED_WHATSAPP_SETTING_KEY = 'funded_whatsapp_enabled';

export const buildFundedWhatsAppTemplate = (recipient: LoanNotificationRecipient, loan: LoanNotificationLoan): WhatsAppTemplate => ({
   name: FUNDED_WHATSAPP_TEMPLATE,
   language: { code: 'en' },
   components: [
      {
         type: 'body',
         parameters: [
            { type: 'text', text: recipient.username?.trim() || 'there' },
            { type: 'text', text: formatUsdcAmount(loan.loan_amount) }
         ]
      }
   ]
});

export const buildWhatsAppReminderTemplate = (
   type: LoanNotificationType,
   recipient: LoanNotificationRecipient,
   aggregate: LoanNotificationAggregate | undefined
): WhatsAppTemplate | null => {
   const name = WHATSAPP_REMINDER_TEMPLATES[type];
   if (!name || !aggregate) return null;
   // The overdue job's label is "N day(s)", or "overdue" when it has no deadline to measure from.
   const lateBy = aggregate.dueLabel && aggregate.dueLabel !== 'overdue' ? aggregate.dueLabel : 'a little';
   const when = type === 'due_today' ? 'today' : type === 'final_reminder' ? 'tomorrow' : lateBy;
   return {
      name,
      language: { code: 'en' },
      components: [
         {
            type: 'body',
            parameters: [
               { type: 'text', text: recipient.username?.trim() || 'there' },
               { type: 'text', text: formatUsdcAmount(aggregate.totalAmount) },
               { type: 'text', text: when }
            ]
         }
      ]
   };
};

// Viber reminders (no WhatsApp): queued in viber_outbox for the relay on George's Mac, which types
// them into an ordinary Viber account (supabase/migrations/20261019090000_viber_reminders.sql). Plain
// text, so the same types as WhatsApp; free per message, but each one is a tap on a real account, so
// "due in 3 days" stays on the other channels.
export const VIBER_REMINDER_TYPES: LoanNotificationType[] = ['final_reminder', 'due_today', 'overdue'];
export const BORROWER_VIBER_SETTING_KEY = 'borrower_viber_enabled';

export const buildViberReminderText = (
   type: LoanNotificationType,
   recipient: LoanNotificationRecipient,
   aggregate: LoanNotificationAggregate | undefined
): string | null => {
   if (!VIBER_REMINDER_TYPES.includes(type) || !aggregate) return null;
   const name = recipient.username?.trim() || 'there';
   const amount = `${formatUsdcAmount(aggregate.totalAmount)} USDC`;
   const lateBy = aggregate.dueLabel && aggregate.dueLabel !== 'overdue' ? aggregate.dueLabel : null;
   const line =
      type === 'final_reminder'
         ? `your Moodeng Credit payment of ${amount} is due tomorrow.`
         : type === 'due_today'
           ? `your Moodeng Credit payment of ${amount} is due today.`
           : `your Moodeng Credit payment of ${amount} is overdue${lateBy ? ` (${lateBy} late)` : ''}. Paying now protects your credit level.`;
   const rewardLine = buildRepayRewardLine(aggregate.reward, type);
   return `Hi ${name}, ${line}${rewardLine ? `\n${rewardLine}` : ''}\n\nRepay here: https://moodeng.app/repay\n\n${payOnlyLine()}`;
};

/** Telegram/LINE/phone sign-ups get a placeholder address nobody reads (telegram_<id>@moodeng.app, line_<id>@…, phone_<id>@…). */
export const isPlaceholderEmail = (email: string | null | undefined): boolean =>
   /^(telegram|line|phone|guest|tiktok|facebook)_[^@]+@moodeng\.(app|credit)$/i.test((email ?? '').trim());

export type BorrowerNotificationDeliveryResult = {
   emailSent: boolean;
   telegramSent: boolean;
   pushSent: boolean;
   messengerSent: boolean;
   whatsappSent: boolean;
   viberQueued: boolean;
};

const REMINDER_TYPES: LoanNotificationType[] = ['urgent_reminder', 'final_reminder', 'due_today', 'overdue'];

const formatUsdcAmount = (value: number | string | null | undefined) =>
   toNumber(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const formatDueDate = (value: string | null | undefined) =>
   value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : null;

// The "Welcome to the community, Moo-borrower!" poster, sent with a borrower's FIRST funded loan (George,
// 2026-10-13). Served from the app's public folder; square so Messenger's card doesn't crop it.
export const MOO_BORROWER_POSTER_URL = `${(Deno.env.get('SITE_URL') ?? 'https://moodeng.app').replace(/\/$/, '')}/messenger/moo-borrower-welcome.jpg`;

/** What goes to Messenger for this notification type, or null for the types we don't send there. */
export const buildMessengerContent = (
   type: LoanNotificationType,
   loan: LoanNotificationLoan | null,
   aggregate: LoanNotificationAggregate | undefined,
   /** locale: the "pay only in your own account" line is said in their language (the rest is English). */
   { firstLoan = false, cashOut = 'en', locale = null }: { firstLoan?: boolean; cashOut?: CashOutLang | null; locale?: string | null } = {}
): { text: string; card?: MessengerCard; followUpText?: string } | null => {
   if (type === 'funded' && loan) {
      const dashboardUrl = buildPushPayloadForType('funded', loan, aggregate, 'en')?.url;
      const due = formatDueDate(loan.due_date);
      // Then "How will you cash out?" as its own message; the answer is handled in messengerCashOutHelp.ts.
      // Not for Indonesia (cashOut null) or Walt loans: their money isn't turned into pesos.
      const pesos = loan.funding_method === 'walt_manual' ? null : cashOut;
      const followUpText = pesos ? cashOutQuestion(pesos, firstLoan) : undefined;
      // The video is one tap away the moment the money arrives (George, 2026-12-28). GCrypto, the way we recommend;
      // its page links to PDAX.
      const moreButtons = pesos ? [CASH_OUT_BUTTON, watchButton('gcrypto', pesos)] : [CASH_OUT_BUTTON];
      const repay = toNumber(loan.total_repayment_amount) > 0 ? `Repay ${formatUsdcAmount(loan.total_repayment_amount)} USDC` : 'Repay on time';
      if (firstLoan) {
         return {
            text:
               `🎉 Welcome to the community, Moo-borrower! Your first loan is funded: ${formatUsdcAmount(loan.loan_amount)} USDC (on Base) has been sent to your wallet.\n\n` +
               `${repay}${due ? ` by ${due}` : ''} to build your record. Pay on time and your limit can grow, little by little. We're cheering for you! 🦛\n\n${payOnlyLine(locale)}`,
            card: {
               title: 'Welcome, Moo-borrower! 🎉',
               subtitle: 'Your first loan is funded. Repay on time and your limit can grow.',
               imageUrl: MOO_BORROWER_POSTER_URL,
               button: { title: 'Open Moodeng', url: dashboardUrl ?? 'https://moodeng.app' },
               moreButtons
            },
            followUpText
         };
      }
      return {
         text:
            `🎉 Great news, your loan is funded! ${formatUsdcAmount(loan.loan_amount)} USDC (on Base) has been sent to your wallet.\n\n` +
            `${repay}${due ? ` by ${due}` : ''} to build your repayment record. Tip: borrow your full limit and pay on time, and your limit can grow.\n\n${payOnlyLine(locale)}`,
         card: { title: 'Your loan is funded', button: { title: 'Open Moodeng', url: dashboardUrl ?? 'https://moodeng.app' }, moreButtons },
         followUpText
      };
   }

   if (REMINDER_TYPES.includes(type)) {
      const payload = buildPushPayloadForType(type, loan, aggregate, 'en');
      return payload
         ? { text: `${payload.title}\n${payload.body}\n\n${payOnlyLine(locale)}`, card: { title: 'Repay on Moodeng Credit', button: { title: 'Repay now', url: payload.url } } }
         : null;
   }

   return null;
};

/** The push copy with "Can't pay on time? Tell us: moodeng.app/repay" under it, when the switch is on for them. Pure. */
export const withCantPayLine = (payload: PushPayload, on: boolean, locale: string = 'en'): PushPayload =>
   on && payload ? { ...payload, body: `${payload.body}\n${cantPayLine(locale)}` } : payload;

/** Funded and every reminder: "Pay only in moodeng.app. Never pay a person." under the push copy. Pure. */
export const withPayOnlyLine = (payload: PushPayload, type: LoanNotificationType, locale: string = 'en'): PushPayload =>
   payload && (type === 'funded' || REMINDER_TYPES.includes(type)) ? { ...payload, body: `${payload.body}\n${payOnlyInAppShort(locale)}` } : payload;

/** True when no earlier funded (non-test) loan exists for this borrower. */
export const isFirstFundedLoan = async (supabase: any, loan: LoanNotificationLoan): Promise<boolean> => {
   if (!loan.borrower_user_id || !loan.funded_at) return false;
   const { count, error } = await supabase
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('borrower_user_id', loan.borrower_user_id)
      .eq('loan_status', 'Lent')
      .eq('is_test', false)
      .lt('funded_at', loan.funded_at);
   if (error) throw error;
   return (count ?? 0) === 0;
};

const toNumber = (value: number | string | null | undefined) => {
   const amount = Number(value ?? 0);
   return Number.isFinite(amount) ? amount : 0;
};

/**
 * Maps a loan notification onto its push payload, or null for the types that
 * have no business interrupting someone's lock screen (the weekly digest and the
 * internal team feed).
 *
 * The due/overdue reminders need the aggregate — a borrower with three loans
 * closing on the same day should get one notification naming the combined
 * amount, not three that each look like the whole debt.
 */
const buildPushPayloadForType = (
   type: LoanNotificationType,
   loan: LoanNotificationLoan | null,
   aggregate: LoanNotificationAggregate | undefined,
   locale: PushLocale
): PushPayload | null => {
   switch (type) {
      case 'final_reminder':
      case 'urgent_reminder':
      case 'due_today':
      case 'overdue': {
         if (!aggregate) {
            return null;
         }
         return buildDuePushPayload(
            type,
            { loanCount: aggregate.count, totalAmount: aggregate.totalAmount, dueLabel: aggregate.dueLabel ?? '', reward: aggregate.reward },
            locale
         );
      }
      case 'funded':
         return buildFundedPushPayload({ amount: toNumber(loan?.loan_amount ?? aggregate?.totalAmount) }, locale);
      case 'repayment_received':
         return buildRepaymentReceivedPushPayload(
            { amount: toNumber(loan?.repaid_amount ?? loan?.total_repayment_amount ?? aggregate?.totalAmount) },
            locale
         );
      case 'request_expired':
         return buildRequestExpiredPushPayload(locale);
      default:
         return null;
   }
};

// Indonesia track: the Bahasa Telegram copy for each loan event (idTrack.ts). Other types (the weekly
// digest) keep the normal path.
const ID_LOAN_EVENT: Partial<Record<LoanNotificationType, IdEvent>> = {
   funded: 'loan_funded',
   urgent_reminder: 'due_soon',
   final_reminder: 'due_tomorrow',
   due_today: 'due_today',
   overdue: 'overdue',
   repayment_received: 'repaid',
   request_expired: 'request_expired'
};

/** market / preferred_locale from the recipient row, or looked up when a caller didn't select them. */
const resolveIdRecipient = async (
   recipient: LoanNotificationRecipient,
   loan: LoanNotificationLoan | null,
   push?: { supabase: any; userId: string }
): Promise<{ market: string | null; preferred_locale: string | null; chat_id: string | number | null }> => {
   if (recipient.market !== undefined) {
      return { market: recipient.market ?? null, preferred_locale: recipient.preferred_locale ?? null, chat_id: recipient.chat_id ?? null };
   }
   const userId = push?.userId ?? loan?.borrower_user_id ?? null;
   if (!push?.supabase || !userId) return { market: null, preferred_locale: null, chat_id: recipient.chat_id ?? null };
   try {
      const { data, error } = await push.supabase.from('users').select('market, preferred_locale, chat_id').eq('id', userId).maybeSingle();
      if (error || !data) return { market: null, preferred_locale: null, chat_id: recipient.chat_id ?? null };
      return { market: data.market ?? null, preferred_locale: data.preferred_locale ?? null, chat_id: recipient.chat_id ?? data.chat_id ?? null };
   } catch {
      return { market: null, preferred_locale: null, chat_id: recipient.chat_id ?? null };
   }
};

export const getTelegramBotSettingEnabled = async (supabase: any, key: string) => {
   const { data, error } = await supabase.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();

   if (error) {
      throw new Error(error.message);
   }

   return data?.value === 'true';
};

export const getBorrowerTelegramNotificationsEnabled = async (supabase: any) =>
   getTelegramBotSettingEnabled(supabase, 'borrower_notifications_enabled');

export const sendBorrowerLoanNotification = async (
   type: LoanNotificationType,
   loan: LoanNotificationLoan | null,
   recipient: LoanNotificationRecipient,
   aggregate?: LoanNotificationAggregate,
   options: {
      telegramEnabled: boolean;
      /** If false the notification is suppressed entirely for this recipient */
      notifEnabled?: boolean;
      /**
       * Supply both to also deliver over Web Push. Omitted by callers that have
       * no Supabase client to hand, in which case behaviour is unchanged.
       */
      push?: { supabase: any; userId: string };
      /**
       * Switch reminder_answers is on for this person (the caller decides, _shared/reminderAnswerWords.ts). The due /
       * overdue reminders then close with "Can't pay on time? Tell us: moodeng.app/repay" in the email and push, and in
       * Messenger that line comes as its own last message with the taps "I'll pay on time" / "I need more days" /
       * "Call me" (handled in sendpulse-events). Omitted or false = exactly as before.
       */
      reminderAnswers?: boolean;
   } = { telegramEnabled: false }
): Promise<BorrowerNotificationDeliveryResult> => {
   const answerable = options.reminderAnswers === true && REMINDER_TYPES.includes(type);
   // Indonesia track: Telegram is their one channel, so these always go out there, in Bahasa —
   // whatever the global borrower_notifications_enabled switch or their notification toggles say.
   const idEvent = ID_LOAN_EVENT[type];
   const idRecipient = idEvent ? await resolveIdRecipient(recipient, loan, options.push) : null;
   const idTrack = idRecipient?.market === 'ID';
   let idTelegramSent = false;
   if (idTrack && idEvent) {
      const lateBy = aggregate?.dueLabel && aggregate.dueLabel !== 'overdue' ? aggregate.dueLabel : null;
      const fundedToWalt = type === 'funded' && loan?.funding_method === 'walt_manual';
      idTelegramSent = await sendIdTelegramTo(
         { id: options.push?.userId ?? loan?.borrower_user_id ?? undefined, chat_id: idRecipient!.chat_id, preferred_locale: idRecipient!.preferred_locale, market: 'ID' },
         fundedToWalt ? 'loan_funded_walt' : idEvent,
         {
            amount:
               type === 'funded'
                  ? (loan?.loan_amount ?? aggregate?.totalAmount)
                  : type === 'repayment_received'
                    ? (loan?.repaid_amount ?? loan?.total_repayment_amount ?? aggregate?.totalAmount)
                    : (aggregate?.totalAmount ?? (loan ? getLoanOutstandingAmount(loan) : null)),
            // Rupiah-pegged loans (loans.repay_idr): lead with the rupiah. Repaid = the rupiah total
            // promised; reminders = the rupiah still left. The USD above is today's equivalent.
            amountIdr:
               type === 'funded'
                  ? null
                  : type === 'repayment_received'
                    ? (loan?.repay_idr ?? null)
                    : (aggregate?.totalIdr ?? remainingIdr(loan)),
            dueAt: type === 'funded' ? (loan?.due_date ?? null) : (aggregate?.nextDueDate ?? loan?.due_date ?? null),
            lateBy
         }
      );
   }

   // If the user has opted out of this notification category, skip silently
   if (options.notifEnabled === false) {
      return { emailSent: false, telegramSent: idTelegramSent, pushSent: false, messengerSent: false, whatsappSent: false, viberQueued: false };
   }

   let whatsappSent = false;
   let viberQueued = false;
   let emailSent = false;
   let pushSent = false;
   let messengerSent = false;
   // Telegram/LINE sign-ups get a placeholder address (telegram_<id>@moodeng.app, line_<id>@…) that
   // nobody reads: mailing it bounces, hurts the domain's reputation, and wrongly counted as "delivered".
   const rawEmail = recipient.email?.trim();
   const recipientEmail = rawEmail && !isPlaceholderEmail(rawEmail) ? rawEmail : undefined;
   const telegramActionLabel =
      type === 'request_expired'
         ? 'Contact Support'
         : type === 'weekly_digest' || type === 'repayment_received'
           ? 'Open Dashboard'
           : 'Open Repay';

   // Each channel is attempted independently: a broken email provider (e.g. a revoked Resend key)
   // must not stop the Telegram and push copies going out. Only when nothing at all was delivered
   // does the first channel error propagate, so callers still see a hard failure.
   let firstError: unknown = null;

   if (recipientEmail) {
      try {
         const { subject, text, html } = buildLoanNotificationEmail(type, loan, recipient, aggregate, { cantPayLine: answerable });
         await sendEmail(recipientEmail, subject, text, html);
         emailSent = true;
      } catch (error) {
         firstError = error;
         console.error('Borrower email notification failed', {
            type,
            error: error instanceof Error ? error.message : String(error)
         });
      }
   }

   let telegramSent = idTelegramSent;
   if (options.telegramEnabled && recipient.chat_id && !(idTrack && idEvent)) {
      try {
         const { text, actionUrl } = buildLoanNotificationTelegram(type, loan, recipient, aggregate);
         await sendTelegramMessage(recipient.chat_id, text, {
            inlineKeyboard: [
               [
                  {
                     text: telegramActionLabel,
                     url: actionUrl
                  }
               ]
            ]
         });
         telegramSent = true;
      } catch (error) {
         console.error('Borrower Telegram notification failed', {
            type,
            chat_id: recipient.chat_id,
            error: error instanceof Error ? error.message : String(error)
         });
         firstError = firstError ?? error;
      }
   }

   // `buildPushPayloadForType` returns null for the types that get no push (and
   // for a due reminder with no aggregate), so probe once before fanning out.
   const hasPushCopy = buildPushPayloadForType(type, loan, aggregate, 'en') !== null;

   // Push is additive: it never blocks or fails the email/Telegram result, and a
   // recipient with no registered device simply gets nothing here.
   if (options.push && recipient.notif_push !== false && hasPushCopy) {
      try {
         const result = await sendPushToUser(
            options.push.supabase,
            options.push.userId,
            (locale) =>
               withCantPayLine(
                  withPayOnlyLine(buildPushPayloadForType(type, loan, aggregate, locale) as PushPayload, type, locale),
                  answerable,
                  locale
               ),
            { urgency: type === 'overdue' || type === 'final_reminder' ? 'high' : 'normal' }
         );
         pushSent = result.sent > 0;
      } catch (error) {
         console.error('Borrower push notification failed', {
            type,
            error: error instanceof Error ? error.message : String(error)
         });
      }
   }

   // Messenger, for borrowers who confirmed their Facebook with the Page. Messenger only allows
   // free-form messages within 24h of the borrower's last message to the Page, so this lands only
   // for someone who wrote to us recently (sendMessengerMessage checks and skips otherwise). Like
   // push, it's additive and never fails the other channels.
   // First funded loan → the Moo-borrower welcome (poster card) instead of the plain funded message.
   const firstLoan =
      type === 'funded' && recipient.messenger_psid && options.push?.supabase && loan
         ? await isFirstFundedLoan(options.push.supabase, loan).catch(() => false)
         : false;
   // The funded message's "How will you cash out?": in Filipino for 'fil' accounts, never for Indonesia.
   const cashOutWho = type === 'funded' && recipient.messenger_psid ? (idRecipient ?? (await resolveIdRecipient(recipient, loan, options.push))) : null;
   const cashOut: CashOutLang | null = cashOutWho?.market === 'ID' ? null : cashOutWho?.preferred_locale === 'fil' ? 'fil' : 'en';
   const messengerContent = recipient.messenger_psid ? buildMessengerContent(type, loan, aggregate, { firstLoan, cashOut, locale: idRecipient?.preferred_locale ?? cashOutWho?.preferred_locale ?? null }) : null;
   if (recipient.messenger_psid && messengerContent) {
      const result = await sendMessengerMessage(recipient.messenger_psid, { text: messengerContent.text, card: messengerContent.card, answers: true });
      messengerSent = result.ok;
      // Inside the window only (the send above went out): the closing line, last, so its taps stay under it.
      if (result.ok && answerable) {
         const taps = await sendMessengerMessage(recipient.messenger_psid, {
            text: CANT_PAY_LINE,
            quickReplies: REMINDER_TAP_TITLES,
            sameIsNoise: true,
            label: 'cant_pay_line'
         });
         console.log(`[borrowerNotification] Messenger "can't pay" taps → ${taps.ok ? 'sent' : `not sent (${taps.reason})`}`);
      }
      if (result.ok && messengerContent.followUpText) {
         const followUp = await sendMessengerMessage(recipient.messenger_psid, { text: messengerContent.followUpText, answers: true });
         console.log(`[borrowerNotification] Messenger cash-out question → ${followUp.ok ? 'sent' : `not sent (${followUp.reason})`}`);
      }
      // Every outcome is logged, so "did the bot tell them?" is one log search (a borrower's funded
      // message on 2026-10-01 was skipped with no trace).
      console.log(`[borrowerNotification] Messenger "${type}" for ${loan?.tracking_id ?? '?'} → ${result.ok ? 'sent' : `not sent (${result.reason})`}`);
   } else if (messengerContent) {
      console.log(`[borrowerNotification] Messenger "${type}" for ${loan?.tracking_id ?? '?'} → not sent (no Facebook connected)`);
   }

   // WhatsApp, for borrowers who opted in by sending their code to our business number (usually because
   // notifications can't work on their phone, e.g. Facebook's in-app browser). "Due tomorrow", "due
   // today" and "overdue" all go to WhatsApp, even when a push landed: a push Google accepted is often
   // never seen (a borrower due the next morning got push only and no WhatsApp). Off until
   // the kill switch is on (templates approved). Additive, like push and Messenger: never fails the
   // other channels.
   const whatsappTemplate =
      recipient.whatsapp_contact_id && recipient.notif_whatsapp !== false && options.push?.supabase
         ? buildWhatsAppReminderTemplate(type, recipient, aggregate)
         : null;
   if (whatsappTemplate) {
      const enabled = await getTelegramBotSettingEnabled(options.push!.supabase, BORROWER_WHATSAPP_SETTING_KEY).catch(() => false);
      if (enabled) {
         const result = await sendWhatsAppTemplate(recipient.whatsapp_contact_id, whatsappTemplate);
         whatsappSent = result.ok;
         // When we wrote (no text; off unless whatsapp_reply_log = 'on'), so silence can be measured.
         if (result.ok) await logWhatsAppContact(options.push!.supabase, { contactId: recipient.whatsapp_contact_id, direction: 'out', kind: 'template' });
         console.log(`[borrowerNotification] WhatsApp "${type}" (${whatsappTemplate.name}) → ${result.ok ? 'sent' : `not sent (${result.reason})`}`);
      }
   }

   // Funded, when Messenger couldn't reach them: the WhatsApp template instead.
   if (type === 'funded' && loan && !messengerSent && recipient.whatsapp_contact_id && recipient.notif_whatsapp !== false && options.push?.supabase) {
      const enabled = await getTelegramBotSettingEnabled(options.push.supabase, FUNDED_WHATSAPP_SETTING_KEY).catch(() => false);
      if (enabled) {
         const result = await sendWhatsAppTemplate(recipient.whatsapp_contact_id, buildFundedWhatsAppTemplate(recipient, loan));
         whatsappSent = result.ok;
         console.log(`[borrowerNotification] WhatsApp "funded" for ${loan.tracking_id ?? '?'} → ${result.ok ? 'sent' : `not sent (${result.reason})`}`);
      }
   }

   // Viber, for borrowers who confirmed a Viber number (no WhatsApp). Push goes first: "due tomorrow"
   // only goes to Viber when no push landed.
   // Queued, not sent: the relay picks it up within a minute while it runs, and the watchdog tells the
   // team if it doesn't. Off until borrower_viber_enabled is on.
   const viberText =
      recipient.viber_number && recipient.notif_viber !== false && options.push?.supabase
         ? buildViberReminderText(type, recipient, aggregate)
         : null;
   if (viberText && !(type === 'final_reminder' && pushSent)) {
      const enabled = await getTelegramBotSettingEnabled(options.push!.supabase, BORROWER_VIBER_SETTING_KEY).catch(() => false);
      if (enabled) {
         const { error } = await options.push!.supabase
            .from('viber_outbox')
            .insert({ user_id: options.push!.userId, phone: recipient.viber_number, body: viberText, kind: 'reminder' });
         viberQueued = !error;
         console.log(`[borrowerNotification] Viber "${type}" → ${error ? `not queued (${error.message})` : 'queued'}`);
      }
   }

   if (firstError && !emailSent && !telegramSent && !pushSent && !messengerSent && !whatsappSent && !viberQueued) {
      throw firstError;
   }

   return { emailSent, telegramSent, pushSent, messengerSent, whatsappSent, viberQueued };
};

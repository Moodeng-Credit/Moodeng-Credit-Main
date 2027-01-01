// Messenger as a support channel, on the same Discord ticket system as the website chat.
//
//   Person writes to the Moodeng Credit Page
//     → sendpulse-events → openMessengerTicket(): their one widget_conversations row (channel
//       'messenger'), then the widget API's /api/message saves it and posts it into the Discord
//       #web-support ticket with Reply / ✅ Resolve / Quick reply — exactly like a website chat.
//     → first message of a conversation: an automatic reply (team online or offline, and a sign-up
//       card for people who aren't Moodeng users yet).
//     → from someone turned down for good: one kind final answer instead, never the reason (closedWords.ts).
//   Team taps Reply in Discord → discord-interactions saves it as an 'agent' widget_messages row
//     → trigger (migration 20261023140000) → sendpulse-events ?relay=1 → relayAgentReply() sends it
//       on Messenger. A reply Meta refuses (outside its 24h window) is flagged in the admin Telegram chat.
//
// Facebook confirmation traffic (MDNG codes, Get Started, bot button taps) and the "menu" keyword
// (the SendPulse bot menu answers it) never become a ticket.
import { adminUserUrl } from './adminCards.ts';
import { closedAnswer, type ClosedKind, closedKindOf, type ClosedLoan, turnedDownForGood } from './closedWords.ts';
import { oldLoanLeft, PAGE_INBOX_URL, SITE_URL } from './loanAccess.ts';
import { DAY_MIN, HOUR_MIN, sayOnce, unsay } from './sayOnce.ts';
import { lastOutgoingMessengerAt, type MessengerCard, sendMessengerMessage, sendTikTokText, TIKTOK_INBOX_URL } from './sendpulse.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';
import { pingReplyWait } from './replyWaitCard.ts';
import { alertTeam, postToTicket } from './supportTickets.ts';
import { smartAckText } from './messengerSmartAck.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

// The team answers 10 AM – 10 PM Thai time (Bangkok, UTC+7).
const OPEN_HOUR = 10;
const CLOSE_HOUR = 22;
// Anyone who started the Facebook step this recently may be the person writing, still unlinked.
const SIGNING_UP_WINDOW_MS = 30 * 60 * 1000;
// A message after this long without one starts a new conversation (and a fresh automatic reply).
const NEW_CONVERSATION_AFTER_MS = 12 * 60 * 60 * 1000;

// The bot speaks English or Filipino (chosen with 🌐 Language in the menu; saved by
// sendpulse-messenger-verify action 'locale' on messenger_contacts.locale and the account).
export type BotLocale = 'en' | 'fil';
export const toBotLocale = (value: string | null | undefined): BotLocale => (value === 'fil' ? 'fil' : 'en');

// Links carry the language so the page opens in it (the app reads ?lang=).
export const signUpUrl = (locale: BotLocale, source: 'messenger' | 'tiktok' = 'messenger') =>
   `${SITE_URL}/request-board?lang=${locale}&utm_source=${source}&utm_medium=support`;
// The step-by-step "How to borrow" card (scripts/cards/render-cards.mjs).
export const borrowCardImage = (locale: BotLocale) => `${SITE_URL}/cards/how-to-borrow-${locale}.png`;

export const bangkokHour = (at: number) =>
   Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', hourCycle: 'h23' }).format(new Date(at)));

export const isTeamOnline = (at: number) => {
   const hour = bangkokHour(at);
   return hour >= OPEN_HOUR && hour < CLOSE_HOUR;
};

// Messages that are part of the Facebook step or a bot button, not someone asking for help.
export const isSupportMessage = (event: { text: string | null; hasAttachment: boolean; isButtonTap: boolean; codes: string[] }) => {
   if (event.codes.length || event.isButtonTap) return false;
   const text = event.text?.trim() ?? '';
   if (!text) return event.hasAttachment;
   return !/^["']?(get started|start|magsimula|menu)[.!]?["']?$/i.test(text);
};

export type AutoReply = { text: string; card?: MessengerCard };

// Save the language picked in the bot: on the contact, and on any account linked to it.
export const saveBotLocale = async (svc: Svc, contactId: string, locale: BotLocale) => {
   const now = new Date().toISOString();
   await svc.from('messenger_contacts').upsert({ contact_id: contactId, locale, last_seen_at: now }, { onConflict: 'contact_id' });
   const { error } = await svc.from('users').update({ preferred_locale: locale, preferred_locale_at: now }).eq('messenger_psid', contactId);
   if (error) console.error('messengerSupport: save account locale failed', error.message);
};

const AUTO_REPLY: Record<BotLocale, { hi: (name: string | null) => string; online: string; offline: string; borrow: string; card: { title: string; subtitle: string; button: string } }> = {
   en: {
      hi: (name) => (name ? `Hi ${name}! 👋` : 'Hi! 👋'),
      online: 'Thanks for your message — George or Emma from Moodeng will reply right here soon.',
      offline:
         "Thanks for your message! Our team is offline right now (10 PM – 10 AM Thai time). We'll reply right here after 10 AM Thai time (11 AM Philippine time).",
      borrow: 'Interested in borrowing? Here is how your first loan works:',
      card: { title: 'Your first loan in 6 steps', subtitle: 'Your first loan is small. Moodeng adds $0.', button: 'Get your first loan' }
   },
   fil: {
      hi: (name) => (name ? `Hi ${name}! 👋` : 'Hi! 👋'),
      online: 'Salamat sa mensahe mo — sasagot dito si George o Emma ng Moodeng sa lalong madaling panahon.',
      offline:
         'Salamat sa mensahe mo! Offline ang team ngayon (10 PM – 10 AM oras sa Thailand). Sasagot kami dito pagkalipas ng 10 AM oras sa Thailand (11 AM oras sa Pilipinas).',
      borrow: 'Gusto mo bang humiram? Ganito gumagana ang unang loan mo:',
      card: { title: 'Unang loan mo sa 6 na hakbang', subtitle: 'Maliit ang unang loan mo. Walang dagdag na singil.', button: 'Kunin ang unang loan' }
   }
};

// Messenger drops a card whose image doesn't load, so only use the card image once it's really
// served (it ships with the website, which can deploy after this function).
const imageReady = new Map<string, boolean>();
export const cardImageAvailable = async (url: string): Promise<boolean> => {
   if (imageReady.get(url)) return true;
   try {
      const res = await fetch(url, { method: 'HEAD' });
      const ok = res.ok && (res.headers.get('content-type') ?? '').startsWith('image/');
      if (ok) imageReady.set(url, true);
      return ok;
   } catch {
      return false;
   }
};

export const buildAutoReply = (opts: {
   at: number;
   firstName: string | null;
   registered: boolean;
   locale?: BotLocale;
   withImage?: boolean;
}): AutoReply => {
   const copy = AUTO_REPLY[opts.locale ?? 'en'];
   const status = isTeamOnline(opts.at) ? copy.online : copy.offline;
   const text = `${copy.hi(opts.firstName)} ${status}`;
   if (opts.registered) return { text };
   const locale = opts.locale ?? 'en';
   return {
      text: `${text}\n\n${copy.borrow}`,
      card: {
         title: copy.card.title,
         subtitle: copy.card.subtitle,
         ...(opts.withImage === false ? {} : { imageUrl: borrowCardImage(locale) }),
         button: { title: copy.card.button, url: signUpUrl(locale) }
      }
   };
};

type Borrower = {
   id: string;
   username: string | null;
   email: string | null;
   display_name: string | null;
   cs: number | null;
   user_role?: string | null;
   loan_access_status?: string | null;
   loan_access_retry_at?: string | null;
};

// Their latest proof of income (moodeng.app/documents), so the team sees what a "why was my document
// rejected?" message is about without looking it up. Team-only: never sent to the borrower.
const INCOME_DOCS_ADMIN_URL = `${SITE_URL}/admin/income-docs`;
const INCOME_DOC_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

export type IncomeDocSummary = {
   created_at: string;
   status: string;
   verdict: string | null;
   resend_reason: string | null;
   decision: string | null;
   risk: string | null;
   flags?: Array<{ code?: string; severity?: string }> | null;
};

const agoText = (ms: number) => {
   const minutes = Math.max(1, Math.round(ms / 60000));
   if (minutes < 60) return `${minutes} min ago`;
   const hours = Math.round(minutes / 60);
   return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)} days ago`;
};

/** The red badge text for an income proof: gambling alone is not "fraud signs". Pure. */
export const incomeDocRedText = (risk: string | null, flags: IncomeDocSummary['flags']): string => {
   if (risk !== 'red') return '';
   const red = Array.isArray(flags) ? flags.filter((f) => f?.severity === 'red') : [];
   const gambling = red.some((f) => f.code === 'gambling');
   const fraud = red.some((f) => f.code !== 'gambling') || !gambling;
   return ` · ${[fraud ? '🚨 fraud signs' : null, gambling ? '🎰 gambling' : null].filter(Boolean).join(' · ')}`;
};

/** One line for the ticket and the ping. Pure. */
export const formatIncomeDocStatus = (doc: IncomeDocSummary, now: number) => {
   const state =
      doc.decision === 'approved'
         ? '✅ approved'
         : doc.decision === 'declined'
           ? '❌ declined'
           : doc.verdict === 'resend'
             ? `↩️ asked to resend (${(doc.resend_reason ?? 'unclear').replace(/_/g, ' ')})`
             : doc.verdict === 'needs_review'
               ? '⚠️ needs your review'
               : doc.verdict === 'looks_good'
                 ? '✅ looks good, waiting for your decision'
                 : 'being read';
   return `📄 Proof of income · sent ${agoText(now - Date.parse(doc.created_at))} · ${state}${incomeDocRedText(doc.risk, doc.flags)}`;
};

const loadIncomeDocStatus = async (svc: Svc, userId: string, now: number): Promise<string | null> => {
   const { data } = await svc
      .from('income_documents')
      .select('created_at, status, verdict, resend_reason, decision, risk, flags')
      .eq('user_id', userId)
      .gte('created_at', new Date(now - INCOME_DOC_LOOKBACK_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   return data ? formatIncomeDocStatus(data as IncomeDocSummary, now) : null;
};

const ticketContext = (borrower: Borrower | null, facebookName: string | null) =>
   borrower
      ? [
           ['Messenger · Moodeng borrower', borrower.display_name?.trim(), borrower.username ? `@${borrower.username}` : null].filter(Boolean).join(' '),
           borrower.email ? `email ${borrower.email}` : null,
           borrower.cs !== null ? `credit level ${borrower.cs}` : null,
           `admin: ${adminUserUrl(borrower.id, borrower.username)}`
        ]
           .filter(Boolean)
           .join(' · ')
      : `Messenger · not linked to a Moodeng account yet (Facebook: ${facebookName ?? 'unknown'}). The automatic reply offers them the sign-up link.`;

export type Conversation = { id: string; token: string; status: string; last_message_at: string | null };

// Their one Messenger (or TikTok) ticket, created on first contact. visitor_email stays empty on
// purpose: the away-reply email sweep only emails tickets with an address, and replies go back on the
// channel they wrote on. A TikTok chat's SendPulse contact id also lives in messenger_contact_id:
// SendPulse ids are unique across its channels, and that column is what fires the reply relay.
export const findOrCreateConversation = async (
   svc: Svc,
   contactId: string,
   opts: { label: string; context: string; channel: 'messenger' | 'tiktok'; pageUrl: string }
): Promise<{ conversation: Conversation; created: boolean } | null> => {
   const { label, context } = opts;
   const { data: existing } = await svc
      .from('widget_conversations')
      .select('id, token, status, last_message_at, visitor_name, bot_context')
      .eq('messenger_contact_id', contactId)
      .maybeSingle();
   if (existing) {
      const row = existing as Conversation & { visitor_name: string | null; bot_context: string | null };
      if (row.visitor_name !== label || row.bot_context !== context) {
         await svc.from('widget_conversations').update({ visitor_name: label, bot_context: context }).eq('id', row.id);
      }
      return { conversation: row, created: false };
   }
   const { data, error } = await svc
      .from('widget_conversations')
      .insert({
         channel: opts.channel,
         messenger_contact_id: contactId,
         visitor_name: label,
         page_url: opts.pageUrl,
         bot_context: context,
         ip: opts.channel
      })
      .select('id, token, status, last_message_at')
      .single();
   if (error || !data) {
      // Two messages at once: the other one created it.
      const { data: raced } = await svc
         .from('widget_conversations')
         .select('id, token, status, last_message_at')
         .eq('messenger_contact_id', contactId)
         .maybeSingle();
      if (raced) return { conversation: raced as Conversation, created: false };
      console.error('messengerSupport: create conversation failed', error?.message);
      return null;
   }
   return { conversation: data as Conversation, created: true };
};

/** Turned down for good: the kind answer just went out, they got it before, or the bot said nothing. */
export type ClosedState = 'answered' | 'answered_before' | 'quiet';

const CLOSED_LINES: Record<ClosedState, string> = {
   answered: '🚫 Turned down for good. The bot gave the kind answer, with no reason. Never tell them why.',
   answered_before: '🚫 Turned down for good. They got the kind answer before. Never tell them why.',
   quiet: '🚫 Turned down for good. Never tell them why.'
};

// The Telegram ping for each new Page message: the team isn't signed in to the Page on their phones, so
// Facebook never notifies them.
export const buildMessengerPing = (opts: {
   facebookName: string | null;
   borrower: Borrower | null;
   body: string;
   startsConversation: boolean;
   incomeDoc?: string | null;
   /** Only for someone turned down for good. */
   closed?: ClosedState | null;
}) => {
   const who = opts.borrower
      ? [opts.borrower.display_name?.trim() || opts.facebookName || 'A borrower', opts.borrower.username ? `@${opts.borrower.username}` : null]
           .filter(Boolean)
           .join(' ')
      : `${opts.facebookName ?? 'Someone'} (no Moodeng account yet)`;
   const head = opts.startsConversation ? `💬 New Messenger chat from ${who}` : `💬 ${who} on Messenger`;
   // A photo arrives as a long Facebook CDN link; the 📎 line already says there's one.
   const body = opts.body.replace(/https:\/\/\S*fbcdn\.net\S*/g, '').replace(/\n{2,}/g, '\n').trim();
   const text = `${head}:\n> ${body.slice(0, 800)}\n${opts.incomeDoc ? `${opts.incomeDoc}\n` : ''}${opts.closed ? `${CLOSED_LINES[opts.closed]}\n` : ''}Reply in the Page inbox.`;
   const keyboard: TelegramInlineKeyboard = [[{ text: '💬 Open Page inbox', url: PAGE_INBOX_URL }]];
   if (opts.borrower) keyboard.push([{ text: '👤 Borrower in admin', url: adminUserUrl(opts.borrower.id, opts.borrower.username) }]);
   if (opts.incomeDoc) keyboard.push([{ text: '📄 Income docs', url: INCOME_DOCS_ADMIN_URL }]);
   /** What stands under the message, for the card with more than one (replyWaitCard.ts). */
   const under = [opts.incomeDoc, opts.closed ? CLOSED_LINES[opts.closed] : null, 'Reply in the Page inbox.'].filter((l): l is string => Boolean(l));
   return { text, keyboard, under };
};

// "It's not working" in English or Filipino/Taglish: the person is stuck somewhere in the app.
const STUCK_RE =
   /\b(not|still not|isn'?t|doesn'?t|don'?t|won'?t|didn'?t) (work|working|load|open|go through)|\bcan'?t (book|log ?in|sign ?in|open|upload|send|submit|continue|proceed|find)|\bcannot\b|\bstuck\b|\berror\b|\bnag-?error|\b(di|hindi|ayaw) (gumagana|gumana|ma-?open|mabuksan|ma-?upload|ma-?send|tumuloy|mag-?load|pumasok)|walang nangyayari|nothing happens?/i;

/** The message says something in the app isn't working. Pure. */
export const looksStuck = (text: string | null | undefined) => Boolean(text && STUCK_RE.test(text));

export type JourneyFacts = {
   loanAccess: string | null;
   prescreen: 'good' | 'not_fit' | 'waiting' | null;
   callStartsAt: string | null;
   callOutcome: string | null;
   idStatus: string | null;
   incomeDoc: string | null;
};

/** Where a borrower is in onboarding, one line each, for the 🆘 card. Pure. */
export const formatJourney = (f: JourneyFacts, now: number) => {
   const lines: string[] = [];
   lines.push(
      f.loanAccess === 'approved'
         ? '🔓 Can borrow (approved)'
         : f.loanAccess === 'rejected'
           ? '🚫 Rejected'
           : f.loanAccess === 'pending'
             ? '⏳ Waiting on a team decision'
             : '🔒 Not approved to borrow yet'
   );
   lines.push(
      f.prescreen === 'good'
         ? '✅ Good fit (pre-screen)'
         : f.prescreen === 'not_fit'
           ? '❌ Not a fit (pre-screen)'
           : f.prescreen === 'waiting'
             ? '📝 Pre-screen not finished'
             : '— No pre-screen'
   );
   if (f.loanAccess !== 'approved') {
      const starts = f.callStartsAt ? Date.parse(f.callStartsAt) : NaN;
      lines.push(
         f.callOutcome === 'attended'
            ? '📞 Call done'
            : !Number.isNaN(starts) && starts > now
              ? `📞 Call booked ${new Date(starts).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', hour: '2-digit', minute: '2-digit' })} BKK`
              : '📞 No call booked'
      );
   }
   lines.push(f.idStatus === 'Approved' || f.idStatus === 'ACTIVE' ? '🪪 ID check done' : '🪪 ID check not done');
   if (f.incomeDoc) lines.push(f.incomeDoc);
   return lines.join('\n');
};

const loadJourney = async (svc: Svc, userId: string, incomeDoc: string | null): Promise<JourneyFacts> => {
   const [{ data: u }, { data: ps }] = await Promise.all([
      svc.from('users').select('loan_access_status, video_call_starts_at, video_call_outcome, didit_id_status, is_didit').eq('id', userId).maybeSingle(),
      svc.from('pre_screenings').select('status, team_decision').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle()
   ]);
   const user = (u ?? {}) as Record<string, string | null>;
   const pre = ps as { status: string | null; team_decision: string | null } | null;
   return {
      loanAccess: user.loan_access_status ?? null,
      prescreen: !pre ? null : pre.team_decision === 'good' ? 'good' : pre.team_decision === 'not_fit' ? 'not_fit' : 'waiting',
      callStartsAt: user.video_call_starts_at ?? null,
      callOutcome: user.video_call_outcome ?? null,
      idStatus: user.didit_id_status ?? user.is_didit ?? null,
      incomeDoc
   };
};

// 🆘 in the admin chat when a borrower writes that something isn't working, with where they are,
// at most every 6 hours per conversation (2026-11-23: a borrower wrote "still not working" for hours
// while bounced by automatic messages, and the team only saw a normal Messenger ping).
const maybeAlertStuck = async (svc: Svc, conversationId: string, borrower: Borrower, body: string, incomeDoc: string | null, at: number) => {
   const { data: claimed } = await svc
      .from('widget_conversations')
      .update({ stuck_alerted_at: new Date(at).toISOString() })
      .eq('id', conversationId)
      .or(`stuck_alerted_at.is.null,stuck_alerted_at.lt.${new Date(at - 6 * 3600_000).toISOString()}`)
      .select('id');
   if (!claimed?.length) return;
   const who = [borrower.display_name?.trim() || 'A borrower', borrower.username ? `@${borrower.username}` : null].filter(Boolean).join(' ');
   const journey = formatJourney(await loadJourney(svc, borrower.id, incomeDoc), at);
   await alertTeam(svc, `🆘 ${who} says something isn't working:\n> ${body.slice(0, 300)}\n\nWhere they are:\n${journey}`, [
      [{ text: '👤 Borrower in admin', url: adminUserUrl(borrower.id, borrower.username) }],
      [{ text: '💬 Open Page inbox', url: PAGE_INBOX_URL }]
   ], { user: borrower.id, name: borrower.display_name });
};

const RECENT_REPLY_MS = 30 * 60 * 1000;

// Once per person. messenger_said keeps its rows, so a year really is a year.
const CLOSED_ANSWER_KEY = 'closed_answer';
const CLOSED_ANSWER_MIN = 365 * DAY_MIN;

/** The kind final answer to send now, or null = send nothing. Pure. */
export const closedAnswerFor = (o: {
   user: Pick<Borrower, 'user_role' | 'loan_access_status' | 'loan_access_retry_at'> | null;
   kind: ClosedKind;
   locale: BotLocale;
   firstName: string | null;
   /** Switch telegram_bot_settings.closed_answer. */
   on: boolean;
   /** A person of the team wrote to them just now, or we can't tell. */
   teamWroteRecently: boolean;
}): string | null => (o.on && !o.teamWroteRecently && turnedDownForGood(o.user) ? closedAnswer(o.kind, o.locale, o.firstName) : null);

// Their language: picked in the bot, else on the account.
const localeOf = async (svc: Svc, contactId: string, userId: string | null): Promise<BotLocale> => {
   const { data: contactRow } = await svc.from('messenger_contacts').select('locale').eq('contact_id', contactId).maybeSingle();
   const { data: accountRow } = userId ? await svc.from('users').select('preferred_locale').eq('id', userId).maybeSingle() : { data: null };
   return toBotLocale(
      (contactRow as { locale?: string | null } | null)?.locale ?? (accountRow as { preferred_locale?: string | null } | null)?.preferred_locale
   );
};

const loadClosedKind = async (svc: Svc, userId: string): Promise<ClosedKind> => {
   const { data, error } = await svc
      .from('loans')
      .select('loan_status, repayment_status, refunded_at, offplatform_settled_at')
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Lent');
   return closedKindOf(error ? null : ((data ?? []) as ClosedLoan[]), await oldLoanLeft(svc, userId));
};

export const closedDeps = {
   // Loaded here (not at the top), as in messengerLoanTiming.ts: it pulls in a lot, and only this path needs it.
   teamStepIn: async (svc: Svc, contactId: string, since: string): Promise<boolean> =>
      (await import('./messengerIncomeDocReply.ts')).teamStepIn(svc, contactId, since),
   send: sendMessengerMessage
};

/**
 * Someone turned down for good wrote (George, 2026-12-30). "George or Emma will reply" made a person explain by hand, and
 * the reason got told. They get the kind final answer instead, once.
 * `firstReply` = the usual first reply may still go out (they may be writing about paying back, or the switch is off).
 * Never throws: the team's ping must go out whatever happens here.
 */
export const answerClosed = async (
   svc: Svc,
   o: { borrower: Borrower | null; contactId: string; conversationId: string; facebookName: string | null; hidden: boolean; at: number },
   deps = closedDeps
): Promise<{ state: ClosedState | null; firstReply: boolean }> => {
   const { borrower, contactId } = o;
   if (!borrower || !turnedDownForGood(borrower)) return { state: null, firstReply: true };
   let firstReply = true;
   let claimed = false;
   try {
      const { data: switchRow } = await svc.from('telegram_bot_settings').select('value').eq('key', 'closed_answer').maybeSingle();
      const on = String((switchRow as { value?: string } | null)?.value ?? 'on').trim().toLowerCase() !== 'off';
      const kind = on ? await loadClosedKind(svc, borrower.id) : 'unknown';
      const asked = { user: borrower, kind, locale: await localeOf(svc, contactId, borrower.id), firstName: o.facebookName?.split(' ')[0] ?? null, on };
      if (!closedAnswerFor({ ...asked, teamWroteRecently: false })) return { state: 'quiet', firstReply };
      firstReply = false;
      const { data: said } = await svc.from('messenger_said').select('said_at').eq('contact_id', contactId).eq('key', CLOSED_ANSWER_KEY).maybeSingle();
      const saidAt = Date.parse((said as { said_at?: string } | null)?.said_at ?? '');
      if (o.at - saidAt < CLOSED_ANSWER_MIN * 60_000) return { state: 'answered_before', firstReply };
      if (o.hidden) return { state: 'quiet', firstReply };
      // Only a person counts, never our own "we can't offer you a loan" a minute ago. Can't tell = yes: quiet now, and
      // not counted as said, so their next message tries again.
      const text = closedAnswerFor({ ...asked, teamWroteRecently: await deps.teamStepIn(svc, contactId, new Date(o.at - RECENT_REPLY_MS).toISOString()) });
      if (!text) return { state: 'quiet', firstReply };
      claimed = await sayOnce(svc, contactId, CLOSED_ANSWER_KEY, CLOSED_ANSWER_MIN);
      if (!claimed) return { state: 'quiet', firstReply };
      const sent = await deps.send(contactId, { text, answers: true });
      if (!sent.ok) {
         console.log('messengerSupport: closed answer not sent:', sent.reason);
         await unsay(svc, contactId, CLOSED_ANSWER_KEY);
         return { state: 'quiet', firstReply };
      }
      claimed = false;
      await svc.from('widget_messages').insert({ conversation_id: o.conversationId, sender: 'system', body: text, channel_delivered_at: new Date().toISOString() });
      return { state: 'answered', firstReply };
   } catch (err) {
      console.error('messengerSupport: closed answer failed', err instanceof Error ? err.message : err);
      if (claimed) await unsay(svc, contactId, CLOSED_ANSWER_KEY);
      return { state: 'quiet', firstReply };
   }
};

const ATTACHMENT_NOTE = '📎 Sent a photo or file on Messenger — open the Page inbox to see it.';

export const openMessengerTicket = async (
   svc: Svc,
   input: {
      contactId: string;
      facebookName: string | null;
      userId: string | null;
      text: string | null;
      hasAttachment: boolean;
      at: number;
      /** A hidden PDF password (pdfPasswordReply.ts): no AI reply and no stuck check on the placeholder. */
      hidden?: boolean;
   }
) => {
   const { data: borrowerRow } = input.userId
      ? await svc.from('users').select('id, username, email, display_name, cs, user_role, loan_access_status, loan_access_retry_at').eq('id', input.userId).maybeSingle()
      : { data: null };
   const borrower = (borrowerRow as Borrower | null) ?? null;
   const found = await findOrCreateConversation(svc, input.contactId, {
      label: `${input.facebookName ?? 'Facebook user'} (Messenger)`,
      context: ticketContext(borrower, input.facebookName),
      channel: 'messenger',
      pageUrl: PAGE_INBOX_URL
   });
   if (!found) return;
   const { conversation, created } = found;

   const lastAt = Date.parse(conversation.last_message_at ?? '');
   const startsConversation =
      created || conversation.status === 'resolved' || Number.isNaN(lastAt) || input.at - lastAt > NEW_CONVERSATION_AFTER_MS;

   const body = [input.text?.trim(), input.hasAttachment ? ATTACHMENT_NOTE : null].filter(Boolean).join('\n');
   const incomeDoc = borrower ? await loadIncomeDocStatus(svc, borrower.id, input.at) : null;
   // The status goes in the Discord ticket once per conversation (and in every Telegram ping).
   const posted = await postToTicket(conversation, startsConversation && incomeDoc ? `${body}\n— ${incomeDoc} · ${INCOME_DOCS_ADMIN_URL}` : body);
   // Before the ping, which says whether they got it.
   const closed = await answerClosed(svc, {
      borrower,
      contactId: input.contactId,
      conversationId: conversation.id,
      facebookName: input.facebookName,
      hidden: Boolean(input.hidden),
      at: input.at
   });
   if (!posted) {
      // The ticket couldn't be posted: still make sure someone sees it.
      await alertTeam(
         svc,
         `💬 Messenger message from ${input.facebookName ?? 'someone'} couldn't be saved as a ticket:\n> ${body.slice(0, 500)}\nAnswer in the Page inbox.`,
         [[{ text: '💬 Open Page inbox', url: PAGE_INBOX_URL }]]
      );
   } else {
      const ping = buildMessengerPing({ facebookName: input.facebookName, borrower, body, startsConversation, incomeDoc, closed: closed.state });
      await pingReplyWait(svc, {
         contactId: input.contactId,
         userId: borrower?.id ?? null,
         name: borrower?.display_name?.trim() || input.facebookName || borrower?.username || null,
         text: input.text,
         hasFile: input.hasAttachment,
         at: input.at,
         ping,
         under: ping.under
      });
   }
   if (borrower && !input.hidden && looksStuck(input.text)) await maybeAlertStuck(svc, conversation.id, borrower, body, incomeDoc, input.at);

   // Turned down for good: never "George or Emma will reply".
   if (!closed.firstReply) return;

   // No "we're offline" auto-reply while someone is mid-chat with them: a team member typing in
   // SendPulse never touches our conversation row, so check what was actually sent (Oct 28: the
   // offline reply went out twice while George was replying).
   const lastOut = startsConversation ? await lastOutgoingMessengerAt(input.contactId) : null;
   const recentlyAnswered = lastOut !== null && input.at - lastOut < RECENT_REPLY_MS;
   if (recentlyAnswered) console.log('messengerSupport: auto-reply skipped, they were messaged in the last 30 min');

   if (startsConversation && !recentlyAnswered) {
      // Someone mid-way through the Facebook step isn't linked yet but has an account: no sign-up card.
      const { count: recentAttempts } = borrower
         ? { count: 0 }
         : await svc
              .from('contact_verification_codes')
              .select('id', { count: 'exact', head: true })
              .gte('created_at', new Date(input.at - SIGNING_UP_WINDOW_MS).toISOString());
      const registered = Boolean(borrower) || (recentAttempts ?? 0) > 0;
      const locale = await localeOf(svc, input.contactId, borrower?.id ?? null);
      const withImage = registered ? false : await cardImageAvailable(borrowCardImage(locale));
      const firstName = input.facebookName?.split(' ')[0] ?? null;
      let reply = buildAutoReply({ at: input.at, firstName, registered, locale, withImage });
      // A borrower gets a reply to what they actually wrote (messengerSmartAck.ts); the canned one if the AI can't.
      if (borrower && !input.hidden) {
         const smart = await smartAckText(svc, {
            userId: borrower.id,
            conversationId: conversation.id,
            firstName,
            locale,
            online: isTeamOnline(input.at),
            latest: [input.text?.trim(), input.hasAttachment ? '(sent a photo)' : null].filter(Boolean).join('\n'),
            at: input.at
         });
         if (smart) reply = { text: smart };
      }
      // Two messages within seconds each start the conversation: only one of them gets this reply.
      if (!(await sayOnce(svc, input.contactId, 'first_reply', HOUR_MIN))) return;
      const sent = await sendMessengerMessage(input.contactId, { ...reply, answers: true });
      if (sent.ok) {
         await svc.from('widget_messages').insert({ conversation_id: conversation.id, sender: 'system', body: reply.text, channel_delivered_at: new Date().toISOString() });
      } else {
         console.log('messengerSupport: auto-reply not sent:', sent.reason);
         await unsay(svc, input.contactId, 'first_reply');
      }
   }
};

// A team reply saved by discord-interactions → Messenger or TikTok. Claimed first, so a retried
// trigger call can't send it twice.
export const relayAgentReply = async (svc: Svc, messageId: string): Promise<{ ok: boolean; reason?: string }> => {
   const { data: claimed } = await svc
      .from('widget_messages')
      .update({ channel_delivered_at: new Date().toISOString() })
      .eq('id', messageId)
      .eq('sender', 'agent')
      .is('channel_delivered_at', null)
      .select('id, body, conversation_id')
      .maybeSingle();
   const message = claimed as { id: string; body: string; conversation_id: string } | null;
   if (!message) return { ok: false, reason: 'already_handled' };
   const { data: conv } = await svc
      .from('widget_conversations')
      .select('messenger_contact_id, visitor_name, channel')
      .eq('id', message.conversation_id)
      .maybeSingle();
   const contactId = (conv as { messenger_contact_id?: string | null } | null)?.messenger_contact_id;
   if (!contactId) return { ok: false, reason: 'not_messenger' };
   const onTikTok = (conv as { channel?: string | null }).channel === 'tiktok';

   const sent = onTikTok ? await sendTikTokText(contactId, message.body) : await sendMessengerMessage(contactId, { text: message.body, humanAgent: true, byTeam: true });
   if (sent.ok) return { ok: true };

   await svc.from('widget_messages').update({ channel_delivered_at: null, channel_error: sent.reason }).eq('id', message.id);
   const who = (conv as { visitor_name?: string | null }).visitor_name ?? 'this person';
   if (onTikTok) {
      const tiktokWhy =
         sent.reason === 'send_failed'
            ? "TikTok refused it — most likely it's been more than 48 hours since they last wrote, or we already sent 10 messages since then (TikTok's rule)."
            : `SendPulse said: ${sent.reason}.`;
      await alertTeam(
         svc,
         `⚠️ A Discord reply to ${who} was NOT delivered on TikTok. ${tiktokWhy}\nIt can only go through after they write again.\n> ${message.body.slice(0, 300)}`,
         [[{ text: '💬 Open SendPulse chats', url: TIKTOK_INBOX_URL }]]
      );
      return { ok: false, reason: sent.reason };
   }
   const why =
      sent.reason === 'outside_7_days'
         ? "It's been more than 7 days since they last wrote, and Discord replies only reach people up to 7 days after their last message."
         : sent.reason === 'send_failed'
           ? 'Messenger refused it.'
           : sent.reason === 'no_psid'
             ? "We don't hold this person's Facebook id, so our app cannot message them."
             : sent.reason === 'unsubscribed'
               ? 'They asked for no more messages, or they are ghosted.'
               : `The send said: ${sent.reason}.`;
   await alertTeam(
      svc,
      `⚠️ A Discord reply to ${who} was NOT delivered on Messenger. ${why}\nReply from the Page inbox instead.\n> ${message.body.slice(0, 300)}`,
      [[{ text: '💬 Open Page inbox', url: PAGE_INBOX_URL }]]
   );
   return { ok: false, reason: sent.reason };
};

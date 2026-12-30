// The call-booking bot (bookingBot.ts) on real Messenger, through SendPulse.
//
// sendpulse-events hands us each message a known borrower types (not "menu" or menu-button taps). We answer it only when:
//   - telegram_bot_settings 'messenger_booking_bot' lets this person in (bookingBotSwitch.ts: 'on' = everyone,
//     'test' / 'test-dry' = test accounts only, anything else = nobody), and
//   - they're already in a booking chat, or this message starts one ("book", "book a call", "mag-book"; or
//     "questions" from someone booked on the website, whose "You're booked" message offers the questions).
// Otherwise we return false and the message goes on to support as before.
//
// 'on' / 'test': calls are really booked on Cal.com at the final YES (callBooking.bookCall: same hosts, daily cap,
// Zoom link, reminders, team alert marked 🧪, and its own Messenger confirmation with the ✅ card), and
// "cancel" really cancels (callCancel.cancelUpcomingCall). Free times are this borrower's own list
// (listCallSlots: cooldown, soonest-first), minus times other Messenger chats are holding.
// 'test-dry': the same chat, but nothing is booked or cancelled (the bot says so).
//
// Holds: a tapped time is held for 15 minutes from their latest message (held_start / held_until on
// messenger_booking_chats); other chats don't see it. If they come back after it ran out and the time is
// gone, the bot says so and offers the closest (bookingBot Ctx.lapsed); if it's still free they carry on.
// Holds only exist in these chats: the app's booking page can still take a held time, and then the YES
// gets "just taken, here are the closest".
//
// Buttons: with telegram_bot_settings 'messenger_booking_buttons' = 'quick', options go out as Messenger quick
// replies (a tap comes back as a message with the button's title, which buttonFor reads as the tap). Otherwise,
// or if SendPulse refuses a message with them, it's plain text with a lettered list (bookingBot.plainText),
// and a letter or the button's words count as the tap either way. "stop" ends the chat.
//
// Team alerts (Telegram, 'booking_bot_alert_chat_id', else the call-changes group, else the admin/KYC group):
// the call-prep answers with the fit check when the questions are done, "held off", the name check, a failed
// booking and "no free times". Team-only notes, never shown to the borrower. The answers (and a held off,
// with what they'd answered so far) are also saved to public.booking_bot_answers for the admin call sheet.

import { readCallTime } from './bookingAi.ts';
import * as Bot from './bookingBot.ts';
import { BOOKING_BOT_SETTING, type BookingBotMode, bookingBotAnswers, readBookingBotMode } from './bookingBotSwitch.ts';
import { bookCall, listCallSlots } from './callBooking.ts';
import { cancelUpcomingCall } from './callCancel.ts';
import { confirmCall } from './callConfirm.ts';
import { openInAdminButton } from './adminCards.ts';
import { lastPageInboxTypedAt, sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { buildChangeTimeUrl, buildWaitGameUrl, formatCallTime, sendTapToConfirmMessenger } from './videoCall.ts';
import { holdTextOf } from './linkedHoldGate.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const HOLD_MS = 15 * 60_000;
export const START = /^\s*(book|book a call|book call|book my call|schedule( a)? call|mag-?book|iskedyul)\b/i;
const STOP = /^\s*(stop|exit|quit|end)\s*[.!]*\s*$/i;

/** The borrower's wall clock in a zone. */
export const wallNow = (zone: string, at = new Date()): Bot.Now => {
   const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
         .formatToParts(at)
         .map((x) => [x.type, x.value])
   );
   return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
};

/** A wall-clock time in a zone → the UTC instant (ISO). */
export const zonedIso = (s: { date: string; min: number }, zone: string) => {
   const guess = Date.parse(`${s.date}T00:00:00Z`) + s.min * 60_000;
   const w = wallNow(zone, new Date(guess));
   const offset = Date.parse(`${w.date}T00:00:00Z`) + w.min * 60_000 - guess;
   return new Date(guess - offset).toISOString();
};

/** listCallSlots' answer (ISO times in the borrower's zone) → the bot's free list: 2+ hours away, 7 days. */
export const freeFromSlots = (body: { all?: string[]; slots?: string[]; hosts?: Record<string, string> }, now: Bot.Now): Bot.Slot[] => {
   const nowAbs = Date.parse(`${now.date}T00:00:00Z`) / 60000 + now.min;
   const out = (body.all ?? body.slots ?? [])
      .map((iso) => ({ date: iso.slice(0, 10), min: Bot.toMin(iso.slice(11, 16)) ?? -1, host: body.hosts?.[iso] === 'george' ? 'George' : 'Emma' }))
      .filter((s) => s.min >= 0 && Date.parse(`${s.date}T00:00:00Z`) / 60000 + s.min > nowAbs + 120);
   const days = [...new Set(out.map((s) => s.date))].sort().slice(0, 7);
   return out.filter((s) => days.includes(s.date));
};

/** Free times minus what other chats hold (their held_start instants, read in this borrower's zone). */
export const withoutHeld = (free: Bot.Slot[], heldStarts: string[], zone: string): Bot.Slot[] => {
   const held = new Set(heldStarts.map((iso) => Bot.slotKey(wallNow(zone, new Date(iso)))));
   return free.filter((s) => !held.has(Bot.slotKey(s)));
};

/** What to save for their hold: the held time's instant and when it runs out, or nothing. */
export const holdColumns = (state: Bot.BotState, zone: string, now = Date.now()) =>
   state.mine && !state.booked
      ? { held_start: zonedIso(state.mine, zone), held_until: new Date(now + HOLD_MS).toISOString() }
      : { held_start: null, held_until: null };

// ---- A person is talking in this chat: the bot steps aside ----
// November: George was booking a borrower by hand while the bot ran its own chat in the same thread,
// so it re-offered times over him and saved their replies to him as screening answers. Now, when George or
// Emma typed in the chat (Page inbox echo, or a Discord Reply) after the bot's chat began, the bot ends its
// chat and the message goes to the team instead. A chat the bot would start by itself (QUESTIONS, "cancel my
// call") waits TEAM_QUIET_MS after a team message; BOOK typed by the borrower always starts one.
export const TEAM_QUIET_MS = 12 * 3600_000;

/**
 * Should the bot stay out of this message? teamAt: when a team member last typed to them (null = never,
 * undefined = couldn't tell). chatStartedAt: when the bot's current chat began (null = no chat).
 */
export const teamHasChat = (o: { teamAt: number | null | undefined; chatStartedAt: number | null; explicitStart: boolean; now?: number }): boolean => {
   const now = o.now ?? Date.now();
   // Couldn't read the chat log: a wrong pause costs a support ticket, a wrong answer is the 2026-11-15 mess.
   if (o.teamAt === undefined) return true;
   if (o.teamAt === null) return false;
   if (o.explicitStart) return false;
   if (o.chatStartedAt !== null) return o.teamAt > o.chatStartedAt;
   return now - o.teamAt < TEAM_QUIET_MS;
};

/** When a team member last wrote to this contact: typed in the Page inbox, or a Discord Reply relayed by us. */
export const lastTeamMessageAt = async (svc: Svc, contactId: string): Promise<number | null | undefined> => {
   const typed = await lastPageInboxTypedAt(contactId);
   if (typed === undefined) return undefined;
   const { data: conv } = await svc.from('widget_conversations').select('id').eq('messenger_contact_id', contactId).maybeSingle();
   const { data } = conv?.id
      ? await svc.from('widget_messages').select('created_at').eq('conversation_id', conv.id).eq('sender', 'agent').order('created_at', { ascending: false }).limit(1)
      : { data: null };
   const relayed = data?.[0]?.created_at ? Date.parse(data[0].created_at) : null;
   return typed === null && relayed === null ? null : Math.max(typed ?? 0, relayed ?? 0);
};

type Settings = { mode: BookingBotMode; quick: boolean; alertChat: string };
const ALERT_KEYS = ['booking_bot_alert_chat_id', 'call_changes_chat_id', 'kyc_alert_chat_id'];
const settings = async (svc: Svc): Promise<Settings> => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', [BOOKING_BOT_SETTING, 'messenger_booking_buttons', ...ALERT_KEYS]);
   const v = (k: string) => String(((data ?? []) as Array<{ key: string; value: unknown }>).find((r) => r.key === k)?.value ?? '').replace(/"/g, '').trim();
   return { mode: readBookingBotMode(v(BOOKING_BOT_SETTING)), quick: v('messenger_booking_buttons') === 'quick', alertChat: ALERT_KEYS.map(v).find(Boolean) ?? '' };
};

const say = async (contactId: string, replies: Bot.Reply[], lang: Bot.Lang, quick: boolean) => {
   for (const r of replies) {
      const titles = (r.buttons ?? []).map((b) => b.title);
      // Quick replies first; if SendPulse refuses that message, the lettered text still gets through.
      if (quick && titles.length) {
         const res = await sendMessengerMessage(contactId, { text: r.text, quickReplies: titles, answers: true });
         if (res.ok) continue;
         console.error('messenger-booking-bot: quick replies refused, sending letters', res.reason);
      }
      const res = await sendMessengerMessage(contactId, { text: Bot.plainText(r, lang), answers: true });
      if (!res.ok) console.error('messenger-booking-bot: send failed', res.reason);
   }
};

/** The booking_bot_answers row for a finished quiz or a held off (null for every other event). */
export const answerRecord = (e: Bot.BotEvent, state: Bot.BotState, zone: string, userId: string) => {
   if (e.type !== 'answers' && e.type !== 'heldOff') return null;
   const Q = Bot.questions(Bot.MARKETS[state.market] ?? Bot.MARKETS.PH);
   const items = Bot.orderedAnswers(e.answers).map(([k, a]) => ({ q: Q[k]?.en ?? k, a }));
   const base = { user_id: userId, items, lang: state.lang, market: state.market, holding_at: state.mine ? zonedIso(state.mine, zone) : null };
   if (e.type === 'heldOff') return { ...base, kind: 'held_off', held_off_question: Q[e.key]?.en ?? e.key, held_off_value: e.value ?? 'skipped' };
   return { ...base, kind: 'answers', fit_verdict: e.fit.verdict, fit_reason: e.fit.reason, checks: Bot.crossCheck(e.answers, { work: state.known.work, payday: state.known.payday }) };
};

const FIT_ICON = { good: '🟢', talk: '🟡', review: '🔴' } as const;
const LANG_NAME: Record<Bot.Lang, string> = { en: 'English', fil: 'Filipino', id: 'Bahasa Indonesia' };
/** The team's Telegram alerts for this turn's events (none for most turns). */
export const alertTexts = (events: Bot.BotEvent[], state: Bot.BotState, who: { name: string; isTest?: boolean | null }): string[] => {
   const Q = Bot.questions(Bot.MARKETS[state.market] ?? Bot.MARKETS.PH);
   const head = (title: string) => `${title}\n👤 ${who.name}${who.isTest ? ' · 🧪 test account' : ''} · ${state.market} · chat in ${LANG_NAME[state.lang]}`;
   const out: string[] = [];
   for (const e of events) {
      if (e.type === 'answers') {
         const lines = Bot.orderedAnswers(e.answers).map(([k, v]) => `• ${Q[k]?.en ?? k} ${v}`);
         const checks = Bot.crossCheck(e.answers, { work: state.known.work, payday: state.known.payday });
         out.push(
            [
               head('📝 Booking bot · call prep'),
               state.mine ? `📅 ${state.booked ? 'Booked (on the website)' : 'Holding'} ${Bot.longWhen(state.mine, 'en', state.zoneName)}` : '',
               `${FIT_ICON[e.fit.verdict]} Fit check (rules, not a decision): ${e.fit.verdict} — ${e.fit.reason}`,
               '',
               'Their answers (tapped, or typed in their own words):',
               ...lines,
               ...(checks.length ? ['', ...checks.map((c) => `⚠️ ${c}`)] : [])
            ]
               .filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''))
               .join('\n')
         );
      }
      if (e.type === 'heldOff') {
         const sofar = Bot.orderedAnswers(e.answers).map(([k, v]) => `• ${Q[k]?.en ?? k} ${v}`);
         out.push(
            `${head('⏸️ Booking bot · held off')}\nThey didn't answer "${Q[e.key]?.en ?? e.key}" twice (${e.value ?? 'skipped'}). ${
               state.booked ? 'Their website booking stays; ask them on the call.' : "No call booked; the bot asked them to come back when they're ready."
            }` +
               (sofar.length ? `\n\nWhat they answered before that:\n${sofar.join('\n')}` : '')
         );
      }
      if (e.type === 'note' && /^(Name check|Booking failed|No free time)/.test(e.text)) out.push(`${head('⚠️ Booking bot')}\n${e.text}`);
   }
   return out;
};

// A Philippine mobile number and nothing else: 0917 123 4567, +63 917 123 4567, 639171234567, 9171234567.
export const isPhMobile = (text: string): boolean => {
   const t = text.trim();
   if (!/^\+?[\d\s().-]{10,20}$/.test(t)) return false;
   return /^(63|0)?9\d{9}$/.test(t.replace(/\D/g, ''));
};

// People add their network or a few words ("0917 123 4567 Globe", "my number is 09171234567 po"), which
// used to fail isPhMobile and land as a support ticket. Pull the number out of a SHORT message; the
// network is worked out from the number afterwards (call_sms_save_for), never asked for. Pure.
export const extractPhMobile = (text: string): string | null => {
   const t = text.trim();
   if (isPhMobile(t)) return t;
   if (t.length > 60) return null;
   const m = t.match(/\+?(?:63|0)?[\s.-]*9(?:[\s().-]*\d){9}/);
   if (!m) return null;
   const rest = t.replace(m[0], '').replace(/[^a-z]/gi, ' ').trim();
   // Only a few words around it (a network name, "po", "my number is"), not a whole message.
   if (rest.split(/\s+/).filter(Boolean).length > 5) return null;
   return isPhMobile(m[0].trim()) ? m[0].trim() : null;
};

const NUMBER_REPLY: Record<string, string> = {
   network: "Sorry, our texts don't reach Smart, TNT or Sun numbers yet 🙏 We'll remind you here on Messenger. Have a Globe, TM, GOMO or DITO number? Send that one.",
   too_many: "You've changed your number a few times already, so we kept the last one. We'll also remind you here on Messenger.",
   bad_phone: "That doesn't look like a Philippine mobile number. Send it like 0917 123 4567."
};

/**
 * The reply to "📱 Want a TEXT REMINDER?" (videoCall.TEXT_REMINDER_ASK): someone with an upcoming call sends
 * just a PH mobile number → it's saved for call reminders and texted the booked time (public.call_sms_save_for).
 * True when we answered it, so it isn't also a booking-bot message or a support ticket. Never throws.
 */
export const handleReminderNumber = async (svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      const number = extractPhMobile(text);
      if (!number) return false;
      const { data: user } = await svc.from('users').select('video_call_booking_uid, video_call_starts_at').eq('id', userId).maybeSingle();
      if (!user?.video_call_booking_uid || !user.video_call_starts_at || Date.parse(user.video_call_starts_at) <= Date.now()) return false;
      const { data, error } = await svc.rpc('call_sms_save_for', { p_user: userId, p_phone: number });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as { ok?: boolean; error?: string; number?: string; texted?: boolean };
      if (!r.ok && r.error === 'off') return false;
      const reply = r.ok
         ? r.texted
            ? `✅ Done! We just texted ${r.number}. You'll get another text 1 hour before your call.`
            : `✅ Saved ${r.number}. We'll text you 1 hour before your call.`
         : (NUMBER_REPLY[r.error ?? ''] ?? NUMBER_REPLY.bad_phone);
      const res = await sendMessengerMessage(contactId, { text: reply, answers: true });
      if (!res.ok) console.error('messenger-booking-bot: reminder number reply failed', res.reason);
      console.log('messenger-booking-bot: reminder number', userId, r.ok ? (r.texted ? 'texted' : 'saved') : r.error);
      return true;
   } catch (err) {
      console.error('messenger-booking-bot: reminder number failed', err instanceof Error ? err.message : err);
      return false;
   }
};

// "Reply OK to keep your spot" (the day-before reminder, videoCall.sendReminderMessenger). Their reply
// is what reopens Messenger's 24h window, so the 1h ✅ ask can reach them; this just answers it.
export const KEEP_SPOT_REPLY = /^\s*(ok(ay)?|oki|okie|k|yes|yup|yep|oo|opo|sige|g|game|noted|👍|✅)\s*[.!👍]*\s*$/i;
// "Yes I'll be there", "ok po see you", "noted thank you" — a short yes to a call reminder (George 2026-11-25:
// "when they reply with this say something relevant"). A 👍 like arrives as '👍' (sendpulseEvents isLike).
const CONFIRM_PHRASE =
   /^\s*(?:(?:ok(?:ay)?|oki|okie|yes|yup|yep|sure|oo|opo|sige|noted|copy|alright)[\s,.!]*(?:po)?[\s,.!]*)?(?:i'?ll be there|i will be there|will be there|i'?ll join|i will join|will join|see you(?: later| soon)?|ready|thank(?:s| you)(?: po)?|salamat(?: po)?)\s*(?:po)?[\s.!👍🙏😊✅]*$/iu;
export const isCallConfirmReply = (text: string) => KEEP_SPOT_REPLY.test(text) || CONFIRM_PHRASE.test(text) || isClearYes(text);
// A clear "I'm coming": ✅, "yes po", "I'll be there". It counts like a tap on the button (George 2026-12-28: a
// borrower typed ✅ and the call was still about to be cancelled). "ok", 👍 and "thank you" can answer anything
// else in the chat, so they get the button once more instead.
const CLEAR_YES =
   /^\s*(?:✅[\s✅]*|(?:✅\s*)?(?:(?:ok(?:ay)?|yes|yup|yep|sure|oo|opo|sige)[\s,.!]*(?:po)?[\s,.!]*)?(?:i'?ll be there|i will be there|will be there|i'?ll join|i will join|will join|i'?m ready|ready|darating ako|see you(?: later| soon)?)|(?:yes|yup|yep|oo|opo))\s*(?:po)?[\s.!👍🙏😊✅]*$/iu;
// iPhones type a curly apostrophe: "I’ll be there".
export const isClearYes = (text: string) => CLEAR_YES.test(text.replace(/’/g, "'"));
const KEEP_SPOT_WITHIN_MS = 36 * 60 * 60 * 1000;
const SOON_MS = 30 * 60 * 1000;
// The ✅ ask goes out 60 (at most 65) minutes before. An older stamp is from the time before they moved the call.
const ASK_WITHIN_MS = 70 * 60 * 1000;

/** The ✅ button for this very call is in their chat and not tapped yet. Pure. */
export const waitsForConfirm = (u: {
   video_call_starts_at: string | null;
   video_call_confirmed_at?: string | null;
   video_call_keep_spot_asked_at?: string | null;
}): boolean => {
   if (!u.video_call_starts_at || u.video_call_confirmed_at || !u.video_call_keep_spot_asked_at) return false;
   return Date.parse(u.video_call_keep_spot_asked_at) >= Date.parse(u.video_call_starts_at) - ASK_WITHIN_MS;
};

/**
 * A short yes ("ok", 👍, "Yes I'll be there") to an upcoming call's reminders → one relevant line back, with
 * Shark Chomp to pass the time. At most twice per booking: once before the last 30 minutes, once in them
 * (the countdown reminders), so a stream of 👍s never gets a stream of replies. Never throws.
 */
/**
 * Someone with a booked call says they want it on another day ("Tomorrow can I?", "We do tomorrow", "can I
 * reschedule?"), often while the team is chatting with them: send the 🔄 Change time card so they move it
 * themselves on Cal.com. Once per booking (users.move_link_sent_for). Never swallows the message: it still
 * goes on to the support inbox. Never throws.
 */
export const handleMoveAsk = async (svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      // Same switch as the booking bot: 'off' stops this card too.
      if ((await settings(svc)).mode === 'off') return false;
      const { data: u } = await svc
         .from('users')
         .select('video_call_starts_at, video_call_booking_uid, video_call_timezone, timezone, loan_access_status, move_link_sent_for')
         .eq('id', userId)
         .maybeSingle();
      const uid = u?.video_call_booking_uid as string | null | undefined;
      const starts = u?.video_call_starts_at as string | null | undefined;
      if (!uid || !starts || Date.parse(starts) <= Date.now() || u?.loan_access_status === 'rejected' || u?.move_link_sent_for === uid)
         return false;
      const zone = (u?.video_call_timezone as string | null) || (u?.timezone as string | null) || 'Asia/Manila';
      if (!Bot.wantsMovedCall(text, wallNow(zone).date, wallNow(zone, new Date(starts)).date)) return false;
      const { data: claimed } = await svc
         .from('users')
         .update({ move_link_sent_for: uid })
         .eq('id', userId)
         .or(`move_link_sent_for.is.null,move_link_sent_for.neq.${uid}`)
         .select('id')
         .maybeSingle();
      if (!claimed) return false;
      const sent = await sendMessengerMessage(contactId, {
         card: {
            title: 'Want to move your call? 🔄',
            subtitle: `Now: ${formatCallTime(starts, zone)}. Tap to pick a new day and time.`.slice(0, 80),
            button: { title: '🔄 Change time', url: buildChangeTimeUrl(uid, contactId) }
         },
         answers: true
      });
      if (!sent.ok) {
         await svc.from('users').update({ move_link_sent_for: null }).eq('id', userId).eq('move_link_sent_for', uid);
         console.warn('messenger-booking-bot: move card failed', userId, (sent as { reason?: string }).reason);
         return false;
      }
      console.log('messenger-booking-bot: sent move card to', userId);
      return true;
   } catch (err) {
      console.error('messenger-booking-bot: move ask failed', err instanceof Error ? err.message : err);
      return false;
   }
};

export const handleKeepSpotReply = async (svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      if (!isCallConfirmReply(text)) return false;
      const { data: user } = await svc
         .from('users')
         .select('id, username, display_name, email, video_call_booking_uid, video_call_starts_at, video_call_timezone, video_call_join_url, video_call_confirm_token, video_call_confirmed_at, video_call_keep_spot_asked_at, video_call_keep_spot_ok_at, loan_access_status')
         .eq('id', userId)
         .maybeSingle();
      if (!user?.video_call_booking_uid || !user.video_call_starts_at || user.loan_access_status === 'rejected') return false;
      const startsAt = Date.parse(user.video_call_starts_at);
      const until = startsAt - Date.now();
      // Up to 10 minutes in: they may still be on their way.
      if (until <= -10 * 60_000 || until > KEEP_SPOT_WITHIN_MS) return false;
      const soon = until <= SOON_MS;
      // The button is out and not tapped: a clear yes counts as the tap (it answers "your spot is saved").
      const waits = waitsForConfirm(user);
      if (waits && isClearYes(text)) {
         const result = await confirmCall(svc, { ...user, messenger_psid: contactId });
         console.log('messenger-booking-bot: typed yes for the call of', userId, result);
         if (result !== 'failed') return true;
      }
      const nudge = waits && !soon;
      // Claimed atomically so two messages arriving together can't both send it. In the last 30 minutes an
      // earlier "ok" (from the day-before reminder) doesn't block one more, relevant, reply.
      const soonFrom = new Date(startsAt - SOON_MS).toISOString();
      const { data: claimed } = await svc
         .from('users')
         .update({ video_call_keep_spot_ok_at: new Date().toISOString() })
         .eq('id', userId)
         .eq('video_call_booking_uid', user.video_call_booking_uid)
         .or(
            soon
               ? `video_call_keep_spot_ok_at.is.null,video_call_keep_spot_ok_at.lt.${soonFrom}`
               : nudge
                 ? // Their "ok" to the day-before reminder doesn't block this one.
                   `video_call_keep_spot_ok_at.is.null,video_call_keep_spot_ok_at.lt.${new Date(user.video_call_keep_spot_asked_at).toISOString()}`
                 : 'video_call_keep_spot_ok_at.is.null'
         )
         .select('id');
      if (!claimed?.length) return false;
      const res = nudge
         ? await sendTapToConfirmMessenger({ ...user, messenger_psid: contactId })
         : await sendMessengerMessage(contactId, { text: keepSpotText(user, until, Date.now()), answers: true });
      if (!res.ok) console.error('messenger-booking-bot: keep-spot reply failed', res.reason);
      console.log('messenger-booking-bot: keep-spot reply to', userId, soon ? 'soon' : 'early');
      return true;
   } catch (err) {
      console.error('messenger-booking-bot: keep-spot reply failed', err instanceof Error ? err.message : err);
      return false;
   }
};

/** The reply to their yes: how long until the call (+ Join when it's close) and the wait game, one line. Pure. */
export const keepSpotText = (
   u: { video_call_starts_at: string; video_call_timezone?: string | null; video_call_join_url?: string | null; video_call_confirmed_at?: string | null },
   untilMs: number,
   _now: number
): string => {
   const game = `🦈 While you wait, play Shark Chomp: ${buildWaitGameUrl(u)}`;
   const join = u.video_call_join_url ? `Join here: ${u.video_call_join_url}` : 'The Zoom link is in your email.';
   if (untilMs <= 0) return `🙌 We're on the call now! ${join}`;
   if (untilMs <= SOON_MS) {
      const mins = Math.max(1, Math.round(untilMs / 60_000));
      return `🙌 See you in ${mins} minute${mins === 1 ? '' : 's'}! ${join}${mins >= 5 ? `\n\n${game}` : ''}`;
   }
   const when = formatCallTime(u.video_call_starts_at, u.video_call_timezone);
   // The ✅ line only while the button is still to come.
   const tap = u.video_call_confirmed_at || untilMs <= 60 * 60_000 ? '' : "\n⏰ 1 hour before, we'll send ✅ here. Tap it to keep your spot.";
   return `👍 Got it! See you ${when}.${tap}\n\n${game}`;
};

const ENDED_TEXT: Record<Bot.Lang, string> = {
   en: 'OK 👍 No call booked. Type BOOK anytime to book one.',
   fil: 'Sige 👍 Walang naka-book na call. I-type ang BOOK kahit kailan para mag-book.',
   id: 'Oke 👍 Tidak ada panggilan terjadwal. Ketik BOOK kapan saja untuk menjadwalkan.'
};

// No "sorry" and no "right now" (George: a no is kind, final, and never "maybe later").
const REJECTED_TEXT = "Thank you for writing to us 💜 We can't offer you a loan, so there's no call to book. We wish you all the best 🦛";

/** True when the booking bot answered this message (so it isn't also a support ticket). Never throws. */
export const handleBookingMessage = async (svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      const cfg = await settings(svc);
      if (cfg.mode === 'off') return false;
      const dry = cfg.mode === 'test-dry';
      const { data: user } = await svc
         .from('users')
         .select(
            'id, email, username, is_test, display_name, facebook_name, whatsapp_number, timezone, video_call_timezone, preferred_locale, income_type, monthly_income, payday_type, payday_start, payday_end, video_call_starts_at, video_call_host, video_call_booking_uid, loan_access_status'
         )
         .eq('id', userId)
         .maybeSingle();
      if (!user || !bookingBotAnswers(cfg.mode, user.is_test)) return false;
      const { data: found, error } = await svc.from('messenger_booking_chats').select('state, held_until, started_at').eq('contact_id', contactId).maybeSingle();
      let row = found;
      if (error) {
         console.error('messenger-booking-bot: state lookup failed', error.message);
         return false;
      }
      const explicitStart = START.test(text);
      // A team member is talking to them in this chat: end the bot's chat, the message goes to the team.
      // BOOK after the team spoke starts a fresh chat (they may have told them to type it).
      const teamInChat = async (autoStart: boolean): Promise<boolean> => {
         const teamAt = await lastTeamMessageAt(svc, contactId);
         const chatStartedAt = autoStart || !row ? null : Date.parse(row.started_at ?? '') || 0;
         if (explicitStart && row && teamAt && teamAt > (Date.parse(row.started_at ?? '') || 0)) {
            await svc.from('messenger_booking_chats').delete().eq('contact_id', contactId);
            row = null;
            return false;
         }
         if (!teamHasChat({ teamAt, chatStartedAt, explicitStart })) return false;
         if (row) await svc.from('messenger_booking_chats').delete().eq('contact_id', contactId);
         console.log('messenger-booking-bot: a team member is in the chat, stepping aside for', userId, teamAt === undefined ? '(chat log unreachable)' : '');
         return true;
      };
      // Rejected is final: no booking chat. Anything that isn't BOOK (or a chat they had open) goes
      // on to the support inbox as usual.
      if (user.loan_access_status === 'rejected') {
         if (!row && !START.test(text)) return false;
         if (await teamInChat(false)) return false;
         if (row) await svc.from('messenger_booking_chats').delete().eq('contact_id', contactId);
         await say(contactId, [{ text: REJECTED_TEXT }], (row?.state as Bot.BotState | undefined)?.lang ?? Bot.newState(Bot.profileFromUser(user)).lang, cfg.quick);
         return true;
      }
      const zone = Bot.profileFromUser(user).zone;
      const bioDone = !!(user.income_type && user.monthly_income && user.payday_type);
      // fresh: a new chat (it may replace an old row), so the team check counts from now.
      const save = (state: Bot.BotState, fresh = false) =>
         svc.from('messenger_booking_chats').upsert({
            contact_id: contactId,
            user_id: userId,
            state,
            ...holdColumns(state, zone),
            updated_at: new Date().toISOString(),
            ...(fresh ? { started_at: new Date().toISOString() } : {})
         });

      // Booked on the website and typed QUESTIONS (their "You're booked" message offers it): a chat that
      // starts at their booked call, so the bot goes straight to the questions.
      const upcoming = user.video_call_booking_uid && user.video_call_starts_at && Date.parse(user.video_call_starts_at) > Date.now() ? user.video_call_starts_at : null;
      let started: Bot.BotState | null = null;
      // (An old chat that isn't on a booked call, e.g. one they stopped, is replaced.)
      const atBookedCall = (): Bot.BotState => ({
         ...Bot.newState(Bot.profileFromUser(user)),
         step: 'booked',
         booked: true,
         mine: { ...wallNow(zone, new Date(upcoming!)), host: user.video_call_host === 'george' ? 'George' : 'Emma' }
      });
      if ((!row || !(row.state as Bot.BotState).booked) && upcoming && Bot.PREP_START.test(text)) started = atBookedCall();
      // Booked (website, or moved with 🔄 Change time) and asks to cancel or move it, with no booking chat on that
      // call: a chat that starts at their booked call, so "Cancel my meeting" really cancels it.
      else if (upcoming && Bot.bookedCallIntent(text)) {
         const st = row?.state as Bot.BotState | undefined;
         const onCall = st?.booked && st.mine && Bot.slotKey(st.mine) === Bot.slotKey(wallNow(zone, new Date(upcoming)));
         if (!onCall) started = atBookedCall();
      }

      if (!row && !started && !explicitStart) return false;
      if (await teamInChat(!!started)) return false;
      if (!row && !started) {
         const g = Bot.greet(Bot.newState(Bot.profileFromUser(user)), bioDone);
         const notice = dry
            ? '🧪 Test account, practice mode: nothing gets really booked. Type STOP to end.'
            : user.is_test
              ? '🧪 Test account: calls you book here are real (on Cal.com). Type STOP to end.'
              : null;
         // Not greet's "✅ Messenger connected" line: they connected long ago and just typed BOOK.
         await say(contactId, [...g.replies.slice(1), ...(notice ? [{ text: notice }] : [])], g.state.lang, cfg.quick);
         await save(g.state, true);
         return true;
      }
      const state = started ?? (row.state as Bot.BotState);
      if (STOP.test(text)) {
         await svc.from('messenger_booking_chats').delete().eq('contact_id', contactId);
         const kept = state.booked || state.kept ? ' Your booked call stays booked.' : '';
         await say(contactId, [{ text: `${user.is_test ? '🧪 ' : ''}Booking chat ended.${kept} Type BOOK to start again.` }], state.lang, cfg.quick);
         return true;
      }

      // Waiting for a day and time with nothing held or booked (e.g. right after a cancel) and they say
      // "no" / "just cancel": end the chat instead of asking for a time again and again.
      if (state.step === 'ask' && !state.mine && !state.kept && (Bot.NEGATIVE.test(Bot.norm(text)) || Bot.bookedCallIntent(text) === 'cancel')) {
         await svc.from('messenger_booking_chats').delete().eq('contact_id', contactId);
         await say(contactId, [{ text: ENDED_TEXT[state.lang] }], state.lang, cfg.quick);
         return true;
      }

      const now = wallNow(zone);
      const listed = await listCallSlots(svc, { id: user.id, email: user.email }, zone);
      if (listed.body.error === 'cooldown') {
         await say(contactId, [{ text: "Sorry, you can't book a new call just yet after missed calls. Please try again in a few days 🙏" }], state.lang, cfg.quick);
         return true;
      }
      if (listed.body.error === 'on_hold') {
         await say(contactId, [{ text: holdTextOf(listed.body.hold) }], state.lang, cfg.quick);
         return true;
      }
      const { data: holds } = await svc
         .from('messenger_booking_chats')
         .select('held_start')
         .neq('contact_id', contactId)
         .gt('held_until', new Date().toISOString())
         .not('held_start', 'is', null);
      const listedFree = listed.status === 200 ? freeFromSlots(listed.body as never, now) : [];
      const free = withoutHeld(listedFree, ((holds ?? []) as Array<{ held_start: string }>).map((h) => h.held_start), zone);
      // Their own held time is still free on Cal.com (holds live only here), so it's left out of what they're offered.
      const mine = state.mine;
      const others = free.filter((s) => !(mine && s.date === mine.date && s.min === mine.min));
      // Their hold ran out: it's lost only if the time isn't free any more (Cal.com or another chat took it).
      const expired = !!(mine && !state.booked && row.held_until && Date.parse(row.held_until) < Date.now());
      const lapsed = expired && !free.some((s) => s.date === mine!.date && s.min === mine!.min);

      const ctx: Bot.Ctx = {
         now,
         free: others,
         lastDay: listedFree.length ? listedFree[listedFree.length - 1].date : '',
         readAi: (t, n) => readCallTime(t, n),
         lapsed,
         bioDone,
         ...(dry
            ? {}
            : {
                 book: async (slot: Bot.Slot) => {
                    const r = await bookCall(svc, { id: user.id, email: user.email }, zonedIso(slot, zone), zone);
                    if (r.body.ok === true) return { ok: true as const, confirmed: r.body.messenger === true };
                    console.error('messenger-booking-bot: book failed', userId, JSON.stringify(r.body));
                    const taken = r.body.error === 'slot_taken' || r.body.error === 'day_full';
                    return { ok: false as const, why: taken ? ('taken' as const) : ('other' as const) };
                 },
                 cancel: async () => {
                    const why = await cancelUpcomingCall(svc, user.id, 'the borrower (Messenger booking bot)');
                    if (why && why !== 'No upcoming call.') console.error('messenger-booking-bot: cancel failed', userId, why);
                    return !why || why === 'No upcoming call.';
                 }
              })
      };
      const r = await Bot.step(state, { text }, ctx);
      const extra: Bot.Reply[] = dry && r.events.some((e) => e.type === 'book') ? [{ text: '🧪 Practice mode: nothing was really booked.' }] : [];
      await say(contactId, [...r.replies, ...extra], r.state.lang, cfg.quick);
      // A cancelled call ends the chat: what they say next goes to the team, not "I didn't catch a day or time".
      if (r.events.some((e) => e.type === 'release' && e.why === 'cancel') && !r.state.mine && !r.state.kept) {
         await svc.from('messenger_booking_chats').delete().eq('contact_id', contactId);
      } else await save(r.state, !!started);
      for (const e of r.events) {
         const rec = answerRecord(e, r.state, zone, userId);
         if (!rec) continue;
         const { error: saveErr } = await svc.from('booking_bot_answers').insert(rec);
         if (saveErr) console.error('messenger-booking-bot: could not save answers', saveErr.message);
      }
      const who = { name: user.display_name || user.facebook_name || (user.username ? `@${user.username}` : 'A borrower'), isTest: user.is_test };
      // Best-effort: they've already had their reply, so a failed alert must not turn this into a support ticket.
      for (const text of cfg.alertChat ? alertTexts(r.events, r.state, who) : []) {
         try {
            await sendTelegramMessage(cfg.alertChat, text, { inlineKeyboard: [[openInAdminButton(user.id, user.username)]] });
         } catch (err) {
            console.error('messenger-booking-bot: team alert failed', err instanceof Error ? err.message : err);
         }
      }
      for (const e of r.events) if (e.type !== 'read' && e.type !== 'offered') console.log('messenger-booking-bot', userId, JSON.stringify(e));
      return true;
   } catch (err) {
      console.error('messenger-booking-bot: failed', err instanceof Error ? err.message : err);
      return false;
   }
};

const NUDGE_AFTER_MS = 3 * 3600_000;
// Messenger only allows free messages for 24h after their last one; updated_at is when that was.
const NUDGE_BEFORE_MS = 23 * 3600_000;
const STEP_LABEL: Record<string, string> = { offered: 'Picking a time', expect: 'The small-first-loan note', held: 'Typing YES to book', name: 'Typing their first name' };

/**
 * One nudge per stall: chats that stopped partway (Bot.STALLED_STEPS, nothing booked) 3–23 hours ago get
 * "your call isn't booked yet" plus the question they stopped at. Where they stopped is saved
 * (booking_bot_answers 'stalled', on the admin call sheet). Run by video-call-reminders' cron. Never throws.
 */
export const nudgeStalledChats = async (svc: Svc, now = Date.now()): Promise<number> => {
   try {
      const cfg = await settings(svc);
      if (cfg.mode === 'off') return 0;
      const { data: rows, error } = await svc
         .from('messenger_booking_chats')
         .select('contact_id, user_id, state, updated_at, nudged_at, started_at')
         .lt('updated_at', new Date(now - NUDGE_AFTER_MS).toISOString())
         .gt('updated_at', new Date(now - NUDGE_BEFORE_MS).toISOString());
      if (error) {
         console.error('messenger-booking-bot: nudge lookup failed', error.message);
         return 0;
      }
      const due = ((rows ?? []) as Array<{ contact_id: string; user_id: string; state: Bot.BotState; updated_at: string; nudged_at: string | null; started_at: string | null }>).filter(
         (r) => Bot.STALLED_STEPS.includes(r.state.step) && !r.state.booked && !r.state.kept && (!r.nudged_at || Date.parse(r.nudged_at) < Date.parse(r.updated_at))
      );
      if (!due.length) return 0;
      const { data: users } = await svc.from('users').select('id, is_test').in('id', due.map((r) => r.user_id));
      let sent = 0;
      for (const r of due) {
         const u = ((users ?? []) as Array<{ id: string; is_test: boolean | null }>).find((x) => x.id === r.user_id);
         if (!u || !bookingBotAnswers(cfg.mode, u.is_test)) continue;
         // Claim it first, so an overlapping cron run can't send it twice.
         const { data: claimed } = await svc
            .from('messenger_booking_chats')
            .update({ nudged_at: new Date(now).toISOString() })
            .eq('contact_id', r.contact_id)
            .eq('updated_at', r.updated_at)
            .select('contact_id')
            .maybeSingle();
         if (!claimed) continue;
         // A team member took the chat over: no nudge into it (claimed above, so it isn't checked again).
         const teamAt = await lastTeamMessageAt(svc, r.contact_id);
         if (teamHasChat({ teamAt, chatStartedAt: Date.parse(r.started_at ?? '') || 0, explicitStart: false, now })) continue;
         const n = Bot.nudge(r.state);
         await say(r.contact_id, n.replies, n.state.lang, cfg.quick);
         await svc.from('messenger_booking_chats').update({ state: n.state }).eq('contact_id', r.contact_id);
         const Q = Bot.questions(Bot.MARKETS[r.state.market] ?? Bot.MARKETS.PH);
         const key = r.state.asked[r.state.asked.length - 1];
         const { error: saveErr } = await svc.from('booking_bot_answers').insert({
            user_id: r.user_id,
            kind: 'stalled',
            items: Bot.orderedAnswers(r.state.answers ?? {}).map(([k, a]) => ({ q: Q[k]?.en ?? k, a })),
            held_off_question: r.state.step === 'prep' && key ? (Q[key]?.en ?? key) : (STEP_LABEL[r.state.step] ?? r.state.step),
            held_off_value: r.state.step,
            lang: r.state.lang,
            market: r.state.market
         });
         if (saveErr) console.error('messenger-booking-bot: could not save stalled step', saveErr.message);
         sent += 1;
      }
      return sent;
   } catch (err) {
      console.error('messenger-booking-bot: nudge failed', err instanceof Error ? err.message : err);
      return 0;
   }
};

// Cash-out check-in: the side effects (words + parser are in cashoutCheckin.ts).
//
//   runCashoutCheckins  — admin-messenger { action: 'cashout_checkin_run', dry? , sinceHours? } (pg_cron
//                         'cashout-checkin' every 10 min via private.cashout_checkin_tick). Sends due
//                         check-ins, reads WhatsApp replies (SendPulse doesn't push WhatsApp messages to
//                         us, so we read the chat), and posts "no reply in 24h" once.
//   handleCashoutCheckinMessenger — sendpulse-events, for every Messenger message from a known borrower:
//                         their first message after a check-in is their reply (time + answer recorded).
//
// Channel, first that works:
//   1. Messenger free text + quick replies, when they're inside Meta's 24h window.
//   2. Messenger Page utility template moodeng_cashout_check (straight through Meta, any time), when we know
//      their Page-scoped id from our message log.
//   3. WhatsApp template moodeng_follow_up.
//   4. moodeng_cashout_check again, finding their Page-scoped id by exact Facebook name.
//   Otherwise 'unreachable' (nothing sent; not counted as "didn't reply").
// WhatsApp replies are read for every open check-in, whichever channel asked.
// Switch telegram_bot_settings.cashout_checkin: off | test (is_test accounts only) | on. Dry run sends
// nothing and writes nothing, whatever the switch says.
import { DEFAULT_CASHOUT_ALERT_CHAT_ID, formatBangkok } from './cashoutAlert.ts';
import {
   asksPesos,
   CHECKIN_QUICK_REPLIES,
   type CheckinAnswer,
   checkinFirstName,
   type CheckinLang,
   checkinLang,
   checkinMessengerText,
   checkinNoReplyTeamLine,
   checkinPlace,
   checkinReplyTeamLine,
   checkinThanksText,
   checkinWhatsAppLine,
   EXTRAS_QUICK_REPLIES,
   extrasReplyTeamLine,
   extrasReplyText,
   extrasText,
   isCheckinSendHour,
   minutesBetween,
   parseCheckinReply,
   parseExtrasReply,
   PESOS_QUICK_REPLIES,
   pesosQuestionText,
   pesosReplyTeamLine,
   pesosReplyText
} from './cashoutCheckin.ts';
import { cleanTemplateParam, findPsidByName, sendUtilityTemplate } from './metaMessenger.ts';
import {
   FOLLOW_UP_TEMPLATE,
   getMessengerContact,
   isInsideMessagingWindow,
   listWhatsAppMessages,
   replyWhatsAppText,
   sendMessengerMessage,
   type SendPulseContact,
   sendWhatsAppTemplateTo
} from './sendpulse.ts';
import { sendAsking } from './postedCard.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

type Mode = 'off' | 'test' | 'on';
// A reply counts up to 48h after we asked (the team hears "no reply" at 24h; a later reply still lands).
const REPLY_WINDOW_MS = 48 * 60 * 60 * 1000;
const NO_REPLY_AFTER_MS = 24 * 60 * 60 * 1000;

type CheckinUser = {
   id: string;
   username: string | null;
   display_name: string | null;
   facebook_name: string | null;
   preferred_locale: string | null;
   is_test: boolean | null;
   messenger_psid: string | null;
   messenger_verified_at: string | null;
   whatsapp_contact_id: string | null;
   notif_whatsapp: boolean | null;
};
const USER_COLUMNS =
   'id, username, display_name, facebook_name, preferred_locale, is_test, messenger_psid, messenger_verified_at, whatsapp_contact_id, notif_whatsapp';

type CheckinRow = {
   id: number;
   user_id: string;
   amount: number | null;
   exchange: string | null;
   channel: string | null;
   lang: string | null;
   sent_at: string;
};

export type ResolveMessengerContact = (
   svc: Svc,
   userId: string,
   storedId: string | null
) => Promise<{ id: string; contact: SendPulseContact } | null>;
/** Facebook's Page-scoped id for a SendPulse Messenger contact, from our message log (null = never logged). */
export type MetaPsidForContact = (svc: Svc, contactId: string) => Promise<string | null>;

// Approved Page utility template (created 2026-11-30, approved at once):
// "Hi {{1}}, your Moodeng cash-out of {{2}} to {{3}} was sent. Did it arrive? Reply 1 if it arrived, 2 if not
// yet, or 3 if you had a problem, and we will help you."
export const CASHOUT_CHECK_TEMPLATE = 'moodeng_cashout_check';

const readMode = async (svc: Svc): Promise<Mode> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'cashout_checkin').maybeSingle();
   const v = String(data?.value ?? 'off')
      .trim()
      .toLowerCase();
   return v === 'on' || v === 'test' ? v : 'off';
};

/** Follow-ups (pesos question, next-day message) for this person? Switch cashout_followups off | test | on. */
const followupsFor = async (svc: Svc, isTest: boolean | null | undefined) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'cashout_followups').maybeSingle();
   const v = String(data?.value ?? 'off')
      .trim()
      .toLowerCase();
   return v === 'on' || (v === 'test' && Boolean(isTest));
};
// The pesos question waits 24h for an answer; the next-day message 48h.
const PESOS_WINDOW_MS = 24 * 60 * 60 * 1000;
const EXTRAS_WINDOW_MS = 48 * 60 * 60 * 1000;

const teamChat = async (svc: Svc) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'cashout_alert_chat_id').maybeSingle();
   return String(data?.value ?? '').trim() || DEFAULT_CASHOUT_ALERT_CHAT_ID;
};

// "(test)" on test accounts, so a test check-in never reads like a real borrower in the team chat.
const whoLabel = (u: { username?: string | null; display_name?: string | null; id: string; is_test?: boolean | null }) => {
   const name = u.display_name?.trim();
   const handle = u.username?.trim() ? `@${u.username.trim()}` : null;
   const who = [name, handle].filter(Boolean).join(' · ') || u.id.slice(0, 8);
   return u.is_test ? `${who} (test)` : who;
};

const postTeam = async (svc: Svc, userId: string, text: string) => {
   try {
      const chat = await teamChat(svc);
      // 🚨 = they need help: closed when one of the team writes to them (closePosts.ts).
      if (text.startsWith('🚨')) await sendAsking(svc, { kind: 'cashout_help', ref: userId, user: userId }, chat, text, { aboutUserIds: [userId] });
      else await sendTelegramMessage(chat, text, { aboutUserIds: [userId] });
   } catch (err) {
      console.error('[cashout-checkin] team post failed', err instanceof Error ? err.message : err);
   }
};

const channelName = (c: string | null) => (c === 'whatsapp' ? 'WhatsApp' : c === 'messenger' ? 'Messenger' : (c ?? '—'));

/**
 * Their first message after a check-in: stamp the time, answer and text (only once: the update is guarded
 * on replied_at is null) and tell the team. Returns the answer, or null when nothing was open / already done.
 */
const recordReply = async (svc: Svc, row: CheckinRow, reply: { atIso: string; channel: 'messenger' | 'whatsapp'; text: string | null }) => {
   const answer = parseCheckinReply(reply.text);
   const minutes = minutesBetween(row.sent_at, reply.atIso);
   const { data: updated } = await svc
      .from('cashout_checkins')
      .update({
         replied_at: reply.atIso,
         reply_channel: reply.channel,
         response_minutes: minutes,
         answer,
         reply_text: reply.text?.slice(0, 1000) ?? null
      })
      .eq('id', row.id)
      .is('replied_at', null)
      .select('id');
   if (!updated?.length) return null;
   const { data: u } = await svc.from('users').select('id, username, display_name, is_test').eq('id', row.user_id).maybeSingle();
   await postTeam(
      svc,
      row.user_id,
      checkinReplyTeamLine({
         who: whoLabel(u ?? { id: row.user_id }),
         answer,
         minutes,
         channel: channelName(reply.channel),
         amount: Number(row.amount ?? 0),
         exchange: row.exchange,
         text: reply.text
      })
   );
   return answer as CheckinAnswer;
};

// Someone who signed up twice has two accounts on one Messenger line, and sendpulse-events credits their
// message to the newest one, which may not be the account that cashed out (seen in the live test
// 2026-11-30). So look at every account on that Messenger contact.
const contactUserIds = async (svc: Svc, userId: string, contactId: string | null) => {
   if (!contactId) return [userId];
   const { data: same } = await svc.from('users').select('id').eq('messenger_psid', contactId).limit(10);
   return [...new Set([userId, ...((same ?? []) as Array<{ id: string }>).map((u) => u.id)])];
};

const openCheckinFor = async (svc: Svc, userId: string, contactId: string | null = null): Promise<CheckinRow | null> => {
   const userIds = await contactUserIds(svc, userId, contactId);
   const { data } = await svc
      .from('cashout_checkins')
      .select('id, user_id, amount, exchange, channel, lang, sent_at')
      .in('user_id', userIds)
      .eq('status', 'sent')
      .is('replied_at', null)
      .gte('sent_at', new Date(Date.now() - REPLY_WINDOW_MS).toISOString())
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   return (data as CheckinRow | null) ?? null;
};

type FollowupRow = CheckinRow & { pesos_asked_at: string | null; extras_sent_at: string | null };
const FOLLOWUP_COLUMNS = 'id, user_id, amount, exchange, channel, lang, sent_at, pesos_asked_at, extras_sent_at';

/** An open pesos question (asked, no answer, < 24h) or next-day message (sent, no answer, < 48h). */
const openFollowupFor = async (svc: Svc, userIds: string[], stage: 'pesos' | 'extras'): Promise<FollowupRow | null> => {
   const at = stage === 'pesos' ? 'pesos_asked_at' : 'extras_sent_at';
   const { data } = await svc
      .from('cashout_checkins')
      .select(FOLLOWUP_COLUMNS)
      .in('user_id', userIds)
      .is(stage === 'pesos' ? 'pesos_replied_at' : 'extras_replied_at', null)
      .gte(at, new Date(Date.now() - (stage === 'pesos' ? PESOS_WINDOW_MS : EXTRAS_WINDOW_MS)).toISOString())
      .order(at, { ascending: false })
      .limit(1)
      .maybeSingle();
   return (data as FollowupRow | null) ?? null;
};

const langOf = (row: { lang: string | null }): CheckinLang => (row.lang === 'fil' ? 'fil' : 'en');

/** Their first message after the pesos question (once). Returns the answer, or null when already recorded. */
const recordPesosReply = async (
   svc: Svc,
   row: FollowupRow,
   reply: { atIso: string; channel: 'messenger' | 'whatsapp'; text: string | null }
) => {
   const answer = parseCheckinReply(reply.text);
   const minutes = minutesBetween(row.pesos_asked_at!, reply.atIso);
   const { data: updated } = await svc
      .from('cashout_checkins')
      .update({
         pesos_replied_at: reply.atIso,
         pesos_minutes: minutes,
         pesos_answer: answer,
         pesos_text: reply.text?.slice(0, 1000) ?? null
      })
      .eq('id', row.id)
      .is('pesos_replied_at', null)
      .select('id');
   if (!updated?.length) return null;
   const { data: u } = await svc.from('users').select('id, username, display_name, is_test').eq('id', row.user_id).maybeSingle();
   await postTeam(
      svc,
      row.user_id,
      pesosReplyTeamLine({
         who: whoLabel(u ?? { id: row.user_id }),
         answer,
         minutes,
         channel: channelName(reply.channel),
         text: reply.text
      })
   );
   return answer as CheckinAnswer;
};

/** Their first message after the next-day message (once). */
const recordExtrasReply = async (svc: Svc, row: FollowupRow, reply: { atIso: string; text: string | null }) => {
   const answer = parseExtrasReply(reply.text);
   const minutes = minutesBetween(row.extras_sent_at!, reply.atIso);
   const { data: updated } = await svc
      .from('cashout_checkins')
      .update({
         extras_replied_at: reply.atIso,
         extras_minutes: minutes,
         extras_answer: answer,
         extras_text: reply.text?.slice(0, 1000) ?? null
      })
      .eq('id', row.id)
      .is('extras_replied_at', null)
      .select('id');
   if (!updated?.length) return null;
   const { data: u } = await svc.from('users').select('id, username, display_name, is_test').eq('id', row.user_id).maybeSingle();
   await postTeam(svc, row.user_id, extrasReplyTeamLine({ who: whoLabel(u ?? { id: row.user_id }), answer, minutes, text: reply.text }));
   return answer;
};

/** After "yes, it arrived" on a GCrypto cash-out (follow-ups on): the pesos question replaces the plain thanks. */
const wantsPesosQuestion = async (svc: Svc, row: CheckinRow, answer: CheckinAnswer) => {
   if (answer !== 'yes' || !asksPesos(row.exchange)) return false;
   const { data: u } = await svc.from('users').select('is_test').eq('id', row.user_id).maybeSingle();
   return followupsFor(svc, u?.is_test);
};

const markPesosAsked = (svc: Svc, rowId: number) =>
   svc.from('cashout_checkins').update({ pesos_asked_at: new Date().toISOString() }).eq('id', rowId).is('pesos_asked_at', null);

/**
 * sendpulse-events: a Messenger message from a known borrower. If a check-in is waiting for them, this is
 * their reply. A clear answer (1/2/3, yes / not yet / trouble) gets our thanks and is consumed (true);
 * anything else is recorded as a reply but goes on to the normal handlers / support ticket (false).
 * Never throws.
 */
export const handleCashoutCheckinMessenger = async (
   svc: Svc,
   userId: string,
   contactId: string,
   text: string | null,
   atIso: string | null
): Promise<boolean> => {
   try {
      const when = (from: string) =>
         atIso && !Number.isNaN(Date.parse(atIso)) && Date.parse(atIso) >= Date.parse(from) ? atIso : new Date().toISOString();
      const row = await openCheckinFor(svc, userId, contactId);
      if (row) {
         const answer = await recordReply(svc, row, { atIso: when(row.sent_at), channel: 'messenger', text });
         if (!answer || answer === 'other') return false;
         const lang = langOf(row);
         if (await wantsPesosQuestion(svc, row, answer)) {
            const sent = await sendMessengerMessage(contactId, { text: pesosQuestionText(lang), quickReplies: PESOS_QUICK_REPLIES[lang], answers: true });
            if (sent.ok) await markPesosAsked(svc, row.id);
            else console.error('[cashout-checkin] messenger pesos question failed', sent.reason);
            return true;
         }
         const thanks = checkinThanksText(answer, lang);
         if (thanks) {
            const sent = await sendMessengerMessage(contactId, { text: thanks, answers: true });
            if (!sent.ok) console.error('[cashout-checkin] messenger thanks failed', sent.reason);
         }
         return true;
      }
      // Follow-ups: the pesos question, then the next-day message. A clear answer is ours; anything else is
      // recorded (it's still a reply) and goes on to the normal handlers / support.
      const userIds = await contactUserIds(svc, userId, contactId);
      const pesos = await openFollowupFor(svc, userIds, 'pesos');
      if (pesos) {
         const answer = await recordPesosReply(svc, pesos, { atIso: when(pesos.pesos_asked_at!), channel: 'messenger', text });
         const reply = answer ? pesosReplyText(answer, langOf(pesos)) : null;
         if (!reply) return false;
         const sent = await sendMessengerMessage(contactId, { text: reply, answers: true });
         if (!sent.ok) console.error('[cashout-checkin] messenger pesos reply failed', sent.reason);
         return true;
      }
      const extras = await openFollowupFor(svc, userIds, 'extras');
      if (extras) {
         const answer = await recordExtrasReply(svc, extras, { atIso: when(extras.extras_sent_at!), text });
         const reply = answer ? extrasReplyText(answer, langOf(extras)) : null;
         if (!reply) return false;
         const sent = await sendMessengerMessage(contactId, { text: reply, answers: true });
         if (!sent.ok) console.error('[cashout-checkin] messenger extras reply failed', sent.reason);
         return true;
      }
      return false;
   } catch (err) {
      console.error('[cashout-checkin] messenger reply failed', err instanceof Error ? err.message : err);
      return false;
   }
};

type Plan = {
   withdrawalId: string;
   userId: string;
   who: string;
   cashoutAt: string;
   amount: number;
   exchange: string | null;
   channel: 'messenger' | 'whatsapp' | null;
   note: string;
};

/** The cron's job: send due check-ins, read WhatsApp replies, close 24h-silent ones. */
export const runCashoutCheckins = async (
   svc: Svc,
   resolveContact: ResolveMessengerContact,
   metaPsid: MetaPsidForContact,
   opts: { dry?: boolean; sinceHours?: number } = {}
) => {
   const dry = Boolean(opts.dry);
   const mode = await readMode(svc);
   if (!dry && mode === 'off') return { ok: false, reason: 'switched_off' };
   const quietNow = !isCheckinSendHour();

   // 1. Who's due.
   const maxHours = dry && opts.sinceHours ? Math.min(Math.max(Number(opts.sinceHours), 1), 24 * 14) : 14;
   const { data: cands, error } = await svc.rpc('cashout_checkin_candidates', {
      p_min_age: '60 minutes',
      p_max_age: `${maxHours} hours`
   });
   if (error) return { ok: false, reason: error.message };
   const candidates = (cands ?? []) as Array<{
      withdrawal_id: string;
      user_id: string;
      cashout_at: string;
      amount: number;
      exchange: string | null;
      is_test: boolean;
   }>;
   const ids = [...new Set(candidates.map((c) => c.user_id))];
   const { data: userRows } = ids.length ? await svc.from('users').select(USER_COLUMNS).in('id', ids) : { data: [] };
   const users = new Map(((userRows ?? []) as CheckinUser[]).map((u) => [u.id, u]));

   const plans: Plan[] = [];
   let sent = 0;
   for (const c of candidates) {
      const u = users.get(c.user_id);
      if (!u) continue;
      const base = {
         withdrawalId: c.withdrawal_id,
         userId: u.id,
         who: whoLabel(u),
         cashoutAt: formatBangkok(new Date(c.cashout_at)),
         amount: Number(c.amount),
         exchange: c.exchange
      };
      if (mode === 'test' && !u.is_test) {
         plans.push({ ...base, channel: null, note: 'skipped: test mode (not a test account)' });
         continue;
      }
      if (!dry && quietNow) {
         plans.push({ ...base, channel: null, note: 'waiting: quiet hours (sends 08:00–21:59 Manila)' });
         continue;
      }

      // Messenger inside 24h? Dry run only reads (no contact healing).
      let messengerContact: { id: string; contact: SendPulseContact } | null = null;
      if (u.messenger_verified_at) {
         if (dry) {
            const contact = u.messenger_psid ? await getMessengerContact(u.messenger_psid) : null;
            messengerContact = contact && u.messenger_psid ? { id: u.messenger_psid, contact } : null;
         } else messengerContact = await resolveContact(svc, u.id, u.messenger_psid);
      }
      const messengerOpen = Boolean(messengerContact && isInsideMessagingWindow(messengerContact.contact));
      const whatsappOk = Boolean(u.whatsapp_contact_id && u.notif_whatsapp !== false);
      // Outside 24h: the Page template needs their Page-scoped id (read-only lookup in our log).
      const loggedPsid = !messengerOpen && messengerContact ? await metaPsid(svc, messengerContact.id) : null;
      const byName = !messengerOpen && !loggedPsid && !whatsappOk && Boolean(u.messenger_verified_at && u.facebook_name?.trim());
      const channel: Plan['channel'] = messengerOpen || loggedPsid || byName ? 'messenger' : whatsappOk ? 'whatsapp' : null;
      const reachNote = messengerOpen
         ? 'Messenger (inside 24h)'
         : loggedPsid
           ? 'Messenger template (outside 24h)'
           : whatsappOk
             ? `WhatsApp template${u.messenger_verified_at ? ' (Messenger outside 24h, no Page id)' : ''}`
             : byName
               ? 'Messenger template (Page id by Facebook name)'
               : `unreachable (${u.messenger_verified_at ? 'Messenger: no Page id' : 'no Messenger'}, ${u.whatsapp_contact_id ? 'WhatsApp off' : 'no WhatsApp'})`;

      if (dry) {
         plans.push({
            ...base,
            channel,
            note: `${mode === 'off' ? 'would (switch off): ' : mode === 'test' ? 'would (test): ' : 'would: '}${reachNote}${quietNow ? ' · quiet hours now' : ''}`
         });
         continue;
      }

      // Claim (unique withdrawal_id: two runs never both send).
      const lang = checkinLang(u.preferred_locale);
      const { data: claimed } = await svc
         .from('cashout_checkins')
         .upsert(
            {
               withdrawal_id: c.withdrawal_id,
               user_id: u.id,
               cashout_at: c.cashout_at,
               amount: c.amount,
               exchange: c.exchange,
               lang,
               status: 'sending'
            },
            { onConflict: 'withdrawal_id', ignoreDuplicates: true }
         )
         .select('id');
      const rowId = (claimed as Array<{ id: number }> | null)?.[0]?.id;
      if (!rowId) continue;

      const name = checkinFirstName(u);
      let usedChannel: Plan['channel'] = null;
      const details: string[] = [];
      if (messengerOpen && messengerContact) {
         const r = await sendMessengerMessage(messengerContact.id, {
            text: checkinMessengerText(name, Number(c.amount), c.exchange, lang),
            quickReplies: CHECKIN_QUICK_REPLIES[lang],
            answers: true
         });
         if (r.ok) usedChannel = 'messenger';
         else details.push(`messenger: ${r.reason}`);
      }
      const amt = Number(c.amount);
      const templateParams = [name, `${Number.isInteger(amt) ? amt : amt.toFixed(2)} USDC`, checkinPlace(c.exchange, 'en')];
      if (!usedChannel && loggedPsid) {
         const r = await sendUtilityTemplate(svc, loggedPsid, { name: CASHOUT_CHECK_TEMPLATE, params: templateParams, answers: true });
         if (r.ok) {
            usedChannel = 'messenger';
            details.push('messenger template');
         } else details.push(`messenger template: ${r.reason}`);
      }
      if (!usedChannel && whatsappOk) {
         const r = await sendWhatsAppTemplateTo(
            { contactId: u.whatsapp_contact_id! },
            {
               name: FOLLOW_UP_TEMPLATE.name,
               language: FOLLOW_UP_TEMPLATE.language,
               params: [cleanTemplateParam(name), cleanTemplateParam(checkinWhatsAppLine(Number(c.amount), c.exchange, lang))]
            }
         );
         if (r.ok) usedChannel = 'whatsapp';
         else details.push(`whatsapp: ${r.reason}`);
      }
      if (!usedChannel && u.messenger_verified_at && u.facebook_name?.trim() && !loggedPsid) {
         const psid = await findPsidByName(svc, u.facebook_name);
         if (psid) {
            const r = await sendUtilityTemplate(svc, psid, { name: CASHOUT_CHECK_TEMPLATE, params: templateParams, answers: true });
            if (r.ok) {
               usedChannel = 'messenger';
               details.push('messenger template (by name)');
            } else details.push(`messenger template: ${r.reason}`);
         }
      }
      const status = usedChannel ? 'sent' : details.length ? 'failed' : 'unreachable';
      await svc
         .from('cashout_checkins')
         .update({
            status,
            channel: usedChannel,
            sent_at: usedChannel ? new Date().toISOString() : null,
            detail: (details.join(' · ') || (usedChannel ? '' : reachNote)).slice(0, 500) || null
         })
         .eq('id', rowId);
      if (usedChannel) sent++;
      plans.push({
         ...base,
         channel: usedChannel,
         note: status === 'sent' ? `sent on ${channelName(usedChannel)}` : `${status}: ${details.join(' · ') || reachNote}`
      });
   }

   // 2. WhatsApp replies (read the chat: SendPulse doesn't push them to us).
   const { data: openRows } = await svc
      .from('cashout_checkins')
      .select('id, user_id, amount, exchange, channel, lang, sent_at, no_reply_at')
      .eq('status', 'sent')
      .is('replied_at', null)
      .gte('sent_at', new Date(Date.now() - REPLY_WINDOW_MS).toISOString());
   const open = (openRows ?? []) as Array<CheckinRow & { no_reply_at: string | null }>;
   const replies: string[] = [];
   // Every open check-in, whichever channel asked: someone asked on Messenger may answer on WhatsApp.
   const waUserIds = [...new Set(open.map((r) => r.user_id))];
   const { data: waUsers } = waUserIds.length
      ? await svc.from('users').select('id, whatsapp_contact_id').in('id', waUserIds)
      : { data: [] };
   const waContact = new Map(
      ((waUsers ?? []) as Array<{ id: string; whatsapp_contact_id: string | null }>).map((u) => [u.id, u.whatsapp_contact_id])
   );
   for (const row of open) {
      const contactId = waContact.get(row.user_id);
      if (!contactId) continue;
      const msgs = await listWhatsAppMessages(contactId, 20);
      if (!msgs.ok) continue;
      const first = msgs.data.find((m) => m.direction === 1 && m.createdAt && Date.parse(m.createdAt) > Date.parse(row.sent_at));
      if (!first?.createdAt) continue;
      if (dry) {
         replies.push(`${row.user_id.slice(0, 8)}: would record WhatsApp reply`);
         continue;
      }
      const answer = await recordReply(svc, row, { atIso: new Date(first.createdAt).toISOString(), channel: 'whatsapp', text: first.text });
      if (answer && answer !== 'other') {
         if (await wantsPesosQuestion(svc, row, answer)) {
            const r = await replyWhatsAppText(contactId, pesosQuestionText(langOf(row)));
            if (r.ok) await markPesosAsked(svc, row.id);
         } else {
            const thanks = checkinThanksText(answer, langOf(row));
            if (thanks) await replyWhatsAppText(contactId, thanks);
         }
      }
      if (answer) replies.push(`${row.user_id.slice(0, 8)}: ${answer}`);
   }

   // 3. 24h and still nothing: tell the team once.
   const silent = open.filter((r) => !r.no_reply_at && Date.now() - Date.parse(r.sent_at) > NO_REPLY_AFTER_MS);
   let closed = 0;
   for (const row of silent) {
      if (dry) continue;
      const { data: marked } = await svc
         .from('cashout_checkins')
         .update({ no_reply_at: new Date().toISOString() })
         .eq('id', row.id)
         .is('no_reply_at', null)
         .is('replied_at', null)
         .select('id');
      if (!marked?.length) continue;
      closed++;
      const { data: u } = await svc.from('users').select('id, username, display_name, is_test').eq('id', row.user_id).maybeSingle();
      await postTeam(
         svc,
         row.user_id,
         checkinNoReplyTeamLine({
            who: whoLabel(u ?? { id: row.user_id }),
            channel: channelName(row.channel),
            amount: Number(row.amount ?? 0),
            exchange: row.exchange
         })
      );
   }

   // 4. Follow-ups: WhatsApp answers to the pesos question, then the next-day message.
   const followups = await runFollowups(svc, resolveContact, { dry, quietNow, replies });

   return { ok: true, dry, mode, quietNow, due: plans.length, sent, plans, replies, noReply: dry ? silent.length : closed, followups };
};

/** WhatsApp answers to an open pesos question (read from the chat), then send due next-day messages. */
const runFollowups = async (
   svc: Svc,
   resolveContact: ResolveMessengerContact,
   ctx: { dry: boolean; quietNow: boolean; replies: string[] }
) => {
   const { data: pesosRows } = await svc
      .from('cashout_checkins')
      .select(FOLLOWUP_COLUMNS)
      .is('pesos_replied_at', null)
      .gte('pesos_asked_at', new Date(Date.now() - PESOS_WINDOW_MS).toISOString());
   for (const row of (pesosRows ?? []) as FollowupRow[]) {
      const { data: u } = await svc.from('users').select('whatsapp_contact_id').eq('id', row.user_id).maybeSingle();
      const contactId = u?.whatsapp_contact_id as string | null;
      if (!contactId) continue;
      const msgs = await listWhatsAppMessages(contactId, 20);
      if (!msgs.ok) continue;
      const first = msgs.data.find((m) => m.direction === 1 && m.createdAt && Date.parse(m.createdAt) > Date.parse(row.pesos_asked_at!));
      if (!first?.createdAt) continue;
      if (ctx.dry) {
         ctx.replies.push(`${row.user_id.slice(0, 8)}: would record WhatsApp pesos reply`);
         continue;
      }
      const answer = await recordPesosReply(svc, row, {
         atIso: new Date(first.createdAt).toISOString(),
         channel: 'whatsapp',
         text: first.text
      });
      const reply = answer ? pesosReplyText(answer, langOf(row)) : null;
      if (reply) await replyWhatsAppText(contactId, reply);
      if (answer) ctx.replies.push(`${row.user_id.slice(0, 8)}: pesos ${answer}`);
   }

   // Next-day message: Messenger free text, only inside Meta's 24h window (no template for this).
   const { data: dueRows, error } = await svc.rpc('cashout_checkin_extras_due');
   if (error) return { extras: [`error: ${error.message}`] };
   const notes: string[] = [];
   for (const d of (dueRows ?? []) as Array<{ id: number; user_id: string; lang: string | null; is_test: boolean; games_on: boolean }>) {
      const tag = d.user_id.slice(0, 8);
      if (!(await followupsFor(svc, d.is_test))) {
         notes.push(`${tag}: skipped (follow-ups ${d.is_test ? 'off' : 'off/test'})`);
         continue;
      }
      if (ctx.quietNow && !ctx.dry) {
         notes.push(`${tag}: waiting (quiet hours)`);
         continue;
      }
      const { data: u } = await svc.from('users').select(USER_COLUMNS).eq('id', d.user_id).maybeSingle();
      const user = u as CheckinUser | null;
      let contact: { id: string; contact: SendPulseContact } | null = null;
      if (user?.messenger_verified_at) {
         if (ctx.dry) {
            const c = user.messenger_psid ? await getMessengerContact(user.messenger_psid) : null;
            contact = c && user.messenger_psid ? { id: user.messenger_psid, contact: c } : null;
         } else contact = await resolveContact(svc, user.id, user.messenger_psid);
      }
      const open = Boolean(contact && isInsideMessagingWindow(contact.contact));
      const skip = !d.games_on ? 'games off for them' : !open ? 'Messenger outside 24h' : null;
      if (ctx.dry) {
         notes.push(`${tag}: ${skip ? `would skip (${skip})` : 'would send next-day message'}`);
         continue;
      }
      // Claim (two runs never both send).
      const { data: claimed } = await svc
         .from('cashout_checkins')
         .update({ extras_status: skip ? 'skipped' : 'sending', extras_detail: skip })
         .eq('id', d.id)
         .is('extras_status', null)
         .select('id');
      if (!claimed?.length || skip || !contact || !user) {
         if (skip) notes.push(`${tag}: skipped (${skip})`);
         continue;
      }
      const lang: CheckinLang = d.lang === 'fil' ? 'fil' : 'en';
      const r = await sendMessengerMessage(contact.id, {
         text: extrasText(checkinFirstName(user), lang),
         quickReplies: EXTRAS_QUICK_REPLIES[lang],
         label: 'cashout_next_day'
      });
      await svc
         .from('cashout_checkins')
         .update(
            r.ok
               ? { extras_status: 'sent', extras_sent_at: new Date().toISOString(), extras_detail: null }
               : { extras_status: 'failed', extras_detail: String(r.reason ?? 'failed').slice(0, 300) }
         )
         .eq('id', d.id);
      notes.push(`${tag}: ${r.ok ? 'sent next-day message' : `failed: ${r.reason}`}`);
   }
   return { extras: notes };
};

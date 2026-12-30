// Outbound Facebook Messenger via SendPulse — the same bot that runs the one-tap "Confirm Facebook"
// flow (docs/HANDOFF_BORROWER_VERIFICATION.md §6). users.messenger_psid holds the SendPulse contact
// id captured at verification, so we can message a borrower back without Meta App Review.
//
// THE RULE THAT SHAPES EVERYTHING HERE: Messenger only allows free-form messages within 24 hours of
// the person's last interaction with the Page. Meta retired the "event reminder" message tags on
// 2026-04-27 (CONFIRMED_EVENT_UPDATE etc. now fail with error 100), and their replacement — Utility
// Templates — needs Meta's own approval. So we check the contact's last_activity_at first and only
// send inside the window (with a margin). Outside it we skip quietly; push + Telegram still go out.
//
// Credentials (SendPulse → Account settings → API), either:
//   SENDPULSE_API_KEY                        — a static "sp_apikey_…" key, sent as the Bearer token; or
//   SENDPULSE_API_ID + SENDPULSE_API_SECRET  — OAuth client credentials, exchanged for an hour-long token.
// Unset → every call is a no-op returning { ok: false, reason: 'not_configured' }. Never throws.
//
// MESSENGER WITHOUT SENDPULSE (switch telegram_bot_settings.messenger_no_sendpulse: off | test | on, off by
// default; _shared/messengerOwnOnly.ts). With it on, the Messenger helpers in this file do not call SendPulse:
// sendMessengerMessage and getMessengerContact answer from our own tables and send through our own Meta app,
// and the chat-log helpers answer from Meta's echoes or return "nothing". WhatsApp and TikTok below are not
// touched by the switch: they stay on SendPulse.

import { alertSendPulseTariff } from './billingAlerts.ts';
import { isMetaPsid } from './metaInbound.ts';
import type { SameFlags } from './sameMessage.ts';

const API = 'https://api.sendpulse.com';
// Stay clear of the 24h edge so a slow send never lands just outside it.
const WINDOW_MS = 23 * 60 * 60 * 1000;

/** skipped: they have this very message already and said nothing since (sameMessage.ts). Nothing went out, and nothing should go another way. */
export type SendPulseResult = { ok: true; skipped?: 'said_already' } | { ok: false; reason: string };

let cachedToken: { value: string; expiresAt: number } | null = null;

export const isSendPulseConfigured = () =>
   Boolean(
      Deno.env.get('SENDPULSE_API_KEY')?.trim() ||
      (Deno.env.get('SENDPULSE_API_ID')?.trim() && Deno.env.get('SENDPULSE_API_SECRET')?.trim())
   );

const getToken = async (): Promise<string | null> => {
   const staticKey = Deno.env.get('SENDPULSE_API_KEY')?.trim();
   if (staticKey) return staticKey;
   if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
   const clientId = Deno.env.get('SENDPULSE_API_ID')?.trim();
   const clientSecret = Deno.env.get('SENDPULSE_API_SECRET')?.trim();
   if (!clientId || !clientSecret) return null;

   const res = await fetch(`${API}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret })
   });
   const body = await res.json().catch(() => null);
   if (!res.ok || !body?.access_token) {
      console.error('[sendpulse] token request failed', res.status);
      return null;
   }
   cachedToken = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in ?? 3600) * 1000 };
   return cachedToken.value;
};

/** SendPulse account balance in USD (the money plan renewals are paid from), or null. Never throws. */
export const getSendPulseBalance = async (): Promise<number | null> => {
   if (!isSendPulseConfigured()) return null;
   try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${API}/user/balance/detail`, {
         signal: AbortSignal.timeout(5000),
         headers: { Authorization: `Bearer ${token}` }
      });
      const body = await res.json().catch(() => null);
      const main = Number(body?.balance?.main ?? body?.balance);
      if (!res.ok || Number.isNaN(main)) {
         console.error('[sendpulse] balance failed', res.status, JSON.stringify(body)?.slice(0, 200));
         return null;
      }
      return main;
   } catch (err) {
      console.error('[sendpulse] balance threw', err instanceof Error ? err.message : err);
      return null;
   }
};

export type SendPulsePlan = { contacts: number | null; maxContacts: number | null; over: boolean; expired: boolean; endsAt: string | null };

/** The chatbot plan: how many contacts it holds, how many we have, and the day it ends. Null when unread. Never throws. */
export const getSendPulsePlan = async (): Promise<SendPulsePlan | null> => {
   if (!isSendPulseConfigured()) return null;
   try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${API}/chatbots/account`, { signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      const plan = body?.data?.tariff;
      if (!res.ok || !plan) {
         console.error('[sendpulse] plan failed', res.status, JSON.stringify(body)?.slice(0, 200));
         return null;
      }
      const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      return {
         contacts: number(body.data.statistics?.contacts),
         maxContacts: number(plan.max_contacts),
         over: plan.is_exceeded === true,
         expired: plan.is_expired === true,
         endsAt: typeof plan.expired_at === 'string' ? plan.expired_at : null
      };
   } catch (err) {
      console.error('[sendpulse] plan threw', err instanceof Error ? err.message : err);
      return null;
   }
};

/** Every failed SendPulse call goes through here: a lapsed plan (error 3005) alerts the team. */
const noteFailure = (source: string, body: unknown) => alertSendPulseTariff(source, body, getSendPulseBalance);

export type SendPulseContact = {
   id: string;
   status?: number; // 1 active, 2 unsubscribed, 3 disabled
   last_activity_at?: string | null;
   unsubscribed_at?: string | null;
   // id: Facebook's own id for the person (PSID).
   channel_data?: { id?: string; name?: string; first_name?: string; last_name?: string | null };
};

// Messenger with no SendPulse (switch messenger_no_sendpulse, _shared/messengerOwnOnly.ts), loaded only when a
// Messenger helper runs. A failure to load is "not this way": the SendPulse path goes on.
const ownOnly = async () => {
   try {
      return await import('./messengerOwnOnly.ts');
   } catch (err) {
      console.error('[sendpulse] own-only failed to load', err instanceof Error ? err.message : err);
      return null;
   }
};
// True when the switch is 'on' for everyone: a helper with no single person to ask about must not call SendPulse.
const messengerOffSendPulse = async () => Boolean(await (await ownOnly())?.sendPulseGone());

/**
 * One Messenger contact. With the switch messenger_no_sendpulse covering this person it is built from our own
 * record (same shape: status, last_activity_at, the Facebook name, channel_data.id = their Facebook id) and
 * SendPulse is not asked. Otherwise SendPulse's contact, as before.
 */
export const getMessengerContact = async (contactId: string): Promise<SendPulseContact | null> => {
   const own = await (await ownOnly())?.ownOnlyContact(contactId);
   if (own !== undefined) return own as SendPulseContact | null;
   return getSendPulseMessengerContact(contactId);
};

/** The contact as SendPulse itself holds it, whatever the switch says. Only for copying things out of SendPulse. */
export const getSendPulseMessengerContact = async (contactId: string): Promise<SendPulseContact | null> => {
   try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${API}/messenger/contacts/get?id=${encodeURIComponent(contactId)}`, {
         headers: { Authorization: `Bearer ${token}` }
      });
      const body = await res.json().catch(() => null);
      return res.ok && body?.data ? (body.data as SendPulseContact) : null;
   } catch (err) {
      console.error('[sendpulse] contacts/get failed', err instanceof Error ? err.message : err);
      return null;
   }
};

/**
 * Turn the SendPulse bot off (or back on) for one Messenger contact. A disabled contact (status 3)
 * gets nothing: no SendPulse flows (menu, welcome) and none of our sends (sendMessengerMessage skips
 * status 2/3). Their messages still arrive in the inbox. Used by /ghost and /unghost.
 */
export const setMessengerContactEnabled = async (contactId: string, enabled: boolean): Promise<SendPulseResult> => {
   // Off SendPulse: /ghost is users.ghosted_at alone, which every send from our own app already checks.
   if (await (await ownOnly())?.ownOnlyCovers(contactId)) return { ok: true };
   try {
      const token = await getToken();
      if (!token) return { ok: false, reason: 'auth_failed' };
      const res = await fetch(`${API}/messenger/contacts/${enabled ? 'enable' : 'disable'}`, {
         method: 'POST',
         headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({ contact_id: contactId })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.success === false) {
         console.error('[sendpulse] contacts enable/disable failed', res.status, JSON.stringify(body)?.slice(0, 200));
         return { ok: false, reason: `http_${res.status}` };
      }
      return { ok: true };
   } catch (err) {
      console.error('[sendpulse] contacts enable/disable threw', err instanceof Error ? err.message : err);
      return { ok: false, reason: 'send_failed' };
   }
};

// One message in a contact's chat log. direction 1 = from the person, 2 = from us (bot or operator).
export type SendPulseChatMessage = { id?: string; direction?: number; created_at?: string };

const CHAT_PAGE_SIZE = 100;
const MAX_CHAT_PAGES = 20;

// The contact's whole chat log, oldest first. null when SendPulse can't be reached (vs [] for no messages).
export const getMessengerChatMessages = async (contactId: string): Promise<SendPulseChatMessage[] | null> => {
   if (await messengerOffSendPulse()) return null;
   try {
      const token = await getToken();
      if (!token) return null;
      const all: SendPulseChatMessage[] = [];
      for (let page = 0; page < MAX_CHAT_PAGES; page++) {
         const url =
            `${API}/messenger/chats/messages?contact_id=${encodeURIComponent(contactId)}` +
            `&order=asc&size=${CHAT_PAGE_SIZE}&skip=${page * CHAT_PAGE_SIZE}`;
         const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
         const body = await res.json().catch(() => null);
         if (!res.ok) {
            console.error('[sendpulse] chats/messages failed', res.status, JSON.stringify(body)?.slice(0, 300));
            return null;
         }
         const data = body?.data;
         const batch = (Array.isArray(data) ? data : data ? [data] : []) as SendPulseChatMessage[];
         all.push(...batch);
         if (batch.length < CHAT_PAGE_SIZE) break;
      }
      return all;
   } catch (err) {
      console.error('[sendpulse] chats/messages threw', err instanceof Error ? err.message : err);
      return null;
   }
};

// The bot behind the "Confirm Facebook" flow (Moodeng Credit Page).
export const SENDPULSE_BOT_ID = Deno.env.get('SENDPULSE_BOT_ID')?.trim() || '81acb48b-e32c-4c85-b29f-0efae2ca2716';

// Server copy of buildMessengerVerifyLink (src/config/contactVerification.ts), for links we email. Same
// SendPulse "launch a flow with parameters" format, deliberately unencoded to match SendPulse's parser.
export const MESSENGER_PAGE_ID = Deno.env.get('MESSENGER_PAGE_ID')?.trim() || '1148756028310286';
const CONFIRM_FB_FLOW_ID = Deno.env.get('SENDPULSE_CONFIRM_FB_FLOW_ID')?.trim() || '3598d58c-7ade-4b7c-9f12-7ed39350fe41';
export const MESSENGER_PAGE_URL = `https://www.facebook.com/${MESSENGER_PAGE_ID}`;
// style 'own' (switch messenger_no_sendpulse): no flow id, the ref is the code itself and our own app reads it
// (metaInbound.ts). Our app reads the code out of the old form too, so both keep working.
// `text` writes the code in the message box, so they only tap Send: an iPhone's ref often never reaches us.
export type MessengerLinkStyle = 'sendpulse' | 'own';
export const buildMessengerVerifyLink = (code: string, style: MessengerLinkStyle = 'sendpulse') =>
   `https://m.me/${MESSENGER_PAGE_ID}?ref=${style === 'own' ? code : `${CONFIRM_FB_FLOW_ID}__mdng_code=${code}`}&text=${code}`;
/** Which link to send this person: 'own' when the switch covers them (a test account in 'test'). */
export const messengerLinkStyleFor = async (isTestAccount: boolean): Promise<MessengerLinkStyle> => {
   const mode = (await (await ownOnly())?.currentNoSendPulseMode()) ?? 'off';
   return mode === 'on' || (mode === 'test' && isTestAccount) ? 'own' : 'sendpulse';
};
// The person's chat in SendPulse (team side): read the thread and reply as the Page. Takes the
// SendPulse contact id we keep in users.messenger_psid.
export const messengerChatUrl = (contactId: string) =>
   `https://login.sendpulse.com/chatbots/chats?contact_id=${encodeURIComponent(contactId)}&channel=messenger`;

// The flow stores the borrower's one-time code on their SendPulse contact as the `mdng_code`
// variable. Looking the contact up by that code gives the SendPulse contact id — the only id the
// send API accepts (Facebook's numeric PSID is rejected) — whatever the flow's API request sends us.
export const findMessengerContactIdByCode = async (code: string): Promise<string | null> => {
   if (await messengerOffSendPulse()) return null;
   try {
      const token = await getToken();
      if (!token || !code) return null;
      const url =
         `${API}/messenger/contacts/getByVariable?bot_id=${encodeURIComponent(SENDPULSE_BOT_ID)}` +
         `&variable_name=mdng_code&variable_value=${encodeURIComponent(code)}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      const contacts = (res.ok && Array.isArray(body?.data) ? body.data : []) as Array<{ id?: string }>;
      return contacts.length === 1 && contacts[0].id ? contacts[0].id : null;
   } catch (err) {
      console.error('[sendpulse] getByVariable failed', err instanceof Error ? err.message : err);
      return null;
   }
};

// The Facebook profile name SendPulse holds for this contact — shown to admins next to the KYC name.
export const messengerDisplayName = (contact: SendPulseContact | null) => {
   const data = contact?.channel_data;
   return data?.name || [data?.first_name, data?.last_name].filter(Boolean).join(' ') || null;
};

export const isInsideMessagingWindow = (contact: SendPulseContact | null, now = Date.now()) => {
   if (!contact?.last_activity_at || (contact.status !== undefined && contact.status !== 1)) return false;
   const last = Date.parse(contact.last_activity_at);
   if (Number.isNaN(last)) return false;
   // unsubscribed_at stays set after someone subscribes again. When SendPulse says the contact is
   // active (status 1) and they've written to us since, the old unsubscribe no longer applies;
   // without that confirmation, any unsubscribe still blocks.
   if (contact.unsubscribed_at) {
      const unsubscribed = Date.parse(contact.unsubscribed_at);
      if (contact.status !== 1 || Number.isNaN(unsubscribed) || unsubscribed >= last) return false;
   }
   return now - last < WINDOW_MS;
};

// Last activity more than 25h ago: Meta will refuse anything we send. Only last_activity_at counts here
// (checked 2026-11-22: it matches messenger_contacts.last_seen_at exactly); a missing or unreadable date
// is never "clearly outside", so the send goes ahead and SendPulse decides.
const CLEARLY_CLOSED_MS = 25 * 60 * 60 * 1000;
export const isClearlyOutsideMessagingWindow = (contact: SendPulseContact | null, now = Date.now()) => {
   const last = Date.parse(contact?.last_activity_at ?? '');
   return !Number.isNaN(last) && now - last > CLEARLY_CLOSED_MS;
};

// Meta's HUMAN_AGENT window: 7 days after the person's last message. Stop an hour short so a slow send
// never lands just outside it.
const HUMAN_AGENT_MS = (7 * 24 - 1) * 60 * 60 * 1000;
export const isInsideHumanAgentWindow = (contact: SendPulseContact | null, now = Date.now()) => {
   const last = Date.parse(contact?.last_activity_at ?? '');
   return !Number.isNaN(last) && now - last < HUMAN_AGENT_MS;
};

/**
 * A team message goes out with the HUMAN_AGENT tag only when they last wrote more than 24 hours ago (and under 7 days).
 * The 24h check above also says "closed" for a brand-new sign-up whose old unsubscribe date is still set; tagging that
 * message made Meta refuse it ("Cannot tag messages with HUMAN_AGENT", 2026-12-24). Pure.
 */
export const needsHumanAgentTag = (contact: SendPulseContact | null, now = Date.now()) => {
   const last = Date.parse(contact?.last_activity_at ?? '');
   return !Number.isNaN(last) && now - last >= WINDOW_MS && isInsideHumanAgentWindow(contact, now);
};

// imageUrl: a public JPG/PNG (≤5 MB) shown on top of the card, square so a poster isn't cropped.
// `moreButtons`: up to two more link buttons under the first (Messenger allows three per card).
export type MessengerCard = {
   title: string;
   subtitle?: string;
   imageUrl?: string;
   button: { title: string; url: string };
   moreButtons?: Array<{ title: string; url: string }>;
};

// /contacts/send bodies: a plain text message, or a one-card template carrying a link button.
// Messenger caps card titles and subtitles at 80 chars and button titles at 20.
// quickReplies: Messenger quick replies under the text (≤ 13, ≤ 20 chars). SendPulse doesn't document
// them; Messenger's own shape is passed through, and a tap comes back as a message with the title as text.
// humanAgent: Meta's HUMAN_AGENT tag, which lets a person on the team reply up to 7 days after the
// person last wrote (tested through SendPulse 2026-11-24, 26h after the last message: delivered). Only for
// replies a human typed (Discord Reply, admin inbox), never for bots, reminders or marketing.
const messageType = (humanAgent: boolean) => (humanAgent ? { type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : { type: 'RESPONSE' });

export const buildTextPayload = (contactId: string, text: string, quickReplies: string[] = [], humanAgent = false) => ({
   contact_id: contactId,
   message: {
      ...messageType(humanAgent),
      content_type: 'message',
      text,
      ...(quickReplies.length
         ? {
              quick_replies: quickReplies
                 .slice(0, 13)
                 .map((t) => ({ content_type: 'text', title: t.slice(0, 20), payload: t.slice(0, 20) }))
           }
         : {})
   }
});

export const buildCardPayload = (contactId: string, card: MessengerCard, humanAgent = false) => ({
   contact_id: contactId,
   message: {
      ...messageType(humanAgent),
      content_type: 'template',
      data: {
         attachment: {
            type: 'template',
            payload: {
               template_type: 'generic',
               ...(card.imageUrl ? { image_aspect_ratio: 'square' } : {}),
               elements: [
                  {
                     title: card.title.slice(0, 80),
                     ...(card.imageUrl ? { image_url: card.imageUrl } : {}),
                     ...(card.subtitle ? { subtitle: card.subtitle.slice(0, 80) } : {}),
                     buttons: [card.button, ...(card.moreButtons ?? [])]
                        .slice(0, 3)
                        .map((b) => ({ type: 'web_url', title: b.title.slice(0, 20), url: b.url }))
                  }
               ]
            }
         }
      }
   }
});

const postSend = async (token: string, payload: unknown) => {
   const res = await fetch(`${API}/messenger/contacts/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
   });
   const body = await res.json().catch(() => null);
   if (!res.ok || body?.success === false) {
      console.error('[sendpulse] contacts/send failed', res.status, JSON.stringify(body)?.slice(0, 300));
      await noteFailure('messenger send', body);
      return false;
   }
   return true;
};

// Sends `text` (if any) and then `card` (if any) — only inside the 24h window.
// Meta's own copy of the chat (_shared/pageTyped.ts). Null = not this way: the old log is asked.
const pageThread = async (contactId: string, size: number) => {
   try {
      return await (await import('./pageTyped.ts')).pageOutgoingFor(contactId, size);
   } catch (err) {
      console.error('[sendpulse] page thread failed to load', err instanceof Error ? err.message : err);
      return null;
   }
};

/**
 * When anything (a bot, or a team member typing) was last sent to this Messenger contact, from Meta's copy of the
 * chat, or SendPulse's log when we hold no Facebook id for them. Null when unknown. Never throws.
 */
export const lastOutgoingMessengerAt = async (contactId: string): Promise<number | null> => {
   // Off SendPulse: when the Page last sent them anything, from Meta's echoes (null until those reach us).
   const own = await (await ownOnly())?.ownOutgoing(contactId);
   if (own?.covered && own.lastOutAt !== null) return own.lastOutAt;
   const thread = await pageThread(contactId, 40);
   if (thread) return thread === 'unreadable' ? null : thread.lastOutAt;
   if (own?.covered) return null;
   return lastOutgoingAt('messenger', contactId);
};

const lastOutgoingAt = async (service: 'messenger' | 'tiktok', contactId: string): Promise<number | null> => {
   if (!isSendPulseConfigured()) return null;
   try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${API}/${service}/chats/messages?contact_id=${encodeURIComponent(contactId)}&size=20&order=desc`, {
         headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      const list = (Array.isArray(body?.data) ? body.data : []) as Array<{ direction?: number; created_at?: string }>;
      const times = list
         .filter((m) => m.direction === 2 && m.created_at)
         .map((m) => Date.parse(String(m.created_at)))
         .filter((t) => !Number.isNaN(t));
      return times.length ? Math.max(...times) : null;
   } catch {
      return null;
   }
};

/**
 * When a person last typed to this contact from the Page inbox (Meta Business Suite / the Pages app), from Meta's own
 * copy of the chat. Only when we hold no Facebook id for them is it SendPulse's log: there those come back as Messenger
 * echoes (data.is_echo), and API sends never do (checked on the 2026-11-15 chat). null = none in the last `size`
 * messages; undefined = could not be read, we can't tell. Never throws.
 */
export const lastPageInboxTypedAt = async (contactId: string, size = 40): Promise<number | null | undefined> => {
   // Off SendPulse: an echo Meta sent us that did not come from our own app (messenger_contacts.team_typed_at).
   // Undefined until echoes reach us at all, which callers read as "can't tell" and stay out of the way.
   const own = await (await ownOnly())?.ownOutgoing(contactId);
   if (own?.covered && own.typedAt !== undefined) return own.typedAt;
   const thread = await pageThread(contactId, size);
   if (thread) return thread === 'unreadable' ? undefined : thread.typedAt;
   if (own?.covered) return undefined;
   if (!isSendPulseConfigured()) return undefined;
   try {
      const token = await getToken();
      if (!token) return undefined;
      const res = await fetch(`${API}/messenger/chats/messages?contact_id=${encodeURIComponent(contactId)}&size=${size}&order=desc`, {
         headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return undefined;
      const body = await res.json().catch(() => null);
      if (!Array.isArray(body?.data)) return undefined;
      return lastTypedAt(body.data);
   } catch {
      return undefined;
   }
};

/**
 * Test only: the newest outgoing messages in a contact's SendPulse chat log, as times and field names (no
 * text), to see how a message sent by our own Meta app shows up there. Never throws.
 */
export const probeMessengerChat = async (
   contactId: string,
   size = 40
): Promise<{ complete: boolean; messages: Array<{ at: string | null; echo: boolean; type: string | null; dataKeys: string[]; appId: string | null; mid: string | null }> }> => {
   if (await messengerOffSendPulse()) return { complete: false, messages: [] };
   try {
      const token = await getToken();
      if (!token) return { complete: false, messages: [] };
      const res = await fetch(`${API}/messenger/chats/messages?contact_id=${encodeURIComponent(contactId)}&size=${size}&order=desc`, {
         headers: { Authorization: `Bearer ${token}` }
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body?.data)) return { complete: false, messages: [] };
      // deno-lint-ignore no-explicit-any
      const out = (body.data as any[])
         .filter((m) => m?.direction === 2)
         .map((m) => ({
            at: typeof m.created_at === 'string' ? m.created_at : null,
            echo: m.data?.is_echo === true || m.data?.is_echo === 'true',
            type: typeof m.type === 'string' || typeof m.type === 'number' ? String(m.type) : null,
            dataKeys: m.data && typeof m.data === 'object' ? Object.keys(m.data).slice(0, 20) : [],
            appId: m.data?.app_id === undefined || m.data?.app_id === null ? null : String(m.data.app_id),
            mid: typeof m.data?.mid === 'string' ? m.data.mid.slice(0, 12) : null
         }));
      return { complete: true, messages: out };
   } catch {
      return { complete: false, messages: [] };
   }
};

/** The newest Page-inbox-typed (echo) outgoing message's time in a chat log, or null. */
export const lastTypedAt = (
   messages: Array<{ direction?: number; created_at?: string; data?: { is_echo?: unknown } | null }>
): number | null => {
   const times = messages
      .filter((m) => m.direction === 2 && (m.data?.is_echo === true || m.data?.is_echo === 'true') && m.created_at)
      .map((m) => Date.parse(String(m.created_at)))
      .filter((t) => !Number.isNaN(t));
   return times.length ? Math.max(...times) : null;
};

type MessengerContent = { text?: string; card?: MessengerCard; quickReplies?: string[]; humanAgent?: boolean } & SameFlags;

// Straight to Meta from our own app (_shared/messengerDirect.ts), loaded only when it is needed.
const sendViaOwnApp = async (psid: string, content: MessengerContent): Promise<SendPulseResult> => {
   try {
      const direct = await import('./messengerDirect.ts');
      const svc = await direct.envServiceClient();
      if (!svc) return { ok: false, reason: 'not_configured' };
      // Same answer a ghosted (disabled) SendPulse contact gets.
      if (await direct.isGhostedPsid(svc, psid)) return { ok: false, reason: 'unsubscribed' };
      return await direct.sendMessengerDirect(svc, psid, content);
   } catch (err) {
      console.error('[sendpulse] own-app send threw', err instanceof Error ? err.message : err);
      return { ok: false, reason: 'send_failed' };
   }
};

// Direct first (messengerDirect.ts, sendDirectFirst), loaded only here. A failure to load is "not this way".
const directFirst = async (contactId: string, content: MessengerContent) => {
   try {
      const direct = await import('./messengerDirect.ts');
      return await direct.sendDirectFirst(contactId, content);
   } catch (err) {
      console.error('[sendpulse] direct first failed to load', err instanceof Error ? err.message : err);
      return null;
   }
};

// SendPulse itself let us down (not set up, sign-in refused, contact unreadable, its send API erroring):
// with the switch messenger_own_app = 'full', try once through our own app. Never for a person SendPulse
// reports as unsubscribed/disabled or a send we skipped for the 24h window; those return before this.
// With SendPulse unreachable an unsubscribe there can't be seen: our own ghost flag and our own record of
// when they last wrote (directFallbackPsid) are the stops.
const orOwnApp = async (contactId: string, content: MessengerContent, failed: SendPulseResult): Promise<SendPulseResult> => {
   try {
      const direct = await import('./messengerDirect.ts');
      const svc = await direct.envServiceClient();
      const psid = svc ? await direct.directFallbackPsid(svc, contactId, Boolean(content.humanAgent)) : null;
      if (!svc || !psid) return failed;
      const sent = await direct.sendMessengerDirect(svc, psid, content);
      console.log(`[sendpulse] ${failed.ok ? '' : failed.reason}: retried through our own app → ${sent.ok ? 'sent' : 'not sent'}`);
      return sent.ok ? sent : failed;
   } catch (err) {
      console.error('[sendpulse] own-app fallback threw', err instanceof Error ? err.message : err);
      return failed;
   }
};

export const sendMessengerMessage = async (contactId: string | null | undefined, content: MessengerContent): Promise<SendPulseResult> => {
   if (!contactId) return { ok: false, reason: 'no_contact' };
   // Switch messenger_no_sendpulse: the whole send is decided from our own record (stop flag, when they last
   // wrote, their Facebook id) and goes straight to Meta. SendPulse is not asked anything. Null = the switch
   // does not cover this person; everything below is the path as it was.
   const own = await (await ownOnly())?.ownOnlySend(contactId, content);
   if (own) return own;
   // An all-digit id is Facebook's own (someone confirmed through our app whom SendPulse never saw).
   if (isMetaPsid(contactId)) return sendViaOwnApp(contactId, content);
   if (!isSendPulseConfigured()) return orOwnApp(contactId, content, { ok: false, reason: 'not_configured' });
   try {
      const contact = await getMessengerContact(contactId);
      if (!contact) return orOwnApp(contactId, content, { ok: false, reason: 'contact_not_found' });
      // Unsubscribed or disabled: never message them.
      const status = Number(contact.status);
      if (contact.status !== undefined && contact.status !== null && (status === 2 || status === 3)) {
         return { ok: false, reason: 'unsubscribed' };
      }
      // Clearly outside Meta's 24h window: don't send. Meta rejects it anyway ("(#10) … outside the
      // allowed window"), and every rejected try shows up as a grey ⚠ message in the SendPulse chat.
      // Callers get the same 'send_failed' as a rejection, so their WhatsApp/Telegram fallbacks still run.
      // A human reply (humanAgent) past 24h goes out with the HUMAN_AGENT tag while it's inside 7 days.
      const outside24h = isClearlyOutsideMessagingWindow(contact);
      const useHumanAgent = Boolean(content.humanAgent) && needsHumanAgentTag(contact);
      if (outside24h && !useHumanAgent) {
         console.log(
            `[sendpulse] skipped: outside the ${content.humanAgent ? '7-day human agent' : '24h'} window (last_activity_at=${JSON.stringify(contact.last_activity_at)})`
         );
         return { ok: false, reason: content.humanAgent ? 'outside_7_days' : 'send_failed' };
      }
      if (useHumanAgent) console.log(`[sendpulse] human reply past 24h: sending with HUMAN_AGENT tag`);
      // Otherwise our 24h check is advisory only. In October it said "closed" for every send to a
      // borrower who had messaged the Page moments earlier, so funded, no-show and reminder messages
      // were all silently dropped. Near the edge (or with an odd status/unsubscribe) SendPulse and Meta
      // decide (postSend logs their answer); log what the contact looked like when our check disagreed.
      if (!isInsideMessagingWindow(contact)) {
         console.log(
            `[sendpulse] window check says closed (status=${JSON.stringify(contact.status)}, last_activity_at=${JSON.stringify(contact.last_activity_at)}, unsubscribed_at=${JSON.stringify(contact.unsubscribed_at)}); sending anyway`
         );
      }

      // Switch messenger_own_send: this send goes straight to Meta from our own app. Everything above has
      // already applied (unsubscribed, disabled, the window). Null = not this way; SendPulse sends it below.
      const direct = await directFirst(contactId, { ...content, humanAgent: useHumanAgent });
      if (direct) return direct.ok ? { ok: true } : { ok: false, reason: direct.reason };

      const token = await getToken();
      if (!token) return orOwnApp(contactId, content, { ok: false, reason: 'auth_failed' });
      // Only the first part falls back: once the text went out through SendPulse, a failed card is not
      // retried elsewhere (they would get the text twice).
      if (content.text && !(await postSend(token, buildTextPayload(contactId, content.text, content.quickReplies, useHumanAgent))))
         return orOwnApp(contactId, content, { ok: false, reason: 'send_failed' });
      if (content.card && !(await postSend(token, buildCardPayload(contactId, content.card, useHumanAgent))))
         return content.text ? { ok: false, reason: 'send_failed' } : orOwnApp(contactId, content, { ok: false, reason: 'send_failed' });
      return { ok: true };
   } catch (err) {
      console.error('[sendpulse] send threw', err instanceof Error ? err.message : err);
      return { ok: false, reason: 'send_failed' };
   }
};

// ---------------------------------------------------------------------------------------------------
// WhatsApp (same SendPulse account and credentials, separate API under /whatsapp).
//
// The business number +66 95 165 9077 is connected through SendPulse (coexistence with the WhatsApp
// Business app), so Meta delivers its messages to SendPulse, not to our whatsapp-webhook (that one only
// ever served Meta's test number). Borrowers opt in by sending their one-time code to the number; the
// SendPulse "Confirm WhatsApp" flow posts it to sendpulse-messenger-verify (channel 'whatsapp'), which
// stores the SendPulse contact id in users.whatsapp_contact_id.
//
// A reminder days after the borrower last wrote to us is business-initiated, so it has to be a template
// Meta approved (category Utility). Free text would only work inside 24h of their last message.
const WHATSAPP_API = `${API}/whatsapp`;

/** An approved Messenger utility template (bot → Templates in SendPulse). */
export type MessengerTemplate = { name: string; language: string; params: string[] };

// Payload shapes to try against the public API. SendPulse documents no template send for Messenger;
// the dashboard posts {template: {name, components, language}} (Facebook's own format) to its internal
// API, so these try that block in the places the public contacts/send could accept it.
export const MESSENGER_TEMPLATE_SHAPES = ['update_template', 'utility_template', 'bare_template', 'data_template'] as const;
export type MessengerTemplateShape = (typeof MESSENGER_TEMPLATE_SHAPES)[number];

export const messengerTemplateBlock = (t: MessengerTemplate) => ({
   name: t.name,
   language: { code: t.language },
   components: [{ type: 'body', parameters: t.params.map((text) => ({ type: 'text', text })) }]
});

/** The contacts/send body for one shape. Pure. */
export const messengerTemplatePayload = (contactId: string, t: MessengerTemplate, shape: MessengerTemplateShape) => {
   const template = messengerTemplateBlock(t);
   switch (shape) {
      case 'update_template':
         return { contact_id: contactId, message: { type: 'UPDATE', content_type: 'template', template } };
      case 'utility_template':
         return { contact_id: contactId, message: { type: 'UTILITY', template } };
      case 'bare_template':
         return { contact_id: contactId, message: { template } };
      case 'data_template':
         return { contact_id: contactId, message: { type: 'UPDATE', content_type: 'template', data: { template } } };
   }
};

/**
 * Tries to send a Messenger utility template to ONE contact through the public API, one shape at a
 * time, stopping at the first one SendPulse accepts (so the person gets at most one copy).
 * Returns every attempt with SendPulse's answer. Never throws.
 */
/**
 * Test only: posts each raw `message` object to messenger/contacts/send for ONE contact, in order,
 * stopping at the first one SendPulse accepts. "{{template}}" anywhere as a string value is replaced
 * with the template block. Returns every answer. Never throws.
 */
export const probeMessengerRawMessages = async (contactId: string, t: MessengerTemplate, messages: unknown[]) => {
   const attempts: Array<{ i: number; status: number; body: unknown }> = [];
   const token = await getToken();
   if (!token) return { ok: false as const, reason: 'no_token', attempts };
   const block = messengerTemplateBlock(t);
   const fill = (v: unknown): unknown =>
      v === '{{template}}'
         ? block
         : Array.isArray(v)
           ? v.map(fill)
           : v && typeof v === 'object'
             ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
             : v;
   for (const [i, message] of messages.slice(0, 8).entries()) {
      try {
         const res = await fetch(`${API}/messenger/contacts/send`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ contact_id: contactId, message: fill(message) })
         });
         const body = await res.json().catch(() => null);
         attempts.push({ i, status: res.status, body });
         if (res.ok && (body as { success?: unknown } | null)?.success !== false) return { ok: true as const, i, attempts };
      } catch (err) {
         attempts.push({ i, status: 0, body: err instanceof Error ? err.message : String(err) });
      }
   }
   return { ok: false as const, reason: 'none_accepted', attempts };
};

export const probeMessengerTemplate = async (
   contactId: string,
   t: MessengerTemplate,
   shapes: readonly MessengerTemplateShape[] = MESSENGER_TEMPLATE_SHAPES
) => {
   const attempts: Array<{ shape: MessengerTemplateShape; status: number; body: unknown }> = [];
   const token = await getToken();
   if (!token) return { ok: false as const, reason: 'no_token', attempts };
   for (const shape of shapes) {
      try {
         const res = await fetch(`${API}/messenger/contacts/send`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(messengerTemplatePayload(contactId, t, shape))
         });
         const body = await res.json().catch(() => null);
         attempts.push({ shape, status: res.status, body });
         if (res.ok && (body as { success?: unknown } | null)?.success !== false) return { ok: true as const, shape, attempts };
      } catch (err) {
         attempts.push({ shape, status: 0, body: err instanceof Error ? err.message : String(err) });
      }
   }
   return { ok: false as const, reason: 'no_shape_accepted', attempts };
};

// WhatsApp with no SendPulse (switch whatsapp_direct, _shared/metaWhatsApp.ts), loaded only when a WhatsApp helper
// runs. Null = this person or list still goes through SendPulse. A failure to load or look up is logged and
// answered with null, so the old path carries on.
const whatsAppDirectFor = async (target: { contactId?: string | null; phone?: string | null }) => {
   try {
      return await (await import('./metaWhatsApp.ts')).waDirectFor(target);
   } catch (err) {
      console.error('[sendpulse] whatsapp direct lookup failed', err instanceof Error ? err.message : err);
      return null;
   }
};
const whatsAppDirectAll = async () => {
   try {
      return await (await import('./metaWhatsApp.ts')).waDirectAll();
   } catch (err) {
      console.error('[sendpulse] whatsapp direct lookup failed', err instanceof Error ? err.message : err);
      return null;
   }
};

export type SendPulseWhatsAppContact = {
   id: string;
   status?: number; // 1 active, 2 unsubscribed
   channel_data?: { name?: string; first_name?: string; last_name?: string | null; phone?: string | number | null };
};

export const getWhatsAppContact = async (contactId: string): Promise<SendPulseWhatsAppContact | null> => {
   const direct = await whatsAppDirectFor({ contactId });
   if (direct) return direct.contact();
   try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${WHATSAPP_API}/contacts/get?id=${encodeURIComponent(contactId)}`, {
         headers: { Authorization: `Bearer ${token}` }
      });
      const body = await res.json().catch(() => null);
      return res.ok && body?.data ? (body.data as SendPulseWhatsAppContact) : null;
   } catch (err) {
      console.error('[sendpulse] whatsapp contacts/get failed', err instanceof Error ? err.message : err);
      return null;
   }
};

/** Digits only (E.164 without '+'), or null. SendPulse may hand the phone back as a number. */
export const normalizeWhatsAppPhone = (raw: unknown): string | null => {
   const digits = String(raw ?? '').replace(/\D/g, '');
   return digits.length >= 8 && digits.length <= 15 ? digits : null;
};

export type WhatsAppTemplate = {
   name: string;
   language: { code: string };
   // A URL button's dynamic suffix goes in a 'button' component with sub_type 'url' and its index.
   // SendPulse wants index as a NUMBER: the string '0' is rejected ("template: Invalid data").
   components?: Array<{
      type: 'header' | 'body' | 'button';
      sub_type?: 'url';
      index?: number;
      parameters: Array<{ type: 'text'; text: string }>;
   }>;
};

/** Sends an approved template to a SendPulse WhatsApp contact. Never throws. */
export const sendWhatsAppTemplate = async (contactId: string | null | undefined, template: WhatsAppTemplate): Promise<SendPulseResult> => {
   if (!contactId) return { ok: false, reason: 'no_contact' };
   const direct = await whatsAppDirectFor({ contactId });
   if (direct) return (await direct.sendTemplate(template)) as SendPulseResult;
   if (!isSendPulseConfigured()) return { ok: false, reason: 'not_configured' };
   try {
      const token = await getToken();
      if (!token) return { ok: false, reason: 'auth_failed' };
      const res = await fetch(`${WHATSAPP_API}/contacts/sendTemplate`, {
         method: 'POST',
         headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({ contact_id: contactId, template })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.success === false) {
         console.error('[sendpulse] whatsapp sendTemplate failed', res.status, JSON.stringify(body)?.slice(0, 300));
         await noteFailure('whatsapp template', body);
         return { ok: false, reason: 'send_failed' };
      }
      return { ok: true };
   } catch (err) {
      console.error('[sendpulse] whatsapp sendTemplate threw', err instanceof Error ? err.message : err);
      return { ok: false, reason: 'send_failed' };
   }
};

/**
 * Sends plain text to a SendPulse WhatsApp contact. Only works inside 24h of the person's last message
 * to us (Meta rejects it otherwise), so use it for replies, never for reminders. Never throws.
 */
export const sendWhatsAppText = async (contactId: string | null | undefined, text: string): Promise<SendPulseResult> => {
   if (!contactId) return { ok: false, reason: 'no_contact' };
   const direct = await whatsAppDirectFor({ contactId });
   if (direct) return (await direct.sendText(text)) as SendPulseResult;
   if (!isSendPulseConfigured()) return { ok: false, reason: 'not_configured' };
   try {
      const token = await getToken();
      if (!token) return { ok: false, reason: 'auth_failed' };
      const res = await fetch(`${WHATSAPP_API}/contacts/send`, {
         method: 'POST',
         headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({ contact_id: contactId, message: { type: 'text', text: { body: text } } })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.success === false) {
         console.error('[sendpulse] whatsapp send failed', res.status, JSON.stringify(body)?.slice(0, 300));
         await noteFailure('whatsapp send', body);
         return { ok: false, reason: 'send_failed' };
      }
      return { ok: true };
   } catch (err) {
      console.error('[sendpulse] whatsapp send threw', err instanceof Error ? err.message : err);
      return { ok: false, reason: 'send_failed' };
   }
};

// ---- WhatsApp inbox (Admin → Support → WhatsApp): read chats and answer them from our own admin ----
// The team can read and reply here without the WhatsApp Business app or the SendPulse login.

export const WHATSAPP_BOT_ID = Deno.env.get('SENDPULSE_WHATSAPP_BOT_ID')?.trim() || '6ad10bbcbd345e7b0f09c494';

type WaCall<T> = { ok: true; data: T } | { ok: false; reason: string; detail?: string };

// One request to the SendPulse WhatsApp API. Keeps SendPulse's error text so the admin sees why a send
// failed (usually "outside the 24h window"). Never throws.
const waCall = async <T = unknown>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<WaCall<T>> => {
   if (!isSendPulseConfigured()) return { ok: false, reason: 'not_configured' };
   try {
      const token = await getToken();
      if (!token) return { ok: false, reason: 'auth_failed' };
      const res = await fetch(`${WHATSAPP_API}${path}`, {
         method,
         headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
         body: body ? JSON.stringify(body) : undefined
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
         const detail = JSON.stringify(json?.errors ?? json?.message ?? json?.error ?? json)?.slice(0, 400);
         console.error('[sendpulse] whatsapp', method, path.split('?')[0], res.status, detail);
         await noteFailure(`whatsapp ${path.split('?')[0]}`, json);
         return { ok: false, reason: 'sendpulse_error', detail };
      }
      return { ok: true, data: (json?.data ?? json) as T };
   } catch (err) {
      return { ok: false, reason: 'request_failed', detail: err instanceof Error ? err.message : String(err) };
   }
};

// deno-lint-ignore no-explicit-any
type Raw = any;

/** Best-effort readable text for any WhatsApp message payload SendPulse stores. */
export const whatsAppMessageText = (type: string | undefined, data: Raw): string => {
   const d = data && typeof data === 'object' ? data : {};
   const pick = (...values: unknown[]) => values.find((v) => typeof v === 'string' && v.trim()) as string | undefined;
   const text = pick(
      d.text?.body,
      typeof d.text === 'string' ? d.text : undefined,
      d.body,
      d.interactive?.body?.text,
      d.interactive?.button_reply?.title,
      d.interactive?.list_reply?.title,
      d.button?.text,
      d.image?.caption,
      d.video?.caption,
      d.document?.caption,
      d.reaction?.emoji
   );
   if (text) return text;
   const tplName = pick(d.template?.name, d.name);
   if (type === 'template' || d.template) return `📋 Template${tplName ? `: ${tplName}` : ''}`;
   if (d.image || type === 'image') return '🖼️ Photo';
   if (d.video || type === 'video') return '🎬 Video';
   if (d.document || type === 'document') return `📎 ${pick(d.document?.filename) ?? 'File'}`;
   if (d.audio || d.voice || type === 'audio' || type === 'voice') return '🎤 Voice message';
   if (type === 'sticker') return '🙂 Sticker';
   if (type === 'location') return '📍 Location';
   // Meta error 131051: WhatsApp never hands these to the API (polls, view-once media, some calls…),
   // so the content can't be shown anywhere but the phone.
   if (type === 'unsupported' || type === 'unknown')
      return '⚠️ A message WhatsApp can’t show here (e.g. a poll, view-once photo or call). Check WhatsApp on the phone.';
   if (type === 'call') return '📞 Call';
   return type ? `[${type}]` : '';
};

export type WhatsAppChat = {
   contactId: string;
   name: string | null;
   phone: string | null;
   lastActivityAt: string | null;
   unread: number;
   lastText: string;
   lastDirection: number | null;
   lastAt: string | null;
};

/** Recent WhatsApp chats, newest activity first. */
export const listWhatsAppChats = async (size = 100): Promise<WaCall<WhatsAppChat[]>> => {
   const direct = await whatsAppDirectAll();
   if (direct) return await direct.chats(size);
   const res = await waCall<Raw[]>('GET', `/chats?bot_id=${encodeURIComponent(WHATSAPP_BOT_ID)}&size=${size}&skip=0`);
   if (!res.ok) return res;
   const chats = (Array.isArray(res.data) ? res.data : []).map((row: Raw): WhatsAppChat => {
      const c = row?.contact ?? {};
      const last = row?.inbox_last_message ?? null;
      return {
         contactId: String(c.id ?? row?.contact_id ?? ''),
         name: c.channel_data?.name?.trim?.() || c.channel_data?.username || null,
         phone: normalizeWhatsAppPhone(c.channel_data?.phone),
         lastActivityAt: c.last_activity_at ?? null,
         unread: Number(row?.inbox_unread ?? c.unread ?? 0) || 0,
         lastText: last ? whatsAppMessageText(last.type, last.data) : '',
         lastDirection: last?.direction ?? null,
         lastAt: last?.created_at ?? c.last_activity_at ?? null
      };
   });
   return { ok: true, data: chats.filter((c) => c.contactId) };
};

export type WhatsAppThreadMessage = {
   id: string;
   direction: number;
   type: string;
   text: string;
   status: number | null;
   createdAt: string | null;
   raw?: unknown;
};

/** Latest messages of one chat, oldest first (ready to render top-to-bottom). */
export const listWhatsAppMessages = async (contactId: string, size = 100, withRaw = false): Promise<WaCall<WhatsAppThreadMessage[]>> => {
   const direct = await whatsAppDirectFor({ contactId });
   if (direct) return await direct.messages(size);
   const res = await waCall<Raw[]>('GET', `/chats/messages?contact_id=${encodeURIComponent(contactId)}&size=${size}&order=desc`);
   if (!res.ok) return res;
   const msgs = (Array.isArray(res.data) ? res.data : [])
      .map(
         (m: Raw): WhatsAppThreadMessage => ({
            id: String(m?.id ?? ''),
            direction: Number(m?.direction ?? 0),
            type: String(m?.type ?? ''),
            text: whatsAppMessageText(m?.type, m?.data),
            status: m?.status ?? null,
            createdAt: m?.created_at ?? null,
            ...(withRaw ? { raw: m } : {})
         })
      )
      // Typing indicators / internal markers aren't messages anyone wrote.
      .filter((m) => m.text && !['typing', 'system', 'request_welcome', 'operator_group_assigned'].includes(m.type))
      .reverse();
   return { ok: true, data: msgs };
};

export const markWhatsAppRead = async (contactId: string): Promise<WaCall<unknown>> => {
   const direct = await whatsAppDirectFor({ contactId });
   if (direct) return await direct.markRead();
   return await waCall('PUT', `/contacts/mark-read?contact_id=${encodeURIComponent(contactId)}`);
};

/** Free text to an existing chat (Meta only delivers it within 24h of their last message). */
export const replyWhatsAppText = async (contactId: string, text: string): Promise<WaCall<unknown>> => {
   const direct = await whatsAppDirectFor({ contactId });
   if (direct) return await direct.sendTextCall(text);
   return await waCall('POST', '/contacts/send', { contact_id: contactId, message: { type: 'text', text: { body: text.slice(0, 1024) } } });
};

export type WhatsAppTemplateInfo = { name: string; language: string; category: string; content: string; params: number };

/** Approved templates — the only thing that can open (or reopen) a conversation. */
export const listWhatsAppTemplates = async (): Promise<WaCall<WhatsAppTemplateInfo[]>> => {
   const direct = await whatsAppDirectAll();
   if (direct) {
      const all = await direct.templates();
      if (!all.ok) return all;
      return {
         ok: true,
         data: all.data
            .filter((t) => t.status === 'APPROVED')
            .map(({ name, language, category, content, params }) => ({ name, language, category, content, params }))
      };
   }
   const res = await waCall<Raw[]>('GET', `/templates?bot_id=${encodeURIComponent(WHATSAPP_BOT_ID)}&status=APPROVED`);
   if (!res.ok) return res;
   const list = (Array.isArray(res.data) ? res.data : []).map((t: Raw): WhatsAppTemplateInfo => {
      const bodyComponent = (Array.isArray(t?.components) ? t.components : []).find((c: Raw) => String(c?.type).toUpperCase() === 'BODY');
      const content = String(t?.content ?? bodyComponent?.text ?? '');
      const params = new Set(content.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size;
      return { name: String(t?.name ?? ''), language: String(t?.language ?? 'en'), category: String(t?.category ?? ''), content, params };
   });
   return { ok: true, data: list.filter((t) => t.name) };
};

/** Sends an approved template to a chat (contactId) or straight to a phone number (new chat). */
// The admin inbox's "write anything" template: after WhatsApp's 24h window closes, the team's message goes
// out inside it ({{1}} first name, {{2}} their text). Once the person replies, free chat works again.
export const FOLLOW_UP_TEMPLATE = {
   name: 'moodeng_follow_up',
   language: 'en',
   category: 'UTILITY' as const,
   body: "Hi {{1}}, this is the Moodeng Credit team with an update on your account:\n\n{{2}}\n\nReply to this message and we'll continue the chat here.",
   example: ['Maria', 'Your loan is ready. Open the app to see the next step.']
};

/** Submits a template to Meta through SendPulse (review takes minutes to a day). */
export const createWhatsAppTemplate = async (t: {
   name: string;
   language: string;
   category: 'UTILITY' | 'MARKETING';
   body: string;
   example: string[];
}): Promise<WaCall<unknown>> => {
   const direct = await whatsAppDirectAll();
   if (direct) return await direct.createTemplate(t);
   return await createWhatsAppTemplateAtSendPulse(t);
};
const createWhatsAppTemplateAtSendPulse = (t: {
   name: string;
   language: string;
   category: 'UTILITY' | 'MARKETING';
   body: string;
   example: string[];
}) =>
   waCall('POST', '/templates', {
      bot_id: WHATSAPP_BOT_ID,
      name: t.name,
      language: t.language,
      category: t.category,
      parameter_format: 'positional',
      components: [{ type: 'BODY', text: t.body, example: { body_text: [t.example] } }]
   });

/** Every template on the bot with its review status (APPROVED / PENDING / REJECTED …). */
export const listAllWhatsAppTemplates = async (): Promise<
   WaCall<Array<{ name: string; language: string; status: string; rejectedReason: string | null }>>
> => {
   const direct = await whatsAppDirectAll();
   if (direct) {
      const all = await direct.templates();
      if (!all.ok) return all;
      return {
         ok: true,
         data: all.data.map((t) => ({ name: t.name, language: t.language, status: t.status, rejectedReason: t.rejectedReason }))
      };
   }
   const res = await waCall<Raw[]>('GET', `/templates?bot_id=${encodeURIComponent(WHATSAPP_BOT_ID)}`);
   if (!res.ok) return res;
   return {
      ok: true,
      data: (Array.isArray(res.data) ? res.data : []).map((t: Raw) => ({
         name: String(t?.name ?? ''),
         language: String(t?.language ?? ''),
         status: String(t?.status ?? ''),
         rejectedReason: t?.rejected_reason ?? null
      }))
   };
};

export const sendWhatsAppTemplateTo = async (
   target: { contactId?: string; phone?: string },
   template: { name: string; language: string; params: string[] }
): Promise<WaCall<unknown>> => {
   const direct = await whatsAppDirectFor(target);
   if (direct)
      return await direct.sendTemplateCall({
         name: template.name,
         language: { code: template.language },
         ...(template.params.length
            ? { components: [{ type: 'body' as const, parameters: template.params.map((text) => ({ type: 'text' as const, text })) }] }
            : {})
      });
   const payload = {
      name: template.name,
      language: { code: template.language },
      ...(template.params.length
         ? { components: [{ type: 'body', parameters: template.params.map((text) => ({ type: 'text', text })) }] }
         : {})
   };
   return target.contactId
      ? waCall('POST', '/contacts/sendTemplate', { contact_id: target.contactId, template: payload })
      : waCall('POST', '/contacts/sendTemplateByPhone', { bot_id: WHATSAPP_BOT_ID, phone: target.phone, template: payload });
};

// ---------------------------------------------------------------------------------------------------
// TikTok (same SendPulse account and credentials, separate API under /tiktok).
//
// The @moodeng.credit business account is connected as a SendPulse TikTok bot. TikTok only lets a
// business message someone within 48 hours of their last message, and at most 10 messages in that
// window, so it carries support replies, never reminders. Messages are plain text (≤1024 chars).
const TIKTOK_API = `${API}/tiktok`;
const TIKTOK_TEXT_MAX = 1024;

export const TIKTOK_BOT_ID = Deno.env.get('SENDPULSE_TIKTOK_BOT_ID')?.trim() || '6ae0c655b46f4667e40f5082';
// Where the team reads and answers TikTok chats by hand.
export const TIKTOK_INBOX_URL = 'https://login.sendpulse.com/messengers/chats/';

export type SendPulseTikTokContact = {
   id: string;
   status?: number; // 1 active, 2 unsubscribed, 3 disabled, 4 blocked by user
   variables?: Record<string, unknown>;
   channel_data?: { display_name?: string; username?: string };
};

export const getTikTokContact = async (contactId: string): Promise<SendPulseTikTokContact | null> => {
   try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${TIKTOK_API}/contacts/get?id=${encodeURIComponent(contactId)}`, {
         headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      return (body?.data ?? null) as SendPulseTikTokContact | null;
   } catch {
      return null;
   }
};

export const tiktokDisplayName = (contact: SendPulseTikTokContact | null) =>
   contact?.channel_data?.display_name?.trim() || contact?.channel_data?.username?.trim() || null;

export const lastOutgoingTikTokAt = (contactId: string) => lastOutgoingAt('tiktok', contactId);

export const sendTikTokText = async (contactId: string | null | undefined, text: string): Promise<SendPulseResult> => {
   if (!contactId) return { ok: false, reason: 'no_contact' };
   if (!isSendPulseConfigured()) return { ok: false, reason: 'not_configured' };
   try {
      const token = await getToken();
      if (!token) return { ok: false, reason: 'auth_failed' };
      const res = await fetch(`${TIKTOK_API}/contacts/send`, {
         method: 'POST',
         headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({ contact_id: contactId, messages: [{ type: 'text', text: { text: text.slice(0, TIKTOK_TEXT_MAX) } }] })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.success === false) {
         console.error('[sendpulse] tiktok contacts/send failed', res.status, JSON.stringify(body)?.slice(0, 300));
         return { ok: false, reason: 'send_failed' };
      }
      return { ok: true };
   } catch (err) {
      console.error('[sendpulse] tiktok send threw', err instanceof Error ? err.message : err);
      return { ok: false, reason: 'send_failed' };
   }
};

// ---- Message stats (admin-only research): how often each kind of bot message is seen / tapped ----

export type SendPulseMessage = {
   direction?: number;
   status?: number;
   created_at?: string;
   opened_at?: string | null;
   redirected_at?: string | null;
   data?: any;
};

/** Recent Messenger chats (contact ids), newest first. Never throws. */
export const listMessengerChats = async (max = 120): Promise<string[]> => {
   if (await messengerOffSendPulse()) return [];
   const token = await getToken();
   if (!token) return [];
   const ids: string[] = [];
   for (let skip = 0; skip < max; skip += 50) {
      const res = await fetch(`${API}/messenger/chats?bot_id=${encodeURIComponent(SENDPULSE_BOT_ID)}&size=50&skip=${skip}`, {
         headers: { Authorization: `Bearer ${token}` }
      }).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      const list = (Array.isArray(body?.data) ? body.data : []) as Array<{ contact_id?: string; contact?: { id?: string } }>;
      for (const c of list) {
         const id = c.contact_id ?? c.contact?.id;
         if (id) ids.push(id);
      }
      if (list.length < 50) break;
   }
   return ids;
};

/** One contact's message history, newest first. Never throws. */
export const listMessengerMessages = async (contactId: string, size = 200): Promise<SendPulseMessage[]> => {
   if (await messengerOffSendPulse()) return [];
   const token = await getToken();
   if (!token) return [];
   const res = await fetch(`${API}/messenger/chats/messages?contact_id=${encodeURIComponent(contactId)}&size=${size}&order=desc`, {
      headers: { Authorization: `Bearer ${token}` }
   }).catch(() => null);
   const body = res?.ok ? await res.json().catch(() => null) : null;
   return (Array.isArray(body?.data) ? body.data : []) as SendPulseMessage[];
};

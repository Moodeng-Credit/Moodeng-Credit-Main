// What Meta posts to our own app's webhook (Moodeng Messaging, sendpulse-events?meta=1), turned into
// the few things the linking step needs. Everything here is pure (no network, no database).
//
// Where a borrower's MDNG code can arrive:
//   - typed into the chat          → a `message` with text. Reaches us on the `standby` lane while SendPulse
//                                    is the default routed app, on `messaging` once our app owns the thread.
//   - the m.me link, first chat    → a `postback` (Get Started) carrying `referral.ref`. Needs the
//                                    messaging_postbacks subscription; on standby Meta strips the payload.
//   - the m.me link, known chatter → a `referral` event. Needs the messaging_referrals subscription, and Meta
//                                    does not list it among standby events.
// As of 2026-12-14 our app is subscribed to messages, messaging_handovers and standby only, so only typed
// codes reach it. The referral shapes are parsed here so nothing else has to change when that is widened.
import { extractMessengerCodes } from './messengerCodes.ts';
import { META_PAGE_ID } from './metaMessenger.ts';

/** Facebook's Page-scoped id: all digits. A SendPulse contact id never is. */
export const isMetaPsid = (id: unknown): id is string => typeof id === 'string' && /^\d{5,25}$/.test(id);

export type OwnAppMode = 'off' | 'link' | 'full';

/** telegram_bot_settings.messenger_own_app, as stored (plain or JSON-quoted). Anything unknown is off. */
export const ownAppMode = (value: unknown): OwnAppMode => {
   const v = String(value ?? '')
      .replace(/"/g, '')
      .trim()
      .toLowerCase();
   return v === 'link' || v === 'full' ? v : 'off';
};

/**
 * The id to keep in users.messenger_psid for someone confirmed through our app: their SendPulse contact id
 * when SendPulse has seen them (so SendPulse sends and every check on that column keep working), else the
 * PSID itself. Never replaces a SendPulse id with a PSID.
 */
export const pickStoredMessengerId = (sendpulseContactId: string | null | undefined, psid: string): string => {
   const contact = sendpulseContactId?.trim();
   return contact && !isMetaPsid(contact) ? contact : psid;
};

/** True when the id on file should give way to the SendPulse contact id SendPulse just reported. */
export const shouldAdoptSendPulseId = (stored: string | null | undefined, reported: string | null | undefined): boolean => {
   const next = reported?.trim();
   if (!next || isMetaPsid(next)) return false;
   return !stored || isMetaPsid(stored);
};

export type MetaInboundEvent = {
   lane: 'messaging' | 'standby';
   kind: 'message' | 'referral' | 'postback';
   psid: string;
   // Meta's message id (messages only): what we read back from the Graph API to prove the post is real.
   mid: string | null;
   text: string | null;
   ref: string | null;
   codes: string[];
   at: number;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

const MAX_EVENTS = 20;

/**
 * Events from a person (never the Page's own echoes) that could carry a code: text messages, referrals and
 * Get Started postbacks. Reads, deliveries, reactions and hand-over notices are dropped.
 */
export const parseMetaWebhook = (body: unknown, now = Date.now()): MetaInboundEvent[] => {
   const out: MetaInboundEvent[] = [];
   const root = obj(body);
   if (root?.object !== 'page') return out;
   for (const rawEntry of Array.isArray(root.entry) ? root.entry : []) {
      const entry = obj(rawEntry);
      if (!entry || (str(entry.id) && str(entry.id) !== META_PAGE_ID)) continue;
      for (const lane of ['messaging', 'standby'] as const) {
         for (const rawEvent of Array.isArray(entry[lane]) ? (entry[lane] as unknown[]) : []) {
            const ev = obj(rawEvent);
            const psid = str(obj(ev?.sender)?.id);
            if (!ev || !isMetaPsid(psid) || psid === META_PAGE_ID) continue;
            const ts = Number(ev.timestamp);
            const at = Number.isFinite(ts) && ts > 0 ? Math.min(ts, now) : now;
            const message = obj(ev.message);
            const postback = obj(ev.postback);
            const referral = obj(ev.referral) ?? obj(postback?.referral) ?? obj(message?.referral);
            const ref = str(referral?.ref);
            if (message) {
               if (message.is_echo) continue;
               const text = str(message.text);
               // A message can carry the link's referral too; the typed text is what Meta lets us read back.
               const codes = extractMessengerCodes(text);
               if (!text && !ref) continue;
               out.push({
                  lane,
                  kind: 'message',
                  psid,
                  mid: str(message.mid),
                  text,
                  ref,
                  codes: codes.length ? codes : extractMessengerCodes(ref),
                  at
               });
            } else if (ref) {
               out.push({
                  lane,
                  kind: postback ? 'postback' : 'referral',
                  psid,
                  mid: null,
                  text: null,
                  ref,
                  codes: extractMessengerCodes(ref),
                  at
               });
            }
            if (out.length >= MAX_EVENTS) return out;
         }
      }
   }
   return out;
};

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

// Compare without leaking where the first difference is.
const sameText = (a: string, b: string) => {
   if (a.length !== b.length) return false;
   let diff = 0;
   for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
   return diff === 0;
};

/**
 * Meta signs every webhook post: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret).
 * False for a missing secret, a missing header or a mismatch.
 */
export const verifyMetaSignature = async (rawBody: string, header: string | null | undefined, appSecret: string): Promise<boolean> => {
   const given = (header ?? '').trim().toLowerCase();
   if (!appSecret || !given.startsWith('sha256=')) return false;
   const enc = new TextEncoder();
   const key = await crypto.subtle.importKey('raw', enc.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
   return sameText(`sha256=${hex(mac)}`, given);
};

/** What the Graph API says about a message id we were told about. */
export type MessageReadBack = { fromId: string | null; fromName: string | null; text: string | null };

/**
 * The codes we may act on for one typed message: only those Meta itself confirms were sent by that person
 * (read back by message id), never what the webhook post claims. Empty when the read-back doesn't match.
 */
export const confirmedTypedCodes = (ev: MetaInboundEvent, readBack: MessageReadBack | null): string[] => {
   if (ev.kind !== 'message' || !readBack || readBack.fromId !== ev.psid) return [];
   return extractMessengerCodes(readBack.text);
};

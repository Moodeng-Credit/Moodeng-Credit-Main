import { extractMessengerCodes } from './messengerCodes.ts';

// Parse SendPulse chatbot webhooks (Bot settings → Webhooks) into what sendpulse-events acts on.
//
// SendPulse posts one event or an array of them, shaped roughly like:
//   { service: 'messenger', title: 'new_subscriber' | 'incoming_message' | …,
//     bot: { id, external_id, name, url },
//     contact: { id, name, username, last_message, variables: { mdng_code, … }, … },
//     info: { … the raw message … }, date: <ms> }
// The exact field set isn't fully documented, so everything here is optional and defensive: we only
// need the contact id, whether the person (not the bot) did something, and any MDNG code in it.

export type SendPulseEvent = {
   title: string;
   // Which of our SendPulse bots it came from: the Facebook Page (Messenger) or @moodeng.credit (TikTok).
   channel: 'messenger' | 'tiktok';
   botId: string | null;
   // The Facebook Page id SendPulse reports as the bot's "external_id".
   pageId: string | null;
   contactId: string | null;
   contactName: string | null;
   codes: string[];
   // Only the codes in what they sent (not the mdng_code their link saved on the contact). That saved
   // code stays on the contact forever, so it must not make every later message look like a code
   // attempt: a linked borrower's "YES" got no cash-out steps because of it (2026-11-25).
   typedCodes: string[];
   at: number;
   // A subscribe or a message FROM the person — never the bot's own outgoing messages.
   fromPerson: boolean;
   // What they typed (incoming messages only), whether they sent a photo/file, and whether it was a
   // tap on a bot button (Get Started, a flow's button) rather than something they wrote.
   text: string | null;
   hasAttachment: boolean;
   // Photos they sent: Messenger's image URLs (fbcdn, they expire — download straight away).
   imageUrls: string[];
   // Videos they sent (type "video", payload.url) — the shape Messenger's own webhook uses. SendPulse has
   // not been seen delivering one yet (UNVERIFIED until a live test); an unknown shape leaves this empty.
   videoUrls: string[];
   // Files they sent (type "file": a PDF statement…), same kind of URL. Only proof-of-income intake reads them.
   fileUrls: string[];
   isButtonTap: boolean;
   // A tap on a menu / card button (a postback: the ☰ menu, Get Started, a flow's button) — not a quick
   // reply, whose tap arrives as the button's text.
   isPostback: boolean;
   // The parts of the raw event worth keeping for debugging (info + contact.last_message), trimmed.
   payload: Json | null;
   // Meta's own message id (SendPulse forwards it as channel_data.message.mid, or channel_data.message_id
   // for button taps). Read from the raw event: the kept payload is cut short for long messages.
   mid: string | null;
};

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const asString = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

// SendPulse's `date` is documented in milliseconds; accept seconds too, and fall back to "now".
const eventTime = (v: unknown, now: number) => {
   const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
   if (!Number.isFinite(n) || n <= 0) return now;
   const ms = n > 1e12 ? n : n * 1000;
   // A redelivered event can be old; one from the future is a clock problem — clamp to now.
   return Math.min(ms, now);
};

// Not the person reaching out: the bot's/operator's own messages, leaving, blocking, link redirects.
const NOT_FROM_PERSON = /outgoing|outbound|operator|bot_message|unsubscri|block|redirect|chat_open|open_chat|live_chat/i;
const FROM_PERSON = /subscri|incoming|message/i;

const PAYLOAD_MAX_CHARS = 4000;
/**
 * Photos kept from one message. It was 6: a borrower sent 17 bank screenshots in one message and 11 were dropped without
 * a word (2026-12-23). The same number as messengerPhotoIntake.MAX_FILES and the income_documents trigger.
 */
export const MAX_MESSAGE_PHOTOS = 30;
const MAX_MESSAGE_FILES = 10;
// Messenger's 👍 like: small, medium, large.
const LIKE_STICKERS = new Set(['369239263222822', '369239343222814', '369239383222810']);

// The person's message. SendPulse doesn't document Messenger's shape; its examples put the platform
// message under info.message.channel_data.message (WhatsApp) and the latest text on
// contact.last_message, so read those, most specific first.
const readMessage = (e: Json, contact: Json | null, incoming: boolean) => {
   const info = asObject(e.info);
   const message = asObject(info?.message);
   const channelData = asObject(message?.channel_data);
   const platform = asObject(channelData?.message) ?? channelData;
   const lastMessage = contact?.last_message;
   const text =
      asString(platform?.text) ??
      asString(asObject(platform?.text)?.body) ??
      asString(message?.text) ??
      (incoming && typeof lastMessage === 'string' ? asString(lastMessage) : null);
   const attachments = platform?.attachments ?? message?.attachments;
   // A button or ☰ menu tap: Messenger puts it under channel_data.message.postback.
   const isPostback = Boolean(platform?.postback || channelData?.postback || message?.postback || info?.postback);
   const isButtonTap = Boolean(platform?.quick_reply) || isPostback;
   const list = (Array.isArray(attachments) ? attachments : []).map((a) => asObject(a));
   // Stickers come as type "image" with payload.sticker_id — the 👍 like button is one (369239263222822 and
   // its bigger sizes). Never a photo: a 👍 to a call reminder became "Got your screenshot ✅" (2026-11-25).
   const isSticker = (a: Json | null) => !!a && asString(asObject(a.payload)?.sticker_id) !== null;
   const stickers = list.filter(isSticker);
   const isLike = stickers.some((a) => LIKE_STICKERS.has(asString(asObject(a!.payload)?.sticker_id) ?? ''));
   const others = list.filter((a) => !isSticker(a));
   const imageUrls = others
      .filter((a) => a && /image/i.test(asString(a.type) ?? ''))
      .map((a) => asString(asObject(a!.payload)?.url))
      .filter((u): u is string => !!u && /^https:\/\//.test(u))
      .slice(0, MAX_MESSAGE_PHOTOS);
   const videoUrls = others
      .filter((a) => a && /video/i.test(asString(a.type) ?? ''))
      .map((a) => asString(asObject(a!.payload)?.url))
      .filter((u): u is string => !!u && /^https:\/\//.test(u))
      .slice(0, 2);
   const fileUrls = others
      .filter((a) => a && asString(a.type) === 'file')
      .map((a) => asString(asObject(a!.payload)?.url))
      .filter((u): u is string => !!u && /^https:\/\//.test(u))
      .slice(0, MAX_MESSAGE_FILES);
   // A like counts as a typed 👍 (so "ok"-style handlers answer it); other stickers stay an attachment.
   return {
      // (contact.last_message for a sticker is no text of theirs, so the like wins over it.)
      text: isLike && !others.length && !(asString(platform?.text) ?? asString(message?.text)) ? '👍' : text,
      hasAttachment: others.length > 0 || (stickers.length > 0 && !isLike),
      imageUrls,
      videoUrls,
      fileUrls,
      isButtonTap,
      isPostback
   };
};

const trimPayload = (e: Json, contact: Json | null): Json | null => {
   const kept = { info: e.info ?? null, last_message: contact?.last_message ?? null };
   const raw = JSON.stringify(kept);
   return raw.length <= PAYLOAD_MAX_CHARS ? kept : { truncated: raw.slice(0, PAYLOAD_MAX_CHARS) };
};

const metaMid = (e: Json): string | null => {
   const channelData = asObject(asObject(asObject(e.info)?.message)?.channel_data);
   const mid = asString(asObject(channelData?.message)?.mid) ?? asString(channelData?.message_id);
   return mid && /^[A-Za-z0-9_.\-]{8,400}$/.test(mid) ? mid : null;
};

export const parseSendPulseEvents = (body: unknown, now = Date.now()): SendPulseEvent[] => {
   const list = Array.isArray(body) ? body : body ? [body] : [];
   return list.flatMap((raw) => {
      const e = asObject(raw);
      if (!e) return [];
      const title = asString(e.title) ?? asString(e.event) ?? '';
      const service = asString(e.service);
      if (service && !/messenger|facebook|tiktok/i.test(service)) return [];
      const channel = service && /tiktok/i.test(service) ? 'tiktok' : 'messenger';
      const bot = asObject(e.bot);
      const contact = asObject(e.contact);
      const variables = asObject(contact?.variables);
      const fromPerson = !NOT_FROM_PERSON.test(title) && (title === '' || FROM_PERSON.test(title));
      // Codes only count when the person sent them (or their link set mdng_code on the contact).
      const incoming = fromPerson && /incoming|message/i.test(title) && !/subscri/i.test(title);
      const message = incoming ? readMessage(e, contact, true) : { text: null, hasAttachment: false, imageUrls: [] as string[], videoUrls: [] as string[], fileUrls: [] as string[], isButtonTap: false, isPostback: false };
      const sentSources = fromPerson ? [JSON.stringify(contact?.last_message ?? ''), JSON.stringify(e.info ?? '')] : [];
      const codeSources = fromPerson ? [...sentSources, asString(variables?.mdng_code)] : [];
      return [
         {
            title,
            channel,
            botId: asString(bot?.id),
            pageId: asString(bot?.external_id),
            contactId: asString(contact?.id),
            contactName: asString(contact?.name),
            codes: [...new Set(codeSources.flatMap((s) => extractMessengerCodes(s)))],
            typedCodes: [...new Set(sentSources.flatMap((s) => extractMessengerCodes(s)))],
            at: eventTime(e.date, now),
            fromPerson,
            ...message,
            payload: incoming ? trimPayload(e, contact) : null,
            mid: incoming ? metaMid(e) : null
         }
      ];
   });
};

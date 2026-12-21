// The bot handlers on what Meta sends our own app (sendpulse-events?meta=1), not only on what SendPulse
// forwards. Step 1 of moving Messenger off SendPulse; see migration 20261214050000_messenger_own_inbound.sql
// for the switch (telegram_bot_settings.messenger_own_inbound) and why one route must own each message.
//
// HOW A MESSAGE IS TRUSTED. The webhook URL is public. Before a handler runs (a handler can answer about a
// cash-out, book a call, open a ticket, file an income document) the message must be Meta's: either the
// post's signature was checked (app secret in the vault), or the Graph API, asked by message id, says that
// person sent it. Shadow mode only records ids, so it needs neither.
//
// ONE SHAPE. SendPulse forwards Meta's own message object under info.message.channel_data.message. We wrap
// what Meta sends us the same way and run it through the same parser, so both routes produce the same event
// (stickers, likes, quick replies, attachments) and store the same payload.

import { isMetaPsid, type MessageReadBack } from './metaInbound.ts';
import { META_PAGE_ID } from './metaMessenger.ts';

export type OwnInboundMode = 'off' | 'shadow' | 'test' | 'backstop' | 'on';

/** telegram_bot_settings.messenger_own_inbound, as stored (plain or JSON-quoted). Anything unknown is off. */
export const ownInboundMode = (value: unknown): OwnInboundMode => {
   const v = String(value ?? '')
      .replace(/"/g, '')
      .trim()
      .toLowerCase();
   return v === 'shadow' || v === 'test' || v === 'backstop' || v === 'on' ? v : 'off';
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

/** One message a person sent the Page, as Meta posted it. */
export type MetaMessage = {
   lane: 'messaging' | 'standby';
   psid: string;
   mid: string;
   at: number;
   /** Meta's own message object (text, attachments, quick_reply…), untouched. */
   message: Json;
};

const MAX_MESSAGES = 20;
const MID = /^[A-Za-z0-9_.\-]{8,400}$/;

/** Messages from people (never the Page's echoes, reads, deliveries or reactions), with a usable message id. */
export const metaMessages = (body: unknown, now = Date.now()): MetaMessage[] => {
   const out: MetaMessage[] = [];
   const root = obj(body);
   if (root?.object !== 'page') return out;
   for (const rawEntry of Array.isArray(root.entry) ? root.entry : []) {
      const entry = obj(rawEntry);
      if (!entry || (str(entry.id) && str(entry.id) !== META_PAGE_ID)) continue;
      for (const lane of ['messaging', 'standby'] as const) {
         for (const rawEvent of Array.isArray(entry[lane]) ? (entry[lane] as unknown[]) : []) {
            const ev = obj(rawEvent);
            const psid = str(obj(ev?.sender)?.id);
            const message = obj(ev?.message);
            const mid = str(message?.mid);
            if (!ev || !message || message.is_echo || !isMetaPsid(psid) || psid === META_PAGE_ID || !mid || !MID.test(mid)) continue;
            const ts = Number(ev.timestamp);
            out.push({ lane, psid, mid, at: Number.isFinite(ts) && ts > 0 ? Math.min(ts, now) : now, message });
            if (out.length >= MAX_MESSAGES) return out;
         }
      }
   }
   return out;
};

/** Meta's message id inside an event SendPulse forwarded (its stored payload), or null. */
export const sendPulseMid = (payload: unknown): string | null => {
   const channelData = obj(obj(obj(obj(payload)?.info)?.message)?.channel_data);
   const mid = str(obj(channelData?.message)?.mid) ?? str(channelData?.message_id);
   return mid && MID.test(mid) ? mid : null;
};

/**
 * Meta's message wrapped the way SendPulse forwards it, for parseSendPulseEvents. `contactId` is the
 * SendPulse contact the PSID is known under (so every handler, send and lookup keeps one kind of id), or
 * the PSID itself for someone SendPulse has never seen.
 */
export const asSendPulseEvent = (m: MetaMessage, contactId: string, name: string | null): Json => ({
   title: 'incoming_message',
   service: 'messenger',
   bot: { external_id: META_PAGE_ID },
   contact: { id: contactId, name, last_message: str(m.message.text) ?? '' },
   date: m.at,
   info: { message: { channel_data: { message: m.message, message_id: m.mid, sender_id: m.psid, recipient_id: META_PAGE_ID } } }
});

/** What to do with one message on our route. */
export type InboundPlan = 'record' | 'handle_now' | 'handle_if_unclaimed_later';

export const planFor = (mode: OwnInboundMode, isTest: boolean): InboundPlan | null => {
   if (mode === 'off') return null;
   if (mode === 'on') return 'handle_now';
   if (mode === 'test') return isTest ? 'handle_now' : 'record';
   if (mode === 'backstop') return 'handle_if_unclaimed_later';
   return 'record';
};

/** How long the backstop gives SendPulse to deliver the same message first. */
export const BACKSTOP_WAIT_MS = 45_000;

export type InboundRoute = { contactId: string; userId: string | null; isTest: boolean };

export type OwnInboundDeps = {
   mode: () => Promise<OwnInboundMode>;
   /** public.messenger_inbound_route */
   route: (psid: string) => Promise<InboundRoute | null>;
   /** public.messenger_inbound_seen(mid, 'meta', claim, psid): true only for the one call that takes it. */
   seen: (mid: string, psid: string, claim: boolean) => Promise<boolean>;
   /** The post's signature against the app secret: 'none' when the secret is not in the vault yet. */
   signature: () => Promise<'ok' | 'bad' | 'none'>;
   /** Graph API read-back of one message id */
   readMessage: (mid: string) => Promise<MessageReadBack | null>;
   /** The handler chain (the same one SendPulse's events go through). */
   handle: (raw: Json) => Promise<void>;
   wait: (ms: number) => Promise<void>;
};

export type OwnInboundOutcome = { mode: OwnInboundMode; messages: number; recorded: number; handled: number; notes: string[] };

/** Run our route for one webhook post. Never throws for one bad message: it is noted and the rest go on. */
export const runOwnInbound = async (body: unknown, deps: OwnInboundDeps): Promise<OwnInboundOutcome> => {
   const outcome: OwnInboundOutcome = { mode: 'off', messages: 0, recorded: 0, handled: 0, notes: [] };
   const messages = metaMessages(body);
   if (!messages.length) return outcome;
   outcome.mode = await deps.mode();
   if (outcome.mode === 'off') return outcome;
   outcome.messages = messages.length;
   let signature: 'ok' | 'bad' | 'none' | null = null;
   for (const m of messages) {
      const tag = `${m.lane} from=${m.psid.slice(0, 4)}…`;
      try {
         const route = await deps.route(m.psid);
         const plan = planFor(outcome.mode, route?.isTest ?? false);
         if (!plan || plan === 'record' || !route) {
            await deps.seen(m.mid, m.psid, false);
            outcome.recorded++;
            continue;
         }
         // Meta's own word that this person sent this message, unless the post was signed. A post whose
         // signature is wrong is not Meta's at all.
         let name: string | null = null;
         signature ??= await deps.signature();
         if (signature === 'bad') {
            outcome.notes.push(`${tag}: bad signature, ignored`);
            continue;
         }
         if (signature !== 'ok') {
            const back = await deps.readMessage(m.mid);
            const sent = str(m.message.text);
            if (!back || back.fromId !== m.psid || (sent !== null && back.text !== null && back.text.trim() !== sent)) {
               outcome.notes.push(`${tag}: not confirmed by Meta, ignored`);
               continue;
            }
            name = back.fromName;
         }
         if (plan === 'handle_if_unclaimed_later') {
            await deps.seen(m.mid, m.psid, false);
            await deps.wait(BACKSTOP_WAIT_MS);
         }
         if (!(await deps.seen(m.mid, m.psid, true))) {
            outcome.recorded++;
            continue;
         }
         await deps.handle(asSendPulseEvent(m, route.contactId, name));
         outcome.handled++;
         outcome.notes.push(`${tag}: handled`);
      } catch (err) {
         outcome.notes.push(`${tag}: failed (${err instanceof Error ? err.message : String(err)})`);
      }
   }
   return outcome;
};

// deno-lint-ignore no-explicit-any
type Svc = any;

/** The switch, read once per call site. */
export const readOwnInboundMode = async (svc: Svc): Promise<OwnInboundMode> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_inbound').maybeSingle();
   return ownInboundMode(data?.value);
};

/** What the SendPulse route does with one event, given the switch. Pure. */
export type SendPulseSide = 'handle' | 'claim_then_handle' | 'record_and_handle' | 'yield';

/**
 * - off, or no Meta message id (subscribes; those reach us from SendPulse only): handle, as ever.
 * - shadow: record for the comparison and handle. Shadow never skips anything.
 * - test: a test account's message is left to our route (so the test proves our route, not a race);
 *   everyone else is recorded and handled.
 * - backstop, on: take the message first; skip it if our route already has.
 */
export const sendPulseSide = (mode: OwnInboundMode, mid: string | null, isTestAccount: boolean): SendPulseSide => {
   if (mode === 'off' || !mid) return 'handle';
   if (mode === 'shadow') return 'record_and_handle';
   if (mode === 'test') return isTestAccount ? 'yield' : 'record_and_handle';
   return 'claim_then_handle';
};

/**
 * The SendPulse route's side of "one owner per message": true when it may handle this event.
 * `isTestAccount` is only asked in test mode.
 */
export const sendPulseMayHandle = async (svc: Svc, mode: OwnInboundMode, mid: string | null, isTestAccount: () => Promise<boolean>): Promise<boolean> => {
   if (mode === 'off' || !mid) return true;
   const side = sendPulseSide(mode, mid, mode === 'test' ? await isTestAccount().catch(() => false) : false);
   const { data, error } = await svc.rpc('messenger_inbound_seen', { p_mid: mid, p_source: 'sendpulse', p_claim: side !== 'yield', p_psid: null });
   // The table failing must never stop SendPulse's route: it is the one that works today.
   if (error) {
      console.error('[own-inbound] claim failed, SendPulse route goes on', error.message);
      return true;
   }
   if (side === 'yield') return false;
   if (side === 'record_and_handle') {
      if (data !== true) console.warn('[own-inbound] shadow: this message id was already taken (handled anyway)');
      return true;
   }
   return data === true;
};

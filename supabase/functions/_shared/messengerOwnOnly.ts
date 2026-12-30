// Messenger with no SendPulse at all (switch telegram_bot_settings.messenger_no_sendpulse, off by default;
// migration 20261220120000_messenger_no_sendpulse.sql). WhatsApp and TikTok are not touched.
//
// Until now every Messenger send asked SendPulse about the person first: unsubscribed? disabled? when did they
// last write? With the switch on, those answers come from our own tables and the message goes straight to
// Meta from our own app (messengerDirect.ts). _shared/sendpulse.ts asks this file first, in the two places
// everything goes through: sendMessengerMessage (a send) and getMessengerContact (the ~15 callers that look
// at the person before deciding which channel to use).
//
//   'off'   nothing here runs.
//   'test'  only a person whose accounts are ALL test accounts.
//   'on'    everyone, and nothing in the Messenger code calls SendPulse.
//
// WHAT WE KNOW OURSELVES (public.messenger_own_contact):
//   - their Facebook id (PSID): without it nothing can be sent ('no_psid'; the caller's other channels run);
//   - ghosted (/ghost, users.ghosted_at): never messaged;
//   - our own stop flag (messenger_contacts.stopped_at): no messages until they next write to us;
//   - when they last wrote or tapped (messenger_contacts.last_seen_at): Meta's 24-hour rule.
//
// THE 24-HOUR RULE, the same shape as before: clearly outside it (over 25 hours by our record) we do not send;
// near the edge, or with no date on record, we send and Meta decides. Our record can only be older than
// Meta's (a tap or reaction we never saw), never newer, so a wrong "closed" is the only possible mistake and
// the 25 hours keep it rare. A reply a person on the team typed gets Meta's HUMAN_AGENT tag past 24 hours
// (up to 7 days); Meta has NOT approved that tag for our app yet, so such a reply is refused until it does.

import { type DirectContent, type DirectSendResult, envServiceClient, sendMessengerDirect } from './messengerDirect.ts';
import { isMetaPsid } from './metaInbound.ts';
import { readPageProfileName } from './metaMessenger.ts';
import { claimSame, releaseSame } from './sameMessage.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type NoSendPulseMode = 'off' | 'test' | 'on';

/** telegram_bot_settings.messenger_no_sendpulse, as stored (plain or JSON-quoted). Anything unknown is off. */
export const noSendPulseMode = (value: unknown): NoSendPulseMode => {
   const v = String(value ?? '')
      .replace(/"/g, '')
      .trim()
      .toLowerCase();
   return v === 'test' || v === 'on' ? v : 'off';
};

/** One person as our own tables know them. */
export type OwnContact = {
   psid: string | null;
   /** Accounts with this id on file, and whether every one of them is a test account. */
   accounts: number;
   allTest: boolean;
   ghosted: boolean;
   name: string | null;
   lastSeenAt: string | null;
   stoppedAt: string | null;
   lastOutAt: string | null;
   teamTypedAt: string | null;
};

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** public.messenger_own_contact's answer. Null when it is not an object (the lookup failed). Pure. */
export const ownContactFromRow = (row: unknown): OwnContact | null => {
   if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
   const r = row as Record<string, unknown>;
   const psid = text(r.psid);
   return {
      psid: isMetaPsid(psid) ? psid : null,
      accounts: Number(r.accounts) > 0 ? Number(r.accounts) : 0,
      allTest: r.all_test === true,
      ghosted: r.ghosted === true,
      name: text(r.facebook_name),
      lastSeenAt: text(r.last_seen_at),
      stoppedAt: text(r.stopped_at),
      lastOutAt: text(r.last_out_at),
      teamTypedAt: text(r.team_typed_at)
   };
};

/** Does the switch cover this person? Pure. */
export const coveredBy = (mode: NoSendPulseMode, who: { accounts: number; allTest: boolean }): boolean =>
   mode === 'on' || (mode === 'test' && who.accounts > 0 && who.allTest);

/**
 * Never message them: ghosted, or our stop flag is set and they have not written to us since. (SendPulse
 * worked the same way: someone who unsubscribed and later wrote again was active again.) Pure.
 */
export const isStopped = (c: Pick<OwnContact, 'ghosted' | 'stoppedAt' | 'lastSeenAt'>): boolean => {
   if (c.ghosted) return true;
   const stopped = Date.parse(c.stoppedAt ?? '');
   if (Number.isNaN(stopped)) return false;
   const seen = Date.parse(c.lastSeenAt ?? '');
   return Number.isNaN(seen) || seen <= stopped;
};

const HOUR = 60 * 60 * 1000;
const INSIDE_MS = 24 * HOUR;
// Past this our record says Meta will refuse: do not try.
const CLEARLY_CLOSED_MS = 25 * HOUR;
// Meta's HUMAN_AGENT window: 7 days after their last message, an hour short like the SendPulse one.
const HUMAN_AGENT_MS = (7 * 24 - 1) * HOUR;

export type OwnSendPlan = { send: true; humanAgent: boolean } | { send: false; reason: 'unsubscribed' | 'no_psid' | 'send_failed' | 'outside_7_days' };

/**
 * What to do with one send, from our own record alone. The reasons are the ones sendMessengerMessage has
 * always given (callers branch on them), plus 'no_psid' for a linked person whose Facebook id we do not hold.
 * Pure.
 */
export const planOwnSend = (c: OwnContact, humanAgent: boolean, now = Date.now()): OwnSendPlan => {
   if (isStopped(c)) return { send: false, reason: 'unsubscribed' };
   if (!isMetaPsid(c.psid)) return { send: false, reason: 'no_psid' };
   const last = Date.parse(c.lastSeenAt ?? '');
   // No date on record is never "closed": Meta decides.
   if (Number.isNaN(last)) return { send: true, humanAgent: false };
   const age = now - last;
   // Inside 24 hours a human reply goes out as a plain reply: the tag is only for after it.
   if (age < INSIDE_MS) return { send: true, humanAgent: false };
   if (humanAgent) return age < HUMAN_AGENT_MS ? { send: true, humanAgent: true } : { send: false, reason: 'outside_7_days' };
   return age <= CLEARLY_CLOSED_MS ? { send: true, humanAgent: false } : { send: false, reason: 'send_failed' };
};

/**
 * Our own record in the shape SendPulse's contact has, so every caller that reads a contact (window checks,
 * the Facebook name, the profile check's channel_data.id) keeps working unchanged. status: 1 active,
 * 2 stopped by our flag, 3 ghosted. Pure.
 */
export const ownContactAsSendPulse = (id: string, c: OwnContact) => ({
   id,
   status: c.ghosted ? 3 : isStopped(c) ? 2 : 1,
   last_activity_at: c.lastSeenAt,
   unsubscribed_at: null,
   channel_data: { ...(c.psid ? { id: c.psid } : {}), ...(c.name ? { name: c.name } : {}) }
});

export type OwnSendResult = { ok: true; skipped?: 'said_already' } | { ok: false; reason: string };

export type OwnOnlyDeps = {
   mode: () => Promise<NoSendPulseMode>;
   /** public.messenger_own_contact. Null = the lookup failed. */
   contact: (id: string) => Promise<OwnContact | null>;
   send: (psid: string, content: DirectContent) => Promise<DirectSendResult>;
   /** sameMessage.ts: may this one go out, or do they have it already? Asked once for the text and the card together. */
   claim?: (psid: string, content: DirectContent) => Promise<'send' | 'same'>;
   release?: (psid: string, content: DirectContent) => Promise<void>;
   /** Their Facebook name from Meta, for someone we hold no name for. */
   profileName: (psid: string) => Promise<string | null>;
   /** telegram_bot_settings.messenger_echoes_since: set once Meta's echoes reach us. Null = not yet. */
   echoesSince: () => Promise<string | null>;
};

/**
 * One send with no SendPulse. Null = the switch does not cover this person (the old path sends it). With the
 * switch 'on' the answer is always final: a lookup that fails is a failed send, never a SendPulse call.
 */
export const ownOnlySendWith = async (deps: OwnOnlyDeps, contactId: string, content: DirectContent): Promise<OwnSendResult | null> => {
   const mode = await deps.mode();
   if (mode === 'off') return null;
   const who = await deps.contact(contactId);
   if (!who) return mode === 'on' ? { ok: false, reason: 'send_failed' } : null;
   if (!coveredBy(mode, who)) return null;
   const plan = planOwnSend(who, Boolean(content.humanAgent));
   if (!plan.send) {
      console.log(`[own-only] not sent (${plan.reason}): last wrote ${who.lastSeenAt ?? 'never on record'}${who.psid ? '' : ', no Facebook id on file'}`);
      return { ok: false, reason: plan.reason };
   }
   const psid = who.psid as string;
   // 'ok', not a failure: they have it in the chat, so no caller should try another way or try again.
   if ((await deps.claim?.(psid, content)) === 'same') return { ok: true, skipped: 'said_already' };
   const sent = await deps.send(psid, { ...content, humanAgent: plan.humanAgent });
   // Only when Meta said no to the first part. After a timeout, or when the text went out and the card did not, they may have it.
   if (!sent.ok && sent.refused === true && !sent.sentParts) await deps.release?.(psid, content);
   if (!sent.ok) console.log(`[own-only] Meta did not take it${plan.humanAgent ? ' (human reply past 24h: the HUMAN_AGENT tag is not approved for our app yet)' : ''}`);
   return sent.ok ? { ok: true } : { ok: false, reason: 'send_failed' };
};

export type OwnContactShape = ReturnType<typeof ownContactAsSendPulse>;

/**
 * The person as a contact, from our own record. Undefined = the switch does not cover them (ask SendPulse);
 * null = covered, but we could not read our own record. Someone we hold no name for is looked up at Meta.
 */
export const ownOnlyContactWith = async (deps: OwnOnlyDeps, contactId: string): Promise<OwnContactShape | null | undefined> => {
   const mode = await deps.mode();
   if (mode === 'off') return undefined;
   const who = await deps.contact(contactId);
   if (!who) return mode === 'on' ? null : undefined;
   if (!coveredBy(mode, who)) return undefined;
   const name = who.name ?? (who.psid ? await deps.profileName(who.psid).catch(() => null) : null);
   return ownContactAsSendPulse(contactId, { ...who, name });
};

/** Is this person covered by the switch? False when it is off or the lookup fails in 'test'. */
export const ownOnlyCoversWith = async (deps: OwnOnlyDeps, contactId: string): Promise<boolean> => {
   const mode = await deps.mode();
   if (mode === 'off') return false;
   if (mode === 'on') return true;
   const who = await deps.contact(contactId);
   return Boolean(who) && coveredBy(mode, who as OwnContact);
};

/**
 * When the Page last sent them anything, and when a person on the team last typed to them, from Meta's echoes.
 * `covered: false` = ask SendPulse as before. `typedAt` undefined = echoes do not reach us yet, so we cannot
 * tell: the booking and proof-of-income bots then stay out of the way, as they do when SendPulse's chat log
 * cannot be read.
 */
export type OwnOutgoing = { covered: false } | { covered: true; lastOutAt: number | null; typedAt: number | null | undefined };
export const ownOutgoingWith = async (deps: OwnOnlyDeps, contactId: string): Promise<OwnOutgoing> => {
   const mode = await deps.mode();
   if (mode === 'off') return { covered: false };
   const who = await deps.contact(contactId);
   if (!who) return mode === 'on' ? { covered: true, lastOutAt: null, typedAt: undefined } : { covered: false };
   if (!coveredBy(mode, who)) return { covered: false };
   const ms = (iso: string | null) => {
      const t = Date.parse(iso ?? '');
      return Number.isNaN(t) ? null : t;
   };
   const since = await deps.echoesSince().catch(() => null);
   return { covered: true, lastOutAt: ms(who.lastOutAt), typedAt: since ? ms(who.teamTypedAt) : undefined };
};

// ---------------------------------------------------------------------------------------------------
// The real wiring: the function's own service-role client. Tests swap it with setOwnOnlyDepsForTest.

// The switch, kept for a minute so a burst of sends reads it once.
let modeCache: { mode: NoSendPulseMode; at: number } | null = null;
const MODE_TTL_MS = 60_000;

export const readNoSendPulseMode = async (svc: Svc): Promise<NoSendPulseMode> => {
   if (modeCache && Date.now() - modeCache.at < MODE_TTL_MS) return modeCache.mode;
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_no_sendpulse').maybeSingle();
   // A failed read is 'off' (the path that works today) and is not remembered.
   if (error) return 'off';
   const mode = noSendPulseMode((data as { value?: string } | null)?.value);
   modeCache = { mode, at: Date.now() };
   return mode;
};

export const readOwnContact = async (svc: Svc, contactId: string): Promise<OwnContact | null> => {
   const { data, error } = await svc.rpc('messenger_own_contact', { p_id: contactId });
   if (error) {
      console.error('[own-only] contact lookup failed', error.message);
      return null;
   }
   return ownContactFromRow(data);
};

export const ownOnlyDeps = (svc: Svc): OwnOnlyDeps => ({
   mode: () => readNoSendPulseMode(svc),
   contact: (id) => readOwnContact(svc, id),
   send: (psid, content) => sendMessengerDirect(svc, psid, content),
   claim: (psid, content) => claimSame(svc, psid, content),
   release: (psid, content) => releaseSame(svc, psid, content),
   profileName: (psid) => readPageProfileName(svc, psid),
   echoesSince: async () => {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_echoes_since').maybeSingle();
      return text((data as { value?: string } | null)?.value);
   }
});

let depsForTest: OwnOnlyDeps | null = null;
/** Tests only: stand-in wiring (null puts the real one back). */
export const setOwnOnlyDepsForTest = (deps: OwnOnlyDeps | null) => {
   depsForTest = deps;
   modeCache = null;
};

// Null when the function has no service-role client to read with: then nothing here runs. One client per
// running function: this is asked on every send and every contact read.
let realDeps: OwnOnlyDeps | null = null;
const deps = async (): Promise<OwnOnlyDeps | null> => {
   if (depsForTest) return depsForTest;
   if (realDeps) return realDeps;
   const svc = await envServiceClient();
   realDeps = svc ? ownOnlyDeps(svc) : null;
   return realDeps;
};

/** See ownOnlySendWith. Never throws: with the switch on, an error is a failed send, not a SendPulse call. */
export const ownOnlySend = async (contactId: string, content: DirectContent): Promise<OwnSendResult | null> => {
   let d: OwnOnlyDeps | null = null;
   try {
      d = await deps();
      return d ? await ownOnlySendWith(d, contactId, content) : null;
   } catch (err) {
      console.error('[own-only] send threw', err instanceof Error ? err.message : err);
      const mode = d ? await d.mode().catch(() => 'off' as const) : 'off';
      return mode === 'on' ? { ok: false, reason: 'send_failed' } : null;
   }
};

/** See ownOnlyContactWith. Never throws. */
export const ownOnlyContact = async (contactId: string): Promise<OwnContactShape | null | undefined> => {
   try {
      const d = await deps();
      return d ? await ownOnlyContactWith(d, contactId) : undefined;
   } catch (err) {
      console.error('[own-only] contact threw', err instanceof Error ? err.message : err);
      return undefined;
   }
};

/** See ownOnlyCoversWith. Never throws. */
export const ownOnlyCovers = async (contactId: string): Promise<boolean> => {
   try {
      const d = await deps();
      return d ? await ownOnlyCoversWith(d, contactId) : false;
   } catch {
      return false;
   }
};

/** See ownOutgoingWith. Never throws. */
export const ownOutgoing = async (contactId: string): Promise<OwnOutgoing> => {
   try {
      const d = await deps();
      return d ? await ownOutgoingWith(d, contactId) : { covered: false };
   } catch {
      return { covered: false };
   }
};

/** The switch itself, for code that has no single person to ask about. 'off' when it cannot be read. */
export const currentNoSendPulseMode = async (): Promise<NoSendPulseMode> => {
   try {
      const d = await deps();
      return d ? await d.mode() : 'off';
   } catch {
      return 'off';
   }
};

/** True when SendPulse is out for everyone: nothing Messenger may call it. */
export const sendPulseGone = async (): Promise<boolean> => (await currentNoSendPulseMode()) === 'on';

// "They read it": Meta's read events on our own app's webhook (sendpulse-events?meta=1), kept so the team can
// see who read our last Messenger message and did not answer (migration 20261220040000_messenger_read_state.sql).
//
// WHAT META SENDS (message_reads, docs read 2026-12-20):
//   { sender: { id: <PSID> }, recipient: { id: <Page> }, timestamp: <when>, read: { watermark: <time> } }
// The watermark is a time, not a message: everything we sent at or before it was read. It reaches our app on
// the `messaging` lane when our app owns the thread and on `standby` while SendPulse does. It only arrives
// once the Page subscription includes `message_reads` (admin-messenger, action menu_subscribe), so nothing
// here runs until then, and nothing from before that day can be asked for afterwards.
//
// A READ IS NOT A MESSAGE. This file is the only place that looks at read events. parseMetaWebhook (codes),
// metaMessages (the bot handlers) and metaPostbacks (the menu) all skip them, so a read never becomes a code,
// a bot reply, a support ticket, or a bump of message_count / last_seen_at.
//
// HOW A POST IS TRUSTED. A read has no message id, so Meta cannot be asked to confirm it the way a typed
// message is. Like a code that came by link (metaLink.ts), it is kept only when the post carries Meta's
// signature and the app secret (META_APP_SECRET) is in the vault to check it. No secret, or a wrong
// signature: nothing is saved.

import { isMetaPsid } from './metaInbound.ts';
import { META_PAGE_ID } from './metaMessenger.ts';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

/** One person's newest read mark in a webhook post. Times are milliseconds. */
export type MetaRead = {
   lane: 'messaging' | 'standby';
   psid: string;
   /** Everything we sent at or before this time was read. Never in the future. */
   watermark: number;
   /** When Meta says the read happened (the event's own timestamp). Never in the future. */
   at: number;
};

const MAX_READS = 50;
// Meta's times are milliseconds (13 digits). A 10-digit value is the same moment in seconds.
const toMs = (v: unknown): number | null => {
   const n = Number(v);
   if (!Number.isFinite(n) || n <= 0) return null;
   return n < 100_000_000_000 ? Math.round(n * 1000) : Math.round(n);
};

/**
 * The read events in one webhook post, both lanes, one per person (their newest watermark). The Page's own
 * echoes, messages, deliveries, reactions and anything not from a person are left out. Pure.
 */
export const parseMetaReads = (body: unknown, now = Date.now()): MetaRead[] => {
   const byPsid = new Map<string, MetaRead>();
   const root = obj(body);
   if (root?.object !== 'page') return [];
   for (const rawEntry of Array.isArray(root.entry) ? root.entry : []) {
      const entry = obj(rawEntry);
      if (!entry || (str(entry.id) && str(entry.id) !== META_PAGE_ID)) continue;
      for (const lane of ['messaging', 'standby'] as const) {
         for (const rawEvent of Array.isArray(entry[lane]) ? (entry[lane] as unknown[]) : []) {
            const ev = obj(rawEvent);
            const read = obj(ev?.read);
            const psid = str(obj(ev?.sender)?.id);
            // An event that also carries a message (an echo above all) is not a read receipt.
            if (!ev || !read || ev.message !== undefined || !isMetaPsid(psid) || psid === META_PAGE_ID) continue;
            const mark = toMs(read.watermark);
            if (mark === null) continue;
            const watermark = Math.min(mark, now);
            const at = Math.min(toMs(ev.timestamp) ?? now, now);
            const known = byPsid.get(psid);
            if (known) {
               if (watermark > known.watermark) byPsid.set(psid, { lane, psid, watermark, at: Math.max(at, known.at) });
               continue;
            }
            if (byPsid.size >= MAX_READS) continue;
            byPsid.set(psid, { lane, psid, watermark, at });
         }
      }
   }
   return [...byPsid.values()];
};

/** What saving one read did: moved the mark forward, changed nothing (not newer), or nobody we know. */
export type ReadSaveResult = 'saved' | 'unchanged' | 'unknown';

export type MetaReadsDeps = {
   /** The post's signature against the app secret: 'none' when the secret is not in the vault. */
   signature: () => Promise<'ok' | 'bad' | 'none'>;
   /** public.messenger_read_seen: keeps the newest mark for a contact we already know. */
   save: (read: MetaRead) => Promise<ReadSaveResult>;
};

export type MetaReadsOutcome = { reads: number; signature: 'ok' | 'bad' | 'none' | 'not_checked'; saved: number; unchanged: number; unknown: number; notes: string[] };

/** Keep the read marks in one webhook post. Never throws for one bad read: it is noted and the rest go on. */
export const runMetaReads = async (body: unknown, deps: MetaReadsDeps): Promise<MetaReadsOutcome> => {
   const outcome: MetaReadsOutcome = { reads: 0, signature: 'not_checked', saved: 0, unchanged: 0, unknown: 0, notes: [] };
   const reads = parseMetaReads(body);
   if (!reads.length) return outcome;
   outcome.reads = reads.length;
   outcome.signature = await deps.signature();
   if (outcome.signature !== 'ok') {
      outcome.notes.push(outcome.signature === 'bad' ? 'signature mismatch: nothing saved' : 'post is unsigned for us (no META_APP_SECRET in the vault): nothing saved');
      return outcome;
   }
   for (const read of reads) {
      try {
         outcome[await deps.save(read)]++;
      } catch (err) {
         outcome.notes.push(`${read.lane} read from=${read.psid.slice(0, 4)}…: failed (${err instanceof Error ? err.message : String(err)})`);
      }
   }
   return outcome;
};

// The events our app asks Meta for on the Page (admin-messenger, action menu_subscribe). Meta replaces the
// whole list, so the six it had on 2026-12-14 stay and `message_reads` is added. `message_echoes` (what the
// Page itself sends, metaEchoes.ts) is what replaces SendPulse's chat log. Changing this list changes
// nothing at Meta until someone runs that action with confirm: true.
export const PAGE_EVENT_FIELDS = [
   'messages',
   'messaging_handovers',
   'standby',
   'message_template_status_update',
   'messaging_postbacks',
   'messaging_referrals',
   'message_reads',
   'message_echoes'
] as const;

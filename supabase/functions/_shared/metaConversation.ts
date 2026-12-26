// A borrower's Messenger thread as Meta itself holds it (our own app reads the Page's conversations),
// turned into what the admin side has so far asked SendPulse for: their Facebook name, when they last
// wrote (the 24h window), and every message they sent. Pure: the Graph call is in metaMessenger.ts
// (readPageConversation). Used behind the switch messenger_own_read; see admin-messenger.

// The fields of a SendPulse contact (sendpulse.ts, SendPulseContact) that the window checks and the name
// helper read. Declared here so this file imports nothing.
export type OwnContact = {
   id: string;
   status: number;
   last_activity_at: string | null;
   unsubscribed_at: null;
   channel_data?: { name?: string };
};

export const SAME_MESSAGE_MS = 2 * 60 * 1000;

// source: Meta's own mark on where a message was typed or sent from ("mobile", "web"), when it gives one.
export type PageMessage = { mid: string; at: string; fromPerson: boolean; text: string | null; source?: string };
// complete: every message Meta holds was read (false when the read stopped at its page limit).
export type PageConversation = { name: string | null; messages: PageMessage[]; complete: boolean };

export type OwnReadMode = 'off' | 'on';
export const ownReadMode = (value: unknown): OwnReadMode => (typeof value === 'string' && value.trim().toLowerCase() === 'on' ? 'on' : 'off');

type GraphMessage = { id?: unknown; created_time?: unknown; from?: { id?: unknown }; message?: unknown; tags?: { data?: Array<{ name?: unknown }> } };

/**
 * Meta's "next page" link as a path our Graph helper can call: the version prefix and the token are taken
 * off (the helper adds its own). The token is not always the last thing in the link, so the link is taken
 * apart, not cut with a pattern. Null for anything that is not a Graph link.
 */
export const graphNextPath = (next: unknown): string | null => {
   if (typeof next !== 'string' || !next) return null;
   try {
      const u = new URL(next);
      if (u.protocol !== 'https:' || u.hostname !== 'graph.facebook.com') return null;
      u.searchParams.delete('access_token');
      const path = u.pathname.replace(/^\/v[\d.]+\//, '').replace(/^\//, '');
      const query = u.searchParams.toString();
      return path ? (query ? `${path}?${query}` : path) : null;
   } catch {
      return null;
   }
};

// One page of Graph messages → ours. Messages with no id or no readable time are dropped.
export const pageMessagesFromGraph = (data: unknown, pageId: string): PageMessage[] => {
   const out: PageMessage[] = [];
   for (const m of (Array.isArray(data) ? data : []) as GraphMessage[]) {
      const mid = typeof m?.id === 'string' ? m.id : '';
      const at = typeof m?.created_time === 'string' ? Date.parse(m.created_time) : NaN;
      if (!mid || Number.isNaN(at)) continue;
      const from = m.from?.id === undefined || m.from?.id === null ? '' : String(m.from.id);
      const tag = (Array.isArray(m.tags?.data) ? m.tags.data : []).map((t) => String(t?.name ?? '')).find((t) => t.startsWith('source:'));
      out.push({
         mid,
         at: new Date(at).toISOString(),
         // No sender on a message: not counted as the person's (it must never open the 24h window by mistake).
         fromPerson: Boolean(from) && from !== pageId,
         text: typeof m.message === 'string' && m.message ? m.message : null,
         ...(tag ? { source: tag.slice('source:'.length) } : {})
      });
   }
   return out;
};

/**
 * What the Page sent in one page of Graph messages (read with their tags): when a person last typed one by hand, and
 * when anything last went out. Meta marks a message typed in the Page inbox or Business Suite on a phone
 * "source:mobile"; ours, sent by code, say "source:web" (checked on the 40 newest chats, 2026-12-25). A message typed on a
 * computer may say "source:web" too: none was seen, so it would not be noticed here.
 * typedAt undefined = there are Page messages but Meta gave no source for any of them, so we can't tell. Pure.
 */
export type PageOutgoing = { typedAt: number | null | undefined; lastOutAt: number | null };
export const pageOutgoingFromGraph = (data: unknown, pageId: string): PageOutgoing => {
   let typedAt: number | null = null;
   let lastOutAt: number | null = null;
   let sourced = false;
   for (const m of (Array.isArray(data) ? data : []) as Array<GraphMessage & { tags?: { data?: Array<{ name?: unknown }> } }>) {
      const at = typeof m?.created_time === 'string' ? Date.parse(m.created_time) : NaN;
      if (Number.isNaN(at) || String(m.from?.id ?? '') !== pageId) continue;
      lastOutAt = Math.max(lastOutAt ?? 0, at);
      const tags = (Array.isArray(m.tags?.data) ? m.tags.data : []).map((t) => String(t?.name ?? ''));
      if (tags.some((t) => t.startsWith('source:'))) sourced = true;
      if (tags.includes('source:mobile')) typedAt = Math.max(typedAt ?? 0, at);
   }
   return { typedAt: lastOutAt !== null && !sourced ? undefined : typedAt, lastOutAt };
};

// The person's name from the thread's participants (everyone who is not the Page).
export const participantName = (participants: unknown, pageId: string): string | null => {
   for (const p of (Array.isArray(participants) ? participants : []) as Array<{ id?: unknown; name?: unknown }>) {
      if (String(p?.id ?? '') !== pageId && typeof p?.name === 'string' && p.name.trim()) return p.name.trim();
   }
   return null;
};

// When the person last wrote, or null when the messages read hold none of theirs.
export const lastPersonMessageAt = (messages: PageMessage[]): string | null => {
   let last: string | null = null;
   for (const m of messages) if (m.fromPerson && (!last || m.at > last)) last = m.at;
   return last;
};

// The thread in the shape the window checks and the name helper already read (a SendPulse contact).
// status 1 (active) with no unsubscribe: Meta has no "unsubscribed" for a Page thread; someone who
// blocked the Page shows up as a failed send, as it does through SendPulse.
export const ownContact = (id: string, convo: PageConversation): OwnContact => ({
   id,
   status: 1,
   last_activity_at: lastPersonMessageAt(convo.messages),
   unsubscribed_at: null,
   channel_data: convo.name ? { name: convo.name } : undefined
});

// What our log already holds for one contact. mid: Meta's message id when the row carries one (every
// message SendPulse forwarded does; old backfill rows and cut-short payloads do not).
export type LoggedMessage = { id: number; kind: string; occurred_at: string; mid: string | null };
export type MetaHistoryPlan = { inserts: PageMessage[]; known: number; matchedByTime: number };

/**
 * Which of the person's messages in Meta's thread are not in our log yet. A message is already there
 * when a row carries its id, or when a row without an id was logged within two minutes of it (each such
 * row stands for one message at most). Running it twice adds nothing the second time.
 */
export const planMetaHistoryRows = (messages: PageMessage[], logged: LoggedMessage[]): MetaHistoryPlan => {
   const knownMids = new Set(logged.map((r) => r.mid).filter(Boolean));
   const open = logged.filter((r) => !r.mid && r.kind === 'message').map((r) => Date.parse(r.occurred_at));
   const plan: MetaHistoryPlan = { inserts: [], known: 0, matchedByTime: 0 };
   // Oldest first, so each id-less row is matched to the nearest message in order.
   const theirs = messages.filter((m) => m.fromPerson).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
   for (const m of theirs) {
      if (knownMids.has(m.mid)) {
         plan.known++;
         continue;
      }
      knownMids.add(m.mid);
      const at = Date.parse(m.at);
      const match = open.findIndex((t) => Math.abs(t - at) <= SAME_MESSAGE_MS);
      if (match >= 0) {
         open.splice(match, 1);
         plan.matchedByTime++;
         continue;
      }
      plan.inserts.push(m);
   }
   return plan;
};

// A backfilled message as a log row's payload: the same places a forwarded message keeps its id, sender
// and text, so everything that reads the log finds them without knowing where the row came from.
export const historyPayload = (m: PageMessage, psid: string, pageId: string) => ({
   title: 'incoming_message',
   service: 'messenger',
   origin: 'meta_history',
   info: { message: { channel_data: { message: { mid: m.mid, ...(m.text ? { text: m.text } : {}) }, message_id: m.mid, sender_id: psid, recipient_id: pageId } } }
});

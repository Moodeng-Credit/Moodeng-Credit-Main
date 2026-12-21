// Facebook's own id (PSID) for a borrower who confirmed Messenger before our log kept the sender of each
// message. Our own app sends by PSID; without one their messages go to SendPulse, which Meta refuses since
// our app became the Page's default (2026-12-14). SendPulse keeps the PSID on the contact (channel_data.id).
// It is saved only when Meta's own copy of that person's chat agrees it is them: a wrong id would send one
// borrower's messages to another, and the one-Facebook-one-account rule reads these rows too.
// When SendPulse no longer has the contact, the id comes from Meta's list of chats by exact, unique name; a name
// alone is never proof, so then a message must match too.
// Pure. Used by admin-messenger, action 'psid_fill'.

import { isMetaPsid } from './metaInbound.ts';
import { type PageConversation, SAME_MESSAGE_MS } from './metaConversation.ts';

export type PsidFillFacts = {
   /** channel_data.id of the SendPulse contact on file, or the one chat at Meta with their exact name */
   psid: string | null;
   /** Where that id came from */
   from: 'contact' | 'name';
   /** Names we hold for them: on the account, and on the SendPulse contact */
   names: Array<string | null | undefined>;
   /** Meta's own thread for that PSID, or null when Meta has none */
   convo: PageConversation | null;
   /** When we logged messages from them (ISO) */
   loggedAt: string[];
   /** Another account, on another contact, already has this PSID */
   heldByOther: boolean;
};

export type PsidFillOutcome = 'save' | 'no_psid' | 'no_thread' | 'held_by_other' | 'not_proven';
export type PsidFillDecision = { outcome: PsidFillOutcome; nameMatches: boolean; timesMatched: number };

const tidy = (name: string | null | undefined) => (name ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

/** One logged message may stand for one of Meta's at most, so a burst can't count twice. */
export const matchedTimes = (loggedAt: string[], convo: PageConversation): number => {
   const theirs = convo.messages.filter((m) => m.fromPerson).map((m) => Date.parse(m.at));
   let hits = 0;
   for (const iso of loggedAt) {
      const at = Date.parse(iso);
      const i = theirs.findIndex((t) => Math.abs(t - at) <= SAME_MESSAGE_MS);
      if (i < 0) continue;
      theirs.splice(i, 1);
      hits++;
   }
   return hits;
};

/**
 * Save only when Meta's thread for this id shows their name or a message at the minute we logged one (people
 * rename themselves on Facebook, so either is enough when the id came from their own contact). An id found by
 * name needs the message: two people can share a name.
 */
export const decidePsidFill = (f: PsidFillFacts): PsidFillDecision => {
   const none = { nameMatches: false, timesMatched: 0 };
   if (!isMetaPsid(f.psid)) return { outcome: 'no_psid', ...none };
   if (!f.convo) return { outcome: 'no_thread', ...none };
   const metaName = tidy(f.convo.name);
   const nameMatches = Boolean(metaName) && f.names.some((n) => tidy(n) === metaName);
   const timesMatched = matchedTimes(f.loggedAt, f.convo);
   if (f.heldByOther) return { outcome: 'held_by_other', nameMatches, timesMatched };
   const proven = timesMatched > 0 || (f.from === 'contact' && nameMatches);
   return { outcome: proven ? 'save' : 'not_proven', nameMatches, timesMatched };
};

/**
 * People with Facebook confirmed for whom we hold no Facebook id: the id on file is SendPulse's, and there is
 * no link row. (Some of them still resolve through the event log; psid_fill reports those as already known.)
 * Pure.
 */
export const missingPsidUserIds = (users: Array<{ id: string; messenger_psid: string | null }>, linkedUserIds: string[]): string[] => {
   const linked = new Set(linkedUserIds);
   return users.filter((u) => Boolean(u.messenger_psid) && !isMetaPsid(u.messenger_psid) && !linked.has(u.id)).map((u) => u.id);
};

/**
 * SendPulse's contact status → our own stop flag's reason (admin-messenger, action stop_import). 2 = they
 * unsubscribed, 3 = disabled. Anything else (1 active, unknown) is not stopped. Pure.
 */
export const stopReasonFor = (status: unknown): 'sendpulse_unsubscribed' | 'sendpulse_disabled' | null => {
   const n = status === null || status === undefined || status === '' ? NaN : Number(status);
   return n === 2 ? 'sendpulse_unsubscribed' : n === 3 ? 'sendpulse_disabled' : null;
};

// Screenshots of the GCash INBOX (its notifications), sent as the GCash history (George, 2027-01-02: "we need to automatically tell them").
// The Inbox shows some payments and the ends of its lines are cut off: bets, bills and QR payments can be missing. So it is no history.
// The reader copies the rows word for word, and the Inbox has its own fixed titles ("Express Send Notification", "GCash Funds Received");
// the real list has none of them. On the 192 papers read line by line in 45 days only real Inbox screens matched.
import { otherAccounts } from './docAccountRows.ts';
import type { Extracted } from './incomeDocChecks.ts';

export const INBOX_FLAG = 'gcash_inbox';
/** The Inbox next to another account's real history in one send: that one still counts. */
export const INBOX_PART_FLAG = 'gcash_inbox_part';

const INBOX_LINE = /\bexpress send notification\b|\bgcash funds received\b|\bbuy load transaction update\b|^you have (?:received|sent|paid)\b.*\bgcash\b/i;
/** One screen of the Inbox shows about eight lines. Fewer is a single message, often proof that they paid us: not for this. */
const MIN_LINES = 5;

type Rows = Pick<Extracted, 'transactions'>;
/** Is this account's list the Inbox: most of its lines, and more than a few. Pure. */
export const isInbox = (x: Rows): boolean => {
   const rows = x.transactions ?? [];
   const hits = rows.filter((t) => INBOX_LINE.test((t.description ?? '').trim())).length;
   return hits >= MIN_LINES && hits >= rows.length * 0.6;
};

/** 'all' = the Inbox is everything they sent, 'part' = it lies next to another account, null = no Inbox. Pure. */
export const inboxIn = (doc: Pick<Extracted, 'transactions' | 'accounts'>): 'all' | 'part' | null => {
   const lists: Rows[] = [doc, ...otherAccounts(doc)].filter((a) => (a.transactions ?? []).length > 0);
   const inbox = lists.filter(isInbox).length;
   return !inbox ? null : inbox === lists.length ? 'all' : 'part';
};

export const INBOX_TEXT: Record<'en' | 'fil', string> = {
   en: 'These are the messages in your GCash Inbox. We need the real list, with all the money in and out. Open GCash and tap Transactions, not Inbox. Tap Load More until you see 30 days. Take a screenshot of every page and send them all.',
   // FIL: native check
   fil: 'Mga message ito sa GCash Inbox mo. Ang kailangan namin ay ang totoong listahan, lahat ng pumasok at lumabas na pera. Buksan ang GCash at i-tap ang Transactions, hindi ang Inbox. I-tap ang Load More hanggang makita ang 30 araw. I-screenshot ang bawat page at i-send lahat.'
};
/** The same when another paper in that send was fine. */
export const INBOX_PART_TEXT: Record<'en' | 'fil', string> = {
   en: `We got your papers, thank you! One thing about your GCash photos. ${INBOX_TEXT.en} The other papers are fine, no need to send those again.`,
   fil: `Natanggap namin ang mga papel mo, salamat! Isang bagay lang tungkol sa GCash photos mo. ${INBOX_TEXT.fil} Ayos na ang iba, hindi na kailangang i-send ulit.`
};

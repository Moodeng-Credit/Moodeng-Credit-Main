import { shortDay } from '@/app/admin/charts/chartModel';
import type { CallRow } from '@/lib/callQueue';

// Admin → Collect: what the team already did about a loan. Every message and talk from that page is one row in
// admin_audit_logs (collectData.ts writes them); this file turns those rows into "Nudged 2 days ago by Emma" and
// "Promised 28 Dec". Pure.

export const CONTACT_ACTIONS = {
   nudge: 'repayment_nudge_sent',
   checkIn: 'repayment_check_in_sent',
   talk: 'repayment_talked'
} as const;

export type TalkOutcome = 'will_pay' | 'cant_pay' | 'no_answer' | 'wrong_number';
export const TALK_OUTCOMES: Array<{ id: TalkOutcome; label: string; words: string }> = [
   { id: 'will_pay', label: 'Reached, will pay', words: 'Reached' },
   { id: 'cant_pay', label: 'Reached, can’t pay now', words: 'Reached, can’t pay now' },
   { id: 'no_answer', label: 'No answer', words: 'No answer' },
   { id: 'wrong_number', label: 'Wrong number', words: 'Wrong number' }
];

export interface Contact {
   at: string;
   loanId: string | null;
   userId: string;
   kind: keyof typeof CONTACT_ACTIONS;
   outcome: TalkOutcome | null;
   promisedOn: string | null;
   note: string | null;
   by: string | null;
}

type Row = Record<string, unknown>;
const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** Saved rows as contacts, newest first. Rows that are not ours are dropped. */
export function readContacts(rows: readonly Row[], names: ReadonlyMap<string, string>): Contact[] {
   const kinds = Object.keys(CONTACT_ACTIONS) as Array<keyof typeof CONTACT_ACTIONS>;
   return rows
      .flatMap((row): Contact[] => {
         const kind = kinds.find((key) => CONTACT_ACTIONS[key] === row.action);
         const userId = str(row.target_user_id);
         const at = str(row.created_at);
         if (!kind || !userId || !at) return [];
         const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Row;
         const day = str(meta.promised_on);
         return [
            {
               at,
               loanId: str(row.target_id),
               userId,
               kind,
               outcome: TALK_OUTCOMES.find((option) => option.id === meta.outcome)?.id ?? null,
               promisedOn: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null,
               note: str(meta.note),
               by: names.get(str(row.actor_user_id) ?? '') ?? null
            }
         ];
      })
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** "just now", "3 hours ago", "2 days ago". */
export function agoWords(at: string, now: number): string {
   const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
   if (minutes < 5) return 'just now';
   if (minutes < 60) return `${minutes} minutes ago`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
   const days = Math.floor(hours / 24);
   return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** "Nudged 2 days ago by emma". */
export function contactWords(contact: Contact, now: number): string {
   const what =
      contact.kind === 'nudge'
         ? 'Nudged'
         : contact.kind === 'checkIn'
           ? 'Checked in'
           : (TALK_OUTCOMES.find((option) => option.id === contact.outcome)?.words ?? 'Talked');
   return `${what} ${agoWords(contact.at, now)}${contact.by ? ` by ${contact.by}` : ''}`;
}

/** The day they said they would pay this loan. The last talk wins; else the call list's own promise. */
export function promiseOf(contacts: readonly Contact[], loanId: string, call: CallRow | undefined): string | null {
   const talk = contacts.find((contact) => contact.loanId === loanId && (contact.outcome === 'will_pay' || contact.outcome === 'cant_pay'));
   return talk ? talk.promisedOn : (call?.promised_on ?? null);
}

/** "Promised 28 Dec", and when that day is over with the loan still open: "Promised 28 Dec, not paid". */
export const promiseWords = (day: string, today: string): string => `Promised ${shortDay(day)}${day < today ? ', not paid' : ''}`;

/** wa.me link for a saved WhatsApp number, or null when there is none. */
export function whatsappLink(number: string | null | undefined): string | null {
   const digits = (number ?? '').replace(/\D/g, '');
   return digits.length >= 8 ? `https://wa.me/${digits}` : null;
}

/** Their Facebook profile when we have the link, else a Facebook people search for their name. */
export function facebookLink(name: string | null | undefined, profileUrl: string | null | undefined): string | null {
   const url = (profileUrl ?? '').trim();
   if (/^https?:\/\/([a-z0-9-]+\.)?(facebook|fb)\.com\//i.test(url)) return url;
   const who = (name ?? '').trim();
   return who ? `https://www.facebook.com/search/people/?q=${encodeURIComponent(who)}` : null;
}

import type { ChatPromise } from '@/app/admin/collect/chatPromises';
import { type Contact, promiseOf, saidNow } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import type { LateChat } from '@/app/admin/home/lateChats';
import type { CallRow } from '@/lib/callQueue';

// Admin → Home, "Late: contact these people": the same late loans as Collect (rowsInBand(book, 'late') in lateBook.ts),
// one line a person, in the order to write to them. Never a second rule for who is late: only the order is made here. Pure.

/** Contacted less than this long ago: they get a little time to answer before they are on top again. */
export const REST_DAYS = 2;

export type ContactStep =
   /** They promised a day, it is over, and the loan is still open. */
   | 'promise-passed'
   /** They wrote to us (or tapped a button) in the last days, after anything we wrote: the moment to answer. */
   | 'wrote'
   /** Nobody wrote to them in the last days. */
   | 'contact'
   /** We just wrote or talked: give them a moment. */
   | 'resting'
   /** Their promised day is still ahead (or today). */
   | 'promised';

export interface LateContact {
   userId: string;
   /** Their late loans, the longest late first. The first one is the one a talk is saved on. */
   loans: BookRow[];
   /** To pay now, on all of them. */
   dollars: number;
   /** Days late of the loan that is late the longest. */
   daysLate: number;
   step: ContactStep;
   /** The day they said they would pay, yyyy-mm-dd. */
   promise: string | null;
   /** What they wrote on Messenger about paying, when that is their last word on it. */
   said: ChatPromise | null;
   /** The last message or talk we saved. Null = none saved, or the read failed: see `contacts` of the activity. */
   last: Contact | null;
   /** A person of the team typed to them on Messenger, and that is newer than anything saved here. */
   typedAt: string | null;
   /** When they wrote to us, only with step 'wrote'. */
   wroteAt: string | null;
   /** Times tried on today's call list. */
   tried: number;
}

export interface LateActivity {
   contacts: Contact[] | null;
   calls: ReadonlyMap<string, CallRow> | null;
   said?: ReadonlyMap<string, ChatPromise> | null;
}

const RANK: Record<ContactStep, number> = { 'promise-passed': 0, wrote: 1, contact: 2, resting: 3, promised: 4 };
const time = (at: string | null | undefined): number => (at ? Date.parse(at) || 0 : 0);

/**
 * Who to write to first: a promise that was not kept, then the ones who just wrote to us, then the ones nobody wrote to,
 * then the ones we just wrote to, then the ones whose promised day is still ahead. In each of them the most recently late first: they are the easiest to get
 * back, and somebody 30 days late does not stand over everyone for weeks. `activity` or `chats` = null: not read (yet). Pure.
 */
export function lateToContact(
   rows: readonly BookRow[],
   activity: LateActivity | null,
   today: string,
   now: number,
   chats: ReadonlyMap<string, LateChat> | null = null
): LateContact[] {
   const byPerson = new Map<string, BookRow[]>();
   for (const row of rows) byPerson.set(row.userId, [...(byPerson.get(row.userId) ?? []), row]);
   return [...byPerson.entries()]
      .map(([userId, theirs]): LateContact => {
         const loans = [...theirs].sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0));
         const mine = activity?.contacts?.filter((contact) => contact.userId === userId) ?? [];
         const last = mine[0] ?? null;
         const promises = loans.flatMap(
            (loan) => promiseOf(mine, loan.loanId, activity?.calls?.get(loan.loanId), activity?.said?.get(loan.loanId)) ?? []
         );
         const said = loans.flatMap((loan) => saidNow(mine, loan.loanId, activity?.said?.get(loan.loanId)) ?? []);
         // With more than one loan: a day that passed comes before a day still ahead.
         const promise = promises.sort()[0] ?? null;
         const chat = chats?.get(userId);
         const typed = time(chat?.typedAt) > time(last?.at);
         const ours = Math.max(time(chat?.typedAt), time(last?.at));
         const fresh = (at: number) => at > 0 && now - at < REST_DAYS * 86_400_000;
         const wrote = time(chat?.wroteAt) > ours && fresh(time(chat?.wroteAt));
         return {
            userId,
            loans,
            dollars: Math.round(loans.reduce((sum, loan) => sum + loan.dueDollars, 0) * 100) / 100,
            daysLate: loans[0].daysLate ?? 0,
            step: promise ? (promise < today ? 'promise-passed' : 'promised') : wrote ? 'wrote' : fresh(ours) ? 'resting' : 'contact',
            promise,
            said: said.sort((a, b) => Date.parse(b.saidAt) - Date.parse(a.saidAt))[0] ?? null,
            last,
            typedAt: typed ? (chat?.typedAt ?? null) : null,
            wroteAt: wrote ? (chat?.wroteAt ?? null) : null,
            tried: loans.reduce((most, loan) => Math.max(most, activity?.calls?.get(loan.loanId)?.tried ?? 0), 0)
         };
      })
      .sort((a, b) => RANK[a.step] - RANK[b.step] || a.daysLate - b.daysLate || b.dollars - a.dollars || a.userId.localeCompare(b.userId));
}

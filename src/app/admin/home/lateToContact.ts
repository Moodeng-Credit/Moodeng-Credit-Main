import { type Contact, promiseOf } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import type { CallRow } from '@/lib/callQueue';

// Admin → Home, "Late: contact these people": the same late loans as Collect (rowsInBand(book, 'late') in lateBook.ts),
// one line a person, in the order to write to them. Never a second rule for who is late: only the order is made here. Pure.

/** Contacted less than this long ago: they get a little time to answer before they are on top again. */
export const REST_DAYS = 2;

export type ContactStep =
   /** They promised a day, it is over, and the loan is still open. */
   | 'promise-passed'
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
   /** The last message or talk we saved. Null = none saved, or the read failed: see `contacts` of the activity. */
   last: Contact | null;
   /** Times tried on today's call list. */
   tried: number;
}

export interface LateActivity {
   contacts: Contact[] | null;
   calls: ReadonlyMap<string, CallRow> | null;
}

const RANK: Record<ContactStep, number> = { 'promise-passed': 0, contact: 1, resting: 2, promised: 3 };

/**
 * Who to write to first: a promise that was not kept, then the ones nobody wrote to, then the ones we just wrote to, then
 * the ones whose promised day is still ahead. In each of them the most recently late first: they are the easiest to get
 * back, and somebody 30 days late does not stand over everyone for weeks. `activity` = null: not read (yet). Pure.
 */
export function lateToContact(rows: readonly BookRow[], activity: LateActivity | null, today: string, now: number): LateContact[] {
   const byPerson = new Map<string, BookRow[]>();
   for (const row of rows) byPerson.set(row.userId, [...(byPerson.get(row.userId) ?? []), row]);
   return [...byPerson.entries()]
      .map(([userId, theirs]): LateContact => {
         const loans = [...theirs].sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0));
         const mine = activity?.contacts?.filter((contact) => contact.userId === userId) ?? [];
         const last = mine[0] ?? null;
         const promises = loans.flatMap((loan) => promiseOf(mine, loan.loanId, activity?.calls?.get(loan.loanId)) ?? []);
         // With more than one loan: a day that passed comes before a day still ahead.
         const promise = promises.sort()[0] ?? null;
         const rested = last ? now - Date.parse(last.at) < REST_DAYS * 86_400_000 : false;
         return {
            userId,
            loans,
            dollars: Math.round(loans.reduce((sum, loan) => sum + loan.dueDollars, 0) * 100) / 100,
            daysLate: loans[0].daysLate ?? 0,
            step: promise ? (promise < today ? 'promise-passed' : 'promised') : rested ? 'resting' : 'contact',
            promise,
            last,
            tried: loans.reduce((most, loan) => Math.max(most, activity?.calls?.get(loan.loanId)?.tried ?? 0), 0)
         };
      })
      .sort((a, b) => RANK[a.step] - RANK[b.step] || a.daysLate - b.daysLate || b.dollars - a.dollars || a.userId.localeCompare(b.userId));
}

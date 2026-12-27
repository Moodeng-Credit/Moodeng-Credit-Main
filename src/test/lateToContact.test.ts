import { describe, expect, it } from 'vitest';

import type { Contact } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import { type LateActivity, lateToContact } from '@/app/admin/home/lateToContact';
import type { CallRow } from '@/lib/callQueue';

// Home, the late people in the order to write to them. Every person here is made up.

const NOW = Date.parse('2026-12-27T05:00:00Z');
const TODAY = '2026-12-27';
const row = (userId: string, daysLate: number, dueDollars = 10, loanId = `loan-${userId}`): BookRow => ({
   loanId,
   trackingId: null,
   userId,
   person: null,
   dueDollars,
   leftDollars: dueDollars,
   dueOn: '2026-12-01',
   daysLate,
   band: '1-3',
   coming: [],
   part: null,
   notCounted: null,
   money: null,
   team: false,
   indonesia: false,
   first: false
});
const contact = (userId: string, hoursAgo: number, more: Partial<Contact> = {}): Contact => ({
   at: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
   loanId: `loan-${userId}`,
   userId,
   kind: 'nudge',
   outcome: null,
   promisedOn: null,
   note: null,
   by: 'emma',
   ...more
});
const promised = (userId: string, day: string, hoursAgo = 72) =>
   contact(userId, hoursAgo, { kind: 'talk', outcome: 'will_pay', promisedOn: day });
const activity = (contacts: Contact[] | null, calls: Array<Partial<CallRow> & { loan_id: string }> = []): LateActivity => ({
   contacts,
   calls: new Map(calls.map((call) => [call.loan_id, call as CallRow]))
});
const order = (rows: BookRow[], act: LateActivity | null) => lateToContact(rows, act, TODAY, NOW).map((person) => person.userId);

describe('who to contact first', () => {
   it('with nothing saved yet: the most recently late first, the 33 days late person last', () => {
      expect(order([row('c', 33), row('a', 2), row('b', 9)], null)).toEqual(['a', 'b', 'c']);
      expect(order([row('c', 33), row('a', 2), row('b', 9)], activity([]))).toEqual(['a', 'b', 'c']);
   });

   it('a broken promise, then nobody wrote, then just written to, then a promise still ahead', () => {
      const rows = [row('ahead', 1), row('rested', 2), row('quiet', 14), row('broken', 20), row('long-ago', 15)];
      const act = activity([
         promised('ahead', '2026-12-29'),
         contact('rested', 20),
         promised('broken', '2026-12-26'),
         contact('long-ago', 49)
      ]);
      const list = lateToContact(rows, act, TODAY, NOW);
      expect(list.map((person) => [person.userId, person.step])).toEqual([
         ['broken', 'promise-passed'],
         ['quiet', 'contact'],
         ['long-ago', 'contact'],
         ['rested', 'resting'],
         ['ahead', 'promised']
      ]);
   });

   it('promised for today is still ahead: the day is not over', () => {
      expect(lateToContact([row('a', 3)], activity([promised('a', TODAY)]), TODAY, NOW)[0].step).toBe('promised');
   });

   it('somebody with two late loans is one person, with both amounts and the longest wait', () => {
      const [person, ...rest] = lateToContact([row('a', 4, 10.1, 'one'), row('a', 12, 20.2, 'two')], null, TODAY, NOW);
      expect(rest).toEqual([]);
      expect(person).toMatchObject({ dollars: 30.3, daysLate: 12 });
      expect(person.loans.map((loan) => loan.loanId)).toEqual(['two', 'one']);
   });

   it('nobody is left out, whatever is known about them', () => {
      const rows = Array.from({ length: 13 }, (_, i) => row(`u${i}`, i + 1));
      for (const act of [null, activity(null), activity([contact('u3', 1), promised('u5', '2026-12-20')])])
         expect(new Set(order(rows, act)).size).toBe(13);
   });

   it('the call list knows a promise and the tries too', () => {
      const [person] = lateToContact(
         [row('a', 3)],
         activity(null, [{ loan_id: 'loan-a', tried: 2, promised_on: '2026-12-20' }]),
         TODAY,
         NOW
      );
      expect(person).toMatchObject({ step: 'promise-passed', promise: '2026-12-20', tried: 2, last: null });
   });
});

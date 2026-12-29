import { describe, expect, it } from 'vitest';

import type { Contact } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import { type LateChat, loadLateChats, readChats } from '@/app/admin/home/lateChats';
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

describe('what happened in the Messenger inbox', () => {
   const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
   const chat = (typed: number | null, wrote: number | null): LateChat => ({
      typedAt: typed == null ? null : ago(typed),
      wroteAt: wrote == null ? null : ago(wrote)
   });
   const who = (chats: Record<string, LateChat>, contacts: Contact[] = []) =>
      lateToContact([row('a', 2), row('b', 5), row('c', 9)], activity(contacts), TODAY, NOW, new Map(Object.entries(chats)));

   it('written to in the inbox: they get two days, then they are back', () => {
      expect(who({ a: chat(3, null) }).map((one) => [one.userId, one.step])).toEqual([
         ['b', 'contact'],
         ['c', 'contact'],
         ['a', 'resting']
      ]);
      expect(who({ a: chat(50, null) })[0]).toMatchObject({ userId: 'a', step: 'contact', typedAt: ago(50) });
   });

   it('they wrote after us: on top, until we answer or two days are over', () => {
      expect(who({ c: chat(10, 1) })[0]).toMatchObject({ userId: 'c', step: 'wrote', wroteAt: ago(1) });
      expect(who({ c: chat(null, 40) })[0]).toMatchObject({ userId: 'c', step: 'wrote' });
      expect(who({ c: chat(1, 10) }).at(-1)).toMatchObject({ userId: 'c', step: 'resting', wroteAt: null });
      expect(who({ c: chat(null, 60) })[0]).toMatchObject({ userId: 'a', step: 'contact' });
      // A talk saved in the admin after their message is an answer too.
      expect(who({ c: chat(null, 10) }, [contact('c', 2)]).at(-1)).toMatchObject({ userId: 'c', step: 'resting' });
   });

   it('the newest of the two is shown: the saved talk or the inbox', () => {
      expect(who({ a: chat(3, null) }, [contact('a', 1)]).at(-1)).toMatchObject({ userId: 'a', typedAt: null });
      expect(who({ a: chat(1, null) }, [contact('a', 3)]).at(-1)).toMatchObject({ userId: 'a', typedAt: ago(1) });
   });

   it('what they promised still counts most', () => {
      expect(who({ a: chat(null, 1) }, [promised('a', '2026-12-29')]).at(-1)).toMatchObject({ userId: 'a', step: 'promised' });
   });

   it('two chats of one person: the newest time of each; nobody asked for = nothing read', async () => {
      const chats = readChats([
         { user_id: 'a', team_typed_at: ago(9), last_seen_at: ago(1) },
         { user_id: 'a', team_typed_at: ago(4), last_seen_at: ago(7) },
         { user_id: null, team_typed_at: ago(1), last_seen_at: ago(1) }
      ]);
      expect([...chats]).toEqual([['a', { typedAt: ago(4), wroteAt: ago(1) }]]);
      expect((await loadLateChats([])).size).toBe(0);
   });
});

import { describe, expect, it, vi } from 'vitest';

import { type ChatPromise, loadChatPromises, readChatPromises, saidWords } from '@/app/admin/collect/chatPromises';
import { type Contact, promiseOf, saidNow } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import { lateToContact } from '@/app/admin/home/lateToContact';
import { isPayAnswerUrl } from '@/lib/analytics/replayMasking';
import type { CallRow } from '@/lib/callQueue';
import { cardSection, FOLLOW_UP_SAMPLE, type FollowUpRow, parseFollowUpBoard, promiseDay, saidLine } from '@/lib/followUpBoard';

// "I will pay on Friday", written on Messenger, on the lists of who owes money. Everybody here is made up.

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: mocks.rpc }) }));

const TODAY = '2026-12-29';
const NOW = Date.parse('2026-12-29T05:00:00Z');
const said = (more: Partial<ChatPromise> = {}): ChatPromise => ({
   kind: 'will_pay',
   day: TODAY,
   words: 'mamaya po 3pm',
   saidAt: '2026-12-29T04:00:00Z',
   ...more
});
const talk = (at: string, outcome: Contact['outcome'], promisedOn: string | null = null): Contact => ({
   at,
   loanId: 'loan-a',
   userId: 'a',
   kind: 'talk',
   outcome,
   promisedOn,
   note: null,
   by: 'emma'
});
const BEFORE = '2026-12-28T04:00:00Z';
const AFTER = '2026-12-29T04:30:00Z';
const call = (day: string | null) => ({ loan_id: 'loan-a', promised_on: day }) as CallRow;

describe('the day that counts', () => {
   it('is the last word: a talk the team saved, or what they wrote', () => {
      expect(promiseOf([], 'loan-a', undefined, said())).toBe(TODAY);
      expect(promiseOf([talk(BEFORE, 'will_pay', '2027-01-05')], 'loan-a', undefined, said())).toBe(TODAY);
      expect(promiseOf([talk(AFTER, 'will_pay', '2027-01-05')], 'loan-a', undefined, said())).toBe('2027-01-05');
      expect(promiseOf([talk(AFTER, 'cant_pay')], 'loan-a', undefined, said())).toBeNull();
      expect(promiseOf([talk(AFTER, 'no_answer')], 'loan-a', undefined, said())).toBe(TODAY);
      expect(saidNow([talk(AFTER, 'will_pay', TODAY)], 'loan-a', said())).toBeNull();
      expect(promiseOf([talk(AFTER, 'will_pay', '2027-01-05')], 'loan-b', undefined, said())).toBe(TODAY);
   });

   it('with no day said, the day they gave before stays; can’t pay or already paid takes it away', () => {
      const before = [talk(BEFORE, 'will_pay', '2027-01-05')];
      expect(promiseOf(before, 'loan-a', undefined, said({ day: null }))).toBe('2027-01-05');
      expect(promiseOf(before, 'loan-a', undefined, said({ kind: 'cant_yet', day: null }))).toBeNull();
      expect(promiseOf(before, 'loan-a', undefined, said({ kind: 'says_paid', day: null }))).toBeNull();
   });

   it('against the call list, which has no time on it, the later day counts', () => {
      expect(promiseOf([], 'loan-a', call('2026-12-20'), said())).toBe(TODAY);
      expect(promiseOf([], 'loan-a', call('2027-01-02'), said())).toBe('2027-01-02');
      expect(promiseOf([], 'loan-a', call('2027-01-02'))).toBe('2027-01-02');
   });
});

describe('the words', () => {
   it('say it comes from Messenger, and that a passed day is not paid', () => {
      const words = (one: ChatPromise) => saidWords(one, one.day, TODAY);
      expect(words(said())).toBe('Said on Messenger: will pay today');
      expect(words(said({ day: '2027-01-02' }))).toMatch(/^Said on Messenger: will pay .*2/);
      expect(words(said({ day: '2026-12-28' }))).toMatch(/^Promised .*28.*, not paid$/);
      expect(words(said({ day: null }))).toBe('Said on Messenger: will pay, no day');
      expect(words(said({ kind: 'cant_yet', day: null }))).toBe('Said on Messenger: can’t pay yet');
      expect(words(said({ kind: 'says_paid', day: null }))).toBe('Says on Messenger: already paid. Check it');
   });
});

describe('reading it', () => {
   it('leaves out what it does not understand', () => {
      const good = { loan_id: 'l1', kind: 'will_pay', day: '2027-01-02', words: 'sat', said_at: BEFORE };
      const list = readChatPromises([good, { ...good, loan_id: 'l2', kind: 'x' }, { ...good, loan_id: 'l3', said_at: '' }, null]);
      expect([...list]).toEqual([['l1', { kind: 'will_pay', day: '2027-01-02', words: 'sat', saidAt: BEFORE }]]);
      expect(readChatPromises(null).size).toBe(0);
   });

   it('before the database has it = nothing said; any other failure is an error, never "nothing"', async () => {
      mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'no function' } });
      expect((await loadChatPromises()).size).toBe(0);
      mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } });
      await expect(loadChatPromises()).rejects.toThrow('timeout');
   });

   it('their words are never in a recording', () => {
      expect(isPayAnswerUrl('https://x.supabase.co/rest/v1/rpc/admin_chat_promises')).toBe(true);
   });
});

describe('Home, the late people', () => {
   const row = (userId: string, daysLate: number) =>
      ({ loanId: `loan-${userId}`, userId, dueDollars: 10, leftDollars: 10, daysLate }) as unknown as BookRow;
   const list = (one: ChatPromise) =>
      lateToContact([row('a', 5), row('b', 1)], { contacts: [], calls: null, said: new Map([['loan-a', one]]) }, TODAY, NOW);

   it('a day still ahead waits at the bottom; a day that passed goes to the top', () => {
      expect(list(said()).map((one) => [one.userId, one.step])).toEqual([
         ['b', 'contact'],
         ['a', 'promised']
      ]);
      expect(list(said({ day: '2026-12-28' }))[0]).toMatchObject({ userId: 'a', step: 'promise-passed', promise: '2026-12-28' });
   });

   it('somebody who says they paid stays on the list: only the payment takes them off', () => {
      const paid = list(said({ kind: 'says_paid', day: null }));
      expect(paid).toHaveLength(2);
      expect(paid.find((one) => one.userId === 'a')).toMatchObject({ promise: null, said: { kind: 'says_paid' } });
   });
});

describe('the follow-up page', () => {
   const at = new Date(NOW);
   const base: FollowUpRow = {
      ...FOLLOW_UP_SAMPLE.overdue[1],
      last_contact_at: null,
      last_result: null,
      last_promise_date: null,
      said: null
   };
   const chat = (day: string | null, kind: 'will_pay' | 'cant_yet' | 'says_paid' = 'will_pay') => ({
      kind,
      day,
      said_at: '2026-12-29T04:00:00Z'
   });

   it('puts them where a typed promise would, and tells what they said', () => {
      expect(cardSection(base, at)).toBe('top');
      expect(cardSection({ ...base, said: chat(TODAY) }, at)).toBe('waiting');
      expect(cardSection({ ...base, said: chat('2026-12-28') }, at)).toBe('broken');
      for (const other of [chat(null), chat(null, 'cant_yet'), chat(null, 'says_paid')])
         expect(cardSection({ ...base, said: other }, at)).toBe('top');
      expect(saidLine({ ...base, said: chat(TODAY) }, at)).toEqual({ text: 'Said on Messenger: will pay today', warn: false });
      expect(saidLine({ ...base, said: chat('2026-12-28') }, at)).toMatchObject({ warn: true });
      expect(saidLine(base, at)).toBeNull();
   });

   it('what they told the helper after that counts instead; a call nobody answered does not', () => {
      const told = {
         ...base,
         said: chat(TODAY),
         last_contact_at: AFTER,
         last_result: 'will_pay' as const,
         last_promise_date: '2027-01-05'
      };
      expect([promiseDay(told), saidLine(told, at)]).toEqual(['2027-01-05', null]);
      expect(promiseDay({ ...told, last_contact_at: BEFORE })).toBe(TODAY);
      expect(cardSection({ ...told, last_result: 'no_answer', last_promise_date: null, contacted_today: true }, at)).toBe('waiting');
   });

   it('reads the day from the server, and nothing else', () => {
      const raw = { key: 'k1', first_name: 'Testa', owed: 10, due_date: '2026-12-28' };
      const board = (promises: unknown) => parseFollowUpBoard({ allowed: true, overdue: [raw], due_soon: [], new_funded: [], promises });
      expect(board({ k1: { ...chat(TODAY), words: 'secret' } }).overdue[0].said).toEqual(chat(TODAY));
      for (const nothing of [undefined, null, {}, { k1: { kind: 'x', said_at: BEFORE } }, { k1: 5 }, { other: chat(TODAY) }])
         expect(board(nothing).overdue[0].said ?? null).toBeNull();
   });
});

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { chatLines } from './chatAnswers.ts';
import {
   dayThatFits,
   findPromises,
   keepSure,
   manilaDay,
   promiseQuestion,
   promiseText,
   runChatPromises,
   type Said,
   saidInChat,
   saidRow
} from './chatPromises.ts';
import type { PageMessage } from './metaConversation.ts';

// Made-up chats. 29 December 2026 is a Tuesday. Times are UTC: Manila is 8 hours ahead.

const at = (day: number, hour = 2) => new Date(Date.UTC(2026, 11, day, hour)).toISOString();
const m = (who: 'us' | 'them', when: string, text: string): PageMessage => ({
   mid: `m_${when}_${text.length}`,
   at: when,
   fromPerson: who === 'them',
   text
});
const CHAT = [
   m('us', at(28), 'Your loan is due on Dec 29. When will you pay?'),
   m('them', at(28, 3), 'malapit na po'),
   m('us', at(29, 0), 'Good morning! Will you pay today?'),
   m('them', at(29, 1), 'mamaya po 3pm'),
   m('them', at(29, 2), 'when can i borrow again ?')
];
const LINES = chatLines(CHAT, at(28, 12));
const today3pm = { line: 4, kind: 'will_pay', day: '2026-12-29', words: 'mamaya po 3pm' };

Deno.test('every line has its own Manila weekday, date and time', () => {
   const late = chatLines([m('them', at(28, 17), 'bukas')], at(28, 1));
   // 17:00 UTC is already the next day in Manila.
   assertEquals(manilaDay(at(28, 17)), '2026-12-29');
   assertEquals(promiseText(late), '[1] THEM (NEW), Tuesday 2026-12-29 01:00: bukas');
   assert(promiseText(LINES).includes('[2] THEM, Monday 2026-12-28 11:00: malapit na po'));
   assert(promiseQuestion(LINES, '2026-12-29').startsWith('Their loan is due on Tuesday 2026-12-29.\n\n[1] US'));
   assert(promiseQuestion(LINES, null).startsWith('[1] US'));
});

Deno.test('only their new lines, word for word', () => {
   const found = saidInChat(
      {
         said: [
            today3pm,
            { ...today3pm },
            { line: 2, kind: 'will_pay', day: null, words: 'malapit na po' },
            { line: 1, kind: 'will_pay', day: null, words: 'When will you pay?' },
            { line: 5, kind: 'will_pay', day: null, words: 'I will pay tomorrow' },
            { line: 5, kind: 'maybe', day: null, words: 'after i pay' },
            { line: 99, kind: 'will_pay', words: 'x' },
            null
         ]
      },
      LINES
   );
   assertEquals(
      found.map((s) => [s.line.n, s.kind, s.day, s.words]),
      [[4, 'will_pay', '2026-12-29', 'mamaya po 3pm']]
   );
   for (const nothing of [null, {}, { said: 'x' }, []]) assertEquals(saidInChat(nothing, LINES), []);
});

Deno.test('a message on two lines is found too; passwords are never kept, long numbers only the last 4 digits', () => {
   const lines = chatLines(
      [
         m('them', at(29, 0), 'i will pay\ntomorrow'),
         m('them', at(29, 1), 'will pay, my mpin is 1234'),
         m('them', at(29, 2), 'paid already 0917 000 1234')
      ],
      at(28)
   );
   const found = saidInChat(
      {
         said: [
            { line: 1, kind: 'will_pay', day: '2026-12-30', words: 'i will pay / tomorrow' },
            { line: 2, kind: 'will_pay', day: null, words: 'will pay, my mpin is 1234' },
            { line: 3, kind: 'says_paid', day: '2026-12-29', words: 'paid already 0917 000 1234' }
         ]
      },
      lines
   );
   assertEquals(
      found.map(saidRow).map((r) => [r.kind, r.day, r.words]),
      [
         ['will_pay', '2026-12-30', 'i will pay tomorrow'],
         ['says_paid', null, 'paid already …1234']
      ]
   );
});

Deno.test('a day that cannot be right is left out', () => {
   const line = { at: at(29) };
   assertEquals(dayThatFits('2026-12-29', line, 'later'), '2026-12-29');
   assertEquals(dayThatFits('2027-01-02', line, 'sa sabado po'), '2027-01-02');
   assertEquals(dayThatFits('2026-12-28', line, 'yesterday'), null);
   assertEquals(dayThatFits('2027-03-01', line, 'march 1'), null);
   assertEquals(dayThatFits('2026-12-30', line, 'bukas po'), '2026-12-30');
   assertEquals(dayThatFits('2026-12-31', line, 'Tomorrow'), null);
   assertEquals(dayThatFits('2026-12-31', line, 'pay po tomorow'), null);
   for (const bad of ['2026-13-45', '2027-02-30', 'friday', '', null, 5]) assertEquals(dayThatFits(bad, line, 'x'), null);
});

Deno.test('the second look: no clear yes = not kept; a doubtful day goes, their words stay', () => {
   const said = saidInChat({ said: [today3pm] }, LINES);
   assertEquals(keepSure(said, { notes: [{ i: 1, ok: true, day_ok: true }] })[0].day, '2026-12-29');
   assertEquals(keepSure(said, { notes: [{ i: 1, ok: true }] })[0], { ...said[0], day: null });
   for (const no of [null, {}, { notes: [] }, { notes: [{ i: 1, ok: 'true' }] }, { notes: [{ i: 2, ok: true }] }])
      assertEquals(keepSure(said, no), []);
});

Deno.test('the AI is asked only about something new, and a second time only when it found something', async () => {
   const asked: string[] = [];
   const ask = (answers: unknown[]) => (feature: string, _s: string, user: string) => {
      asked.push(feature);
      if (feature === 'chat_promises_check') assert(user.includes('"day":"Tuesday 2026-12-29"'));
      return Promise.resolve(answers.shift());
   };
   assertEquals(await findPromises(chatLines(CHAT, at(30)), null, ask([])), []);
   assertEquals(asked, []);
   assertEquals(await findPromises(LINES, null, ask([{ said: [] }])), []);
   assertEquals(asked, ['chat_promises']);
   const kept = await findPromises(LINES, '2026-12-29', ask([{ said: [today3pm] }, { notes: [{ i: 1, ok: true, day_ok: true }] }]));
   assertEquals([kept.length, asked.length], [1, 3]);
});

const DUE = { contact_id: 'c1', user_id: 'u1', read_to: at(28, 12), last_seen_at: at(29, 2), due_on: '2026-12-29' };
const fake = (due: unknown[], calls: Array<[string, Record<string, unknown>]>) => ({
   rpc: (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      return Promise.resolve({ data: name === 'chat_promises_due' ? due : (args.p_items as unknown[] | undefined)?.length, error: null });
   }
});
const deps = {
   read: (_: unknown, id: string) => Promise.resolve(id === 'gone' ? null : CHAT),
   find: (lines: ReturnType<typeof chatLines>): Promise<Said[]> => Promise.resolve(saidInChat({ said: [today3pm] }, lines))
};

Deno.test('a run saves what they said and how far it read; one chat that fails never stops the others', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const out = await runChatPromises(fake([{ ...DUE, contact_id: 'gone' }, DUE], calls), {}, deps);
   assertEquals(out, { ok: true, looked: 2, saved: 1, failed: 1 });
   assertEquals(
      calls.map((c) => c[0]),
      ['chat_promises_due', 'chat_promises_failed', 'chat_promises_save']
   );
   const { p_items, ...rest } = calls[2][1];
   assertEquals(rest, { p_contact: 'c1', p_user: 'u1', p_read_to: at(29, 2) });
   assertEquals(p_items, [{ mid: CHAT[3].mid, kind: 'will_pay', day: '2026-12-29', words: 'mamaya po 3pm', at: at(29, 1) }]);
});

Deno.test('a dry run saves nothing and marks nothing', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const out = await runChatPromises(
      fake([DUE, { ...DUE, contact_id: 'gone' }], calls),
      { dry: true, contactIds: ['c1', 'gone'], since: at(28) },
      deps
   );
   assertEquals(calls, [['chat_promises_due', { p_limit: 5, p_contacts: ['c1', 'gone'], p_since: at(28) }]]);
   assertEquals((out.chats?.[0] as { items: unknown[] }).items.length, 1);
   assertEquals(out.chats?.[1], { contact: 'gone', failed: 'chat not readable' });
   assertEquals((await runChatPromises(fake([], calls), { dry: true }, deps)).ok, false);
   assertEquals(calls.length, 1);
});

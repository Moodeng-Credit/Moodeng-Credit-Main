import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   aroundPair,
   askTwice,
   type ChatLine,
   chatLines,
   chatText,
   findAnswers,
   hideLongNumbers,
   keepChecked,
   noteLine,
   notKeptYet,
   pairsInChat,
   runChatAnswers,
   worthReading
} from './chatAnswers.ts';
import { type PageMessage, pageMessagesFromGraph } from './metaConversation.ts';

// Every person, chat and id here is made up.
const PAGE = '1148756028310286';
const at = (min: number) => new Date(Date.UTC(2026, 11, 20, 8, min)).toISOString();
const msg = (min: number, fromPerson: boolean, text: string | null): PageMessage => ({
   mid: `m_made_up_message_id_${String(min).padStart(4, '0')}`,
   at: at(min),
   fromPerson,
   text
});

const ASKED =
   'Hi Ana, 3 quick questions:\n\n1. How does the bakery pay you: cash or bank?\n2. How much do you owe your cousin?\n3. Do you have an electric bill?';
const CHAT = [
   msg(1, true, 'Hello po'),
   msg(5, false, ASKED),
   msg(20, true, '1. cash po every sabado\n2.500\n3 none'),
   msg(22, true, 'Thank you'),
   msg(23, true, null)
];
const LINES = chatLines(CHAT, at(2));
const GOOD = {
   answers: [
      {
         q_line: 2,
         question: 'How does the bakery pay you: cash or bank?',
         a_line: 3,
         answer: 'cash po every sabado',
         meaning: 'In cash, every Saturday.'
      },
      { q_line: 2, question: 'How much do you owe your cousin?', a_line: 3, answer: '500', meaning: '' },
      { q_line: 2, question: 'Do you have an electric bill?', a_line: 3, answer: 'none', meaning: '' }
   ]
};
const pair = (over: Record<string, unknown>) => pairsInChat({ answers: [{ ...GOOD.answers[0], ...over }] }, LINES);

Deno.test('the chat is read oldest first; only what they wrote after the last read is new; photos have no line', () => {
   assertEquals(
      LINES.map((l) => [l.n, l.who, l.fresh]),
      [
         [1, 'them', false],
         [2, 'us', false],
         [3, 'them', true],
         [4, 'them', true]
      ]
   );
   assertEquals(chatLines([...CHAT].reverse(), at(2)), LINES);
   assert(chatText(LINES).includes('[3] THEM (NEW), 20 Dec, 15:20: 1. cash po every sabado / 2.500 / 3 none'));
   // Weeks old: not a question they are answering now.
   assertEquals(chatLines([{ ...msg(1, false, 'How much is your rent?'), at: '2026-12-01T00:00:00.000Z' }], at(2)), []);
});

Deno.test('nothing new, or nothing asked before it: the AI is not asked', async () => {
   const never = () => Promise.reject(new Error('asked'));
   assertEquals(worthReading(chatLines(CHAT, at(30))), false);
   assertEquals(worthReading(chatLines([msg(3, true, 'I need a loan')], at(2))), false);
   assertEquals(worthReading(chatLines([msg(3, true, 'I need a loan'), msg(4, false, 'What for?')], at(2))), false);
   assertEquals(await findAnswers(chatLines(CHAT, at(30)), never), []);
   assert(worthReading(LINES));
});

Deno.test('each question is kept with the words that answer it', () => {
   assertEquals(
      pairsInChat(GOOD, LINES).map((p) => [p.question, p.answer]),
      [
         ['How does the bakery pay you: cash or bank?', 'cash po every sabado'],
         ['How much do you owe your cousin?', '500'],
         ['Do you have an electric bill?', 'none']
      ]
   );
});

Deno.test('only what is really in the chat, word for word and in order', () => {
   assertEquals(pair({}).length, 1);
   assertEquals(pair({ answer: 'CASH po  every sabado' }).length, 1); // spacing and capitals don't matter
   assertEquals(pair({ answer: 'cash every Saturday' }), []); // reworded
   assertEquals(pair({ question: 'How does the bakery pay you?' }), []); // reworded
   assertEquals(pair({ answer: '' }), []);
   assertEquals(pair({ q_line: 3, a_line: 2 }), []); // turned around
   assertEquals(pair({ a_line: 1, answer: 'Hello po' }), []); // written before the question, and not new
   assertEquals(pair({ q_line: 9 }), []);
   assertEquals(pairsInChat({ answers: [GOOD.answers[0], GOOD.answers[0], null, 'x'] }, LINES).length, 1);
   for (const junk of [null, {}, { answers: 'none' }, [], 'text']) assertEquals(pairsInChat(junk, LINES), []);
});

Deno.test('an answer that was looked at before is not taken again', () => {
   assertEquals(pairsInChat(GOOD, chatLines(CHAT, at(21))), []);
});

Deno.test('passwords and codes are never kept; long numbers keep only the last 4 digits', () => {
   const secret = chatLines([msg(5, false, 'What is the password of your PDF?'), msg(6, true, 'ana1990')], at(2));
   assertEquals(
      pairsInChat(
         { answers: [{ q_line: 1, question: 'What is the password of your PDF?', a_line: 2, answer: 'ana1990', meaning: '' }] },
         secret
      ),
      []
   );
   assertEquals(hideLongNumbers('my gcash is 0917 000 1234'), 'my gcash is …1234');
   assertEquals(hideLongNumbers('₱11,700 on 2026-12-20, about 25000 a month'), '₱11,700 on 2026-12-20, about 25000 a month');
});

Deno.test('a pair stays only when the second look says yes; a doubtful meaning goes, their words stay', () => {
   const pairs = pairsInChat(GOOD, LINES);
   const kept = keepChecked(pairs, {
      pairs: [
         { i: 1, ok: true, meaning_ok: false },
         { i: 2, ok: false, meaning_ok: true },
         { i: 3, ok: 'true' }
      ]
   });
   assertEquals(
      kept.map((p) => [p.answer, p.meaning]),
      [['cash po every sabado', '']]
   );
   for (const junk of [null, {}, { pairs: [] }, { pairs: 'yes' }]) assertEquals(keepChecked(pairs, junk), []);
});

Deno.test('the line in the note, and a key that is the same every time', () => {
   const [first, second] = pairsInChat(GOOD, LINES).map(noteLine);
   assertEquals(
      first.text,
      'We asked: How does the bakery pay you: cash or bank? They said: "cash po every sabado" (we read it as: In cash, every Saturday)'
   );
   assertEquals(second.text, 'We asked: How much do you owe your cousin? They said: "500"');
   assertEquals(first.key, noteLine(pairsInChat(GOOD, LINES)[0]).key);
   assert(first.key !== second.key);
});

Deno.test('the AI is asked twice, the second time pair by pair with its part of the chat', async () => {
   const seen: string[] = [];
   const ai = (feature: string, _system: string, user: string) => {
      seen.push(`${feature}:${user.startsWith('{"pairs":[{"i":1,')}:${user.includes('Hello po')}`);
      return Promise.resolve(feature === 'chat_answers' ? GOOD : { pairs: [1, 2, 3].map((i) => ({ i, ok: i !== 3, meaning_ok: true })) });
   };
   assertEquals(
      (await findAnswers(LINES, ai)).map((p) => p.answer),
      ['cash po every sabado', '500']
   );
   assertEquals(seen, ['chat_answers:false:true', 'chat_answers_check:true:true']);
   assertEquals(await findAnswers(LINES, () => Promise.resolve({ answers: [] })), []);
});

Deno.test('a one-off question sent through our system counts; one with numbers to tap does not', () => {
   const from = (text: string, source?: string) => chatLines([{ ...CHAT[1], text, ...(source ? { source } : {}) }, CHAT[2]], at(2));
   const raw = { answers: [{ ...GOOD.answers[0], q_line: 1, a_line: 2 }] };
   const counts = (text: string, source?: string) => [worthReading(from(text, source)), pairsInChat(raw, from(text, source)).length];
   for (const source of ['web', 'mobile', undefined]) assertEquals(counts(ASKED, source), [true, 1]);
   const q = GOOD.answers[0].question;
   for (const taps of [
      `(2 of about 3) ${q}`,
      `(2 sa mga 3) ${q}`,
      `${q}\n\n1 = Cash ✅\n2 = Bank`,
      `${q}\n\n1️⃣ Cash\n2️⃣ Bank`,
      `${q} Reply 1 for cash`
   ]) {
      assertEquals(counts(taps, 'web'), [false, 0]);
      assert(chatText(from(taps, 'web')).startsWith('[1] AUTOMATIC,'));
      // The same words typed by a person are a question.
      assertEquals(counts(taps, 'mobile'), [true, 1]);
   }
});

Deno.test('an answer the sign-up already keeps is not written twice', () => {
   const asked = (source: string) => pairsInChat(GOOD, chatLines([CHAT[0], { ...CHAT[1], source }, CHAT[2]], at(2)));
   const same = { at: at(21), text: CHAT[2].text! };
   assertEquals(notKeptYet(asked('web'), [same]), []);
   assertEquals(notKeptYet(asked('mobile'), [same]).length, 3); // a person asked: always a note
   assertEquals(notKeptYet(asked('web'), [{ ...same, at: at(55) }, { at: at(21), text: 'Hi' }, {}]).length, 3);
   assertEquals(notKeptYet(asked('web'), []).length, 3);
});

Deno.test('the number from a list is left out of the note', () => {
   const lines = chatLines([msg(5, false, '1. Who pays the rent?\n2. How much is it?'), msg(6, true, '1. My aunt\n2. 2.500')], at(2));
   const raw = {
      answers: [
         { q_line: 1, question: '1. Who pays the rent?', a_line: 2, answer: '1. My aunt' },
         { q_line: 1, question: '2. How much is it?', a_line: 2, answer: '2. 2.500' }
      ]
   };
   assertEquals(
      pairsInChat(raw, lines).map((p) => [p.question, p.answer]),
      [
         ['Who pays the rent?', 'My aunt'],
         ['How much is it?', '2.500']
      ]
   );
});

Deno.test('one sentence under two questions: neither is kept; a short "none" twice is', () => {
   const lines = chatLines(
      [msg(3, false, 'What happened?'), msg(4, false, 'Was that for your cousin?'), msg(5, true, 'no I changed my old email')],
      at(2)
   );
   const both = (answer: string) =>
      pairsInChat(
         {
            answers: [
               { q_line: 1, question: 'What happened?', a_line: 3, answer },
               { q_line: 2, question: 'Was that for your cousin?', a_line: 3, answer }
            ]
         },
         lines
      ).length;
   assertEquals(both('no I changed my old email'), 0);
   assertEquals(both('no'), 2);
});

Deno.test('a question that is not clear alone says what it was about, or is not kept', () => {
   const [p] = pair({ about: 'their pay at the bakery', meaning: '' });
   assertEquals(
      noteLine(p).text,
      'We asked (about their pay at the bakery): How does the bakery pay you: cash or bank? They said: "cash po every sabado"'
   );
   assertEquals(keepChecked([p], { pairs: [{ i: 1, ok: true, meaning_ok: true, about_ok: true }] }).length, 1);
   assertEquals(keepChecked([p], { pairs: [{ i: 1, ok: true, meaning_ok: true, about_ok: false }] }), []);
   assertEquals(aroundPair(p, LINES).split('\n').length, 3);
});

const DUE = { contact_id: 'c1', user_id: 'u1', read_to: at(2), last_seen_at: at(22) };
const fakeSvc = (due: unknown[], calls: Array<[string, Record<string, unknown>]>, signup: unknown[] = []) => ({
   rpc: (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      return Promise.resolve({
         data: name === 'chat_answers_due' ? due : ((args.p_lines as unknown[] | undefined)?.length ?? 1),
         error: null
      });
   },
   from: (table: string) => ({
      select: () => ({ in: () => Promise.resolve({ data: table === 'pre_screenings' ? signup : due, error: null }) })
   })
});
const found = (lines: ChatLine[]) => Promise.resolve(pairsInChat(GOOD, lines));

Deno.test('a run saves the lines and up to where it read', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const out = await runChatAnswers(fakeSvc([DUE], calls), {}, { read: () => Promise.resolve(CHAT), find: found });
   assertEquals(out, { ok: true, looked: 1, saved: 3, failed: 0 });
   const [name, args] = calls[1];
   assertEquals(
      [name, args.p_contact, args.p_user, args.p_read_to, (args.p_lines as unknown[]).length],
      ['chat_answers_save', 'c1', 'u1', at(22), 3]
   );
});

Deno.test('a run leaves out what the sign-up keeps, and still remembers how far it read', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const chat = CHAT.map((m) => (m.fromPerson ? m : { ...m, source: 'web' }));
   const signup = [
      { user_id: 'u2', followup_answers: null },
      { user_id: 'u1', followup_answers: [{ at: at(20), text: CHAT[2].text }] }
   ];
   await runChatAnswers(fakeSvc([DUE], calls, signup), {}, { read: () => Promise.resolve(chat), find: found });
   assertEquals([calls[1][0], calls[1][1].p_lines, calls[1][1].p_read_to], ['chat_answers_save', [], at(22)]);
});

Deno.test('no answers in it: read is still remembered, so it is not read again', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   await runChatAnswers(fakeSvc([DUE], calls), {}, { read: () => Promise.resolve(CHAT), find: () => Promise.resolve([]) });
   assertEquals([calls[1][0], calls[1][1].p_lines], ['chat_answers_save', []]);
});

Deno.test('one chat that fails never stops the others, and is tried again later', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const read = (_: unknown, id: string) => Promise.resolve(id === 'c1' ? null : CHAT);
   const out = await runChatAnswers(fakeSvc([DUE, { ...DUE, contact_id: 'c2' }], calls), {}, { read, find: found });
   assertEquals(out, { ok: true, looked: 2, saved: 3, failed: 1 });
   assertEquals(
      calls.map((c) => c[0]),
      ['chat_answers_due', 'chat_answers_failed', 'chat_answers_save']
   );
});

Deno.test('a dry run saves nothing and marks nothing', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const svc = fakeSvc([DUE], calls);
   const out = await runChatAnswers(
      svc,
      { dry: true, contactIds: ['c1'], since: at(2) },
      { read: () => Promise.resolve(CHAT), find: found }
   );
   assertEquals((out.chats?.[0] as { notes: unknown[] }).notes.length, 3);
   assertEquals((await runChatAnswers(svc, { dry: true }, { read: () => Promise.resolve(CHAT), find: found })).ok, false);
   assertEquals(calls, []);
});

Deno.test("Meta's mark on where a message was typed is kept when there is one", () => {
   const row = (tags?: unknown) => ({
      id: 'm_a',
      created_time: '2026-12-20T08:00:00+0000',
      from: { id: PAGE },
      message: 'hi',
      ...(tags ? { tags } : {})
   });
   assertEquals(pageMessagesFromGraph([row({ data: [{ name: 'inbox' }, { name: 'source:mobile' }] })], PAGE)[0].source, 'mobile');
   assert(!('source' in pageMessagesFromGraph([row()], PAGE)[0]));
});

Deno.test(
   'askTwice: a hanging or empty first answer is asked again, a little freer; twice nothing = an error, never "nothing said"',
   async () => {
      const run = async (answers: Array<unknown | Error>) => {
         const heat: Array<number | undefined> = [];
         const ask = (_f: string, _s: string, _u: string, how: { temperature?: number } = {}) => {
            heat.push(how.temperature);
            const a = answers[heat.length - 1];
            return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
         };
         const got = await askTwice('t', 's', 'u', ask).catch((e: Error) => e.message);
         return [got, heat];
      };
      assertEquals(await run([{ a: 1 }]), [{ a: 1 }, [undefined]]);
      assertEquals(await run([new Error('Signal timed out.'), { a: 2 }]), [{ a: 2 }, [undefined, 0.5]]);
      assertEquals(await run([null, { a: 3 }]), [{ a: 3 }, [undefined, 0.5]]);
      assertEquals(await run([new Error('Signal timed out.'), null]), ['AI gave no answer', [undefined, 0.5]]);
   }
);

import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { PageMessage } from './metaConversation.ts';
import { ASKS, type Deps, linesOf, NOTHING, notice, PROBLEMS, PROMPT, runStuckChats, saidOf, type Tell, textOf } from './stuckChats.ts';

const NOW = Date.parse('2026-12-27T08:00:00Z');
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
// Made-up chat.
const chat: PageMessage[] = [
   { mid: 'c', at: at(30), fromPerson: true, text: 'the link is not opening po' },
   { mid: 'a', at: at(200), fromPerson: false, text: 'Please send your payslip\nand your GCash history' },
   { mid: 'b', at: at(100), fromPerson: true, text: null },
   { mid: 'old', at: at(60 * 24 * 20), fromPerson: true, text: 'hello' }
];
const lines = linesOf(chat, NOW);

Deno.test('the chat: oldest first, both sides, a photo is a line too, nothing older than two weeks, long numbers hidden', () => {
   assertEquals(
      lines.map((l) => [l.n, l.who, l.text]),
      [
         [1, 'us', 'Please send your payslip / and your GCash history'],
         [2, 'them', '(a photo, a file or a sticker)'],
         [3, 'them', 'the link is not opening po']
      ]
   );
   assertStringIncludes(textOf(lines), '[3] THEM, 27 Dec, 14:30: the link is not opening po');
   assertStringIncludes(linesOf([{ mid: 'x', at: at(1), fromPerson: true, text: 'my number 09171234567' }], NOW)[0].text, '…4567');
});

Deno.test('the times come from the lines, and the lines must be on the right side', () => {
   const good = { problem: 'broken', problem_line: 3, answered_line: null, asked: ['payslip', 'history', 'payslip'], asked_line: 1 };
   assertEquals(saidOf(good, lines), {
      problem: 'broken',
      problem_at: at(30),
      answered: false,
      asked: ['payslip', 'history'],
      asked_at: at(200)
   });
   // a problem on OUR line, on no line, or a word that is not on the list: not usable
   for (const bad of [{ problem_line: 1 }, { problem_line: 9 }, { problem_line: null }, { problem: 'health' }, { problem: 'toString' }])
      assertEquals(saidOf({ ...good, ...bad }, lines), null);
   for (const bad of [null, 'text', 3]) assertEquals(saidOf(bad, lines), null);
   // an answer from before the problem, or written by them, is no answer
   for (const answered_line of [1, 3, 'x']) assertEquals(saidOf({ ...good, answered_line }, lines)?.answered, false);
   // an ask nobody can point at, and unknown codes
   assertEquals(saidOf({ ...good, asked_line: 3 }, lines)?.asked, []);
   assertEquals(saidOf({ ...good, asked: ['payslip', 'kidney'] }, lines)?.asked, ['payslip']);
   assertEquals(saidOf({ problem: 'none', problem_line: null, asked: [] }, lines), NOTHING);
});

Deno.test('a tap on a ready-made button is no question, the same words inside a real one are', () => {
   const tapped = (text: string) =>
      linesOf(
         [
            { mid: 'a', at: at(90), fromPerson: false, text: 'Please finish the interview' },
            { mid: 'b', at: at(60), fromPerson: true, text }
         ],
         NOW
      );
   const raw = { problem: 'question', problem_line: 2, answered_line: null, asked: ['interview'], asked_line: 1 };
   for (const text of ['What services do you offer?', '📝 How to borrow', '✅ How do I verify?', 'Get Started'])
      assertEquals(saidOf(raw, tapped(text)), { ...NOTHING, asked: ['interview'], asked_at: at(90) });
   for (const text of ['how to borrow again? the button is gone', 'What services do you offer in Cebu'])
      assertEquals(saidOf(raw, tapped(text))?.problem, 'question');
});

Deno.test('the codes are the ones the database takes and has words for', async () => {
   const sql = await Deno.readTextFile(new URL('../../migrations/20261227140000_stuck_what_is_missing.sql', import.meta.url));
   const inCheck = (text: string) => [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
   const problems = inCheck(sql.match(/check \(problem in\s*\(([^)]*)\)/)![1]);
   assertEquals(new Set(problems), new Set(['none', ...Object.keys(PROBLEMS)]));
   const asks = inCheck(sql.match(/check \(asked <@ array\s*\[([^\]]*)\]/)![1]);
   assertEquals(new Set(asks), new Set(Object.keys(ASKS)));
   // the two "else" words are for "other" and "question"
   for (const code of [...Object.keys(PROBLEMS), ...Object.keys(ASKS)].filter((c) => c !== 'other'))
      assert(sql.includes(`when '${code}' then '`), `no words for ${code}`);
   for (const code of [...Object.keys(PROBLEMS), ...Object.keys(ASKS)]) assertStringIncludes(PROMPT, `"${code}":`);
});

const person = (n: number, more: Partial<Tell> = {}): Tell => ({
   user_id: `0000000${n}-0000-4000-8000-000000000000`,
   name: `Ana ${n}`,
   problem_at: at(40),
   files_at: null,
   missing: 'Missing from them: payslips.',
   chat: 'They asked us something (Dec 27, 2:20 PM), nobody answered yet.',
   ...more
});

Deno.test('the notice names each person, what their chat says and what is missing, with a button to their page', () => {
   assertEquals(notice([]), null);
   const one = notice([person(1, { name: 'Ana @cruz' })])!;
   assertEquals(
      one.text,
      '🧩 Somebody is stuck: what is missing\n\n1. Ana cruz\n   They asked us something (Dec 27, 2:20 PM), nobody answered yet.\n   Missing from them: payslips.'
   );
   assert(JSON.stringify(one.keyboard).includes('/admin/user/00000001'));
   const many = notice(Array.from({ length: 10 }, (_, i) => person(i, { chat: null })))!;
   assertStringIncludes(many.text, '10 people are stuck');
   assertStringIncludes(many.text, '+2 more in the full list');
   assert(many.text.length < 4000);
});

type Call = [string, unknown];
const fake = (o: { due?: unknown[]; tell?: Tell[]; fail?: string }) => {
   const calls: Call[] = [];
   const sent: string[] = [];
   const table = (name: string) => {
      const q: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'in', 'update'])
         q[k] = (v: unknown) => {
            if (k === 'update') calls.push([`update ${name}`, v]);
            return q;
         };
      q.maybeSingle = () => Promise.resolve({ data: null, error: null });
      q.then = (done: (v: unknown) => unknown) =>
         Promise.resolve({
            data: name === 'messenger_contacts' ? [{ user_id: 'u1', contact_id: 'c1', last_seen_at: at(30) }] : [],
            error: null
         }).then(done);
      return q;
   };
   const svc = {
      from: table,
      rpc: (name: string, args?: unknown) => {
         calls.push([name, args]);
         if (name === o.fail) return Promise.resolve({ data: null, error: { message: 'down' } });
         return Promise.resolve({
            data: name === 'stuck_chats_due' ? (o.due ?? []) : name === 'stuck_chats_to_tell' ? (o.tell ?? []) : null,
            error: null
         });
      }
   };
   const deps: Deps = {
      read: () => Promise.resolve(chat),
      ask: () => Promise.resolve({ problem: 'broken', problem_line: 3, answered_line: null, asked: ['payslip'], asked_line: 1 }),
      send: ((_chat: unknown, text: string) => {
         sent.push(text);
         return Promise.resolve({});
      }) as unknown as Deps['send'],
      chat: () => Promise.resolve('-1'),
      now: () => NOW
   };
   return { svc, deps, calls, sent, names: () => calls.map(([n]) => n) };
};
const due = [{ user_id: 'u1', contact_id: 'c1', read_to: at(30) }];

Deno.test('a run saves the codes, then tells the team once', async () => {
   const f = fake({ due, tell: [person(1)] });
   assertEquals(await runStuckChats(f.svc, {}, f.deps), { ok: true, due: 1, read: 1, failed: 0, told: 1 });
   assertEquals(f.names(), ['stuck_chats_due', 'stuck_chats_save', 'stuck_chats_to_tell', 'stuck_chats_told']);
   assertEquals(f.sent.length, 1);
   // no word of the chat is saved
   assert(!JSON.stringify(f.calls).includes('opening'));
});

Deno.test('not marked = not sent; not sent = the mark goes away again', async () => {
   const f = fake({ tell: [person(1)], fail: 'stuck_chats_told' });
   assertEquals((await runStuckChats(f.svc, {}, f.deps)).told, 0);
   assertEquals(f.sent, []);
   const g = fake({ tell: [person(1)] });
   g.deps.send = (() => Promise.reject(new Error('down'))) as unknown as Deps['send'];
   assertEquals((await runStuckChats(g.svc, {}, g.deps)).told, 0);
   assertEquals(g.calls.at(-1), ['update stuck_chats', { told_problem_at: null, told_files_at: null }]);
});

Deno.test('a chat that cannot be read, or an answer that is not usable, is counted and tried later', async () => {
   for (const broken of [{ read: () => Promise.resolve(null) }, { ask: () => Promise.resolve({ problem: 'made up' }) }] as Array<
      Partial<Deps>
   >) {
      const f = fake({ due });
      assertEquals((await runStuckChats(f.svc, {}, { ...f.deps, ...broken })).failed, 1);
      assert(f.names().includes('stuck_chats_failed') && !f.names().includes('stuck_chats_save'));
   }
});

Deno.test('dry: only for people that are named, nothing saved and nothing sent', async () => {
   const f = fake({ tell: [person(1)] });
   assertEquals((await runStuckChats(f.svc, { dry: true }, f.deps)).ok, false);
   const out = (await runStuckChats(f.svc, { dry: true, ids: ['u1'] }, f.deps)) as { people: Array<{ problem: string; line: string }> };
   assertEquals([out.people[0].problem, out.people[0].line], ['broken', 'the link is not opening po']);
   assertEquals([f.calls.length, f.sent.length], [0, 0]);
});

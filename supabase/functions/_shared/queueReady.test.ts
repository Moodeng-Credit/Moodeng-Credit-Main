// deno test supabase/functions/_shared/queueReady.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { BOARD_LINE, markBoardWaits, withBoardLine } from './boardWaits.ts';
import { postQueue, type QueuePerson, queuePost } from './queuePost.ts';
import { type ReadyFacts, readyIds } from './queueReady.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const NOW = Date.parse('2027-01-01T05:00:20Z'); // 12 PM in Bangkok
const H = 3_600_000;
const ago = (h: number) => new Date(NOW - h * H).toISOString();
const person = (n: number, name: string, stage: string, hours: number, whose = 'them', more: Partial<QueuePerson> = {}): QueuePerson => ({ user_id: `u${n}`, name, stage, since: ago(hours), whose, ...more });
const fact = (n: number, over: Partial<ReadyFacts> = {}): ReadyFacts => ({ user_id: `u${n}`, approved_at: ago(72), limit_usd: 15, asked: false, loan_id: null, loan_usd: null, board_at: null, ...over });
const all = [
   person(1, 'Ana Test', 'form', 72),
   person(2, 'Ben Test', 'form', 24 * 40),
   person(3, 'Cara Test', 'form', 20), // her request ran out: she has asked before
   person(4, 'Dan Test', 'board', 50, 'us', { blocker: 'not_funded' }),
   person(5, 'Ella Test', 'board', 3, 'us', { blocker: 'not_funded' }),
   person(6, 'Finn Test', 'decision', 5, 'us')
];
const facts = [fact(1), fact(2, { approved_at: ago(24 * 40), limit_usd: '20' }), fact(3, { asked: true }), fact(4, { asked: true, loan_id: 'l4', loan_usd: '28.000000', board_at: ago(50) }), fact(5, { asked: true, loan_id: 'l5', loan_usd: 15, board_at: ago(3) })];

Deno.test('the third part, and nobody stands in two parts', () => {
   assertEquals(readyIds(all), ['u1', 'u2', 'u3', 'u4', 'u5']);
   const post = queuePost(all, new Map(), NOW, '', facts)!;
   const part = post.text.slice(post.text.indexOf('💚'));
   assertEquals(part, '💚 Ready, no loan yet\n• Ana Test · approved 3 days ago · limit $15\n1 approved over 14 days ago, no loan yet: Admin → Users → Can borrow\n⏳ Dan Test · $28 · on the board 2 days, nobody funded it');
   assert(!post.text.includes('Ben Test'));
   for (const n of ['Ana', 'Cara', 'Dan', 'Ella', 'Finn']) assertEquals(post.text.split(`${n} Test`).length - 1, 1, n);
   assert(post.text.includes('\n2 need you'));
   // Dan moved down, and is not "done".
   assertEquals(post.mine, queuePost(all, new Map(), NOW)!.mine);
});

Deno.test('something of an approved person waits for our look: they stay in "your move"', () => {
   const held = person(1, 'Ana Test', 'form', 5, 'them', { gaps: { items: [{ id: 'papers_payslips', who: 'us', words: 'payslips' }] } });
   const post = queuePost([held], new Map(), NOW, '', [fact(1)])!;
   assert(post.text.includes('👉 Your move') && !post.text.includes('💚'));
});

Deno.test('on the board: down to the ready part only when nothing else of theirs waits for us', () => {
   const path = { user_id: 'u4', stage: 'board', whose: 'us', request: true, yes: true } as Any;
   const at = (gaps: Any) => queuePost([person(4, 'Dan Test', 'board', 50, 'us', { gaps })], new Map([['u4', path]]), NOW, '', [facts[3]])!;
   // The money it waits for is an open item of its own, and no reason to stay.
   assert(at(null).text.includes('⏳ Dan Test') && !at(null).text.includes('👉'));
   const held = at({ items: [{ id: 'papers_payslips', who: 'us', words: 'payslips' }] });
   assert(held.text.includes('👉 Your move') && !held.text.includes('💚'));
   assertEquals(held.mine, ['u4']);
});

Deno.test('at most 8 and 5, and then how many more and where', () => {
   const people = [...Array.from({ length: 11 }, (_, i) => person(i, `P${i} Test`, 'form', 999)), ...Array.from({ length: 7 }, (_, i) => person(50 + i, `B${i} Test`, 'board', 99, 'us'))];
   const more = [...Array.from({ length: 11 }, (_, i) => fact(i)), ...Array.from({ length: 7 }, (_, i) => fact(50 + i, { loan_id: `l${i}`, loan_usd: 20, board_at: ago(99), asked: true }))];
   const text = queuePost(people, new Map(), NOW, '', more)!.text;
   assertEquals([text.split('· approved').length - 1, text.split('nobody funded it').length - 1], [8, 5]);
   assert(text.includes('\n… and 3 more: Admin → Users → Can borrow') && text.includes('\n… and 2 more on the board: Admin → Loan requests'));
});

Deno.test('off = the same post and nothing asked; it never makes a later post go out by itself', async () => {
   const settings: Record<string, string> = { queue_post: 'on', queue_post_chat_id: '-1' };
   const asked: string[] = [];
   const sent: string[] = [];
   const svc: Any = {
      rpc: (fn: string) => (asked.push(fn), Promise.resolve({ data: facts, error: null })),
      from: (t: string) => {
         if (t === 'team_post_counts') {
            const q: Any = { then: (ok: Any) => ok({ data: [], error: null }) };
            for (const f of ['select', 'eq', 'not', 'gte', 'lt']) q[f] = () => q;
            return q;
         }
         return {
            select: () => ({ in: () => Promise.resolve({ data: Object.entries(settings).map(([key, value]) => ({ key, value })), error: null }) }),
            upsert: (r: Any) => ((settings[r.key] = r.value), Promise.resolve({ error: null }))
         };
      }
   };
   const send = ((_c: string, text: string) => Promise.resolve(sent.push(text))) as Any;
   assertEquals(await postQueue(svc, all, new Map(), NOW, send), 'sent');
   assertEquals([asked.length, sent[0].includes('💚')], [0, false]);
   settings.queue_ready_part = 'on';
   // 6 PM: the part is new, "your move" is the same → no post.
   assertEquals(await postQueue(svc, all, new Map(), NOW + 6 * H, send), 'nothing changed');
   // 12 AM: only ready people are left in the list → no post either. 6 AM: they are in it.
   const only = all.slice(0, 2);
   assertEquals(await postQueue(svc, only, new Map(), NOW + 12 * H, send), 'nobody in the queue');
   assertEquals(await postQueue(svc, only, new Map(), NOW + 18 * H, send), 'sent');
   assert(sent[1].includes('💚 Ready, no loan yet\n• Ana Test'));
});

Deno.test('the card on the board: one line, once, never in the text it is stamped from, and a stamp wins', async () => {
   const text = '💸 New loan request\n$28.00 USDC\nBorrower: @dantest';
   assertEquals(withBoardLine(text), `💸 New loan request\n${BOARD_LINE}\n$28.00 USDC\nBorrower: @dantest`);
   const run = async (o: { age?: number; funded?: boolean[] } = {}) => {
      const ref: Any = { id: 'r1', chat_id: '-1', message_id: '9', original_text: text, original_payload: { links: [[{ text: 'View', url: 'https://x' }]] } };
      const other: Any = { id: 'r2', chat_id: '-2', message_id: '8', original_text: '🚀 New Loan Request', original_payload: {} };
      const funded = [...(o.funded ?? [])];
      const edits: string[] = [];
      const svc: Any = {
         from: (t: string) => {
            const q: Any = {
               select: () => q, eq: (k: string, v: string) => ((q.id = k === 'id' ? v : q.id), q), order: () => q, limit: () => q,
               update: (b: Any) => ((q.body = b), q),
               maybeSingle: () => Promise.resolve({ data: t === 'loans' ? { loan_status: funded.shift() ? 'Lent' : 'Requested', funded_at: null, on_hold_since: null }
                  : { id: 1, kind: 'loan', ref_id: 'l4', to_state: 'funded', actor: '@lender', meta: { lender: '@lender' }, created_at: ago(0) } }),
               then: (ok: Any) => Promise.resolve(q.body ? (Object.assign(ref, q.body), { error: null }) : { data: [ref, other].map((r) => ({ ...r })), error: null }).then(ok)
            };
            return q;
         }
      };
      const edit = (_c: Any, said: string) => (edits.push(said), Promise.resolve(true));
      const f = [fact(4, { loan_id: 'l4', board_at: ago(o.age ?? 30) })];
      const n = [await markBoardWaits(svc, f, NOW, edit), await markBoardWaits(svc, f, NOW, edit)];
      return { n, edits, ref };
   };
   const a = await run();
   assertEquals([a.n, a.edits, a.ref.original_text], [[1, 0], [withBoardLine(text)], text]);
   assertEquals((await run({ age: 20 })).edits, []);
   assertEquals((await run({ funded: [true, true] })).edits, []);
   const b = await run({ funded: [false, true] });
   assertEquals(b.edits.length, 2);
   assert(b.edits[1].startsWith('✅ FUNDED by @lender') && !b.edits[1].includes(BOARD_LINE));
});

Deno.test('only names of the last 14 days; older ones are one line; who stands here is not counted as quiet', () => {
   const old = Array.from({ length: 9 }, (_, i) => person(i, `Old${i} Test`, 'form', 24 * 40));
   const text = queuePost(old, new Map(), NOW, '', old.map((_, i) => fact(i, { approved_at: ago(24 * 40) })))!.text;
   assert(text.endsWith('💚 Ready, no loan yet\n9 approved over 14 days ago, no loan yet: Admin → Users → Can borrow') && !text.includes('Old0'));
   assertEquals(text.includes('quiet for a day'), false);
});

// The Claude API as the first backup for the papers (paperLineApi.ts): made-up papers, no network.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { askBackup } from './backupReader.ts';
import { afterError, type LateQuestion, runPaperLine } from './paperLineApi.ts';

const Q = (hash: string, more: Partial<LateQuestion> = {}): LateQuestion => ({
   hash,
   system: 'Copy the payslip.',
   turns: [{ role: 'user', parts: [{ text: 'The paper:' }, { file: `${hash}.jpg`, mime: 'image/jpeg' }] }],
   asked_at: '2026-12-31T15:30:00Z',
   ...more
});

type Row = Record<string, unknown>;
/** A database with only what the file uses. */
const world = (questions: LateQuestion[], o: { key?: string | null; toGemini?: number; noFile?: boolean } = {}) => {
   const saved: Array<{ row: Row; where: Row }> = [];
   const calls: string[] = [];
   const svc = {
      rpc: (name: string) => {
         calls.push(name);
         if (name === 'claude_line_take') return Promise.resolve({ data: { questions, to_gemini: o.toGemini ?? 0 }, error: null });
         if (name === 'anthropic_api_key') return Promise.resolve({ data: o.key === undefined ? 'made-up-key' : o.key, error: null });
         return Promise.resolve({ data: null, error: null });
      },
      storage: { from: () => ({ download: () => Promise.resolve(o.noFile ? { data: null, error: { message: 'gone' } } : { data: new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), error: null }) }) },
      from: () => ({
         update: (row: Row) => {
            const where: Row = {};
            const q = {
               eq: (k: string, v: unknown) => ((where[k] = v), q),
               then: (ok: (r: { error: null }) => unknown) => (saved.push({ row, where }), Promise.resolve(ok({ error: null })))
            };
            return q;
         }
      })
   };
   return { svc, saved, calls };
};
const says = (fn: (system: string, asked?: number) => unknown): typeof askBackup =>
   ((_k, system, _p, _m, _u, _used, asked) => Promise.resolve().then(() => fn(system, asked))) as typeof askBackup;
const apiError = (status: number, message: string) => Object.assign(new Error(message), { status });

Deno.test('an answer is saved on the row, only while it still waits, and the papers are woken', async () => {
   const w = world([Q('a')]);
   let day = 0;
   const out = await runPaperLine(w.svc, {}, says((system, asked) => {
      assert(system.startsWith('Copy the payslip.'));
      day = asked ?? 0;
      return { net_pay: 12000 };
   }));
   assertEquals(out, { answered: 1, to_gemini: 0, later: 0 });
   assertEquals(w.saved[0].row.status, 'answered');
   assertEquals(w.saved[0].row.answer, { net_pay: 12000 });
   assertEquals(w.saved[0].where, { hash: 'a', status: 'waiting' });
   // "Today" on a paper is the day it was sent, not the day it is read.
   assertEquals(day, Date.parse('2026-12-31T15:30:00Z'));
   assert(w.calls.includes('claude_line_wake'));
});

Deno.test('nothing late: the API is not asked and nobody is woken', async () => {
   const w = world([]);
   const out = await runPaperLine(w.svc, {}, says(() => { throw new Error('asked'); }));
   assertEquals(out, { answered: 0, to_gemini: 0, later: 0 });
   assertEquals(w.calls, ['claude_line_take']);
});

Deno.test('no credit, busy or no key: the question keeps waiting, Gemini is not asked', async () => {
   for (const err of [apiError(400, 'Your credit balance is too low'), apiError(401, 'invalid x-api-key'), apiError(429, 'rate limit'), apiError(529, 'Overloaded'), new Error('Connection error.')]) {
      const w = world([Q('a')]);
      const out = await runPaperLine(w.svc, {}, says(() => { throw err; }));
      assertEquals(out, { answered: 0, to_gemini: 0, later: 1 });
      assertEquals(w.saved.length, 0);
      assert(!w.calls.includes('claude_line_wake'));
   }
   const w = world([Q('a')], { key: null });
   assertEquals((await runPaperLine(w.svc, {}, says(() => ({ a: 1 })))).later, 1);
   assertEquals(w.saved.length, 0);
});

Deno.test('the API answers but cannot read this one: it goes to Gemini, the others are not held up', async () => {
   const w = world([Q('a'), Q('b', { system: 'bad' })]);
   const out = await runPaperLine(w.svc, {}, says((system) => {
      if (system.startsWith('bad')) throw new Error('backup reader stopped: refusal');
      return { ok: 1 };
   }));
   assertEquals(out, { answered: 1, to_gemini: 1, later: 0 });
   const failed = w.saved.find((s) => s.where.hash === 'b')!;
   assertEquals(failed.row.status, 'failed');
   assert(w.calls.includes('claude_line_wake'));
});

Deno.test('a picture that is gone, an empty answer or more than one turn goes to Gemini', async () => {
   assertEquals((await runPaperLine(world([Q('a')], { noFile: true }).svc, {}, says(() => ({ a: 1 })))).to_gemini, 1);
   assertEquals((await runPaperLine(world([Q('a')]).svc, {}, says(() => ({})))).to_gemini, 1);
   const two = Q('a', { turns: [{ role: 'user', parts: [{ text: 'x' }] }, { role: 'model', parts: [{ text: 'y' }] }] });
   assertEquals((await runPaperLine(world([two]).svc, {}, says(() => ({ a: 1 })))).to_gemini, 1);
});

Deno.test('given up by the database after 10 hours: the papers are woken for Gemini', async () => {
   const w = world([], { toGemini: 2 });
   assertEquals((await runPaperLine(w.svc)).to_gemini, 2);
   assert(w.calls.includes('claude_line_wake'));
});

Deno.test('what an error means', () => {
   assertEquals(afterError(400, 'image exceeds the maximum size'), 'gemini');
   assertEquals(afterError(400, 'You have reached your specified API usage limits'), 'later');
   assertEquals(afterError(null, 'Request was aborted.'), 'gemini');
   assertEquals(afterError(503, 'unavailable'), 'later');
});

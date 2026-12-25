import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { aiCheckTurn } from './aiCheckTurn.ts';
import { coachAnswer, coachClip, coachDoc, planJob, planMoney, sendHelp, soundTest } from './prescreenV2.ts';

const TOKEN = 'a'.repeat(32);
type Svc = Parameters<typeof coachClip>[0];
const rpcOnly = (rpc: () => unknown) => ({ rpc }) as unknown as Svc;

Deno.test('only a clear "no" from the counter stops a check', async () => {
   const ask = (rpc: () => unknown) => aiCheckTurn(rpcOnly(rpc), 'u1', 'text', 20);
   assertEquals(await ask(() => Promise.resolve({ data: true, error: null })), true);
   assertEquals(await ask(() => Promise.resolve({ data: false, error: null })), false);
   assertEquals(await ask(() => Promise.resolve({ data: null, error: { message: 'no such function' } })), true);
   assertEquals(await ask(() => Promise.reject(new Error('down'))), true);
   assertEquals(
      await ask(() => {
         throw new Error('down');
      }),
      true
   );
   assertEquals(await ask(() => new Promise(() => undefined)), true);
});

/** One open pre-screening; the counter says `turn`. Counts what would cost something. */
const world = (turn: boolean) => {
   const spent = { fetch: 0, download: 0, heard: 0 };
   const asked: unknown[] = [];
   const row = {
      id: 'p1',
      user_id: 'u1',
      status: 'open',
      questions: [
         { id: 'intro', text: 'Introduce yourself.' },
         { id: 'job', kind: 'text', text: 'What is your job?' },
         { id: 'coe', kind: 'doc', text: 'Your certificate' }
      ],
      asks: null
   };
   const query: Record<string, unknown> = {};
   for (const k of ['select', 'eq', 'update']) query[k] = () => query;
   query.maybeSingle = () => Promise.resolve({ data: row, error: null });
   const svc = {
      from: () => query,
      rpc: (fn: string, args?: { p_kind?: string }) => {
         if (fn !== 'ai_check_take') return Promise.resolve({ data: 'test-key', error: null });
         asked.push(args?.p_kind);
         return Promise.resolve({ data: turn, error: null });
      },
      storage: {
         from: () => ({
            download: () => {
               spent.download++;
               return Promise.resolve({ data: new Blob(['x']), error: null });
            }
         })
      }
   } as unknown as Svc;
   const gate = {
      sound: () => Promise.resolve(new Uint8Array([1])),
      hear: () => {
         spent.heard++;
         return Promise.resolve('');
      },
      reads: () => Promise.resolve(null)
   };
   const wav = `${TOKEN}/soundtest-${crypto.randomUUID()}.wav`;
   const run = async () => ({
      tip: await coachAnswer(svc, 'u1', TOKEN, 'job', 'I sell fish', 'en'),
      doc: await coachDoc(svc, 'u1', TOKEN, 'coe', `${TOKEN}/coe-1.png`, 'en'),
      clip: await coachClip(svc, 'u1', TOKEN, 'intro', `${TOKEN}/intro-1.mp4`, 'en', true, { audio: `${TOKEN}/intro-1.wav`, seconds: 9, deps: gate }),
      sound: await soundTest(svc, 'u1', TOKEN, wav, gate),
      help: await sendHelp(svc, 'u1', TOKEN, 'missing_answer', 'job', 'en')
   });
   return { spent, asked, svc, gate, run };
};

const withFetch = async <T>(spent: { fetch: number }, work: () => Promise<T>): Promise<T> => {
   const real = globalThis.fetch;
   globalThis.fetch = (() => {
      spent.fetch++;
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true,"message":"Please answer it again."}' }] } }] })));
   }) as typeof fetch;
   try {
      return await work();
   } finally {
      globalThis.fetch = real;
   }
};

Deno.test('over the limit: no AI, no download, and the answers the page already knows', async () => {
   const w = world(false);
   const r = await withFetch(w.spent, w.run);
   assertEquals(w.spent, { fetch: 0, download: 0, heard: 0 });
   assertEquals(w.asked, ['tip', 'doc', 'clip', 'sound', 'help']);
   for (const x of [r.tip, r.doc, r.clip]) assertEquals<unknown>(x, { ok: true, hint: '', skipped: 'limit' });
   assertEquals(r.sound, { skipped: 'limit' });
   const help = r.help as { ok: boolean; by?: string; message?: string; questions?: unknown[] };
   assertEquals([help.ok, help.by, help.questions?.length], [true, 'ours', 3]);
   assertEquals(help.message, 'We didn’t get your answer to this question. Please answer it again, then tap Next.');
});

Deno.test('under the limit everything runs as before', async () => {
   const w = world(true);
   const r = await withFetch(w.spent, w.run);
   assertEquals(r.tip, { ok: true, hint: '' });
   assertEquals(r.sound, { heard: 'none' });
   assertEquals((r.help as { by?: string }).by, 'ai');
   assertEquals(w.spent.heard, 2);
   assertEquals(w.spent.download, 2);
});

Deno.test('a file that is not theirs is refused before it is counted', async () => {
   const w = world(true);
   assertEquals((await coachDoc(w.svc, 'u1', TOKEN, 'coe', 'other/coe-1.png', 'en') as { skipped?: string }).skipped, 'not_found');
   assertEquals((await coachClip(w.svc, 'u1', TOKEN, 'intro', 'other/intro-1.mp4', 'en')).skipped, 'not_found');
   assertEquals((await soundTest(w.svc, 'u1', TOKEN, 'other/soundtest-1.wav', w.gate)).skipped, 'bad_path');
   assertEquals(w.asked, []);
});

Deno.test('the job questions over the limit: our own list, no AI', async () => {
   const w = world(false);
   const plan = (await withFetch(w.spent, () => planJob(w.svc, 'u1', TOKEN, 'fish vendor'))) as { ok: boolean; by?: string; questions?: unknown[] };
   assertEquals([w.spent.fetch, w.asked], [0, ['plan']]);
   assertEquals([plan.ok, plan.by === 'ai', (plan.questions?.length ?? 0) > 0], [true, false, true]);
});

Deno.test('the money questions over the limit: the word list, no AI', async () => {
   const w = world(false);
   const money = {
      ...w.svc,
      from: (table: string) => {
         const q: Record<string, unknown> = {};
         for (const k of ['select', 'eq', 'update']) q[k] = () => q;
         q.maybeSingle = () =>
            Promise.resolve({
               data:
                  table === 'telegram_bot_settings'
                     ? { value: '{"v2_money":true}' }
                     : { id: 'p1', user_id: 'u1', status: 'open', questions: [{ id: 'job', kind: 'job', text: 'Job?' }, { id: 'medical', text: 'Medical?' }], asks: null },
               error: null
            });
         return q;
      }
   } as unknown as Svc;
   const r = (await withFetch(w.spent, () => planMoney(money, 'u1', TOKEN, {}))) as { ok: boolean; by?: string; questions: unknown[] };
   assertEquals([r.ok, r.by, r.questions.length], [true, 'list', 4]);
   assertEquals([w.spent.fetch, w.asked], [0, ['plan']]);
});

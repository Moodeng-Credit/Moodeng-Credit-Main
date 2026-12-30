// A locked PDF past the read's limits (20 files, 14 MB) is still found, so its password is asked for. Made-up data.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { readCallFollowupAnswers } from './callFollowups.ts';

// deno-lint-ignore no-explicit-any
type Any = any;

/** One read with a stand-in database. `answer` = what the AI says; without it every AI call fails. */
const readFiles = async (files: Any[], opts: Parameters<typeof readCallFollowupAnswers>[2], answer?: unknown) => {
   const q: Any = new Proxy(
      {},
      {
         get: (_t, k) =>
            k === 'then'
               ? (ok: Any) => Promise.resolve({ data: [], error: null }).then(ok)
               : k === 'maybeSingle'
                 ? () => Promise.resolve({ data: null })
                 : () => q
      }
   );
   const svc: Any = {
      from: () => q,
      rpc: (fn: string) => Promise.resolve({ data: answer && fn === 'gemini_api_key' ? 'g' : null, error: null }),
      storage: { from: () => ({ download: (p: string) => Promise.resolve({ data: new Blob([p]) }) }) }
   };
   const real = globalThis.fetch;
   globalThis.fetch = (() =>
      Promise.resolve(
         answer
            ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }))
            : new Response('{}', { status: 500 })
      )) as Any;
   try {
      const items: Any = [{ id: 'work', kind: 'proof', label: 'Your latest payslip' }];
      return await readCallFollowupAnswers(svc, { user_id: 'u', items, answers: {}, files }, { forMs: 1000, ...opts });
   } finally {
      globalThis.fetch = real;
   }
};
const file = (name: string, mime: string, size = 1) => ({ item: 'work', path: `t/${name}`, name, mime, size });
const photos = (n: number) => Array.from({ length: n }, (_, i) => file(`${i}.jpg`, 'image/jpeg'));

Deno.test('a locked PDF left out of a read with over twenty files is still found and asked about; an open one is not', async () => {
   const asked: string[] = [];
   await readFiles([file('open.pdf', 'application/pdf'), file('locked.pdf', 'application/pdf'), ...photos(20)], {
      openLocked: (path, bytes) => Promise.resolve(path.includes('locked') ? null : bytes),
      stillLocked: (files) => (asked.push(...files.map((f) => f.name)), Promise.resolve(''))
   });
   assertEquals(asked, ['locked.pdf']);
});

Deno.test('over twenty files: the newest twenty are read, the oldest are left out', async () => {
   const got: string[] = [];
   await readFiles(photos(22), { downloaded: (files) => got.push(...files.map((f) => f.name)) });
   assertEquals(
      got,
      Array.from({ length: 20 }, (_, i) => `${i + 2}.jpg`)
   );
});

Deno.test('the AI says "missing" and a file was left out for the limits: the mark is "unseen"; a locked PDF changes no mark', async () => {
   const says = { lines: ['x'], worry: 'none', why: [], papers: [{ n: 1, mark: 'missing', why: 'only one', need: 'part' }] };
   const mark = async (files: Any[], opts: Parameters<typeof readCallFollowupAnswers>[2] = {}) =>
      (await readFiles(files, { forMs: 20_000, ...opts }, says))?.marks?.[0].mark;
   assertEquals(await mark(photos(20)), 'missing');
   assertEquals(await mark(photos(21)), 'unseen');
   // Too big together with what is read already.
   assertEquals(await mark([...photos(1), file('big.jpg', 'image/jpeg', 15 * 1024 * 1024)]), 'unseen');
   // A kind the AI cannot read, or a locked PDF, is no limit of ours.
   assertEquals(await mark([...photos(1), file('clip.mp4', 'video/mp4')]), 'missing');
   assertEquals(await mark([...photos(1), file('locked.pdf', 'application/pdf')], { openLocked: () => Promise.resolve(null) }), 'missing');
});

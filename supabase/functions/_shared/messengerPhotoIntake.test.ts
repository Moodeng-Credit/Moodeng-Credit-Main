import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { intakeMessengerPhotos, MAX_FILES, photoReply } from './messengerPhotoIntake.ts';

type Doc = { id: string; files: Array<{ size: number }>; status: string };

/** Photo n is n + 1 bytes, so the saved sizes tell which photos were kept and in what order. */
const send = async (n: number, waiting: number, broken: number[] = []) => {
   const docs: Doc[] = waiting ? [{ id: 'd0', files: Array.from({ length: waiting }, () => ({ size: 0 })), status: 'pending' }] : [];
   const from = () => {
      let patch: Partial<Doc> | null = null;
      let added: Doc | null = null;
      // deno-lint-ignore no-explicit-any
      const q: any = {
         select: () => q, eq: () => q, gte: () => q, order: () => q, limit: () => q,
         update: (p: Partial<Doc>) => ((patch = p), q),
         insert: (p: { files: Doc['files'] }) => (docs.push((added = { id: `d${docs.length}`, files: p.files, status: 'pending' })), q),
         maybeSingle: () => Promise.resolve({ data: docs[0] ?? null, error: null }),
         single: () => Promise.resolve({ data: added, error: null }),
         then: (done: (r: unknown) => void) => (patch && Object.assign(docs[0], patch), done({ error: null }))
      };
      return q;
   };
   const svc = { from, storage: { from: () => ({ upload: () => Promise.resolve({ error: null }) }) } };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string) => {
      const i = Number(String(url).match(/(\d+)\.jpg/)?.[1]);
      return Promise.resolve(broken.includes(i) ? new Response('gone', { status: 403 }) : new Response(new Uint8Array(i + 1), { headers: { 'content-type': 'image/jpeg' } }));
   }) as typeof fetch;
   try {
      // deno-lint-ignore no-explicit-any
      const ok = await intakeMessengerPhotos(svc as any, 'u1', 'c1', Array.from({ length: n }, (_, i) => `https://scontent.xx.fbcdn.net/v/${i}.jpg`), 'unasked');
      return { ok, docs: docs.map((d) => d.files.map((f) => f.size)) };
   } finally {
      globalThis.fetch = real;
   }
};
// The new document's check starts 40 s later on its own: not part of these tests.
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test('17 photos in one message are one document with all 17, in order', async () => {
   assertEquals(await send(17, 0), { ok: true, docs: [upTo(17)] });
});

test('a photo that cannot be downloaded does not take the others with it', async () => {
   assertEquals((await send(7, 0, [2])).docs, [[1, 2, 4, 5, 6, 7]]);
});

test('photos sent just after join the first ones while there is room; past the limit they start a new document', async () => {
   assertEquals((await send(2, 3)).docs, [[0, 0, 0, 1, 2]]);
   const full = await send(17, 20);
   assertEquals(full.docs.map((d) => d.length), [20, 17]);
   assertEquals((await send(10, 20)).docs.map((d) => d.length), [MAX_FILES]);
});

Deno.test('many screenshots of one history: the reply says which days arrived', () => {
   const page = (from: string, to: string) => ({ kind: 'money_history' as const, app: 'maribank', from, to });
   const text = photoReply('en', 24, 'photo', false, null, [page('2026-12-09', '2026-12-16'), page('2026-12-01', '2026-12-09')]);
   assertEquals(text.split('\n\n')[1], 'We got your MariBank history for December 1 to December 16, 2026. No need to send those days again, unless we ask.');
   // No look, or a payslip: as before.
   assertEquals(photoReply('en', 2, 'photo', false), photoReply('en', 2, 'photo', false, null, [{ kind: 'payslip', app: null, from: null, to: null }]));
});

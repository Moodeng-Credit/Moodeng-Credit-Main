import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { boxFrom, cleanMarks, exifOrientation, marksFull, MAX_PHOTO_MARKS } from './paperMarkKinds.ts';
import { markFiles, paperMarks, paperMime, readMarks } from './paperMarks.ts';

const mark = (over: Record<string, unknown> = {}) => ({ kind: 'net_pay', text: 'PHP 20,751.00', page: 1, box_2d: [451, 715, 471, 881], ...over });
const answer = (marks: unknown[]) =>
   new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ marks }) }] } }] }));

Deno.test('a box is read as top, left, bottom, right', () => {
   assertEquals(boxFrom([451, 715, 471, 881]), { x: 715, y: 451, w: 166, h: 20 });
   assertEquals(boxFrom([471, 881, 451, 715]), { x: 715, y: 451, w: 166, h: 20 });
});
Deno.test('a box that points at nothing is dropped', () => {
   for (const bad of [null, [1, 2, 3], [1, 2, 3, 'x'], [0, 0, 1000, 1000], [500, 500, 500, 500]]) assertEquals(boxFrom(bad), null);
});
Deno.test('a sideways phone photo: the box lands where the person sees it', () => {
   // The stored picture's top left corner is shown at the top right (6) or the bottom left (8).
   assertEquals(boxFrom([0, 0, 20, 100], 6), { x: 980, y: 0, w: 20, h: 100 });
   assertEquals(boxFrom([0, 0, 20, 100], 8), { x: 0, y: 900, w: 20, h: 100 });
   assertEquals(boxFrom([0, 0, 20, 100], 3), { x: 900, y: 980, w: 100, h: 20 });
});
Deno.test('marks: odd ones, repeats and too many are left out; a photo has one page', () => {
   const clean = (marks: unknown[], pdf = false) => cleanMarks({ marks }, { pdf });
   assertEquals(clean([mark(), mark(), mark({ kind: 'hack' }), mark({ text: ' ' }), mark({ box_2d: null }), null]).length, 1);
   assertEquals(clean([mark({ page: 7 })])[0].page, 1);
   assertEquals(clean([mark({ page: 3 }), mark({ page: 0 })], true).map((m) => m.page), [3]);
   assertEquals(clean(Array.from({ length: 90 }, (_, i) => mark({ box_2d: [i * 10, 10, i * 10 + 8, 300] }))).length, MAX_PHOTO_MARKS);
   assertEquals(cleanMarks('no', { pdf: false }), []);
});

/** A JPEG head with an EXIF turn note, in either byte order. */
const jpeg = (turn: number, little = true) => {
   const b = new Uint8Array(60);
   const v = new DataView(b.buffer);
   b.set([0xff, 0xd8, 0xff, 0xe1]);
   v.setUint16(4, 40);
   b.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6);
   v.setUint16(12, little ? 0x4949 : 0x4d4d);
   v.setUint16(14, 42, little);
   v.setUint32(16, 8, little);
   v.setUint16(20, 1, little);
   v.setUint16(22, 0x0112, little);
   v.setUint16(24, 3, little);
   v.setUint32(26, 1, little);
   v.setUint16(30, turn, little);
   return b;
};
Deno.test('the turn note is found, and writing 1 over it takes it off', () => {
   for (const little of [true, false]) {
      const b = jpeg(6, little);
      const found = exifOrientation(b)!;
      assertEquals(found.value, 6);
      b[found.at] = 1;
      assertEquals(exifOrientation(b), null);
   }
   assertEquals(exifOrientation(jpeg(1)), null);
   assertEquals(exifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4])), null);
   assertEquals(exifOrientation(new Uint8Array([1, 2, 3, 4, 5])), null);
});
Deno.test('Gemini gets the photo without the turn note, and the box is turned back', async () => {
   let sent = '';
   const marks = await readMarks('k', jpeg(6), {
      fetchImpl: ((_u: string, init: { body: string }) => {
         sent = JSON.parse(init.body).contents[0].parts[0].inlineData.data;
         return Promise.resolve(answer([mark({ box_2d: [0, 0, 20, 100] })]));
      }) as unknown as typeof fetch
   });
   assertEquals(exifOrientation(Uint8Array.from(atob(sent), (c) => c.charCodeAt(0))), null);
   assertEquals([marks[0].x, marks[0].y], [980, 0]);
});
Deno.test('a hang is asked once more; a refusal is not', async () => {
   let calls = 0;
   const slowThenFine = ((_u: string, init: { signal: AbortSignal }) => {
      calls += 1;
      if (calls > 1) return Promise.resolve(answer([mark()]));
      return new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('aborted'))));
   }) as unknown as typeof fetch;
   assertEquals((await readMarks('k', jpeg(1), { fetchImpl: slowThenFine, tryMs: 20 })).length, 1);
   assertEquals(calls, 2);
   calls = 0;
   const refused = (() => {
      calls += 1;
      return Promise.resolve(new Response('credits are depleted', { status: 402 }));
   }) as unknown as typeof fetch;
   await assertRejects(() => readMarks('k', jpeg(1), { fetchImpl: refused }), Error, '402');
   assertEquals(calls, 1);
});
Deno.test('only our own stores, and no climbing out of them', () => {
   assertEquals(markFiles([{ bucket: 'income-docs', path: 'u/a.jpg' }, { bucket: 'avatars', path: 'u/a.jpg' }, { bucket: 'income-docs', path: '../x' }, null]).length, 1);
   assertEquals(markFiles('x'), []);
   assertEquals(paperMime(new TextEncoder().encode('<html>')), null);
});

const store = (rows: Array<Record<string, unknown>>) => {
   const log = { downloads: 0, upserts: [] as Array<Record<string, unknown>> };
   const q = (data: unknown) => {
      const o: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok), maybeSingle: () => Promise.resolve({ data: null }) };
      for (const m of ['select', 'eq', 'in']) o[m] = () => o;
      o.upsert = (r: Record<string, unknown>) => (log.upserts.push(r), Promise.resolve({ error: null }));
      return o;
   };
   const svc = {
      from: (t: string) => q(t === 'paper_marks' ? rows : []),
      rpc: () => Promise.resolve({ data: 'k' }),
      storage: { from: () => ({ download: () => ((log.downloads += 1), Promise.resolve({ data: new Blob([jpeg(1)]), error: null })) }) }
   };
   return { svc: svc as unknown as Parameters<typeof paperMarks>[0], log };
};
const FILE = { bucket: 'income-docs', path: 'u/a.jpg' };
Deno.test('a paper is paid for once: saved marks come back without a new look, and looking without make never asks', async () => {
   const never = (() => { throw new Error('asked'); }) as unknown as typeof fetch;
   const has = store([{ ...FILE, marks: [] }]);
   assertEquals((await paperMarks(has.svc, { files: [FILE], make: true }, never)).body, { saved: [{ ...FILE, marks: [] }] });
   assertEquals((await paperMarks(store([]).svc, { files: [FILE] }, never)).body, { saved: [] });
   assertEquals(has.log.downloads, 0);
});
Deno.test('a new look is saved; a failed one is not', async () => {
   const a = store([]);
   const ok = await paperMarks(a.svc, { files: [FILE], make: true }, (() => Promise.resolve(answer([mark()]))) as unknown as typeof fetch);
   assertEquals([ok.status, a.log.upserts.length], [200, 1]);
   const b = store([]);
   const bad = await paperMarks(b.svc, { files: [FILE], make: true }, (() => Promise.resolve(new Response('no', { status: 400 }))) as unknown as typeof fetch);
   assertEquals([bad.status, b.log.upserts.length], [502, 0]);
});

Deno.test('full = as many marks as fit, by the limit they were made with', () => {
   assertEquals([marksFull(14, false, 1), marksFull(14, false, 2), marksFull(60, false, 2)], [true, false, true]);
   assertEquals([marksFull(14, true, 1), marksFull(40, true, 1), marksFull(40, true, 2), marksFull(120, true, 2)], [false, true, false, true]);
});
Deno.test('a paper that stopped at the first limit is shown as it is, and looked at once more only on make', async () => {
   const marks = Array.from({ length: 14 }, (_, i) => ({ kind: 'betting', text: `line ${i}`, page: 1, x: 10, y: i * 20, w: 900, h: 10 }));
   const never = (() => { throw new Error('asked'); }) as unknown as typeof fetch;
   const old = store([{ ...FILE, marks, version: 1 }]);
   assertEquals((await paperMarks(old.svc, { files: [FILE] }, never)).body, { saved: [{ ...FILE, marks, full: true, again: true }] });
   const more = Array.from({ length: 30 }, (_, i) => mark({ kind: 'betting', text: `line ${i}`, box_2d: [i * 20, 10, i * 20 + 10, 900] }));
   const made = await paperMarks(old.svc, { files: [FILE], make: true }, (() => Promise.resolve(answer(more))) as unknown as typeof fetch);
   const [now] = (made.body as { saved: Array<{ marks: unknown[]; full?: true; again?: true }> }).saved;
   assertEquals([now.marks.length, now.full, now.again, old.log.upserts[0].version], [30, undefined, undefined, 2]);
   // Made with the new limits, or never full: not paid for again.
   for (const row of [{ marks, version: 2 }, { marks: marks.slice(0, 5), version: 1 }])
      assertEquals((await paperMarks(store([{ ...FILE, ...row }]).svc, { files: [FILE], make: true }, never)).status, 200);
});

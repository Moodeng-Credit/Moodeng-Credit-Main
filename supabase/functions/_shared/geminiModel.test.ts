import { assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { geminiFetch, geminiKeys, geminiStudioKey } from './geminiModel.ts';

const BOTH = 'vertex v-key s-key';
const init = (body = '{"contents":[]}') => ({ method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body });

/** A fake fetch: answers with the given statuses in order, and keeps what was asked. */
const fake = (...statuses: number[]) => {
   const asked: Array<[host: string, key: string]> = [];
   const impl = ((url: string, i: RequestInit) => {
      asked.push([new URL(url).host, (i.headers as Record<string, string>)['x-goog-api-key']]);
      return Promise.resolve(new Response('{}', { status: statuses[asked.length - 1] ?? 200 }));
   }) as unknown as typeof fetch;
   return { asked, impl };
};
const VERTEX = ['aiplatform.googleapis.com', 'v-key'];
const STUDIO = ['generativelanguage.googleapis.com', 's-key'];

Deno.test('keys: a plain key is AI Studio, "vertex a b" is both', () => {
   assertEquals(geminiKeys('AIzaX'), { vertex: null, studio: 'AIzaX' });
   assertEquals(geminiKeys(BOTH), { vertex: 'v-key', studio: 's-key' });
   assertEquals(geminiKeys('vertex v-key '), { vertex: 'v-key', studio: null });
   assertEquals(geminiStudioKey(BOTH), 's-key');
   assertThrows(() => geminiStudioKey('vertex v-key'));
});

Deno.test('switch off: AI Studio with the plain key', async () => {
   const f = fake();
   await geminiFetch('s-key', init(), 'm', f.impl);
   assertEquals(f.asked, [STUDIO]);
});

Deno.test('switch on: Vertex only, when it answers', async () => {
   const f = fake(200);
   assertEquals((await geminiFetch(BOTH, init(), 'm', f.impl)).status, 200);
   assertEquals(f.asked, [VERTEX]);
});

Deno.test('Vertex refuses us: AI Studio answers instead', async () => {
   for (const s of [401, 402, 403, 404, 429]) {
      const f = fake(s, 200);
      assertEquals((await geminiFetch(BOTH, init(), 'm', f.impl)).status, 200);
      assertEquals(f.asked, [VERTEX, STUDIO]);
   }
});

Deno.test('a wrong question or an overloaded Vertex is not asked twice', async () => {
   for (const s of [400, 500, 503]) {
      const f = fake(s);
      assertEquals((await geminiFetch(BOTH, init(), 'm', f.impl)).status, s);
      assertEquals(f.asked, [VERTEX]);
   }
});

Deno.test('a video uploaded to AI Studio is read by AI Studio', async () => {
   const f = fake();
   await geminiFetch(BOTH, init(JSON.stringify({ p: [{ fileData: { fileUri: 'https://x' } }] })), 'm', f.impl);
   assertEquals(f.asked, [STUDIO]);
});

// deno test --no-lock supabase/functions/_shared/base64.test.ts
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { encode } from 'https://deno.land/std@0.168.0/encoding/base64.ts';

import { fromBase64, toBase64 } from './base64.ts';

const std = (b: Uint8Array) => encode(b.slice().buffer as ArrayBuffer);
const made = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 7) & 0xff) as Uint8Array<ArrayBuffer>;

Deno.test('the same text and the same bytes as the standard library, at every edge of a piece', () => {
   for (const n of [0, 1, 2, 3, 255, 256, 8191, 8192, 8193, 16384, 65537, 300_001]) {
      const b = made(n);
      assertEquals(toBase64(b), std(b), `${n} bytes, packed`);
      assertEquals(fromBase64(std(b)), b, `${n} bytes, unpacked`);
   }
});

Deno.test('a view into a bigger buffer packs only its own bytes', () => {
   const b = made(20_000);
   assertEquals(toBase64(b.subarray(5, 9_000)), std(b.slice(5, 9_000)));
});

// The slow way came back seventeen times by copy and paste: every file goes through base64.ts.
Deno.test('no function packs a file with a spread any more', async () => {
   const slow: string[] = [];
   const walk = async (dir: URL) => {
      for await (const e of Deno.readDir(dir)) {
         const at = new URL(e.name + (e.isDirectory ? '/' : ''), dir);
         if (e.isDirectory) await walk(at);
         else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && /\+= String\.fromCharCode\(\.\.\./.test(await Deno.readTextFile(at))) slow.push(at.pathname);
      }
   };
   await walk(new URL('../', import.meta.url));
   assert(slow.length === 0, slow.join(', '));
});

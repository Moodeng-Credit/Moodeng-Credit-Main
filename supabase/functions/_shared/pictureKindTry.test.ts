import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { tryPictureLook } from './pictureKindTry.ts';

/** The header of a 2000 × 2000 PNG: so few bytes for its size that it is plain without being opened. */
const PNG = new Uint8Array(40);
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 7, 0xd0, 0, 0, 7, 0xd0, 8, 2]);

const storage = (saved: Record<string, Uint8Array>) => {
   const asked: string[] = [];
   const svc = {
      storage: {
         from: (bucket: string) => ({
            download: (path: string) => {
               asked.push(`${bucket}/${path}`);
               if (path === 'throws') return Promise.reject(new Error('no line'));
               const b = saved[`${bucket}/${path}`];
               return Promise.resolve(b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: 'Object not found' } });
            }
         })
      }
   };
   return { svc, asked };
};

Deno.test('a good file, a wrong bucket, a missing file, a broken line', async () => {
   const { svc, asked } = storage({ 'income-docs/a/b.png': PNG });
   const [good, ...others] = await tryPictureLook(svc, ['income-docs/a/b.png', 'secrets/x.png', 'no-slash', 'proof-requests/gone.jpg', 'income-docs/throws']);
   assert(typeof good.ms === 'number' && good.ms >= 0);
   assertEquals({ ...good, ms: 0 }, { file: 'income-docs/a/b.png', bytes: 40, kind: 'plain', bytesPerPixel: 40 / 4_000_000, smooth: null, ms: 0 });
   assertEquals(others, [
      { file: 'secrets/x.png', error: 'bucket' },
      { file: 'no-slash', error: 'bucket' },
      { file: 'proof-requests/gone.jpg', error: 'Object not found' },
      { file: 'income-docs/throws', error: 'no line' }
   ]);
   assertEquals(asked, ['income-docs/a/b.png', 'proof-requests/gone.jpg', 'income-docs/throws']);
});

Deno.test('at most 12 files', async () => {
   const { svc, asked } = storage({});
   const files = Array.from({ length: 15 }, (_, i) => `pre-screenings/${i}.jpg`);
   assertEquals((await tryPictureLook(svc, files)).map((l) => l.file), files.slice(0, 12));
   assertEquals(asked.length, 12);
});

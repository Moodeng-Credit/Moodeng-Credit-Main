// A locked PDF past the read's limits (10 files, 14 MB) is still found, so its password is asked for. Made-up data.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { readCallFollowupAnswers } from './callFollowups.ts';

// deno-lint-ignore no-explicit-any
type Any = any;

Deno.test('a locked PDF after ten photos is still found and asked about; an open one is not', async () => {
   const q: Any = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: Any) => Promise.resolve({ data: [], error: null }).then(ok) : k === 'maybeSingle' ? () => Promise.resolve({ data: null }) : () => q) });
   const svc: Any = { from: () => q, storage: { from: () => ({ download: (p: string) => Promise.resolve({ data: new Blob([p]) }) }) } };
   const asked: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(new Response('{}', { status: 500 }))) as Any;
   try {
      await readCallFollowupAnswers(
         svc,
         {
            user_id: 'u',
            items: [{ id: 'work', kind: 'proof', label: 'Your latest payslip' }] as Any,
            answers: {},
            files: [
               ...Array.from({ length: 10 }, (_, i) => ({ item: 'work', path: `t/${i}.jpg`, name: `${i}.jpg`, mime: 'image/jpeg', size: 1 })),
               { item: 'work', path: 't/open.pdf', name: 'open.pdf', mime: 'application/pdf', size: 1 },
               { item: 'work', path: 't/locked.pdf', name: 'locked.pdf', mime: 'application/pdf', size: 1 }
            ]
         },
         {
            openLocked: (path, bytes) => Promise.resolve(path.includes('locked') ? null : bytes),
            stillLocked: (files) => (asked.push(...files.map((f) => f.name)), Promise.resolve('')),
            forMs: 1000
         }
      );
   } finally {
      globalThis.fetch = real;
   }
   assertEquals(asked, ['locked.pdf']);
});

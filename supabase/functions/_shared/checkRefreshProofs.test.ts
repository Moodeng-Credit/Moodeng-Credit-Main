// Made-up rows only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { checkedLess, NOT_ADDED_UP } from './callFollowups.ts';
import { unreadLinks } from './checkRefresh.ts';
import { recheckProof } from './proofRequests.ts';

const row = (id: string, files: unknown, ai_read: { at?: string; worry?: string; unchecked?: boolean; marks?: unknown } | null) => ({
   id,
   user_id: 'u',
   files,
   submitted_at: '2026-12-10T10:00:00Z',
   ai_read
});

Deno.test('links to catch up: never read, sent again since, or red under the old bill rule; not the ones without files', () => {
   const rows = [
      row('never', [{ path: 'a' }], null),
      row('no files (papers came with the loan form)', [], null),
      row('null files', null, null),
      row('read', [{ path: 'a' }], { at: '2026-12-10T10:02:00Z', marks: [] }),
      row('read before each paper got a mark', [{ path: 'a' }], { at: '2026-12-10T10:02:00Z' }),
      row('read after, the AI gave no marks', [{ path: 'a' }], { at: '2026-12-28T03:00:00Z' }),
      row('read without our sums', [{ path: 'a' }], { at: '2026-12-16T10:02:00Z', unchecked: true }),
      row('sent again', [{ path: 'a' }], { at: '2026-12-09T10:02:00Z' }),
      row('old read without a time', [{ path: 'a' }], {}),
      row('red under the old bill rule', [{ path: 'a' }], { at: '2026-12-10T10:02:00Z', worry: 'serious' }),
      row('red since the new rule', [{ path: 'a' }], { at: '2026-12-16T10:02:00Z', worry: 'serious', marks: [] })
   ];
   assertEquals(
      unreadLinks(rows).map((r) => r.id),
      ['never', 'read before each paper got a mark', 'read without our sums', 'sent again', 'red under the old bill rule']
   );
});

Deno.test('a re-read without any sums never replaces one that had some; it does replace one that had none', async () => {
   // deno-lint-ignore no-explicit-any
   type Any = any;
   const saved: Any[] = [];
   const svc = (ai_read: unknown): Any => {
      const table = (name: string) => {
         const q: Any = new Proxy(
            {},
            {
               get: (_t, k) =>
                  k === 'then'
                     ? (ok: Any) => Promise.resolve({ data: [], error: null }).then(ok)
                     : k === 'maybeSingle'
                       ? () =>
                            Promise.resolve({
                               data:
                                  name === 'proof_requests'
                                     ? {
                                          id: 'p',
                                          user_id: 'u',
                                          items: [{ id: 'w', kind: 'proof', label: 'Payslip' }],
                                          answers: {},
                                          files: [{ item: 'w', path: 'a.jpg', name: 'a.jpg', mime: 'image/jpeg', size: 1 }],
                                          submitted_at: '2026-12-10T10:00:00Z',
                                          ai_read
                                       }
                                     : null
                            })
                       : k === 'update'
                         ? (v: Any) => (saved.push(v), q)
                         : () => q
            }
         );
         return q;
      };
      return {
         from: table,
         rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'g' : null }),
         storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob(['x']) }) }) }
      };
   };
   const real = globalThis.fetch;
   // The numbers can't be copied, the read itself works.
   globalThis.fetch = ((_u: Any, init: Any) =>
      Promise.resolve(
         String(init?.body).includes('You copy numbers')
            ? new Response('', { status: 500 })
            : new Response(
                 JSON.stringify({
                    candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: ['A payslip'], worry: 'none', why: [] }) }] } }]
                 })
              )
      )) as Any;
   try {
      const at = '2026-12-11T10:00:00Z';
      const kept = await recheckProof(
         svc({
            at,
            worry: 'some',
            checks: [
               { tone: 'warn', text: 'Not checked: b.pdf.' },
               { tone: 'warn', text: 'PHP 1,000 apart' }
            ]
         }),
         'p',
         { dry: false }
      );
      assertEquals([kept.ok, saved.length], [false, 0]);
      const better = await recheckProof(svc({ at, worry: 'some', unchecked: true }), 'p', { dry: false });
      assertEquals([better.ok, saved[0].ai_read.checks[0].text], [true, NOT_ADDED_UP]);
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('checked less: none now, or a file left out that was in before', () => {
   const sums = { checks: [{ tone: 'warn' as const, text: 'PHP 1,000 apart' }] };
   const left = { checks: [{ tone: 'warn' as const, text: 'Not checked: bank.pdf. …' }] };
   const none = { unchecked: true as const };
   assertEquals([checkedLess(none, sums), checkedLess(left, sums), checkedLess(none, left)], [true, true, true]);
   assertEquals(
      [checkedLess(sums, left), checkedLess(left, left), checkedLess(sums, sums), checkedLess(none, none), checkedLess(left, none)],
      [false, false, false, false, false]
   );
});

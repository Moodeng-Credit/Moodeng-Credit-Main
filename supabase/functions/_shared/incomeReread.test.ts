// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/incomeReread.test.ts
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type Extracted, readNumbers } from './incomeDocs.ts';

const doc = (o: Partial<Extracted>): Extracted => ({
   readable: true, unreadable_reason: null, doc_type: 'gcash_history', holder_name: 'Test Person', institution: 'GCash', currency: 'PHP',
   period_start: '2026-11-01', period_end: '2026-11-30', opening_balance: null, closing_balance: null, payslip: null, fields: [], transactions: [], visual_anomalies: [], ...o
});

Deno.test('readNumbers: the money of a history, with no name or description in it', () => {
   const n = readNumbers(doc({
      transactions: [
         { date: '2026-11-05', description: 'Received from Someone Real', amount: 9000, balance: null, page: 1, source_text: 'x' },
         { date: '2026-11-06', description: 'Sent', amount: -4000, balance: null, page: 1, source_text: 'x' }
      ]
   }));
   assertEquals([n.total_in, n.total_out], [9000, 4000]);
   assertEquals(n.rows, [['2026-11-05', 9000, null], ['2026-11-06', -4000, null]]);
   assertEquals(/Someone|Test Person/.test(JSON.stringify(n)), false);
});

Deno.test('readNumbers: an older saved read without fields or slips still works', () => {
   const old = { ...doc({ doc_type: 'payslip' }), fields: undefined, transactions: undefined } as unknown as Extracted;
   assertEquals(readNumbers(old).total_in, 0);
});

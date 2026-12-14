import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { paydayGapLines, perCutoffPhp } from './paydayGap.ts';

const base = {
   reason: 'Still waiting for my salary this cut off, need allowance for fare',
   pastReasons: ['My salary is delayed, need it for meals', 'Allowance while waiting for next payday'],
   requestedAt: '2026-11-29T05:13:00Z',
   lastRepaidAt: '2026-11-29T05:04:00Z',
   paymentUsd: 38.5,
   perCutoffPhp: 7000
};

Deno.test('payday gap: all three signals + headline', () => {
   const lines = paydayGapLines(base);
   assertEquals(lines.length, 4);
   assert(lines[0].startsWith('🪤 PAYDAY GAP'));
   assert(lines.some((l) => l.includes('3 of 3 requests')));
   assert(lines.some((l) => l.includes('9 min after repaying')));
   assert(lines.some((l) => l.includes('32% of one payday')));
});

Deno.test('payday gap: one signal has no headline, first-time reason is not a repeat', () => {
   const lines = paydayGapLines({ ...base, pastReasons: ['school fees'], lastRepaidAt: '2026-11-20T00:00:00Z', perCutoffPhp: 20000 });
   assertEquals(lines, []);
   const one = paydayGapLines({ ...base, lastRepaidAt: null, perCutoffPhp: null });
   assertEquals(one.length, 1);
   assert(one[0].startsWith('🔁'));
});

Deno.test('payday gap: repaid after asking, or long before, is not a re-borrow', () => {
   assertEquals(paydayGapLines({ ...base, reason: 'rent', lastRepaidAt: '2026-11-29T06:00:00Z', perCutoffPhp: null }), []);
   assertEquals(paydayGapLines({ ...base, reason: 'rent', lastRepaidAt: '2026-11-29T03:00:00Z', perCutoffPhp: null }), []);
});

Deno.test('payday gap: small payment against pay is fine', () => {
   assertEquals(paydayGapLines({ ...base, reason: 'rent', lastRepaidAt: null, perCutoffPhp: 15000 }), []);
});

Deno.test('perCutoffPhp: half-month payslip as is, monthly split in two, non-PHP none', () => {
   assertEquals(
      perCutoffPhp({ extracted: { doc_type: 'payslip', currency: 'PHP' }, metrics: { net_pay: 7000, months_covered: 0.49 } }),
      7000
   );
   assertEquals(
      perCutoffPhp({ extracted: { doc_type: 'payslip', currency: 'PHP' }, metrics: { net_pay: 20000, months_covered: 1 } }),
      10000
   );
   assertEquals(
      perCutoffPhp({ extracted: { doc_type: 'gcash_history', currency: 'PHP' }, metrics: { regular_deposits: [{ amount: 9000 }] } }),
      4500
   );
   assertEquals(
      perCutoffPhp({ extracted: { doc_type: 'payslip', currency: 'IDR' }, metrics: { net_pay: 3000000, months_covered: 1 } }),
      null
   );
   assertEquals(perCutoffPhp(null), null);
});

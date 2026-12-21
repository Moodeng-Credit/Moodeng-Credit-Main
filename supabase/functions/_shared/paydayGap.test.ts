import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { loadPaydayGap, paydayGapLines, perCutoffPhp } from './paydayGap.ts';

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
   assertEquals(perCutoffPhp({ extracted: { doc_type: 'payslip', currency: 'PHP' }, metrics: { net_pay: 7000, months_covered: 0.49 } }), 7000);
   assertEquals(perCutoffPhp({ extracted: { doc_type: 'payslip', currency: 'PHP' }, metrics: { net_pay: 20000, months_covered: 1 } }), 10000);
   assertEquals(perCutoffPhp({ extracted: { doc_type: 'gcash_history', currency: 'PHP' }, metrics: { regular_deposits: [{ amount: 9000 }] } }), 4500);
   assertEquals(perCutoffPhp({ extracted: { doc_type: 'payslip', currency: 'IDR' }, metrics: { net_pay: 3000000, months_covered: 1 } }), null);
   assertEquals(perCutoffPhp(null), null);
});

Deno.test('payday gap: pay on a payslip in somebody else’s name is not their payday', async () => {
   const slip = (holder: string, over: Record<string, unknown> = {}) => ({
      user_id: 'u1',
      status: 'done',
      doc_type: 'payslip',
      decision: null,
      created_at: new Date().toISOString(),
      extracted: { doc_type: 'payslip', currency: 'PHP', holder_name: holder },
      metrics: { net_pay: 7000, months_covered: 0.49 },
      ...over
   });
   const loan = { id: 'l1', reason: 'rent', created_at: new Date().toISOString(), borrower_user_id: 'u1', total_repayment_amount: 38.5 };
   const lines = async (...docs: unknown[]) => {
      const rows: Record<string, unknown[]> = { income_documents: docs, kyc_identities: [{ full_name: 'Andres Demo Reyes' }] };
      const from = (table: string) => {
         const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: rows[table] ?? [], error: null }) };
         for (const k of ['select', 'eq', 'neq', 'not', 'lt', 'gte', 'order', 'limit']) q[k] = () => q;
         return q;
      };
      return await loadPaydayGap({ from } as never, loan as never);
   };
   assertEquals((await lines(slip('ANDRES REYES'))).length, 1);
   assertEquals(await lines(slip('LORNA S CRUZ')), []);
   assertEquals((await lines(slip('LORNA S CRUZ'), slip('ANDRES REYES'))).length, 1);
   assertEquals((await lines(slip('LORNA S CRUZ', { decision: 'approved' }))).length, 1);
});

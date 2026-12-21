// Made-up borrowers for the evidence sign-up switch tests (src/test/evidenceSignupOff.test.ts). Nobody here is real.
import type { IntakeAnswers, IntakeRead, IntakeReads } from '@/lib/intake/cards';

const file = (card: string, n = 1) => ({ files: [{ path: `t/intake-${card}-${n}.jpg`, name: `${card}.jpg`, mime: 'image/jpeg', size: 1 }] });
const read = (card: string, extra: Partial<IntakeRead>): IntakeRead => ({
   path: `t/intake-${card}-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'other',
   monthly_php: null,
   period_days: null,
   currency: 'PHP',
   warnings: [],
   ...extra
});

export type Borrower = { name: string; a: IntakeAnswers; r: IntakeReads };

export const BORROWERS: Borrower[] = [
   {
      // Maria Santos: a job, paid on the 15th and 30th, a payslip read, everything answered.
      name: 'Maria Santos (job, payslip)',
      a: {
         work: 'job',
         payday: 'd1530',
         worktime: { type: 'full', days: 5 },
         band: 'b14',
         side: { has: 'no', from: [], amount: null },
         proof: file('proof'),
         debts: { has: 'no', who: [], monthly: null, late: null },
         purpose: { v: 'bills' },
         payback: 'payday'
      },
      r: {
         proof: read('proof', { doc_type: 'payslip', monthly_php: 17_500, period_days: 30, holder_name: 'Maria Santos', period_start: '2026-11-01', period_end: '2026-11-30' })
      }
   },
   {
      // Jose Reyes: sells, said ₱10–14k kept, a GCash history as proof, lending app debt, short route.
      name: 'Jose Reyes (sell, GCash history, lending app)',
      a: {
         work: 'sell',
         sales: 30_000,
         band: 'b10',
         side: { has: 'yes', from: ['ride'], amount: 2_000 },
         proof: file('proof'),
         rent: { mode: 'pay', amount: 3_000 },
         bills: { none: false, amount: 1_500 },
         late: { v: 'no', amount: null },
         debts: { has: 'yes', who: ['app'], monthly: 1_200, late: 'no' },
         appdebt: { total: 4_000, why: 'limit' },
         bill: file('bill'),
         purpose: { v: 'stock' },
         payback: 'side',
         backup: 'wait'
      },
      r: {
         proof: read('proof', { doc_type: 'gcash_history', monthly_php: 11_000, period_days: 31, monthly_in: 12_000 }),
         bill: read('bill', { amount_due: 1_400, months_late: 0 })
      }
   },
   {
      // Ana Cruz: money from her children, not finished yet (cards still open).
      name: 'Ana Cruz (family, half way)',
      a: { work: 'family', famwho: 'children', famoften: 'month', famwhen: 'end', band: 'u10' },
      r: {}
   },
   {
      // Pedro Garcia: a job, the statement rule on, nothing read yet.
      name: 'Pedro Garcia (job, statement rule, no read)',
      a: { work: 'job', payday: 'end', worktime: { type: 'part', days: 3 }, band: 'b20', proof: { files: [], skipped: true } },
      r: { rules: { history30: true } }
   }
];

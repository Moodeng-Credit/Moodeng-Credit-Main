// Admin → Users → Compare: rows from the stored numbers, the order, and what is missing across the list.
// Everyone here is made up.
import { describe, expect, it } from 'vitest';

import { compareRows, KNOWN_MAX, median, missingCounts, missingKeys, sortCompare } from '@/app/admin/scorecard/compareModel';
import { buildIncomePicture, incomeKnown, incomeNumbers, parseStoredIncome, type StoredIncome } from '@/app/admin/scorecard/incomePicture';
import { SCORECARD_RULES_VERSION } from '@/app/admin/scorecard/scorecardModel';
import type { StoredScorecard } from '@/app/admin/scorecard/scorecardStore';

const income = (over: Partial<StoredIncome> = {}): StoredIncome => ({
   v: 1,
   currency: 'PHP',
   gross: 20000,
   net: 14000,
   left: 70,
   government: 10,
   loans: 18,
   attendance: 0,
   company: 2,
   unexplained: 0,
   lenders: 2,
   detail: 'lines',
   period_days: 30,
   landing: 14000,
   landing_named: true,
   history_days: 35,
   missing: [],
   ...over
});

const stored = (id: string, over: Partial<StoredScorecard> = {}): [string, StoredScorecard] => [
   id,
   {
      user_id: id,
      gambling: null,
      job: null,
      ambition: null,
      income_proof: null,
      adds_up: null,
      answers: null,
      call: null,
      identity: null,
      accounts: null,
      fraud: null,
      repays: null,
      gscore: null,
      seen: 5,
      verdict: null,
      weak_musts: [],
      rules_version: SCORECARD_RULES_VERSION,
      income: income(),
      computed_at: '2026-12-14T00:00:00.000Z',
      ...over
   }
];

const person = (id: string, role = 'borrower') => ({
   id,
   user_role: role,
   username: `user_${id}`,
   display_name: `Test ${id.toUpperCase()}`
});

describe('incomeNumbers', () => {
   it('a payslip with lines: whole percents of gross, lenders counted, nothing but numbers and keys', () => {
      const pic = buildIncomePicture({
         docs: [
            {
               created_at: '2026-12-01T00:00:00.000Z',
               doc_type: 'payslip',
               extracted: {
                  payslip: {
                     employer: 'Test Works Inc.',
                     gross_pay: 20000,
                     net_pay: 14000,
                     total_deductions: 6000,
                     deduction_lines: [
                        { label: 'SSS', amount: 2000 },
                        { label: 'Coop Loan', amount: 2500 },
                        { label: 'Pag-IBIG Loan', amount: 1100 },
                        { label: 'Meals', amount: 400 }
                     ]
                  }
               }
            }
         ],
         scans: []
      });
      const n = incomeNumbers(pic as NonNullable<typeof pic>);
      expect(n).toMatchObject({
         v: 1,
         gross: 20000,
         net: 14000,
         left: 70,
         government: 10,
         loans: 18,
         company: 2,
         unexplained: 0,
         lenders: 2,
         detail: 'lines'
      });
      expect(n.missing).toEqual(['history']);
      expect(JSON.stringify(n)).not.toMatch(/Test Works|Coop|SSS/);
      // payslip + its kinds read; no landing, no history.
      expect(incomeKnown(n)).toBe(2);
   });

   it('no payslip: shares are null, never 0', () => {
      const pic = buildIncomePicture({ docs: [], scans: [] });
      const n = incomeNumbers(pic as NonNullable<typeof pic>);
      expect(n.left).toBeNull();
      expect(n.loans).toBeNull();
      expect(incomeKnown(n)).toBe(0);
   });

   it('reads back what it stored; anything else is null', () => {
      const n = income();
      expect(parseStoredIncome(JSON.parse(JSON.stringify(n)))).toEqual(n);
      expect(parseStoredIncome(null)).toBeNull();
      expect(parseStoredIncome({ gross: 1 })).toBeNull();
      expect(parseStoredIncome('x')).toBeNull();
   });

   it('a total-only payslip or an unexplained part does not count as "kinds known"', () => {
      expect(incomeKnown(income({ detail: 'total' }))).toBe(3);
      expect(incomeKnown(income({ missing: ['unexplained'] }))).toBe(3);
      expect(incomeKnown(income({ history_days: 4 }))).toBe(3);
      expect(incomeKnown(income({ landing_named: false }))).toBe(3);
      expect(incomeKnown(income())).toBe(4);
   });
});

describe('compareRows', () => {
   const map = new Map([stored('a'), stored('b', { income: null, seen: 9 }), stored('c', { seen: 12, repays: 100, gscore: 70 })]);

   it('borrowers only; known = the numbers seen plus the income things; not worked out = no known', () => {
      const rows = compareRows([person('a'), person('b'), person('c'), person('d'), person('z', 'lender')], map);
      expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
      expect(rows[0]).toMatchObject({ name: 'Test A', worked: true, known: 9 });
      expect(rows[1]).toMatchObject({ worked: false, known: null });
      expect(rows[2].known).toBe(KNOWN_MAX);
      expect(rows[3]).toMatchObject({ worked: false, known: null, income: null });
      expect(missingKeys(rows[1])).toEqual(['not_worked']);
   });
});

describe('sortCompare', () => {
   const rows = compareRows(
      [person('a'), person('b'), person('c'), person('d')],
      new Map([
         stored('a', { income: income({ left: 70, loans: 18 }) }),
         stored('b', { income: income({ left: 90, loans: 0 }) }),
         stored('c', { income: income({ gross: null, left: null, loans: null, detail: null }) }),
         stored('d', { income: null })
      ])
   );

   it('highest or lowest first; no number is always last, never read as 0', () => {
      expect(sortCompare(rows, 'left', 'high').map((r) => r.id)).toEqual(['b', 'a', 'c', 'd']);
      expect(sortCompare(rows, 'left', 'low').map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
      expect(sortCompare(rows, 'loans', 'low').map((r) => r.id)).toEqual(['b', 'a', 'c', 'd']);
   });

   it('a total-only payslip has no loans number: it never ranks as "no loans"; rupiah is not ranked against pesos', () => {
      const pic = buildIncomePicture({
         docs: [
            {
               created_at: '2026-12-01T00:00:00.000Z',
               doc_type: 'payslip',
               extracted: {
                  period_start: '2026-11-01',
                  period_end: '2026-11-15',
                  payslip: { gross_pay: 30000, net_pay: 6000, total_deductions: 24000 }
               }
            }
         ],
         scans: []
      });
      const total = incomeNumbers(pic as NonNullable<typeof pic>);
      expect(total).toMatchObject({ detail: 'total', loans: null, government: null, unexplained: 80, left: 20, period_days: 15 });
      const more = compareRows(
         [person('t'), person('b'), person('r')],
         new Map([
            stored('t', { income: total }),
            stored('b', { income: income({ loans: 5 }) }),
            stored('r', { income: income({ currency: 'IDR', gross: 5000000, loans: 9 }) })
         ])
      );
      expect(sortCompare(more, 'loans', 'low').map((r) => r.id)).toEqual(['b', 'r', 't']);
      expect(sortCompare(more, 'gross', 'high').map((r) => r.id)).toEqual(['t', 'b', 'r']);
   });

   it('the middle value leaves out people with no number', () => {
      expect(median(rows, 'left')).toBe(80);
      expect(median([], 'left')).toBeNull();
   });
});

describe('missingCounts', () => {
   it('counts each thing across the list, in order, and "not worked out" for rows with no income numbers', () => {
      const rows = compareRows(
         [person('a'), person('b'), person('c')],
         new Map([
            stored('a', { income: income({ missing: ['payslip', 'history_long'] }) }),
            stored('b', { income: income({ missing: ['payslip'] }) })
         ])
      );
      expect(missingCounts(rows)).toEqual([
         { key: 'not_worked', label: 'Income not worked out yet', n: 1 },
         { key: 'payslip', label: 'No payslip', n: 2 },
         { key: 'history_long', label: 'Under a month of history', n: 1 }
      ]);
   });
});

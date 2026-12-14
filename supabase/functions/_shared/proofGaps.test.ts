import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { bankInOf, gapsForPreScreening, longestGapOf, proofGaps } from './proofGaps.ts';

const TODAY = '2026-12-02';
const codes = (x: Array<{ code: string }>) => x.map((i) => i.code);

Deno.test('one payslip of two cut-offs → asks for the other cut-off by its dates', () => {
   const g = proofGaps({
      today: TODAY,
      name: 'Ana Reyes',
      docs: [{ kind: 'payslip', holder: 'Ana Reyes', period_start: '2026-11-01', period_end: '2026-11-15' }]
   });
   assertEquals(codes(g), ['payslip_other_half']);
   assertEquals(g[0].en, 'Your payslip is for Nov 1–15. Please also send your payslip for the other cut-off, Nov 16–30.');
   const second = proofGaps({
      today: TODAY,
      name: 'Ana',
      docs: [{ kind: 'payslip', holder: 'Ana', period_start: '2026-11-16', period_end: '2026-11-30' }]
   });
   assertEquals(second[0].en.endsWith('Nov 1–15.'), true);
   // A monthly payslip, or both halves sent: nothing missing.
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana',
         docs: [{ kind: 'payslip', holder: 'Ana', period_start: '2026-11-01', period_end: '2026-11-30' }]
      }),
      []
   );
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana',
         docs: [
            { kind: 'payslip', holder: 'Ana', period_start: '2026-11-01', period_end: '2026-11-15' },
            { kind: 'payslip', holder: 'Ana', period_start: '2026-11-16', period_end: '2026-11-30' }
         ]
      }),
      []
   );
});

Deno.test('unknown is not missing: no dates, no item', () => {
   assertEquals(
      proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'payslip', holder: 'Ana', period_start: null, period_end: null }] }),
      []
   );
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana',
         docs: [{ kind: 'history', holder: null, period_start: null, period_end: null, from: null, to: null }]
      }),
      []
   );
});

Deno.test('a history covering part of the last 30 days → the exact dates still missing', () => {
   const g = proofGaps({
      today: TODAY,
      name: 'Ana',
      docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, from: '2026-11-20', to: '2026-12-01' }]
   });
   assertEquals(codes(g), ['history_dates']);
   assertEquals(g[0].en, 'Your screenshots show Nov 20 to Dec 1. Please scroll down further and also send Nov 2 to Nov 19, every screen.');
   // A full month: nothing; a hole in the middle: asked gently.
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana',
         docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, from: '2026-11-01', to: '2026-12-01' }]
      }),
      []
   );
   const hole = proofGaps({
      today: TODAY,
      name: 'Ana',
      docs: [
         {
            kind: 'history',
            holder: 'Ana',
            period_start: null,
            period_end: null,
            from: '2026-11-01',
            to: '2026-12-01',
            longest_gap: { from: '2026-11-08', to: '2026-11-19', days: 12 }
         }
      ]
   });
   assertEquals(codes(hole), ['history_hole']);
});

Deno.test('most money in from one bank account → ask for that account, with its last digits', () => {
   const lines = [
      { amount: 4500, description: 'Received GCash from BPI /VYBE by BPI with account ending in 1234 and invoice no. 99' },
      { amount: 4000, description: 'Received GCash from BPI /VYBE by BPI with account ending in 1234 and invoice no. 98' },
      { amount: 800, description: 'Cashin from GoTyme Bank' },
      { amount: 1200, description: 'Received GCash from 09** *** 1111' },
      { amount: -300, description: 'Payment to Meralco' }
   ];
   const bank = bankInOf(lines);
   assertEquals(bank[0], { source: 'BPI', ending: '1234', php: 8500, count: 2 });
   assertEquals(bank[1].source, 'GoTyme');
   const g = proofGaps({
      today: TODAY,
      name: 'Ana',
      docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, money_in: 10500, bank_in: bank }]
   });
   assertEquals(codes(g), ['bank_source']);
   assertEquals(
      g[0].en,
      "₱8,500 came into your account from a BPI account ending 1234. Please send that BPI account's history for the same month, so we can see where the money comes from."
   );
   // A small share of what came in: not asked.
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana',
         docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, money_in: 50000, bank_in: bank }]
      }),
      []
   );
});

Deno.test("another person's name; too old; at most 2, wrong name first", () => {
   const g = proofGaps({
      today: TODAY,
      name: 'Ana Reyes',
      docs: [
         { kind: 'history', holder: 'Jose Cruz', period_start: null, period_end: null, from: '2026-09-01', to: '2026-09-30' },
         { kind: 'payslip', holder: 'Ana Reyes', period_start: '2026-09-01', period_end: '2026-09-15' }
      ]
   });
   assertEquals(codes(g), ['not_their_name', 'too_old']);
   // Same surname or a nickname is not "another name" (one shared word of 3+ letters is enough).
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana Marie Reyes',
         docs: [{ kind: 'history', holder: 'A. M. REYES', period_start: null, period_end: null }]
      }),
      []
   );
});

Deno.test('longest stretch with no lines', () => {
   assertEquals(longestGapOf(['2026-11-01', '2026-11-03', '2026-11-15', '2026-11-16']), { from: '2026-11-04', to: '2026-11-14', days: 11 });
   assertEquals(longestGapOf(['2026-11-01', '2026-11-05']), null);
});

Deno.test('a 15-day payslip with no dates kept → the other cut-off, no invented dates', () => {
   const g = proofGaps({
      today: TODAY,
      name: 'Ana',
      docs: [{ kind: 'payslip', holder: 'Ana', period_start: null, period_end: null, period_days: 15 }]
   });
   assertEquals(codes(g), ['payslip_other_half']);
   assertEquals(/Nov|Dec/.test(g[0].en), false);
   assertEquals(
      proofGaps({
         today: TODAY,
         name: 'Ana',
         docs: [{ kind: 'payslip', holder: 'Ana', period_start: null, period_end: null, period_days: 30 }]
      }),
      []
   );
});

// ── Real cases from 2026-12-02 (names changed, numbers kept) ─────────────────────────────────────

const card = (o: Record<string, unknown>) => ({ readable: true, status: 'read', ...o });

Deno.test('real: a payslip every two weeks (Oct 24–Nov 6) → the next one, Nov 7–20, not "Oct 1–15"', () => {
   const g = proofGaps({
      today: TODAY,
      name: 'Juan Dela',
      docs: [{ kind: 'payslip', holder: 'Juan Dela', period_start: '2026-10-24', period_end: '2026-11-06' }]
   });
   assertEquals(g[0].en, 'Your payslip is for Oct 24–Nov 6. Please also send your payslip for the other cut-off, Nov 7–20.');
});

Deno.test('real: GCash cash-ins from MariBank are most of the money in → ask for the MariBank account', () => {
   const g = gapsForPreScreening(
      {
         name: 'Ana Maria Cruz',
         intake_reads: {
            gcash: card({
               doc_type: 'gcash_history',
               history: {
                  from: '2026-11-03',
                  to: '2026-12-01',
                  money_in: 5201,
                  largest_in: [
                     { php: 2000, date: '2026-11-28', text: 'Cashin from MariBank 3:46 PM Cashin from MariBank +2,000.00' },
                     { php: 1000, date: '2026-11-28', text: 'Cashin from MariBank 1:40 PM Cashin from MariBank +1,000.00' },
                     { php: 400, date: '2026-11-28', text: 'Cashin from MariBank 1:10 PM Cashin from MariBank +400.00' }
                  ]
               }
            }) as never
         }
      },
      { today: TODAY }
   );
   assertEquals(codes(g), ['bank_source']);
   assertEquals(g[0].en.startsWith('₱3,400 came into your account from a MariBank account.'), true);
});

Deno.test('real: GCash from Nov 8 with ₱11,000 from BPI → the missing days AND the BPI account', () => {
   const g = gapsForPreScreening(
      {
         name: 'Rico Santos',
         intake_reads: {
            gcash: card({
               doc_type: 'gcash_history',
               history: {
                  from: '2026-11-08',
                  to: '2026-12-01',
                  money_in: 15675,
                  largest_in: [
                     { php: 9000, text: 'Cashin from BPI / VYBE by BPI 12:09 AM Cashin from BPI / VYB' },
                     { php: 2000, text: 'Cashin from BPI / VYBE by BPI 1:20 PM Cashin from BPI / VYBE' },
                     { php: 2000, text: 'Send Money 11:20 PM Send Money +2,000.00' }
                  ]
               }
            }) as never
         }
      },
      { today: TODAY }
   );
   assertEquals(codes(g), ['history_dates', 'bank_source']);
   assertEquals(g[1].en.startsWith('₱11,000 came into your account from a BPI account.'), true);
});

Deno.test(
   'real: transfers from an account in their own full name → ask for that account (a shared surname alone is family, not asked)',
   () => {
      const own = gapsForPreScreening(
         {
            name: 'Rosa Lyn Mercado',
            intake_reads: {
               gcash: card({
                  doc_type: 'bank_statement',
                  history: {
                     from: '2026-11-01',
                     to: '2026-12-01',
                     money_in: 45579,
                     largest_in: [
                        { php: 16811, text: 'Transfer from Rosa Lyn Dizon Mercado 14 NOV Mercado' },
                        { php: 8520, text: 'Rosa Lyn Dizon Mercado Transfer 30 NOV Rosa Lyn' },
                        { php: 5000, text: 'Carla Mae Santos Transfer 02 NOV Carla Mae' }
                     ]
                  }
               }) as never
            }
         },
         { today: TODAY }
      );
      assertEquals(codes(own), ['own_transfer']);
      assertEquals(own[0].en.startsWith('₱25,331 came in from another account in your own name.'), true);
      const family = proofGaps({
         today: TODAY,
         name: 'Rosa Lyn Mercado',
         docs: [
            {
               kind: 'history',
               holder: null,
               period_start: null,
               period_end: null,
               money_in: 20000,
               largest_in: [{ php: 15000, text: 'Transfer from Pedro Mercado' }]
            }
         ]
      });
      assertEquals(family, []);
   }
);

Deno.test('real: a bank statement for Nov 20–27 only → asks for Nov 2–19', () => {
   const g = gapsForPreScreening(
      {
         name: 'Liza Bautista',
         intake_reads: {
            gcash: card({
               doc_type: 'bank_statement',
               history: { from: '2026-11-20', to: '2026-11-27', money_in: 27500, largest_in: [] }
            }) as never
         }
      },
      { today: TODAY }
   );
   assertEquals(g[0].en, 'Your screenshots show Nov 20 to Nov 27. Please scroll down further and also send Nov 2 to Nov 19, every screen.');
});

Deno.test("real: a 15-day payslip card without dates borrows the grader's dates (Nov 1–15 → Nov 16–30)", () => {
   const g = gapsForPreScreening(
      {
         name: 'Mark Ramos',
         intake_reads: { proof: card({ doc_type: 'payslip', period_days: 15 }) as never },
         grade: { income: { read: { readable: true, doc_type: 'payslip', period_start: '2026-11-01', period_end: '2026-11-15' } } }
      },
      { today: TODAY }
   );
   assertEquals(g[0].en, 'Your payslip is for Nov 1–15. Please also send your payslip for the other cut-off, Nov 16–30.');
   assertEquals(
      gapsForPreScreening(
         { name: 'X', intake_reads: { proof: card({ doc_type: 'payslip', period_days: 15 }) as never } },
         { today: TODAY, market: 'ID' }
      ),
      []
   );
});

Deno.test('real: an old one-cut-off payslip (Sep 26–Oct 10) → only "send the latest month", not the old other cut-off', () => {
   const g = proofGaps({
      today: TODAY,
      name: 'Carl Abad',
      docs: [{ kind: 'payslip', holder: 'Carl Abad', period_start: '2026-09-26', period_end: '2026-10-10' }]
   });
   assertEquals(codes(g), ['too_old']);
   const undated = proofGaps({
      today: TODAY,
      name: 'Carl',
      docs: [{ kind: 'payslip', holder: 'Carl', period_start: '2026-09-01', period_end: '2026-09-15', period_days: 15 }]
   });
   assertEquals(codes(undated), ['too_old']);
});

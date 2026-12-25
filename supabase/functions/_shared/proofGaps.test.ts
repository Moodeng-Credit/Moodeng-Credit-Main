import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { bankInOf, gapsForPreScreening, longestGapOf, otherCutoff, proofGaps } from './proofGaps.ts';

const TODAY = '2026-12-02';
const codes = (x: Array<{ code: string }>) => x.map((i) => i.code);

Deno.test('one payslip of two cut-offs → asks for the other cut-off by its dates', () => {
   const g = proofGaps({ today: TODAY, name: 'Ana Reyes', docs: [{ kind: 'payslip', holder: 'Ana Reyes', period_start: '2026-11-01', period_end: '2026-11-15' }] });
   assertEquals(codes(g), ['payslip_other_half']);
   assertEquals(g[0].en, 'Your payslip is for Nov 1–15. Please also send your payslip for the other cut-off, Nov 16–30.');
   const second = proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'payslip', holder: 'Ana', period_start: '2026-11-16', period_end: '2026-11-30' }] });
   assertEquals(second[0].en.endsWith('Nov 1–15.'), true);
   // A monthly payslip, or both halves sent: nothing missing.
   assertEquals(proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'payslip', holder: 'Ana', period_start: '2026-11-01', period_end: '2026-11-30' }] }), []);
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
   assertEquals(proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'payslip', holder: 'Ana', period_start: null, period_end: null }] }), []);
   assertEquals(proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'history', holder: null, period_start: null, period_end: null, from: null, to: null }] }), []);
});

Deno.test('a history covering part of the last 30 days → the exact dates still missing', () => {
   const g = proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, from: '2026-11-20', to: '2026-12-01' }] });
   assertEquals(codes(g), ['history_dates']);
   assertEquals(g[0].en, 'Your screenshots show Nov 20 to Dec 1. Please scroll down further and also send Nov 2 to Nov 19, every screen.');
   // A full month: nothing; a hole in the middle: asked gently.
   assertEquals(proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, from: '2026-11-01', to: '2026-12-01' }] }), []);
   const hole = proofGaps({
      today: TODAY,
      name: 'Ana',
      docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, from: '2026-11-01', to: '2026-12-01', longest_gap: { from: '2026-11-08', to: '2026-11-19', days: 12 } }]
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
   const g = proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, money_in: 10500, bank_in: bank }] });
   assertEquals(codes(g), ['bank_source']);
   assertEquals(g[0].en, '₱8,500 came into your account from a BPI account ending 1234. Please send that BPI account\'s history for the same month, so we can see where the money comes from.');
   // A small share of what came in: not asked.
   assertEquals(proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'history', holder: 'Ana', period_start: null, period_end: null, money_in: 50000, bank_in: bank }] }), []);
});

Deno.test('another person\'s name; too old; at most 2, wrong name first', () => {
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
   assertEquals(proofGaps({ today: TODAY, name: 'Ana Marie Reyes', docs: [{ kind: 'history', holder: 'A. M. REYES', period_start: null, period_end: null }] }), []);
});

Deno.test('longest stretch with no lines', () => {
   assertEquals(longestGapOf(['2026-11-01', '2026-11-03', '2026-11-15', '2026-11-16']), { from: '2026-11-04', to: '2026-11-14', days: 11 });
   assertEquals(longestGapOf(['2026-11-01', '2026-11-05']), null);
});

Deno.test('a 15-day payslip with no dates kept → the other cut-off, no invented dates', () => {
   const g = proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'payslip', holder: 'Ana', period_start: null, period_end: null, period_days: 15 }] });
   assertEquals(codes(g), ['payslip_other_half']);
   assertEquals(/Nov|Dec/.test(g[0].en), false);
   assertEquals(proofGaps({ today: TODAY, name: 'Ana', docs: [{ kind: 'payslip', holder: 'Ana', period_start: null, period_end: null, period_days: 30 }] }), []);
});

// ── Made-up cases in the shapes seen on 2026-12-02 (every name, date and number is invented) ─────────────────────────────────────


const card = (o: Record<string, unknown>) => ({ readable: true, status: 'read', ...o });

Deno.test('seen: a payslip every two weeks (Oct 20–Nov 2) → the next one, Nov 3–16, not "Oct 1–15"', () => {
   const g = proofGaps({ today: TODAY, name: 'Juan Dela', docs: [{ kind: 'payslip', holder: 'Juan Dela', period_start: '2026-10-20', period_end: '2026-11-02' }] });
   assertEquals(g[0].en, 'Your payslip is for Oct 20–Nov 2. Please also send your payslip for the other cut-off, Nov 3–16.');
});

Deno.test('seen: GCash cash-ins from MariBank are most of the money in → ask for the MariBank account', () => {
   const g = gapsForPreScreening(
      {
         name: 'Ana Maria Cruz',
         intake_reads: {
            gcash: card({
               doc_type: 'gcash_history',
               history: {
                  from: '2026-11-03',
                  to: '2026-12-01',
                  money_in: 6480,
                  largest_in: [
                     { php: 2500, date: '2026-11-24', text: 'Cashin from MariBank 2:15 PM Cashin from MariBank +2,500.00' },
                     { php: 1200, date: '2026-11-24', text: 'Cashin from MariBank 11:05 AM Cashin from MariBank +1,200.00' },
                     { php: 600, date: '2026-11-24', text: 'Cashin from MariBank 10:30 AM Cashin from MariBank +600.00' }
                  ]
               }
            }) as never
         }
      },
      { today: TODAY }
   );
   assertEquals(codes(g), ['bank_source']);
   assertEquals(g[0].en.startsWith('₱4,300 came into your account from a MariBank account.'), true);
});

Deno.test('seen: GCash from Nov 9 with ₱10,500 from BPI → the missing days AND the BPI account', () => {
   const g = gapsForPreScreening(
      {
         name: 'Rico Santos',
         intake_reads: {
            gcash: card({
               doc_type: 'gcash_history',
               history: {
                  from: '2026-11-09',
                  to: '2026-12-01',
                  money_in: 14930,
                  largest_in: [
                     { php: 8000, text: 'Cashin from BPI / VYBE by BPI 9:30 AM Cashin from BPI / VYB' },
                     { php: 2500, text: 'Cashin from BPI / VYBE by BPI 4:45 PM Cashin from BPI / VYBE' },
                     { php: 1800, text: 'Send Money 6:10 PM Send Money +1,800.00' }
                  ]
               }
            }) as never
         }
      },
      { today: TODAY }
   );
   assertEquals(codes(g), ['history_dates', 'bank_source']);
   assertEquals(g[1].en.startsWith('₱10,500 came into your account from a BPI account.'), true);
});

Deno.test('seen: transfers from an account in their own full name → ask for that account (a shared surname alone is family, not asked)', () => {
   const own = gapsForPreScreening(
      {
         name: 'Rosa Lyn Mercado',
         intake_reads: {
            gcash: card({
               doc_type: 'bank_statement',
               history: {
                  from: '2026-11-01',
                  to: '2026-12-01',
                  money_in: 46380,
                  largest_in: [
                     { php: 17240, text: 'Transfer from Rosa Lyn Dizon Mercado 14 NOV Mercado' },
                     { php: 9310, text: 'Rosa Lyn Dizon Mercado Transfer 30 NOV Rosa Lyn' },
                     { php: 5000, text: 'Carla Mae Santos Transfer 02 NOV Carla Mae' }
                  ]
               }
            }) as never
         }
      },
      { today: TODAY }
   );
   assertEquals(codes(own), ['own_transfer']);
   assertEquals(own[0].en.startsWith('₱26,550 came in from another account in your own name.'), true);
   const family = proofGaps({
      today: TODAY,
      name: 'Rosa Lyn Mercado',
      docs: [{ kind: 'history', holder: null, period_start: null, period_end: null, money_in: 20000, largest_in: [{ php: 15000, text: 'Transfer from Pedro Mercado' }] }]
   });
   assertEquals(family, []);
});

Deno.test('seen: a bank statement for Nov 19–26 only → asks for Nov 2–18', () => {
   const g = gapsForPreScreening(
      { name: 'Liza Bautista', intake_reads: { gcash: card({ doc_type: 'bank_statement', history: { from: '2026-11-19', to: '2026-11-26', money_in: 24380, largest_in: [] } }) as never } },
      { today: TODAY }
   );
   assertEquals(g[0].en, 'Your screenshots show Nov 19 to Nov 26. Please scroll down further and also send Nov 2 to Nov 18, every screen.');
});

Deno.test('seen: a 15-day payslip card without dates borrows the grader\'s dates (Nov 1–15 → Nov 16–30)', () => {
   const g = gapsForPreScreening(
      {
         name: 'Mark Ramos',
         intake_reads: { proof: card({ doc_type: 'payslip', period_days: 15 }) as never },
         grade: { income: { read: { readable: true, doc_type: 'payslip', period_start: '2026-11-01', period_end: '2026-11-15' } } }
      },
      { today: TODAY }
   );
   assertEquals(g[0].en, 'Your payslip is for Nov 1–15. Please also send your payslip for the other cut-off, Nov 16–30.');
   assertEquals(gapsForPreScreening({ name: 'X', intake_reads: { proof: card({ doc_type: 'payslip', period_days: 15 }) as never } }, { today: TODAY, market: 'ID' }), []);
});

Deno.test('seen: an old one-cut-off payslip (Sep 21–Oct 5) → only "send the latest month", not the old other cut-off', () => {
   const g = proofGaps({ today: TODAY, name: 'Carl Abad', docs: [{ kind: 'payslip', holder: 'Carl Abad', period_start: '2026-09-21', period_end: '2026-10-05' }] });
   assertEquals(codes(g), ['too_old']);
   const undated = proofGaps({ today: TODAY, name: 'Carl', docs: [{ kind: 'payslip', holder: 'Carl', period_start: '2026-09-01', period_end: '2026-09-15', period_days: 15 }] });
   assertEquals(codes(undated), ['too_old']);
});


Deno.test('a first-half payslip: the second half once the month is over, else the half before', () => {
   assertEquals(otherCutoff('2026-12-01', '2026-12-15', '2026-12-24'), { from: '2026-11-16', to: '2026-11-30' });
   assertEquals(otherCutoff('2026-12-01', '2026-12-15', '2026-12-31'), { from: '2026-12-16', to: '2026-12-31' });
   assertEquals(otherCutoff('2027-01-01', '2027-01-15', '2027-01-20'), { from: '2026-12-16', to: '2026-12-31' });
});

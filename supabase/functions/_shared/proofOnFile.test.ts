// TELEGRAM_BOT_TOKEN=x deno test -A --no-check --no-lock --node-modules-dir=none supabase/functions/_shared/proofOnFile.test.ts
// Made-up people and amounts.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { sentElsewhere } from './proofOnFile.ts';

type Read = Parameters<typeof sentElsewhere>[0][number];
const read = (source: string, group: string, extracted: Record<string, unknown>): Read =>
   ({ source, group, created_at: '2026-12-20T02:00:00Z', send: null, extracted: { readable: true, currency: 'PHP', institution: null, transactions: [], ...extracted } }) as unknown as Read;
const bank = (institution: string | null, period_start: string | null, period_end: string | null, more: Record<string, unknown> = {}) => ({ doc_type: 'bank_statement', institution, period_start, period_end, ...more });
const slip = (period_start: string, period_end: string, net_pay = 9000) => ({
   doc_type: 'payslip', institution: 'Acme', period_start, period_end, payslip: { employer: 'Acme', gross_pay: 10000, total_deductions: 1000, net_pay }
});

Deno.test('a history from the documents page is named, with the days no page shows', () => {
   const gcash = { doc_type: 'gcash_history', period_start: '2026-10-21', period_end: '2026-11-21', unseen: [{ from: '2026-10-23', to: '2026-11-18' }] };
   assertEquals(sentElsewhere([read('doc', 'd1', gcash)], 'link1'), ['GCash history 21 Oct to 21 Nov (23 Oct to 18 Nov not shown)']);
});

Deno.test('a page with no date, or a day that is not sure, is said next to the missing days', () => {
   const gcash = {
      doc_type: 'gcash_history', period_start: '2026-10-05', period_end: '2026-11-09', unseen: [{ from: '2026-10-07', to: '2026-11-07' }],
      transactions: [{ date: '2026-10-05', amount: 5, page: 1 }, { date: '2026-11-09', amount: 5, page: 2, date_unsure: true }, { date: '', amount: 5, page: 3 }]
   };
   assertEquals(sentElsewhere([read('doc', 'd1', gcash)], 'link1'), ['GCash history 5 Oct to 9 Nov (7 Oct to 7 Nov not shown; no date shows on page 3, and the dates on page 2 are not sure)']);
});

Deno.test('one page of a statement disappears into the whole one; another account stays', () => {
   const reads = [
      read('scan:statement', '-|-', bank(null, '2026-11-16', '2026-11-20')),
      read('scan:prescreen_grade', 'p1|-', bank('UnionBank', '2026-11-16', '2026-12-18')),
      read('scan:statement', '-|-', bank('UnionBank', null, null)),
      read('doc', 'd1', bank('BPI', '2026-12-01', '2026-12-05'))
   ];
   assertEquals(sentElsewhere(reads, 'link1'), ['UnionBank history 16 Nov to 18 Dec', 'BPI history 1 Dec to 5 Dec']);
});

Deno.test("the link's own papers are not \"another way\"; another link's are", () => {
   const reads = [
      read('scan:proof_request', '-|link1', bank('BPI', '2026-11-01', '2026-11-30')),
      read('scan:proof_request', '-|link1', slip('2026-11-01', '2026-11-15')),
      read('scan:income_doc', '-|d2', slip('2026-11-01', '2026-11-15')),
      read('scan:income_doc', '-|d2', slip('2026-11-16', '2026-11-30', 9500))
   ];
   assertEquals(sentElsewhere(reads, 'link1'), ['payslip 16 Nov to 30 Nov']);
   assertEquals(sentElsewhere([reads[0]], 'link2'), ['BPI history 1 Nov to 30 Nov']);
});

Deno.test('nothing on file, or a paper that could not be read: nothing is said', () => {
   assertEquals(sentElsewhere([], 'link1'), []);
   assertEquals(sentElsewhere([read('doc', 'd1', { ...bank('BPI', '2026-11-01', '2026-11-30'), readable: false })], 'link1'), []);
});

// deno test --no-check --no-lock --node-modules-dir=none -A supabase/functions/_shared/fileAsks.test.ts
// The fixed questions on a file they sent never ask for a paper we hold on another door. Fake database. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import {
   answeredBefore,
   holdsPayslip,
   listHolds,
   loadOnFile,
   type OnFile,
   otherReads,
   paydayHistoryHeld,
   payPaperHeld,
   withoutThisSend
} from './fileAsks.ts';
import { hasHistoryForPayday, payPeriodLabel, payslipProofQuestions } from './incomeDocs.ts';
import type { StoredRead } from './payLanding.ts';
import { parseStillNeeded } from './stillNeeded.ts';

const U = '11111111-2222-3333-4444-555555555555';
const SEND = 'aaaaaaaa-0000-0000-0000-000000000001';
const now = () => new Date().toISOString();
const SLIP = {
   readable: true,
   doc_type: 'payslip',
   currency: 'PHP',
   institution: 'Test Employer',
   period_start: '2026-11-16',
   period_end: '2026-11-30',
   payslip: { employer: 'Test Employer', gross_pay: 9000, total_deductions: 1000, net_pay: 8000 },
   transactions: []
};
const HISTORY = {
   readable: true,
   doc_type: 'gcash_history',
   currency: 'PHP',
   institution: 'GCash',
   period_start: '2026-11-10',
   period_end: '2026-12-12',
   payslip: null,
   transactions: [{ date: '2026-12-01', description: 'Received from Test Employer', amount: 8000 }]
};
const scan = (origin: string, extracted: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
   id: crypto.randomUUID(),
   user_id: U,
   origin,
   pre_screening_id: null,
   slot: null,
   doc_type: extracted.doc_type,
   extracted,
   created_at: now(),
   ...over
});
const read = (source: string, extracted: Record<string, unknown>, send: string | null = null): StoredRead => ({
   source,
   group: 'g',
   extracted: extracted as never,
   created_at: now(),
   send
});
const list = (papers: unknown[]) => parseStillNeeded({ papers, asks: [] });
const paper = (id: string, over: Record<string, unknown> = {}) => ({
   id,
   label: id,
   done: false,
   state: 'missing',
   have: [],
   missing: [],
   asked: 0,
   ...over
});
const onFile = (over: Partial<OnFile> = {}): OnFile => ({ payslip: false, histories: [], needed: null, asks: [], ...over });
const asked = (id: string, a?: string) => ({ questions: [{ id }], answers: a === undefined ? [] : [{ id, a }] });

Deno.test('otherReads: the copy of a send in the app and this send itself are not papers next to it', () => {
   const reads = [
      read('doc', SLIP, 'other-send'),
      read('doc', SLIP, SEND),
      read('scan:income_doc', SLIP, 'other-send'),
      read('scan:intake_card', SLIP),
      read('scan:proof_request', HISTORY)
   ];
   assertEquals(
      otherReads(reads, SEND).map((r) => r.source),
      ['doc', 'scan:intake_card', 'scan:proof_request']
   );
});

Deno.test('holdsPayslip: a readable payslip from any door, or payslips added up at sign-up', () => {
   assert(holdsPayslip([read('scan:intake_card', SLIP)], []));
   assert(holdsPayslip([read('scan:proof_request', SLIP)], []));
   assert(holdsPayslip([], [{ period_end: '2026-11-30', net_pay: 8000 }]));
   assert(!holdsPayslip([read('scan:statement', HISTORY)], []));
   assert(!holdsPayslip([read('scan:intake_card', { ...SLIP, readable: false })], []));
   assert(!holdsPayslip([], []));
});

Deno.test('listHolds: on file, or sent on the loan form and waiting for a person; anything else is not held', () => {
   assert(listHolds(list([paper('papers_payslips', { done: true })]), 'papers_payslips'));
   assert(listHolds(list([paper('papers_payslips', { state: 'waiting_team' })]), 'papers_payslips'));
   assert(listHolds(list([paper('papers_history', { state: 'reading' })]), 'papers_history'));
   assert(!listHolds(list([paper('papers_payslips', { state: 'not_enough' })]), 'papers_payslips'));
   assert(!listHolds(list([paper('papers_history', { done: true })]), 'papers_payslips'));
   assert(!listHolds(null, 'papers_payslips'));
});

Deno.test('listHolds: an unread file that is the paper, or may be it; not the send we are reading right now', () => {
   const file = { at: '2026-01-02T03:04:05Z', door: 'documents', files: 1, ref: SEND };
   const sure = list([paper('papers_payslips', { state: 'waiting_team', wait: 'claude', received: file })]);
   const maybe = list([paper('papers_payslips', { state: 'missing', received: { ...file, unsure: true } })]);
   for (const needed of [sure, maybe]) {
      assert(listHolds(needed, 'papers_payslips'));
      assert(listHolds(withoutThisSend(needed, 'another-send'), 'papers_payslips'));
      assert(!listHolds(withoutThisSend(needed, SEND), 'papers_payslips'));
   }
   assert(!listHolds(list([paper('papers_payslips', { state: 'missing' })]), 'papers_payslips'));
   assertEquals(withoutThisSend(null, SEND), null);
});

Deno.test('answeredBefore: only a real answer to that very question counts', () => {
   assert(answeredBefore('p2', [asked('p2', `photo:${U}/answers/a.jpg`)]));
   assert(answeredBefore('p2', [asked('p1', 'No'), asked('p2', 'I don’t have this')]));
   assert(!answeredBefore('p2', [asked('p2')]));
   assert(!answeredBefore('p2', [asked('p2', '   ')]));
   assert(!answeredBefore('p2', [asked('p3', 'cash')]));
   assert(!answeredBefore('p2', [{ questions: null, answers: 'x' }, {}]));
});

Deno.test('the pay paper (p4): not asked with a payslip on file, on the list, after an answer, or when we could not look', () => {
   assertEquals(payPaperHeld(onFile()), null);
   assert(payPaperHeld(onFile({ payslip: true })));
   assert(payPaperHeld(onFile({ needed: list([paper('papers_payslips', { done: true })]) })));
   assert(payPaperHeld(onFile({ needed: list([paper('papers_payslips', { state: 'waiting_team' })]) })));
   assert(payPaperHeld(onFile({ asks: [asked('p4', 'I am paid in cash, no payslip')] })));
   assert(payPaperHeld(null));
   // The list has the row: the row asks, whatever its state. Another paper's row says nothing.
   for (const state of ['missing', 'not_enough', 'reading']) assert(payPaperHeld(onFile({ needed: list([paper('papers_payslips', { state })]) })), state);
   assertEquals(payPaperHeld(onFile({ needed: list([paper('papers_history', { state: 'missing' })]) })), null);
});

Deno.test(
   'the history with this payday (p3): not asked when one on file covers it, the list has it, after an answer, or when we could not look',
   () => {
      const covers = (h: OnFile['histories']) => hasHistoryForPayday(SLIP as never, h as never);
      assertEquals(paydayHistoryHeld(onFile(), covers), null);
      assert(paydayHistoryHeld(onFile({ histories: [HISTORY as never] }), covers));
      // A history that ends before the payday covers nothing.
      assertEquals(
         paydayHistoryHeld(
            onFile({ histories: [{ ...HISTORY, period_start: '2026-10-01', period_end: '2026-10-31', transactions: [] } as never] }),
            covers
         ),
         null
      );
      assert(paydayHistoryHeld(onFile({ needed: list([paper('papers_history', { done: true })]) }), covers));
      assert(paydayHistoryHeld(onFile({ needed: list([paper('papers_pay_lands', { state: 'waiting_team' })]) }), covers));
      assert(paydayHistoryHeld(onFile({ needed: list([paper('papers_history', { state: 'missing' })]) }), covers));
      assertEquals(paydayHistoryHeld(onFile({ needed: list([paper('papers_payslips', { state: 'missing' })]) }), covers), null);
      assert(paydayHistoryHeld(onFile({ asks: [asked('p3', 'cash')] }), covers));
      assert(paydayHistoryHeld(null, covers));
   }
);

Deno.test('loadOnFile: a payslip from sign-up and a history from the history step are on file; the send’s own copy is not', async () => {
   const svc = fakeSvc(
      {
         income_documents: [
            {
               id: 'old-1',
               user_id: U,
               status: 'done',
               doc_type: 'gcash_history',
               decision: null,
               extracted: HISTORY,
               created_at: now(),
               ...asked('p2', `photo:${U}/answers/a.jpg`)
            }
         ],
         document_scans: [
            scan('intake_card', SLIP, { slot: 'proof' }),
            scan('statement', HISTORY),
            scan('income_doc', SLIP, { slot: SEND })
         ],
         pre_screenings: []
      },
      { still_needed_for: { papers: [paper('papers_history', { done: true })], asks: [] } }
   );
   const got = await loadOnFile(svc as never, U, SEND);
   assert(got);
   assertEquals(got.payslip, true);
   assert(got.histories.length >= 1);
   assert(listHolds(got.needed, 'papers_history'));
   assert(answeredBefore('p2', got.asks));
   assert(payPaperHeld(got));
});

Deno.test('loadOnFile: nothing from another door = nothing held, and a declined payslip is not a paper on file', async () => {
   const svc = fakeSvc({
      income_documents: [
         {
            id: 'old-1',
            user_id: U,
            status: 'done',
            doc_type: 'payslip',
            decision: 'declined',
            extracted: SLIP,
            created_at: now(),
            questions: null,
            answers: null
         }
      ],
      document_scans: [scan('income_doc', SLIP, { slot: 'old-1' }), scan('income_doc', SLIP, { slot: SEND })],
      pre_screenings: []
   });
   const got = await loadOnFile(svc as never, U, SEND);
   assertEquals([got?.payslip, got?.histories.length, got?.needed, got?.asks.length], [false, 0, null, 1]);
   assertEquals(payPaperHeld(got), null);
});

Deno.test('loadOnFile: a source that fails, or a look that takes too long, is "could not look"', async () => {
   const broken = {
      from: () => {
         throw new Error('down');
      },
      rpc: () => Promise.resolve({ data: null, error: null })
   };
   assertEquals(await loadOnFile(broken as never, U, SEND), null);
   // Never answers: the wait ends it.
   const hangs: { from: () => unknown; rpc: () => Promise<{ data: null; error: null }> } = {
      from: () => new Proxy({}, { get: (_t, prop) => (prop === 'then' ? () => undefined : () => hangs.from()) }),
      rpc: () => Promise.resolve({ data: null, error: null })
   };
   assertEquals(await loadOnFile(hangs as never, U, SEND, 20), null);
   assert(payPaperHeld(null) && paydayHistoryHeld(null, () => false));
});

Deno.test('the payslip questions: the screenshot once for all payslips, the history by its pay period, fixed words', () => {
   const all = payslipProofQuestions('Philippines', { askHistory: true, pay: 'Dec 1–15' });
   assertEquals(
      all.map((q) => [q.id, q.kind]),
      [
         ['p1', 'text'],
         ['p2', 'photo'],
         ['p3', 'file']
      ]
   );
   assertEquals(
      all[1].en,
      'Where did you get this payslip? Please send a screenshot of that place, with the date showing: the email, the chat, or your company’s payslip page. One screenshot is enough for all your payslips.'
   );
   assertEquals(
      all[1].local,
      'Saan mo nakuha ang payslip na ito? Paki-send ng screenshot kung saan mo ito nakuha, kita dapat ang date: sa email, sa chat, o sa payslip page ng company mo. Isang screenshot lang, sapat na para sa lahat ng payslip mo.'
   );
   assertEquals(
      all[2].en,
      'Please send the history of the account where your pay for Dec 1–15 arrived (GCash, Maya or your bank), with the day it came in showing. Paid in cash? Just type “cash”.'
   );
   assertEquals(
      all[2].local,
      'Paki-send ang history ng account kung saan pumasok ang sahod mo para sa Dec 1–15 (GCash, Maya o bank mo), kita dapat ang araw na pumasok ito. Cash ang sahod mo? I-type lang ang “cash”.'
   );
   // The pay period was not read: "this pay".
   assertEquals(
      payslipProofQuestions('Philippines', { askHistory: true })[2].en,
      'Please send the history of the account where this pay arrived (GCash, Maya or your bank), with the day it came in showing. Paid in cash? Just type “cash”.'
   );
   // Answered before: only the question about this photo is left.
   assertEquals(
      payslipProofQuestions('Philippines', { askSource: false }).map((q) => q.id),
      ['p1']
   );
   assertEquals(payslipProofQuestions('Philippines', { askSource: false, askEdited: false }), []);
   assertEquals(
      payslipProofQuestions('Philippines', { askSource: false, askHistory: true }).map((q) => q.id),
      ['p1', 'p3']
   );
   // The two new sentences: nothing to answer with a bare yes or no, and no word about what we check.
   for (const q of [...all.slice(1), ...payslipProofQuestions('Indonesia', { askHistory: true, pay: 'Dec 1–15' }).slice(1)])
      assert(!/^(Does|Do|Is|Are) |betting|gambl|\bAI\b|edit/i.test(`${q.en} ${q.local}`), q.id);
   assert(payslipProofQuestions('Indonesia')[1].local?.includes('slip gaji'));
});

Deno.test('payPeriodLabel: the printed period, or nothing', () => {
   assertEquals(payPeriodLabel({ period_start: '2026-12-01', period_end: '2026-12-15' }), 'Dec 1–15');
   assertEquals(payPeriodLabel({ period_start: '2026-11-26', period_end: '2026-12-10' }), 'Nov 26–Dec 10');
   assertEquals(payPeriodLabel({ period_start: null, period_end: '2026-12-15' }), null);
   assertEquals(payPeriodLabel({ period_start: '2026-12-15', period_end: '2026-12-15' }), null);
   assertEquals(payPeriodLabel({ period_start: 'Dec 1', period_end: '2026-12-15' }), null);
});

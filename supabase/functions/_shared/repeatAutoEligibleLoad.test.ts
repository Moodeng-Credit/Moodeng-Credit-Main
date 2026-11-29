import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { composeAdminMessage } from './repeatAutoEligible.ts';
import { repeatRequestLines } from './repeatAutoEligibleLoad.ts';

// Made-up ids only.
const U = 'user-1';
const NOW = Date.parse('2026-12-23T03:00:00Z');
const loans = () => [
   {
      id: 'loan-a',
      borrower_user_id: U,
      loan_amount: 25,
      loan_status: 'Lent',
      repayment_status: 'Paid',
      created_at: '2026-11-30T10:00:00Z',
      funded_at: '2026-12-01T02:00:00Z',
      due_date: '2026-12-31T00:00:00Z',
      due_timezone: 'Asia/Manila',
      repaid_at: '2026-12-20T05:00:00Z'
   },
   {
      id: 'req-1',
      borrower_user_id: U,
      loan_amount: 25,
      loan_status: 'Requested',
      repayment_status: null,
      created_at: '2026-12-23T03:00:00Z',
      funded_at: null,
      due_date: null
   }
];
const req = { id: 'req-1', borrower_user_id: U, loan_amount: 25, created_at: '2026-12-23T03:00:00Z' };
const settings = (s: Record<string, string>) => Object.entries(s).map(([key, value]) => ({ key, value }));
const NO_CAP = { capped: false, soft: false, cap: null, note: null, inUse: 0, amount: 25, over: false, override: null };
const opts = { now: NOW, linkedBad: () => Promise.resolve(0), sleep: () => Promise.resolve() };

Deno.test('both switches off: no lines, one settings read, nothing written → card text identical', async () => {
   const svc = fakeSvc({ telegram_bot_settings: [], loans: loans() });
   const lines = await repeatRequestLines(svc, req, NO_CAP, opts);
   assertEquals(lines, []);
   assertEquals(svc.reads, ['telegram_bot_settings']);
   assertEquals(svc.writes, []);
   const message = 'NEW LOAN REQUEST\n$25';
   assertEquals(composeAdminMessage('', '📄 Income proof: none', lines, message), `📄 Income proof: none\n\n${message}`);
   assertEquals(composeAdminMessage('⚠️ soft\n\n', null, lines, message), `⚠️ soft\n\n${message}`);
});

Deno.test('unexpected switch values are off', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'yes', why_now_card: 'true' }), loans: loans() });
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, opts), []);
   assertEquals(svc.writes, []);
});

Deno.test('observe: one line on the card and the verdict saved', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'observe' }), loans: loans() });
   const lines = await repeatRequestLines(svc, req, NO_CAP, opts);
   assertEquals(lines, ['🤖 Would auto-approve: yes']);
   assertEquals(svc.writes.length, 1);
   assertEquals(svc.writes[0].table, 'repeat_autofund_verdicts');
   assertEquals((svc.writes[0].values as { eligible: boolean; mode: string }).eligible, true);
   assertEquals(
      composeAdminMessage('', '📄 Income proof: none', lines, 'CARD'),
      '📄 Income proof: none\n🤖 Would auto-approve: yes\n\nCARD'
   );
});

Deno.test('observe: reasons (stored hold read, hard cap) and dry run writes nothing', async () => {
   const svc = fakeSvc({
      telegram_bot_settings: settings({ repeat_autofund: 'observe' }),
      loans: loans(),
      repay_next_loan_reads: [{ loan_id: 'loan-a', verdict: 'hold' }]
   });
   const cap = { capped: true, soft: false, cap: 20, note: null, inUse: 0, amount: 25, over: true, override: null };
   const lines = await repeatRequestLines(svc, req, cap, { ...opts, dry: true });
   assertEquals(lines, ['🤖 Would auto-approve: no — over their cap; next-loan read said hold']);
   assertEquals(svc.writes, []);
});

Deno.test('"on" behaves exactly as observe', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'on' }), loans: loans() });
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, opts), ['🤖 Would auto-approve: yes']);
   assertEquals((svc.writes[0].values as { mode: string }).mode, 'observe');
});

Deno.test('first-time borrower: no auto-approve line', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'observe' }), loans: [loans()[1]] });
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, opts), []);
});

Deno.test('why-now on: waits for the answer that lands just after the request, then shows it', async () => {
   const rows = {
      telegram_bot_settings: settings({ why_now_card: 'on', repeat_autofund: 'observe' }),
      loans: loans(),
      loan_request_context: [] as Record<string, unknown>[]
   };
   // Repaid 2026-12-22 → within 48h of the request.
   rows.loans[0].repaid_at = '2026-12-22T20:00:00Z';
   rows.loans[0].due_date = '2026-12-24T00:00:00Z';
   const svc = fakeSvc(rows);
   let naps = 0;
   const sleep = () => {
      naps++;
      if (naps === 2)
         rows.loan_request_context.push({
            loan_id: 'req-1',
            user_id: U,
            category: 'salary_delayed',
            note: 'paid late',
            photo_path: null,
            created_at: '2026-12-23T03:00:01Z'
         });
      return Promise.resolve();
   };
   const lines = await repeatRequestLines(svc, req, NO_CAP, { ...opts, sleep });
   assertEquals(naps, 2);
   assertEquals(lines[0], "🕒 Why now: Salary delayed — 'paid late'");
   // Paid 28h before the due date and asked 7h later: the 24h-after-an-early-repayment rule.
   assertEquals(lines[1], '🤖 Would auto-approve: no — asked within 24h of repaying early');
});

Deno.test('why-now on but no answer: gives up after a few seconds, no why-now line', async () => {
   const rows = { telegram_bot_settings: settings({ why_now_card: 'on' }), loans: loans() };
   rows.loans[0].repaid_at = '2026-12-22T20:00:00Z';
   let naps = 0;
   const lines = await repeatRequestLines(fakeSvc(rows), req, NO_CAP, { ...opts, sleep: () => (naps++, Promise.resolve()) });
   assertEquals(lines, []);
   assert(naps >= 1 && naps <= 6);
});

Deno.test('cap lookup failed (null): "no", never a silent yes', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'observe' }), loans: loans() });
   assertEquals(await repeatRequestLines(svc, req, null, opts), ["🤖 Would auto-approve: no — couldn't check their cap"]);
});

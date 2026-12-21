import { assertEquals } from 'jsr:@std/assert@1';

import { paidText } from './autoRepay.ts';
import { paidExtendedLine, type PaidExtensionFacts, postPaidExtendedLine } from './paidExtension.ts';

// Made-up person and dates.
const ID = '00000000-0000-4000-8000-000000000011';
const facts = (over: Partial<PaidExtensionFacts> = {}): PaidExtensionFacts => ({
   id: ID,
   user_id: '00000000-0000-4000-8000-000000000012',
   loan_id: '00000000-0000-4000-8000-000000000013',
   name: 'Ana R.',
   from: '2026-12-23',
   to: '2027-01-22',
   kind: 'month',
   days: 30,
   fee: '3.00',
   total_after: '25.00',
   owed: '25.00',
   by_team: false,
   reason: 'emergency',
   credit_line: false,
   ...over
});

Deno.test('paid line: the borrower, the team, other days, credit line', () => {
   assertEquals(
      paidExtendedLine(facts({ kind: 'week', days: 7, fee: 1, owed: 23, to: '2026-12-30' })),
      '📅 Ana R. extended 1 week · fee $1 · pay $23 by 30 Dec (was 23 Dec) · emergency'
   );
   assertEquals(paidExtendedLine(facts()), '📅 Ana R. extended 1 month · fee $3 · pay $25 by 22 Jan (was 23 Dec) · emergency');
   assertEquals(
      paidExtendedLine(facts({ by_team: true, reason: null, fee: 5, owed: 60 })),
      '📅 Team extended Ana R. 1 month · fee $5 · pay $60 by 22 Jan (was 23 Dec)'
   );
   assertEquals(paidExtendedLine(facts({ days: 45, fee: '1.50', owed: '12.50' })).includes('45 days · fee $1.50 · pay $12.50'), true);
   assertEquals(paidExtendedLine(facts({ credit_line: true })).endsWith('\nCredit line still counts from 23 Dec.'), true);
});

Deno.test('paid line: posted to kyc_alert_chat_id; bad id, none, no chat', async () => {
   const sent: string[] = [];
   const send = (_c: string, text: string) => {
      sent.push(text);
      return Promise.resolve();
   };
   const svc = (data: unknown, chat: string | null) => ({
      rpc: () => Promise.resolve({ data, error: null }),
      from: () => ({
         select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: chat == null ? null : { value: chat } }) }) })
      })
   });
   assertEquals(await postPaidExtendedLine(svc(facts(), '-100'), ID, send), { ok: true });
   assertEquals((await postPaidExtendedLine(svc(facts(), '-100'), ID, send, true)).text?.startsWith('📅 Ana R. extended'), true);
   assertEquals((await postPaidExtendedLine(svc(null, '-100'), ID, send)).skipped, 'no such extension');
   assertEquals((await postPaidExtendedLine(svc(facts(), null), ID, send)).skipped, 'kyc_alert_chat_id is not set');
   assertEquals((await postPaidExtendedLine(svc(facts(), '-100'), 'nope', send)).skipped, 'bad id');
   assertEquals(sent.length, 1);
});

Deno.test('auto-pay after a paid extension: the vault part paid, the fee still owed = "left to pay", never "fully paid"', () => {
   // autoRepayRun: left = DB owed (25) - paid into the vault (22) = 3.
   const text = paidText('Ana', 22, 25 - 22, 'en');
   assertEquals(text.includes('Left to pay: $3'), true);
   assertEquals(text.includes('fully paid'), false);
});

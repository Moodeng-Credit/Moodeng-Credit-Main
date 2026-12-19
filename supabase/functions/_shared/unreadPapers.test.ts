import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { postHandRead } from './handRead.ts';
import { unreadPapers } from './unreadPapers.ts';

const card = (path: string, failed: boolean, created_at: string) => ({ card: 'bill', path, failed, created_at });

Deno.test('a paper our read failed on is named once, with the day in Manila', () => {
   const cards = [
      card('u/evidence/bill-elec-2.png', true, '2026-12-19T17:40:12Z'),
      card('u/evidence/bill-elec-1.png', true, '2026-12-19T11:40:05Z'),
      card('u/evidence/bill-1.png', false, '2026-12-16T02:48:35Z')
   ];
   assertEquals(unreadPapers(cards, []), ['electric bill (sent Dec 20)']);
});

Deno.test('read later, or turned down after a look = not unread', () => {
   const cards = [card('u/evidence/bill-elec-2.png', false, '2026-12-19T12:00:00Z'), card('u/evidence/bill-elec-1.png', true, '2026-12-19T11:00:00Z')];
   assertEquals(unreadPapers(cards, [{ status: 'failed', error: 'not income: one receipt', created_at: '2026-12-19T11:00:00Z' }]), []);
   assertEquals(unreadPapers([], [{ status: 'done', error: null, created_at: '2026-12-19T11:00:00Z' }]), []);
});

Deno.test('income papers: no credit = unread', () => {
   const doc = { status: 'failed', error: 'read failed: DeepSeek 402: {}', created_at: '2026-12-19T08:00:00Z' };
   assertEquals(unreadPapers([], [doc]), ['proof of income (sent Dec 19)']);
});

Deno.test('a hand read goes under the request card; dry sends nothing', async () => {
   const loan = '11111111-1111-4111-8111-111111111111';
   const svc = fakeSvc({
      loans: [{ id: loan, borrower_user_id: 'u1' }],
      loan_request_cards: [{ loan_id: loan, chat_id: '-1', message_id: 7 }],
      telegram_bot_settings: []
   });
   const sent: unknown[] = [];
   // deno-lint-ignore no-explicit-any
   const send = ((...a: unknown[]) => (sent.push(a), Promise.resolve({ message_id: 8 }))) as any;
   assertEquals(await postHandRead(svc, { loan_id: loan, text: ' hi ' }, true, send), { ok: true, dry: true, under: 7, text: 'hi' });
   assertEquals(sent.length, 0);
   assertEquals(await postHandRead(svc, { loan_id: loan, text: 'hi' }, false, send), { ok: true, under: 7, message_id: 8 });
   assertEquals((sent[0] as unknown[]).slice(0, 2), ['-1', 'hi']);
   assertEquals((await postHandRead(svc, { loan_id: 'x', text: 'hi' }, false, send)).ok, false);
});

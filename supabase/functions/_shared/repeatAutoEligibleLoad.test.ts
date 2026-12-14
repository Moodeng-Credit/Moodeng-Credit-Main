import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { composeAdminMessage } from './repeatAutoEligible.ts';
import { rememberRequestCard, repeatRequestLines, whyNowFollowUp } from './repeatAutoEligibleLoad.ts';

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
const opts = { now: NOW, linkedBad: () => Promise.resolve(0) };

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

const recentRepay = () => {
   const rows = loans();
   // Repaid 2026-12-22 → within 48h of the request; paid 28h before the due date.
   rows[0].repaid_at = '2026-12-22T20:00:00Z';
   rows[0].due_date = '2026-12-24T00:00:00Z';
   return rows;
};
const answer = {
   loan_id: 'req-1',
   user_id: U,
   category: 'salary_delayed',
   note: 'paid late',
   photo_path: null,
   created_at: '2026-12-23T03:00:01Z'
};

Deno.test('why-now on, answer not saved yet: the card goes out at once (no wait), no why-now line', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ why_now_card: 'on' }), loans: recentRepay(), loan_request_context: [] });
   const started = Date.now();
   const lines = await repeatRequestLines(svc, req, NO_CAP, opts);
   assertEquals(lines, []);
   assert(Date.now() - started < 500);
});

Deno.test('why-now on, answer already saved: never on the card (the follow-up posts it once)', async () => {
   const svc = fakeSvc({
      telegram_bot_settings: settings({ why_now_card: 'on', repeat_autofund: 'observe' }),
      loans: recentRepay(),
      loan_request_context: [answer]
   });
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, opts), ['🤖 Would auto-approve: no — asked within 24h of repaying early']);
});

Deno.test('why-now on, repeat_autofund off: no lines, no loans or answers read', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ why_now_card: 'on' }), loans: recentRepay(), loan_request_context: [answer] });
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, opts), []);
   assertEquals(svc.reads, ['telegram_bot_settings']);
});

Deno.test('switches read by the caller are used as they are (no second settings read)', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ why_now_card: 'on' }), loans: loans() });
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, { ...opts, switches: { mode: 'off', whyNow: false } }), []);
   assertEquals(svc.reads, []);
});

Deno.test('rememberRequestCard: keeps the message id; nothing without one', async () => {
   const svc = fakeSvc({});
   assertEquals(await rememberRequestCard(svc, 'req-1', '-100', { message_id: 42 }), true);
   assertEquals(await rememberRequestCard(svc, 'req-1', '-100', undefined), false);
   assertEquals(svc.writes.length, 1);
   assertEquals((svc.writes[0].values as { loan_id: string; chat_id: string; message_id: number }).message_id, 42);
   assertEquals(svc.writes[0].table, 'loan_request_cards');
});

type Sent = { chat: string; text: string; replyTo?: number };
const followDeps = (sent: Sent[]) => ({
   now: NOW,
   linkedBad: () => Promise.resolve(0),
   cap: () => Promise.resolve(NO_CAP),
   sleep: () => Promise.resolve(),
   send: (chat: string, text: string, replyTo?: number) => (sent.push({ chat, text, replyTo }), Promise.resolve({ message_id: 7 }))
});
const requestRow = { ...loans()[1], tracking_id: 'MD-9' };

Deno.test('follow-up, switch off: no message, nothing written, nothing read past the settings', async () => {
   const sent: Sent[] = [];
   const svc = fakeSvc({
      telegram_bot_settings: settings({ repeat_autofund: 'observe' }),
      loans: [loans()[0], requestRow],
      loan_request_context: [answer]
   });
   assertEquals((await whyNowFollowUp(svc, 'req-1', followDeps(sent))).posted, null);
   assertEquals(sent, []);
   assertEquals(svc.writes, []);
   assertEquals(svc.reads, ['telegram_bot_settings']);
});

Deno.test('follow-up: a reply under the stored card, and the verdict saved again with the answer', async () => {
   const sent: Sent[] = [];
   const rows = recentRepay();
   const svc = fakeSvc({
      telegram_bot_settings: settings({ why_now_card: 'on', repeat_autofund: 'observe', kyc_alert_chat_id: '-100' }),
      loans: [rows[0], { ...rows[1], tracking_id: 'MD-9' }],
      loan_request_context: [answer],
      loan_request_cards: [{ loan_id: 'req-1', chat_id: '-100', message_id: 555 }]
   });
   const r = await whyNowFollowUp(svc, 'req-1', followDeps(sent));
   assertEquals(r.posted, 'reply');
   assertEquals(sent, [
      {
         chat: '-100',
         replyTo: 555,
         text: "🕒 Why now: Salary delayed — 'paid late'\n🤖 Would auto-approve (with the answer): no — asked within 24h of repaying early"
      }
   ]);
   assertEquals(
      svc.writes.map((w) => w.table),
      ['repeat_autofund_verdicts']
   );
});

Deno.test('follow-up, why-now on but repeat_autofund off: the answer only, no verdict written', async () => {
   const sent: Sent[] = [];
   const svc = fakeSvc({
      telegram_bot_settings: settings({ why_now_card: 'on' }),
      loans: [loans()[0], requestRow],
      loan_request_context: [answer],
      loan_request_cards: [{ loan_id: 'req-1', chat_id: '-100', message_id: 555 }]
   });
   await whyNowFollowUp(svc, 'req-1', followDeps(sent));
   assertEquals(sent, [{ chat: '-100', replyTo: 555, text: "🕒 Why now: Salary delayed — 'paid late'" }]);
   assertEquals(svc.writes, []);
});

Deno.test('follow-up, card id unknown: a standalone line naming the request in the team chat', async () => {
   const sent: Sent[] = [];
   const svc = fakeSvc({
      telegram_bot_settings: settings({ why_now_card: 'on', kyc_alert_chat_id: '-100' }),
      loans: [loans()[0], requestRow],
      loan_request_context: [answer]
   });
   assertEquals((await whyNowFollowUp(svc, 'req-1', followDeps(sent))).posted, 'standalone');
   assertEquals(sent, [{ chat: '-100', replyTo: undefined, text: "🕒 Why now (request MD-9, $25): Salary delayed — 'paid late'" }]);
});

Deno.test('follow-up: the card id lands while it waits (2nd poll) → a reply, verdict worked out after the wait', async () => {
   const sent: Sent[] = [];
   const rows: Record<string, Record<string, unknown>[]> = {
      telegram_bot_settings: settings({ why_now_card: 'on', repeat_autofund: 'observe', kyc_alert_chat_id: '-100' }),
      loans: [loans()[0], requestRow],
      loan_request_context: [answer],
      loan_request_cards: []
   };
   const svc = fakeSvc(rows);
   let naps = 0;
   const deps = {
      ...followDeps(sent),
      sleep: () => {
         naps++;
         if (naps === 2) rows.loan_request_cards.push({ loan_id: 'req-1', chat_id: '-100', message_id: 901 });
         return Promise.resolve();
      }
   };
   assertEquals((await whyNowFollowUp(svc, 'req-1', deps)).posted, 'reply');
   assertEquals(naps, 2);
   assertEquals(sent[0].replyTo, 901);
   assertEquals(
      svc.writes.map((w) => w.table),
      ['repeat_autofund_verdicts']
   );
});

Deno.test('follow-up, no answer saved: nothing posted', async () => {
   const sent: Sent[] = [];
   const svc = fakeSvc({
      telegram_bot_settings: settings({ why_now_card: 'on', kyc_alert_chat_id: '-100' }),
      loans: [requestRow],
      loan_request_context: []
   });
   assertEquals((await whyNowFollowUp(svc, 'req-1', followDeps(sent))).posted, null);
   assertEquals(sent, []);
});

Deno.test('cap lookup failed (null): "no", never a silent yes', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'observe' }), loans: loans() });
   assertEquals(await repeatRequestLines(svc, req, null, opts), ["🤖 Would auto-approve: no — couldn't check their cap"]);
});

// ── Data first (2026-11-30): why_now_card modes, the quick answer on the reply, repay source ─────────
Deno.test('why_now_card recent / always also post the follow-up; the quick answer rides on the reply line', async () => {
   for (const mode of ['recent', ' Always ']) {
      const sent: Sent[] = [];
      const rows = recentRepay();
      const svc = fakeSvc({
         telegram_bot_settings: settings({ why_now_card: mode, kyc_alert_chat_id: '-100' }),
         loans: [rows[0], { ...rows[1], tracking_id: 'MD-9' }],
         loan_request_context: [{ ...answer, quick_question: 'next_payday', quick_answer: 'this_week' }],
         loan_request_cards: [{ loan_id: 'req-1', chat_id: '-100', message_id: 555 }]
      });
      const r = await whyNowFollowUp(svc, 'req-1', followDeps(sent));
      assertEquals(r.posted, 'reply');
      assertEquals(sent[0].text, "🕒 Why now: Salary delayed — 'paid late' · ❓ Next payday: this week");
   }
});

Deno.test('"I\'d rather not" shows as such on the reply', async () => {
   const sent: Sent[] = [];
   const rows = recentRepay();
   const svc = fakeSvc({
      telegram_bot_settings: settings({ why_now_card: 'always', kyc_alert_chat_id: '-100' }),
      loans: [rows[0], { ...rows[1], tracking_id: 'MD-9' }],
      loan_request_context: [{ ...answer, note: null, quick_question: 'new_debt', quick_answer: 'rather_not' }],
      loan_request_cards: [{ loan_id: 'req-1', chat_id: '-100', message_id: 555 }]
   });
   await whyNowFollowUp(svc, 'req-1', followDeps(sent));
   assertEquals(sent[0].text, '🕒 Why now: Salary delayed · ❓ New debt: rather not say');
});

Deno.test('"Borrowed elsewhere" on the last loan is a reason in the verdict (never a reject); none = unchanged', async () => {
   const withSource = fakeSvc({
      telegram_bot_settings: settings({ repeat_autofund: 'observe' }),
      loans: loans(),
      repay_sources: [{ loan_id: 'loan-a', source: 'borrowed_elsewhere' }]
   });
   assertEquals(await repeatRequestLines(withSource, req, NO_CAP, opts), [
      '🤖 Would auto-approve: no — repaid last loan with borrowed money'
   ]);
   const other = fakeSvc({
      telegram_bot_settings: settings({ repeat_autofund: 'observe' }),
      loans: loans(),
      repay_sources: [{ loan_id: 'loan-a', source: 'salary' }]
   });
   assertEquals(await repeatRequestLines(other, req, NO_CAP, opts), ['🤖 Would auto-approve: yes']);
   const none = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'observe' }), loans: loans() });
   assertEquals(await repeatRequestLines(none, req, NO_CAP, opts), ['🤖 Would auto-approve: yes']);
});

Deno.test('repay_sources read failing (table not there yet) = no source, verdict as before', async () => {
   const svc = fakeSvc({ telegram_bot_settings: settings({ repeat_autofund: 'observe' }), loans: loans() });
   const from = svc.from;
   svc.from = (t: string) =>
      t === 'repay_sources' ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.reject(new Error('42P01')) }) }) } : from(t);
   assertEquals(await repeatRequestLines(svc, req, NO_CAP, opts), ['🤖 Would auto-approve: yes']);
});

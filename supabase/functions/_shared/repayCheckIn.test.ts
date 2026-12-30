import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { handleCashOutMessage } from './messengerCashOutHelp.ts';
import { handleCheckInReply, sendRepayCheckIn } from './repayCheckIn.ts';
import { CHECK_IN_QUICK_REPLIES, CHECK_IN_REPLIES, CHECK_IN_TEXT } from './repayCheckInText.ts';

// Made-up ids only.
const U = 'user-1';
const NOW = Date.parse('2026-12-20T06:00:00Z');
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const H = 3_600_000;
const D = 24 * H;

const sent: Array<{ to: string; text?: string; quickReplies?: string[] }> = [];
const send = (to: string | null | undefined, c: { text?: string; quickReplies?: string[] }) => {
   sent.push({ to: String(to), ...c });
   return Promise.resolve({ ok: true as const });
};
const posts: Array<{ chat: string; text: string; about: string[] }> = [];
const post = (chat: string, text: string, o: { aboutUserIds: string[] }) => {
   posts.push({ chat, text, about: o.aboutUserIds });
   return Promise.resolve(null);
};
const reset = () => {
   sent.length = 0;
   posts.length = 0;
};
const deps = { send, post, adminChat: () => Promise.resolve('team-chat'), now: NOW };

// Two loans repaid in their first half within 30 days: loan-2 is the one just repaid.
const earlyLoans = () => [
   {
      id: 'loan-1',
      borrower_user_id: U,
      repayment_status: 'Paid',
      funded_at: iso(20 * D),
      due_date: iso(-10 * D),
      repaid_at: iso(17 * D),
      is_test: false
   },
   {
      id: 'loan-2',
      borrower_user_id: U,
      repayment_status: 'Paid',
      funded_at: iso(5 * D),
      due_date: iso(-25 * D),
      repaid_at: iso(1 * H),
      is_test: false,
      market: 'PH'
   }
];
const world = (over: Record<string, Record<string, unknown>[]> = {}, on = true) =>
   fakeSvc({
      telegram_bot_settings: on ? [{ key: 'repay_check_in', value: 'on' }] : [],
      loans: earlyLoans(),
      users: [{ id: U, messenger_psid: 'psid-1', username: 'test_borrower' }],
      repay_check_ins: [],
      ...over
   });

Deno.test('switch off: no message, nothing saved, only the settings read', async () => {
   reset();
   const svc = world({}, false);
   assertEquals(await sendRepayCheckIn(svc, 'loan-2', deps), 'off');
   assertEquals(sent.length, 0);
   assertEquals(svc.writes.length, 0);
   assertEquals(svc.reads, ['telegram_bot_settings']);
});

Deno.test('2nd early repay in 30 days: ONE message with 1/2/3 quick replies, saved', async () => {
   reset();
   const svc = world();
   assertEquals(await sendRepayCheckIn(svc, 'loan-2', deps), 'sent');
   assertEquals(sent, [{ to: 'psid-1', text: CHECK_IN_TEXT, quickReplies: CHECK_IN_QUICK_REPLIES, label: 'repay_check_in' }]);
   assertEquals(svc.rows.repay_check_ins.length, 1);
   // Same repayment notified again → nothing new (at most one per 30 days).
   assertEquals(await sendRepayCheckIn(svc, 'loan-2', deps), 'not_due');
   assertEquals(sent.length, 1);
});

Deno.test('first early repay, or this loan paid in its 2nd half: no check-in', async () => {
   reset();
   const one = world({ loans: [earlyLoans()[1]] });
   assertEquals(await sendRepayCheckIn(one, 'loan-2', deps), 'not_due');
   const late = earlyLoans();
   late[1] = { ...late[1], funded_at: iso(25 * D), due_date: iso(-5 * D), repaid_at: iso(1 * H) };
   assertEquals(await sendRepayCheckIn(world({ loans: late }), 'loan-2', deps), 'not_due');
   assertEquals(sent.length, 0);
});

Deno.test('a check-in in the last 30 days: none again', async () => {
   reset();
   const svc = world({ repay_check_ins: [{ id: 1, user_id: U, loan_id: 'loan-0', sent_at: iso(20 * D), answer: 1 }] });
   assertEquals(await sendRepayCheckIn(svc, 'loan-2', deps), 'not_due');
   assertEquals(sent.length, 0);
});

Deno.test('outside the 24h window (send fails): nothing saved, no template tried', async () => {
   reset();
   const svc = world();
   const failing = () => Promise.resolve({ ok: false as const, reason: 'send_failed' });
   assertEquals(await sendRepayCheckIn(svc, 'loan-2', { ...deps, send: failing }), 'not_sent:send_failed');
   assertEquals(svc.rows.repay_check_ins.length, 0);
});

const pending = (msAgo: number) => [{ id: 7, user_id: U, loan_id: 'loan-2', sent_at: iso(msAgo), answer: null }];

Deno.test('reply 1: saved, kind line, no team post', async () => {
   reset();
   const svc = world({ repay_check_ins: pending(2 * H) });
   assert(await handleCheckInReply(svc, U, 'psid-1', '1', deps));
   assertEquals(svc.rows.repay_check_ins[0].answer, 1);
   assertEquals(
      sent.map((s) => s.text),
      [CHECK_IN_REPLIES[1]]
   );
   assertEquals(posts.length, 0);
});

Deno.test('reply 2 (quick-reply tap text): saved, kind line, one team line about them', async () => {
   reset();
   const svc = world({ repay_check_ins: pending(2 * H) });
   assert(await handleCheckInReply(svc, U, 'psid-1', '2 Money is tight', deps));
   assertEquals(svc.rows.repay_check_ins[0].answer, 2);
   assertEquals(svc.rows.repay_check_ins[0].raw_text, '2 Money is tight');
   assertEquals(
      sent.map((s) => s.text),
      [CHECK_IN_REPLIES[2]]
   );
   assertEquals(posts.length, 1);
   assertEquals(posts[0].about, [U]);
   assert(posts[0].text.includes('@test_borrower') && posts[0].text.includes('Money is tight'));
});

Deno.test('reply 3: call line to borrower and team', async () => {
   reset();
   const svc = world({ repay_check_ins: pending(2 * H) });
   assert(await handleCheckInReply(svc, U, 'psid-1', "I'd like a call", deps));
   assertEquals(
      sent.map((s) => s.text),
      [CHECK_IN_REPLIES[3]]
   );
   assertEquals(posts.length, 1);
});

Deno.test('no pending check-in, or older than 48h, or already answered: not ours', async () => {
   reset();
   assertEquals(await handleCheckInReply(world(), U, 'psid-1', '2', deps), false);
   assertEquals(await handleCheckInReply(world({ repay_check_ins: pending(49 * H) }), U, 'psid-1', '2', deps), false);
   assertEquals(await handleCheckInReply(world({ repay_check_ins: [{ ...pending(2 * H)[0], answer: 1 }] }), U, 'psid-1', '2', deps), false);
   assertEquals(sent.length + posts.length, 0);
});

Deno.test('switch off: a pending check-in is not read', async () => {
   reset();
   assertEquals(await handleCheckInReply(world({ repay_check_ins: pending(2 * H) }, false), U, 'psid-1', '2', deps), false);
   assertEquals(sent.length, 0);
});

Deno.test('not an answer: no database reads at all', async () => {
   reset();
   const svc = world({ repay_check_ins: pending(2 * H) });
   assertEquals(await handleCheckInReply(svc, U, 'psid-1', 'how do I repay?', deps), false);
   assertEquals(svc.reads, []);
});

Deno.test('collision with cash-out: the newer question wins', async () => {
   reset();
   // Funded 1 day ago (inside cash-out's 3-day window) and the check-in went out 1h ago: "2" is the check-in.
   const loans = [
      ...earlyLoans(),
      { id: 'loan-3', borrower_user_id: U, repayment_status: null, funded_at: iso(1 * D), due_date: iso(-29 * D) }
   ];
   const svc = world({ loans, repay_check_ins: pending(1 * H) });
   assert(await handleCheckInReply(svc, U, 'psid-1', '2', deps));
   assertEquals(svc.rows.repay_check_ins[0].answer, 2);
   // Check-in 2 days ago, a loan funded 1 day ago: "2" is the cash-out answer, the check-in handler leaves it.
   reset();
   const svc2 = world({ loans, repay_check_ins: pending(2 * D) });
   assertEquals(await handleCheckInReply(svc2, U, 'psid-1', '2', deps), false);
   assertEquals(svc2.rows.repay_check_ins[0].answer, null);
   // ...and cash-out still recognises it (its own handler; send not configured in tests → false, but it reads loans).
   const before = svc2.reads.length;
   await handleCashOutMessage(svc2, U, 'psid-1', '2');
   assert(svc2.reads.length > before);
});

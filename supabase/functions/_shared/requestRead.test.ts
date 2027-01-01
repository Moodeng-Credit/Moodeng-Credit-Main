// The two messages about a request that was sent before we had read its papers. Made-up people only.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { Senders } from './proofSend.ts';
import { readWaitCardNote } from './requestHoldWords.ts';
import { postPapersWaiting } from './proofGuard.ts';
import { daysToSend, requestReadText, tellRequestRead } from './requestRead.ts';

const NOON = Date.parse('2026-12-31T04:00:00Z');
const setup = (answer: unknown, user: unknown = { email: 'made-up@example.test', chat_id: 7, messenger_psid: 'p1', notif_account_activity: true }) => {
   const sent: Array<[string, unknown]> = [];
   const asked: unknown[] = [];
   const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve({ data: user }) };
   const svc = { rpc: (fn: string, args: unknown) => (asked.push([fn, args]), Promise.resolve({ data: answer, error: null })), from: () => chain };
   const out = {
      push: (_s: unknown, _u: unknown, make: () => unknown) => (sent.push(['push', make()]), Promise.resolve({ sent: 1 })),
      messenger: (_p: unknown, m: unknown) => (sent.push(['messenger', m]), Promise.resolve({ ok: true })),
      email: (_t: unknown, title: unknown) => (sent.push(['email', title]), Promise.resolve()),
      telegram: (_c: unknown, text: unknown) => (sent.push(['telegram', text]), Promise.resolve()),
      discord: () => Promise.resolve()
   };
   return { svc: svc as never, out: out as unknown as Senders, sent, asked };
};

Deno.test('up: on the board, no promise, nothing to do', () => {
   const m = requestReadText('up', { user_id: 'u', amount: 20 });
   assertStringIncludes(m.body, 'Moo-lenders can see your $20 request now');
   assertStringIncludes(m.body, 'if one funds it');
});

Deno.test('needs: says what was wrong and the exact days with the year', () => {
   assertEquals(daysToSend(0, NOON), 'Dec 2, 2026 to Dec 31, 2026');
   assertEquals(daysToSend(2, NOON), 'Nov 2, 2026 to Dec 31, 2026');
   for (const missing of ['weak', 'months', 'fresh', 'unread', 'doc', null]) {
      const m = requestReadText('needs', { user_id: 'u', amount: '14.90', missing, months: 0 }, NOON);
      assertStringIncludes(m.body, 'from Dec 2, 2026 to Dec 31, 2026');
      assertStringIncludes(m.body, '$14.90 request is saved');
      assert(!/last \d+ days|fake|flag|bet|gambl|score|AI\b/i.test(m.title + m.body), m.body);
   }
});

Deno.test('told on every way, once: no answer from the database = nothing sent', async () => {
   const a = setup({ user_id: 'u', amount: 20 });
   assertEquals(await tellRequestRead(a.svc, 'loan-1', 'up', a.out), { ok: true, sent: ['push', 'Messenger', 'email', 'Telegram'] });
   assertEquals(a.asked, [['request_read_message', { p_loan: 'loan-1', p_kind: 'up' }]]);
   const b = setup(null);
   assertEquals((await tellRequestRead(b.svc, 'loan-1', 'up', b.out)).sent, []);
   assertEquals(b.sent, []);
});

Deno.test('one way that breaks does not stop the others; Telegram turned off stays off', async () => {
   const a = setup({ user_id: 'u', amount: 20, state: 'needs', missing: 'weak' }, { email: 'made-up@example.test', chat_id: 7, messenger_psid: null, notif_account_activity: false });
   (a.out as unknown as Record<string, unknown>).push = () => Promise.reject(new Error('down'));
   assertEquals((await tellRequestRead(a.svc, 'loan-1', 'needs', a.out)).sent, ['Messenger', 'email']);
});

Deno.test('the team card: our software reads it, and never "tap Looks good"', () => {
   assertStringIncludes(readWaitCardNote('unread') ?? '', 'Claude still has to read');
   for (const s of ['unread', 'needs', 'question']) assert(!/Looks good|have not sent/.test(readWaitCardNote(s) ?? ''));
   assertEquals(readWaitCardNote('team'), null);
   assertEquals(readWaitCardNote(undefined), null);
});

Deno.test('"papers need a look": not for a paper Claude reads, and only the others are named', async () => {
   const posts: string[] = [];
   const guard = (items: unknown) => {
      const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: () => Promise.resolve({ data: { id: 'l', user_id: 'u', status: 'submitted', items, value: '1', display_name: 'Made Up' } }) };
      return { from: () => chain } as never;
   };
   const out = { telegram: (_c: unknown, t: string) => (posts.push(t), Promise.resolve()), discord: () => Promise.resolve() } as unknown as Senders;
   const history = { id: 'papers_history', label: 'Money history', waiting: true, claude: true };
   assertEquals((await postPapersWaiting(guard([history]), 'l', out)).ok, false);
   assertEquals(posts, []);
   await postPapersWaiting(guard([history, { id: 'papers_bill', label: 'Electric bill', waiting: true }]), 'l', out);
   assertStringIncludes(posts[0], 'Electric bill');
   assert(!posts[0].includes('Money history'));
});

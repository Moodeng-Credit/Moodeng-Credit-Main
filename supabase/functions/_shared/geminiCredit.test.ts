import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { BACK_TEXT, checkGeminiCredit, creditAnswer, creditStep, EMPTY_TEXT } from './geminiCredit.ts';

const T = new Date('2026-12-15T10:00:00Z');
const later = (h: number) => new Date(T.getTime() + h * 3_600_000);

Deno.test('only the credit answer counts', () => {
   assertEquals(creditAnswer(402, ''), 'empty');
   assertEquals(creditAnswer(429, 'Your prepayment credits are depleted.'), 'empty');
   assertEquals(creditAnswer(429, 'Resource has been exhausted (e.g. check quota)'), 'unknown');
   assertEquals(creditAnswer(503, 'The model is overloaded'), 'unknown');
   assertEquals(creditAnswer(200, ''), 'ok');
});

Deno.test('one post when it runs out, one a day, one when it works again', () => {
   const a = creditStep(null, 'empty', T);
   assertEquals(a.post, EMPTY_TEXT);
   assertEquals(creditStep(a.next, 'empty', later(1)).post, null);
   assertEquals(creditStep(a.next, 'unknown', later(2)).next.state, 'empty');
   const day = creditStep(creditStep(a.next, 'empty', later(1)).next, 'empty', later(25));
   assertEquals([day.post, day.next.since], [EMPTY_TEXT, T.toISOString()]);
   assertEquals(creditStep(day.next, 'ok', later(26)).post, BACK_TEXT);
   assertEquals(creditStep(null, 'ok', T).post, null);
});

const db = (rows: Record<string, string>) => ({
   rows,
   from: () => ({
      select: () => ({ in: (_: string, keys: string[]) => Promise.resolve({ data: keys.filter((k) => rows[k]).map((key) => ({ key, value: rows[key] })) }) }),
      upsert: (r: { key: string; value: string }) => ((rows[r.key] = r.value), Promise.resolve({ error: null }))
   }),
   rpc: () => Promise.resolve({ data: 'key' })
});

Deno.test('asks once an hour; a post that failed is tried again', async () => {
   const svc = db({ kyc_alert_chat_id: '-1' });
   const sent: string[] = [];
   const run = (now: Date, ok = true) =>
      // deno-lint-ignore no-explicit-any
      checkGeminiCredit(svc as any, {
         now,
         ask: () => Promise.resolve('empty'),
         send: (_c, t) => (ok ? Promise.resolve(sent.push(t)) : Promise.reject(new Error('down')))
      });
   assertEquals((await run(T, false)).posted, false);
   assert(!svc.rows.gemini_credit_state.includes('empty'));
   assertEquals((await run(later(1))).posted, true);
   assertEquals((await run(later(1.25))).answer, 'not_yet');
   assertEquals((await run(later(2))).posted, false);
   assertEquals(sent.length, 1);
   assert(svc.rows.gemini_credit_state.includes('empty'));
});

Deno.test('Gemini switched off: not asked, nothing posted, and what we knew stays', async () => {
   for (const key of ['switched-off', 'vertex switched-off'])
      for (const state of ['empty', 'ok']) {
         const was = JSON.stringify({ state, checked_at: T.toISOString() });
         const svc = { ...db({ kyc_alert_chat_id: '-1', gemini_credit_state: was }), rpc: () => Promise.resolve({ data: key }) };
         let asked = 0;
         // deno-lint-ignore no-explicit-any
         const out = await checkGeminiCredit(svc as any, { now: later(2), ask: () => (asked++, Promise.resolve('ok')), send: () => Promise.reject(new Error('must not post')) });
         assertEquals([out, asked, svc.rows.gemini_credit_state], [{ answer: 'off', posted: false }, 0, was]);
      }
});

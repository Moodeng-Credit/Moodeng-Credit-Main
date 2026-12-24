// A team post that got no answer from Telegram goes out once more; a borrower's never does. Made-up key; no real network.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { resultPost } from './incomeDocs.ts';
import { callTelegramApi, sendTelegramFiles, sendTelegramMessage } from './telegram.ts';

const KEY = '1234567890:FAKE-key_for-tests-only-000000000000';
const TEAM = '-1';
const BORROWER = 5;

type Call = { method: string; body: unknown };
/** What Telegram does with one try, and how long it takes (ms on the pretend clock). */
type Answer = { after?: number; give: () => Promise<Response> };
type Seen = { calls: Call[]; waits: number[] };

const noAnswer: Answer = {
   give: () => Promise.reject(new TypeError(`client error (SendRequest) for https://api.telegram.org/bot${KEY}/sendMessage`))
};
const ok: Answer = { give: () => Promise.resolve(Response.json({ ok: true, result: { message_id: 77 } })) };
const refused: Answer = {
   give: () => Promise.resolve(Response.json({ ok: false, description: 'Bad Request: chat not found' }, { status: 400 }))
};

/** Runs `work` with these answers from Telegram, in order (the last one repeats), on a pretend clock: no real waiting. */
const withTelegram = async (answers: Answer[], work: (seen: Seen) => Promise<void>) => {
   const names = ['TELEGRAM_API_TOKEN', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_API_URL', 'TEAM_TELEGRAM_CHAT_ID', 'SUPABASE_URL'];
   const before = names.map((n) => Deno.env.get(n));
   const real = { fetch: globalThis.fetch, warn: console.warn, setTimeout: globalThis.setTimeout, now: Date.now };
   const calls: Call[] = [];
   const waits: number[] = [];
   let clock = 1_000_000;
   const logged: string[] = [];
   Deno.env.set('TELEGRAM_API_TOKEN', KEY);
   Deno.env.delete('TELEGRAM_API_URL');
   Deno.env.delete('SUPABASE_URL');
   Deno.env.set('TEAM_TELEGRAM_CHAT_ID', TEAM);
   console.warn = (...args: unknown[]) => void logged.push(args.map((a) => Deno.inspect(a)).join(' '));
   Date.now = () => clock;
   globalThis.setTimeout = ((then: () => void, ms = 0) => {
      waits.push(ms);
      clock += ms;
      queueMicrotask(then);
      return 0;
   }) as unknown as typeof setTimeout;
   globalThis.fetch = (url, init) => {
      calls.push({ method: String(url).split('/').pop()!, body: init?.body });
      const answer = answers[Math.min(calls.length, answers.length) - 1];
      clock += answer.after ?? 50;
      return answer.give();
   };
   try {
      await work({ calls, waits });
   } finally {
      globalThis.setTimeout = real.setTimeout;
      Date.now = real.now;
      globalThis.fetch = real.fetch;
      console.warn = real.warn;
      names.forEach((n, i) => (before[i] === undefined ? Deno.env.delete(n) : Deno.env.set(n, before[i]!)));
   }
   assert(!logged.join('\n').includes('FAKE-key'), 'the bot key is in the log');
};

Deno.test('team post: no answer the first time = the same post goes out once more', () =>
   withTelegram([noAnswer, ok], async ({ calls, waits }) => {
      const sent = (await sendTelegramMessage(TEAM, 'Proof of income from Ana')) as { message_id: number };
      assertEquals(sent.message_id, 77);
      assertEquals(calls.length, 2);
      assertEquals(calls[0], calls[1]);
      assertEquals(waits, [1000]);
   }));

Deno.test('team post: two tries at most, then the caller hears about it, without the key', () =>
   withTelegram([noAnswer], async ({ calls }) => {
      const err = await assertRejects(() => sendTelegramMessage(TEAM, 'Hello'), Error, 'SendRequest');
      assert(!Deno.inspect(err).includes('FAKE-key'));
      assertEquals(calls.length, 2);
   }));

Deno.test('team post: an answer from Telegram is final, also a no', () =>
   withTelegram([refused, ok], async ({ calls }) => {
      await assertRejects(() => sendTelegramMessage(TEAM, 'Hello'), Error, 'chat not found');
      assertEquals(calls.length, 1);
   }));

Deno.test('team post: a line that hung for long is not tried again', () =>
   withTelegram([{ after: 11_000, give: () => Promise.reject(new TypeError('timed out')) }, ok], async ({ calls }) => {
      await assertRejects(() => sendTelegramMessage(TEAM, 'Hello'), Error, 'timed out');
      assertEquals(calls.length, 1);
   }));

Deno.test('team card changed after a tap: goes again too', () =>
   withTelegram([noAnswer, ok], async ({ calls }) => {
      await callTelegramApi('editMessageText', { chat_id: TEAM, message_id: 9, text: 'Approved' });
      assertEquals(calls.map((c) => c.method), ['editMessageText', 'editMessageText']);
   }));

Deno.test('a borrower is never sent the same message twice', () =>
   withTelegram([noAnswer, ok], async ({ calls }) => {
      await assertRejects(() => sendTelegramMessage(BORROWER, 'Your loan is due'), Error, 'SendRequest');
      assertEquals(calls.length, 1);
   }));

Deno.test('files for the team: no answer = the same photo once more, still as a photo', () =>
   withTelegram([noAnswer, ok], async ({ calls }) => {
      const photo = { name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([1]) };
      assertEquals(await sendTelegramFiles(TEAM, [photo]), 1);
      assertEquals(calls.map((c) => c.method), ['sendPhoto', 'sendPhoto']);
      assert((calls[1].body as FormData).get('photo') instanceof Blob);
   }));

Deno.test('result post: names the person when the first post was lost, and only then', () => {
   const ana = { who: 'Ana Test', whoLine: '@anatest', loanLine: 'Asking $15 → repay $16.5' };
   assertEquals(resultPost('✅ Read OK', ana, 'posted'), '✅ Read OK');
   assertEquals(resultPost('✅ Read OK', ana, 'lost'), '📄 Proof of income from Ana Test\n@anatest\nAsking $15 → repay $16.5\n\n✅ Read OK');
   assertEquals(resultPost('✅ Read OK', { who: 'Ana Test', whoLine: '' }, 'lost'), '📄 Proof of income from Ana Test\n\n✅ Read OK');
   assertEquals(
      resultPost('✅ Read OK', ana, 'read again'),
      '📄 Proof of income from Ana Test, read now (our first read did not work)\n\n✅ Read OK'
   );
   assertEquals(resultPost('x'.repeat(5000), ana, 'lost').length, 3900);
});

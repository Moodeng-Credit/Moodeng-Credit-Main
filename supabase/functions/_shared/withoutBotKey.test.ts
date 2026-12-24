// The bot key must never reach a log, a saved error or a post. Made-up key; no real network.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { sendTeamTelegramNoDb } from './dbPing.ts';
import { callTelegramApi, sendTelegramFiles, sendTelegramMessage } from './telegram.ts';
import { withoutBotKey } from './withoutBotKey.ts';

const KEY = '1234567890:FAKE-key_for-tests-only-000000000000';
const address = `https://api.telegram.org/bot${KEY}/sendMessage`;

// The two shapes a failed fetch has: the address in the message (edge runtime, 2026-12-24) or in the cause (Deno 2.9).
const SHAPES: Record<string, () => Error> = {
   message: () => new TypeError(`error sending request from 10.0.0.1:5 for ${address} (10.0.0.2:443): client error (SendRequest)`),
   cause: () => new TypeError('fetch failed', { cause: new Error(`error sending request for url (${address}): dns error`) })
};

/** Runs `work` with a fake key and a fetch that always fails; gives back everything it logged, as the log would show it. */
const withFailingFetch = async (fail: () => Error, work: () => Promise<unknown>): Promise<string> => {
   const names = ['TELEGRAM_API_TOKEN', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_API_URL', 'TEAM_TELEGRAM_CHAT_ID'];
   const before = names.map((n) => Deno.env.get(n));
   const real = { fetch: globalThis.fetch, error: console.error, warn: console.warn };
   const out: string[] = [];
   const log = (...args: unknown[]) => void out.push(args.map((a) => (typeof a === 'string' ? a : Deno.inspect(a, { depth: 10 }))).join(' '));
   Deno.env.set('TELEGRAM_API_TOKEN', KEY);
   Deno.env.delete('TELEGRAM_API_URL');
   Deno.env.set('TEAM_TELEGRAM_CHAT_ID', '-1');
   globalThis.fetch = () => Promise.reject(fail());
   console.error = log;
   console.warn = log;
   try {
      await work();
   } finally {
      globalThis.fetch = real.fetch;
      console.error = real.error;
      console.warn = real.warn;
      names.forEach((n, i) => (before[i] === undefined ? Deno.env.delete(n) : Deno.env.set(n, before[i]!)));
   }
   return out.join('\n');
};

const assertClean = (text: string) => {
   assert(!text.includes(KEY), 'the bot key is in the text');
   assert(!text.includes('FAKE-key'), 'part of the bot key is in the text');
};

for (const [shape, fail] of Object.entries(SHAPES)) {
   Deno.test(`address in the ${shape}: this fake error does hold the key (else the tests below prove nothing)`, () => {
      assertStringIncludes(Deno.inspect(fail()), KEY);
   });

   Deno.test(`address in the ${shape}: logging the whole error of a failed post shows no key`, async () => {
      const logged = await withFailingFetch(fail, () =>
         // What incomeDocs.ts and the others do.
         sendTelegramMessage(5, 'Hello').catch((err) => console.error('income doc ping failed', err))
      );
      assertStringIncludes(logged, 'income doc ping failed');
      assertStringIncludes(logged, '/bot***/sendMessage');
      assertClean(logged);
   });

   Deno.test(`address in the ${shape}: the thrown error is clean in message, stack and cause`, async () => {
      await withFailingFetch(fail, async () => {
         const err = await assertRejects(() => callTelegramApi('getChat', { chat_id: 5 }), Error);
         assertEquals(err.cause, undefined);
         for (const text of [err.message, String(err), err.stack ?? '', Deno.inspect(err)]) assertClean(text);
      });
   });

   Deno.test(`address in the ${shape}: a failed file upload logs no key`, async () => {
      const file = { name: 'a.pdf', mime: 'application/pdf', bytes: new Uint8Array([1]) };
      const logged = await withFailingFetch(fail, async () => assertEquals(await sendTelegramFiles(5, [file]), 0));
      assertStringIncludes(logged, 'upload failed');
      assertClean(logged);
   });

   Deno.test(`address in the ${shape}: the database alarm logs no key`, async () => {
      const logged = await withFailingFetch(fail, async () => assertEquals(await sendTeamTelegramNoDb('Hello', () => Promise.reject(fail())), false));
      assertStringIncludes(logged, 'telegram send failed');
      assertClean(logged);
   });
}

Deno.test('withoutBotKey: keeps the reason, hides any key after /bot, and takes anything thrown', () => {
   assertEquals(withoutBotKey(new Error('Bad Request: chat not found')), 'Bad Request: chat not found');
   assertEquals(withoutBotKey('for https://api.telegram.org/bottest-token/getMe'), 'for https://api.telegram.org/bot***/getMe');
   assertEquals(withoutBotKey(`https://api.telegram.org/file/bot${encodeURIComponent(KEY)}/a.jpg`), 'https://api.telegram.org/file/bot***/a.jpg');
   assertEquals(withoutBotKey(`the key is bot${KEY}.`), 'the key is bot***.');
   assertEquals(withoutBotKey(undefined), '');
});

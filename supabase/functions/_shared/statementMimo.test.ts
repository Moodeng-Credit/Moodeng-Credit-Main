// Fake fetch only: no model is called; the key is a made-up string.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { withToday } from './aiToday.ts';
import { imagePart, statementSystem } from './statementGemini.ts';
import {
   MIMO_FLASH,
   MIMO_MAX_COMPLETION_TOKENS,
   MIMO_PRO,
   MIMO_URL,
   mimoContent,
   mimoImage,
   mimoRequest,
   mimoTry,
   parseJsonObject
} from './statementMimo.ts';

const NOW = Date.parse('2026-12-07T05:00:00Z');
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const b64 = btoa(String.fromCharCode(...jpeg));
const parts = [{ text: 'Photo 1 of 1 (a.jpg):' }, imagePart('image/jpeg', jpeg, 'high'), { text: 'Reply in json.' }];
const signal = new AbortController().signal;

Deno.test('mimoImage: a base64 data URL in an image_url part, as the docs show', () => {
   assertEquals(mimoImage('image/png', 'QUJD'), { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } });
});

Deno.test("mimoContent: the Gemini arms' parts in the same order, text as text, pictures as data URLs", () => {
   assertEquals(mimoContent(parts), [
      { type: 'text', text: 'Photo 1 of 1 (a.jpg):' },
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
      { type: 'text', text: 'Reply in json.' }
   ]);
});

Deno.test('mimoRequest: Pro with thinking off — the same system prompt as Gemini, json mode, a big output cap', () => {
   assertEquals(mimoRequest(MIMO_PRO, parts, false, NOW), {
      model: 'mimo-v2.6-pro',
      messages: [
         { role: 'system', content: withToday(statementSystem(), NOW) },
         { role: 'user', content: mimoContent(parts) }
      ],
      max_completion_tokens: 65_536,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      temperature: 0.2,
      stream: false
   });
   assert(MIMO_MAX_COMPLETION_TOKENS >= 32_000 && MIMO_MAX_COMPLETION_TOKENS <= 131_072);
});

Deno.test('mimoRequest: thinking on sends "enabled" and no temperature (MiMo ignores it then); Flash is its own model id', () => {
   const on = mimoRequest(MIMO_PRO, parts, true, NOW);
   assertEquals(on.thinking, { type: 'enabled' });
   assert(!('temperature' in on));
   const flash = mimoRequest(MIMO_FLASH, parts, false, NOW);
   assertEquals([flash.model, flash.thinking.type], ['mimo-v2.6-flash', 'disabled']);
});

const answer = (content: string, finish = 'stop', status = 200) =>
   new Response(
      JSON.stringify({
         choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content, reasoning_content: 'hmm' } }],
         usage: { prompt_tokens: 3000, completion_tokens: 700, completion_tokens_details: { reasoning_tokens: 300 } }
      }),
      { status }
   );

Deno.test('mimoTry: POST to the chat-completions URL with a Bearer key; json and tokens back (reasoning included once)', async () => {
   const seen: Array<{ url: string; init: RequestInit }> = [];
   const fake = ((url: string, init: RequestInit) => {
      seen.push({ url, init });
      return Promise.resolve(answer('{"transactions":[],"printed":null}'));
   }) as unknown as typeof fetch;
   const r = await mimoTry('made-up-key', mimoRequest(MIMO_PRO, parts, false, NOW), signal, fake);
   assertEquals(seen[0].url, 'https://api.xiaomimimo.com/v1/chat/completions');
   assertEquals(seen[0].url, MIMO_URL);
   assertEquals((seen[0].init.headers as Record<string, string>).Authorization, 'Bearer made-up-key');
   assertEquals(seen[0].init.signal, signal);
   assert(!String(seen[0].init.body).includes('made-up-key'));
   assertEquals(r, {
      status: 200,
      raw: { transactions: [], printed: null },
      input: 3000,
      output: 700,
      finish: 'stop',
      cutOff: false,
      error: null
   });
});

Deno.test('mimoTry: a reply stopped by length (or repetition) is cut off, never parsed into rows', async () => {
   for (const finish of ['length', 'repetition_truncation']) {
      const fake = (() => Promise.resolve(answer('{"transactions":[{"da', finish))) as unknown as typeof fetch;
      const r = await mimoTry('k', mimoRequest(MIMO_PRO, parts, true, NOW), signal, fake);
      assertEquals([r.cutOff, r.raw, r.finish, r.output], [true, null, finish, 700]);
      assertStringIncludes(r.error ?? '', 'cut off');
   }
});

Deno.test('mimoTry: HTTP errors come back with their status and plain words, body passed through', async () => {
   for (const [status, words] of [
      [402, 'no balance left'],
      [401, 'key refused'],
      [429, 'too many requests'],
      [503, 'server busy']
   ] as const) {
      const fake = (() => Promise.resolve(new Response('{"error":{"message":"made up"}}', { status }))) as unknown as typeof fetch;
      const r = await mimoTry('k', mimoRequest(MIMO_PRO, parts, false, NOW), signal, fake);
      assertEquals(r.status, status);
      assertEquals(r.error, `mimo ${status} (${words}): {"error":{"message":"made up"}}`);
      assertEquals(r.raw, null);
   }
});

Deno.test('mimoTry: not json, no answer and the content filter are errors, not crashes', async () => {
   const one = (res: Response) => (() => Promise.resolve(res)) as unknown as typeof fetch;
   const body = mimoRequest(MIMO_FLASH, parts, false, NOW);
   assertEquals((await mimoTry('k', body, signal, one(answer('Sorry, I cannot.')))).error, 'mimo answer is not json (stop)');
   assertEquals((await mimoTry('k', body, signal, one(new Response('{"choices":[]}')))).error, 'mimo gave no answer');
   assertEquals((await mimoTry('k', body, signal, one(answer('', 'content_filter')))).error, 'mimo answer blocked by the content filter');
});

Deno.test('parseJsonObject: plain or fenced json objects; anything else is null', () => {
   assertEquals(parseJsonObject('{"a":1}'), { a: 1 });
   assertEquals(parseJsonObject('```json\n{"a":1}\n```'), { a: 1 });
   assertEquals(parseJsonObject('[1]'), null);
   assertEquals(parseJsonObject('nope'), null);
});

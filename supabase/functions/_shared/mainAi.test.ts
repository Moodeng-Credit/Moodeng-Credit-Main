import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { chatTokens } from './aiUsage.ts';
import { geminiHears } from './hearGate.ts';
import { aiName, chatFetch, fromGemini, mainAiIsGemini, modelUsed, setMainAi, toGemini } from './mainAi.ts';
import { isOutage } from './paperWait.ts';
import { preScreenCatchUp } from './preScreenCatchUp.ts';

const ask = { model: 'deepseek-flash', thinking: { type: 'disabled' }, max_tokens: 400, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }] };
const init = { method: 'POST' as const, headers: { Authorization: 'Bearer ds' }, body: JSON.stringify(ask) };
const fake = (status: number, body: unknown, seen: Array<{ url: string; init: RequestInit }>) =>
   ((url: string, i: RequestInit) => {
      seen.push({ url, init: i });
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
   }) as unknown as typeof fetch;
const said = (text: string, finishReason = 'STOP') => ({
   candidates: [{ finishReason, content: { parts: [{ text: 'hidden', thought: true }, { text }] } }],
   usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 7 }
});

Deno.test('the switch: only "gemini" turns it on', () => {
   assertEquals(['gemini', '"Gemini" ', '', null, 'deepseek', 'off'].map(mainAiIsGemini), [true, true, false, false, false, false]);
});

Deno.test('off: the same request goes to DeepSeek untouched', async () => {
   setMainAi({ gemini: false, key: null });
   const seen: Array<{ url: string; init: RequestInit }> = [];
   const res = await chatFetch(init, fake(200, { choices: [] }, seen));
   assertEquals(seen.length, 1);
   assertEquals(seen[0].url, 'https://api.deepseek.com/chat/completions');
   assertEquals(seen[0].init, init);
   assertEquals(aiName(res), 'DeepSeek');
   setMainAi(null);
});

Deno.test('on: Gemini is asked, the answer reads like before, logged as Gemini, no DeepSeek key sent', async () => {
   setMainAi({ gemini: true, key: 'vertex vk sk' });
   const seen: Array<{ url: string; init: RequestInit }> = [];
   const res = await chatFetch(init, fake(200, said('{"a":1}'), seen));
   const body = await res.json();
   assertEquals(body.choices[0], { finish_reason: 'stop', message: { role: 'assistant', content: '{"a":1}' } });
   assertEquals(chatTokens(body), { input: 10, output: 12, model: 'gemini-3.8-flash' });
   assertEquals(modelUsed(body, 'deepseek-flash'), 'gemini-3.8-flash');
   assert(seen[0].url.includes('aiplatform.googleapis.com'));
   assert(!JSON.stringify(seen[0].init).includes('Bearer'));
   setMainAi(null);
});

Deno.test('on and down: never DeepSeek, and the error counts as an outage so the paper waits', async () => {
   setMainAi({ gemini: true, key: 'k' });
   const seen: Array<{ url: string; init: RequestInit }> = [];
   const res = await chatFetch(init, fake(503, { error: 'busy' }, seen));
   assertEquals(res.status, 503);
   assertEquals(seen.length, 1);
   assert(!seen[0].url.includes('deepseek'));
   assert(isOutage(`read failed: ${aiName(res)} ${res.status}: busy`));
   setMainAi(null);
});

Deno.test('toGemini: pictures, turns, room for thinking', () => {
   const g = toGemini({
      ...ask,
      thinking: { type: 'enabled' },
      messages: [
         { role: 'system', content: 'S' },
         { role: 'assistant', content: 'hi' },
         { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }, { type: 'text', text: 'read' }] },
         { role: 'user', content: 'more' }
      ]
   });
   assertEquals(g.contents.map((c) => c.role), ['user', 'model', 'user']);
   assertEquals(g.contents[2].parts, [{ inlineData: { mimeType: 'image/png', data: 'QUJD' } }, { text: 'read' }, { text: 'more' }]);
   assertEquals(g.generationConfig.maxOutputTokens, 10_400);
   assertEquals(g.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_HIGH');
   assertEquals(toGemini(ask).generationConfig.thinkingConfig.thinkingLevel, 'low');
});

Deno.test('fromGemini: cut off = length; no answer = empty text', () => {
   assertEquals(fromGemini(said('x', 'MAX_TOKENS')).choices[0].finish_reason, 'length');
   assertEquals(fromGemini({}).choices[0].message.content, '');
});

Deno.test('Gemini listening: words, silence, and trouble', async () => {
   const wav = new Uint8Array([1, 2]);
   assertEquals(await geminiHears('k', wav, fake(200, said('{"words":" hello po "}'), [])), 'hello po');
   assertEquals(await geminiHears('k', wav, fake(200, said('{"words":""}'), [])), '');
   let failed = false;
   await geminiHears('k', wav, fake(500, {}, [])).catch(() => (failed = true));
   assert(failed);
});

Deno.test('sign-ups waiting for a grade use up no try while our AI is down', async () => {
   const row = { id: 'a', name: 'A', status: 'sent', created_at: '2026-12-22T00:00:00Z', sent_at: '2026-12-22T00:00:00Z', graded_at: null, team_card: null, ai_retries: 0, ai_retried_at: null };
   let updates = 0;
   const q: Record<string, unknown> = {};
   for (const m of ['select', 'is', 'in', 'gte', 'order']) q[m] = () => q;
   q.limit = () => Promise.resolve({ data: [row], error: null });
   q.update = () => (updates++, q);
   // deno-lint-ignore no-explicit-any
   const out = await preScreenCatchUp({ from: () => q } as any, { now: Date.parse('2026-12-22T03:00:00Z'), aiUp: () => Promise.resolve(false) });
   assertEquals([out.regraded, out.waiting, updates], [[], 1, 0]);
});

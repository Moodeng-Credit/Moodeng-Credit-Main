import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { withToday } from './aiToday.ts';
import { GEMINI_MODEL } from './geminiModel.ts';
import { readerSystem } from './incomeDocs.ts';
import { callStatementGemini, imagePart, STATEMENT_NOTE, statementRequest, statementSystem } from './statementGemini.ts';

const NOW = Date.parse('2026-12-07T05:00:00Z');
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

Deno.test('statementSystem: the live reader prompt (with its example shape) + the statement note', () => {
   assertEquals(statementSystem(), readerSystem() + STATEMENT_NOTE);
   assertStringIncludes(statementSystem(), 'Reply with ONLY a json object in exactly this shape');
   assertStringIncludes(STATEMENT_NOTE, 'never skip a page');
   assertStringIncludes(STATEMENT_NOTE, '"printed"');
});

Deno.test('statementRequest high: global generationConfig.mediaResolution = MEDIA_RESOLUTION_HIGH, plain picture parts', () => {
   const body = statementRequest(
      [{ text: 'Photo 1 of 1:' }, imagePart('image/jpeg', jpeg, 'high'), { text: 'Reply in json.' }],
      'high',
      NOW
   );
   assertEquals(body.generationConfig, {
      responseMimeType: 'application/json',
      temperature: 0.2,
      maxOutputTokens: 20000,
      thinkingConfig: { thinkingLevel: 'low' },
      mediaResolution: 'MEDIA_RESOLUTION_HIGH'
   });
   assertEquals(body.contents[0].parts[1], { inlineData: { mimeType: 'image/jpeg', data: btoa(String.fromCharCode(...jpeg)) } });
   assertEquals(body.systemInstruction.parts[0].text, withToday(statementSystem(), NOW));
});

Deno.test('statementRequest ultra: per-part mediaResolution.level = MEDIA_RESOLUTION_ULTRA_HIGH, no global setting', () => {
   const body = statementRequest([imagePart('image/png', jpeg, 'ultra')], 'ultra', NOW);
   assert(!('mediaResolution' in body.generationConfig));
   assertEquals(body.contents[0].parts[0], {
      inlineData: { mimeType: 'image/png', data: btoa(String.fromCharCode(...jpeg)) },
      mediaResolution: { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' }
   });
});

const answer = (text: string, finishReason = 'STOP') =>
   new Response(
      JSON.stringify({
         candidates: [{ finishReason, content: { parts: [{ text: 'thinking…', thought: true }, { text }] } }],
         usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 50 }
      }),
      { status: 200 }
   );

Deno.test('callStatementGemini: v1beta generateContent for the house model, key in the header, json back with tokens', async () => {
   const seen: Array<{ url: string; init: RequestInit }> = [];
   const fake = ((url: string, init: RequestInit) => {
      seen.push({ url, init });
      return Promise.resolve(answer('{"transactions":[],"printed":null}'));
   }) as unknown as typeof fetch;
   const out = await callStatementGemini('test-key', statementRequest([{ text: 'x' }], 'high', NOW), { fetchImpl: fake });
   assertEquals(seen[0].url, `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`);
   assertEquals((seen[0].init.headers as Record<string, string>)['x-goog-api-key'], 'test-key');
   assert(!String(seen[0].init.body).includes('test-key'));
   assertEquals(out, { raw: { transactions: [], printed: null }, input: 1200, output: 350 });
});

Deno.test('callStatementGemini: Gemini refusing the setting comes back as its own error text (no fallback)', async () => {
   const fake = (() =>
      Promise.resolve(
         new Response('{"error":{"message":"Invalid value at media_resolution"}}', { status: 400 })
      )) as unknown as typeof fetch;
   await assertRejects(
      () => callStatementGemini('k', statementRequest([], 'ultra', NOW), { fetchImpl: fake }),
      Error,
      'gemini 400: {"error":{"message":"Invalid value at media_resolution"}}'
   );
});

Deno.test('callStatementGemini: a cut-off answer is an error, not a json crash', async () => {
   const fake = (() => Promise.resolve(answer('{"transactions":[{"da', 'MAX_TOKENS'))) as unknown as typeof fetch;
   await assertRejects(() => callStatementGemini('k', statementRequest([], 'high', NOW), { fetchImpl: fake }), Error, 'answer too long');
});

import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { CLIP_COACH_MAX_BYTES, clipCoachSystem, clipMimeOf, clipUnheard, coachClip, toCoach } from './prescreenV2.ts';

Deno.test('clip type comes from the uploaded path; unknown types are skipped', () => {
   assertEquals(clipMimeOf('abc/intro-1.webm'), 'video/webm');
   assertEquals(clipMimeOf('abc/intro-1.MP4'), 'video/mp4');
   assertEquals(clipMimeOf('abc/intro-1.wav'), 'audio/wav');
   assertEquals(clipMimeOf('abc/intro-1.exe'), null);
});

Deno.test('clip coach: kind, in their language, never blocking or blaming; fails open', () => {
   for (const lang of ['en', 'fil', 'id']) {
      const sys = clipCoachSystem(lang);
      assert(sys.includes('When unsure, "ok": true'));
      assert(sys.includes('no blame'));
      assert(sys.includes('Never flag for accent'));
   }
   assert(clipCoachSystem('fil').includes('Taglish'));
   assertEquals(toCoach({ ok: false, hint: 'It’s a bit hard to hear you — a quieter spot would really help.' }).ok, false);
   assertEquals(toCoach(null), { ok: true, hint: '' });
   assertEquals(toCoach({ ok: false }), { ok: true, hint: '' });
   assert(CLIP_COACH_MAX_BYTES <= 14 * 1024 * 1024);
});

Deno.test('"I could not hear you": only when it says both, can not be used AND no words', () => {
   assertEquals(clipUnheard({ ok: false, words: '', hint: 'x' }), true);
   assertEquals(clipUnheard({ ok: false, words: ' [unclear] (tv) … ' }), true);
   // Any word or number = heard (they get the usual tip); no "words" at all = unsure = heard.
   assertEquals(clipUnheard({ ok: false, words: 'ako po si' }), false);
   assertEquals(clipUnheard({ ok: false, words: '15' }), false);
   assertEquals(clipUnheard({ ok: false, hint: 'x' }), false);
   assertEquals(clipUnheard({ ok: true, words: '' }), false);
   assertEquals(clipUnheard(null), false);
});

Deno.test('the words are asked for only when the page can ask again', () => {
   assertEquals(clipCoachSystem('en').includes('"words"'), false);
   assert(clipCoachSystem('en', true).includes('"words"'));
   assert(clipCoachSystem('fil', true).includes('Taglish'));
});

Deno.test('coachClip: {heard: false} only for a page that says "hears"; anything else as before', async () => {
   const token = 'a'.repeat(32);
   const row = {
      id: 'p1',
      user_id: 'u1',
      status: 'open',
      questions: [
         { id: 'intro', text: 'Introduce yourself in English.' },
         { id: 'job_video', text: 'Show us your work' }
      ],
      asks: null
   };
   const query: Record<string, unknown> = {};
   for (const k of ['select', 'eq', 'limit', 'order']) query[k] = () => query;
   query.maybeSingle = () => Promise.resolve({ data: row, error: null });
   query.insert = () => Promise.resolve({ error: null });
   const svc = {
      from: () => query,
      rpc: () => Promise.resolve({ data: 'test-key' }),
      storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob(['clip']), error: null }) }) }
   } as unknown as Parameters<typeof coachClip>[0];
   const real = globalThis.fetch;
   let sent = '';
   globalThis.fetch = ((_url: unknown, init?: { body?: string }) => {
      if (init?.body?.includes('systemInstruction')) sent = init.body;
      return Promise.resolve(
         new Response(
            JSON.stringify({
               candidates: [{ content: { parts: [{ text: '{"ok":false,"words":"","hint":"A quieter spot would help."}' }] } }]
            })
         )
      );
   }) as typeof fetch;
   try {
      const path = `${token}/intro-1.mp4`;
      assertEquals(await coachClip(svc, 'u1', token, 'intro', path, 'en', true), {
         ok: false,
         hint: 'A quieter spot would help.',
         heard: false,
         why: 'none'
      });
      assert(sent.includes('exactly as said'));
      assertEquals(await coachClip(svc, 'u1', token, 'intro', path, 'en'), { ok: false, hint: 'A quieter spot would help.' });
      assertEquals(sent.includes('exactly as said'), false);
      // The intro only: a quiet work video gets the usual tip, never "I couldn't hear you".
      assertEquals((await coachClip(svc, 'u1', token, 'job_video', `${token}/job_video-1.mp4`, 'en', true)).heard, undefined);
      assertEquals(sent.includes('exactly as said'), false);
      // Our AI down: they go on.
      globalThis.fetch = (() => Promise.resolve(new Response('no', { status: 503 }))) as typeof fetch;
      assertEquals((await coachClip(svc, 'u1', token, 'intro', path, 'en', true)).heard, undefined);
      // The speech AI listens to the sound file as well, and does not need Gemini: unclear words = record again.
      const gate = (words: string, clear: boolean | null) => ({
         audio: `${token}/intro-1.wav`,
         seconds: 12,
         deps: {
            sound: () => Promise.resolve(new Uint8Array([1])),
            hear: () => Promise.resolve(words),
            reads: () => Promise.resolve(clear)
         }
      });
      const hard = await coachClip(svc, 'u1', token, 'intro', path, 'en', true, gate('Mae hen wlad fy nhadau yn annwyl', false));
      assertEquals([hard.heard, hard.why], [false, 'hard']);
      const silent = await coachClip(svc, 'u1', token, 'intro', path, 'en', true, gate('', null));
      assertEquals([silent.heard, silent.why], [false, 'none']);
      assertEquals(
         (await coachClip(svc, 'u1', token, 'intro', path, 'en', true, gate('My name is Ana and I work at KFC', true))).heard,
         undefined
      );
      // Never for the work video, and never without "hears".
      assertEquals(
         (await coachClip(svc, 'u1', token, 'job_video', `${token}/job_video-1.mp4`, 'en', true, gate('', null))).heard,
         undefined
      );
      assertEquals((await coachClip(svc, 'u1', token, 'intro', path, 'en', false, gate('', null))).heard, undefined);
   } finally {
      globalThis.fetch = real;
   }
});

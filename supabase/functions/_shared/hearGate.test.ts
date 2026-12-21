import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type GateDeps, geminiHears, hearSound, quickVerdict, readsAsSpeech, soundPathOf, wordsIn, wordsOfAnswer } from './hearGate.ts';
import { listen } from './secondListener.ts';

const deps = (words: string, clear: boolean | null = true, wav: Uint8Array | null = new Uint8Array([1])): GateDeps & { asked: number } => {
   const d = {
      asked: 0,
      sound: () => Promise.resolve(wav),
      hear: () => Promise.resolve(words),
      reads: () => {
         d.asked += 1;
         return Promise.resolve(clear);
      }
   };
   return d;
};

Deno.test('words: marks are not words, digits are', () => {
   assertEquals(wordsIn('[unclear] (music)'), []);
   assertEquals(wordsIn('15, 30. 16,000.').length, 4);
   assertEquals(wordsIn('Ako si Ana, 28 taong gulang').length, 6);
});

Deno.test('the word count: none, almost none, or go and ask', () => {
   assertEquals(quickVerdict('', 20), { verdict: 'none', why: 'no_words' });
   assertEquals(quickVerdict('[noise]', 20), { verdict: 'none', why: 'no_words' });
   assertEquals(quickVerdict('Hello', 3), { verdict: 'hard', why: 'few_words' });
   assertEquals(quickVerdict('yes po okay', 20), { verdict: 'hard', why: 'few_words' });
   // A short clip with a short real answer is not "hard".
   assertEquals(quickVerdict('yes po okay', 4), null);
   assertEquals(quickVerdict('My name is Ana and I work at KFC', 12), null);
});

Deno.test('one recording: silent, unclear, clear, and "we cannot say"', async () => {
   const silent = deps('');
   assertEquals((await hearSound(silent, 't/intro-1.wav', 20))?.verdict, 'none');
   assertEquals(silent.asked, 0);
   // Words that do not read as a person talking (the speech AI wrote Welsh on a real hard clip).
   assertEquals(await hearSound(deps('Mae hen wlad fy nhadau yn annwyl i mi', false), 't/intro-1.wav', 9), {
      verdict: 'hard',
      why: 'not_speech',
      words: 'Mae hen wlad fy nhadau yn annwyl i mi'
   });
   assertEquals((await hearSound(deps('My name is Ana and I work at KFC'), 't/intro-1.wav', 12))?.why, 'speech');
   // The text AI down: enough words were heard, they go on.
   assertEquals(await hearSound(deps('My name is Ana and I work at KFC', null), 't/intro-1.wav', 12), {
      verdict: 'ok',
      why: 'not_judged',
      words: 'My name is Ana and I work at KFC'
   });
   // No sound file, or the speech AI down: we cannot say, never "silent".
   assertEquals(await hearSound(deps('x', true, null), 't/intro-1.wav', 12), null);
   const down = { ...deps('x'), hear: () => Promise.reject(new Error('503')) };
   assertEquals(await hearSound(down, 't/intro-1.wav', 12), null);
});

Deno.test('the sound file: theirs only, a wav only', () => {
   assertEquals(soundPathOf('tok', 'tok/intro-1.mp4', 'tok/intro-1.wav'), 'tok/intro-1.wav');
   assertEquals(soundPathOf('tok', 'tok/intro-1.wav', null), 'tok/intro-1.wav');
   assertEquals(soundPathOf('tok', 'tok/intro-1.mp4', 'other/intro-1.wav'), null);
   assertEquals(soundPathOf('tok', 'tok/intro-1.mp4', 'tok/../x/intro-1.wav'), null);
   assertEquals(soundPathOf('tok', 'tok/intro-1.mp4', 'tok/intro-1.mp4'), null);
});

Deno.test('the speech AI saying "no words" is an answer, not a refused file', async () => {
   const none = (() =>
      Promise.resolve(new Response('{"code":"InvalidParameter","message":"ASR_RESPONSE_HAVE_NO_WORDS"}', { status: 400 }))) as typeof fetch;
   assertEquals(await listen('k', new Uint8Array([1]), none), '');
});

Deno.test('the sound test line: three of its five words, however the speech AI spells them', async () => {
   const { soundLineHits, SOUND_LINE_MIN } = await import('./prescreenV2.ts');
   assertEquals(soundLineHits('Hello, one, two, three, I am ready.'), 5);
   assertEquals(soundLineHits('Hello 123 I am ready'), 5);
   assertEquals(soundLineHits('halo 1 2 tree'), 4);
   assertEquals(soundLineHits('the weather today in Manila will be sunny') < SOUND_LINE_MIN, true);
   assertEquals(soundLineHits(''), 0);
});

Deno.test('gibberish is told from speech without any AI (what the speech AI wrote on real clips, 2026-12-20)', async () => {
   assertEquals(readsAsSpeech('Cain reaganas, meigis asers o, sersers dot o no.'), false);
   assertEquals(readsAsSpeech('Mae hen wlad fy nhadau yn annwyl i mi'), false);
   for (const clear of [
      'My name is Maribeth Tubanman and I have small business.',
      'My name is Eliria D. Borja, a surfing instructor. I\'m 34.',
      'Hi, my name is Liza Nibaylon, owning a silogad and earning of 20,000 per month.',
      '15, 30. 16,000.',
      'Ako si Ana, 28 taong gulang, nagtatrabaho bilang nail tech sa Angono.',
      'Nama saya Budi, umur 30 tahun, saya bekerja sebagai sopir.'
   ])
      assertEquals(readsAsSpeech(clear), true, clear);
   // The text AI is down and is not even asked: gibberish is still sent back.
   const d = deps('Cain reaganas, meigis asers o, sersers dot o no.', null);
   assertEquals([(await hearSound(d, 't/intro-1.wav', 7))?.verdict, d.asked], ['hard', 0]);
});

Deno.test('Gemini listens: one text is asked for, and a list of words or a wrapped answer is read too', async () => {
   assertEquals(wordsOfAnswer('{"words":" Ako si Ana "}'), 'Ako si Ana');
   assertEquals(wordsOfAnswer('{"words":["Ako","si","Ana"]}'), 'Ako si Ana');
   assertEquals(wordsOfAnswer('[{"words":"Ako si Ana"}]'), 'Ako si Ana');
   assertEquals(wordsOfAnswer('{"words":""}'), '');
   assertEquals(wordsOfAnswer('{"text":"Ako"}'), null);
   let sent = '';
   const call = ((_url: unknown, init: RequestInit) => {
      sent = String(init.body);
      const body = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"words":"Ako si Ana"}' }] } }] };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
   }) as unknown as typeof fetch;
   assertEquals(await geminiHears('k', new Uint8Array([1]), call), 'Ako si Ana');
   assertEquals(JSON.parse(sent).generationConfig.responseSchema.required, ['words']);
});

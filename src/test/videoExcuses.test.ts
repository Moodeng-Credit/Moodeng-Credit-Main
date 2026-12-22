// The rule "we need the video" (docs/VIDEO_RULE.md): every reason has an answer, and an honest answer is never taken
// for an excuse.
import { describe, expect, it } from 'vitest';

import { EXCUSE_COPY, EXCUSE_LIST, excuseAnswer, excuseOf, EXCUSES } from '@/lib/videoExcuses';

describe('video excuses', () => {
   it.each([
      ['I cannot film at work, my phone camera is broken.', 'camera'],
      ['my camera isn’t working', 'camera'],
      ['sira po ang camera ko', 'camera'],
      ['Phones are not allowed at our office', 'not_allowed'],
      ['bawal po ang cellphone sa work', 'not_allowed'],
      ['nahihiya po ako', 'shy'],
      ["I'm shy", 'shy'],
      ['I already sent a video', 'sent'],
      ['mamaya na lang po', 'later'],
      ['No signal', 'later'],
      ['busy pa po ako', 'later'],
      ['wala po ako sa trabaho', 'away'],
      ["I can't record right now", 'away'],
      ['ayoko mag video', 'away'],
      ['hindi po ako maka-video', 'away']
   ])('%s → %s', (text, id) => expect(excuseOf(text)).toBe(id));

   // The first ones have the shape of the real typed answers (reworded, no names); the rest are the traps.
   it.each([
      '16 and 30 per cut off',
      'Anytime',
      'They pay me with cash after 2 hour sessions.',
      'Working as a chef and my payday is every 15 and 30 of the month.',
      'I don’t have a monthly payment, I just pay for my sari-sari store',
      'nakukuha ko araw-araw sa benta, mga 900 to 2000',
      'I repair broken phones and people pay me per phone',
      'Nag-aayos ako ng sirang cellphone sa palengke',
      'I edit videos for a client, he pays me every Friday',
      'I am a videographer, I film weddings on weekends',
      'Maraming tao sa palengke kaya malaki ang benta ko',
      'Not always the same, sometimes 500 a day',
      'My boss pays me later in the month, on the 30th',
      'I work in a call center, day off is Sunday',
      'Hindi pare-pareho, minsan 300 minsan 700',
      'I can’t save much, about 1000 is left'
   ])('an honest answer goes through: %s', (text) => expect(excuseOf(text)).toBeNull());

   it('every reason offered has words in both languages, and no words we never use with borrowers', () => {
      const said: string[] = Object.values(EXCUSE_COPY).flatMap((t) => [t.en, t.fil]);
      for (const kind of ['show', 'talk'] as const)
         for (const id of EXCUSE_LIST[kind])
            for (const lang of ['en', 'fil'] as const)
               said.push(EXCUSES[id].label[lang], excuseAnswer(id, kind, lang), excuseAnswer(id, kind, lang, true));
      for (const s of said) {
         expect(s.length).toBeGreaterThan(5);
         expect(s).not.toMatch(/\b(lying|lie|liar|fake|fraud|skip|wallet|score|tier|rejected|excuse|gambl\w*)\b/i);
      }
   });
   it('"camera broken" is answered with the video that came through, when one did', () => {
      expect(excuseAnswer('camera', 'show', 'en', true)).toMatch(/worked for your last video/);
      expect(excuseAnswer('camera', 'show', 'en', false)).not.toMatch(/last video/);
      expect(excuseAnswer('shy', 'show', 'en')).toMatch(/face doesn’t need/);
      expect(excuseAnswer('shy', 'talk', 'en')).not.toMatch(/face doesn’t need/);
   });
});

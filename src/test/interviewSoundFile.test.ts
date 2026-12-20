import { describe, expect, it } from 'vitest';

import { linesOf } from '@/app/screen/intake/interviewCards/look';
import { CARD_STRINGS } from '@/app/screen/intake/interviewCards/strings';
import type { Ask } from '@/lib/intake/interview';
import { interviewSoundPath } from '@/lib/intake/interviewApi';

const S = (k: 'vUnheard' | 'vUnclear' | 'vUnheardType' | 'vTypeToo', lang: 'en' | 'fil') => CARD_STRINGS[k][lang];

describe('interview: the sound file kept with a recorded answer', () => {
   it('sits next to the clip, same name, ending .wav (the server looks for exactly this)', () => {
      expect(interviewSoundPath('tok/interview-v_work-abc.mp4')).toBe('tok/interview-v_work-abc.wav');
      expect(interviewSoundPath('tok/interview-v_work-abc.webm')).toBe('tok/interview-v_work-abc.wav');
      expect(interviewSoundPath('tok/interview-v_work-abc.mov')).toBe('tok/interview-v_work-abc.wav');
   });

   it('says "not clearly" only for a voice whose words could not be made out', () => {
      const q = { kind: 'video', video: 'v_work', level: 1 } as unknown as Ask;
      expect(linesOf(q, 'Q', 'en', 'again')[0].text).toBe(S('vUnheard', 'en'));
      expect(linesOf(q, 'Q', 'en', 'again', 'unclear')[0].text).toBe(S('vUnclear', 'en'));
      expect(linesOf(q, 'Q', 'fil', 'again', 'unclear')[0].text).toBe(S('vUnclear', 'fil'));
      // Typing after two tries we could not hear: the same line as before.
      expect(linesOf(q, 'Q', 'en', 'type', 'unclear')[0].text).toBe(S('vUnheardType', 'en'));
      // Typing because our video AI did not read the second one: nobody says they were not heard.
      expect(linesOf(q, 'Q', 'en', 'type', 'unread')[0].text).toBe(S('vTypeToo', 'en'));
      expect(linesOf(q, 'Q', 'en', 'again', 'unread')[0].text).toBe(S('vUnheard', 'en'));
   });
});

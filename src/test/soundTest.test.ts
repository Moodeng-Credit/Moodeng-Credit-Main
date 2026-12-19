import { describe, expect, it } from 'vitest';

import { hearCheckView } from '@/app/admin/secondListen';
import { unclearText, unheardText } from '@/lib/prescreenV2';
import { afterSoundTry, MAX_SOUND_TRIES, SOUND_COPY } from '@/lib/soundTest';

describe('the sound test before the first video', () => {
   it('passes, asks again, and never becomes a wall', () => {
      expect(afterSoundTry('ok', 1)).toBe('pass');
      expect(afterSoundTry('none', 1)).toBe('again');
      expect(afterSoundTry('hard', MAX_SOUND_TRIES - 1)).toBe('again');
      expect(afterSoundTry('hard', MAX_SOUND_TRIES)).toBe('go_on');
      // Our side can't say: they go on at once.
      expect(afterSoundTry('skip', 1)).toBe('go_on');
   });
   it('has every line in all three languages', () => {
      for (const lines of Object.values(SOUND_COPY))
         for (const l of ['en', 'fil', 'id'] as const) expect(lines[l].length).toBeGreaterThan(3);
   });
});

describe('"I can hear you, but not clearly"', () => {
   it('is its own line on the first try; the second time the old lines stand', () => {
      expect(unheardText(1, 'en', true)).toBe(unclearText('en'));
      expect(unheardText(1, 'en', true)).not.toBe(unheardText(1, 'en'));
      expect(unheardText(1, 'fil', true)).toContain('hindi malinaw');
      expect(unheardText(2, 'en', true)).toBe(unheardText(2, 'en'));
   });
});

describe('the sound check under a video, for the team', () => {
   const checks = {
      'tok/intro-a.wav': { verdict: 'none' as const, words: '' },
      'tok/intro-b.wav': { verdict: 'hard' as const, words: 'mae hen wlad' },
      'tok/soundtest-c.wav': { verdict: 'hard' as const, words: 'x' }
   };
   it('says nothing when all is clear or nothing was checked', () => {
      expect(hearCheckView(null, 'intro', 'tok/intro-a.wav')).toBeNull();
      expect(hearCheckView({ 'tok/intro-a.wav': { verdict: 'ok' } }, 'intro', 'tok/intro-a.wav')).toBeNull();
   });
   it('names the problem on the kept recording and counts the takes before it', () => {
      const v = hearCheckView(checks, 'intro', 'tok/intro-b.wav');
      expect(v?.line).toContain('a voice, but words nobody could use');
      expect(v?.line).toContain('1 earlier recording failed the sound check (no words)');
      expect(v?.words).toBe('mae hen wlad');
      // Another question's files, and the sound test, are not this question's takes.
      expect(hearCheckView(checks, 'job_video', null)).toBeNull();
   });
});

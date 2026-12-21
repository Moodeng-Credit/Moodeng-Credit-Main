import { describe, expect, it } from 'vitest';

import { screenFaceMedia } from '../../supabase/functions/_shared/screenFaces';

import { INTRO_SELFIE_FILE, introSelfieDue } from '@/lib/prescreenV2';

const intro = { id: 'intro' };
const typed = { q: 'intro', video: null, audio: null, seconds: 0, text: 'Hello, I am a farmer and I am 30 years old.' };

describe('selfie after a typed intro (page)', () => {
   it('asks for the selfie only when the intro was typed', () => {
      expect(introSelfieDue(intro, typed)).toBe(true);
      expect(introSelfieDue({ id: 'intro', kind: 'video' }, typed)).toBe(true);
   });

   it('never asks someone who recorded the intro', () => {
      expect(introSelfieDue(intro, { video: 'tok/intro-1.mp4', audio: 'tok/intro-1.wav' })).toBe(false);
      expect(introSelfieDue(intro, { video: null, audio: 'tok/intro-1.wav' })).toBe(false);
      expect(introSelfieDue(intro, { video: 'tok/intro-1.mp4', audio: null, text: '' })).toBe(false);
   });

   it('does not ask before there is an answer, or for an empty one', () => {
      expect(introSelfieDue(intro, undefined)).toBe(false);
      expect(introSelfieDue(intro, { text: '   ' })).toBe(false);
      expect(introSelfieDue(undefined, typed)).toBe(false);
   });

   it('asks once: not again after the selfie or after "I can’t take a selfie"', () => {
      expect(introSelfieDue(intro, { ...typed, photo: `tok/${INTRO_SELFIE_FILE}-1.jpg` })).toBe(false);
      expect(introSelfieDue(intro, { ...typed, skip: true })).toBe(false);
   });

   it('leaves every other question alone, typed or not', () => {
      expect(introSelfieDue({ id: 'job_video' }, typed)).toBe(false);
      expect(introSelfieDue({ id: 'purpose', kind: 'text' }, typed)).toBe(false);
      expect(introSelfieDue({ id: 'intro', kind: 'text' }, typed)).toBe(false);
      expect(introSelfieDue({ id: 'job_photo1', kind: 'photo' }, typed)).toBe(false);
   });

   it('survives a reload: the saved answers alone say the step is due', () => {
      const saved = JSON.parse(JSON.stringify({ uploaded: [typed] })) as { uploaded: (typeof typed)[] };
      expect(
         introSelfieDue(
            intro,
            saved.uploaded.find((a) => a.q === 'intro')
         )
      ).toBe(true);
   });
});

// What pre_screening_start hands back on a reopen (another phone, a cleared page): the saved draft
// answers with empty fields stripped (pre_screening_save keeps text, photo, skip, skip_reason…).
describe('selfie after a typed intro (answers saved on the server, picked up again)', () => {
   const text = 'Hello, I am a farmer and I am 30 years old.';

   it('typed intro saved before the selfie: the selfie step is due again', () => {
      expect(introSelfieDue(intro, { text })).toBe(true);
      // The page fills the blanks in before it looks.
      expect(introSelfieDue(intro, { text, video: null, audio: null })).toBe(true);
   });

   it('typed intro saved with its selfie: not asked again', () => {
      expect(introSelfieDue(intro, { text, photo: `tok/${INTRO_SELFIE_FILE}-1.jpg` })).toBe(false);
   });

   it('typed intro saved with "I can’t take a selfie": not asked again on the new phone', () => {
      expect(introSelfieDue(intro, { text, skip: true })).toBe(false);
   });

   it('recorded intro saved: never asked', () => {
      expect(introSelfieDue(intro, { video: 'tok/intro-1.mp4', audio: 'tok/intro-1.wav' })).toBe(false);
   });
});

describe('faces for the call hosts (admin)', () => {
   it('puts the selfie first, labelled Selfie, ahead of the job photos', () => {
      const media = screenFaceMedia([
         { q: 'job', text: 'farmer' },
         { q: 'job_photo1', photo: 'tok/job_photo1-a.jpg' },
         { q: 'intro', text: 'Hello', photo: 'tok/intro-selfie-b.jpg' }
      ]);
      expect(media.clip).toBeNull();
      expect(media.photos).toEqual([
         { label: 'Selfie', path: 'tok/intro-selfie-b.jpg' },
         { label: 'Job photo', path: 'tok/job_photo1-a.jpg' }
      ]);
   });

   it('a recorded intro is unchanged: the clip, then the job photos', () => {
      const media = screenFaceMedia([
         { q: 'intro', video: 'tok/intro-a.mp4', audio: 'tok/intro-a.wav', seconds: 12 },
         { q: 'job_photo1', photo: 'tok/job_photo1-a.jpg' },
         { q: 'other', photo: 'tok/other.jpg' },
         { q: 'job_photo2', skip: true }
      ]);
      expect(media).toEqual({
         clip: 'tok/intro-a.mp4',
         photos: [
            { label: 'Job photo', path: 'tok/job_photo1-a.jpg' },
            { label: 'Photo', path: 'tok/other.jpg' }
         ]
      });
   });

   it('keeps the selfie even when there are already 6 photos', () => {
      const jobs = Array.from({ length: 8 }, (_, i) => ({ q: `job_photo${i + 1}`, photo: `tok/job_photo${i + 1}.jpg` }));
      const media = screenFaceMedia([...jobs, { q: 'intro', text: 'Hello', photo: 'tok/intro-selfie-b.jpg' }]);
      expect(media.photos).toHaveLength(7);
      expect(media.photos[0]).toEqual({ label: 'Selfie', path: 'tok/intro-selfie-b.jpg' });
   });

   it('copes with answers that are missing or not a list', () => {
      expect(screenFaceMedia(null)).toEqual({ clip: null, photos: [] });
      expect(screenFaceMedia({})).toEqual({ clip: null, photos: [] });
      expect(screenFaceMedia([null, 'x', { q: 'intro' }])).toEqual({ clip: null, photos: [] });
   });
});

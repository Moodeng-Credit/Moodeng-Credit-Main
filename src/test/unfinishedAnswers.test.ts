import { describe, expect, it } from 'vitest';

import { answersToShow, unsentWords } from '@/app/admin/unfinishedAnswers';

type A = { q: string; text?: string | null; photo?: string | null; doc?: string | null; video: string | null; audio: string | null; seconds: number };

const saved = {
   intro: { q: 'intro', video: 't/intro.mp4', audio: 't/intro.wav', seconds: 24 },
   job: { q: 'job', text: 'Call center agent', seconds: 0 },
   job_photo1: { q: 'job_photo1', photo: 't/desk.jpg', seconds: 0 },
   coe: { q: 'coe', doc: 't/coe.jpg', seconds: 0 }
};

describe('answers of someone who has not pressed Send', () => {
   it('shows what is saved so far', () => {
      const shown = answersToShow<A>({ status: 'open', answers: [], draft_answers: saved });
      expect(shown.map((a) => a.q)).toEqual(['intro', 'job', 'job_photo1', 'coe']);
      expect(shown[1]).toMatchObject({ text: 'Call center agent', video: null, audio: null });
      expect(shown[2].photo).toBe('t/desk.jpg');
      expect(shown[3].doc).toBe('t/coe.jpg');
   });

   it('after Send only the sent answers count', () => {
      const sent: A[] = [{ q: 'job', text: 'Nurse', video: null, audio: null, seconds: 0 }];
      expect(answersToShow<A>({ status: 'graded', answers: sent, draft_answers: saved })).toEqual(sent);
      expect(answersToShow<A>({ status: 'sent', answers: [], draft_answers: saved })).toEqual([]);
   });

   it('nothing saved, or something odd in the column, is an empty list', () => {
      expect(answersToShow<A>({ status: 'open', answers: null, draft_answers: null })).toEqual([]);
      expect(answersToShow<A>({ status: 'open', answers: [], draft_answers: { intro: null } })).toEqual([]);
      expect(answersToShow<A>({ status: 'open', answers: [], draft_answers: [] as never })).toEqual([]);
   });

   it('the words of an unsent video come from the sound check, only before Send', () => {
      const hear_checks = { 't/intro.wav': { verdict: 'ok' as const, words: ' Hello, I am a call center agent. ' } };
      expect(unsentWords({ status: 'open', answers: [], hear_checks }, 't/intro.wav')).toBe('Hello, I am a call center agent.');
      expect(unsentWords({ status: 'open', answers: [], hear_checks }, 't/other.wav')).toBeNull();
      expect(unsentWords({ status: 'graded', answers: [], hear_checks }, 't/intro.wav')).toBeNull();
      expect(unsentWords({ status: 'open', answers: [], hear_checks }, null)).toBeNull();
   });
});

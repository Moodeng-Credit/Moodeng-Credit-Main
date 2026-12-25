import { describe, expect, it } from 'vitest';

import {
   ANSWERS_KEPT_MS,
   answersRanOut,
   nextResumeMark,
   RESUME_MARK_TTL_MS,
   usableResumeMark,
   writeResumeMark
} from '@/app/screen/resumeMark';

const now = Date.parse('2026-12-25T04:00:00Z');
const mark = { userId: 'borrower-a', token: 'tok-1', name: 'Ana Reyes', at: now - 3_600_000, pastVideos: true, pastIncome: false };

describe('interview resume mark (a reload goes back to where they were)', () => {
   it('is used for the same interview within 19 hours', () => {
      expect(usableResumeMark(mark, 'tok-1', 'borrower-a', now)).toEqual(mark);
      expect(usableResumeMark({ ...mark, at: now - RESUME_MARK_TTL_MS + 1 }, 'tok-1', 'borrower-a', now)).not.toBeNull();
   });

   it('is not used for another interview, an old one, a missing name or junk', () => {
      expect(usableResumeMark(mark, 'tok-2', 'borrower-a', now)).toBeNull();
      expect(usableResumeMark(mark, null, 'borrower-a', now)).toBeNull();
      expect(usableResumeMark({ ...mark, at: now - RESUME_MARK_TTL_MS }, 'tok-1', 'borrower-a', now)).toBeNull();
      expect(usableResumeMark({ ...mark, at: now + 60_000 }, 'tok-1', 'borrower-a', now)).toBeNull();
      expect(usableResumeMark({ ...mark, name: ' A ' }, 'tok-1', 'borrower-a', now)).toBeNull();
      expect(usableResumeMark({ token: 'tok-1' }, 'tok-1', 'borrower-a', now)).toBeNull();
      expect(usableResumeMark('nonsense', 'tok-1', 'borrower-a', now)).toBeNull();
      expect(usableResumeMark(null, 'tok-1', 'borrower-a', now)).toBeNull();
   });

   it('is never used by another account on the same phone', () => {
      expect(usableResumeMark(mark, 'tok-1', 'borrower-b', now)).toBeNull();
      expect(usableResumeMark(mark, 'tok-1', null, now)).toBeNull();
      expect(nextResumeMark(mark, 'tok-1', 'borrower-b', 'Ben Madeup', now)).toEqual({
         userId: 'borrower-b',
         token: 'tok-1',
         name: 'Ben Madeup',
         at: now,
         pastVideos: false,
         pastIncome: false
      });
   });

   it('only "past the videos" when the note says so', () => {
      expect(usableResumeMark({ ...mark, pastVideos: 'yes' }, 'tok-1', 'borrower-a', now)?.pastVideos).toBe(false);
   });

   it('keeps the first start time and "past the videos" for the same interview', () => {
      expect(nextResumeMark(mark, 'tok-1', 'borrower-a', 'Ana Reyes', now)).toEqual(mark);
      expect(nextResumeMark(mark, 'tok-1', 'borrower-a', '  ', now).name).toBe('Ana Reyes');
   });

   it('starts fresh for a new interview', () => {
      expect(nextResumeMark(mark, 'tok-2', 'borrower-a', ' Ana Reyes ', now)).toEqual({
         userId: 'borrower-a',
         token: 'tok-2',
         name: 'Ana Reyes',
         at: now,
         pastVideos: false,
         pastIncome: false
      });
      expect(nextResumeMark(null, 'tok-3', 'borrower-a', 'Ben Madeup', now)).toEqual({
         userId: 'borrower-a',
         token: 'tok-3',
         name: 'Ben Madeup',
         at: now,
         pastVideos: false,
         pastIncome: false
      });
   });

   it('keeps "the income part is done" for the same interview only', () => {
      const done = { ...mark, pastIncome: true };
      expect(usableResumeMark(done, 'tok-1', 'borrower-a', now)?.pastIncome).toBe(true);
      expect(nextResumeMark(done, 'tok-1', 'borrower-a', 'Ana Reyes', now).pastIncome).toBe(true);
      expect(nextResumeMark(done, 'tok-2', 'borrower-a', 'Ana Reyes', now).pastIncome).toBe(false);
   });

   it('knows when the answers are gone (20 hours), only for this account and interview', () => {
      writeResumeMark({ ...mark, at: now - ANSWERS_KEPT_MS });
      expect(answersRanOut('tok-1', 'borrower-a', now)).toBe(true);
      expect(answersRanOut('tok-1', 'borrower-a', now - 1)).toBe(false);
      expect(answersRanOut('tok-1', 'borrower-b', now)).toBe(false);
      expect(answersRanOut('tok-2', 'borrower-a', now)).toBe(false);
      writeResumeMark(null);
      expect(answersRanOut('tok-1', 'borrower-a', now)).toBe(false);
   });
});

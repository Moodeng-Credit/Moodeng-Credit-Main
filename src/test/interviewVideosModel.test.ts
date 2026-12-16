import { describe, expect, it } from 'vitest';

import { clipState, interviewVideosLine, parseInterviewVideos } from '@/app/admin/interviewVideosModel';

// Everyone and every answer here is made up.
const row = (seq: number, qid: string, level: number, extra: Record<string, unknown> = {}) => ({
   ps: 'p1',
   unfinished: false,
   seq,
   qid,
   level,
   path: `folder/${seq}.mp4`,
   typed: null,
   read: null,
   ...extra
});
const read = (answers: boolean, transcript: string, english: string, auth: Record<string, unknown> = {}) => ({
   answers,
   transcript,
   english,
   auth
});

describe('pre-screening videos on the person page', () => {
   it('shows the words of the question they were asked, first and second time', () => {
      const { clips } = parseInterviewVideos([
         row(0, 'intro', 1),
         row(2, 'video:v_work', 1),
         row(3, 'video:v_work', 2),
         row(4, 'follow:pay_pattern', 1)
      ]);
      expect(clips.map((c) => c.question)).toEqual([
         'Introduce yourself in English.',
         'Tell us about a normal work day: what you do and who pays you.',
         'In your own words: what is your work, and who gives you your pay?',
         'A follow-up question'
      ]);
   });

   it('tells no words heard from a wrong answer, and leaves a good answer or an unread clip alone', () => {
      const v = parseInterviewVideos([
         row(1, 'video:v_work', 1, { read: read(false, '', 'They did not speak.\nA TV plays loudly.') }),
         row(2, 'video:v_work', 2, { read: read(false, 'Hello po', 'They only say hello.') }),
         row(3, 'video:v_pay', 1, { read: read(true, 'Araw-araw', 'They are paid every day.\nSpeaks softly.') }),
         row(4, 'video:v_show', 1)
      ]);
      expect(v.clips.map(clipState)).toEqual(['silent', 'no_answer', null, null]);
      expect(v.clips[2].read).toMatchObject({ said: 'They are paid every day.', note: 'Speaks softly.' });
      expect(interviewVideosLine(v)).toBe(
         '4 videos from their pre-screening, 1 where we heard no words and 1 that does not answer the question.'
      );
   });

   it('a typed answer is shown but is not counted as a video', () => {
      const v = parseInterviewVideos([row(1, 'video:v_pay', 1), row(2, 'video:v_pay', 2, { path: null, typed: ' 500 a day ' })]);
      expect(v.clips[1]).toMatchObject({ typed: '500 a day', path: null });
      expect(interviewVideosLine(v)).toBe('1 video from their pre-screening.');
   });

   it('says unfinished from the newest pre-screening only', () => {
      expect(parseInterviewVideos([row(1, 'video:v_pay', 1, { unfinished: true })]).unfinished).toBe(true);
      expect(
         parseInterviewVideos([row(1, 'video:v_pay', 1, { unfinished: true }), row(1, 'video:v_pay', 1, { ps: 'p2' })]).unfinished
      ).toBe(false);
   });

   it('anything unexpected is an empty list, never an error', () => {
      for (const raw of [null, undefined, {}, 'x', [null, 5, {}, { qid: '' }]]) expect(parseInterviewVideos(raw).clips).toEqual([]);
      expect(parseInterviewVideos([row(1, 'video:v_pay', 1, { read: { answers: 'yes' } })]).clips[0].read).toBeNull();
   });
});

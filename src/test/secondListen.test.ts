import { describe, expect, it } from 'vitest';

import { type SecondListenAnswer, secondListenView } from '@/app/admin/secondListen';

// Everyone here is made up.
const answer = (over: Partial<SecondListenAnswer> = {}): SecondListenAnswer => ({
   q: 'intro',
   audio: 'tok/a.wav',
   heard: 'I sell shoes',
   result: 'different',
   why: ['words'],
   pay: { first: [], second: [], typed: [] },
   typed_fits: null,
   ...over
});
const view = (over: Partial<SecondListenAnswer> = {}, audio = 'tok/a.wav') => secondListenView({ answers: [answer(over)] }, 'intro', audio);

describe('second AI line for the team', () => {
   it('says nothing when it was not checked, or the recording is another one', () => {
      expect(secondListenView(null, 'intro', 'tok/a.wav')).toBeNull();
      expect(secondListenView({ answers: null }, 'intro', 'tok/a.wav')).toBeNull();
      expect(view({}, 'tok/new.wav')).toBeNull();
   });
   it('is quiet when both heard the same or it can’t say', () => {
      expect(view({ result: 'same', why: [] })).toMatchObject({ differs: false, line: 'A second AI heard the same.' });
      expect(view({ result: 'cant_say', why: [] })?.differs).toBe(false);
   });
   it('shows both amounts and which one fits what they typed', () => {
      const v = view({ why: ['pay'], pay: { first: [9000], second: [19000], typed: [9000] }, typed_fits: 'first' });
      expect(v).toEqual({
         differs: true,
         line: 'Two AIs heard different pay: 9,000, or 19,000. What they typed fits the first AI better. Listen before you trust it.',
         heard: 'I sell shoes'
      });
      expect(view({ why: ['pay'], pay: { first: [9000], second: [], typed: [] } })?.line).toContain('9,000, or no amount');
   });
   it('says when it heard no words', () => {
      expect(view({ heard: null })?.line).toBe('A second AI heard no words here. Listen before you trust it.');
   });
});

import { describe, expect, it } from 'vitest';

import {
   BETWEEN_MS,
   PAUSE_HARD_MS,
   PAUSE_SOFT_MS,
   plainOf,
   REACT_MS,
   revealed,
   segmentsOf,
   startTurn,
   tapTurn,
   tickTurn,
   TYPE_MS,
   typedCount,
   typeDuration,
   typeSchedule
} from '@/lib/intake/typewriter';

describe('the dialogue box typewriter (designer handoff)', () => {
   it('36 characters a second, +90 ms after , ; : and +240 ms after . ? ! …', () => {
      expect(TYPE_MS).toBe(28);
      expect(Math.round(1000 / TYPE_MS)).toBe(36);
      expect(typeSchedule('abc')).toEqual([0, 28, 56]);
      expect(typeSchedule('a, b')).toEqual([0, 28, 28 + 28 + PAUSE_SOFT_MS, 28 + 28 + PAUSE_SOFT_MS + 28]);
      expect(typeSchedule('a? b')[2]).toBe(28 + 28 + PAUSE_HARD_MS);
      expect(typeSchedule('a… b')[2]).toBe(28 + 28 + PAUSE_HARD_MS);
      expect(typeDuration('abc')).toBe(84);
      expect(typeDuration('')).toBe(0);
      expect([BETWEEN_MS, REACT_MS]).toEqual([900, 700]);
   });
   it('how much is showing at a moment; an emoji or ₱ is one character', () => {
      const s = typeSchedule('₱11,800 a month?');
      expect(s).toHaveLength(16);
      expect(typedCount(s, -1)).toBe(0);
      expect(typedCount(s, 0)).toBe(1);
      expect(typedCount(s, 1e9)).toBe(16);
      expect(typeSchedule('👍ok')).toHaveLength(3);
   });
   it('peso amounts and **x** are typed in bold; the hidden rest is laid out so words never jump rows', () => {
      expect(segmentsOf('I see about **₱11,800** a month.')).toEqual([
         { text: 'I see about ', bold: false },
         { text: '₱11,800', bold: true },
         { text: ' a month.', bold: false }
      ]);
      expect(segmentsOf('You said ₱25,000. Last **30** days.').filter((x) => x.bold).map((x) => x.text)).toEqual(['₱25,000', '30']);
      expect(plainOf('Last **30** days.')).toBe('Last 30 days.');
      const r = revealed(segmentsOf('Hi **₱500** ok'), 5);
      expect(r.map((x) => [x.shown, x.rest])).toEqual([
         ['Hi ', ''],
         ['₱5', '00'],
         ['', ' ok']
      ]);
   });
   it('a turn: types, pauses 900 ms between lines, then is done', () => {
      let t = startTurn([{ text: 'Hi.' }, { text: 'Ok' }], 0);
      expect([t.phase, t.shown]).toEqual(['typing', 0]);
      t = tickTurn(t, 30);
      expect(t.shown).toBe(2);
      t = tickTurn(t, typeDuration('Hi.'));
      expect(t.phase).toBe('pause');
      t = tickTurn(t, typeDuration('Hi.') + BETWEEN_MS - 1);
      expect(t.phase).toBe('pause');
      t = tickTurn(t, typeDuration('Hi.') + BETWEEN_MS);
      expect([t.i, t.phase, t.shown]).toEqual([1, 'typing', 0]);
      t = tickTurn(t, typeDuration('Hi.') + BETWEEN_MS + 1000);
      expect(t.phase).toBe('done');
   });
   it('a tap finishes the line at once; a second tap skips the pause; taps after the end do nothing', () => {
      let t = startTurn([{ text: 'A long first line.' }, { text: 'Second.' }], 0);
      t = tapTurn(t, 10);
      expect([t.phase, t.shown, t.i]).toEqual(['pause', 18, 0]);
      t = tapTurn(t, 20);
      expect([t.phase, t.i, t.shown]).toEqual(['typing', 1, 0]);
      t = tapTurn(t, 30);
      expect([t.phase, t.shown]).toEqual(['done', 7]);
      expect(tapTurn(t, 40)).toBe(t);
   });
   it('reduced motion: the whole turn at once, done from the first frame', () => {
      const t = startTurn([{ text: 'Hmm, let me ask that a simpler way…', think: true }, { text: 'How much?' }], 0, true);
      expect(t.phase).toBe('done');
      expect(t.lines).toHaveLength(1);
      expect(t.lines[0].text).toBe('Hmm, let me ask that a simpler way… How much?');
      expect(t.shown).toBe(Array.from(t.lines[0].text).length);
      // A line shown "now" (the question kept on screen while recording) is not typed either.
      expect(startTurn([{ text: 'Tell me.', now: true }], 0).phase).toBe('done');
   });
});

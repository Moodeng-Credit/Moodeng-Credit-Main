// Loans over $20: which days are missing, and the words for them. Made-up dates only.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { missingDaysLine, type Paper, paperFixLine, parseMyPapers } from '@/lib/papersStep';
import { daysToSend, missingDays, parseHistoryWindow, seenOnBar, TWO_MONTHS_LABEL, twoMonthsFrom } from '@/lib/twoMonths';

const win = (from: string, to: string, ...seen: Array<[string, string]>) => ({
   from,
   to,
   seen: seen.map(([a, b]) => ({ from: a, to: b }))
});
const paper = (more: Partial<Paper> = {}): Paper => ({
   id: 'papers_history',
   label: TWO_MONTHS_LABEL,
   hint: 'From 23 Oct to today, or the last two months’ full statements',
   state: 'not_enough',
   code: 'short_history',
   days: 31,
   doc: null,
   from: '2026-10-23',
   ...more
});

beforeAll(() => {
   vi.useFakeTimers({ now: new Date('2026-12-23T06:00:00Z'), toFake: ['Date'] });
});
afterAll(() => {
   vi.useRealTimers();
});

describe('two months: the days still missing', () => {
   it('one month sent: the month before it', () => {
      const w = win('2026-10-23', '2026-12-23', ['2026-11-23', '2026-12-23']);
      expect(missingDays(w)).toEqual([{ from: '2026-10-23', to: '2026-11-22' }]);
      expect(paperFixLine(paper({ window: w }), 'en')).toBe('Now add 23 Oct to 22 Nov.');
      expect(paperFixLine(paper({ window: w }), 'fil')).toBe('I-add ngayon ang 23 Oct hanggang 22 Nov.');
   });
   it('the older month sent: up to today', () => {
      const w = win('2026-10-23', '2026-12-23', ['2026-10-20', '2026-11-22']);
      expect(paperFixLine(paper({ window: w }), 'en')).toBe('Now add 23 Nov to today.');
   });
   it('last month’s statement: the statement before it, from the 1st', () => {
      const w = win('2026-09-30', '2026-11-30', ['2026-11-01', '2026-11-30']);
      expect(missingDaysLine(paper({ state: 'missing', window: w }), 'en')).toBe('Now add 1 Oct to 31 Oct.');
   });
   it('two holes are both named, a quiet weekend is not', () => {
      const w = win('2026-10-23', '2026-12-23', ['2026-11-01', '2026-11-10'], ['2026-11-13', '2026-11-20'], ['2026-12-14', '2026-12-23']);
      expect(paperFixLine(paper({ window: w }), 'en')).toBe('Now add 23 Oct to 31 Oct and 21 Nov to 13 Dec.');
   });
   it('signed a betting limit: from the same app', () => {
      const w = win('2026-10-23', '2026-12-23', ['2026-11-23', '2026-12-23']);
      const line = paperFixLine(paper({ hint: 'From the same GCash as last time, from 23 Oct to today', window: w }), 'en');
      expect(line).toBe('Now add 23 Oct to 22 Nov, from the same GCash.');
   });
   it('no window, or one month asked: as before', () => {
      expect(paperFixLine(paper(), 'en')).toBe('We see 31 days so far. Send it from 23 Oct to today.');
      expect(paperFixLine(paper({ days: null }), 'en')).toBe('The dates we need aren’t on this. Send it from 23 Oct to today.');
      const one = { label: 'One month of GCash or bank history', window: win('2026-10-23', '2026-12-23', ['2026-11-23', '2026-12-23']) };
      expect(missingDaysLine(paper(one), 'en')).toBeNull();
   });
   it('nothing seen: all of it is asked', () => {
      expect(twoMonthsFrom(new Date('2026-12-23T06:00:00Z'))).toBe('2026-10-23');
      // Already the 24th in Manila.
      expect(twoMonthsFrom(new Date('2026-12-23T17:00:00Z'))).toBe('2026-10-24');
      expect(daysToSend({}, new Date('2026-12-23T06:00:00Z'))).toEqual({
         ranges: [{ from: '2026-10-23', to: '2026-12-23' }],
         today: '2026-12-23',
         rest: false
      });
   });
   it('the bar: half full, never past its ends', () => {
      const [s] = seenOnBar(win('2026-10-23', '2026-12-23', ['2026-11-23', '2027-01-05']));
      expect(s.left).toBe(50);
      expect(s.left + s.width).toBe(100);
   });
});

describe('two months: what the server says', () => {
   const answer = (more: object, top: object = {}) => parseMyPapers({ on: true, park: true, papers: [{ ...paper(), ...more }], ...top });
   it('the window and the line it starts at are read; odd values are left out', () => {
      const good = answer(
         { window: win('2026-10-23', '2026-12-23', ['2026-11-23', '2026-12-23']) },
         { two_months: { over: 20, have: false } }
      );
      expect(good).toMatchObject({ twoMonths: { over: 20, have: false }, papers: [{ window: { from: '2026-10-23' } }] });
      expect(answer({ window: { from: 'x' } }, { two_months: { over: 'x' } })).not.toHaveProperty('twoMonths');
      const bad = [
         null,
         {},
         { from: '2026-10-23', to: '2026-12-23', seen: [] },
         { from: '2026-10-23', to: '2026-12-23', seen: [{ from: 'a', to: 'b' }] }
      ];
      for (const raw of bad) expect(parseHistoryWindow(raw)).toBeNull();
   });
   it('a paper that is done has no window', () => {
      const done = answer({ state: 'done', window: win('2026-10-23', '2026-12-23', ['2026-10-23', '2026-12-23']) });
      expect(done && done.on && done.papers[0]).not.toHaveProperty('window');
   });
});

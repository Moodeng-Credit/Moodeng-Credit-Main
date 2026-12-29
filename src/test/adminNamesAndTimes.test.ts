import { act, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { BentoPhoto } from '@/app/admin/bento/Bento';
import { personName, zoomWords } from '@/app/admin/calls/callWords';
import { isAhead } from '@/app/admin/close/closeModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('who it is, on the Calls page', () => {
   it('shows the Facebook name when all we have is a handle', () => {
      expect(personName({ name: '@anasample · ana@example.com', facebookName: 'Ana Sample' })).toBe('Ana Sample');
      expect(personName({ name: 'moodeng-ab12cd', facebookName: 'Ana Sample' })).toBe('Ana Sample');
   });
   it('keeps their own name, and the handle when there is nothing better', () => {
      expect(personName({ name: 'Ana S. Sample · @anasample', facebookName: 'Annie' })).toBe('Ana S. Sample');
      expect(personName({ name: '@anasample', facebookName: ' ' })).toBe('@anasample');
   });
   it('puts a letter in an empty photo box, never the @', () => {
      const host = document.createElement('div');
      const root = createRoot(host);
      const letter = (name: string) => {
         act(() => root.render(createElement(BentoPhoto, { name })));
         return host.textContent;
      };
      expect(letter('@anasample')).toBe('A');
      expect(letter('ñina')).toBe('Ñ');
      expect(letter('')).toBe('?');
      act(() => root.unmount());
   });
});

describe('what our AI does next', () => {
   const now = Date.parse('2026-12-29T04:00:00Z');
   it('a time that has passed is not "next"', () => {
      expect(isAhead('2026-12-29T01:00:00Z', now)).toBe(false);
      expect(isAhead('2026-12-29T05:00:00Z', now)).toBe(true);
      expect(isAhead('2026-12-29T03:59:30Z', now)).toBe(true);
   });
   it('words instead of a time stay', () => expect(isAhead('tonight', now)).toBe(true));
});

describe('what Zoom saw', () => {
   const callStartsAt = '2026-12-29T04:00:00Z';
   const at = (min: number) => Date.parse(callStartsAt) + min * 60000;
   const said = (attendance: string | null, min: number, outcome: 'attended' | 'no_show' | null = null) =>
      zoomWords({ attendance, callStartsAt, outcome }, at(min));
   const missed = '❌ Zoom: never joined.';
   const waited = '🟡 Zoom: reached the waiting room at 10:58 AM but never got into the call.';

   it('says nothing about "never joined" before the call starts', () => {
      expect(said(missed, -34)).toBeNull();
      expect(said(missed, -1)).toBeNull();
   });
   it('is "not yet" while the call is on, and "never" after an hour', () => {
      expect(said(missed, 0)).toBe('Zoom: not in the call yet.');
      expect(said(missed, 59)).toBe('Zoom: not in the call yet.');
      expect(said(missed, 60)).toBe(missed);
   });
   it('the waiting room is a fact at once; "never got in" only when the call is over', () => {
      expect(said(waited, -2)).toBe('🟡 Zoom: reached the waiting room at 10:58 AM.');
      expect(said(waited, 8)).toBe('🟡 Zoom: reached the waiting room at 10:58 AM, not in the call yet.');
      expect(said(waited, 90)).toBe(waited);
   });
   it('leaves the rest as it is: joined, already decided, no time known', () => {
      expect(said('✅ Zoom: joined 11:00 AM, still in the call.', 5)).toBe('✅ Zoom: joined 11:00 AM, still in the call.');
      expect(said(missed, 10, 'no_show')).toBe(missed);
      expect(said(null, 10)).toBeNull();
      expect(zoomWords({ attendance: missed, callStartsAt: null, outcome: null }, at(0))).toBe(missed);
   });
});

import { act, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { BentoPhoto } from '@/app/admin/bento/Bento';
import { personName } from '@/app/admin/calls/callWords';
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

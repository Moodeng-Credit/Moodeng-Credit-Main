// A face opens the person's page like the name beside it, a link can open that page at one of its parts, and the page
// goes to that part once it is drawn (bento/Bento.tsx, trail/PersonLink.tsx, user/arriveAtPart.ts).
import { act, createElement as h, type ReactNode } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BentoPhoto } from '@/app/admin/bento/Bento';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useArriveAtPart } from '@/app/admin/user/arriveAtPart';
import { Pill } from '@/app/admin/user/pageParts';

const draw = (node: ReactNode) => {
   const host = document.createElement('div');
   host.innerHTML = renderToStaticMarkup(h(MemoryRouter, null, node));
   return host;
};

describe('a face in the admin', () => {
   it('opens their page when we know whose it is, without being read out or tabbed to a second time', () => {
      const face = draw(h(BentoPhoto, { name: 'Ana Test', userId: 'u1', className: 'calls-row-photo' })).querySelector('a');
      expect(face?.getAttribute('href')).toBe('/admin/user/u1');
      expect(face?.className).toBe('bento-photo calls-row-photo');
      expect(face?.getAttribute('aria-hidden')).toBe('true');
      expect(face?.getAttribute('tabindex')).toBe('-1');
      expect(face?.textContent).toBe('A');
   });

   it('stays a plain picture inside a button, where nobody says whose it is', () => {
      const host = draw(h(BentoPhoto, { name: 'Ana Test' }));
      expect(host.querySelector('a')).toBeNull();
      expect(host.querySelector('span.bento-photo')?.textContent).toBe('A');
   });
});

describe('a link to one part of their page', () => {
   it('ends in the part, and the plain link stays as it was', () => {
      expect(
         draw(h(PersonLink, { userId: 'u1', part: 'loans', children: 'Borrowed 2 times' }))
            .querySelector('a')
            ?.getAttribute('href')
      ).toBe('/admin/user/u1#loans');
      const plain = draw(h(PersonLink, { userId: 'u1', children: 'Ana' })).querySelector('a');
      expect(plain?.getAttribute('href')).toBe('/admin/user/u1');
      expect(plain?.hasAttribute('aria-hidden')).toBe(false);
      expect(plain?.hasAttribute('tabindex')).toBe(false);
   });

   it('is plain words when we do not know the person', () => {
      expect(draw(h(PersonLink, { userId: null, part: 'loans', children: 'Ana' })).querySelector('a')).toBeNull();
   });

   it('a state mark on their page jumps to its part only when it is given one', () => {
      expect(
         draw(h(Pill, { href: '#s-decided', children: 'approved for loan' }))
            .querySelector('a')
            ?.getAttribute('href')
      ).toBe('#s-decided');
      expect(draw(h(Pill, { children: 'test account' })).querySelector('a')).toBeNull();
   });
});

describe('arriving at a part of their page', () => {
   const Page = ({ ready }: { ready: boolean }) => {
      useArriveAtPart(ready);
      return null;
   };
   let root: Root;
   let host: HTMLElement;
   let part: HTMLElement;
   const went = vi.fn();
   const show = (ready: boolean) => act(async () => root.render(h(Page, { ready })));

   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      vi.useFakeTimers();
      went.mockClear();
      part = document.createElement('section');
      part.id = 'loans';
      part.scrollIntoView = went;
      host = document.createElement('div');
      document.body.append(part, host);
      root = createRoot(host);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      part.remove();
      host.remove();
      window.location.hash = '';
      vi.useRealTimers();
   });

   it('waits for the page to be drawn, then goes there', async () => {
      window.location.hash = '#loans';
      await show(false);
      expect(went).not.toHaveBeenCalled();
      await show(true);
      expect(went).toHaveBeenCalledTimes(1);
   });

   it('does nothing for a plain link, or for a part this page does not have', async () => {
      await show(true);
      window.location.hash = '#nothing-here';
      await show(false);
      await show(true);
      expect(went).not.toHaveBeenCalled();
   });
});

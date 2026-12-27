import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { HomeWorkGroup, HomeWorkItem } from '@/app/admin/home/homeWorkModel';
import RequestsWaiting from '@/app/admin/home/RequestsWaiting';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Made-up people only.
const NOW = Date.parse('2026-12-28T05:00:00Z');
const item = (n: number): HomeWorkItem => ({
   id: `u-${n}`,
   title: `Person ${n}`,
   detail: '$15 request · Our check',
   userId: `u-${n}`,
   waitingSince: '2026-12-28T03:00:00Z',
   href: `/admin/requests?user=u-${n}`
});
const group = (n: number, more: Partial<HomeWorkGroup> = {}): HomeWorkGroup => ({
   key: 'requests',
   title: 'Loan requests',
   items: Array.from({ length: n }, (_, i) => item(i + 1)),
   total: n,
   seeAllHref: '/admin/requests',
   state: 'ready',
   ...more
});

let root: Root;
let host: HTMLDivElement;
const show = (g: HomeWorkGroup | undefined) =>
   act(async () => root.render(createElement(MemoryRouter, null, createElement(RequestsWaiting, { group: g, now: NOW }))));
beforeEach(() => {
   document.title = 'Moodeng Credit';
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('a loan request waits for one of us, on top of Admin', () => {
   it('says who, how much and how long, and leads to that request', async () => {
      await show(group(1));
      expect(host.querySelector('[role=status]')?.textContent).toContain('A loan request waits for you');
      const link = host.querySelector('a');
      expect(link?.textContent).toBe('Person 1$15 request, waiting 2 hours');
      expect(link?.getAttribute('href')).toBe('/admin/requests?user=u-1');
      expect(document.title).toBe('(1) Moodeng Credit');
   });

   it('goes when somebody decided, and the tab is as before', async () => {
      await show(group(2));
      expect(document.title).toBe('(2) Moodeng Credit');
      await show(group(0));
      expect(host.textContent).toBe('');
      expect(document.title).toBe('Moodeng Credit');
   });

   it('many: three by name, the rest behind one link', async () => {
      await show(group(5));
      expect(host.textContent).toContain('5 loan requests wait for you');
      expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
         '/admin/requests?user=u-1',
         '/admin/requests?user=u-2',
         '/admin/requests?user=u-3',
         '/admin/requests'
      ]);
      expect(host.textContent).toContain('2 more');
   });

   it('not read yet, or it could not be read: says nothing', async () => {
      await show(undefined);
      expect(host.textContent).toBe('');
      await show(group(1, { state: 'failed' }));
      expect(host.textContent).toBe('');
   });
});

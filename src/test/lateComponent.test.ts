// Cards and windows over the page that come from a file of their own (src/lib/lateComponent.tsx, App.tsx).
import { act, createElement as h, type ReactNode, Suspense } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SafariHelpSheet from '@/components/SafariHelpSheet';
import { SAFARI_HELP_EVENT } from '@/lib/inAppBrowser';
import { lateComponent } from '@/lib/lateComponent';
import { lazyPage, lazyShell } from '@/lib/lazyPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const Card = ({ name }: { name: string }) => h('p', null, `Hello ${name}`);
let host: HTMLDivElement;
let root: Root;
const show = (node: ReturnType<typeof h>) => act(async () => root.render(node));
beforeEach(() => {
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('something over the page that is loaded later', () => {
   it('the page is there without it, and it comes when its file is in', async () => {
      let come: (card: typeof Card) => void = () => undefined;
      const Late = lateComponent<{ name: string }>(() => new Promise((done) => (come = done)));
      await show(h('main', null, 'The page', h(Late, { name: 'Maria' })));
      expect(host.textContent).toBe('The page');
      await act(async () => come(Card));
      expect(host.textContent).toBe('The pageHello Maria');
   });

   it('asked for early: there at once, and its file is asked for one time only', async () => {
      const load = vi.fn(async () => Card);
      const Late = lateComponent<{ name: string }>(load);
      await Late.preload();
      act(() => root.render(h(Late, { name: 'Maria' })));
      expect(host.textContent).toBe('Hello Maria');
      await show(h('div', { key: 'next page' }, h(Late, { name: 'Ana' })));
      expect(host.textContent).toBe('Hello Ana');
      expect(load).toHaveBeenCalledTimes(1);
   });

   it('a file that does not load never stops the page, and the next page asks again', async () => {
      vi.useFakeTimers();
      const load = vi.fn(async (): Promise<typeof Card> => Promise.reject(new Error('no signal')));
      const Late = lateComponent<{ name: string }>(load);
      await show(h('main', null, 'The page', h(Late, { name: 'Maria' })));
      await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
      expect(host.textContent).toBe('The page');
      const asked = load.mock.calls.length;
      load.mockImplementation(async () => Card);
      await show(h('main', { key: 'next page' }, h(Late, { name: 'Maria' })));
      expect(load.mock.calls.length).toBeGreaterThan(asked);
      expect(host.textContent).toBe('Hello Maria');
   });

   it('"Open in Safari": the steps come also when the tap is faster than their file', async () => {
      await show(h(SafariHelpSheet));
      await act(async () => void window.dispatchEvent(new CustomEvent(SAFARI_HELP_EVENT, { detail: { copied: true } })));
      await vi.waitFor(() => expect(host.textContent).toContain('Open in external browser'));
   });
});

describe('the header and footer around a public page', () => {
   it('the page is asked for together with them, not after them', async () => {
      let comes: (m: { default: (p: { children: ReactNode }) => ReactNode }) => void = () => undefined;
      const Shell = lazyShell(() => new Promise((done) => (comes = done)));
      const load = vi.fn(async () => ({ default: () => h('p', null, 'The blog') }));
      const Page = lazyPage(load);
      await show(h(Suspense, { fallback: 'wait' }, h(Shell, null, h(Page))));
      expect(host.textContent).toBe('wait');
      expect(load).toHaveBeenCalledTimes(1);
      await act(async () => comes({ default: ({ children }) => h('main', null, 'Header', children) }));
      await vi.waitFor(() => expect(host.textContent).toBe('HeaderThe blog'));
      expect(load).toHaveBeenCalledTimes(1);
   });
});

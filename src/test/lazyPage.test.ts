import { act, createElement, Suspense } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canPreload } from '@/hooks/usePreloadNextPages';

import { lazyPage, loadWithRetry, PageLoadBoundary } from '@/lib/lazyPage';
import { entryFileOf, keepOpeningPage, type PageRetryState, reloadFresh, reloadIfNewBuild, RETRY_WAITS_MS, setupStaleChunkReload, withoutFreshMark } from '@/lib/staleChunkReload';

const chunkError = () => new TypeError('Failed to fetch dynamically imported module: https://x/assets/page-1.js');
const page = (text: string) => ({ default: () => createElement('p', null, text) });
let root: Root;
const tree = (Page: ReturnType<typeof lazyPage>, address: string) =>
   createElement(PageLoadBoundary, { address, children: createElement(Suspense, { fallback: 'loading' }, createElement(Page)) });
const show = async (Page: ReturnType<typeof lazyPage>) => {
   await act(async () => {
      document.body.innerHTML = '<div id="root"></div>';
      root = createRoot(document.getElementById('root')!);
      root.render(tree(Page, '/a'));
   });
};
const text = () => document.body.textContent ?? '';
// React only shows work that arrives inside act, so wait in short steps.
const waitFor = async (expected: string) => {
   for (let i = 0; i < 40 && !text().includes(expected); i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
   expect(text()).toContain(expected);
};

describe('pages that load when opened', () => {
   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      sessionStorage.clear();
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
   });
   afterEach(() => {
      act(() => root?.unmount());
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
   });

   it('asks once more when the first try drops', async () => {
      const load = vi.fn().mockRejectedValueOnce(chunkError()).mockResolvedValue('ok');
      await expect(loadWithRetry(load, 0)).resolves.toBe('ok');
      expect(load).toHaveBeenCalledTimes(2);
   });

   it('shows a page whose file is already here without a loading screen', async () => {
      const Page = lazyPage(async () => page('Hello'));
      await Page.preload();
      const seen: string[] = [];
      const watch = new MutationObserver(() => seen.push(text()));
      watch.observe(document.body, { childList: true, subtree: true, characterData: true });
      await show(Page);
      watch.disconnect();
      expect(text()).toBe('Hello');
      expect(seen.join()).not.toContain('loading');
   });

   it('says so, with one button, when the file will not load', async () => {
      const Page = lazyPage(() => Promise.reject(chunkError()));
      await show(Page);
      await waitFor('Try again');
      expect(document.querySelectorAll('button')).toHaveLength(1);
   });

   it('going to another page clears the message, and coming back asks the network again', async () => {
      const load = vi.fn().mockRejectedValueOnce(chunkError()).mockRejectedValueOnce(chunkError()).mockResolvedValue(page('Here'));
      const Page = lazyPage(load);
      const Other = lazyPage(async () => page('Other'));
      await show(Page);
      await waitFor('Try again');
      await act(async () => root.render(tree(Other, '/b')));
      await waitFor('Other');
      expect(text()).not.toContain('Try again');
      await act(async () => root.render(tree(Page, '/a')));
      await waitFor('Here');
   });

   it('a failed early fetch is quiet, and the page still opens later', async () => {
      const load = vi.fn().mockRejectedValueOnce(chunkError()).mockRejectedValueOnce(chunkError()).mockResolvedValue(page('Back'));
      const Page = lazyPage(load);
      await expect(Page.preload()).resolves.toBeUndefined();
      await show(Page);
      await waitFor('Back');
   });

   it('does not hide a real bug in a page behind "check your connection"', async () => {
      const Page = lazyPage(async () => ({
         default: () => {
            throw new Error('a real bug');
         }
      }));
      await Page.preload();
      await expect(show(Page)).rejects.toThrow('a real bug');
      expect(text()).not.toContain('Try again');
   });

   it('no early fetching on data saver or 2G', () => {
      expect(canPreload(undefined)).toBe(true);
      expect(canPreload({ effectiveType: '4g' })).toBe(true);
      expect(canPreload({ effectiveType: '2g' })).toBe(false);
      expect(canPreload({ effectiveType: 'slow-2g' })).toBe(false);
      expect(canPreload({ saveData: true, effectiveType: '4g' })).toBe(false);
   });
});

describe('a newer version of the site', () => {
   it('finds the main file in the page', () => {
      expect(entryFileOf('<script type="module" crossorigin src="/assets/index-AbC.js"></script>')).toBe('/assets/index-AbC.js');
      expect(entryFileOf('<html></html>')).toBeNull();
   });

   it('does not reload when the server cannot be reached', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
      await expect(reloadIfNewBuild()).resolves.toBeFalsy();
      vi.unstubAllGlobals();
   });
});

describe('a page opened in the second a new version goes live', () => {
   const index = (build: string) => `<script type="module" crossorigin src="/assets/index-${build}.js"></script>`;
   let server: string | null;
   let said: PageRetryState[];
   const reload = vi.fn();
   const open = () => keepOpeningPage((state) => said.push(state), reload);

   beforeEach(() => {
      vi.useFakeTimers();
      sessionStorage.clear();
      reload.mockClear();
      said = [];
      server = index('New');
      document.head.innerHTML = index('Old');
      document.body.innerHTML = '';
      vi.stubGlobal(
         'fetch',
         vi.fn(async () => {
            if (server === null) throw new Error('offline');
            return new Response(server);
         })
      );
   });
   afterEach(() => {
      document.head.innerHTML = '';
      window.history.replaceState(null, '', '/');
      vi.unstubAllGlobals();
      vi.useRealTimers();
   });

   it('opens it again by itself, each time a little later, and gives up after about a minute', async () => {
      for (const [i, wait] of RETRY_WAITS_MS.entries()) {
         open();
         await vi.advanceTimersByTimeAsync(wait - 1);
         expect(reload).toHaveBeenCalledTimes(i);
         await vi.advanceTimersByTimeAsync(1);
         expect(reload).toHaveBeenCalledTimes(i + 1);
      }
      expect(new Set(said)).toEqual(new Set(['trying']));
      open();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(said.at(-1)).toBe('gave_up');
      expect(reload).toHaveBeenCalledTimes(RETRY_WAITS_MS.length);
      const total = RETRY_WAITS_MS.reduce((sum, ms) => sum + ms, 0);
      expect(total).toBeGreaterThan(45_000);
      expect(total).toBeLessThan(70_000);
   });

   it('starts counting afresh later on', async () => {
      sessionStorage.setItem('moodeng_page_retries', JSON.stringify({ count: RETRY_WAITS_MS.length, at: Date.now() - 6 * 60_000 }));
      open();
      await vi.advanceTimersByTimeAsync(RETRY_WAITS_MS[0]);
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('never reloads without signal: says so, and opens the page once the signal is back', async () => {
      server = null;
      open();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(said.at(-1)).toBe('offline');
      expect(reload).not.toHaveBeenCalled();
      server = index('Old');
      await vi.advanceTimersByTimeAsync(3000 + RETRY_WAITS_MS[0]);
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('stops when they go to another page', async () => {
      const stop = open();
      await vi.advanceTimersByTimeAsync(500);
      stop();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reload).not.toHaveBeenCalled();
   });

   it('leaves someone alone who is reading the ready-made text of an article', async () => {
      document.body.innerHTML = '<div id="static-page">Text</div>';
      open();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reload).not.toHaveBeenCalled();
      expect(said).toEqual(['gave_up']);
   });

   it('asks under a new address, so a kept old page cannot come back, and tidies the address after', () => {
      window.history.replaceState({ returnTo: 'repay' }, '', '/onboarding/connect?utm_source=fb#top');
      vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot reload
      reloadFresh();
      expect(window.location.search).toMatch(/^\?utm_source=fb&fresh=[a-z0-9]+$/);
      expect(window.location.hash).toBe('#top');
      expect(window.history.state).toEqual({ returnTo: 'repay' });
      setupStaleChunkReload();
      expect(window.location.href).toMatch(/\/onboarding\/connect\?utm_source=fb#top$/);
      expect(window.history.state).toEqual({ returnTo: 'repay' });
      vi.restoreAllMocks();
   });

   it('takes only its own mark off an address', () => {
      expect(withoutFreshMark('/a?fresh=abc1')).toBe('/a');
      expect(withoutFreshMark('/a?fresh=abc1&b=2')).toBe('/a?b=2');
      expect(withoutFreshMark('/a?b=2&fresh=abc1&c=3#x')).toBe('/a?b=2&c=3#x');
      expect(withoutFreshMark('/a?refresh=1')).toBe('/a?refresh=1');
   });
});

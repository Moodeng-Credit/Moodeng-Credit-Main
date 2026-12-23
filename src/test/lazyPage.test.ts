import { act, createElement, Suspense } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canPreload } from '@/hooks/usePreloadNextPages';

import { lazyPage, loadWithRetry, PageLoadBoundary } from '@/lib/lazyPage';
import { entryFileOf, reloadIfNewBuild } from '@/lib/staleChunkReload';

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

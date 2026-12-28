// The Base check's file would not load (vi.mock below). After an update of the site the page reloads and the check comes
// with the new version; with no signal the flow shows without it, as always.
import { act, createElement as h } from 'react';

import { globSync, readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reloadIfNewBuild } from '@/lib/staleChunkReload';
import { BaseLessonGateView } from '@/views/baseLessons/BaseLessonGate';

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/staleChunkReload', async (original) => ({
   ...(await original<typeof import('@/lib/staleChunkReload')>()),
   reloadIfNewBuild: vi.fn()
}));
// A factory that throws gets its message rewritten by vitest, so the error is thrown when the check is drawn: the
// boundary receives the same error a phone gives.
vi.mock('@/views/baseLessons/BaseLessonSteps', () => ({
   default: () => {
      throw new TypeError('Failed to fetch dynamically imported module: https://x/assets/BaseLessonSteps-1.js');
   }
}));

const firstTimer = {
   enabled: true,
   lesson_passed_at: null,
   pinball_done_at: null,
   basket_done_at: null,
   history_cashout: false,
   history_repay: false
};
let root: Root;
const text = () => document.body.textContent ?? '';
const show = () =>
   act(async () => {
      document.body.innerHTML = '<div id="root"></div>';
      root = createRoot(document.getElementById('root')!);
      root.render(
         h(BaseLessonGateView, {
            where: 'repay',
            app: 'GCrypto',
            status: 'success',
            state: firstTimer,
            children: h('p', null, 'the address')
         })
      );
   });
const until = async (done: () => boolean) => {
   for (let i = 0; i < 60 && !done(); i += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
   expect(done()).toBe(true);
};

describe('the Base check when its file is gone', () => {
   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.mocked(reloadIfNewBuild).mockReset();
      sessionStorage.clear();
   });
   afterEach(() => {
      act(() => root?.unmount());
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
   });

   it('the site was updated: it reloads, and the address never shows without the check', async () => {
      vi.mocked(reloadIfNewBuild).mockResolvedValue(true);
      await show();
      await until(() => vi.mocked(reloadIfNewBuild).mock.calls.length === 1);
      await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
      expect(text()).not.toContain('the address');
      expect(text()).toContain('Loading');
   });

   it('no signal: the address shows without the check, and nothing reloads', async () => {
      vi.mocked(reloadIfNewBuild).mockResolvedValue(false);
      await show();
      await until(() => text().includes('the address'));
      expect(reloadIfNewBuild).toHaveBeenCalledTimes(1);
   });
});

describe('screens that load when opened', () => {
   it('borrower screens use lazyPage (a second try, and a reload only for a new version), never plain lazy', () => {
      const plain = globSync('src/**/*.{ts,tsx}').filter(
         (path) =>
            !path.startsWith('src/app/admin/') &&
            path !== 'src/lib/lazyPage.tsx' &&
            !path.includes('.test.') &&
            /= lazy\(/.test(readFileSync(path, 'utf8'))
      );
      // App.tsx: the team pages only (bundleNoTiers.test.ts names them).
      expect(plain).toEqual(['src/App.tsx']);
      const names = [...readFileSync('src/App.tsx', 'utf8').matchAll(/= lazy\(\(\) => import\('([^']+)'\)/g)].map((m) => m[1]);
      expect(names.filter((name) => !name.startsWith('@/app/admin/') && !/(CallToday|Agencies|Stuck|AdminHome)Preview$/.test(name))).toEqual([]);
   });

   it('nothing is fetched early with a bare import(): a failure there reloads the page under their thumb', () => {
      const bare = globSync('src/{views,components,app,hooks}/**/*.{ts,tsx}').filter(
         (path) => !path.startsWith('src/app/admin/') && /void import\(/.test(readFileSync(path, 'utf8'))
      );
      expect(bare).toEqual([]);
   });
});

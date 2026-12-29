// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AWAY_MS, IDLE_MS, OLD_PAGE_MS, watchForNewVersion } from '@/app/admin/newVersion';
import { reloadIfNewBuild } from '@/lib/staleChunkReload';

vi.mock('@/lib/analytics/paymentSteps', () => ({ trackPaymentStep: vi.fn() }));

let shown: DocumentVisibilityState = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => shown });
const show = (state: DocumentVisibilityState) => {
   shown = state;
   document.dispatchEvent(new Event('visibilitychange'));
};
const awayFor = (ms: number) => {
   show('hidden');
   vi.advanceTimersByTime(ms);
   show('visible');
};
const type = (box: HTMLInputElement | HTMLTextAreaElement, text: string) => {
   box.value = text;
   box.dispatchEvent(new Event('input', { bubbles: true }));
};
const add = <T extends HTMLElement>(html: string): T => {
   document.body.innerHTML = html;
   return document.body.firstElementChild as T;
};

let stop = () => {};
const reload = vi.fn(async (stillFine: () => boolean) => stillFine());
const watch = (openedAgo = 0) => {
   stop = watchForNewVersion(reload, Date.now() - openedAgo);
};

beforeEach(() => {
   vi.useFakeTimers({ now: new Date('2026-12-27T03:00:00Z') });
   shown = 'visible';
   document.body.innerHTML = '';
   reload.mockClear();
});
afterEach(() => {
   stop();
   vi.useRealTimers();
});

describe('an open admin tab moves to the new version by itself', () => {
   it('when they come back after 10 minutes, not after a short look elsewhere', () => {
      watch();
      awayFor(AWAY_MS - 1000);
      expect(reload).not.toHaveBeenCalled();
      awayFor(AWAY_MS);
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('never while it is hidden, however long', () => {
      watch(OLD_PAGE_MS);
      show('hidden');
      vi.advanceTimersByTime(24 * 60 * 60_000);
      expect(reload).not.toHaveBeenCalled();
   });

   it('on screen: only when nobody touches it and the version is 6 hours old', () => {
      watch();
      vi.advanceTimersByTime(OLD_PAGE_MS - IDLE_MS);
      expect(reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(IDLE_MS);
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('on screen and in use: not, not even when the mouse only moves', () => {
      watch(OLD_PAGE_MS);
      for (let i = 0; i < 12; i += 1) {
         vi.advanceTimersByTime(5 * 60_000);
         document.dispatchEvent(new Event('pointermove'));
      }
      expect(reload).not.toHaveBeenCalled();
   });

   it('stops when the admin closes', () => {
      watch(OLD_PAGE_MS);
      stop();
      awayFor(AWAY_MS);
      vi.advanceTimersByTime(OLD_PAGE_MS);
      expect(reload).not.toHaveBeenCalled();
   });
});

describe('nothing they were doing is lost', () => {
   it('half-typed text keeps the tab as it is, until it is sent or emptied', () => {
      watch();
      const box = add<HTMLTextAreaElement>('<textarea></textarea>');
      type(box, 'Hello, can you send');
      awayFor(AWAY_MS);
      expect(reload).not.toHaveBeenCalled();
      type(box, '');
      awayFor(AWAY_MS);
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('a box that is gone no longer counts; text the page filled in itself never did', () => {
      watch();
      type(add<HTMLInputElement>('<input type="text">'), 'Ana');
      add('<input type="text" value="saved before">');
      awayFor(AWAY_MS);
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('an open window keeps the tab as it is', () => {
      watch();
      add('<div role="dialog">Send $15?</div>');
      awayFor(AWAY_MS);
      expect(reload).not.toHaveBeenCalled();
   });

   it('a press while we ask which version is live calls it off', async () => {
      let answer: (html: string) => void = () => {};
      const fetched = vi.fn(() => new Promise((done) => (answer = (html) => done({ ok: true, text: async () => html }))));
      vi.stubGlobal('fetch', fetched);
      window.sessionStorage.clear();
      document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>';
      let fine = true;
      const asked = reloadIfNewBuild(() => fine);
      fine = false;
      answer('<script type="module" crossorigin src="/assets/index-new.js"></script>');
      await expect(asked).resolves.toBe(false);
      // Not counted as this version's one reload: the next quiet moment tries again.
      expect(window.sessionStorage.length).toBe(0);
      vi.unstubAllGlobals();
      document.head.innerHTML = '';
   });
});

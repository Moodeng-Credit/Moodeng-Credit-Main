import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { filmTimeline } from '@/components/waiting/filmTimeline';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

import ParcelFilm from '@/views/account/ParcelFilm';
import { isParcelNew, markParcelOpened } from '@/views/account/parcelFilmState';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = 'moodeng_parcel_opened_loan-1';
let box: HTMLDivElement;
let root: Root;
let tellSeen: (ratio: number) => void = () => undefined;

const show = (props: { waits?: boolean; preview?: 'new' | 'seen'; onBusy?: (busy: boolean) => void } = {}) =>
   act(async () => root.render(h(ParcelFilm, { loanId: 'loan-1', ...props })));
const seen = (ratio: number) => act(async () => tellSeen(ratio));
const film = () => box.querySelector('[data-film]')!;
const state = () => film().getAttribute('data-film-state');
const sheet = () => [...box.querySelectorAll('img')].find((img) => img.getAttribute('src') === MORE_FILMS.parcelOpen.src)!;
const load = () => act(async () => void sheet().dispatchEvent(new Event('load')));
const tellAnimation = (type: 'animationstart' | 'animationend') =>
   act(async () => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'animationName', { value: filmTimeline(MORE_FILMS.parcelOpen).name });
      sheet().dispatchEvent(event);
   });
/** The browser says that the film's own animation has begun, or has played to its end (the calm tail goes on). */
const begin = () => tellAnimation('animationstart');
const finish = () => tellAnimation('animationend');

beforeEach(() => {
   window.localStorage.clear();
   vi.stubGlobal(
      'IntersectionObserver',
      class {
         constructor(tell: (entries: { intersectionRatio: number }[]) => void) {
            tellSeen = (ratio) => tell([{ intersectionRatio: ratio }]);
         }
         observe() {}
         disconnect() {}
      }
   );
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
   vi.useRealTimers();
   vi.restoreAllMocks();
   vi.unstubAllGlobals();
});

describe('parcelFilmState', () => {
   it('is new once for each loan', () => {
      expect(isParcelNew('loan-1')).toBe(true);
      markParcelOpened('loan-1');
      expect(window.localStorage.getItem(KEY)).toBe('1');
      expect(isParcelNew('loan-1')).toBe(false);
      expect(isParcelNew('loan-2')).toBe(true);
   });

   it('never throws when the phone refuses storage', () => {
      const refuse = () => {
         throw new Error('refused');
      };
      vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, clear: () => undefined });
      expect(isParcelNew('loan-1')).toBe(false);
      expect(() => markParcelOpened('loan-1')).not.toThrow();
   });
});

describe('ParcelFilm', () => {
   it('opens only when 60 % is on the screen, and is remembered only when it really starts', async () => {
      await show();
      await load();
      expect(film().getAttribute('data-film')).toBe('parcel-open');
      await seen(0.4);
      expect(state()).toBe('loading');
      await seen(0.7);
      expect(state()).toBe('playing');
      expect(window.localStorage.getItem(KEY)).toBeNull();
      await begin();
      expect(window.localStorage.getItem(KEY)).toBe('1');
   });

   it('waits for a popup, and again when they scroll away before it started', async () => {
      await show({ waits: true });
      await load();
      await seen(1);
      expect(state()).toBe('loading');
      await seen(0);
      await show();
      expect(state()).toBe('loading');
      await seen(1);
      expect(state()).toBe('playing');
      await begin();
      // Started: it plays on, whatever opens over it.
      await show({ waits: true });
      expect(state()).toBe('playing');
   });

   it('shows the open parcel when it was opened before', async () => {
      markParcelOpened('loan-1');
      await show();
      expect(film().getAttribute('data-film')).toBe('parcel-rest');
   });

   it('plays at once in a browser that cannot tell what is on the screen', async () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      await show();
      await load();
      expect(state()).toBe('playing');
   });

   it('writes nothing in a preview', async () => {
      await show({ preview: 'new' });
      await load();
      await seen(1);
      await begin();
      expect(window.localStorage.getItem(KEY)).toBeNull();
      await show({ preview: 'seen' });
   });
});

describe('ParcelFilm onBusy', () => {
   it('is busy from the start until the opening is over', async () => {
      const onBusy = vi.fn();
      await show({ onBusy });
      expect(onBusy.mock.calls).toEqual([[true]]);
      await load();
      await seen(1);
      await begin();
      expect(onBusy.mock.calls).toEqual([[true]]);
      await finish();
      expect(onBusy.mock.calls).toEqual([[true], [false]]);
   });

   it('stops after 15 s when it never came on the screen, and is busy again when it opens later', async () => {
      vi.useFakeTimers();
      const onBusy = vi.fn();
      await show({ onBusy });
      await load();
      await act(async () => void vi.advanceTimersByTime(14_900));
      expect(onBusy.mock.calls).toEqual([[true]]);
      await act(async () => void vi.advanceTimersByTime(200));
      expect(onBusy.mock.calls).toEqual([[true], [false]]);
      await seen(1);
      await begin();
      await finish();
      expect(onBusy.mock.calls).toEqual([[true], [false], [true], [false]]);
   });

   it('is not cut short by the 15 s once it has started', async () => {
      vi.useFakeTimers();
      const onBusy = vi.fn();
      await show({ onBusy });
      await load();
      await seen(1);
      await begin();
      await act(async () => void vi.advanceTimersByTime(20_000));
      expect(onBusy.mock.calls).toEqual([[true]]);
   });

   it('says nothing for a parcel that was opened before', async () => {
      markParcelOpened('loan-1');
      const onBusy = vi.fn();
      await show({ onBusy });
      expect(onBusy).not.toHaveBeenCalled();
   });

   it('says nothing when the phone asks for less motion', async () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true }));
      const onBusy = vi.fn();
      await show({ onBusy });
      expect(state()).toBe('still');
      expect(onBusy).not.toHaveBeenCalled();
   });

   it('is not busy any more when it goes away; a new callback does not repeat the news', async () => {
      const first = vi.fn();
      const second = vi.fn();
      await show({ onBusy: first });
      await show({ onBusy: second });
      expect(second).not.toHaveBeenCalled();
      await act(async () => root.render(null));
      expect(first.mock.calls).toEqual([[true]]);
      expect(second.mock.calls).toEqual([[false]]);
   });
});

import { act, createElement, type ReactNode } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ReservedSlot, { readSlotHeight, RESERVE_CAP_MS, writeSlotHeight } from '@/components/ReservedSlot';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout: a card's height is its data-h, a slot is as tall as its cards or its min-height.
const heightOf = (element: HTMLElement): number =>
   element.dataset.reservedSlot
      ? Math.max(Number.parseInt(element.style.minHeight || '0', 10), ...[...element.children].map((c) => heightOf(c as HTMLElement)), 0)
      : Number(element.dataset.h ?? 0);

let resized: Array<() => void> = [];
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
   vi.useFakeTimers();
   window.localStorage.clear();
   resized = [];
   vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return heightOf(this);
   });
   vi.stubGlobal(
      'ResizeObserver',
      class {
         constructor(callback: () => void) {
            resized.push(callback);
         }
         observe() {}
         disconnect() {}
      }
   );
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   vi.restoreAllMocks();
   vi.unstubAllGlobals();
});

const card = (h: number) => createElement('section', { 'data-h': h }, 'You owe $35.00');
const show = async (children: ReactNode, userId: string | null = 'u1') => {
   await act(async () => root.render(createElement(ReservedSlot, { slot: 'home-1', userId, children })));
};
const slot = () => host.firstElementChild as HTMLElement;
const layout = () => act(() => resized.forEach((callback) => callback()));

describe('ReservedSlot', () => {
   it('nothing remembered: no room is kept, and an empty slot is hidden', async () => {
      await show(null);
      expect(slot().style.minHeight).toBe('');
      expect(slot().className).toContain('empty:hidden');
   });

   it('keeps the room it had last time, and lets go the moment the card shows', async () => {
      writeSlotHeight('u1', 'home-1', 120);
      await show(null);
      expect(slot().style.minHeight).toBe('120px');
      await show(card(90));
      expect(slot().textContent).toContain('You owe');
      expect(slot().style.minHeight).toBe('');
      layout();
      expect(readSlotHeight('u1', 'home-1')).toBe(90);
   });

   it('the card never waits: it is drawn on the first render', async () => {
      writeSlotHeight('u1', 'home-1', 120);
      await show(card(90));
      expect(slot().querySelector('section')).not.toBeNull();
      expect(slot().style.minHeight).toBe('');
   });

   it('a card that does not come gives the room back after the cap, and is forgotten', async () => {
      writeSlotHeight('u1', 'home-1', 120);
      await show(null);
      await act(async () => vi.advanceTimersByTime(RESERVE_CAP_MS - 1));
      expect(slot().style.minHeight).toBe('120px');
      await act(async () => vi.advanceTimersByTime(1));
      expect(slot().style.minHeight).toBe('');
      expect(readSlotHeight('u1', 'home-1')).toBe(0);
   });

   it('a card that goes away while they look is forgotten; leaving the page forgets nothing', async () => {
      await show(card(90));
      layout();
      await show(null);
      expect(readSlotHeight('u1', 'home-1')).toBe(0);
      await show(card(90));
      layout();
      act(() => root.unmount());
      expect(readSlotHeight('u1', 'home-1')).toBe(90);
      root = createRoot(host);
   });

   it('is per person, and keeps no room without one', async () => {
      writeSlotHeight('u1', 'home-1', 120);
      await show(null, 'u2');
      expect(slot().style.minHeight).toBe('');
      await show(card(50), null);
      layout();
      expect(Object.keys(window.localStorage)).toEqual(['moodeng:slot-heights:u1']);
   });

   it('stores heights only, never what the card says', async () => {
      await show(card(90));
      layout();
      expect(window.localStorage.getItem('moodeng:slot-heights:u1')).toBe('{"home-1":90}');
   });

   it('ignores broken stored values', () => {
      for (const value of ['nope', '[]', '{"home-1":"90"}', '{"home-1":-5}', '{"home-1":99999}', 'null']) {
         window.localStorage.setItem('moodeng:slot-heights:u1', value);
         expect(readSlotHeight('u1', 'home-1')).toBe(0);
      }
   });
});

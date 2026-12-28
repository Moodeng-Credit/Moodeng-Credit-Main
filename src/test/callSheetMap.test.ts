// The bar above the call sheet's left side: a chip for each part that is there, the one in view marked, its place in words.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SectionBar from '@/app/admin/call/SectionBar';
import { currentPart, placeText } from '@/app/admin/call/sectionMap';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('which part is in view', () => {
   const spots = [
      { key: 'brief', top: -500 },
      { key: 'notes', top: 20 },
      { key: 'evidence', top: 300 }
   ] as const;
   it('is the last one that starts at or above the line, and the first one before any does', () => {
      expect(currentPart(spots, 40)).toBe('notes');
      expect(currentPart(spots, 300)).toBe('evidence');
      expect(currentPart(spots, -900)).toBe('brief');
      expect(currentPart([], 40)).toBeNull();
   });
   it('at the very end is the last one, or the one just pressed when it cannot get to the top', () => {
      expect(currentPart(spots, 40, { atEnd: true, held: null })).toBe('evidence');
      expect(currentPart(spots, 40, { atEnd: true, held: 'notes' })).toBe('notes');
      // Pressed, and gone from the page since.
      expect(currentPart(spots, 40, { atEnd: true, held: 'videos' })).toBe('evidence');
      expect(currentPart(spots, 40, { atEnd: false, held: 'brief' })).toBe('notes');
   });
   it('its place is a count, never a percent', () => {
      expect(placeText(['brief', 'notes', 'evidence'], 'evidence')).toBe('3 of 3');
      expect(placeText([], null)).toBe('');
      expect(placeText(['brief'], 'notes')).toBe('');
   });
});

/** A side of 400px with parts of these heights under each other; jsdom has no layout of its own. */
const HEIGHT = 400;
type Watch = { run: () => void; root: unknown };
const watches: Watch[] = [];
class FakeObserver {
   private readonly watch: Watch;
   constructor(run: () => void, opts?: { root?: unknown }) {
      this.watch = { run, root: opts?.root };
      watches.push(this.watch);
   }
   observe() {}
   unobserve() {}
   disconnect() {
      watches.splice(watches.indexOf(this.watch), 1);
   }
}

let side: HTMLElement;
let host: HTMLElement;
let root: Root;
const rect = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;
function part(key: string, height: number, inside = '<p>Text</p>') {
   const el = document.createElement('div');
   el.dataset.part = key;
   el.dataset.h = String(height);
   el.innerHTML = inside;
   el.getBoundingClientRect = () => {
      let top = -side.scrollTop;
      for (const e of side.children) {
         if (e === el) break;
         top += Number((e as HTMLElement).dataset.h ?? 0);
      }
      return rect(top, Number(el.dataset.h));
   };
   return el;
}
const total = () => [...side.children].reduce((n, e) => n + Number((e as HTMLElement).dataset.h ?? 0), 0);
const chips = () => [...host.querySelectorAll<HTMLElement>('[data-chip]')];
const marked = () => host.querySelector<HTMLElement>('[aria-current="true"]')?.dataset.chip;
const place = () => host.querySelector('[data-testid="part-place"]')?.textContent;
/** What the browser does: moves, and tells the observers. */
const scrollTo = (y: number) =>
   act(() => {
      side.scrollTop = y;
      watches.forEach((w) => w.run());
   });
const changed = () => act(async () => new Promise((r) => setTimeout(r, 40)));

beforeEach(() => {
   vi.stubGlobal('IntersectionObserver', FakeObserver);
   side = document.createElement('div');
   side.setAttribute('data-part-scroller', '');
   side.style.overflowY = 'auto';
   side.getBoundingClientRect = () => rect(0, HEIGHT);
   Object.defineProperty(side, 'clientHeight', { get: () => HEIGHT });
   Object.defineProperty(side, 'scrollHeight', { get: total });
   let top = 0;
   Object.defineProperty(side, 'scrollTop', {
      get: () => top,
      set: (y: number) => {
         top = Math.max(0, Math.min(y, total() - HEIGHT));
      }
   });
   side.append(part('brief', 500), part('notes', 100), part('evidence', 900), part('checks', 200), part('filled', 150));
   host = document.createElement('div');
   document.body.append(side, host);
   root = createRoot(host);
   act(() => root.render(h(SectionBar, { scroller: side })));
});
afterEach(() => {
   act(() => root.unmount());
   side.remove();
   host.remove();
   watches.length = 0;
   vi.unstubAllGlobals();
});

describe('the bar', () => {
   it('has a named button for each part, in order, and watches the side, not the window', () => {
      expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe('Parts of this side');
      expect(chips().map((c) => `${c.tagName} ${c.textContent}`)).toEqual([
         'BUTTON Brief',
         'BUTTON Notes',
         'BUTTON Evidence',
         'BUTTON Checks',
         'BUTTON Filled in'
      ]);
      expect(watches.length).toBeGreaterThan(0);
      expect(watches.every((w) => w.root === side)).toBe(true);
   });

   it('marks one chip and says its place as the side moves', () => {
      expect([marked(), place()]).toEqual(['brief', '1 of 5']);
      scrollTo(500);
      expect([marked(), place()]).toEqual(['notes', '2 of 5']);
      scrollTo(1200);
      expect([marked(), place()]).toEqual(['evidence', '3 of 5']);
      scrollTo(9999);
      expect([marked(), place()]).toEqual(['filled', '5 of 5']);
      expect(host.querySelectorAll('[aria-current]')).toHaveLength(1);
      // Only the marked one has its picture: with one on each, half the chips would be out of sight.
      expect([...host.querySelectorAll<HTMLElement>('[data-chip] img')].map((i) => i.dataset.art)).toEqual(['pencil']);
   });

   it('has no chip for a part that draws nothing, and gets one when it comes', async () => {
      side.insertBefore(part('told', 0, ''), side.children[3]);
      side.insertBefore(part('sent', 0, '<section class="p-5 hidden">Nothing</section>'), side.children[4]);
      await changed();
      expect(chips().map((c) => c.dataset.chip)).toEqual(['brief', 'notes', 'evidence', 'checks', 'filled']);
      side.children[4].firstElementChild?.classList.remove('hidden');
      await changed();
      expect(chips().map((c) => c.dataset.chip)).toEqual(['brief', 'notes', 'evidence', 'sent', 'checks', 'filled']);
   });

   it('keeps its mark when a row opens in the part in view', async () => {
      scrollTo(700);
      (side.children[2] as HTMLElement).dataset.h = '2000';
      side.children[2].append(document.createElement('p'));
      await changed();
      expect([marked(), place()]).toEqual(['evidence', '3 of 5']);
   });

   it('a press puts the part at the top; one too near the end is still the one marked, until they move on', () => {
      act(() => chips()[2].click());
      // 8px of air under the bar.
      expect(side.scrollTop).toBe(592);
      expect(marked()).toBe('evidence');
      act(() => chips()[3].click());
      expect(side.scrollTop).toBe(total() - HEIGHT);
      expect(marked()).toBe('checks');
      scrollTo(700);
      scrollTo(9999);
      expect(marked()).toBe('filled');
   });

   it('says in words, not only with a dot, that a part needs attention', async () => {
      expect(host.textContent).not.toContain('needs attention');
      (side.children[2] as HTMLElement).dataset.attention = 'true';
      await changed();
      expect(
         chips()
            .filter((c) => c.textContent?.includes('needs attention'))
            .map((c) => c.dataset.chip)
      ).toEqual(['evidence']);
   });
});

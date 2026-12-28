// The bar above the call sheet's left side: a chip for each part that is there, the one in view marked, its place in words.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { markLanding, rowScroll, scrolled } from '@/app/admin/call/motion';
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
type Entry = { target: Element; intersectionRatio: number };
type Watch = { run: (entries: Entry[]) => void; root: unknown; seen: Element[] };
const watches: Watch[] = [];
class FakeObserver {
   private readonly watch: Watch;
   constructor(run: Watch['run'], opts?: { root?: unknown }) {
      this.watch = { run, root: opts?.root, seen: [] };
      watches.push(this.watch);
   }
   observe(el: Element) {
      this.watch.seen.push(el);
   }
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
      watches.forEach((w) => w.run([]));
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
   vi.restoreAllMocks();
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
      // The chips' own line only to know if there are more of them past its ends.
      const line = host.querySelector('.ev-chips');
      expect(watches.every((w) => w.root === side || w.root === line)).toBe(true);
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
      // Each has its picture, marked or not: a chip that gets one only when marked pushes the others aside.
      const pictures = () => [...host.querySelectorAll<HTMLElement>('[data-chip] img')].map((i) => i.dataset.art);
      expect(pictures()).toEqual(['brief', 'note', 'look', 'checks', 'pencil']);
      const faces = () => chips().map((c) => c.innerHTML);
      const before = faces();
      scrollTo(500);
      expect(faces()).toEqual(before);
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

const pill = () => host.querySelector<HTMLElement>('[data-testid="part-pill"]')!;
const thinLine = () => host.querySelector<HTMLElement>('[data-testid="part-progress"]')!;
const setCalm = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));
/** The browser's own event has a name jsdom does not know. */
const ends = (el: Element) => act(() => void el.dispatchEvent(new Event('animationend', { bubbles: true })));

describe('its movement', () => {
   it('the fill lies on the marked chip with its word and picture, and may slide only once it has a place', () => {
      // No layout in jsdom: nothing to lie on.
      expect(pill().dataset.placed).toBeUndefined();
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
         return this.dataset.chip ? chips().indexOf(this) * 70 + 2 : 0;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
         // As wide as its word and its picture, and nothing else: being marked changes neither.
         return this.dataset.chip ? 20 + (this.textContent?.length ?? 0) * 8 + this.querySelectorAll('img').length * 16 : 0;
      });
      const widths = () => chips().map((c) => c.offsetWidth);
      const start = widths();
      const face = () => [pill().textContent, pill().querySelector('img')?.dataset.art];
      scrollTo(500);
      expect(marked()).toBe('notes');
      // The global look of a button under the mouse would move the chip away from its fill (tiles.css).
      expect(chips().every((c) => c.hasAttribute('data-no-press'))).toBe(true);
      expect([pill().style.transform, pill().style.width, pill().dataset.placed]).toEqual(['translateX(72px)', '76px', '']);
      expect(face()).toEqual(['Notes', 'note']);
      expect(widths()).toEqual(start);
      scrollTo(1200);
      expect([pill().style.transform, pill().style.width]).toEqual(['translateX(142px)', '100px']);
      expect(face()).toEqual(['Evidence', 'look']);
      expect(widths()).toEqual(start);
      expect(pill().getAttribute('aria-hidden')).toBe('true');
   });

   it('the line says how far down they are, without a word of its own', async () => {
      expect(scrolled({ scrollTop: 0, scrollHeight: 1850, clientHeight: 400 })).toBe(0);
      expect(scrolled({ scrollTop: 725, scrollHeight: 1850, clientHeight: 400 })).toBe(0.5);
      // Pulled past its end, and nothing to scroll.
      expect(scrolled({ scrollTop: 1500, scrollHeight: 1850, clientHeight: 400 })).toBe(1);
      expect(scrolled({ scrollTop: -20, scrollHeight: 1850, clientHeight: 400 })).toBe(0);
      expect(scrolled({ scrollTop: 0, scrollHeight: 300, clientHeight: 400 })).toBe(0);
      side.scrollTop = 725;
      side.dispatchEvent(new Event('scroll'));
      await changed();
      expect(thinLine().style.getPropertyValue('--at')).toBe('0.5000');
      expect([thinLine().getAttribute('aria-hidden'), thinLine().textContent]).toEqual(['true', '']);
   });

   it('the line and the hippo glide for a press only: by hand they stay with the hand', async () => {
      const glides = () => thinLine().dataset.glide !== undefined;
      const scrolls = async (y?: number) => {
         if (y != null) side.scrollTop = y;
         side.dispatchEvent(new Event('scroll'));
         await act(async () => new Promise((r) => requestAnimationFrame(() => r())));
      };
      await scrolls(300);
      expect(glides()).toBe(false);
      act(() => chips()[2].click());
      expect(glides()).toBe(true);
      // The scroll the press made itself.
      await scrolls();
      expect(glides()).toBe(true);
      expect(thinLine().style.getPropertyValue('--at')).toBe((592 / 1450).toFixed(4));
      // They took over.
      await scrolls(700);
      expect(glides()).toBe(false);
      // And it ends on its own.
      act(() => chips()[0].click());
      expect(glides()).toBe(true);
      await act(async () => new Promise((r) => setTimeout(r, 320)));
      expect(glides()).toBe(false);
   });

   it('the hippo walks only while the side moves, and looks where it goes', async () => {
      const move = async (y: number) => {
         side.scrollTop = y;
         side.dispatchEvent(new Event('scroll'));
         await changed();
      };
      // A row that opens is not a scroll.
      side.children[2].append(document.createElement('p'));
      await changed();
      expect(thinLine().dataset.walk).toBeUndefined();
      await move(300);
      expect(thinLine().dataset.walk).toBe('on');
      await move(100);
      expect(thinLine().dataset.walk).toBe('back');
      await act(async () => new Promise((r) => setTimeout(r, 200)));
      expect(thinLine().dataset.walk).toBeUndefined();
   });

   it('the chips move only as far as the marked one and a bit of the next need', () => {
      const row = (scroll: number) => ({ scroll, width: 380, full: 520 });
      expect(rowScroll({ left: 110, width: 100 }, row(0))).toBe(0);
      expect(rowScroll({ left: 300, width: 80 }, row(0))).toBe(40);
      expect(rowScroll({ left: 440, width: 80 }, row(40))).toBe(140);
      expect(rowScroll({ left: 110, width: 100 }, row(140))).toBe(70);
      expect(rowScroll({ left: 2, width: 60 }, row(70))).toBe(0);
   });

   it('an end of the chips fades only while there are more behind it', () => {
      const line = host.querySelector('.ev-chips')!;
      const watch = watches.find((w) => w.root === line)!;
      const [first, last] = [chips()[0], chips()[4]];
      expect(watch.seen).toEqual([first, last]);
      const more = () => [line.hasAttribute('data-more-left'), line.hasAttribute('data-more-right')];
      watch.run([
         { target: first, intersectionRatio: 1 },
         { target: last, intersectionRatio: 0 }
      ]);
      expect(more()).toEqual([false, true]);
      watch.run([
         { target: first, intersectionRatio: 0.4 },
         { target: last, intersectionRatio: 1 }
      ]);
      expect(more()).toEqual([true, false]);
   });

   it('a press marks the heading it lands on until its flash is over, and again when pressed again', () => {
      side.children[2].innerHTML = '<p>Before</p><div data-part-head=""><h2>Evidence</h2><p>Rows</p></div>';
      const head = side.querySelector('h2')!;
      act(() => chips()[2].click());
      expect([...side.querySelectorAll('.ev-landed')]).toEqual([head]);
      ends(head);
      expect(side.querySelector('.ev-landed')).toBeNull();
      act(() => chips()[2].click());
      act(() => chips()[2].click());
      expect(head.classList.contains('ev-landed')).toBe(true);
      ends(head);
      expect(head.classList.contains('ev-landed')).toBe(false);
   });

   it('the end of something that opens inside a row does not end the flash of the row', () => {
      const row = side.children[0] as HTMLElement;
      markLanding(row);
      ends(row.firstElementChild!);
      // Nor does the sparkle on its corner.
      row.dispatchEvent(Object.assign(new Event('animationend', { bubbles: true }), { pseudoElement: '::after' }));
      expect(row.classList.contains('ev-landed')).toBe(true);
      ends(row);
      expect(row.classList.contains('ev-landed')).toBe(false);
   });

   it('with less movement asked for, nothing moves: a still outline for a second', () => {
      setCalm(true);
      vi.useFakeTimers();
      try {
         act(() => chips()[2].click());
         expect(side.querySelector('.ev-landed')).toBeNull();
         expect(side.querySelectorAll('.ev-landed-calm')).toHaveLength(1);
         vi.advanceTimersByTime(1000);
         expect(side.querySelector('.ev-landed-calm')).toBeNull();
      } finally {
         vi.useRealTimers();
      }
   });
});

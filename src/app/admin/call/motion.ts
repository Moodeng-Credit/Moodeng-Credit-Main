// The movement of the call sheet's left side. It only says where they are and what just changed: every one is short and runs
// once. The keyframes are at the end of scorecard/tiles.css.

export const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** How far down a scroller is, 0 to 1. Nothing to scroll is 0. Pure. */
export function scrolled({ scrollTop, scrollHeight, clientHeight }: Pick<Element, 'scrollTop' | 'scrollHeight' | 'clientHeight'>): number {
   const room = scrollHeight - clientHeight;
   return room > 0 ? Math.min(1, Math.max(0, scrollTop / room)) : 0;
}

/** Past the fade at the edge of the chips, and a bit of the next one. */
const PEEK = 40;
/** Where a row of chips has to be scrolled to for one chip to be in view with the next one peeking; it moves no further than needed. Pure. */
export function rowScroll(chip: { left: number; width: number }, row: { scroll: number; width: number; full: number }): number {
   const from = chip.left - PEEK;
   const to = chip.left + chip.width + PEEK - row.width;
   // A row too narrow for both sides keeps the start of the chip.
   const left = row.scroll > from ? from : row.scroll < to ? Math.min(to, from) : row.scroll;
   return Math.max(0, Math.min(left, row.full - row.width));
}

const LANDED = 'ev-landed';
const LANDED_CALM = 'ev-landed-calm';
const CALM_MS = 1000;
const calmTimers = new WeakMap<HTMLElement, number>();

/** Marks the place a press led to, once. Pressed again, it starts again. */
export function markLanding(el: HTMLElement) {
   if (calm()) {
      window.clearTimeout(calmTimers.get(el));
      el.classList.add(LANDED_CALM);
      calmTimers.set(
         el,
         window.setTimeout(() => el.classList.remove(LANDED_CALM), CALM_MS)
      );
      return;
   }
   el.classList.remove(LANDED);
   // Read, so the browser sees it without the class and starts again.
   void el.offsetWidth;
   el.classList.add(LANDED);
   const done = (e: Event) => {
      // What opens inside a row has a movement of its own, and so has the sparkle on the corner: their end comes by here too.
      if (e.target !== el || (e as AnimationEvent).pseudoElement) return;
      el.classList.remove(LANDED);
      el.removeEventListener('animationend', done);
   };
   el.addEventListener('animationend', done);
}

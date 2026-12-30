import { type RefObject, useEffect, useRef } from 'react';

import { SLIDE } from '@/components/slide/slideMath';

/** `again`: look again when this changes (the plain button joined the slide). */
export function usePushUp(frame: RefObject<HTMLElement | null>, dragging: () => boolean, again: boolean) {
   const isDragging = useRef(dragging);
   isDragging.current = dragging;

   // Someone who comes to it with half of it under the edge of the screen can't see where the coin goes: a small push up,
   // once the page has settled, and again when the button joins it. Far below (they still choose the amount), or already
   // dragging: nothing moves.
   useEffect(() => {
      const timer = window.setTimeout(() => {
         const el = frame.current;
         if (!el || isDragging.current()) return;
         // Repay has the floating bar at the bottom: clear of that one too.
         const bar = document.querySelector('.bottom-nav-shell')?.getBoundingClientRect();
         const covered = (bar?.height ? window.innerHeight - bar.top : 0) + SLIDE.clearBottom;
         const hidden = el.getBoundingClientRect().bottom + covered - window.innerHeight;
         if (hidden <= 0 || hidden > SLIDE.pushAtMost) return;
         el.style.scrollMarginBottom = `${covered}px`;
         const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
         el.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'end' });
      }, 350);
      return () => window.clearTimeout(timer);
   }, [again, frame]);
}

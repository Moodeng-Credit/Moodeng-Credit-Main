import { type RefObject, useEffect, useState } from 'react';

// The box GuideCards draws around a card. Its picture and its tap path both listen to it, so they stop and go on together.
const CARD = '[data-guide-card]';

/** True while the guide card (or the picture itself, outside a card) is on screen and the page is in front. */
export function useGuidePlaying(ref: RefObject<HTMLElement | null>, active: boolean): boolean {
   const [seen, setSeen] = useState(false);
   const [front, setFront] = useState(true);

   useEffect(() => {
      const el = ref.current;
      if (!active || !el) return undefined;
      if (typeof IntersectionObserver === 'undefined') {
         setSeen(true);
         return undefined;
      }
      const observer = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1].isIntersecting));
      observer.observe(el.closest(CARD) ?? el);
      return () => observer.disconnect();
   }, [ref, active]);

   useEffect(() => {
      const update = () => setFront(document.visibilityState !== 'hidden');
      update();
      document.addEventListener('visibilitychange', update);
      return () => document.removeEventListener('visibilitychange', update);
   }, []);

   return active && seen && front;
}

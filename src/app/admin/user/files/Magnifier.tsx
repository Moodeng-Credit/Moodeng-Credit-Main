import { type RefObject, useEffect, useRef, useState } from 'react';

import '@/app/admin/user/files/paperWindow.css';

// A magnifying glass for papers with tiny print (George, 2026-12-30): it follows the mouse, and what is under it is shown large.
// Wide rather than round, because what people read is a line. On or off is kept in the browser, for the paper window and the big
// view alike. For a mouse or a pen: on a touch screen two fingers do this.

const KEY = 'moodeng_admin_magnifier';
export function useMagnifierSwitch() {
   const [on, setOn] = useState(() => {
      try {
         return window.localStorage.getItem(KEY) === '1';
      } catch {
         return false;
      }
   });
   const flip = () => {
      setOn(!on);
      try {
         window.localStorage.setItem(KEY, on ? '0' : '1');
      } catch {
         // A browser that keeps nothing: off again next time.
      }
   };
   return [on, flip] as const;
}

const WIDTH = 440;
const HEIGHT = 120;
/** PDF pages are drawn 1800 pixels wide (pdfPages.ts), so this is sharp. More would show too little of a line. */
const LARGE = 1300;
/** How much larger than on the page: small pages more, and always enough to see a difference. Pure. */
export const magnifyBy = (pageWidth: number): number => Math.min(3, Math.max(2, LARGE / Math.max(pageWidth, 1)));

/** `find` = the picture of the page at this place, or null. Put it beside the scrolling box, not in it. */
export function Magnifier({
   scope,
   find
}: {
   scope: RefObject<HTMLElement | null>;
   find: (at: Element) => HTMLImageElement | null | undefined;
}) {
   const lens = useRef<HTMLDivElement>(null);
   const picture = useRef<HTMLImageElement>(null);
   const findRef = useRef(find);
   findRef.current = find;
   useEffect(() => {
      const box = scope.current;
      const el = lens.current;
      const img = picture.current;
      if (!box || !el || !img) return undefined;
      let mouse: { x: number; y: number } | null = null;
      let frame = 0;
      const draw = () => {
         frame = 0;
         const under = mouse && document.elementFromPoint(mouse.x, mouse.y);
         const page = under && box.contains(under) ? findRef.current(under) : null;
         const r = page?.getBoundingClientRect();
         const over = mouse && r && mouse.x >= r.left && mouse.x <= r.right && mouse.y >= r.top && mouse.y <= r.bottom;
         el.hidden = !over;
         if (mouse && page && r && over) {
            const by = magnifyBy(r.width);
            const w = Math.min(WIDTH, window.innerWidth - 16);
            const left = Math.min(Math.max(mouse.x - w / 2, 8), window.innerWidth - w - 8);
            const top = Math.min(Math.max(mouse.y - HEIGHT / 2, 8), window.innerHeight - HEIGHT - 8);
            if (img.src !== page.src) img.src = page.src;
            el.style.width = `${w}px`;
            el.style.height = `${HEIGHT}px`;
            el.style.transform = `translate(${left}px, ${top}px)`;
            img.style.width = `${r.width * by}px`;
            img.style.height = `${r.height * by}px`;
            // The spot under the mouse is under the mouse in the glass too.
            img.style.transform = `translate(${mouse.x - left - (mouse.x - r.left) * by}px, ${mouse.y - top - (mouse.y - r.top) * by}px)`;
         }
         // The page can move under a mouse that stands still: the wheel, the next label.
         if (mouse) frame = requestAnimationFrame(draw);
      };
      const move = (e: PointerEvent) => {
         mouse = e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY };
         if (!frame) frame = requestAnimationFrame(draw);
      };
      const leave = () => (mouse = null);
      box.addEventListener('pointermove', move);
      box.addEventListener('pointerleave', leave);
      box.dataset.magnify = '';
      return () => {
         box.removeEventListener('pointermove', move);
         box.removeEventListener('pointerleave', leave);
         cancelAnimationFrame(frame);
         delete box.dataset.magnify;
      };
   }, [scope]);
   return (
      <div aria-hidden="true" className="mag" data-testid="magnifier" hidden ref={lens}>
         <img alt="" draggable={false} ref={picture} />
      </div>
   );
}

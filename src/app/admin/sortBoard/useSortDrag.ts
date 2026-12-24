import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react';

import type { Side } from '@/app/admin/sortBoard/sortBoardModel';

// Press a name and drag it onto a side, with pointer events only.
// Mouse: the drag starts after a few pixels. Finger: hold still for a moment and the name lifts; a finger that moves
// first is scrolling the page and is left alone. The grip lifts at once. The card stays where it is while a small copy
// follows the pointer (iOS stops sending events when the touched element leaves the page).

const HOLD_MS = 250;
const GRIP_HOLD_MS = 120;
const SCROLL_PX = 8;
const MOUSE_PX = 5;
/** A drop this close to a side still counts. */
const NEAR_PX = 14;
const NOT_PRESSABLE = 'button, a, select, input, textarea, summary, [data-nodrag]';

export type Drag = { id: string; from: Side; over: Side | null };
type Press = {
   id: string;
   from: Side;
   pointerId: number;
   mouse: boolean;
   grip: boolean;
   x0: number;
   y0: number;
   x: number;
   y: number;
   lifted: boolean;
   moved: boolean;
   timer: number | null;
};

export function useSortDrag({
   root,
   onDrop,
   onPutDown
}: {
   root: RefObject<HTMLElement | null>;
   onDrop: (id: string, from: Side, to: Side) => void;
   /** The name was lifted and went back to where it was. */
   onPutDown: (id: string) => void;
}) {
   const [drag, setDrag] = useState<Drag | null>(null);
   const press = useRef<Press | null>(null);
   const ghost = useRef<HTMLDivElement | null>(null);
   const quietClickUntil = useRef(0);
   const stop = useRef<() => void>(() => undefined);
   const handlers = useRef({ onDrop, onPutDown });
   handlers.current = { onDrop, onPutDown };

   const place = useCallback(() => {
      const p = press.current;
      const el = ghost.current;
      if (!p || !el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // Under a finger the copy would be hidden, so it rides above it.
      const x = Math.min(Math.max(8, p.mouse ? p.x - 28 : p.x - w / 2), window.innerWidth - w - 8);
      const y = Math.max(8, p.mouse ? p.y - h / 2 : p.y - h - 26);
      el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
   }, []);

   const sideAt = useCallback(
      (x: number, y: number): Side | null => {
         let best: { side: Side; far: number } | null = null;
         for (const el of root.current?.querySelectorAll<HTMLElement>('[data-drop]') ?? []) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const far = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
            if (far <= NEAR_PX && (!best || far < best.far)) best = { side: el.dataset.drop as Side, far };
         }
         return best?.side ?? null;
      },
      [root]
   );

   const end = useCallback(
      (how: 'drop' | 'cancel') => {
         const p = press.current;
         if (!p) return;
         if (p.timer !== null) window.clearTimeout(p.timer);
         stop.current();
         press.current = null;
         if (!p.lifted) return;
         // The click that follows a drag must not open the card.
         quietClickUntil.current = Date.now() + 100;
         document.documentElement.removeAttribute('data-sb-dragging');
         setDrag(null);
         const to = how === 'drop' ? sideAt(p.x, p.y) : null;
         if (to && to !== p.from) handlers.current.onDrop(p.id, p.from, to);
         else if (p.moved) handlers.current.onPutDown(p.id);
      },
      [sideAt]
   );

   const lift = useCallback(() => {
      const p = press.current;
      if (!p || p.lifted) return;
      p.lifted = true;
      if (p.timer !== null) window.clearTimeout(p.timer);
      p.timer = null;
      if (!p.mouse) navigator.vibrate?.(8);
      window.getSelection()?.removeAllRanges();
      document.documentElement.setAttribute('data-sb-dragging', '');
      setDrag({ id: p.id, from: p.from, over: null });
   }, []);

   // The copy is drawn after the lift: put it under the pointer before it is seen.
   const ghostRef = useCallback(
      (el: HTMLDivElement | null) => {
         ghost.current = el;
         place();
      },
      [place]
   );

   const start = useCallback(
      (e: ReactPointerEvent<HTMLElement>, id: string, from: Side) => {
         // A second finger while one is down ends the drag.
         if (press.current) return end('cancel');
         if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
         const target = e.target as HTMLElement;
         const grip = Boolean(target.closest('[data-grip]'));
         if (!grip && target.closest(NOT_PRESSABLE)) return;
         const mouse = e.pointerType === 'mouse';
         const p: Press = {
            id,
            from,
            pointerId: e.pointerId,
            mouse,
            grip,
            x0: e.clientX,
            y0: e.clientY,
            x: e.clientX,
            y: e.clientY,
            lifted: false,
            moved: false,
            timer: null
         };
         press.current = p;
         if (!mouse) p.timer = window.setTimeout(lift, grip ? GRIP_HOLD_MS : HOLD_MS);

         const move = (ev: PointerEvent) => {
            if (ev.pointerId !== p.pointerId) return;
            p.x = ev.clientX;
            p.y = ev.clientY;
            const far = Math.hypot(p.x - p.x0, p.y - p.y0);
            if (!p.lifted) {
               if (mouse ? far > MOUSE_PX : grip && far > 3) lift();
               else if (!mouse && far > SCROLL_PX) return end('cancel');
               if (!p.lifted) return;
            }
            if (far > SCROLL_PX) p.moved = true;
            place();
            const over = sideAt(p.x, p.y);
            setDrag((d) => (d && d.over !== over ? { ...d, over } : d));
         };
         const up = (ev: PointerEvent) => {
            if (ev.pointerId !== p.pointerId) return;
            p.x = ev.clientX;
            p.y = ev.clientY;
            end('drop');
         };
         const cancel = (ev: PointerEvent) => ev.pointerId === p.pointerId && end('cancel');
         const other = (ev: PointerEvent) => ev.pointerId !== p.pointerId && end('cancel');
         const key = (ev: KeyboardEvent) => ev.key === 'Escape' && end('cancel');
         const away = () => end('cancel');
         window.addEventListener('pointermove', move);
         window.addEventListener('pointerup', up);
         window.addEventListener('pointercancel', cancel);
         window.addEventListener('pointerdown', other, true);
         window.addEventListener('keydown', key);
         window.addEventListener('blur', away);
         stop.current = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('pointerdown', other, true);
            window.removeEventListener('keydown', key);
            window.removeEventListener('blur', away);
         };
      },
      [end, lift, place, sideAt]
   );

   useEffect(() => {
      const el = root.current;
      if (!el) return;
      // Once a name is lifted the finger must not scroll the page. This only works from a listener that is not passive
      // and was there before the touch began, so it is added once, not when the drag starts.
      const hold = (ev: TouchEvent) => {
         if (!press.current?.lifted) return;
         if (ev.touches.length > 1) end('cancel');
         else if (ev.cancelable) ev.preventDefault();
      };
      el.addEventListener('touchmove', hold, { passive: false });
      return () => {
         el.removeEventListener('touchmove', hold);
         end('cancel');
      };
   }, [root, end]);

   /** True for the click that ends a drag. */
   const wasDrag = useCallback(() => Date.now() < quietClickUntil.current, []);

   return { drag, ghostRef, start, wasDrag };
}

import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';

import { SLIDE, type SlideEnd } from '@/components/slide/slideMath';

export type SlidePhase = 'rest' | 'drag' | 'back' | 'in' | 'dip';
/** Where the thing under the thumb is, seen from its place, and whether letting go here sends. */
export type SlideSpot = { x: number; y: number; near: boolean; lost?: boolean };

/**
 * What every slide and drop shares (SlideToSend, SlideAcross, DropToSend): the thing follows the thumb, let go in the
 * right place = `onGo` runs once and the control is locked in the same moment, anywhere else = it goes back and nothing
 * happens. It opens again when `onGo` is over and the screen is still here. Three tries that did not send: `showButton`.
 */
export function useSlideGo<T extends HTMLElement = HTMLDivElement>({
   busy = false,
   disabled = false,
   follow,
   onGo,
   onTry
}: {
   busy?: boolean;
   disabled?: boolean;
   /** The thumb moved this far: where the thing goes. */
   follow: (dx: number, dy: number) => SlideSpot;
   onGo: () => unknown;
   onTry?: (end: SlideEnd) => void;
}) {
   const thing = useRef<T>(null);
   const from = useRef<{ id: number; x: number; y: number } | null>(null);
   const spot = useRef<SlideSpot>({ x: 0, y: 0, near: false });
   const locked = useRef(false);
   const alive = useRef(true);
   const [phase, setPhase] = useState<SlidePhase>('rest');
   const [near, setNear] = useState(false);
   const [misses, setMisses] = useState(0);
   const off = disabled || busy;

   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
      };
   }, []);

   const place = (at: SlideSpot) => {
      spot.current = at;
      if (!thing.current) return;
      const x = at.x ? `translateX(${at.x}px)` : '';
      const y = at.y ? `translateY(${at.y}px)` : '';
      thing.current.style.transform = [x, y].filter(Boolean).join(' ');
   };
   const home = () => {
      place({ x: 0, y: 0, near: false });
      setNear(false);
   };

   const go = useCallback((): boolean => {
      // A ref, not state: a second tap in the same moment already finds it closed.
      if (locked.current || disabled || busy) return false;
      locked.current = true;
      setPhase('in');
      const open = () => {
         locked.current = false;
         if (!alive.current) return;
         home();
         setPhase('back');
      };
      let sent: unknown;
      try {
         sent = onGo();
      } catch (error) {
         open();
         throw error;
      }
      void Promise.resolve(sent).then(open, open);
      return true;
   }, [busy, disabled, onGo]);

   const missed = (how: SlideEnd) => {
      home();
      setPhase(how === 'tap' ? 'dip' : 'back');
      setMisses((n) => n + 1);
   };

   const end = (event: PointerEvent<T>, cancelled = false) => {
      if (!from.current || from.current.id !== event.pointerId) return;
      from.current = null;
      const { near: there, x, y } = spot.current;
      const how: SlideEnd = cancelled ? 'early' : there ? 'go' : Math.hypot(x, y) < SLIDE.tapSlop ? 'tap' : 'early';
      onTry?.(how);
      // Not allowed any more while the thumb was down (the balance changed): back, like letting go early.
      if (how === 'go' && go()) return;
      missed(how);
   };

   const start = (event: PointerEvent<T>) => {
      if (off || locked.current || from.current || !event.isPrimary) return;
      from.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setPhase('drag');
   };

   const move = (event: PointerEvent<T>) => {
      const at = from.current;
      if (!at || at.id !== event.pointerId) return;
      const next = follow(event.clientX - at.x, event.clientY - at.y);
      if (next.lost) {
         end(event, true);
         return;
      }
      place(next);
      setNear(next.near);
   };

   /** A tap beside the thing (on the words, on the place it goes to): it shows the way, and counts as a try. */
   const tapBeside = () => {
      if (off || locked.current || from.current) return;
      onTry?.('tap');
      missed('tap');
   };

   return {
      dragging: () => from.current !== null,
      go,
      inside: phase === 'in' || busy,
      near,
      off,
      phase,
      showButton: misses >= SLIDE.triesBeforeButton,
      tapBeside,
      thing,
      hold: {
         onAnimationEnd: () => setPhase('rest'),
         onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
         onPointerCancel: (event: PointerEvent<T>) => end(event, true),
         onPointerDown: start,
         onPointerMove: move,
         onPointerUp: (event: PointerEvent<T>) => end(event)
      }
   };
}

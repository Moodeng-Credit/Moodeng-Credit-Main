import { useEffect, useRef, useState } from 'react';

import { DIAL_MOVE_MS, moveFrame } from '@/components/limitDial/limitDialMath';

const reducedMotion = (): boolean =>
   typeof window === 'undefined' ||
   typeof window.matchMedia !== 'function' ||
   window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type DialValue = { available: number; limit: number };

/**
 * The dial's numbers. The first value shows at once (no draw-in on load); a later change moves there in half a
 * second, line and number together. With reduced motion it jumps.
 */
export function useDialMove(value: DialValue): DialValue & { from: DialValue } {
   const { available, limit } = value;
   const [shown, setShown] = useState<DialValue>(value);
   const current = useRef<DialValue>(value);
   const [from, setFrom] = useState<DialValue>(value);
   useEffect(() => {
      const start = current.current;
      if (start.available === available && start.limit === limit) return;
      const show = (next: DialValue) => {
         current.current = next;
         setShown(next);
      };
      setFrom(start);
      if (reducedMotion()) {
         show({ available, limit });
         return;
      }
      let frame = 0;
      let startedAt: number | null = null;
      const tick = (now: number) => {
         startedAt ??= now;
         const t = now - startedAt;
         show({ available: moveFrame(t, start.available, available), limit: moveFrame(t, start.limit, limit) });
         if (t < DIAL_MOVE_MS) frame = window.requestAnimationFrame(tick);
      };
      frame = window.requestAnimationFrame(tick);
      return () => window.cancelAnimationFrame(frame);
   }, [available, limit]);
   return { ...shown, from };
}

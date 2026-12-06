import { type PointerEvent, useRef, useState } from 'react';

/**
 * One-slide-at-a-time swipe (from the "Before you repay" carousel): drag left / right more than 60px to move one
 * slide. A drag that starts on a button is left to the button. `onChange` runs only when the slide changes.
 */
export function useSwipeIndex(count: number, onChange?: (next: number) => void) {
   const [index, setIndex] = useState(0);
   const [dragX, setDragX] = useState(0);
   const dragStart = useRef<number | null>(null);

   const goTo = (next: number) => {
      const clamped = Math.max(0, Math.min(count - 1, next));
      if (clamped !== index) onChange?.(clamped);
      setIndex(clamped);
   };

   const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest('button')) return;
      dragStart.current = event.clientX;
      event.currentTarget.setPointerCapture(event.pointerId);
   };
   const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
      if (dragStart.current == null) return;
      setDragX(event.clientX - dragStart.current);
   };
   const onPointerEnd = () => {
      if (dragStart.current == null) return;
      dragStart.current = null;
      if (dragX < -60) goTo(index + 1);
      else if (dragX > 60) goTo(index - 1);
      setDragX(0);
   };

   return {
      index,
      goTo,
      dragX,
      /** Read at render: true while a finger is down (no transition then). */
      dragging: dragStart.current != null,
      handlers: { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd }
   };
}

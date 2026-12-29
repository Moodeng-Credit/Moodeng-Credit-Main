import { useLayoutEffect, useState } from 'react';

// The left column of the call sheet stays in view between the header and the bar with the decision buttons. Both change height
// (a long name, a second line, no bar at all), so they are measured: with a fixed number the bar lay over the foot of the
// paper window, where "Show labels" and the page arrows are.

/** Refs for the sheet, its header and its bottom bar. The sheet gets `--sheet-head` and `--sheet-foot`, in pixels. */
export function useBarRoom() {
   const [sheet, setSheet] = useState<HTMLElement | null>(null);
   const [head, setHead] = useState<HTMLElement | null>(null);
   const [foot, setFoot] = useState<HTMLElement | null>(null);
   useLayoutEffect(() => {
      if (!sheet) return undefined;
      const measure = () => {
         sheet.style.setProperty('--sheet-head', `${head?.offsetHeight ?? 0}px`);
         sheet.style.setProperty('--sheet-foot', `${foot?.offsetHeight ?? 0}px`);
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const sizes = new ResizeObserver(measure);
      if (head) sizes.observe(head);
      if (foot) sizes.observe(foot);
      return () => sizes.disconnect();
   }, [sheet, head, foot]);
   return { setSheet, setHead, setFoot };
}

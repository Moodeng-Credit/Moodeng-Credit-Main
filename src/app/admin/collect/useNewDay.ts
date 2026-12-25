import { useEffect, useRef } from 'react';

import { manilaToday } from '@/lib/callQueue';

/** Runs `onNewDay` when the day changes in Manila while the page is open: a loan can become late without any change. */
export function useNewDay(onNewDay: () => unknown): void {
   const latest = useRef(onNewDay);
   latest.current = onNewDay;
   useEffect(() => {
      let day = manilaToday(new Date());
      const timer = window.setInterval(() => {
         const today = manilaToday(new Date());
         if (today === day) return;
         day = today;
         latest.current();
      }, 60_000);
      return () => window.clearInterval(timer);
   }, []);
}

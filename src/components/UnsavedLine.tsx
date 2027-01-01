import { useEffect, useState } from 'react';

import { useUnsaved } from '@/lib/keptSaves';

/** A short hiccup says nothing: only when an answer has been waiting this long. */
const SHOW_AFTER_MS = 2500;

/** No signal: their answer is still on this phone and goes out by itself (keptSaves.ts). Renders nothing otherwise. */
export function UnsavedLine() {
   const unsaved = useUnsaved();
   const [show, setShow] = useState(false);
   useEffect(() => {
      if (!unsaved) {
         setShow(false);
         return undefined;
      }
      const timer = window.setTimeout(() => setShow(true), SHOW_AFTER_MS);
      return () => window.clearTimeout(timer);
   }, [unsaved]);
   if (!show) return null;
   return (
      <p
         className="sticky top-2 z-40 rounded-[14px] border border-[#f0d9a8] bg-[#fff6e0] px-4 py-2.5 text-[14px] font-semibold leading-[19px] text-[#7a4b00] dark:border-[#5a4520] dark:bg-[#2e2512] dark:text-[#ffd79a]"
         data-testid="unsaved-line"
         role="status"
      >
         No signal. Keep this page open: your answer goes out by itself.
      </p>
   );
}

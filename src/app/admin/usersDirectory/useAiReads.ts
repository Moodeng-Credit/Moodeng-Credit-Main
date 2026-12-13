import { useEffect, useRef, useState } from 'react';

import { type AiRead, listAiReads } from '@/app/admin/scorecard/aiReads';

/**
 * Everyone's AI read for the Users list (public.borrower_ai_reads), read once the first time the tab shows. A failed
 * read is an empty map: the rows then show what the list already knows.
 */
export function useAiReads(active: boolean): ReadonlyMap<string, AiRead> {
   const [reads, setReads] = useState<ReadonlyMap<string, AiRead>>(() => new Map());
   const asked = useRef(false);
   const mounted = useRef(true);

   useEffect(() => {
      mounted.current = true;
      return () => {
         mounted.current = false;
      };
   }, []);

   useEffect(() => {
      if (!active || asked.current) return;
      asked.current = true;
      void listAiReads().then((map) => {
         if (mounted.current) setReads(map);
      });
   }, [active]);

   return reads;
}

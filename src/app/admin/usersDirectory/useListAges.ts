import { useEffect, useRef, useState } from 'react';

import { type ListAge, listAges } from '@/app/admin/usersDirectory/listAges';

/** Everyone's age for the Users list, read once the first time the tab shows. A failed read shows no ages. */
export function useListAges(active: boolean): ReadonlyMap<string, ListAge> {
   const [ages, setAges] = useState<ReadonlyMap<string, ListAge>>(() => new Map());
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
      void listAges().then((map) => {
         if (mounted.current) setAges(map);
      });
   }, [active]);

   return ages;
}

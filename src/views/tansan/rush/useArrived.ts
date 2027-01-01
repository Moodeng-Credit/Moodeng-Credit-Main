// For pictures shown by CSS, which cannot say themselves that they are there.
import { useEffect, useState } from 'react';

import { img } from '@/views/tansan/render/draw';

/** True once this picture can be shown. It is asked for while `go`. */
export function useArrived(name: string, go = true): boolean {
   const [here, setHere] = useState(false);
   useEffect(() => {
      if (!go) return;
      const i = img(name);
      if (!i) return;
      const on = () => setHere(true);
      if (i.complete && i.naturalWidth > 0) {
         on();
         return;
      }
      i.addEventListener('load', on);
      return () => i.removeEventListener('load', on);
   }, [name, go]);
   return here;
}

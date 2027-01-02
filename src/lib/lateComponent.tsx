import { type ComponentType, useEffect, useState } from 'react';

import { loadWithRetry } from '@/lib/lazyPage';

export type LateComponent<P extends object> = ComponentType<P> & { preload: () => Promise<void> };

/**
 * Something that lies over the page and that only some people get: a card, a window, a check without a picture. It comes from a file of its own,
 * and shows nothing until that is in. So the page under it never waits for it, and goes on without it when the file does not load (the next page
 * asks again). For a page use lazyPage. Call preload() as soon as it is known that this person may need it: then it is there in time.
 */
export function lateComponent<P extends object>(load: () => Promise<ComponentType<P>>): LateComponent<P> {
   let ready: ComponentType<P> | null = null;
   let pending: Promise<ComponentType<P>> | null = null;
   const fetchIt = () =>
      (pending ??= loadWithRetry(load).then(
         (loaded) => (ready = loaded),
         (error: unknown) => {
            pending = null;
            throw error;
         }
      ));

   function Late(props: P) {
      const [shown, setShown] = useState<ComponentType<P> | null>(() => ready);
      useEffect(() => {
         if (shown) return undefined;
         let gone = false;
         fetchIt().then(
            (loaded) => {
               if (!gone) setShown(() => loaded);
            },
            () => undefined
         );
         return () => {
            gone = true;
         };
      }, [shown]);
      const Shown = shown;
      return Shown ? <Shown {...props} /> : null;
   }
   Late.preload = () =>
      fetchIt().then(
         () => undefined,
         () => undefined
      );
   return Late;
}

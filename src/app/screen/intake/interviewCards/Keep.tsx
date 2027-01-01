import { type ComponentType, createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';

/**
 * The answers under Moodeng's words, while she is still saying them: they are there from the first moment and take their room, only nobody
 * sees, taps or hears them yet. Before 2027-01-03 they were put in when she was done, and the whole picture above jumped up by half a screen
 * on every question (CLS 0.16 on a phone). When she is done they show and rise as before.
 */
export default function Keep({ waiting, children }: { waiting: boolean; children: ReactNode }) {
   const box = useRef<HTMLDivElement>(null);
   const waited = useRef(waiting);
   useLayoutEffect(() => {
      // A hidden field can't take the cursor: it gets it now, as it did when it was put in at this moment.
      if (waited.current && !waiting) box.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
      waited.current = waiting;
   }, [waiting]);
   return (
      <div className="keep" data-wait={waiting ? '1' : undefined} inert={waiting} ref={box}>
         {children}
      </div>
   );
}

const ShowNow = createContext<(on: boolean) => void>(() => undefined);
/** A card that has something to show also while she speaks (a recording runs, pages are on the desk) says so here. */
export function useShowNow(on: boolean): void {
   const show = useContext(ShowNow);
   useLayoutEffect(() => show(on), [on, show]);
}
/** A card that waits for her words: `said` false = its room is kept and nothing of it is seen. */
export function kept<P extends { said?: boolean }>(View: ComponentType<P>) {
   return function Kept(props: P) {
      const [now, setNow] = useState(false);
      return (
         <ShowNow value={setNow}>
            <Keep waiting={!props.said && !now}>
               <View {...props} />
            </Keep>
         </ShowNow>
      );
   };
}

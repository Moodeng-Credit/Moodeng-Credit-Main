import type { CSSProperties } from 'react';

import '@/components/creditRecord/recordSeal.css';

import { SEAL_PATH, TICK_PATH } from '@/lib/creditRecord';

// The stamp of the credit record, the same object on the shared page and in the app:
// a yellow seal with a tick = on time, an outlined seal with the word "Late" = late, a dashed outline = not yet.
// The meaning is always carried by the tick or the word, never by colour alone.

export type SealKind = 'on_time' | 'late' | 'empty';

/** `size` in px; leave it out to let the place it sits in set `--crs-size` (the page grows it on wide screens). */
export default function RecordSeal({ kind, size, tilt = 0 }: { kind: SealKind; size?: number; tilt?: number }) {
   const style = {
      ...(size ? { '--crs-size': `${size}px` } : {}),
      ...(tilt && kind !== 'empty' ? { transform: `rotate(${tilt}deg)` } : {})
   } as CSSProperties;
   const className = kind === 'late' ? 'crs crs--late' : kind === 'empty' ? 'crs crs--empty' : 'crs';
   return (
      <span aria-hidden="true" className={className} style={style}>
         <svg className="crs-bg" viewBox="-3 -3 54 54" focusable="false">
            <path d={SEAL_PATH} />
         </svg>
         {kind === 'late' ? <b>Late</b> : null}
         {kind === 'on_time' ? (
            <svg className="crs-tick" viewBox="0 0 24 24" focusable="false">
               <path d={TICK_PATH} fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
         ) : null}
      </span>
   );
}

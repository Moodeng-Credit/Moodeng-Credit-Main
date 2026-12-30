import { type CSSProperties, useRef } from 'react';

import { chipStarts } from '@/components/guide/guideChips';
import '@/components/guide/guideShot.css';
import { useGuidePlaying } from '@/components/guide/useGuidePlaying';
import { useFilmStill } from '@/components/waiting/filmLoad';

// The tap path's chips are the other app's own button names, which stay as that app shows them. These are what to do.
const PATH_ACTION = /^(paste|confirm)\b/i;

/** "GCash → GCrypto → Top Up" as chips that light up in order. */
export default function GuidePath({ path }: { path: string }) {
   const ref = useRef<HTMLDivElement>(null);
   const still = useFilmStill();
   const playing = useGuidePlaying(ref, !still);
   const parts = path.split('→');
   const starts = chipStarts(parts.length);

   return (
      <div ref={ref} className="flex flex-wrap items-center gap-1.5 rounded-[14px] bg-[#fff6dc] p-3 dark:bg-[#2a220f]">
         {parts.map((part, i) => {
            const last = i === parts.length - 1;
            const lit = still ? '' : ` guide-chip${last ? ' guide-chip-last' : ''}${playing ? '' : ' guide-paw-paused'}`;
            return (
               <span key={parts.slice(0, i + 1).join('→')} className="inline-flex items-center gap-1.5">
                  <span
                     className={`rounded-[8px] bg-white px-2 py-1 text-[14px] font-bold text-[#4a2a00] shadow-[0_1px_0_#ecdfb8] dark:bg-[#1a1524] dark:text-[#ffd36b]${lit}`}
                     style={still ? undefined : ({ '--chip-start': `${starts[i]}s` } as CSSProperties)}
                     data-i18n-skip={PATH_ACTION.test(part.trim()) ? undefined : ''}
                  >
                     {part.trim()}
                  </span>
                  {last ? null : <span className="text-[14px] font-bold text-[#b08a2e]">→</span>}
               </span>
            );
         })}
      </div>
   );
}

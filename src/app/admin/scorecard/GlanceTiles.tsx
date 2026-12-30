import { useRef } from 'react';

import { Peso } from '@/app/admin/bento/Bento';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import type { EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import type { GlanceTile } from '@/app/admin/scorecard/glance';
import { unbroken } from '@/app/admin/scorecard/householdBudget';
import '@/app/admin/scorecard/tiles.css';

// Four figures on top of the call sheet's left side (glance.ts): the label, the figure, one quiet line. The pay is the dark
// one; butter only on what needs a question. A press goes to the row it is from.

const KEYS = ['pay', 'left', 'who', 'betting'] as const satisfies ReadonlyArray<GlanceTile['key']>;
const ART: Record<GlanceTile['key'], BentoIconName> = { pay: 'pay', left: 'piggy', who: 'family', betting: 'dice' };
const toneOf = (key: GlanceTile['key'], warn = false) => (key === 'pay' ? 'nori' : warn ? 'butter' : 'rice');

export function GlanceTiles({ tiles, onGo }: { tiles: GlanceTile[] | null; onGo: (row: EvidenceKey) => void }) {
   /** They fade in where the grey lines were; there from the start, they do not. */
   const waited = useRef(!tiles);
   if (!tiles)
      return (
         <div
            aria-busy="true"
            aria-label="Loading the main figures"
            className="ev-tiles"
            data-glance=""
            data-testid="glance-loading"
            role="group"
         >
            {KEYS.map((key) => (
               <div className="ev-tile" data-tone="rice" key={key}>
                  {/* The same three lines and a picture of the same size, so nothing moves when the figures come. */}
                  <div className="animate-pulse motion-reduce:animate-none">
                     <p className="ev-name">
                        <span className="ev-wait h-3 w-20" />
                        <img
                           alt=""
                           aria-hidden="true"
                           className="ev-art ev-hold"
                           height={30}
                           src="/icons/bento/move-wait.webp"
                           width={30}
                        />
                     </p>
                     <p className="ev-fig-row">
                        <span className="ev-fig">
                           {'\u00a0'}
                           <span className="ev-wait h-4 w-24" />
                        </span>
                     </p>
                     <p className="ev-note">
                        {'\u00a0'}
                        <span className="ev-wait h-3 w-28" />
                     </p>
                  </div>
               </div>
            ))}
         </div>
      );
   return (
      <div aria-label="The main figures" className="ev-tiles" data-glance="" data-testid="glance" role="group">
         {tiles.map((t) => (
            <button
               className={waited.current ? 'ev-tile ev-came' : 'ev-tile'}
               data-tile={t.key}
               data-tone={toneOf(t.key, t.warn)}
               data-warn={t.warn || undefined}
               key={t.key}
               onClick={() => onGo(t.row)}
               type="button"
            >
               <span className="ev-name">
                  {t.label}
                  <BentoIcon className="ev-art" name={ART[t.key]} size={30} />
               </span>
               <span className="ev-fig-row">
                  <span className="ev-fig">
                     {/* A range is longer: a little smaller, so it stays clear of the picture. */}
                     <span className={/₱.* to /.test(t.value) ? 'text-[17px]' : undefined}>
                        <Peso>{unbroken(t.value)}</Peso>
                     </span>
                  </span>
               </span>
               <span className="ev-note">{t.line}</span>
            </button>
         ))}
      </div>
   );
}

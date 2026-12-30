import { type CSSProperties, useRef } from 'react';

import '@/components/guide/guideShot.css';
import { GUIDE_SPOTS, STILL_SHARE } from '@/components/guide/guideSpots';
import { useGuidePlaying } from '@/components/guide/useGuidePlaying';
import { useFilmStill } from '@/components/waiting/filmLoad';

type Props = {
   src: string;
   alt: string;
   /** The frame around the picture (border, rounding). */
   className?: string;
   loading?: 'lazy';
   /** The step they are on: only this picture shows the paw. */
   active: boolean;
};

/** A guide screenshot. Moodeng's paw taps the button that the screenshot marks (guideSpots.ts). */
export default function GuideShot({ src, alt, className = '', loading, active }: Props) {
   const ref = useRef<HTMLDivElement>(null);
   const still = useFilmStill();
   const spot = active ? GUIDE_SPOTS[src] : undefined;
   const playing = useGuidePlaying(ref, Boolean(spot) && !still);
   const dx = spot ? spot.rest.x - spot.x : 0;
   const dy = spot ? spot.rest.y - spot.y : 0;
   const share = still ? STILL_SHARE : 1;
   const mode = still ? 'guide-paw-still' : playing ? 'guide-paw-moving' : 'guide-paw-moving guide-paw-paused';

   return (
      <div ref={ref} className={`relative overflow-hidden ${className}`}>
         <img src={src} alt={alt} loading={loading} className="block w-full" draggable={false} />
         {spot ? (
            <div
               aria-hidden="true"
               className={`guide-paw ${mode}`}
               style={
                  {
                     '--spot-x': `${spot.x}%`,
                     '--spot-y': `${spot.y}%`,
                     '--rest-x': `${Number((dx * share).toFixed(2))}%`,
                     '--rest-y': `${Number((dy * share).toFixed(2))}%`
                  } as CSSProperties
               }
            >
               <span className="guide-paw-ring" />
               <span className="guide-paw-travel">
                  <span className="guide-paw-picture" />
               </span>
            </div>
         ) : null}
      </div>
   );
}

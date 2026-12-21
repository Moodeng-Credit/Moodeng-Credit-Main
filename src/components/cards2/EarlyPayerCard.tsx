import { useRef, useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import { usd } from '@/components/cards2/copy';
import { Cards2Card, MoodengPose, PaintedHeader, PriceTag, PurpleButton, usePlayOnce } from '@/components/cards2/primitives';

// C1 "You paid early!" (cards v2): the Early Payer medal in Moodeng's paws (the achievement) and the price tag
// with what it is worth (the server's earned amount, EarlyPayerMedal earnedJustNow). Plays once when seen.
// "Nice" closes it.

const BUNTING = ['#ff9f6e', '#ffd34d', '#6b55f7', '#5ec99a', '#ff7fb0'];

export default function EarlyPayerCard({ amount, copy, className = '' }: { amount: number; copy: Cards2Copy; className?: string }) {
   const ref = useRef<HTMLElement | null>(null);
   const on = usePlayOnce(ref);
   const [closed, setClosed] = useState(false);
   if (closed || !(amount > 0)) return null;
   return (
      <div className={`w-full ${className}`}>
         <Cards2Card cardRef={ref} theme="badge" on={on} className="medalc" aria-label={copy.medalName} data-testid="early-payer-medal">
            <PaintedHeader bg="bg-badge" title={copy.paidEarly}>
               <svg className="bunt" viewBox="0 0 370 46" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M-4 4C90 30 280 30 374 4" fill="none" stroke="#7a5a2e" strokeWidth="1.5" />
                  {Array.from({ length: 12 }, (_, index) => {
                     const x = 8 + index * 30;
                     const y = 7 + Math.round(20 * Math.sin((Math.PI * (index + 0.5)) / 12));
                     return <path key={index} d={`M${x} ${y}l16 0l-8 18z`} fill={BUNTING[index % BUNTING.length]} />;
                  })}
               </svg>
               <span className="rays" aria-hidden="true" />
               <MoodengPose pose="h-medal" alt={copy.medalAlt} />
               <span className="spk s1" aria-hidden="true">
                  ✦
               </span>
               <span className="spk s2" aria-hidden="true">
                  ✦
               </span>
               <span className="spk s3" aria-hidden="true">
                  ✦
               </span>
            </PaintedHeader>
            <div className="body">
               <div className="ribbon">
                  <span>{copy.medalName}</span>
               </div>
               <PriceTag big={`−${usd(amount)}`} small={copy.onNextFee} />
               <p className="line sm">{copy.within60}</p>
               <div className="ft">
                  <PurpleButton onClick={() => setClosed(true)} data-testid="cards2-nice">
                     {copy.nice}
                  </PurpleButton>
               </div>
            </div>
         </Cards2Card>
      </div>
   );
}

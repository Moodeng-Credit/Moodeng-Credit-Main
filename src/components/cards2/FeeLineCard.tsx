import { useRef } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import { usePlayOnce } from '@/components/cards2/primitives';

// F1 fee line (cards v2) in "Check your loan": Moodeng the angel shoots a little heart arrow and the fee turns
// from the old amount to the new one, once, when seen (reduced motion: the end state). Amounts are the request
// form's own (FeeDiscountLine discountedFee). The old fee is struck in a quiet grey, never red.

export default function FeeLineCard({
   fee,
   feeToPay,
   off,
   copy,
   format
}: {
   fee: number;
   feeToPay: number;
   off: number;
   copy: Cards2Copy;
   /** The request form's own money format (shortDollars). */
   format: (value: number) => string;
}) {
   const ref = useRef<HTMLDivElement | null>(null);
   const on = usePlayOnce(ref);
   return (
      <div className="c2 mt-1">
         <div
            ref={ref}
            className={`sum disc t-loan${on ? ' on' : ''}`}
            data-testid="fee-discount-line"
            data-state={on ? 'after' : 'before'}
         >
            <div className="rcpt">
               <div className="row fee">
                  <span>{copy.fee}</span>
                  <img src="/cards2/angel-bow.webp" className="angel" alt={copy.angelAlt} draggable={false} />
                  <span className="arrow" aria-hidden="true">
                     <i />♥
                  </span>
                  <span className="offtag">
                     <span>{copy.offEarly(off)}</span>
                  </span>
                  <span className="feev">
                     <s>{format(fee)}</s>
                     <b className="nf" data-testid="fee-discount-new-fee">
                        {format(feeToPay)}
                     </b>
                  </span>
               </div>
            </div>
            <p className="line sm">{copy.discountUsed}</p>
         </div>
      </div>
   );
}

// Card 6: at cash-out, returning borrowers. One line + one tick box; the paste box stays locked until it is ticked.
// GCrypto says "I chose USDC (Base)", PDAX "I chose Base (USDCBASE)". Measures the time before ticking.

import { useRef } from 'react';

import type { BaseApp } from '@/views/baseLessons/networks';
import { useRecorder } from '@/views/baseLessons/recorder';
import { useBaseCopy } from '@/views/baseLessons/ui';

export default function CashOutBaseTick({ app, ticked, onTick }: { app: BaseApp | null; ticked: boolean; onTick: (v: boolean) => void }) {
   const c = useBaseCopy();
   const rec = useRecorder({ kind: 'cashout_tick', where: 'cashout', app, lang: c.lang });
   const once = useRef(false);
   return (
      <div className="bl bl-co" data-i18n-skip="" data-testid="cashout-base-tick">
         <div className="bl-lost">{c.lost}</div>
         <label className="bl-tick">
            <input
               type="checkbox"
               checked={ticked}
               onChange={(e) => {
                  onTick(e.target.checked);
                  if (e.target.checked && !once.current) {
                     once.current = true;
                     rec.finish();
                  }
               }}
            />
            <span>{app === 'PDAX' ? c.iChoseBasePdax : c.iChoseBaseGcrypto}</span>
         </label>
      </div>
   );
}

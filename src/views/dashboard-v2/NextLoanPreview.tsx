import { useState } from 'react';

import { drawLimitSpin } from '@/config/creditTiers';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';

// The real odds (drawLimitSpin), a fresh draw each time, with or without the Shark Chomp +$1.
function SpinPlayground() {
   const [round, setRound] = useState(0);
   const [bonus, setBonus] = useState(false);
   const [limit, setLimit] = useState(15);
   const [draw, setDraw] = useState(() => drawLimitSpin());
   const raise = Math.max(0, Math.min(draw + (bonus ? 1 : 0), 35 - limit));
   const shownBonus = Math.min(bonus ? 1 : 0, raise);
   return (
      <div className="flex flex-col items-center gap-3">
         <LimitSpinWheel
            key={round}
            amount={raise - shownBonus}
            bonus={shownBonus}
            toLimit={limit + raise}
            ceiling={35}
            onDone={() => setLimit(limit + raise)}
         />
         {/* Test controls (dev page only), kept small. */}
         <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] text-[#8a7f99]">
            <button
               className="underline"
               onClick={() => {
                  setDraw(drawLimitSpin());
                  setRound(round + 1);
               }}
               type="button"
            >
               ↻ next loan
            </button>
            <button
               className="underline"
               onClick={() => {
                  setLimit(15);
                  setDraw(drawLimitSpin());
                  setRound(round + 1);
               }}
               type="button"
            >
               reset to $15
            </button>
            <label className="flex items-center gap-1">
               <input checked={bonus} onChange={(e) => setBonus(e.target.checked)} type="checkbox" /> shark bonus
            </label>
         </div>
      </div>
   );
}

/** Dev only (/next-loan-preview): the limit spin with real odds, on a page of its own. */
export default function NextLoanPreview() {
   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] px-5 py-6">
            <section className="rounded-[8px] bg-dv2-card px-2.5 pb-3.5 pt-7">
               <SpinPlayground />
            </section>
         </div>
      </div>
   );
}

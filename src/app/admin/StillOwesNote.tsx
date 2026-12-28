'use client';

import { owesMoney, type OwesState } from '@/app/admin/useStillOwes';

/** On top of every box that asks somebody for papers. Nothing when they owe nothing. */
export default function StillOwesNote({ owes }: { owes: OwesState }) {
   if (owes === 'unknown')
      return (
         <p className="rounded-lg bg-[#fff6e5] p-3 text-[13px] font-semibold text-[#8a5a00]" role="alert">
            We could not check if they still owe us money. Look at their loans before you ask.
         </p>
      );
   if (!owesMoney(owes)) return null;
   return (
      <div className="rounded-lg border border-[#f3b4ae] bg-[#fde8e8] p-3 text-[#b42318]" role="alert">
         <p className="text-[16px] font-bold">{owes.words}</p>
         <p className="mt-0.5 text-[13px]">Not paid back yet. If you ask for papers now, they may think new money is coming.</p>
      </div>
   );
}

'use client';

import { lazy, Suspense, useState } from 'react';

// Admin → Finance → Credit line → "Fee discount reserve" (spec 6k), under the vault loans ("Pay vault" is
// right above it). Closed until someone opens it: the panel itself (wallet libraries, the reserve read on
// Base) only loads then. The panel is src/app/admin/FeeDiscountReserveBody.tsx.
const FeeDiscountReserveBody = lazy(() => import('@/app/admin/FeeDiscountReserveBody'));

const cardClass = 'rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6';

export default function FeeDiscountReserveSection() {
   const [open, setOpen] = useState(false);
   if (!open) {
      return (
         <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3`} data-testid="fee-discount-reserve-closed">
            <div>
               <h2 className="text-xl font-black">Fee discount reserve</h2>
               <p className="mt-1 text-base text-[#a89bb8]">Approve the reserve, see what is left, send waiting top-ups.</p>
            </div>
            <button
               type="button"
               onClick={() => setOpen(true)}
               className="rounded-xl border border-[#8336f0] bg-[#2a1453] px-4 py-2 text-base font-black text-white hover:bg-[#341a63]"
            >
               Open
            </button>
         </div>
      );
   }
   return (
      <Suspense fallback={<div className={cardClass}>Loading…</div>}>
         <FeeDiscountReserveBody />
      </Suspense>
   );
}

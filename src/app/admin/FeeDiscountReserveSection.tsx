'use client';

import { lazy, Suspense } from 'react';

// Money → Credit line → "Fee reserve" (spec 6k). The part is shut until someone opens it, so the panel itself
// (wallet libraries, the reserve read on Base) only loads then. The panel is src/app/admin/FeeDiscountReserveBody.tsx.
const FeeDiscountReserveBody = lazy(() => import('@/app/admin/FeeDiscountReserveBody'));

export default function FeeDiscountReserveSection() {
   return (
      <Suspense
         fallback={
            <p className="money-dim" role="status">
               Loading the reserve
            </p>
         }
      >
         <FeeDiscountReserveBody />
      </Suspense>
   );
}

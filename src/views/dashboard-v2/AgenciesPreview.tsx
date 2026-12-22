import { useEffect, useMemo } from 'react';

import { applyAdminLook } from '@/app/admin/adminLook';
import AgenciesSection from '@/app/admin/AgenciesSection';
import { agencyBoardSample } from '@/lib/agency/adminSample';
import { manilaToday } from '@/lib/creditRecord';

/** Dev only: Admin → Agencies with a made-up board, no account and no calls. */
export default function AgenciesPreview() {
   useEffect(() => applyAdminLook(), []);
   const board = useMemo(() => agencyBoardSample(manilaToday()), []);
   return (
      <main className="min-h-screen bg-[#120429] px-4 py-6 text-white">
         <AgenciesSection preview={board} />
      </main>
   );
}

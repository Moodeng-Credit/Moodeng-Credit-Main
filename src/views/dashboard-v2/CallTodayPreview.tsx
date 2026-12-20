import { useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

import { applyAdminLook } from '@/app/admin/adminLook';
import CallTodaySection from '@/app/admin/CallTodaySection';
import { previewCallRows } from '@/lib/callQueue';

/**
 * Dev only: the "Call today" page with made-up people, no account and no calls. ?state=rows (default) | empty | off,
 * &reached=1 opens the "Reached" sheet on the first row.
 */
export default function CallTodayPreview() {
   const [params] = useSearchParams();
   useEffect(() => applyAdminLook(), []);
   const now = new Date();
   const kind = params.get('state');
   const state =
      kind === 'off'
         ? { allowed: true, on: false, rows: [] }
         : kind === 'empty'
           ? { allowed: true, on: true, rows: [] }
           : { allowed: true, on: true, rows: previewCallRows(now) };
   return (
      <main className="min-h-screen bg-[#0d0320] px-4 py-6 text-white">
         <CallTodaySection preview={{ state, now, reachedFor: params.get('reached') === '1' ? state.rows[0]?.loan_id : undefined }} />
      </main>
   );
}

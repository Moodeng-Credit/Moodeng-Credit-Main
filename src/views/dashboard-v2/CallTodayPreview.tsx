import { useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

import { applyAdminLook } from '@/app/admin/adminLook';
import CallTodaySection from '@/app/admin/CallTodaySection';
import { previewHelperCallRows } from '@/lib/callQueue';

/**
 * Dev only: the "Call today" page with made-up people, no account and no calls. ?state=rows (default) | empty | off,
 * &reached=1 opens the "Reached" sheet on the first row, &undo=1 shows the row just marked "wrong number" with Undo.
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
           : { allowed: true, on: true, rows: previewHelperCallRows(now), over30: 2 };
   return (
      <main className="min-h-screen bg-[#0d0320] px-4 py-6 text-white">
         <CallTodaySection
            preview={{
               state,
               now,
               reachedFor: params.get('reached') === '1' ? state.rows[0]?.loan_id : undefined,
               undoFor: params.get('undo') === '1' ? state.rows.find((r) => r.phone_wrong)?.user_id : undefined
            }}
         />
      </main>
   );
}

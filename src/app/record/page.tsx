import { Suspense, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';

import RecordDocument from '@/components/creditRecord/RecordDocument';
import { useRecordPageHead } from '@/components/creditRecord/useRecordPageHead';

import {
   fetchMyRecord,
   manilaToday,
   MY_RECORD_QUERY_KEY,
   type MyRecord,
   RECORD_COPY,
   type RecordShare,
   toSharedRecord
} from '@/lib/creditRecord';
import { lazyPage } from '@/lib/lazyPage';

// "See all" from the home card: her own credit record exactly as the people she shares it with see it
// (the same sheet as moodeng.app/r/<code>), with "Share my record" under it. Signed-in only. With the
// 'credit_record' switch off, or with nothing to show yet, it goes back to the home screen.
// Preview: /record-preview (sample data, nothing is read or sent).

const ShareRecordSheet = lazyPage(() => import('@/views/dashboard-v2/components/ShareRecordSheet'));

export default function MyRecordPage({ preview }: { preview?: MyRecord }) {
   const real = preview === undefined;
   const navigate = useNavigate();
   const queryClient = useQueryClient();
   const { data, isPending } = useQuery({ queryKey: MY_RECORD_QUERY_KEY, queryFn: fetchMyRecord, enabled: real, staleTime: 5 * 60_000 });
   const [sample, setSample] = useState<MyRecord | undefined>(preview);
   const [open, setOpen] = useState(false);
   useRecordPageHead('My record | Moodeng Credit');

   if (real && isPending) return <main className="rp" data-i18n-skip aria-busy="true" />;
   const mine = real ? (data ?? null) : (sample ?? null);
   const record = mine && mine.record.loansRepaid > 0 ? toSharedRecord(mine, manilaToday()) : null;
   if (!mine || !record) return <Navigate to="/dashboard" replace />;

   const keepShare = (share: RecordShare | null) => {
      if (real) queryClient.setQueryData<MyRecord | null>(MY_RECORD_QUERY_KEY, (current) => (current ? { ...current, share } : current));
      else setSample((current) => (current ? { ...current, share } : current));
   };

   return (
      <main className="rp" data-i18n-skip data-testid="my-record-page">
         <div className="rp-in">
            <button type="button" className="rp-back" onClick={() => navigate(real ? '/dashboard' : '/dashboard-v2-preview?record=shared')}>
               <ArrowLeft className="h-5 w-5" aria-hidden="true" />
               {RECORD_COPY.back}
            </button>
            <RecordDocument record={record} sample={!real} />
            {mine.canShare ? (
               <button type="button" className="rp-act" onClick={() => setOpen(true)} data-testid="my-record-page-share">
                  {RECORD_COPY.share}
               </button>
            ) : null}
         </div>
         {open ? (
            <Suspense fallback={null}>
               <ShareRecordSheet mine={mine} preview={!real} onClose={() => setOpen(false)} onShare={keepShare} />
            </Suspense>
         ) : null}
      </main>
   );
}

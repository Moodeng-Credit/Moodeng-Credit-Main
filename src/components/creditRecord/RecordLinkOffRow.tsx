import { useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';

import { fetchMyRecord, MY_RECORD_QUERY_KEY, type MyRecord, RECORD_COPY, recordLinkText, turnSharingOff } from '@/lib/creditRecord';

// "Turn this link off" where the home screen cannot be reached (George, 2026-12-20: her link keeps working
// while a loan is overdue, and she can still turn it off herself). A borrower with a late loan is held on
// /account-restricted and /repay, so the "My record" card is out of reach; the shared page says she "can turn
// this link off at any time", and this row keeps that true. It renders nothing unless she has a live link
// (so nothing at all while the 'credit_record' switch is off).

export default function RecordLinkOffRow({ preview }: { preview?: MyRecord }) {
   const real = preview === undefined;
   const queryClient = useQueryClient();
   const { data } = useQuery({ queryKey: MY_RECORD_QUERY_KEY, queryFn: fetchMyRecord, enabled: real, staleTime: 5 * 60_000 });
   const [ask, setAsk] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const [gone, setGone] = useState(false);

   // "On" only while the page really shows: a link whose page is down (no active checked ID, or an account
   // blocked for good) shows the neutral line already, so there is nothing to turn off here.
   const mine = real ? (data ?? null) : preview;
   const share = !gone && mine?.idVerified ? mine.share : null;
   if (!share) return null;

   const turnOff = async () => {
      setBusy(true);
      setFailed(false);
      const done = real ? await turnSharingOff() : true;
      setBusy(false);
      if (!done) {
         setFailed(true);
         return;
      }
      setGone(true);
      if (real)
         queryClient.setQueryData<MyRecord | null>(MY_RECORD_QUERY_KEY, (current) => (current ? { ...current, share: null } : current));
   };

   return (
      <section
         className="rounded-[20px] border border-[#ecdfb8] bg-white px-4 py-3 text-[#2b2116] dark:border-[#3a2d4f] dark:bg-[#1b1525] dark:text-[#f5efe3]"
         aria-label={RECORD_COPY.myRecord}
         data-i18n-skip
         data-testid="record-link-off-row"
      >
         <p className="text-[14px] font-semibold leading-5">
            {RECORD_COPY.linkIsOn}
            <span className="block text-[13px] font-medium text-[#7a6a4f] dark:text-[#cfc6e0]">{recordLinkText(share.code)}</span>
         </p>
         {ask ? (
            <>
               <p className="mt-2 text-[14px] font-semibold leading-5 text-[#7a2a1a] dark:text-[#f3c9bf]">{RECORD_COPY.offAsk}</p>
               <div className="mt-2 flex gap-2">
                  <button
                     type="button"
                     onClick={() => void turnOff()}
                     disabled={busy}
                     className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#b60413] py-1 leading-tight text-[15px] font-semibold text-white disabled:opacity-60"
                     data-testid="record-link-off-yes"
                  >
                     {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : null}
                     {RECORD_COPY.offYes}
                  </button>
                  <button
                     type="button"
                     onClick={() => setAsk(false)}
                     disabled={busy}
                     className="min-h-[44px] flex-1 rounded-2xl border-[1.5px] border-[#f3b4a8] py-1 leading-tight text-[15px] font-semibold text-[#7a2a1a] dark:border-[#6b2a1e] dark:text-[#f3c9bf]"
                  >
                     {RECORD_COPY.offNo}
                  </button>
               </div>
            </>
         ) : (
            <button
               type="button"
               onClick={() => setAsk(true)}
               className="-ml-1 mt-1 flex min-h-[44px] items-center px-1 text-[14px] font-bold text-[#b60413] dark:text-[#ff9c94]"
               data-testid="record-link-off"
            >
               {RECORD_COPY.turnOff}
            </button>
         )}
         {failed ? (
            <p role="alert" className="mt-2 text-[14px] font-semibold text-[#b60413] dark:text-[#ff9c94]">
               {RECORD_COPY.failed}
            </p>
         ) : null}
      </section>
   );
}

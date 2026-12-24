import { Suspense, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import posthog from 'posthog-js';
import { useNavigate } from 'react-router-dom';

import RecordSeal from '@/components/creditRecord/RecordSeal';

import {
   fetchMyRecord,
   formatSince,
   formatStampDay,
   latePaymentTitle,
   MY_RECORD_QUERY_KEY,
   type MyRecord,
   overdueLine,
   RECORD_COPY,
   recordSentence,
   type RecordShare,
   sealTilt,
   stampsLabel,
   stampSlots
} from '@/lib/creditRecord';
import { lazyPage } from '@/lib/lazyPage';

// "My record" on the home screen (George + Emma, 2026-12-20; docs/CREDIT_RECORD.md, screens 1, 3 and 4).
// The same sentence and stamps as the page she can share. Three faces of one card:
//   normal                      sentence, the newest six stamps, "Share my record"
//   before the first repayment  six empty slots, "Your record starts with your first repayment."
//   after a late payment        the same card plus one plain box: it is on her record and it stays there
// A loan that is overdue now, or was never paid, is said on the card too: late is never softened or hidden.
//
// Switch: 'credit_record' (off by default). While it is off public.my_credit_record() answers {on:false} and
// this card renders nothing. Words are fixed and English only for now (data-i18n-skip): see the PR.
// Previews: /dashboard-v2-preview?record=1|shared|new|late|overdue|rough|noid.

const ShareRecordSheet = lazyPage(() => import('@/views/dashboard-v2/components/ShareRecordSheet'));

const purple =
   'mt-4 flex h-12 w-full items-center justify-center rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97]';
const notYet =
   'mt-4 flex min-h-12 w-full items-center justify-center rounded-2xl bg-[#f3e8ff] px-4 py-2 text-center text-[15px] font-semibold text-[#70617f] dark:bg-[#2a2140] dark:text-[#cfc6e0]';
const warnBox =
   'mt-3 rounded-[14px] bg-[#fff8e1] px-3.5 py-3 text-[13.5px] font-semibold leading-[19px] text-[#6b3200] dark:bg-[#2a2210] dark:text-[#e8d9a8]';
const warnTitle = 'block text-[#a24a00] dark:text-[#ffe27a]';

export default function MyRecordCard({ className = '', preview }: { className?: string; preview?: MyRecord }) {
   const real = preview === undefined;
   const navigate = useNavigate();
   const queryClient = useQueryClient();
   const { data } = useQuery({ queryKey: MY_RECORD_QUERY_KEY, queryFn: fetchMyRecord, enabled: real, staleTime: 5 * 60_000 });
   const [sample, setSample] = useState<MyRecord | undefined>(preview);
   const [open, setOpen] = useState(false);

   const mine = real ? (data ?? null) : (sample ?? null);
   if (!mine) return null;

   const { record } = mine;
   const hasRepaid = record.loansRepaid > 0;
   const say = recordSentence(record);
   const since = formatSince(record.buildingSince);
   const lateTitle = latePaymentTitle(record.stamps);
   const overdue = record.overdueNow > 0 ? overdueLine(record.overdueDays) : null;
   // "See all" opens the page as others see it, which needs her checked name.
   const canSeeAll = hasRepaid && Boolean(mine.nameShort);

   const keepShare = (share: RecordShare | null) => {
      if (real) queryClient.setQueryData<MyRecord | null>(MY_RECORD_QUERY_KEY, (current) => (current ? { ...current, share } : current));
      else setSample((current) => (current ? { ...current, share } : current));
   };
   const openSheet = () => {
      if (real) posthog.capture('credit_record_share_opened', { shared: Boolean(mine.share) });
      setOpen(true);
   };

   return (
      <section
         className={`rounded-[20px] bg-white p-4 text-[#040033] shadow-[var(--dv2-shadow)] dark:bg-dv2-card dark:text-[#f5f0ff] ${className}`}
         aria-labelledby="my-record-title"
         data-i18n-skip
         data-testid="my-record-card"
      >
         <div className="flex items-center justify-between gap-3">
            <h2 id="my-record-title" className="text-[13px] font-bold leading-5 text-[#70617f] dark:text-[#cfc6e0]">
               {RECORD_COPY.myRecord}
            </h2>
            {canSeeAll ? (
               <button
                  type="button"
                  onClick={() => navigate(real ? '/record' : '/record-preview')}
                  className="-my-3 -mr-2 flex min-h-[44px] items-center px-2 text-[13px] font-bold text-[#6010d2] dark:text-[#b4a6ff]"
                  data-testid="my-record-see-all"
               >
                  {RECORD_COPY.seeAll}
               </button>
            ) : null}
         </div>

         <p className="mt-2 text-balance text-[23px] font-bold leading-[1.14] tracking-[-0.015em]">
            {hasRepaid ? (
               <>
                  {say.lead} <mark className="cr-mark">{say.mark}</mark>
               </>
            ) : (
               RECORD_COPY.startsTitle
            )}
         </p>

         <ol className="mt-3.5 grid grid-cols-6 gap-0.5" aria-label={stampsLabel(record.stamps)}>
            {stampSlots(record.stamps).map((stamp, index) => (
               <li
                  // eslint-disable-next-line react/no-array-index-key -- six fixed slots, in order
                  key={index}
                  className="flex flex-col items-center gap-1 whitespace-nowrap text-[11px] font-semibold tabular-nums text-[#70617f] dark:text-[#cfc6e0]"
                  aria-hidden={stamp ? undefined : true}
               >
                  <span className="text-[#040033] dark:text-[#f5f0ff]">
                     <RecordSeal kind={stamp ? stamp.kind : 'empty'} size={40} tilt={stamp ? sealTilt(index) : 0} />
                  </span>
                  {stamp ? formatStampDay(stamp.day) : null}
               </li>
            ))}
         </ol>

         {!hasRepaid ? <p className="mt-3 text-[14px] leading-5 text-[#4d4359] dark:text-[#cfc6e0]">{RECORD_COPY.startsBody}</p> : null}

         {lateTitle ? (
            <p className={warnBox} data-testid="my-record-late">
               <b className={warnTitle}>{lateTitle}</b>
               {RECORD_COPY.lateStays}
            </p>
         ) : null}
         {record.overdueNow > 0 ? (
            <p className={warnBox} data-testid="my-record-overdue">
               <b className={warnTitle}>
                  {RECORD_COPY.overdueNow}: {record.overdueNow}
               </b>
               {overdue}
            </p>
         ) : null}
         {record.notPaid > 0 ? (
            <p className={warnBox} data-testid="my-record-not-paid">
               <b className={warnTitle}>
                  {RECORD_COPY.notPaid}: {record.notPaid}
               </b>
               {RECORD_COPY.meanings[2].text}
            </p>
         ) : null}

         {hasRepaid && since && !lateTitle ? (
            <p className="mt-3 text-[12.5px] font-semibold text-[#70617f] dark:text-[#cfc6e0]">
               {RECORD_COPY.buildingSince} {since}
            </p>
         ) : null}

         {mine.canShare ? (
            <button type="button" className={purple} onClick={openSheet} data-testid="my-record-share">
               {RECORD_COPY.share}
            </button>
         ) : (
            <p className={notYet} data-testid="my-record-share-later">
               {mine.whyNot === 'no_id' ? RECORD_COPY.shareAfterId : RECORD_COPY.shareAfterFirst}
            </p>
         )}

         {open ? (
            <Suspense fallback={null}>
               <ShareRecordSheet mine={mine} preview={!real} onClose={() => setOpen(false)} onShare={keepShare} />
            </Suspense>
         ) : null}
      </section>
   );
}

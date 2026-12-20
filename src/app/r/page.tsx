import type { ReactNode } from 'react';

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';

import RecordDocument from '@/components/creditRecord/RecordDocument';
import { useRecordPageHead } from '@/components/creditRecord/useRecordPageHead';

import { cleanRecordCode, fetchSharedRecord, formatLongDay, RECORD_COPY, type SharedRecord } from '@/lib/creditRecord';

// The shared credit record: moodeng.app/r/<code> (design: docs/CREDIT_RECORD.md). No sign-in, no menu, one
// page to read. It shows only what public.credit_record_by_code() returns, and that function returns only
// what the page may show. An unknown code, a link she turned off and the switch being off all look the same:
// one neutral line. Nothing here links to her profile. English only (data-i18n-skip): the reader is a
// landlord, an employer, a client or a lender.

const LOGO = '/landing/assets/brand/moodeng-logo-small.png';

function Shell({ day, children }: { day?: string; children: ReactNode }) {
   return (
      <main className="rp" data-i18n-skip data-testid="credit-record-page">
         <div className="rp-in">
            <p className="rp-bar">
               <img src={LOGO} alt="" width={30} height={30} />
               <b>Moodeng Credit</b>
               {day ? <span>{day}</span> : null}
            </p>
            {children}
            <p className="rp-out">
               {RECORD_COPY.newHere} <a href="/">{RECORD_COPY.whatIs}</a>
            </p>
         </div>
      </main>
   );
}

export default function CreditRecordPage({ preview }: { preview?: SharedRecord | null }) {
   const { code } = useParams();
   const isPreview = preview !== undefined;
   const clean = cleanRecordCode(code);
   const { data, isPending, isError, refetch, isFetching } = useQuery({
      queryKey: ['credit-record', clean],
      queryFn: () => fetchSharedRecord(clean),
      enabled: !isPreview && clean !== null,
      staleTime: 60_000,
      retry: 1
   });
   useRecordPageHead();

   const record = isPreview ? preview : (data ?? null);

   if (!isPreview && clean !== null && isPending) {
      return (
         <Shell>
            <article className="rp-doc rp-wait" aria-busy="true" />
         </Shell>
      );
   }

   if (!isPreview && isError) {
      return (
         <Shell>
            <article className="rp-doc">
               <p className="rp-none">{RECORD_COPY.failed}</p>
               <button type="button" className="rp-act" onClick={() => void refetch()} disabled={isFetching}>
                  {RECORD_COPY.tryAgain}
               </button>
            </article>
         </Shell>
      );
   }

   if (!record) {
      return (
         <Shell>
            <article className="rp-doc" data-testid="credit-record-none">
               <p className="rp-none">{RECORD_COPY.nothingHere}</p>
            </article>
         </Shell>
      );
   }

   return (
      <Shell day={formatLongDay(record.asOf)}>
         <RecordDocument record={record} sample={isPreview} />
      </Shell>
   );
}

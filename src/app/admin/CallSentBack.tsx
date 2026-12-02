'use client';

import { useCallback, useState } from 'react';

import IncomeDocsSection from '@/app/admin/IncomeDocsSection';
import ProofRequestsSection from '@/app/admin/ProofRequestsSection';

// Call sheet, top of the left side: what they sent since the call — the proof the host asked for
// (and whether it came back) plus any proof of income from the page or Messenger. Open, newest first,
// so the host sees it the moment they reopen the sheet instead of digging through "All their proof"
// below. Hidden when nothing was asked or sent since the call.

/** A little before the booked start, so proof sent while the call was running counts too. */
const LEAD_MS = 60 * 60 * 1000;

export default function CallSentBack({ userId, callStartsAt }: { userId: string; callStartsAt: string | null }) {
   const [requests, setRequests] = useState<number | null>(null);
   const [docs, setDocs] = useState<number | null>(null);
   const onRequests = useCallback((n: number) => setRequests(n), []);
   const onDocs = useCallback((n: number) => setDocs(n), []);

   const start = callStartsAt ? Date.parse(callStartsAt) : NaN;
   if (Number.isNaN(start)) return null;
   const since = new Date(start - LEAD_MS).toISOString();
   const empty = requests === 0 && docs === 0;

   return (
      <section
         className={`space-y-5 rounded-2xl border-2 border-[#6b55f7] bg-[#14062b] p-4 text-white ${empty ? 'hidden' : ''}`}
         data-testid="call-sent-back"
      >
         <p className="text-base font-black text-white">📥 Since the call · newest first</p>
         <ProofRequestsSection onCount={onRequests} since={since} userId={userId} />
         <IncomeDocsSection onCount={onDocs} since={since} userId={userId} />
      </section>
   );
}

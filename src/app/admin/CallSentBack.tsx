'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import IncomeDocsSection from '@/app/admin/IncomeDocsSection';
import ProofRequestsSection from '@/app/admin/ProofRequestsSection';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { markSheetSeen, readSheetSeen, sentBackWindowStart } from '@/app/admin/sentBackModel';

// Call sheet, top of the left side: what they sent since the call — the proof the host asked for
// (and whether it came back) plus any proof of income from the page or Messenger. Open, newest first,
// so the host sees it the moment they reopen the sheet instead of digging through "All their proof"
// below. Anything sent after this browser last opened the sheet is tagged NEW. Without a call time
// (opened from a link) it shows the last 3 days. Hidden when nothing was asked or sent in that window.

export default function CallSentBack({ userId, callStartsAt }: { userId: string; callStartsAt: string | null }) {
   const [requests, setRequests] = useState<number | null>(null);
   const [docs, setDocs] = useState<number | null>(null);
   const onRequests = useCallback((n: number) => setRequests(n), []);
   const onDocs = useCallback((n: number) => setDocs(n), []);
   // Fixed when the sheet opens: the window, and when they last looked (before this visit).
   const view = useMemo(() => {
      const now = Date.now();
      return { ...sentBackWindowStart(callStartsAt, now), lastSeen: readSheetSeen(userId), openedAt: now };
   }, [userId, callStartsAt]);
   useEffect(() => {
      markSheetSeen(userId, view.openedAt);
   }, [userId, view.openedAt]);

   const since = new Date(view.start).toISOString();
   const empty = requests === 0 && docs === 0;
   // First visit: everything in the window is new to them.
   const newSince = view.lastSeen || view.start - 1;

   return (
      <section
         className={`space-y-5 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-white ${empty ? 'hidden' : ''}`}
         data-testid="call-sent-back"
      >
         <h2 className="text-lg font-bold text-white">
            <BentoIcon inline name="sent" size={26} />
            {view.fallback ? 'Sent in the last 3 days' : 'Sent since the call'}
         </h2>
         <ProofRequestsSection newSince={newSince} onCount={onRequests} since={since} userId={userId} />
         <IncomeDocsSection newSince={newSince} onCount={onDocs} since={since} userId={userId} />
      </section>
   );
}

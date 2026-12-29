import { useState } from 'react';

import { decideIncomeDocument } from '@/app/admin/adminSupabase';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';

/**
 * Approve / Decline under a proof-of-income send nobody has decided yet, on the borrower's own page.
 * Same save as Admin → Income docs: the decision lands on the document and the borrower is told.
 */
export default function IncomeDocDecide({ docId, onChanged }: { docId: string; onChanged: () => void }) {
   const [busy, setBusy] = useState(false);
   const [confirming, setConfirming] = useState(false);
   const [declining, setDeclining] = useState(false);
   const [reason, setReason] = useState('');
   const [error, setError] = useState<string | null>(null);

   const save = async (decision: 'approved' | 'declined') => {
      setBusy(true);
      setError(null);
      try {
         await decideIncomeDocument(docId, decision, decision === 'declined' ? reason.trim() || null : null);
         homeWorkDone('income-docs');
         onChanged();
      } catch (err) {
         setError(err instanceof Error ? err.message : 'That didn’t save. Try again.');
      } finally {
         setBusy(false);
      }
   };

   return (
      <div className="mt-3">
         <div className="flex flex-wrap items-center gap-2">
            {confirming ? (
               <>
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => void save('approved')}
                     className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                  >
                     Yes, approve this paper
                  </button>
                  <button
                     type="button"
                     onClick={() => setConfirming(false)}
                     className="rounded-lg border border-[#3d1f6e] px-3 py-1.5 text-sm font-semibold text-white no-underline hover:bg-[#241044]"
                  >
                     Back
                  </button>
                  <span className="text-xs text-[#a89bb8]">They get a message.</span>
               </>
            ) : (
               <>
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => {
                        setDeclining(false);
                        setConfirming(true);
                     }}
                     className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                  >
                     Approve this paper
                  </button>
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => setDeclining((cur) => !cur)}
                     className="rounded-lg border border-red-800 px-3 py-1.5 text-sm font-semibold text-red-300 hover:bg-red-950 disabled:opacity-50"
                  >
                     Decline
                  </button>
                  <a
                     href={`/admin/income-docs?doc=${docId}`}
                     className="rounded-lg border border-[#3d1f6e] px-3 py-1.5 text-sm font-semibold text-white no-underline hover:bg-[#241044]"
                     target="_blank"
                     rel="noreferrer"
                  >
                     Open in Income docs
                  </a>
               </>
            )}
         </div>
         {declining && !confirming ? (
            <div className="mt-2 flex flex-wrap gap-2">
               <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={300}
                  placeholder="Reason — they read this"
                  className="min-w-[220px] flex-1 rounded-xl border border-[#2a1453] bg-[#120429] px-3 py-1.5 text-sm text-white placeholder:text-[#6f6385]"
               />
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => void save('declined')}
                  className="rounded-lg border border-red-800 px-3 py-1.5 text-sm font-semibold text-red-300 hover:bg-red-950 disabled:opacity-50"
               >
                  Send decline
               </button>
            </div>
         ) : null}
         {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
      </div>
   );
}

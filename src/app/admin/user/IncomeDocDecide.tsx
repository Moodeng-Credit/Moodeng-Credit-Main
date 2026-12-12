import { useEffect, useState } from 'react';

import { decideIncomeDocument, listIncomeDocIdsForUser } from '@/app/admin/adminSupabase';

/** Which document a row on the borrower's page is: the page's own read carries no id, so match on the send time. */
export function useIncomeDocIds(userId: string, reloadKey: number): (createdAt: string) => string | null {
   const [ids, setIds] = useState<Array<{ id: string; at: number }>>([]);
   useEffect(() => {
      let live = true;
      listIncomeDocIdsForUser(userId)
         .then((rows) => live && setIds(rows.map((r) => ({ id: r.id, at: Date.parse(r.created_at) }))))
         .catch(() => live && setIds([]));
      return () => {
         live = false;
      };
   }, [userId, reloadKey]);
   return (createdAt) => ids.find((x) => x.at === Date.parse(createdAt))?.id ?? null;
}

/**
 * ✅ Approve / ❌ Decline under a proof-of-income send nobody has decided yet, on the borrower's own page.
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
                     className="rounded-xl bg-emerald-600 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                  >
                     ✅ Yes, approve it
                  </button>
                  <button
                     type="button"
                     onClick={() => setConfirming(false)}
                     className="rounded-xl bg-[#241044] px-3 py-1.5 text-sm font-black text-[#cfc6dd]"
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
                     className="rounded-xl bg-emerald-600 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                  >
                     ✅ Approve
                  </button>
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => setDeclining((cur) => !cur)}
                     className="rounded-xl bg-red-700 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
                  >
                     ❌ Decline
                  </button>
                  <a
                     href={`/admin/income-docs?doc=${docId}`}
                     className="rounded-xl bg-[#241044] px-3 py-1.5 text-sm font-black text-[#cfc6dd]"
                     target="_blank"
                     rel="noreferrer"
                  >
                     👀 Open this document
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
                  className="rounded-xl bg-red-700 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50"
               >
                  Send decline
               </button>
            </div>
         ) : null}
         {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
      </div>
   );
}

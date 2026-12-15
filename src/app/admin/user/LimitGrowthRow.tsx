import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Pause / resume a borrower's credit-limit growth on /admin/user/:id (2026-11-28).
// public.admin_set_progression_paused (users.credit_progression_paused). Unpausing does not by itself grow
// the limit for repayments made while paused: each of those loans needs its growth re-run (edge function
// admin-call-approvals { action: 'rerun_growth', loanId }; safe to run twice, a loan grows at most once). A
// waiting spin opens by itself after unpausing. There is no "Re-run growth" button on this page yet.

const NOTE_MAX = 200;

const isMissingFunction = (error: { code?: string; message?: string }): boolean =>
   error.code === '42883' || error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message ?? '');

export default function LimitGrowthRow({ userId, paused: initialPaused }: { userId: string; paused: boolean | null }) {
   const [paused, setPaused] = useState(Boolean(initialPaused));
   const [isOpen, setIsOpen] = useState(false);
   const [note, setNote] = useState('');
   const [isSaving, setIsSaving] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [saved, setSaved] = useState(false);
   const [unavailable, setUnavailable] = useState(false);

   useEffect(() => {
      setPaused(Boolean(initialPaused));
   }, [initialPaused]);

   const save = async () => {
      setIsSaving(true);
      setError(null);
      setSaved(false);
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
         'admin_set_progression_paused' as never,
         { p_user: userId, p_paused: !paused, p_note: note.trim() } as never
      );
      setIsSaving(false);
      if (rpcError) {
         if (isMissingFunction(rpcError)) {
            setUnavailable(true);
            setIsOpen(false);
         } else setError(rpcError.message);
         return;
      }
      setPaused((data as { paused?: boolean } | null)?.paused ?? !paused);
      setNote('');
      setIsOpen(false);
      setSaved(true);
   };

   return (
      <div className="border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <div className="flex gap-3">
            <span className="w-36 shrink-0 text-[#a89bb8]">Limit growth</span>
            <span className="min-w-0 flex-1 break-words font-bold text-white">
               {paused ? 'Paused by us: their limit does not grow when they repay' : 'Not paused by us'}
               {saved ? <span className="ml-2 text-xs font-normal text-green-300">Saved</span> : null}
            </span>
         </div>
         {paused ? (
            <p className="mt-1 pl-[9.75rem] text-xs text-[#a89bb8]">
               Repayments made while paused are held, not lost. After unpausing, growth must be re-run for each of those loans (never raise
               the limit by hand). A waiting spin opens by itself.
            </p>
         ) : null}
         {unavailable ? (
            <p className="mt-1 pl-[9.75rem] text-xs text-[#a89bb8]">Not available yet</p>
         ) : isOpen ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 pl-[9.75rem]">
               <input
                  value={note}
                  maxLength={NOTE_MAX}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Why?"
                  className="min-w-0 flex-1 rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
               />
               <button
                  type="button"
                  disabled={isSaving || !note.trim()}
                  onClick={() => void save()}
                  className="rounded-lg bg-[#6b55f7] px-3 py-1 font-bold text-white disabled:opacity-50"
               >
                  Save
               </button>
               <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                     setIsOpen(false);
                     setNote('');
                     setError(null);
                  }}
                  className="rounded-lg bg-[#34234f] px-3 py-1 font-bold text-[#d9c9f5]"
               >
                  Cancel
               </button>
            </div>
         ) : (
            <div className="mt-2 pl-[9.75rem]">
               <button
                  type="button"
                  onClick={() => {
                     setIsOpen(true);
                     setSaved(false);
                  }}
                  className="rounded-lg bg-[#34234f] px-3 py-1 font-bold text-[#d9c9f5]"
               >
                  {paused ? 'Let it grow again' : 'Pause growth'}
               </button>
            </div>
         )}
         {error ? <p className="mt-1 pl-[9.75rem] text-xs text-red-300">⚠️ {error}</p> : null}
      </div>
   );
}

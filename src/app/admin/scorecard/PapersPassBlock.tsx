import { useEffect, useState } from 'react';

import { PaperWarnings, usePaperWarnings } from '@/app/admin/PaperWarnings';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Let them send without papers" under Emma's list (papers_rule, 2026-12-15): for someone who truly can't get a paper
// (paid in cash). One loan, 7 days, with the reason and who did it. Hidden while the rule is off.

type Pass = { reason: string; ends_at: string; by: string | null };
type Reply = { rule_on: boolean; pass: Pass | null };

async function call(fn: 'papers_pass_get' | 'papers_pass_set', args: Record<string, unknown>): Promise<Reply | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(fn as never, args as never);
      return error ? null : ((data as Reply | null) ?? null);
   } catch {
      return null;
   }
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

export function PapersPassBlock({ userId }: { userId: string }) {
   const [state, setState] = useState<Reply | null>(null);
   const [open, setOpen] = useState(false);
   const [reason, setReason] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   // Read when they open it: this can put a waiting request on the board, like Approve.
   const warnings = usePaperWarnings(open ? [userId] : [])(userId);

   useEffect(() => {
      let live = true;
      void call('papers_pass_get', { p_user: userId }).then((r) => {
         if (live) setState(r);
      });
      return () => {
         live = false;
      };
   }, [userId]);

   const save = async (value: string | null) => {
      setBusy(true);
      setFailed(false);
      // When the warnings on the screen were read: the pass settles only what came in before that.
      const seen = value && warnings.at ? { p_seen_at: warnings.at } : {};
      const r = await call('papers_pass_set', { p_user: userId, p_reason: value, ...seen });
      setBusy(false);
      if (!r) {
         setFailed(true);
         return;
      }
      setState(r);
      setOpen(false);
      setReason('');
   };

   if (!state?.rule_on) return null;
   const small =
      'rounded-lg border border-[#4a3a66] px-2.5 py-1.5 text-[13px] font-semibold text-white hover:border-[#8c7fa3] disabled:opacity-40';
   return (
      <div className="mt-4 border-t border-[#2a1453] pt-4 text-[13px]" data-testid="papers-pass">
         {state.pass ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
               <p className="min-w-0 break-words">
                  <span className="font-bold">Can send without papers</span>{' '}
                  <span className="text-[#cfc6dd]">
                     until {day(state.pass.ends_at)}, one loan. {state.pass.reason}
                     {state.pass.by ? ` · ${state.pass.by}` : ''}
                  </span>
               </p>
               <button className={small} disabled={busy} onClick={() => void save(null)} type="button">
                  Take it back
               </button>
            </div>
         ) : open ? (
            <div className="flex flex-wrap items-center gap-2">
               <input
                  aria-label="Why can't they get the paper?"
                  className="min-w-0 flex-1 rounded-lg border border-[#4a3a66] bg-transparent px-2 py-1.5 text-[13px]"
                  maxLength={300}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why can't they get the paper? e.g. paid in cash"
                  value={reason}
               />
               <PaperWarnings ask="Allow it anyway?" warnings={warnings} />
               <button
                  className={small}
                  disabled={busy || warnings.loading || reason.trim().length < 3}
                  onClick={() => void save(reason.trim())}
                  type="button"
               >
                  Allow one loan
               </button>
               <button className={small} disabled={busy} onClick={() => setOpen(false)} type="button">
                  Cancel
               </button>
            </div>
         ) : (
            <button className={small} data-testid="papers-pass-open" onClick={() => setOpen(true)} type="button">
               Let them send without papers
            </button>
         )}
         {failed ? <p className="mt-1 font-bold text-amber-300">Could not save. Try again.</p> : null}
      </div>
   );
}

import { useCallback, useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Limit growth that was due but HELD (public.loan_growth_holds, still open): paused, not approved, an error,
// or repaid while the new growth functions were not switched on yet (deploy). public.admin_growth_holds
// lists them oldest first, with where the deploy stands. With a userId (a person's page) only that person's loans
// are listed and re-run; without one, everyone's. "Re-run" runs the growth step for each loan listed, in that
// order (edge function admin-call-approvals { action: 'rerun_growth', loanId }): safe to press twice, a loan
// grows at most once, and each loan answers with what happened. Shown only when something listed is held.

type Hold = { loan_id: string; user_id: string; reason: string; detail: string | null; created_at: string };
type Holds = { deployed_at: string | null; backfill_done_at: string | null; holds: Hold[] };

const REASON: Record<string, string> = {
   not_deployed: 'repaid before the new functions were switched on',
   paused: 'growth was paused',
   not_approved: 'borrower was not approved',
   team_checked: 'allowed by the team',
   failed: 'an error',
   held: 'held'
};

export const parseGrowthHolds = (res: unknown): Holds | null => {
   if (!res || typeof res !== 'object') return null;
   const value = res as { deployed_at?: unknown; backfill_done_at?: unknown; holds?: unknown };
   const holds = Array.isArray(value.holds)
      ? (value.holds as Record<string, unknown>[])
           .filter((hold) => typeof hold.loan_id === 'string' && typeof hold.user_id === 'string')
           .map((hold) => ({
              loan_id: hold.loan_id as string,
              user_id: hold.user_id as string,
              reason: typeof hold.reason === 'string' ? hold.reason : 'held',
              detail: typeof hold.detail === 'string' ? hold.detail : null,
              created_at: typeof hold.created_at === 'string' ? hold.created_at : ''
           }))
      : [];
   return {
      deployed_at: typeof value.deployed_at === 'string' ? value.deployed_at : null,
      backfill_done_at: typeof value.backfill_done_at === 'string' ? value.backfill_done_at : null,
      holds
   };
};

/** The holds this panel lists and re-runs: one person's when a user id is given, else everyone's. */
export const holdsFor = <T extends { user_id: string }>(holds: T[], userId?: string): T[] =>
   userId ? holds.filter((hold) => hold.user_id === userId) : holds;

/** Why "Re-run all" is not offered yet, or null when it is (the deploy order: stamp, then backfill). */
export const rerunBlockedBy = (holds: Pick<Holds, 'deployed_at' | 'backfill_done_at'>): string | null =>
   !holds.deployed_at
      ? 'The new growth functions are not switched on yet. Finish the deploy first.'
      : !holds.backfill_done_at
        ? 'Run the deploy backfill first. Held loans are released only after it.'
        : null;

export default function GrowthHoldsPanel({ userId }: { userId?: string }) {
   const [data, setData] = useState<Holds | null>(null);
   const [busy, setBusy] = useState(false);
   const [lines, setLines] = useState<string[]>([]);

   const load = useCallback(async () => {
      const { data: res, error } = await getSupabaseBrowserClient().rpc('admin_growth_holds' as never);
      setData(error ? null : parseGrowthHolds(res));
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const holds = data ? holdsFor(data.holds, userId) : [];
   if (!data || holds.length === 0) return null;
   const loans = `${holds.length} held ${holds.length === 1 ? 'loan' : 'loans'}`;
   const whose = userId ? 'of this borrower' : 'of all borrowers';
   const blocked = rerunBlockedBy(data);

   const rerunAll = async () => {
      if (!window.confirm(`Re-run growth for ${loans} ${whose}, oldest first?`)) return;
      setBusy(true);
      const out: string[] = [];
      for (const hold of holds) {
         const { data: res, error } = await getSupabaseBrowserClient().functions.invoke('admin-call-approvals', {
            body: { action: 'rerun_growth', loanId: hold.loan_id }
         });
         const summary = error ? error.message : ((res as { summary?: string } | null)?.summary ?? 'No answer.');
         out.push(`${hold.loan_id.slice(0, 8)}: ${summary}`);
         setLines([...out]);
      }
      setBusy(false);
      await load();
   };

   return (
      <div className="border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <div className="flex gap-3">
            <span className="w-36 shrink-0 text-[#a89bb8]">Held growth</span>
            <span className="min-w-0 flex-1 break-words text-white">
               <span className="font-bold">
                  {loans} {whose}, the raise is waiting
               </span>
               <ul className="mt-1 text-xs text-[#d8cfe6]">
                  {holds.slice(0, 8).map((hold) => (
                     <li key={hold.loan_id}>
                        {hold.loan_id.slice(0, 8)} · {REASON[hold.reason] ?? hold.reason}
                     </li>
                  ))}
                  {holds.length > 8 ? <li>… and {holds.length - 8} more</li> : null}
               </ul>
               {blocked ? (
                  <span className="mt-1 block text-xs text-amber-300">{blocked}</span>
               ) : (
                  <button
                     className="mt-2 rounded-md border border-[#6b4fa3] px-3 py-1 text-xs font-bold text-white disabled:opacity-50"
                     disabled={busy}
                     onClick={() => void rerunAll()}
                     type="button"
                  >
                     {busy ? 'Re-running…' : userId ? `Re-run ${loans} ${whose}` : 'Re-run all'}
                  </button>
               )}
               {lines.length ? (
                  <ul className="mt-2 text-xs text-[#d8cfe6]">
                     {lines.map((line) => (
                        <li key={line}>{line}</li>
                     ))}
                  </ul>
               ) : null}
            </span>
         </div>
      </div>
   );
}

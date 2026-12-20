'use client';

import { useEffect, useState } from 'react';

import { payrollBoxView, type PayrollCounts, payrollCountsLines, type PayrollRowResult } from '@/app/admin/payrollPathModel';
import { PAYSLIP_EMPLOYER_OFF } from '@/lib/intake/cards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * SIGN-UP PAYROLL PATH on the admin pre-screening page (migration 20261220140000), team only: the counts block, and per
 * stamped row the pay check lines with the "Same company" button. Rows not stamped rules.payroll show nothing new.
 */

export function PayrollCountsBlock({ counts: given }: { counts?: PayrollCounts | null } = {}) {
   const [counts, setCounts] = useState<PayrollCounts | null>(given ?? null);
   useEffect(() => {
      if (given !== undefined) return;
      let live = true;
      void (async () => {
         const { data, error } = await getSupabaseBrowserClient().rpc('intake_payroll_counts');
         // Not there yet (migration not applied) or refused: nothing shown.
         if (live) setCounts(error ? null : ((data ?? null) as PayrollCounts | null));
      })();
      return () => {
         live = false;
      };
   }, [given]);
   const lines = payrollCountsLines(counts);
   if (!lines) return null;
   return (
      <div className="rounded-2xl border-2 border-[#2b1d45] bg-[#150c26] px-4 py-3" data-testid="payroll-counts">
         <p className="text-sm font-black text-[#cfc6dd]">{lines[0]}</p>
         {lines[1] ? <p className="mt-1 text-sm text-[#a89bb8]">{lines[1]}</p> : null}
      </div>
   );
}

export function PayrollBox({ id, rules, result }: { id: string; rules: unknown; result: PayrollRowResult }) {
   const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'already' | string>('idle');
   const view = payrollBoxView(rules, result);
   if (!view || (!view.lines.length && !view.flags.length)) return null;
   const tap = async () => {
      if (
         !window.confirm(
            'Same company: from now on these two names count as one company for new sign-ups. This person is not changed: decide them yourself. Continue?'
         )
      )
         return;
      setState('busy');
      const { data, error } = await getSupabaseBrowserClient().rpc('intake_same_company', { p_id: id });
      setState(error ? `Not saved: ${error.message}` : ((data as { status?: string } | null)?.status ?? 'saved'));
   };
   return (
      <div className="mt-2 space-y-1 rounded-xl bg-[#1d1233] px-3 py-2 text-sm" data-testid="payroll-box">
         {view.lines.map((l) => (
            <p className="text-[#cfc6dd]" key={l}>
               {l}
            </p>
         ))}
         {view.flags.map((f) => (
            <div className="flex flex-wrap items-center gap-2" key={f}>
               <span className="font-bold text-amber-200">{f}</span>
               {f === PAYSLIP_EMPLOYER_OFF ? (
                  state === 'saved' || state === 'already' ? (
                     <span className="rounded-full bg-emerald-900/60 px-3 py-0.5 text-xs font-black text-emerald-200">
                        {state === 'saved' ? '✅ Same company saved: new sign-ups only' : '✅ Already saved'}
                     </span>
                  ) : (
                     <button
                        className="rounded-full bg-[#241044] px-3 py-0.5 text-xs font-black text-[#cfc6dd] disabled:opacity-50"
                        data-testid="same-company"
                        disabled={state === 'busy'}
                        onClick={() => void tap()}
                        type="button"
                     >
                        {state === 'busy' ? 'Saving…' : 'Same company'}
                     </button>
                  )
               ) : null}
            </div>
         ))}
         {state !== 'idle' && state !== 'busy' && state !== 'saved' && state !== 'already' ? (
            <p className="text-xs font-bold text-red-300">{state}</p>
         ) : null}
      </div>
   );
}

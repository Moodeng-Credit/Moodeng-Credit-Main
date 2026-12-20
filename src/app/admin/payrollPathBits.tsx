'use client';

import { useEffect, useState } from 'react';

import {
   type CompanyPairItem,
   companyPairLine,
   payrollBoxView,
   type PayrollCounts,
   payrollCountsLines,
   type PayrollRowResult,
   sameCompanyAsk
} from '@/app/admin/payrollPathModel';
import { PAYSLIP_EMPLOYER_OFF } from '@/lib/intake/cards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * SIGN-UP PAYROLL PATH on the admin pre-screening page (migration 20261220190000), team only: the counts block, and per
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
   const [stored, setStored] = useState<{ said: string; seen: string } | null>(null);
   const view = payrollBoxView(rules, result);
   if (!view || (!view.lines.length && !view.flags.length)) return null;
   // Review A4: the box names both (the saved result's names, the same the RPC pairs). Review B6: names too general to
   // pair get no button at all (the server refuses them too).
   const ask = sameCompanyAsk(result);
   const tap = async () => {
      if ('refused' in ask || !window.confirm(ask.confirm)) return;
      setState('busy');
      const { data, error } = await getSupabaseBrowserClient().rpc('intake_same_company', { p_id: id });
      const d = data as { status?: string; said?: string; seen?: string } | null;
      if (!error && d?.said && d?.seen) setStored({ said: d.said, seen: d.seen });
      setState(error ? `Not saved: ${error.message}` : (d?.status ?? 'saved'));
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
               {f === PAYSLIP_EMPLOYER_OFF && !('refused' in ask) ? (
                  state === 'saved' || state === 'already' ? (
                     <span className="rounded-full bg-emerald-900/60 px-3 py-0.5 text-xs font-black text-emerald-200">
                        {state === 'saved' ? '✅ Same company saved: new sign-ups only' : `✅ Already saved${stored ? `: ${stored.said} = ${stored.seen}` : ''}`}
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

/**
 * "Company pairs" (review A4): the "Same company" pairs in use, each with Remove (admin-only RPCs; a removed pair stays
 * in the table with who and when, and is never used again). Nothing when there are none or the RPC is not there yet.
 */
export function CompanyPairsList({ pairs: given }: { pairs?: CompanyPairItem[] | null }) {
   const [pairs, setPairs] = useState<CompanyPairItem[] | null>(given ?? null);
   const [note, setNote] = useState<string | null>(null);
   const [busy, setBusy] = useState<number | null>(null);
   useEffect(() => {
      if (given !== undefined) return;
      let live = true;
      void (async () => {
         const { data, error } = await getSupabaseBrowserClient().rpc('intake_company_pairs_list');
         if (live) setPairs(error ? null : ((data ?? []) as CompanyPairItem[]));
      })();
      return () => {
         live = false;
      };
   }, [given]);
   if (!pairs?.length) return null;
   const remove = async (p: CompanyPairItem) => {
      if (!window.confirm(`Remove this pair? ${p.said} = ${p.seen}\n\nNew sign-ups will no longer count these two names as one company.`)) return;
      setBusy(p.id);
      const { data, error } = await getSupabaseBrowserClient().rpc('intake_company_pair_remove', { p_pair: p.id });
      setBusy(null);
      if (error) return setNote(`Not removed: ${error.message}`);
      // Review B6: every live pair of the same two names went with it.
      const d = data as { status?: string; ids?: number[] } | null;
      if (d?.status === 'removed') {
         const gone = new Set([p.id, ...(d.ids ?? [])]);
         setPairs((xs) => (xs ?? []).filter((x) => !gone.has(x.id)));
      }
      setNote(null);
   };
   return (
      <div className="rounded-2xl border-2 border-[#2b1d45] bg-[#150c26] px-4 py-3" data-testid="company-pairs">
         <p className="text-sm font-black text-[#cfc6dd]">Company pairs</p>
         <ul className="mt-1 space-y-1">
            {pairs.map((p) => (
               <li className="flex flex-wrap items-center gap-2 text-sm text-[#a89bb8]" key={p.id}>
                  <span>{companyPairLine(p)}</span>
                  <button
                     className="rounded-full bg-[#241044] px-3 py-0.5 text-xs font-black text-[#cfc6dd] disabled:opacity-50"
                     data-testid="company-pair-remove"
                     disabled={busy === p.id}
                     onClick={() => void remove(p)}
                     type="button"
                  >
                     {busy === p.id ? 'Removing…' : 'Remove'}
                  </button>
               </li>
            ))}
         </ul>
         {note ? <p className="mt-1 text-xs font-bold text-red-300">{note}</p> : null}
      </div>
   );
}

import { useEffect, useState } from 'react';

import {
   bkkShort,
   CHECK_ICON,
   isMissingFunction,
   money,
   parseRiskVerdicts,
   type RiskVerdictRow,
   sortedChecks,
   STAGE_WORD,
   VERDICT
} from '@/app/admin/user/limitHistoryModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Pre-funding AI check" on /admin/user/:id (2026-12-06): the risk checks _shared/riskVerdict.ts ran before the
// call, before funding and by hand (public.risk_verdicts, read through public.admin_risk_verdicts). The newest
// opens by itself, older ones on a tap. Advisory only, as in the Fund window. Hidden while the function is not
// deployed (PGRST202).

const PILL = {
   good: 'bg-emerald-900/60 text-emerald-200',
   warn: 'bg-amber-900/60 text-amber-200',
   bad: 'bg-red-900/60 text-red-200'
} as const;

function VerdictBody({ row }: { row: RiskVerdictRow }) {
   const [showOk, setShowOk] = useState(false);
   const checks = sortedChecks(row.checks);
   const flagged = checks.filter((c) => c.status === 'stop' || c.status === 'watch');
   const rest = checks.filter((c) => c.status !== 'stop' && c.status !== 'watch');
   return (
      <div className="space-y-2 px-3 py-2.5">
         {row.ai?.summary ? <p className="text-sm text-[#d9c9f5]">✨ {row.ai.summary}</p> : null}
         {row.ai?.worries.length ? (
            <div>
               <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">Worries</p>
               <ul className="mt-0.5 list-disc pl-5 text-sm text-[#d9c9f5]">
                  {row.ai.worries.map((w) => (
                     <li key={w}>{w}</li>
                  ))}
               </ul>
            </div>
         ) : null}
         {row.ai?.ask_on_call.length ? (
            <div>
               <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">Ask on the call</p>
               <ul className="mt-0.5 list-disc pl-5 text-sm text-[#d9c9f5]">
                  {row.ai.ask_on_call.map((q) => (
                     <li key={q}>{q}</li>
                  ))}
               </ul>
            </div>
         ) : null}
         <div>
            <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">Checks</p>
            <ul className="mt-0.5 space-y-1 text-sm">
               {(showOk ? [...flagged, ...rest] : flagged).map((c) => (
                  <li key={c.key || c.title}>
                     <span className="font-bold text-white">
                        {CHECK_ICON[c.status]} {c.title}
                     </span>
                     {c.lines.length ? <span className="block pl-6 text-xs text-[#d9c9f5]">{c.lines.join(' · ')}</span> : null}
                  </li>
               ))}
               {!flagged.length && !showOk ? <li className="text-[#a89bb8]">Nothing flagged.</li> : null}
            </ul>
            {rest.length ? (
               <button type="button" onClick={() => setShowOk((v) => !v)} className="mt-1 text-xs font-black text-[#c9a7ff] underline">
                  {showOk ? 'Hide the clear checks' : `Show ${rest.length} clear check${rest.length === 1 ? '' : 's'}`}
               </button>
            ) : null}
         </div>
         {row.rule_verdict && row.rule_verdict !== row.verdict ? (
            <p className="text-xs text-[#a89bb8]">
               Rules said {VERDICT[row.rule_verdict]?.label ?? row.rule_verdict}; the AI raised it to{' '}
               {VERDICT[row.verdict]?.label ?? row.verdict}.
            </p>
         ) : null}
      </div>
   );
}

export function RiskVerdictsView({ rows }: { rows: RiskVerdictRow[] }) {
   // The newest starts open; '' = the reader closed everything.
   const [openId, setOpenId] = useState<string | null>(null);
   const open = openId === '' ? null : (openId ?? rows[0]?.id ?? null);
   return (
      <section className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5" data-testid="risk-verdicts">
         <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-black text-white">🤖 Pre-funding AI check</h2>
            <span className="text-xs text-[#a89bb8]">advisory, never blocks</span>
         </div>
         {!rows.length ? <p className="text-sm text-[#a89bb8]">No check has run for them yet.</p> : null}
         <div className="space-y-2">
            {rows.map((row) => {
               const isOpen = row.id === open;
               const v = VERDICT[row.verdict] ?? { icon: '⚪', label: row.verdict, tone: 'warn' as const };
               return (
                  <div key={row.id} className="rounded-2xl border border-[#2a1453] bg-[#14062b]">
                     <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenId(isOpen ? '' : row.id)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
                     >
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                           <span className={`rounded-full px-3 py-1 text-xs font-black uppercase ${PILL[v.tone]}`}>
                              {v.icon} {v.label}
                           </span>
                           <span className="text-sm font-black text-white">{STAGE_WORD[row.stage] ?? row.stage}</span>
                           {row.loan_id ? (
                              <span className="text-xs text-[#a89bb8]">
                                 loan {row.loan_amount != null ? money(row.loan_amount) : ''} {row.tracking_id ?? row.loan_id.slice(0, 8)}
                              </span>
                           ) : null}
                        </span>
                        <span className="shrink-0 text-xs text-[#a89bb8]">
                           {bkkShort(row.created_at)}
                           {row.by ? ` · ${row.by}` : ''} {isOpen ? '▴' : '▾'}
                        </span>
                     </button>
                     {isOpen ? (
                        <div className="border-t border-[#2a1453]">
                           <VerdictBody row={row} />
                        </div>
                     ) : null}
                  </div>
               );
            })}
         </div>
      </section>
   );
}

export default function RiskVerdictsPanel({ userId }: { userId: string }) {
   const [rows, setRows] = useState<RiskVerdictRow[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [hidden, setHidden] = useState(false);

   useEffect(() => {
      let live = true;
      void getSupabaseBrowserClient()
         .rpc('admin_risk_verdicts' as never, { p_user: userId, p_limit: 10 } as never)
         .then(({ data, error: rpcError }) => {
            if (!live) return;
            if (rpcError) {
               if (isMissingFunction(rpcError)) setHidden(true);
               else setError(rpcError.message);
               return;
            }
            setRows(parseRiskVerdicts(data));
         });
      return () => {
         live = false;
      };
   }, [userId]);

   if (hidden) return null;
   if (error) {
      return (
         <section className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-sm text-red-300">
            🤖 Pre-funding AI check: ⚠️ {error}
         </section>
      );
   }
   if (!rows) return null;
   return <RiskVerdictsView rows={rows} />;
}

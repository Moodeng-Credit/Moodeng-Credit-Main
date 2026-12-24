import { useEffect, useMemo, useState } from 'react';

import { withSender } from '@/app/admin/scorecard/notAddingUpInput';
import { payLandingOf } from '@/app/admin/scorecard/payRouteView';
import { sharedIncomeDocs } from '@/app/admin/sharedLoads';
import {
   bkkShort,
   isMissingFunction,
   joinLines,
   money,
   OLD_CHECK,
   parseRiskVerdicts,
   type RiskVerdictRow,
   sortedChecks,
   STAGE_WORD,
   VERDICT
} from '@/app/admin/user/limitHistoryModel';
import { Pill, StatusIcon } from '@/app/admin/user/pageParts';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { ownLook, payLandedOf } from '../../../../supabase/functions/_shared/payLanded';

// "Pre-funding AI check" on /admin/user/:id (2026-12-06): the risk checks _shared/riskVerdict.ts ran before the
// call, before funding and by hand (public.risk_verdicts, read through public.admin_risk_verdicts). The newest
// opens by itself, older ones on a tap. Advisory only, as in the Fund window. Hidden while the function is not
// deployed (PGRST202).

/** The check was made for a request, and that request is no longer in their loans (deleted or removed). */
const requestGone = (row: RiskVerdictRow) => Boolean(row.loan_id) && row.loan_amount == null && row.tracking_id == null;

function VerdictBody({ row, landing }: { row: RiskVerdictRow; landing: unknown }) {
   const [showOk, setShowOk] = useState(false);
   const checks = sortedChecks(row.checks);
   const flagged = checks.filter((c) => c.status === 'stop' || c.status === 'watch');
   const rest = checks.filter((c) => c.status !== 'stop' && c.status !== 'watch');
   // A check is saved as it was on the day: our own look is said under it, never written into it.
   const found = ownLook([row.ai?.summary, ...(row.ai?.worries ?? []), ...checks.flatMap((c) => c.lines)], landing);
   return (
      <div className="space-y-2 px-3 py-2.5">
         {requestGone(row) ? (
            <p className="text-sm font-semibold text-white">{OLD_CHECK}</p>
         ) : null}
         {row.ai?.summary ? <p className="text-sm text-[#cfc6dd]">{row.ai.summary}</p> : null}
         {found ? <p className="text-sm text-[#cfc6dd]">{found}</p> : null}
         {row.ai?.worries.length ? (
            <div>
               <p className="text-[13px] font-semibold text-[#a89bb8]">Worries</p>
               <ul className="mt-0.5 list-disc pl-5 text-sm text-[#cfc6dd]">
                  {row.ai.worries.map((w) => (
                     <li key={w}>{w}</li>
                  ))}
               </ul>
            </div>
         ) : null}
         {row.ai?.ask_on_call.length ? (
            <div>
               <p className="text-[13px] font-semibold text-[#a89bb8]">{row.stage === 'pre_fund' ? 'Still open, for the team' : 'Ask on the call'}</p>
               <ul className="mt-0.5 list-disc pl-5 text-sm text-[#cfc6dd]">
                  {row.ai.ask_on_call.map((q) => (
                     <li key={q}>{q}</li>
                  ))}
               </ul>
            </div>
         ) : null}
         <div>
            <p className="text-[13px] font-semibold text-[#a89bb8]">Checks</p>
            <ul className="mt-0.5 space-y-1 text-sm">
               {(showOk ? [...flagged, ...rest] : flagged).map((c) => (
                  <li className="flex items-start gap-2" key={c.key || c.title}>
                     <StatusIcon status={c.status} />
                     <span className="min-w-0">
                        <span className="font-semibold text-white">{c.title}</span>
                        {c.lines.length ? <span className="block text-[13px] text-[#cfc6dd]">{joinLines(c.lines)}</span> : null}
                     </span>
                  </li>
               ))}
               {!flagged.length && !showOk ? <li className="text-[#a89bb8]">Nothing flagged.</li> : null}
            </ul>
            {rest.length ? (
               <button type="button" onClick={() => setShowOk((v) => !v)} className="mt-1 text-xs font-bold text-[#c9a7ff] underline">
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

export function RiskVerdictsView({ rows, landing = null }: { rows: RiskVerdictRow[]; landing?: unknown }) {
   // The newest starts open; '' = the reader closed everything.
   const [openId, setOpenId] = useState<string | null>(null);
   const open = openId === '' ? null : (openId ?? rows[0]?.id ?? null);
   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5" data-testid="risk-verdicts">
         <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-white">Check before funding</h2>
            <span className="text-xs text-[#a89bb8]">Advice only, it never blocks</span>
         </div>
         {!rows.length ? <p className="text-sm text-[#a89bb8]">No check has run for them yet.</p> : null}
         <div className="space-y-2">
            {rows.map((row) => {
               const isOpen = row.id === open;
               const v = VERDICT[row.verdict] ?? { label: row.verdict, tone: 'warn' as const };
               return (
                  <div key={row.id} className="rounded-2xl border border-[#2a1453] bg-[#14062b]">
                     <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenId(isOpen ? '' : row.id)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
                     >
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                           <Pill tone={v.tone}>{v.label}</Pill>
                           <span className="text-sm font-bold text-white">{STAGE_WORD[row.stage] ?? row.stage}</span>
                           {row.loan_id ? (
                              <span className="text-xs text-[#a89bb8]">
                                 {requestGone(row)
                                    ? 'request gone'
                                    : `loan ${row.loan_amount != null ? money(row.loan_amount) : ''} ${row.tracking_id ?? row.loan_id.slice(0, 8)}`}
                              </span>
                           ) : null}
                        </span>
                        <span className="shrink-0 text-xs text-[#a89bb8]">
                           {bkkShort(row.created_at)}
                           {row.by ? ` · ${row.by}` : ''}
                        </span>
                     </button>
                     {isOpen ? (
                        <div className="border-t border-[#2a1453]">
                           <VerdictBody landing={landing} row={row} />
                        </div>
                     ) : null}
                  </div>
               );
            })}
         </div>
      </section>
   );
}

/** The page's dossier has the server's look for the payslip's pay (pay_landings); their papers say whose name it came under. */
export default function RiskVerdictsPanel({ userId, dossier }: { userId: string; dossier: Dossier }) {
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

   const [docs, setDocs] = useState<Awaited<ReturnType<typeof sharedIncomeDocs>> | null>(null);
   const landed = payLandedOf(payLandingOf(dossier.user)) !== null;
   useEffect(() => {
      if (!landed) return undefined;
      let live = true;
      // Shared with the scorecard on the same page (sharedLoads.ts). Not loaded: "not checked", as before.
      sharedIncomeDocs(userId)
         .then((x) => live && setDocs(x))
         .catch(() => undefined);
      return () => {
         live = false;
      };
   }, [userId, landed]);
   const landing = useMemo(() => payLandingOf(withSender(dossier, docs)?.user), [dossier, docs]);

   if (hidden) return null;
   if (error) {
      return (
         <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-sm text-red-300">
            Check before funding did not load: {error}
         </section>
      );
   }
   if (!rows) return null;
   return <RiskVerdictsView landing={landing} rows={rows} />;
}

'use client';

import { useEffect, useMemo, useState } from 'react';

import type { AdminProofRequest, AdminRiskCheck, AdminRiskChecks } from '@/app/admin/adminSupabase';
import { sharedDossier, sharedIncomeDocs, sharedProofRequests, sharedRiskChecks } from '@/app/admin/sharedLoads';
import { otherChecks, truthFunnel, type TruthStatus, truthSummary } from '@/app/admin/truthFunnelModel';
import { withReads } from '@/app/admin/user/evidenceInput';
import type { Dossier } from '@/app/admin/user/userDossierModel';

// The truth funnel: what they told us on top, each check of it below, down to paying us back. One bar per
// benchmark, narrowing as the proof gets harder to fake. Red and yellow come from the same 12 risk checks as the
// call post and the Fund window; tap a bar to see which checks it's made of. Team only. See truthFunnelModel.ts.

const STYLE: Record<TruthStatus, { bar: string; chip: string; word: string }> = {
   said: { bar: 'border-[#6b55f7] bg-[#6b55f7]/25', chip: 'bg-[#6b55f7] text-white', word: 'Said' },
   proven: { bar: 'border-emerald-500 bg-emerald-500/20', chip: 'bg-emerald-500 text-[#06281b]', word: 'Proven' },
   check: { bar: 'border-amber-400 bg-amber-400/15', chip: 'bg-amber-400 text-[#2b1a00]', word: 'Check' },
   flag: { bar: 'border-red-500 bg-red-500/20', chip: 'bg-red-500 text-white', word: 'Red flag' },
   none: { bar: 'border-dashed border-[#4a3a66] bg-transparent', chip: 'bg-[#2a1453] text-[#a89bb8]', word: 'Not yet' }
};
const CHECK_ICON: Record<AdminRiskCheck['status'], string> = { ok: '✅', watch: '🟡', stop: '🔴', none: '⚪' };
const VERDICT: Record<'go' | 'careful' | 'stop', string> = { go: '🟢 GO', careful: '🟡 CAREFUL', stop: '🔴 STOP' };
const STAGE: Record<string, string> = { pre_call: 'before the call', pre_fund: 'before funding', manual: 'run again in the Fund window' };
const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Widest on top, 6 points narrower per layer. */
const width = (i: number) => `${100 - i * 6}%`;

function CheckList({ checks }: { checks: AdminRiskCheck[] }) {
   return (
      <ul className="mt-1.5 space-y-1 text-left">
         {checks.map((c) => (
            <li className="rounded-lg bg-black/25 px-2 py-1 text-xs" key={c.key}>
               <span className="font-black">
                  {CHECK_ICON[c.status]} {c.title}
               </span>
               {c.lines.length ? <span className="text-[#cfc6dd]"> — {c.lines.join(' · ')}</span> : null}
            </li>
         ))}
      </ul>
   );
}

export default function TruthFunnel({ userId, dossier }: { userId: string; dossier?: Dossier | null }) {
   const [loaded, setLoaded] = useState<Dossier | null>(null);
   const [requests, setRequests] = useState<AdminProofRequest[] | null>(null);
   // undefined = still loading; null = the risk check couldn't run (the funnel falls back to its own reading).
   const [risk, setRisk] = useState<AdminRiskChecks | null | undefined>(undefined);
   // Only for the currency of each paper: until it is in (or if it fails), no amount is shown.
   const [docs, setDocs] = useState<Awaited<ReturnType<typeof sharedIncomeDocs>> | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [open, setOpen] = useState<string | null>(null);
   const d = dossier ?? loaded;

   useEffect(() => {
      let cancelled = false;
      setError(null);
      setDocs(null);
      // Shared with the borrower scorecard next to it (sharedLoads.ts): one read of each per open.
      if (dossier === undefined) {
         sharedDossier(userId)
            .then((x) => !cancelled && setLoaded(x))
            .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'Could not load'));
      }
      sharedProofRequests(userId)
         .then((x) => !cancelled && setRequests(x))
         .catch(() => !cancelled && setRequests([]));
      sharedIncomeDocs(userId)
         .then((x) => !cancelled && setDocs(x))
         .catch(() => undefined);
      sharedRiskChecks(userId)
         .then((x) => !cancelled && setRisk(x))
         .catch(() => !cancelled && setRisk(null));
      return () => {
         cancelled = true;
      };
   }, [userId, dossier]);

   const steps = useMemo(
      () => (d && requests && risk !== undefined ? truthFunnel(withReads(d, docs), requests, Date.now(), risk?.checks) : null),
      [d, requests, risk, docs]
   );
   const sum = steps ? truthSummary(steps) : null;
   const extra = otherChecks(risk?.checks);
   const last = risk?.last;

   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#14062b] p-4 text-white" data-testid="truth-funnel">
         <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-base font-black">🔻 Truth funnel</p>
            {sum ? (
               <p className="text-xs font-bold text-[#a89bb8]">
                  <span className="text-emerald-300">{sum.proven} proven</span>
                  {sum.check ? <span className="text-amber-300"> · {sum.check} to check</span> : null}
                  {sum.flag ? (
                     <span className="text-red-300">
                        {' '}
                        · {sum.flag} red flag{sum.flag === 1 ? '' : 's'}
                     </span>
                  ) : null}
                  {sum.none ? <span> · {sum.none} not yet</span> : null}
               </p>
            ) : null}
         </div>
         <p className="mt-0.5 text-xs text-[#8c7fa3]">
            What they said on top · each check below · paying us back is the hardest to fake
            {risk ? ' · tap a bar for the checks behind it' : ''}
         </p>
         {risk === null && steps ? (
            <p className="mt-1 text-xs font-bold text-amber-300">Risk check didn't load: colours are a rough read</p>
         ) : null}

         {error ? <p className="mt-3 text-sm font-bold text-red-300">{error}</p> : null}
         <ol className="mt-3 flex flex-col items-center gap-1.5">
            {steps
               ? steps.map((s, i) => {
                    const st = STYLE[s.status];
                    const expanded = open === s.key;
                    const body = (
                       <>
                          <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-sm font-black">
                             <span>
                                {s.icon} {s.label}
                             </span>
                             <span className={`rounded-full px-2 py-px text-[11px] font-black uppercase tracking-wide ${st.chip}`}>
                                {st.word}
                             </span>
                             {s.sources?.length ? <span className="text-xs text-[#a89bb8]">{expanded ? '▴' : '▾'}</span> : null}
                          </p>
                          <p className="mt-0.5 break-words text-xs leading-snug text-[#e4dcf0]">{s.evidence}</p>
                          {s.reasons?.length && !expanded ? (
                             <p className="mt-0.5 break-words text-xs font-bold leading-snug">
                                {s.reasons.slice(0, 2).join(' · ')}
                                {s.reasons.length > 2 ? ` · +${s.reasons.length - 2} more` : ''}
                             </p>
                          ) : null}
                          {expanded && s.sources ? <CheckList checks={s.sources} /> : null}
                       </>
                    );
                    return (
                       <li
                          className={`rounded-xl border-2 text-center ${st.bar}`}
                          data-status={s.status}
                          data-step={s.key}
                          key={s.key}
                          style={{ width: expanded ? '100%' : width(i) }}
                       >
                          {s.sources?.length ? (
                             <button
                                aria-expanded={expanded}
                                className="w-full px-3 py-2 text-center"
                                onClick={() => setOpen(expanded ? null : s.key)}
                                type="button"
                             >
                                {body}
                             </button>
                          ) : (
                             <div className="px-3 py-2">{body}</div>
                          )}
                       </li>
                    );
                 })
               : error
                 ? null
                 : Array.from({ length: 7 }, (_, i) => (
                      <li className="h-12 animate-pulse rounded-xl bg-[#241044]" key={i} style={{ width: width(i) }} />
                   ))}
         </ol>

         {steps && extra.length ? (
            <div className="mt-3">
               <p className="text-xs font-black uppercase text-[#a89bb8]">Also checked</p>
               <CheckList checks={extra} />
            </div>
         ) : null}
         {steps && last ? (
            <div className="mt-3 rounded-xl bg-[#241044] p-2.5 text-xs" data-testid="truth-funnel-last">
               <p className="font-black">
                  Last shown to the team: {VERDICT[last.verdict]} · {STAGE[last.stage] ?? last.stage} · {bkk(last.created_at)}
               </p>
               {last.ai?.summary ? <p className="mt-0.5 text-[#cfc6dd]">{last.ai.summary}</p> : null}
            </div>
         ) : null}
      </section>
   );
}

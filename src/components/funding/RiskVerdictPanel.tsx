import { useState } from 'react';

import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';

import type { RiskCheck, RiskVerdict } from '@/lib/loanNotes/api';

// The one risk check in the Fund popup (George, 2026-12-02: "check for fraud clues, mule accounts… 1 by 1 by 1…
// tell us before we fund them"). The same read the team got under the new-request card: the verdict, the AI's
// summary, and every check in order. Red / yellow checks are open; "Show all checks" lists the green ones too.
// Advisory: the 🔴 tick lives in FundingMethodModal; this panel never blocks on its own.

const ICON: Record<RiskCheck['status'], string> = { ok: '✅', watch: '🟡', stop: '🔴', none: '⚪' };

const VERDICT_STYLE: Record<RiskVerdict['verdict'], { label: string; box: string; text: string }> = {
   go: { label: '🟢 Go', box: 'bg-[#e7f6ec]', text: 'text-[#1f7a3d]' },
   careful: { label: '🟡 Careful', box: 'bg-[#fff4dc]', text: 'text-[#8a5a00]' },
   stop: { label: '🔴 Stop — check before funding', box: 'bg-[#fde8e8]', text: 'text-[#a12020]' }
};

const CheckRow = ({ check, n }: { check: RiskCheck; n: number }) => (
   <li className="text-md-b3 text-md-heading">
      <span className="tabular-nums text-md-neutral-1200">{n}.</span> {ICON[check.status]}{' '}
      <span className="font-semibold">{check.title}</span>
      {check.status !== 'ok' && check.lines.length ? (
         <ul className="ml-5 mt-0.5 space-y-0.5">
            {check.lines.map((line) => (
               <li key={line} className="text-md-neutral-1500">
                  {line}
               </li>
            ))}
         </ul>
      ) : null}
   </li>
);

export default function RiskVerdictPanel({
   verdict,
   onRerun,
   rerunning
}: {
   verdict: RiskVerdict;
   onRerun: () => void;
   rerunning: boolean;
}) {
   const [showAll, setShowAll] = useState(false);
   const style = VERDICT_STYLE[verdict.verdict];
   const flagged = verdict.checks.map((c, i) => ({ c, n: i + 1 })).filter(({ c }) => c.status === 'stop' || c.status === 'watch');
   const shown = showAll ? verdict.checks.map((c, i) => ({ c, n: i + 1 })) : flagged;
   const clear = verdict.checks.filter((c) => c.status === 'ok').length;

   return (
      <section className="mb-md-3 rounded-[16px] border border-[#f0f0f0] p-md-3" aria-label="Risk check">
         <div className="flex items-start justify-between gap-2">
            <div>
               <p className="text-md-b3 text-[#585858]">Risk check · {verdict.checks.length} checks</p>
               <p className={`mt-0.5 inline-block rounded-md-pill px-2.5 py-0.5 text-md-b2 font-semibold ${style.box} ${style.text}`}>
                  {style.label}
                  {verdict.verdict !== verdict.rule_verdict ? ' (raised by the AI)' : ''}
               </p>
            </div>
            <button
               type="button"
               onClick={onRerun}
               disabled={rerunning}
               className="flex shrink-0 items-center gap-1 rounded-md-pill border border-[#e4e0ea] px-3 py-1 text-md-b3 font-semibold text-md-heading hover:bg-[#f5f2f8] disabled:opacity-50"
            >
               <RefreshCw className={`h-3.5 w-3.5 ${rerunning ? 'animate-spin' : ''}`} aria-hidden />
               {rerunning ? 'Checking…' : 'Run again'}
            </button>
         </div>

         {verdict.ai?.summary ? <p className="mt-md-2 text-md-b2 text-md-heading">🤖 {verdict.ai.summary}</p> : null}
         {verdict.ai?.error ? (
            <p className="mt-md-2 text-md-b3 text-md-neutral-1200">No new AI read this time. AI results below are saved ones, with their dates.</p>
         ) : null}

         {shown.length ? (
            <ul className="mt-md-2 space-y-1">
               {shown.map(({ c, n }) => (
                  <CheckRow key={c.key} check={c} n={n} />
               ))}
            </ul>
         ) : null}
         <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-md-2 flex items-center gap-1 text-md-b3 font-semibold text-md-neutral-1500 underline"
         >
            {showAll ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
            {showAll ? 'Show only the flagged checks' : `Show all checks (${clear} clear)`}
         </button>
      </section>
   );
}

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Briefcase, Dices, Rocket } from 'lucide-react';

import { buildEmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { EmmaChecklistBlock } from '@/app/admin/scorecard/EmmaChecklistBlock';
import { HouseholdBlock } from '@/app/admin/scorecard/HouseholdBlock';
import { IncomeBlock } from '@/app/admin/scorecard/IncomeBlock';
import { readMoneyAnswers } from '@/app/admin/scorecard/moneyAsks';
import { MoneyGoesBlock } from '@/app/admin/scorecard/MoneyGoesBlock';
import { PapersPassBlock } from '@/app/admin/scorecard/PapersPassBlock';
import { BOX } from '@/app/admin/scorecard/scorecardLook';
import {
   axisPoint,
   band,
   type Band,
   boxText,
   buildScorecard,
   type CellKey,
   polygonPoints,
   type Scorecard,
   type ScorecardAxis,
   type ScoreCell,
   seenText,
   WEAK_MUST_TITLE,
   weakMustText,
   withMetrics
} from '@/app/admin/scorecard/scorecardModel';
import {
   loadsComplete,
   papersAreTheirs,
   RISK_RETRY_MS,
   SAVE_DELAY_MS,
   saveScorecard,
   type ScorecardLoads,
   toStoredRow
} from '@/app/admin/scorecard/scorecardStore';
import { sharedAiRead, sharedDossier, sharedIncomeDocs, sharedRiskChecks } from '@/app/admin/sharedLoads';
import { type EvidenceLoad, sharedEvidence } from '@/app/admin/user/evidenceApi';
import type { Dossier, LoanOutcome } from '@/app/admin/user/userDossierModel';
import type { JobStartBand } from '@/lib/evidence/claims';
import type { WhoAnswer } from '@/lib/moneyGoes/whoIsThis';
import { isVagueReason } from '@/lib/sickReason';
import { getLoanSickInfo } from '@/lib/sickReasonApi';

// The borrower scorecard (call sheet, above the Truth funnel; Admin → Users → a person, above the Truth funnel):
// each part of a borrower as a number 0-100 with one colour rule, the three musts on top and a small polygon. Team
// only. Numbers come from scorecardModel.ts. Every read here is shared with what the screen already loads
// (sharedLoads.ts, evidenceApi.ts); each one failing shows as "not seen yet", never an error.
// The numbers it worked out are saved (scorecardStore.ts) so the Users tab can sort by them, but only when all four
// reads worked: a failed read must never overwrite a stored number with "not seen yet". The person's AI read
// (aiReads.ts) is a fifth, optional read: when it fails the card is built and saved as if there were none.
const DOT: Record<Band, string> = { good: 'text-emerald-500', check: 'text-amber-400', weak: 'text-red-500', none: 'text-[#8c7fa3]' };
const VERDICT: Record<'go' | 'careful' | 'stop', { text: string; chip: string }> = {
   go: { text: 'Go', chip: 'bg-emerald-500 text-[#06281b]' },
   careful: { text: 'Careful', chip: 'bg-amber-400 text-[#2b1a00]' },
   stop: { text: 'Stop', chip: 'bg-red-500 text-white' }
};
const MUST_ICON = { gambling: Dices, job: Briefcase, ambition: Rocket } as const;
const OUTCOME: Record<LoanOutcome, { box: string; word: string }> = {
   on_time: { box: 'bg-emerald-500', word: 'on time' },
   late: { box: 'bg-red-500', word: 'late' },
   overdue: { box: 'bg-red-500', word: 'overdue' },
   open: { box: 'border-2 border-[#8c7fa3]', word: 'open' },
   refunded: { box: 'border border-dashed border-[#4a3a66]', word: 'refunded' },
   requested: { box: 'border border-dashed border-[#4a3a66]', word: 'requested' }
};
/** Below this width (the call sheet's left column) the polygon stacks over the musts and groups go one column. */
const NARROW_PX = 520;

/** `notCollected`: a borrower who has had a loan; an empty box then reads as "not collected", not "not seen yet". */
function Num({
   score,
   notCollected = false,
   ai = false,
   cellKey
}: {
   score: number | null;
   notCollected?: boolean;
   ai?: boolean;
   cellKey?: CellKey;
}) {
   // A low number that rests only on an AI read is drawn amber (check it), never red.
   const drawn = ai && band(score) === 'weak' ? 'check' : band(score);
   if (score == null && notCollected) {
      return (
         <span
            className="grid h-8 w-10 shrink-0 place-items-center rounded-lg border border-dashed border-[#4a3a66] text-sm font-black text-[#8c7fa3]"
            data-band="none"
            title="Not collected for this borrower"
         >
            –
         </span>
      );
   }
   return (
      <span
         className={`grid h-8 min-w-10 shrink-0 place-items-center rounded-lg px-1.5 text-sm font-black tabular-nums ${BOX[drawn]}`}
         data-band={drawn}
      >
         {score == null ? '–' : cellKey ? boxText(cellKey, score) : score}
      </span>
   );
}

/** The small tag beside a label whose number rests on an AI read. */
function AiTag() {
   return (
      <span
         className="rounded-full bg-sky-900/50 px-1.5 text-[10px] font-black uppercase tracking-wide text-sky-300"
         data-testid="scorecard-ai-tag"
         title="This number comes from an AI read of what they wrote or said, not from a tap or a paper. It never fails a must."
      >
         AI read
      </span>
   );
}

/** `clamp`: one line of fact (the full line on hover), for the narrow call-sheet column. */
function Row({ c, clamp = false, funded = false }: { c: ScoreCell; clamp?: boolean; funded?: boolean }) {
   const Icon = c.group === 'musts' ? MUST_ICON[c.key as keyof typeof MUST_ICON] : null;
   return (
      <li className="flex items-center gap-2" data-cell={c.key}>
         <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-black leading-tight">
               {Icon ? <Icon aria-hidden="true" className="size-3.5 shrink-0 text-[#a89bb8]" /> : null}
               <span>{c.label}</span>
               {c.ai ? <AiTag /> : null}
            </p>
            <p
               className={`mt-0.5 break-words text-xs leading-snug text-[#cfc6dd] ${clamp ? 'line-clamp-1' : ''}`}
               title={clamp ? c.fact : undefined}
            >
               {c.fact}
            </p>
         </div>
         <Num ai={Boolean(c.ai) && !c.weakWithoutAi} cellKey={c.key} notCollected={funded} score={c.score} />
      </li>
   );
}

const W = 300;
const H = 250;
const CX = W / 2;
const CY = 124;
const R = 70;

/** Hand-drawn: the shape goes through the axes we have; a missing one is a dashed spoke with a hollow dot. */
function Polygon({ axes, small = false }: { axes: ScorecardAxis[]; small?: boolean }) {
   const n = axes.length;
   const at = (i: number, r: number) => axisPoint(i, n, CX, CY, r);
   const points = polygonPoints(
      axes.map((a) => a.value),
      CX,
      CY,
      R
   );
   const ring = (r: number) =>
      axes
         .map((_, i) => at(i, r))
         .map((p) => `${p.x},${p.y}`)
         .join(' ');
   const label = axes.map((a) => `${a.label} ${a.value == null ? 'not seen yet' : a.value}`).join(', ');
   return (
      <svg
         aria-label={`Scorecard shape: ${label}`}
         className={`mx-auto block h-auto w-full ${small ? 'max-w-[250px]' : 'max-w-[300px]'}`}
         role="img"
         viewBox={`0 0 ${W} ${H}`}
      >
         <g className="text-[#4a3a66]">
            <polygon fill="none" points={ring(R)} stroke="currentColor" strokeOpacity={0.55} />
            <polygon fill="none" points={ring(R / 2)} stroke="currentColor" strokeDasharray="2 3" strokeOpacity={0.55} />
            {axes.map((a, i) => (
               <line
                  key={a.key}
                  stroke="currentColor"
                  strokeDasharray={a.value == null ? '3 3' : undefined}
                  strokeOpacity={a.value == null ? 0.8 : 0.4}
                  x1={CX}
                  x2={at(i, R).x}
                  y1={CY}
                  y2={at(i, R).y}
               />
            ))}
         </g>
         {points.length >= 3 ? (
            <polygon
               className="text-[#6b55f7]"
               fill="currentColor"
               fillOpacity={0.22}
               points={points.map((p) => `${p.x},${p.y}`).join(' ')}
               stroke="currentColor"
               strokeLinejoin="round"
               strokeWidth={2}
            />
         ) : null}
         {points.map((p) => (
            <circle className={DOT[band(axes[p.i].value)]} cx={p.x} cy={p.y} fill="currentColor" key={axes[p.i].key} r={3.5} />
         ))}
         {axes.map((a, i) =>
            a.value == null ? (
               <circle
                  className="text-[#8c7fa3]"
                  cx={at(i, R).x}
                  cy={at(i, R).y}
                  fill="none"
                  key={a.key}
                  r={3.5}
                  stroke="currentColor"
                  strokeWidth={1.5}
               />
            ) : null
         )}
         {axes.map((a, i) => {
            // Name on one line, the number (or "not seen yet") under it, kept clear of the shape.
            const p = at(i, R + 10);
            const anchor = Math.abs(p.x - CX) < 6 ? 'middle' : p.x > CX ? 'start' : 'end';
            const top = p.y < CY - R * 0.6 ? p.y - 15 : p.y > CY + R * 0.6 ? p.y + 9 : p.y - 3;
            const muted = a.value == null;
            return (
               <text
                  className={muted ? 'text-[#8c7fa3]' : 'text-[#cfc6dd]'}
                  fill="currentColor"
                  fontSize={10.5}
                  key={a.key}
                  textAnchor={anchor}
                  x={p.x}
                  y={top}
               >
                  <tspan fontWeight={muted ? 600 : 800}>{muted ? `${a.label} ·` : a.label}</tspan>
                  <tspan
                     className={muted ? undefined : DOT[band(a.value)]}
                     dy={12}
                     fontWeight={muted ? 500 : 900}
                     style={{ fontVariantNumeric: 'tabular-nums' }}
                     x={p.x}
                  >
                     {muted ? 'not seen yet' : a.value}
                  </tspan>
               </text>
            );
         })}
      </svg>
   );
}

/** No gambling and a real person: passed or not, as chips under the shape (they are not drawn on it). */
function Chips({ chips }: { chips: ScorecardAxis[] }) {
   const LOOK: Record<Band, { chip: string; mark: string; word: string }> = {
      good: { chip: 'bg-emerald-500/15 text-emerald-500', mark: '✓', word: 'passed' },
      check: { chip: 'bg-amber-400/20 text-amber-500', mark: '!', word: 'check' },
      weak: { chip: 'bg-red-500 text-white', mark: '✕', word: 'failed' },
      none: { chip: 'border border-dashed border-[#4a3a66] text-[#8c7fa3]', mark: '–', word: 'not seen yet' }
   };
   return (
      <div className="mt-1 flex flex-wrap justify-center gap-1.5" data-testid="scorecard-chips">
         {chips.map((c) => {
            const look = LOOK[band(c.value)];
            return (
               <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-black ${look.chip}`}
                  data-chip={c.key}
                  key={c.key}
                  title={`${c.label}: ${look.word}`}
               >
                  {look.mark} {c.label}
               </span>
            );
         })}
      </div>
   );
}

function Header({ card }: { card: Scorecard }) {
   const weak = weakMustText(card.weakMusts);
   const v = card.verdict && card.showVerdict ? VERDICT[card.verdict] : null;
   return (
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
         <div className="min-w-0">
            <p className="text-base font-black leading-tight">{card.name}</p>
            {card.line ? <p className="mt-0.5 text-xs text-[#8c7fa3]">{card.line}</p> : null}
            {card.who ? (
               <p className="mt-0.5 text-xs text-[#a89bb8]" data-testid="scorecard-who" title="AI read of what they wrote or said">
                  {card.who}
               </p>
            ) : null}
         </div>
         <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap justify-end gap-1">
               {weak ? (
                  <span
                     className="rounded-full bg-red-500 px-2 py-px text-[11px] font-black tracking-wide text-white"
                     data-testid="scorecard-weak-must"
                     title={WEAK_MUST_TITLE}
                  >
                     {weak}
                  </span>
               ) : null}
               {v ? (
                  <span
                     className={`rounded-full px-2 py-px text-[11px] font-black uppercase tracking-wide ${v.chip}`}
                     data-testid="scorecard-verdict"
                  >
                     {v.text}
                  </span>
               ) : card.nothingYet ? (
                  <span
                     className="rounded-full bg-[#2a1453] px-2 py-px text-[11px] font-black uppercase tracking-wide text-[#a89bb8]"
                     data-testid="scorecard-verdict"
                  >
                     Nothing yet
                  </span>
               ) : null}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#a89bb8]">
               <span className="tabular-nums">{seenText(card.seen)}</span>
               <span aria-hidden="true" className="flex gap-px">
                  {card.cells.map((c) => (
                     <span className={`h-2 w-1.5 rounded-sm ${c.score == null ? 'bg-[#2a1453]' : 'bg-[#6b55f7]'}`} key={c.key} />
                  ))}
               </span>
            </div>
         </div>
      </div>
   );
}

function LastFive({ last5 }: { last5: Scorecard['last5'] }) {
   return (
      <div className="flex items-center gap-2">
         <span className="text-[11px] font-bold text-[#a89bb8]">Last 5 loans</span>
         <span className="flex gap-1">
            {last5.map(({ key, outcome: o }) => (
               <span
                  className={`size-4 rounded ${o ? OUTCOME[o].box : 'border border-dashed border-[#4a3a66]'}`}
                  data-outcome={o ?? 'empty'}
                  key={key}
                  title={o ? OUTCOME[o].word : 'no loan yet'}
               />
            ))}
         </span>
      </div>
   );
}

function Skeleton() {
   return (
      <div aria-busy="true" className="mt-3 space-y-2">
         <div className="h-36 animate-pulse rounded-xl bg-[#241044]" />
         {Array.from({ length: 3 }, (_, i) => (
            <div className="h-9 animate-pulse rounded-xl bg-[#241044]" key={i} />
         ))}
      </div>
   );
}

/** The worked-out card (no reads): header, polygon, the three musts and the groups. */
export function ScorecardBody({
   card,
   narrow = false,
   said
}: {
   card: Scorecard;
   narrow?: boolean;
   /** What the borrower said each asked-about recipient is (moneyAsks.ts), by question key. */
   said?: ReadonlyMap<string, WhoAnswer>;
}) {
   return (
      <>
         <Header card={card} />
         <div className={`mt-3 grid gap-3 ${narrow ? '' : 'grid-cols-[minmax(0,18rem)_minmax(0,1fr)] items-center'}`}>
            <div>
               <Polygon axes={card.axes} small={narrow} />
               <Chips chips={card.chips} />
            </div>
            <div>
               <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">The three musts</p>
               <ul className="mt-1.5 space-y-2">
                  {card.musts.map((c) => (
                     <Row c={c} funded={card.funded} key={c.key} />
                  ))}
               </ul>
            </div>
         </div>
         {card.income ? <IncomeBlock income={card.income} /> : null}
         {card.household ? <HouseholdBlock household={card.household} /> : null}
         {card.goes ? <MoneyGoesBlock goes={card.goes} said={said} /> : null}
         <div className={`mt-3 grid gap-x-5 border-t border-[#2a1453] pt-3 ${narrow ? 'gap-y-2.5' : 'grid-cols-2 gap-y-3'}`}>
            {card.groups.map((g) => (
               <div data-group={g.key} key={g.key}>
                  <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">{g.label}</p>
                  <ul className={`mt-1.5 ${narrow ? 'space-y-1.5' : 'space-y-2'}`}>
                     {g.cells.map((c) => (
                        <Row c={c} clamp={narrow} funded={card.funded} key={c.key} />
                     ))}
                  </ul>
                  {g.key === 'record' ? (
                     <div className="mt-2">
                        <LastFive last5={card.last5} />
                     </div>
                  ) : null}
               </div>
            ))}
         </div>
         <p className="mt-3 text-[11px] text-[#8c7fa3]">
            70 and up, good · 50 to 69, check · under 50, weak · grey, not seen yet
            {card.funded ? ' · dashed, not collected for this borrower' : ''}
         </p>
      </>
   );
}

const settle = <T,>(p: Promise<T>): Promise<T | null> =>
   p.then(
      (x) => x,
      () => null
   );

export default function BorrowerScorecard({
   userId,
   dossier,
   evidenceLoad,
   ambitionOverride,
   jobTimeOverride
}: {
   userId: string;
   dossier?: Dossier | null;
   /** The evidence read the page already started (the user page shares it with the Evidence section). */
   evidenceLoad?: Promise<EvidenceLoad>;
   /** The call sheet's live Ambition tap: undefined = what was saved, null = cleared. */
   ambitionOverride?: number | null;
   /** The call sheet's live "How long in this job?" tap: undefined = what was saved, null = cleared. */
   jobTimeOverride?: JobStartBand | null;
}) {
   const [loaded, setLoaded] = useState<ScorecardLoads | null>(null);
   /** The last row this card saved (as JSON): the same numbers again are not written twice. */
   const lastSaved = useRef<string | null>(null);
   const ref = useRef<HTMLElement | null>(null);
   const [narrow, setNarrow] = useState(false);

   useEffect(() => {
      let live = true;
      let retry: ReturnType<typeof setTimeout> | undefined;
      void Promise.all([
         dossier !== undefined ? Promise.resolve(dossier) : settle(sharedDossier(userId)),
         settle(evidenceLoad ?? sharedEvidence(userId)),
         settle(sharedIncomeDocs(userId)),
         settle(sharedRiskChecks(userId)),
         // Optional: a failed AI read is the same as none, and never stops the card or the save.
         settle(sharedAiRead(userId))
      ]).then(([d, evidence, docs, risk, aiRead]) => {
         if (!live) return;
         setLoaded({ userId, dossier: d, evidence, docs: docs ? withMetrics(docs, d?.income_docs) : null, risk, aiRead });
         if (risk) return;
         // The risk check failed: ask once more in 3 seconds. Only this card's read; the Truth funnel next to it
         // keeps what it got. On success the card shows Go / Stop and saves, by the usual rule.
         retry = setTimeout(() => {
            void settle(sharedRiskChecks(userId)).then((again) => {
               if (!live || !again) return;
               setLoaded((prev) => (prev && prev.userId === userId ? { ...prev, risk: again } : prev));
            });
         }, RISK_RETRY_MS);
      });
      return () => {
         live = false;
         clearTimeout(retry);
      };
   }, [userId, dossier, evidenceLoad]);

   useEffect(() => {
      const el = ref.current;
      if (!el || typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver((entries) => setNarrow((entries[0]?.contentRect.width ?? 1000) < NARROW_PX));
      ro.observe(el);
      return () => ro.disconnect();
   }, []);

   // What they said each asked-about recipient is: optional, shown when it loads, never saved from here.
   const [said, setSaid] = useState<ReadonlyMap<string, WhoAnswer> | undefined>(undefined);
   useEffect(() => {
      let live = true;
      setSaid(undefined);
      void readMoneyAnswers(userId).then((answers) => {
         if (live && answers.size) setSaid(answers);
      });
      return () => {
         live = false;
      };
   }, [userId]);

   // "Emergency" alone does not say it is for a bill; what they tapped on "What happened?" does. Optional, as above.
   const newest = loaded?.dossier?.loans?.find((l) => l.reason?.trim());
   const vagueLoan = loaded?.userId === userId && newest && isVagueReason(newest.reason ?? '') ? newest.id : null;
   const [happened, setHappened] = useState<{ loan: string; what: string | null } | null>(null);
   useEffect(() => {
      if (!vagueLoan) return undefined;
      let live = true;
      void settle(getLoanSickInfo(vagueLoan)).then((info) => {
         if (live) setHappened({ loan: vagueLoan, what: info?.answers?.what_happened ?? null });
      });
      return () => {
         live = false;
      };
   }, [vagueLoan]);
   const whatHappened = vagueLoan && happened?.loan === vagueLoan ? happened.what : null;

   const card = useMemo(() => {
      if (!loaded) return null;
      // A surprise in one person's data must never take the call sheet or the user page down with it.
      try {
         return buildScorecard({
            dossier: loaded.dossier,
            evidence: loaded.evidence,
            incomeDocs: loaded.docs,
            risk: loaded.risk,
            aiRead: loaded.aiRead ?? null,
            ambitionOverride,
            jobTimeOverride,
            now: Date.now()
         });
      } catch {
         return 'failed' as const;
      }
   }, [loaded, ambitionOverride, jobTimeOverride]);

   // Emma's list: on top, from the same reads. Built on its own so a surprise in it never hides the card (or the
   // other way round); null = not loaded yet, or it could not be worked out.
   const checklist = useMemo(() => {
      // No dossier (the read failed): nothing to list, rather than 13 false "Missing".
      if (!loaded?.dossier) return null;
      try {
         return buildEmmaChecklist({
            dossier: loaded.dossier,
            income: card && card !== 'failed' ? card.income : null,
            evidenceRows: loaded.evidence?.rows ?? null,
            jobTimeOverride,
            whatHappened,
            checks: papersAreTheirs(loaded, userId)
               ? { docs: loaded.docs, scans: loaded.evidence?.scans ?? null, now: Date.now() }
               : undefined
         });
      } catch {
         return null;
      }
   }, [loaded, card, jobTimeOverride, whatHappened, userId]);

   // Save the numbers once they have been still for SAVE_DELAY_MS. Never for another person's reads, a failed read
   // or a card that failed; never the same row twice. A failed save is silent: the stored numbers stay as they were.
   useEffect(() => {
      if (!loaded || !card || card === 'failed' || !loadsComplete(loaded, userId)) return undefined;
      const row = JSON.stringify(toStoredRow(userId, card));
      if (row === lastSaved.current) return undefined;
      const timer = setTimeout(() => {
         lastSaved.current = row;
         void saveScorecard(userId, card).then((ok) => {
            // Not saved: let the next change (or the same numbers again) try once more.
            if (!ok && lastSaved.current === row) lastSaved.current = null;
         });
      }, SAVE_DELAY_MS);
      return () => clearTimeout(timer);
   }, [loaded, card, userId]);

   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#14062b] p-4 text-white" data-testid="borrower-scorecard" ref={ref}>
         {checklist ? <EmmaChecklistBlock checklist={checklist} narrow={narrow} /> : null}
         <PapersPassBlock key={userId} userId={userId} />
         {!card ? (
            <>
               <p className="text-base font-black">Scorecard</p>
               <Skeleton />
            </>
         ) : card === 'failed' ? (
            <>
               <p className="text-base font-black">Scorecard</p>
               <p className="mt-1 text-xs text-[#cfc6dd]" data-testid="scorecard-failed">
                  Could not work out the numbers for this person. Everything below is unchanged.
               </p>
            </>
         ) : (
            <ScorecardBody card={card} narrow={narrow} said={said} />
         )}
      </section>
   );
}

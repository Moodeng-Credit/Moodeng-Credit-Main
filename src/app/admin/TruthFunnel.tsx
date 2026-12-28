'use client';

import { useEffect, useMemo, useState } from 'react';

import { ArrowDown, ChevronDown, Circle, CircleCheck, MessageSquareText, OctagonAlert, Phone, TriangleAlert } from 'lucide-react';

import type { AdminProofRequest, AdminRiskCheck, AdminRiskChecks } from '@/app/admin/adminSupabase';
import { allWorries } from '@/app/admin/proof/paperWorries';
import WorryProof from '@/app/admin/proof/WorryProof';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { OpenFile } from '@/app/admin/scorecard/NotAddingUpBlock';
import { withSender } from '@/app/admin/scorecard/notAddingUpInput';
import { payLandingOf } from '@/app/admin/scorecard/payRouteView';
import { sharedDossier, sharedIncomeDocs, sharedProofRequests, sharedRiskChecks } from '@/app/admin/sharedLoads';
import {
   firstCallAt,
   otherChecks,
   splitAtCall,
   truthFunnel,
   type TruthStatus,
   type TruthStep,
   truthSummary
} from '@/app/admin/truthFunnelModel';
import { withReads } from '@/app/admin/user/evidenceInput';
import { joinLines, OLD_CHECK } from '@/app/admin/user/limitHistoryModel';
import { CARD, StatusIcon } from '@/app/admin/user/pageParts';
import { bkkDate, type Dossier } from '@/app/admin/user/userDossierModel';

import { ownLook } from '../../../supabase/functions/_shared/payLanded';

// The truth funnel: what they told us first, then each check of it, down to paying us back, each one harder to fake
// than the last. Red and yellow come from the same 12 risk checks as the call post and the Fund window; a step opens to
// show which checks it is made of. Team only. See truthFunnelModel.ts.
// Drawn as a funnel: one block per step, each narrower than the one above, an arrow between them.
// Once they have had their call it is two parts: a tinted one for that first call, with its date, and a plain one for
// what came after it, so nobody reads the old call as being about the request they have now.

const LOOK: Record<TruthStatus, { Icon: typeof Circle; tone: string; block: string; word: string }> = {
   said: { Icon: MessageSquareText, tone: 'text-[#cfc6dd]', block: 'border-[#3d1f6e] bg-[#1c0a3a]', word: 'What they said' },
   proven: { Icon: CircleCheck, tone: 'text-emerald-300', block: 'border-emerald-800 bg-emerald-950', word: 'Proven' },
   check: { Icon: TriangleAlert, tone: 'text-amber-300', block: 'border-amber-800 bg-amber-950', word: 'Check' },
   flag: { Icon: OctagonAlert, tone: 'text-red-300', block: 'border-red-800 bg-red-950', word: 'Red flag' },
   none: { Icon: Circle, tone: 'text-[#cfc6dd]', block: 'border-dashed border-[#3d1f6e] bg-[#1c0a3a]', word: 'Not yet' }
};
/** The top block is full width, each one below it 5 points narrower: the funnel. An open one takes the full width. */
const blockWidth = (i: number) => `${100 - i * 5}%`;
const VERDICT: Record<'go' | 'careful' | 'stop', string> = { go: 'Go', careful: 'Careful', stop: 'Stop' };
const STAGE: Record<string, string> = { pre_call: 'before the call', pre_fund: 'before funding', manual: 'run again in the Fund window' };
const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The steps are also written for Telegram: their tick becomes a word, and the coloured dots go (the icon says it). */
const plain = (t: string) =>
   t
      .replace(/ ✓/g, ' confirmed')
      .replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '')
      .trim();

/** Under a saved read that says the pay is not seen landing: what our own look found. */
function OwnLook({ texts, landing }: { texts: ReadonlyArray<string | null | undefined>; landing: unknown }) {
   const found = ownLook(texts, landing);
   return found ? <span className="mt-0.5 block text-[13px] leading-snug text-[#cfc6dd]">{found}</span> : null;
}

/** What is wrong with their papers, each with the evidence for it. */
function Worries({ step }: { step: TruthStep }) {
   return step.worries?.length ? (
      <ul className="mt-2 space-y-3">
         {step.worries.map((w) => (
            <li className="flex items-start gap-2 text-[14px] leading-snug" key={`${w.code}-${w.fact}`}>
               <StatusIcon status={w.level === 'red' ? 'stop' : 'watch'} />
               <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white">{w.title}</p>
                  <WorryProof worry={w} />
               </div>
            </li>
         ))}
      </ul>
   ) : null;
}

function CheckList({ checks, landing }: { checks: AdminRiskCheck[]; landing: unknown }) {
   return (
      <ul className="mt-2 space-y-1.5">
         {checks.map((c) => (
            <li className="flex items-start gap-2 text-[13px] leading-snug" key={c.key}>
               <StatusIcon status={c.status} />
               <span className="min-w-0">
                  <span className="font-semibold text-white">{c.title}</span>
                  {c.lines.length ? <span className="block text-[#cfc6dd]">{joinLines(c.lines.map(plain))}</span> : null}
                  <OwnLook landing={landing} texts={c.lines} />
               </span>
            </li>
         ))}
      </ul>
   );
}

/** The last verdict the team was shown, in its own words. The page has all their loans, so a missing one is really gone. */
export function LastCheck({
   last,
   loans,
   landing
}: {
   last: NonNullable<AdminRiskChecks['last']>;
   loans: ReadonlyArray<{ id: string }> | null | undefined;
   landing: unknown;
}) {
   const gone = Boolean(last.loan_id && loans && !loans.some((l) => l.id === last.loan_id));
   return (
      <div className="mt-3 border-t border-[#2a1453] pt-3 text-[13px]" data-testid="truth-funnel-last">
         <p className="font-semibold">
            Last shown to the team: {VERDICT[last.verdict]}, {STAGE[last.stage] ?? last.stage}, {bkk(last.created_at)}
         </p>
         {gone ? <p className="mt-0.5 font-semibold text-white">{OLD_CHECK}</p> : null}
         {last.ai?.summary ? <p className="mt-0.5 text-[#cfc6dd]">{last.ai.summary}</p> : null}
         <OwnLook landing={landing} texts={[last.ai?.summary]} />
      </div>
   );
}

/** "3 proven, 1 to check": the count of one list of layers. */
function Summary({ steps, quiet }: { steps: TruthStep[]; quiet: string }) {
   const sum = truthSummary(steps);
   return (
      <p className="mt-1.5 text-[13px] font-semibold">
         <span className={sum.proven ? 'text-emerald-300' : quiet}>{sum.proven} proven</span>
         {sum.check ? <span className="text-amber-300">, {sum.check} to check</span> : null}
         {sum.flag ? (
            <span className="text-red-300">
               , {sum.flag} red flag{sum.flag === 1 ? '' : 's'}
            </span>
         ) : null}
         {sum.none ? <span className={quiet}>, {sum.none} not yet</span> : null}
      </p>
   );
}

/** The funnel's blocks. `from` = how many blocks are above this list, so the second part goes on getting narrower. */
function Steps({
   steps,
   open,
   onToggle,
   landing,
   from = 0
}: {
   steps: TruthStep[];
   open: string | null;
   onToggle: (key: string) => void;
   landing: unknown;
   from?: number;
}) {
   return (
      <ol className="mt-3">
         {steps.map((s, i) => {
            const { Icon, tone, block, word } = LOOK[s.status];
            const expanded = open === s.key;
            const body = (
               <>
                  <span className="block text-[15px] font-bold leading-snug text-white">{s.label}</span>
                  <span className={`mt-0.5 flex items-center justify-center gap-1 text-[13px] font-semibold ${tone}`}>
                     <Icon aria-hidden="true" className="size-4 shrink-0" />
                     {word}
                     {s.sources?.length ? (
                        <ChevronDown
                           aria-hidden="true"
                           className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
                        />
                     ) : null}
                  </span>
                  <span className="mt-1 block text-balance break-words text-[13px] leading-snug text-[#cfc6dd]">{plain(s.evidence)}</span>
                  {s.reasons?.length && !expanded ? (
                     <span className={`mt-0.5 block text-balance break-words text-[13px] font-semibold leading-snug ${tone}`}>
                        {joinLines(s.reasons.slice(0, 2).map(plain))}
                        {s.reasons.length > 2 ? `, and ${s.reasons.length - 2} more` : ''}
                     </span>
                  ) : null}
               </>
            );
            return (
               <li data-status={s.status} data-step={s.key} key={s.key}>
                  {from + i > 0 ? <ArrowDown aria-hidden="true" className="mx-auto my-1 size-4 text-[#cfc6dd]" /> : null}
                  <div
                     className={`mx-auto rounded-xl border transition-[width] duration-200 ease-out motion-reduce:transition-none ${block}`}
                     style={{ width: expanded ? '100%' : blockWidth(from + i) }}
                  >
                     {s.sources?.length ? (
                        <button
                           aria-expanded={expanded}
                           className="block w-full rounded-xl px-3 py-2.5 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]"
                           onClick={() => onToggle(s.key)}
                           type="button"
                        >
                           {body}
                        </button>
                     ) : (
                        <div className="px-3 py-2.5 text-center">
                           {body}
                           {s.file ? (
                              <span className="mt-1 block text-[13px]">
                                 <OpenFile file={s.file} />
                              </span>
                           ) : null}
                        </div>
                     )}
                     {expanded && s.sources ? (
                        <div className="px-3 pb-3">
                           <Worries step={s} />
                           <CheckList checks={s.sources} landing={landing} />
                        </div>
                     ) : null}
                  </div>
               </li>
            );
         })}
      </ol>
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
      () =>
         d && requests && risk !== undefined
            ? truthFunnel(withReads(d, docs), requests, Date.now(), risk?.checks, docs && allWorries(docs))
            : null,
      [d, requests, risk, docs]
   );
   const extra = otherChecks(risk?.checks);
   const last = risk?.last;
   const callAt = useMemo(() => (d ? firstCallAt(d) : null), [d]);
   const parts = steps && d && callAt ? splitAtCall(steps, d, callAt) : null;
   // A check posted before that call belongs with it, not under "Since that call".
   const lastIsOld = Boolean(last && callAt && Date.parse(last.created_at) <= Date.parse(callAt));
   const landing = useMemo(() => payLandingOf(withSender(d, docs)?.user), [d, docs]);

   const rows = { open, landing, onToggle: (key: string) => setOpen(open === key ? null : key) };
   const lastCheck = steps && last ? <LastCheck landing={landing} last={last} loans={d?.loans} /> : null;
   const rough =
      risk === null && steps ? (
         <p className="mt-1 text-[13px] font-semibold text-amber-300">The risk check did not load, so this is a rough read</p>
      ) : null;
   const also =
      steps && extra.length ? (
         <div className="mt-5 border-t border-[#2a1453] pt-3">
            <p className="text-sm font-bold">Also checked</p>
            <CheckList checks={extra} landing={landing} />
         </div>
      ) : null;

   if (parts && callAt)
      return (
         <section className="overflow-hidden rounded-2xl border border-[#3d1f6e] bg-[#1c0a3a] text-white" data-testid="truth-funnel">
            <div className="border-b border-[#3d1f6e] bg-[#241044] px-5 py-5" data-testid="truth-funnel-call">
               <h2 className="text-lg font-bold">
                  <BentoIcon inline name="checks" size={26} />
                  Truth funnel
               </h2>
               <p className="mt-0.5 text-[13px] leading-snug text-[#cfc6dd]">Each step down is harder to fake.</p>
               <h3 className="mt-4 flex items-center gap-2 text-base font-bold">
                  <Phone aria-hidden="true" className="size-4 shrink-0" />
                  First call, {bkkDate(callAt)}
               </h3>
               <p className="mt-0.5 text-[13px] leading-snug text-[#cfc6dd]">What they told us then, and how it checks out today.</p>
               <Summary quiet="text-[#cfc6dd]" steps={parts.then} />
               {rough}
               <Steps {...rows} steps={parts.then} />
               {lastIsOld ? lastCheck : null}
            </div>
            <div className="px-5 pb-5 pt-4" data-testid="truth-funnel-since">
               <h3 className="text-base font-bold">Since that call</h3>
               <Summary quiet="text-[#a89bb8]" steps={parts.since} />
               <Steps {...rows} from={parts.then.length} steps={parts.since} />
               {also}
               {lastIsOld ? null : lastCheck}
            </div>
         </section>
      );

   return (
      <section className={`${CARD} text-white`} data-testid="truth-funnel">
         <h2 className="text-lg font-bold">
            <BentoIcon inline name="checks" size={26} />
            Truth funnel
         </h2>
         <p className="mt-0.5 text-[13px] leading-snug text-[#a89bb8]">
            What they said, then each check of it. Each step down is harder to fake.
         </p>
         {steps ? <Summary quiet="text-[#a89bb8]" steps={steps} /> : null}
         {rough}
         {error ? <p className="mt-3 text-sm font-semibold text-red-300">{error}</p> : null}
         {steps ? <Steps {...rows} steps={steps} /> : null}
         {!steps && !error ? (
            <ol className="mt-3">
               {Array.from({ length: 7 }, (_, i) => (
                  <li
                     className="mx-auto mb-6 h-16 animate-pulse rounded-xl bg-[#241044] motion-reduce:animate-none"
                     key={i}
                     style={{ width: blockWidth(i) }}
                  />
               ))}
            </ol>
         ) : null}
         {also}
         {lastCheck}
      </section>
   );
}

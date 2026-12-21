'use client';

import { useEffect, useMemo, useState } from 'react';

import { ChevronDown, Circle, CircleCheck, MessageSquareText, OctagonAlert, TriangleAlert } from 'lucide-react';

import type { AdminProofRequest, AdminRiskCheck, AdminRiskChecks } from '@/app/admin/adminSupabase';
import { withSender } from '@/app/admin/scorecard/notAddingUpInput';
import { payLandingOf } from '@/app/admin/scorecard/payRouteView';
import { sharedDossier, sharedIncomeDocs, sharedProofRequests, sharedRiskChecks } from '@/app/admin/sharedLoads';
import { otherChecks, truthFunnel, type TruthStatus, truthSummary } from '@/app/admin/truthFunnelModel';
import { withReads } from '@/app/admin/user/evidenceInput';
import { joinLines, OLD_CHECK } from '@/app/admin/user/limitHistoryModel';
import { CARD, StatusIcon } from '@/app/admin/user/pageParts';
import type { Dossier } from '@/app/admin/user/userDossierModel';

import { ownLook } from '../../../supabase/functions/_shared/payLanded';

// The truth funnel: what they told us first, then each check of it, down to paying us back, each one harder to fake
// than the last. Red and yellow come from the same 12 risk checks as the call post and the Fund window; a step opens to
// show which checks it is made of. Team only. See truthFunnelModel.ts.

const LOOK: Record<TruthStatus, { Icon: typeof Circle; tone: string; word: string }> = {
   said: { Icon: MessageSquareText, tone: 'text-[#a89bb8]', word: 'What they said' },
   proven: { Icon: CircleCheck, tone: 'text-emerald-300', word: 'Proven' },
   check: { Icon: TriangleAlert, tone: 'text-amber-300', word: 'Check' },
   flag: { Icon: OctagonAlert, tone: 'text-red-300', word: 'Red flag' },
   none: { Icon: Circle, tone: 'text-[#a89bb8]', word: 'Not yet' }
};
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
   const landing = useMemo(() => payLandingOf(withSender(d, docs)?.user), [d, docs]);

   return (
      <section className={`${CARD} text-white`} data-testid="truth-funnel">
         <h2 className="text-lg font-bold">Truth funnel</h2>
         <p className="mt-0.5 text-[13px] leading-snug text-[#a89bb8]">
            What they said, then each check of it. The further down, the harder to fake.
         </p>
         {sum ? (
            <p className="mt-1.5 text-[13px] font-semibold">
               <span className={sum.proven ? 'text-emerald-300' : 'text-[#a89bb8]'}>{sum.proven} proven</span>
               {sum.check ? <span className="text-amber-300">, {sum.check} to check</span> : null}
               {sum.flag ? (
                  <span className="text-red-300">
                     , {sum.flag} red flag{sum.flag === 1 ? '' : 's'}
                  </span>
               ) : null}
               {sum.none ? <span className="text-[#a89bb8]">, {sum.none} not yet</span> : null}
            </p>
         ) : null}
         {risk === null && steps ? (
            <p className="mt-1 text-[13px] font-semibold text-amber-300">The risk check did not load, so this is a rough read</p>
         ) : null}

         {error ? <p className="mt-3 text-sm font-semibold text-red-300">{error}</p> : null}
         <ol className="mt-3">
            {steps
               ? steps.map((s) => {
                    const { Icon, tone, word } = LOOK[s.status];
                    const expanded = open === s.key;
                    const body = (
                       <>
                          <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${tone}`} />
                          <span className="min-w-0 flex-1">
                             <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <span className="text-sm font-bold text-white">{s.label}</span>
                                <span className={`text-[13px] font-semibold ${tone}`}>{word}</span>
                             </span>
                             <span className="block break-words text-[13px] leading-snug text-[#cfc6dd]">{plain(s.evidence)}</span>
                             {s.reasons?.length && !expanded ? (
                                <span className={`block break-words text-[13px] leading-snug ${tone}`}>
                                   {joinLines(s.reasons.slice(0, 2).map(plain))}
                                   {s.reasons.length > 2 ? `, and ${s.reasons.length - 2} more` : ''}
                                </span>
                             ) : null}
                          </span>
                          {s.sources?.length ? (
                             <ChevronDown
                                aria-hidden="true"
                                className={`mt-0.5 size-4 shrink-0 text-[#a89bb8] transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
                             />
                          ) : null}
                       </>
                    );
                    return (
                       <li className="border-t border-[#2a1453]" data-status={s.status} data-step={s.key} key={s.key}>
                          {s.sources?.length ? (
                             <button
                                aria-expanded={expanded}
                                className="flex w-full items-start gap-2 rounded py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]"
                                onClick={() => setOpen(expanded ? null : s.key)}
                                type="button"
                             >
                                {body}
                             </button>
                          ) : (
                             <div className="flex items-start gap-2 py-2.5">{body}</div>
                          )}
                          {expanded && s.sources ? (
                             <div className="pb-3 pl-6">
                                <CheckList checks={s.sources} landing={landing} />
                             </div>
                          ) : null}
                       </li>
                    );
                 })
               : error
                 ? null
                 : Array.from({ length: 7 }, (_, i) => (
                      <li className="border-t border-[#2a1453] py-3" key={i}>
                         <span className="block h-4 w-2/3 animate-pulse rounded bg-[#241044] motion-reduce:animate-none" />
                      </li>
                   ))}
         </ol>

         {steps && extra.length ? (
            <div className="border-t border-[#2a1453] pt-3">
               <p className="text-sm font-bold">Also checked</p>
               <CheckList checks={extra} landing={landing} />
            </div>
         ) : null}
         {steps && last ? <LastCheck landing={landing} last={last} loans={d?.loans} /> : null}
      </section>
   );
}

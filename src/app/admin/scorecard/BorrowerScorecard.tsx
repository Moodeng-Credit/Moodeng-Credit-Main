'use client';

import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { createPortal } from 'react-dom';

import { markLanding } from '@/app/admin/call/motion';
import { jumpTo } from '@/app/admin/call/sectionMap';
import { buildEmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { EmmaChecklistBlock } from '@/app/admin/scorecard/EmmaChecklistBlock';
import { EvidenceCardBody } from '@/app/admin/scorecard/EvidenceCard';
import { buildEvidenceCard, type EvidenceKey, type EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { glanceTiles, needsAttention } from '@/app/admin/scorecard/glance';
import { GlanceTiles } from '@/app/admin/scorecard/GlanceTiles';
import { MissedByChecks } from '@/app/admin/scorecard/MissedByChecks';
import { readMoneyAnswers } from '@/app/admin/scorecard/moneyAsks';
import { NotAddingUpBlock } from '@/app/admin/scorecard/NotAddingUpBlock';
import { displayNameNote, doubtInput, videoInput, withJobDoubt, withSender } from '@/app/admin/scorecard/notAddingUpInput';
import type { TeamPaperNote } from '@/app/admin/scorecard/paperNotes';
import { PapersPassBlock } from '@/app/admin/scorecard/PapersPassBlock';
import { buildScorecard, withMetrics } from '@/app/admin/scorecard/scorecardModel';
import {
   loadsComplete,
   papersAreTheirs,
   RISK_RETRY_MS,
   SAVE_DELAY_MS,
   saveScorecard,
   type ScorecardLoads,
   toStoredRow
} from '@/app/admin/scorecard/scorecardStore';
import { useRowPapers } from '@/app/admin/scorecard/useRowPapers';
import { useWebPay } from '@/app/admin/scorecard/useWebPay';
import { WebPayBlock } from '@/app/admin/scorecard/WebPayBlock';
import { sharedAiRead, sharedDossier, sharedIncomeDocs, sharedRiskChecks, sharedVideoAnswers } from '@/app/admin/sharedLoads';
import { type EvidenceLoad, loadPaperNotes, sharedEvidence } from '@/app/admin/user/evidenceApi';
import { type PaperOpen, useRoomAtSide } from '@/app/admin/user/files/paperRoom';
import { PaperWindow } from '@/app/admin/user/files/PaperWindow';
import { landedPays } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import type { JobStartBand } from '@/lib/evidence/claims';
import type { WhoAnswer } from '@/lib/moneyGoes/whoIsThis';
import { isVagueReason } from '@/lib/sickReason';
import { getLoanSickInfo } from '@/lib/sickReasonApi';
import { trackPageLoad } from '@/lib/staleChunkReload';

import { type DoubtInput, notAddingUp, payslipNotTheirs } from '../../../../supabase/functions/_shared/notAddingUp';
import { WEB_PAYS } from '../../../../supabase/functions/_shared/webPays';

// What the team has on a borrower (call sheet, top left; Admin → Users → a person): the evidence card, then Emma's list
// of answers. Team only. It also works out the 11 numbers the Users tab sorts by (scorecardModel.ts) and saves them, but
// draws none of them: what is drawn is whether each thing is covered and the facts behind it (evidenceRows.ts).
// Every read here is shared with what the screen already loads (sharedLoads.ts, evidenceApi.ts); each one failing shows
// as not known, never an error. The numbers are saved (scorecardStore.ts) only when all four reads worked: a failed read
// must never overwrite a stored number with "not seen yet". The person's AI read (aiReads.ts) is a fifth, optional read:
// when it fails the card is built and saved as if there were none.
/** Below this width (the call sheet's left column) each row stacks: the facts go under the name. */
const NARROW_PX = 520;
// The big view brings its own styles and is opened by few: not part of the card's own download.
const loadViewer = () => import('@/app/admin/user/files/FileViewer');
const FileViewer = lazy(loadViewer);
/** Ahead of the tap. trackPageLoad: a file gone after an update must not reload the page because the pointer passed by; the
 *  tap still does. */
const warmViewer = () => void trackPageLoad(loadViewer).catch(() => undefined);

function Skeleton() {
   return (
      <div aria-busy="true" className="mt-3 space-y-2">
         {Array.from({ length: 8 }, (_, i) => (
            <div className="h-9 animate-pulse rounded-lg bg-[#241044] motion-reduce:animate-none" key={i} />
         ))}
      </div>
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
   jobTimeOverride,
   onPaperOpen,
   paperSlot,
   glanceSlot,
   withWebPay = false
}: {
   userId: string;
   dossier?: Dossier | null;
   /** The evidence read the page already started (the user page shares it with the Evidence section). */
   evidenceLoad?: Promise<EvidenceLoad>;
   /** The call sheet's live Ambition tap: undefined = what was saved, null = cleared. */
   ambitionOverride?: number | null;
   /** The call sheet's live "How long in this job?" tap: undefined = what was saved, null = cleared. */
   jobTimeOverride?: JobStartBand | null;
   /** The window with a row's papers opened, changed its width or shows another row's; null = closed. The page makes room. */
   onPaperOpen?: (open: PaperOpen | null) => void;
   /** Where the page wants that window (null = that place is not drawn yet). Left out, it stands at the right of the screen. */
   paperSlot?: HTMLElement | null;
   /** Where the page wants the four main figures (GlanceTiles.tsx). Left out, they are not drawn. */
   glanceSlot?: HTMLElement | null;
   /** The person page: who got each "Web Pay" payment (WebPayBlock.tsx). Left out, it is not read and not drawn. */
   withWebPay?: boolean;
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
         setLoaded({ userId, dossier: withSender(d, docs), evidence, docs: docs ? withMetrics(docs, d?.income_docs) : null, risk, aiRead });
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

   // What they wrote next to their papers: optional, as above.
   const [paperNotes, setPaperNotes] = useState<TeamPaperNote[]>([]);
   useEffect(() => {
      let live = true;
      setPaperNotes([]);
      void settle(loadPaperNotes(userId)).then((notes) => {
         if (live && notes) setPaperNotes(notes);
      });
      return () => {
         live = false;
      };
   }, [userId]);

   // Their surprise video answers, for "What doesn't add up" only: null = not loaded, and the box says so.
   const [video, setVideo] = useState<{ userId: string; answers: DoubtInput['video'] } | null>(null);
   useEffect(() => {
      let live = true;
      void settle(sharedVideoAnswers(userId).then(videoInput)).then((answers) => {
         if (live) setVideo({ userId, answers });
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
   const answered = useMemo(() => {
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

   // What they said against their own papers, on top. Waits for the video answers, so no line jumps in late; built on its
   // own, so a surprise in it never hides the card.
   const doubts = useMemo(() => {
      if (!loaded || !papersAreTheirs(loaded, userId) || video?.userId !== userId) return null;
      try {
         return notAddingUp(doubtInput(loaded, video.answers, paperNotes, Date.now()));
      } catch {
         return null;
      }
   }, [loaded, video, paperNotes, userId]);

   const webPay = useWebPay(userId, !withWebPay);
   // Drawn once it is known whether "What doesn't add up" has its own Web Pay line, so no sentence comes and goes.
   const doubtsKnown = loaded?.userId === userId && video?.userId === userId;
   const webPayBlock = withWebPay ? (
      <WebPayBlock
         key={`web-pay-${userId}`}
         onAgain={webPay.again}
         saidAbove={doubts?.lines.some((l) => l.key === WEB_PAYS) ?? false}
         state={doubtsKnown || webPay.state === null ? webPay.state : 'loading'}
      />
   ) : null;

   const checklist = useMemo(() => withJobDoubt(answered, doubts), [answered, doubts]);

   const { rows, about, order, files, isOpen } = useRowPapers(userId, { cardReady: loaded?.userId === userId, evidenceLoad });
   const inWindow = useRoomAtSide();
   const [wide, setWide] = useState(false);
   const byKey = useRef(false);
   const rowEl = (key: EvidenceKey | null) => ref.current?.querySelector<HTMLElement>(`[data-cell="${key}"]`) ?? null;
   const windowRow = inWindow ? rows.openRow : null;
   const closePaper = useRef(rows.close);
   closePaper.current = rows.close;
   // Before the screen is drawn: the window and the room for it come in one step.
   const told = useRef(false);
   useLayoutEffect(() => {
      if (!windowRow && !told.current) return;
      told.current = Boolean(windowRow);
      onPaperOpen?.(windowRow ? { wide, row: rowEl(windowRow), close: () => closePaper.current() } : null);
   }, [windowRow, wide, onPaperOpen]);
   useEffect(
      () => () => {
         if (told.current) onPaperOpen?.(null);
         told.current = false;
      },
      [onPaperOpen]
   );
   const [backTo, setBackTo] = useState<HTMLElement | null>(null);
   /** `back` = the focus was in the window, which is gone now: back to the button that opened it, where it is on the page. */
   const putAway = (back: boolean) => {
      const row = rowEl(windowRow);
      rows.close();
      if (back) setBackTo(row);
   };
   useEffect(() => {
      if (!backTo) return;
      backTo.querySelector<HTMLElement>('[data-testid="see-paper"]')?.focus({ preventScroll: true });
      setBackTo(null);
   }, [backTo]);
   const papers = {
      ...rows,
      inWindow,
      see: (r: EvidenceRow, key = false) => {
         byKey.current = key;
         rows.see(r);
      },
      warm: () => {
         rows.warm?.();
         warmViewer();
      }
   };

   const landed = useMemo(() => landedPays((loaded?.docs ?? []) as Parameters<typeof landedPays>[0]), [loaded]);

   // The rows as the card draws them, for the figures on top and the mark on the page's bar.
   const evidence = useMemo(
      () =>
         card && card !== 'failed'
            ? buildEvidenceCard(card, checklist, loaded?.dossier?.user, landed, payslipNotTheirs(doubts)).rows
            : null,
      [card, checklist, loaded, landed, doubts]
   );
   const shownRow = evidence?.find((r) => r.key === windowRow);
   const windowPlace = paperSlot === undefined ? document.body : paperSlot;
   const tiles = useMemo(() => (card && card !== 'failed' && evidence ? glanceTiles(card, evidence) : null), [card, evidence]);
   const goToRow = (key: EvidenceKey) => {
      const row = rowEl(key);
      if (!row) return;
      const details = row.querySelector<HTMLElement>('[data-testid="row-details"]');
      if (details?.getAttribute('aria-expanded') === 'false') details.click();
      details?.focus({ preventScroll: true });
      jumpTo(row);
      markLanding(row);
   };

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
      <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-white" data-testid="borrower-scorecard" ref={ref}>
         {glanceSlot && card !== 'failed' ? createPortal(<GlanceTiles onGo={goToRow} tiles={tiles} />, glanceSlot) : null}
         <div data-attention={evidence ? needsAttention(evidence) : undefined} data-part="evidence" id="part-evidence">
            {doubts ? <NotAddingUpBlock doubts={doubts} nameNote={displayNameNote(loaded?.dossier)} narrow={narrow} /> : null}
            {doubts ? <MissedByChecks key={`missed-${userId}`} userId={userId} /> : null}
            <div data-part-head="">
               {!card ? (
                  <>
                     <p className="text-lg font-bold">What is covered</p>
                     <Skeleton />
                  </>
               ) : card === 'failed' ? (
                  <>
                     <p className="text-lg font-bold">What is covered</p>
                     <p className="mt-1 text-[13px] text-[#cfc6dd]" data-testid="scorecard-failed">
                        Could not work this out for this person. Everything else on the page is unchanged.
                     </p>
                     {webPayBlock}
                  </>
               ) : (
                  <EvidenceCardBody
                     afterMoney={webPayBlock}
                     card={card}
                     checklist={checklist}
                     landed={landed}
                     narrow={narrow}
                     notes={paperNotes}
                     papers={papers}
                     payslipInOtherName={payslipNotTheirs(doubts)}
                     said={said}
                     user={loaded?.dossier?.user}
                  />
               )}
            </div>
         </div>
         <div data-part={checklist ? 'told' : undefined} id="part-told">
            {checklist ? <EmmaChecklistBlock checklist={checklist} /> : null}
            <PapersPassBlock key={userId} userId={userId} />
         </div>
         {shownRow && windowPlace
            ? createPortal(
                 <PaperWindow
                    byKey={byKey.current}
                    items={rows.items}
                    key={shownRow.key}
                    onBig={rows.big}
                    onClose={putAway}
                    onWide={() => setWide((w) => !w)}
                    place={paperSlot === undefined ? 'side' : 'column'}
                    quoted={rows.quoted}
                    row={shownRow}
                    urls={rows.urls}
                    userId={userId}
                    wide={wide}
                 />,
                 windowPlace
              )
            : null}
         {isOpen && about && files.open ? (
            <Suspense fallback={null}>
               <FileViewer
                  about={about}
                  items={files.items}
                  onClose={() => files.setOpen(null)}
                  onMark={files.onMark}
                  open={files.open}
                  order={order}
                  setOpen={files.setOpen}
                  urls={files.urls}
                  userId={userId}
               />
            </Suspense>
         ) : null}
      </section>
   );
}

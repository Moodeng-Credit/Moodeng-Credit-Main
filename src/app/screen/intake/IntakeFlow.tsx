// Income questions inside pre-screening (one more stage of src/app/screen/page.tsx, behind
// prescreen_config.intake). The cards and every rule are data in src/lib/intake/cards.ts; the end is
// worked out on the server from the saved answers (the end screen asks for it: fetchIntakeEnd); the phone only
// knows whether the answers say "Not yet".
// Behaviour: Back keeps answers; the phone's Back moves one card back; a reload picks up from the saved
// answers (draft_intake); one-tap answers go on after a 250 ms highlight; after every card change input is
// ignored for 350 ms so a double tap can't answer the next card unseen.
import { type ComponentType, lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import type { StatementResult } from '@/components/statement/StatementStep';

import {
   APPS,
   BIZ,
   cardSub,
   cardTitle,
   EVIDENCE,
   followupTitle,
   langOf,
   monthSteps,
   partDoneCopy,
   PARTS,
   photosPartName,
   PROOF_COPY,
   UI
} from '@/app/screen/intake/copy';
import { boldText, FollowupCard, type GscoreStep, PartsList, SeenRecap } from '@/app/screen/intake/EvidenceBits';
import IntakeCard, { type EvidenceParts, proofStepOf, type UploadState } from '@/app/screen/intake/IntakeCard';
import IntakeScene from '@/app/screen/intake/IntakeScene';
import type { RecorderProps } from '@/app/screen/intake/InterviewFlow';
// HOOK: income interview
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { useEvidenceSwitches } from '@/hooks/useEvidenceSwitches';
import { getEvidenceSwitches } from '@/lib/evidenceSwitches';
import {
   type IntakeFinish,
   readEvidenceCache,
   readIntakeCard,
   saveApps,
   saveBusiness,
   saveEvidence,
   saveFollowup,
   saveIntakeCard,
   saveIntakeCardSure,
   saveIntakeCardsInOrder,
   uploadIntakeFiles,
   writeEvidenceCache
} from '@/lib/intake/api';
import {
   afterPayerAnswer,
   bandRouteOf,
   cardById,
   type CardId,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   evidenceOnly,
   fullList,
   isAbroad,
   isBusinessCard,
   isEvidenceCard,
   MAX_FILES,
   notYetReason,
   type JobSaid,
   jobkindGuess,
   onPayroll,
   payrollDerived,
   payrollRouteKey,
   payslipGrossRatio,
   payrollSkipsInterview,
   readFor,
   type UploadValue,
   visibleAnswers
} from '@/lib/intake/cards';
import { validPayRoute } from '@/lib/intake/payroll';
import { BIZ_MAX_VIDEO_BYTES, BIZ_PHOTO_CARDS, BIZ_VIDEO_TYPES, bizPhotoFor, type BizSlotCard } from '@/lib/intake/business';
import {
   APPS_IMAGE_TYPES,
   APPS_MAX_SHOTS,
   APPS_MAX_TOO_BIG,
   APPS_MAX_VIDEO_BYTES,
   APPS_WAIT_MS,
   appsOsOf,
   appsOutcome,
   type AppsStep,
   appsVideoType
} from '@/lib/intake/apps';
import {
   appsRowOf,
   businessRowOf,
   evidenceAnswersOf,
   evidenceRowOf,
   exactKindAfterStatement,
   exactKindOf,
   howToStepsOf,
   lastFullMonth,
   lastFullMonthDays,
   manilaDay,
   MAX_TRIES,
   seenFactsOf,
   withEvidenceRule,
   withoutEvidence
} from '@/lib/intake/evidence';
import { type AskCard, type Followup, followupsFor, type FollowupsSoFar, type ReadWithAsks } from '@/lib/intake/followups';
import { INTAKE_PICTURES, type IntakePicture, useIntakePictures } from '@/lib/intake/pictures';
import { AUTO_ADVANCE_MS, cardAfter, createInputLock, navReducer, progressOf } from '@/lib/intake/ui';
import {
   askPictures,
   barAfter,
   PART_PICTURES,
   type PartDone,
   partDoneAfter,
   type ScreenSub,
   screenFrac,
   varietyPicture
} from '@/lib/intake/variety';
import type { StatementState } from '@/lib/statement/machine';
import { fetchProofStatus } from '@/lib/statement/api';
import { FULL_LIST_METER_STEPS, isMiss, type MeterEvent, type MeterFacts, readsHaveProof } from '@/lib/statement/meter';
import { asUploadFile, STATEMENT_NONE_READ, useStatementGate } from '@/lib/statement/useStatementGate';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// HOOK income interview: loaded only when the start reply says it is on (its styles and art come with it).
const InterviewFlow = lazy(() => import('@/app/screen/intake/InterviewFlow'));
// HOOK statement step (spec 3.11 update): the 30-day history, for every tier, when my_statement_state() says
// required (switch statement_required). It replaces the GCash card's ask and, for anyone the questions did not
// ask, comes after the last card. Off / failing → nothing of it mounts.
const StatementStep = lazy(() => import('@/components/statement/StatementStep'));
// HOOK proof required (switch proof_required): the small "Your approval chances" meter on the income cards.
const ChancesMeter = lazy(() => import('@/components/statement/ChancesMeter'));


const card = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
/** SIGN-UP PAYROLL PATH (review P9): on a stamped row these answers are saved and waited for (saveIntakeCardSure). */
const SURE_SAVE: ReadonlySet<string> = new Set(['jobkind', 'payroute', 'famname', 'famsend', 'lands', 'paymatch', 'payer', 'abroad']);
const MAX_DOC_BYTES = 10 * 1024 * 1024;
// HOOK proof required (2026-12-01). Taglish NEEDS NATIVE CHECK.
/** The server refused the send without proof, but my_statement_state gave no answer: ask for the proof anyway. */
const NEED_PROOF_STATE: StatementState = {
   required: true,
   stale: true,
   last_at: null,
   reason: 'never',
   source_hint: null,
   min_days: 28,
   refresh_days: 30,
   open_id: null,
   test: false,
   proof_required: true
};
const PROOF_OTHER = { en: 'Can’t add a file here?', fil: 'Hindi makapag-add ng file dito?' } as const;
const PROOF_NOTE = { en: 'Your GCash history also counts as proof.', fil: 'Pwede ring proof ang GCash history mo.' } as const;
const PROOF_UNREAD = {
   en: 'I can’t use this as proof. Add a clearer one, or a different paper.',
   fil: 'Hindi ito pwedeng proof. Maglagay ng mas malinaw, o ibang papel.'
} as const;

/** Before the proof is read: one plain filling line. After: one segment per card. */
/** The step bar at the top of every card (exported for the DEV preview page, which shows the real frame). */
export function Progress({
   current,
   answers,
   reads,
   percent
}: {
   current: CardId | null;
   answers: IntakeAnswers;
   reads: IntakeReads;
   /** EVIDENCE variety (switch on): one plain bar for the whole run that every screen moves (variety.ts flowPercent). */
   percent?: number | null;
}) {
   const p = percent != null ? { plain: true as const, percent } : progressOf(current, answers, reads);
   if (p.plain) {
      return (
         <div
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={p.percent}
            className="h-2 w-full overflow-hidden rounded-full bg-[#ece6f6] dark:bg-[#2a2235]"
            role="progressbar"
         >
            <div className="h-full rounded-full bg-[#6b55f7] transition-all" style={{ width: `${Math.max(4, p.percent)}%` }} />
         </div>
      );
   }
   return (
      <div
         aria-valuemax={p.segments}
         aria-valuemin={0}
         aria-valuenow={p.done}
         aria-valuetext={`${p.done} / ${p.segments}`}
         className="flex w-full gap-1"
         role="progressbar"
      >
         {Array.from({ length: p.segments }, (_, i) => (
            <span className={`h-2 flex-1 rounded-full ${i < p.done ? 'bg-[#6b55f7]' : 'bg-[#ece6f6] dark:bg-[#2a2235]'}`} key={i} />
         ))}
      </div>
   );
}

export type IntakeBoot = { answers: IntakeAnswers; reads: IntakeReads };

/**
 * EVIDENCE read-then-ask: the read a card's answer is about, when it can carry follow-up questions: the proof or the
 * GCash history still on that answer, or the other account sent on "Help us understand". Null for any other card.
 */
const askReadOf = (id: CardId, value: unknown, reads: IntakeReads): { card: AskCard; read: ReadWithAsks | undefined } | null => {
   const pick = (c: AskCard, files: UploadValue['files'] | undefined) => {
      const r = reads[c] as ReadWithAsks | undefined;
      return { card: c, read: r && (files ?? []).some((f) => f.path === r.path) ? r : undefined };
   };
   if (id === 'proof' || id === 'gcash') return pick(id, (value as UploadValue | null)?.files);
   const m = value as IntakeAnswers['mismatch'] | null;
   if (id === 'mismatch' && m?.v === 'other_account') return pick('extra', m.files);
   return null;
};

/**
 * EVIDENCE: the evidence card answers this phone kept for this link, only the ones that are still valid answers. The
 * business cards' answers only with the business switch on (a business answer is checked with the kind they picked).
 */
const cachedEvidence = (token: string | null, answers: IntakeAnswers, business = false, apps = false): IntakeAnswers => {
   const out: Record<string, unknown> = {};
   const kept = Object.entries(readEvidenceCache(token)).filter(
      ([k]) => isEvidenceCard(k) && (business || !isBusinessCard(k)) && (apps || k !== 'apps')
   );
   const withKept = business ? ({ ...Object.fromEntries(kept), ...answers } as IntakeAnswers) : answers;
   for (const [k, v] of kept)
      if ((answers as Record<string, unknown>)[k] === undefined && cardById(k)?.valid(v, withKept)) out[k] = v;
   return out as IntakeAnswers;
};
const BIZ_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** EVIDENCE read-then-ask: the follow-up questions on screen, one at a time. */
type Asking = {
   card: AskCard;
   path: string;
   list: Followup[];
   i: number;
   then: () => void;
   /** EVIDENCE variety: each question's picture (src/lib/intake/variety.ts askPictures). */
   pics?: IntakePicture[];
   /** Nothing to go back to from the first question. */
   noBack?: boolean;
};

/** The card's answer when it holds files already sent, else null: a skip never takes those away (the server keeps them too). */
const withFiles = (v: unknown): UploadValue | null => ((v as UploadValue | null | undefined)?.files?.length ? (v as UploadValue) : null);

export default function IntakeFlow({
   token,
   boot,
   locale,
   onFinish: finishTo,
   onExitBack,
   recorder,
   interview: interviewOn = false,
   needProof = false,
   jobSaid
}: {
   token: string | null;
   boot: IntakeBoot;
   locale: string;
   /** Every card answered: whether the answers say "Not yet" (the server works out the end). */
   onFinish: (finish: IntakeFinish, boot: IntakeBoot) => void;
   /** Back on the first card: the page goes to the question before. */
   onExitBack: () => void;
   /** HOOK income interview: the page's own answer recorder, for the interview's short video answers. */
   recorder?: ComponentType<RecorderProps>;
   /** HOOK income interview: what the start reply said (prescreen_config.interview). False = the interview is never mounted. */
   interview?: boolean;
   /** HOOK proof required: the send was refused without readable proof: only the proof ask, then finish again. */
   needProof?: boolean;
   /** SIGN-UP PAYROLL PATH: what they typed at "What is your job?" before the cards (the job card asks it back). */
   jobSaid?: JobSaid | null;
}) {
   const lang = langOf(locale);
   const jobGuess = useMemo(() => (jobSaid ? jobkindGuess(jobSaid.typedJob, jobSaid.category, jobSaid.followups) : null), [jobSaid]);
   // EVIDENCE: the page never gets the evidence answers, the rule or the GScore read (off: the same contents as before).
   const onFinish = (finish: IntakeFinish, b: IntakeBoot) => finishTo(finish, withoutEvidence(b.answers, b.reads));
   // HOOK evidence sign-up cards (switch evidence_signup, default off): Q-START, where pay lands, GCredit + GScore, the
   // proof card's exact action and "Here is what I see". Off → none of it: the same cards, words and saves as before.
   const switches = useEvidenceSwitches();
   const evidenceOn = switches.signup && Boolean(token);
   const evidenceAtStart = getEvidenceSwitches().signup && Boolean(token);
   const evRef = useRef(evidenceAtStart);
   evRef.current = evidenceOn;
   // HOOK business branch (switch evidence_business, default off; only with evidence_signup on too): the kind of
   // business, its photos and a few questions after "Any other money coming in?". Off → none of it.
   const businessOn = evidenceOn && switches.business;
   const businessAtStart = evidenceAtStart && getEvidenceSwitches().business;
   const bizRef = useRef(businessAtStart);
   bizRef.current = businessOn;
   // HOOK apps recording (switch evidence_apps_recording, default off; only with evidence_signup on too): "Record your
   // phone screen", late in the cards. Off → no card, no upload, no read, no save.
   const appsOn = evidenceOn && switches.appsRecording;
   const appsAtStart = evidenceAtStart && getEvidenceSwitches().appsRecording;
   const appsRef = useRef(appsAtStart);
   appsRef.current = appsOn;
   /** The reads the cards are worked out from: the evidence rules are set only here, on the phone. */
   const rr = (r: IntakeReads) => withEvidenceRule(r, evRef.current, bizRef.current, appsRef.current);
   const [answers, setAnswers] = useState<IntakeAnswers>(() =>
      evidenceAtStart
         ? { ...(boot.answers ?? {}), ...cachedEvidence(token, boot.answers ?? {}, businessAtStart, appsAtStart) }
         : (boot.answers ?? {})
   );
   const [reads, setReads] = useState<IntakeReads>(boot.reads ?? {});
   // Opened with every card answered (Back from the next question): show the last card, don't finish again.
   const [nav, dispatch] = useReducer(navReducer, undefined, () => ({
      ...navReducer(
         { trail: [], done: false },
         {
            type: 'resume',
            answers: evidenceAtStart
               ? { ...(boot.answers ?? {}), ...cachedEvidence(token, boot.answers ?? {}, businessAtStart, appsAtStart) }
               : (boot.answers ?? {}),
            reads: withEvidenceRule(boot.reads ?? {}, evidenceAtStart, businessAtStart, appsAtStart)
         }
      ),
      done: false
   }));
   const [started, setStarted] = useState(Object.keys(boot.answers ?? {}).length > 0);
   // EVIDENCE read-then-ask (switch evidence_signup): the follow-up questions about the document just read, shown one at
   // a time when its card is answered (then the card's answer goes on); the answers given on this phone, by ask id.
   const [asking, setAsking] = useState<Asking | null>(null);
   // EVIDENCE variety (switch evidence_signup): the short "part done" screen between two parts of sign-up. Never a card:
   // not in the trail (Back skips it), never saved, never an answer. Null with the switch off.
   const [partDone, setPartDone] = useState<PartDone | null>(null);
   // EVIDENCE variety: the GScore card's step, held here so the speech bubble says that step's line (for this card only).
   const [gscoreHeld, setGscoreHeld] = useState<{ card: CardId | null; step: GscoreStep }>({ card: null, step: 'ask' });
   const followSoFar = useRef<FollowupsSoFar>({});
   // EVIDENCE read-then-ask after the statement step (switch evidence_signup): a history read there with lines it cannot
   // explain → "Here is what I see", then the GCash card's questions, then the cards go on (`rest`). Null with it off.
   const [stmtAsk, setStmtAsk] = useState<{ read: ReadWithAsks; list: Followup[]; rest: () => void; pics: IntakePicture[] } | null>(
      null
   );
   const [upload, setUpload] = useState<{ state: UploadState; error: string | null }>({ state: 'idle', error: null });
   // SIGN-UP PAYROLL PATH (review P9): the server did not keep this card's answer: stay, say so.
   const [saveFailed, setSaveFailed] = useState(false);
   // Review R12: a careful save can take up to ~35 s on a bad line: say it is saving meanwhile.
   const [saving, setSaving] = useState(false);
   const saveSeq = useRef(0);
   const busy = useRef(false);
   const timer = useRef<number | null>(null);
   const lock = useRef(createInputLock());
   const current = nav.trail[nav.trail.length - 1] ?? null;
   // Latest values for handlers that outlive a render (timers, popstate).
   const latest = useRef({ answers, reads, nav });
   latest.current = { answers, reads, nav };

   // The end: tell the page (the server works it out again from what was saved).
   // HOOK income interview (prescreen_config.interview, default off): after the last card the interview runs,
   // then the cards finish as before. Off, no link, or its start call fails → it calls back at once: today's flow.
   const [interviewed, setInterviewed] = useState(false);
   // "Not yet" (student, nothing coming in, an allowance) is closed kindly as before: no interview.
   const notYet = notYetReason(visibleAnswers(answers, reads));
   // EVIDENCE: what everything outside the cards gets (the page, the interview, the statement step): never the
   // evidence answers or rule. Off: the same objects' contents as before.
   const plain = withoutEvidence(answers, reads);
   // The switch's answer came after the cards opened: the answers this phone kept for this link come back in.
   useEffect(() => {
      if (!evidenceOn) return;
      const kept = cachedEvidence(token, latest.current.answers, businessOn, appsOn);
      if (Object.keys(kept).length) setAnswers((prev) => ({ ...kept, ...prev }));
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once when the switch lands
   }, [evidenceOn, businessOn, appsOn]);
   // SIGN-UP PAYROLL PATH: their pay was found in their history as they said, next to a payslip: no interview.
   const interview = interviewOn && !payrollSkipsInterview(answers, reads);
   const noInterview = !token || !interview || notYet !== null;
   // HOOK statement step: at the proof card (it can stand in for the proof, and the interviewer reads its betting,
   // other lenders and income before its closing decision), else at the GCash card, else after the last card and
   // BEFORE the interview. Given once (statementGiven); switch off / not required → nothing of this happens.
   const statement = useStatementGate('registration', Boolean(token));
   const [statementGiven, setStatementGiven] = useState(false);
   const [statementAt, setStatementAt] = useState<'idle' | 'checking' | 'ask' | 'done'>('idle');
   /** True while the statement step still has to be checked for or shown after the last card. */
   const statementWaits = () => {
      if (statementAt === 'ask' || statementAt === 'checking') return true;
      if (
         statementAt !== 'idle' ||
         statementGiven ||
         !token ||
         notYet !== null ||
         !(statement.loading || statement.gate === 'ask')
      )
         return false;
      setStatementAt('checking');
      void statement.refresh().then((s) => setStatementAt(s?.required && s.stale ? 'ask' : 'done'));
      return true;
   };
   useEffect(() => {
      // HOOK proof required: after a refused send only the proof ask shows; it finishes by itself.
      if (needProof) return;
      if (nav.done && statementWaits()) return;
      if (nav.done && (interviewed || noInterview)) onFinish({ notYet: notYet !== null, notYetReason: notYet }, { answers, reads });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish
   }, [nav.done, interviewed, statementAt]);
   /** The step's result as the GCash card's answer and read; then the cards go on from the first open one. */
   const onStatement = (r: StatementResult) => {
      if (!token) return;
      // Proof required: readable proof came another way (their send page). The proof card is answered as sent there.
      if (r.status === 'proof_in') {
         const sent: UploadValue = { files: [], skipped: true };
         const had = latest.current.answers;
         const nextAnswers: IntakeAnswers = { ...had, ...(had.gcash ? {} : { gcash: sent }), ...(had.proof ? {} : { proof: sent }) };
         setAnswers(nextAnswers);
         latest.current = { ...latest.current, answers: nextAnswers };
         if (!had.gcash) saveIntakeCard(token, 'gcash', sent);
         if (!had.proof) saveIntakeCard(token, 'proof', sent);
         setProofIn(true);
         setMeterEvent('proof');
         setProofOther(false);
         setStatementGiven(true);
         setStatementAt('done');
         if (needProof) return onFinish({ notYet: false, notYetReason: null }, { answers: nextAnswers, reads: latest.current.reads });
         dispatch({ type: 'resume', answers: nextAnswers, reads: rr(latest.current.reads) });
         return;
      }
      // No history now, but one is already on the card: it stays (a skip never takes away files).
      const kept = r.paths.length ? null : withFiles(latest.current.answers.gcash);
      const value: UploadValue = r.paths.length ? { files: r.paths.slice(0, 6).map(asUploadFile) } : (kept ?? { files: [], skipped: true });
      const read = (r.intakeRead as IntakeRead | null) ?? (r.paths.length || kept ? null : STATEMENT_NONE_READ);
      const nextAnswers: IntakeAnswers = { ...latest.current.answers, gcash: value };
      const nextReads: IntakeReads = read ? { ...latest.current.reads, gcash: read } : latest.current.reads;
      setAnswers(nextAnswers);
      setReads(nextReads);
      latest.current = { ...latest.current, answers: nextAnswers, reads: nextReads };
      saveIntakeCard(token, 'gcash', value);
      setStatementGiven(true);
      const rest = () => {
         setStatementAt('done');
         // HOOK proof required: after a refused send, a statement read readable is the proof → send again.
         if (needProof && (r.status === 'complete' || r.status === 'partial'))
            return onFinish({ notYet: false, notYetReason: null }, { answers: nextAnswers, reads: nextReads });
         dispatch({ type: 'resume', answers: nextAnswers, reads: rr(nextReads) });
      };
      // EVIDENCE read-then-ask (switch evidence_signup): the history read at the statement step carries the GCash card's
      // questions (server statementRead.ts); a new read means the answers about the old one are gone (the server cleared
      // them). "Here is what I see", then the questions, then on. Off / no questions / proof required: on at once.
      // Only a read made with evidence_signup or signup_paper_questions on carries questions (the server decides); with
      // the second one alone they are asked straight away, without the "Here is what I see" screen.
      if (read && !needProof) {
         forgetFollowups('gcash');
         const list = followupsFor('gcash', read as ReadWithAsks, followSoFar.current, nextReads as Partial<Record<AskCard, ReadWithAsks>>);
         if (list.length) {
            const after = navReducer({ trail: [], done: false }, { type: 'resume', answers: nextAnswers, reads: rr(nextReads) });
            const next = after.done ? null : (after.trail[after.trail.length - 1] ?? null);
            const pics = askPictures(
               list.map((f) => f.kind),
               varietyPicture('gcash', { sub: 'seen' }),
               next ? varietyPicture(next, { biztype: nextAnswers.biztype }) : null
            );
            lock.current.lock(performance.now());
            window.scrollTo(0, 0);
            setStmtAsk({ read: read as ReadWithAsks, list, rest, pics });
            if (!evRef.current) {
               const then = () => {
                  setStmtAsk(null);
                  rest();
               };
               setAsking({ card: 'gcash', path: read.path, list, i: 0, pics, noBack: true, then });
            }
            return;
         }
      }
      rest();
   };
   // HOOK proof required: the proof card's "Can't add a file here?" opens the statement step's send-page card.
   // Keyed on proof_required alone: after "I'll send a payslip instead" the statement is no longer due, but the
   // proof still is (a reload must not bring back today's skip).
   const strict = statement.state?.proof_required === true && Boolean(token);
   const [proofOther, setProofOther] = useState(false);
   // Readable proof reached the server another way (their send page): from "I sent it", or asked once on a reload.
   const [proofIn, setProofIn] = useState(false);
   useEffect(() => {
      if (!strict || proofIn) return undefined;
      let alive = true;
      void fetchProofStatus(token).then((st) => alive && st === 'readable' && setProofIn(true));
      return () => {
         alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once when it applies
   }, [strict]);
   const hasProof = readsHaveProof(reads) || proofIn;
   const [proofMisses, setProofMisses] = useState(0);
   const [meterEvent, setMeterEvent] = useState<MeterEvent>(null);
   const statementHere = (c: CardId | null) =>
      (c === 'proof' || c === 'gcash') && !statementGiven && statement.gate === 'ask' && Boolean(statement.state) && Boolean(token);

   // Every card change: lock input for a moment, one analytics event, back to the top.
   useEffect(() => {
      setAsking(null);
      if (evRef.current) setGscoreHeld({ card: current, step: 'ask' });
      lock.current.lock(performance.now());
      setUpload({ state: 'idle', error: null });
      if (current && started) trackPrescreenStep(`intake:${current}`, { intake: true, index: nav.trail.length });
      window.scrollTo(0, 0);
   }, [current, started, nav.trail.length]);

   // The phone's Back: one card back (a spare history entry is kept while the questions are open).
   useEffect(() => {
      window.history.pushState({ intake: true }, '');
      const onPop = () => {
         if (timer.current) window.clearTimeout(timer.current);
         busy.current = false;
         saveSeq.current++;
         setSaveFailed(false);
         setSaving(false);
         setPartDone(null);
         if (latest.current.nav.trail.length > 1 || latest.current.nav.done) {
            dispatch({ type: 'back' });
            window.history.pushState({ intake: true }, '');
         } else onExitBack();
      };
      window.addEventListener('popstate', onPop);
      return () => window.removeEventListener('popstate', onPop);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once
   }, []);
   useEffect(() => () => (timer.current ? window.clearTimeout(timer.current) : undefined), []);

   const commit = useCallback(
      (id: CardId, value: unknown, auto: boolean, asked = false) => {
         if (busy.current) return;
         // EVIDENCE read-then-ask: the document on this card was read with lines it cannot explain → those questions
         // first (one tap each), then this card's answer goes on. Switches off: no read has asks, nothing is asked.
         if (token && !asked) {
            const ask = askReadOf(id, value, latest.current.reads);
            const list = ask ? followupsFor(ask.card, ask.read, followSoFar.current, latest.current.reads as Partial<Record<AskCard, ReadWithAsks>>) : [];
            if (ask?.read && list.length) {
               lock.current.lock(performance.now());
               // EVIDENCE variety: the questions' pictures differ from the card before and the card after.
               const biztype = latest.current.answers.biztype;
               const after = cardAfter(id, { ...latest.current.answers, [id]: value }, rr(latest.current.reads));
               const pics = askPictures(
                  list.map((f) => f.kind),
                  varietyPicture(id, { biztype }),
                  after ? varietyPicture(after, { biztype }) : null
               );
               setAsking({ card: ask.card, path: ask.read.path, list, i: 0, then: () => commit(id, value, auto, true), pics });
               return;
            }
         }
         const next: IntakeAnswers = { ...latest.current.answers, [id]: value };
         // An amount on "bills" drops the "who pays the bills" card and its answer.
         if (id === 'bills' && (value as { none?: boolean })?.none === false && next.billsby) {
            delete next.billsby;
            if (token) saveIntakeCard(token, 'billsby', null);
         }
         // SIGN-UP PAYROLL PATH: the pay card's employer is the company on the job card: a company changed later is
         // changed there too (the history is then looked at for the new name). Saved after the job card (below): the
         // save refuses a pay card that names another company than the saved one.
         let followRoute: IntakeAnswers['payroute'] | null = null;
         if (id === 'jobkind' && latest.current.reads.rules?.payroll === true && next.payroute) {
            const company = (value as { company?: string } | null)?.company?.trim();
            if (company && next.payroute.from !== company) {
               const route = { ...next.payroute, from: company };
               if (validPayRoute(route)) {
                  next.payroute = route;
                  followRoute = route;
               }
            }
         }
         // SIGN-UP PAYROLL PATH: a changed pay answer (account, days, amount, employer) sends them back to the history
         // card: the history and "Your pay" answers go, so the next history is checked against what they say now (a
         // check against the old answer would never count: payCheckState holds it as stale).
         const oldRoute = latest.current.answers.payroute;
         let reads2: IntakeReads | null = null;
         // "Who pays you?": a client abroad has no "How do you get paid?" (nor "Your pay"); a company here has no
         // client-abroad answer. The save drops the same on the server (pre_screening_intake_save, 20261220190000).
         if (id === 'payer') {
            // Review A3: a changed "Who pays you?" also sends them back to the history card (cards.ts afterPayerAnswer).
            const done = afterPayerAnswer(latest.current.answers, next, latest.current.reads);
            for (const k of Object.keys(next) as Array<keyof IntakeAnswers>) if (!(k in done.next)) delete next[k];
            if (done.dropHistory) {
               reads2 = { ...latest.current.reads };
               delete reads2.gcash;
               forgetFollowups('gcash');
            }
         }
         if (
            latest.current.reads.rules?.payroll === true &&
            (id === 'payroute' || id === 'jobkind') &&
            validPayRoute(oldRoute) &&
            validPayRoute(next.payroute) &&
            payrollRouteKey(oldRoute) !== payrollRouteKey(next.payroute) &&
            (next.gcash || next.paymatch || latest.current.reads.gcash)
         ) {
            delete next.gcash;
            delete next.paymatch;
            reads2 = { ...latest.current.reads };
            delete reads2.gcash;
            forgetFollowups('gcash');
            if (token) {
               saveIntakeCard(token, 'gcash', null);
               saveIntakeCard(token, 'paymatch', null);
            }
         }
         // SIGN-UP PAYROLL PATH: the payday and band are worked out from "How do you get paid?" and saved with it (every
         // reader of the answers then works as before); leaving the job answer takes them away again.
         if (onPayroll(next, latest.current.reads)) {
            // The band as the end works it out: scaled by the payslip when one is read (cards.ts payrollAnswers).
            const derived =
               id === 'payroute' || id === 'jobkind' || id === 'work' || id === 'payer' || id === 'abroad'
                  ? payrollDerived(bandRouteOf(next), payslipGrossRatio(next, latest.current.reads))
                  : null;
            if (derived) {
               next.payday = derived.payday;
               next.band = derived.band;
               if (token) {
                  saveIntakeCard(token, 'payday', derived.payday);
                  saveIntakeCard(token, 'band', derived.band);
               }
            }
         } else if (id === 'work' && latest.current.reads.rules?.payroll === true && latest.current.answers.payroute) {
            delete next.payday;
            delete next.band;
            if (token) {
               saveIntakeCard(token, 'payday', null);
               saveIntakeCard(token, 'band', null);
            }
         }
         // A "pay it back" answer that no longer fits their answers is cleared.
         if (next.payback && !cardById('payback')!.valid(next.payback, next, latest.current.reads)) {
            delete next.payback;
            if (token) saveIntakeCard(token, 'payback', null);
         }
         // EVIDENCE business branch: another permit drops the old permit's photo answer (the server drops its row); another
         // kind of business drops the old kind's photo reads (its photo and question answers no longer count).
         if (id === 'permit' && latest.current.answers.permit !== value) delete next.bizp;
         if (id === 'biztype' && latest.current.answers.biztype !== undefined && latest.current.answers.biztype !== value) {
            const r: IntakeReads = { ...latest.current.reads };
            for (const c of BIZ_PHOTO_CARDS.slice(0, 4)) delete r[c];
            setReads(r);
            latest.current = { ...latest.current, reads: r };
         }
         if (reads2) {
            setReads(reads2);
            latest.current = { ...latest.current, reads: reads2 };
         }
         setAnswers(next);
         // EVIDENCE: the new cards go to the evidence record (and this phone), never to the saved answers.
         // FULL LIST (rules.full_list): "How long in this job?" is a saved answer, and still goes to the evidence record
         // when evidence_signup is on too (asked once, kept in both).
         if (!evidenceOnly(id, latest.current.reads) && isEvidenceCard(id)) {
            if (token) saveIntakeCard(token, id, value);
            const row = evRef.current ? evidenceRowOf(id, value) : null;
            if (row) {
               saveEvidence(row.key, row.value);
               writeEvidenceCache(token, evidenceAnswersOf(next));
            }
         } else if (isEvidenceCard(id)) {
            if (isBusinessCard(id)) {
               const row = businessRowOf(id, value, next);
               if (row) saveBusiness(row.key, row.value);
            } else if (id === 'apps') {
               // The recording and the screenshots are written by the server's reader; only "in the call" from here.
               const row = appsRowOf(id, value);
               if (row) saveApps(row.key, row.value);
            } else {
               const row = evidenceRowOf(id, value);
               if (row) saveEvidence(row.key, row.value);
            }
            writeEvidenceCache(token, evidenceAnswersOf(next));
         } else if (token && latest.current.reads.rules?.payroll === true && SURE_SAVE.has(id)) {
            // SIGN-UP PAYROLL PATH (review P9): these answers are saved and waited for; a refused or failed save keeps
            // them on the card with "That didn't save. Try again." (never dropped silently, never a card skipped).
            busy.current = true;
            setSaveFailed(false);
            setSaving(true);
            // Back (or any other move) while the save is out: its answer no longer moves or marks this card.
            const mine = ++saveSeq.current;
            void (async () => {
               const ok = (await saveIntakeCardSure(token, id, value)) && (!followRoute || (await saveIntakeCardSure(token, 'payroute', followRoute)));
               if (mine !== saveSeq.current) return;
               busy.current = false;
               setSaving(false);
               if (!ok) return setSaveFailed(true);
               go();
            })();
            return;
         } else if (token) {
            if (followRoute) saveIntakeCardsInOrder(token, [[id, value], ['payroute', followRoute]]);
            else saveIntakeCard(token, id, value);
         }
         function go() {
            busy.current = false;
            const r = rr(latest.current.reads);
            // EVIDENCE variety: leaving the last card of a part → the "part done" screen first (switch off: never).
            if (evRef.current) setPartDone(partDoneAfter(id, next, r));
            dispatch({ type: 'next', answers: next, reads: r });
         }
         if (auto) {
            busy.current = true;
            timer.current = window.setTimeout(go, AUTO_ADVANCE_MS);
         } else go();
      },
      [token]
   );

   /**
    * SIGN-UP PAYROLL PATH: "Not BPI? Change it" on "Your pay". The pay card's account changes, the history and "Your
    * pay" answers go, and the history card asks for the new account. (The account named first is not kept here: the
    * server never takes it from the phone.)
    */
   const onChangePayAccount = (place: { where: 'gcash' | 'maya' | 'bank' | 'cash'; account: string | null }) => {
      const old = latest.current.answers.payroute;
      if (!old) return;
      const route = { ...old, where: place.where, account: place.where === 'bank' ? place.account : null };
      delete route.was;
      if (!cardById('payroute')!.valid(route, latest.current.answers, latest.current.reads)) return;
      const next: IntakeAnswers = { ...latest.current.answers, payroute: route };
      delete next.gcash;
      delete next.paymatch;
      const r: IntakeReads = { ...latest.current.reads };
      delete r.gcash;
      forgetFollowups('gcash');
      setAnswers(next);
      setReads(r);
      latest.current = { ...latest.current, answers: next, reads: r };
      if (token) {
         saveIntakeCard(token, 'payroute', route);
         saveIntakeCard(token, 'gcash', null);
         saveIntakeCard(token, 'paymatch', null);
      }
      setUpload({ state: 'idle', error: null });
      dispatch({ type: 'resume', answers: next, reads: rr(r) });
   };

   /** add: the other cut-off's payslip goes with the files already on the card (read again together, 3 at most). */
   const onUpload = async (id: 'proof' | 'bill' | 'gcash', files: File[], add = false) => {
      if (!token) return;
      if (files.some((f) => !DOC_TYPES.has(f.type))) return setUpload({ state: 'error', error: UI.badFile[lang] });
      if (files.some((f) => f.size > MAX_DOC_BYTES)) return setUpload({ state: 'error', error: UI.bigFile[lang] });
      const before = add ? ((latest.current.answers[id] as UploadValue | undefined)?.files ?? []) : [];
      setUpload({ state: 'uploading', error: null });
      const uploaded = await uploadIntakeFiles(token, id, files.slice(0, Math.max(1, MAX_FILES[id] - before.length)));
      if (!uploaded) return setUpload({ state: 'error', error: UI.uploadFailed[lang] });
      const sent = [...before, ...uploaded].slice(0, MAX_FILES[id]);
      if (add && id === 'proof') trackPrescreenStep('intake:proof:other_cutoff', { result: 'sent' });
      const value: UploadValue = { files: sent };
      setAnswers((prev) => ({ ...prev, [id]: value }));
      saveIntakeCard(token, id, value);
      setUpload({ state: 'checking', error: null });
      const got = await readIntakeCard(token, id, sent);
      // PAYROLL PATH (review R5): after a payslip the server sends the history card's view again with it (the phone
      // never sees the pay check itself); it goes on the history's read, never on the payslip's.
      const { gcash_view: gcashView, ...read } = got;
      const withView = (prev: IntakeReads): IntakeReads => {
         const next = { ...prev, [id]: read };
         return gcashView && prev.gcash ? { ...next, gcash: { ...prev.gcash, pay_view: gcashView } } : next;
      };
      // EVIDENCE: a new read of this card: the follow-up answers about the old one are gone (the server clears its rows).
      forgetFollowups(id);
      setReads(withView);
      // What the next step reads before React draws again (onAddPayShot resumes from it).
      latest.current = { ...latest.current, answers: { ...latest.current.answers, [id]: value }, reads: withView(latest.current.reads) };
      // SIGN-UP PAYROLL PATH: a payslip read can change the band (what they said, scaled by the payslip's counted pay
      // over its take-home): the saved band is the one the end is worked out from.
      if (id === 'proof' && onPayroll(latest.current.answers, latest.current.reads)) {
         const d = payrollDerived(bandRouteOf(latest.current.answers), payslipGrossRatio(latest.current.answers, latest.current.reads));
         if (d && d.band !== latest.current.answers.band) {
            const band = d.band;
            setAnswers((prev) => ({ ...prev, band }));
            latest.current = { ...latest.current, answers: { ...latest.current.answers, band } };
            saveIntakeCard(token, 'band', band);
         }
      }
      trackPrescreenStep(`intake:${id}:read`, { status: read.status });
      // HOOK proof required: a proof that can't be read is not proof — the card stays, says so, the meter drops.
      // A read that failed (a timeout, an error) is not their fault: the file stays; the server reads it again.
      if (strict && id === 'proof' && read.status !== 'failed' && !(read.readable === true && read.doc_type !== 'other')) {
         setAnswers((prev) => {
            const next = { ...prev };
            delete next.proof;
            return next;
         });
         saveIntakeCard(token, 'proof', null);
         setProofMisses((n) => n + 1);
         setMeterEvent('wrong');
         return setUpload({ state: 'error', error: PROOF_UNREAD[lang] });
      }
      if (strict && id === 'proof') setMeterEvent('proof');
      setUpload({ state: 'done', error: null });
   };

   /**
    * SIGN-UP PAYROLL PATH: "Add another screenshot" on "We can't see your pay here.": read again with the history
    * already sent. Then the first open card: "Your pay" again (found or still not), or the next card when the new read
    * has no check to show (unreadable, another account): the pay hold then says it was not checked.
    */
   const onAddPayShot = async (files: File[]) => {
      await onUpload('gcash', files, true);
      const a = latest.current.answers;
      const r = latest.current.reads;
      dispatch({ type: 'resume', answers: a, reads: rr(r) });
   };

   /** EVIDENCE: drop the follow-up answers given about a card's earlier read. */
   const forgetFollowups = (c: string) => {
      followSoFar.current = Object.fromEntries(Object.entries(followSoFar.current).filter(([k]) => !k.startsWith(`${c}:`)));
   };

   // Spec 3.8 "It's in another account": one more proof, read now, then the card's answer goes in.
   const onUploadExtra = async (files: File[]) => {
      if (!token) return;
      if (files.some((f) => !DOC_TYPES.has(f.type))) return setUpload({ state: 'error', error: UI.badFile[lang] });
      if (files.some((f) => f.size > MAX_DOC_BYTES)) return setUpload({ state: 'error', error: UI.bigFile[lang] });
      setUpload({ state: 'uploading', error: null });
      const sent = await uploadIntakeFiles(token, 'extra', files);
      if (!sent) return setUpload({ state: 'error', error: UI.uploadFailed[lang] });
      setUpload({ state: 'checking', error: null });
      const read = await readIntakeCard(token, 'extra', sent);
      trackPrescreenStep('intake:extra:read', { status: read.status });
      forgetFollowups('extra');
      const reads2 = { ...latest.current.reads, extra: read };
      setReads(reads2);
      latest.current = { ...latest.current, reads: reads2 };
      setUpload({ state: 'done', error: null });
      commit('mismatch', { v: 'other_account', files: sent }, false);
   };

   const lockCapture = (e: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (lock.current.isLocked(performance.now())) {
         e.preventDefault();
         e.stopPropagation();
      }
   };
   const guards = {
      onClickCapture: lockCapture,
      onPointerDownCapture: lockCapture,
      onKeyDownCapture: lockCapture,
      onTouchEndCapture: lockCapture
   };

   // EVIDENCE: the proof card's exact action: what to send, for the last whole month (today in Manila).
   const today = useMemo(() => manilaDay(new Date()), []);
   const month = lastFullMonth(today);
   const monthDays = lastFullMonthDays(today);
   const [proofGeneric, setProofGeneric] = useState(false);
   // A history already sent at the statement step is never asked for again (the proof card then asks as with the switch off).
   // A CLIENT ABROAD has no payslip: never the payslip steps (their own papers card instead).
   const exactKind =
      evidenceOn && !proofGeneric && !(isAbroad(answers) && reads.rules?.payroll === true)
         ? exactKindAfterStatement(exactKindOf(answers), readFor(answers, reads, 'gcash'))
         : null;
   const [seenTries, setSeenTries] = useState(0);
   const [gscoreFails, setGscoreFails] = useState(0);
   const title = useMemo(
      () => (current ? cardTitle(current, answers, lang, rr(reads), exactKind ? { kind: exactKind, month } : null) : ''),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- rr reads the switch
      [current, answers, lang, reads, exactKind, month, evidenceOn, businessOn, appsOn]
   );

   /** EVIDENCE S-GSCORE: send the screenshot, read it; a GScore screen goes on, anything else is a try (3, then a person). */
   const onGscoreFiles = async (files: File[]) => {
      if (!token) return;
      if (files.some((f) => !DOC_TYPES.has(f.type) || f.type === 'application/pdf')) return setUpload({ state: 'error', error: UI.badFile[lang] });
      if (files.some((f) => f.size > MAX_DOC_BYTES)) return setUpload({ state: 'error', error: UI.bigFile[lang] });
      setUpload({ state: 'uploading', error: null });
      const sent = await uploadIntakeFiles(token, 'gscore', files.slice(0, 1));
      if (!sent) return setUpload({ state: 'error', error: UI.uploadFailed[lang] });
      setUpload({ state: 'checking', error: null });
      const read = await readIntakeCard(token, 'gscore', sent);
      trackPrescreenStep('intake:gscore:read', { status: read.status });
      if (read.readable && read.gscore?.is_gscore_screen) {
         setReads((prev) => ({ ...prev, gscore: read }));
         setUpload({ state: 'done', error: null });
         return commit('gscore', { status: 'read' }, false);
      }
      const fails = gscoreFails + 1;
      setGscoreFails(fails);
      if (fails >= MAX_TRIES) return commit('gscore', { status: 'cant' }, false);
      setUpload({ state: 'error', error: EVIDENCE.readAgain[lang] });
   };
   /**
    * EVIDENCE business branch: one business photo (or the "Something else" video), read on the server; the card goes on
    * when it shows what was asked. Anything else is a try: 3, then a person sees it in the call.
    */
   const [bizFails, setBizFails] = useState<Partial<Record<BizSlotCard, number>>>({});
   const onBizFiles = async (slot: BizSlotCard, files: File[]) => {
      const type = latest.current.answers.biztype;
      const photo = bizPhotoFor(slot, type);
      const file = files[0];
      if (!token || !type || !photo || !file) return;
      if (photo.how === 'video') {
         if (!BIZ_VIDEO_TYPES.includes(file.type)) return setUpload({ state: 'error', error: UI.badFile[lang] });
         if (file.size > BIZ_MAX_VIDEO_BYTES) return setUpload({ state: 'error', error: BIZ.tooBigVideo[lang] });
      } else {
         if (!BIZ_IMAGE_TYPES.has(file.type)) return setUpload({ state: 'error', error: UI.badFile[lang] });
         if (file.size > MAX_DOC_BYTES) return setUpload({ state: 'error', error: UI.bigFile[lang] });
      }
      setUpload({ state: 'uploading', error: null });
      const sent = await uploadIntakeFiles(token, slot, [file]);
      if (!sent) return setUpload({ state: 'error', error: UI.uploadFailed[lang] });
      setUpload({ state: 'checking', error: null });
      // The "Something else" video is read by a small video reader too: it takes longer. The phone stops waiting after
      // APPS_WAIT_MS and goes on (the video is on record; the server finishes the read and a person looks anyway).
      const read = await readIntakeCard(token, slot, sent, photo.how === 'video' ? APPS_WAIT_MS : undefined);
      trackPrescreenStep(`intake:${slot}:read`, { status: read.status, photo: photo.id });
      if (photo.how === 'video' && read.status === 'timeout') {
         setUpload({ state: 'done', error: null });
         return commit(slot, { type, status: 'sent' }, false);
      }
      if (read.readable) {
         const r2 = { ...latest.current.reads, [slot]: read };
         setReads(r2);
         latest.current = { ...latest.current, reads: r2 };
         setUpload({ state: 'done', error: null });
         return commit(slot, { type, status: photo.how === 'video' ? 'sent' : 'read' }, false);
      }
      const fails = (bizFails[slot] ?? 0) + 1;
      setBizFails((prev) => ({ ...prev, [slot]: fails }));
      if (fails >= MAX_TRIES) return commit(slot, { type, status: 'call' }, false);
      setUpload({ state: 'error', error: EVIDENCE.readAgain[lang] });
   };
   /**
    * EVIDENCE apps recording: the screen recording (one video from the gallery) or the screenshots (up to 8), read on
    * the server. The phone only learns whether it could be read (and why not); never what was on it. A read that
    * fails is a try: 3, then the next way (screenshots, then "Show us in your call"). Never stuck.
    */
   const [appsStep, setAppsStep] = useState<AppsStep>('record');
   const [appsFails, setAppsFails] = useState(0);
   const [appsTooBig, setAppsTooBig] = useState(0);
   const appsNext = (from: AppsStep, error: string | null = null) => {
      setAppsFails(0);
      setAppsStep(from === 'record' ? 'shots' : 'call');
      setUpload({ state: error ? 'error' : 'idle', error });
   };
   const onAppsFiles = async (which: 'apps' | 'appsshots', files: File[]) => {
      if (!token || !files.length) return;
      const from: AppsStep = which === 'apps' ? 'record' : 'shots';
      if (which === 'apps') {
         const file = files[0];
         if (!appsVideoType(file.type, file.name)) return setUpload({ state: 'error', error: APPS.badVideo[lang] });
         if (file.size > APPS_MAX_VIDEO_BYTES) {
            const big = appsTooBig + 1;
            setAppsTooBig(big);
            trackPrescreenStep('intake:apps:too_big', { tries: big });
            if (big >= APPS_MAX_TOO_BIG) return appsNext('record', APPS.stillTooBig[lang]);
            return setUpload({ state: 'error', error: APPS.tooBig[lang] });
         }
      } else if (files.some((f) => !APPS_IMAGE_TYPES.includes(f.type))) return setUpload({ state: 'error', error: UI.badFile[lang] });
      else if (files.some((f) => f.size > MAX_DOC_BYTES)) return setUpload({ state: 'error', error: UI.bigFile[lang] });
      setUpload({ state: 'uploading', error: null });
      const sent = await uploadIntakeFiles(token, which, which === 'apps' ? files.slice(0, 1) : files.slice(0, APPS_MAX_SHOTS));
      if (!sent) return setUpload({ state: 'error', error: UI.uploadFailed[lang] });
      setUpload({ state: 'checking', error: null });
      const read = await readIntakeCard(token, which, sent, APPS_WAIT_MS);
      // Only whether it could be read and how: never a group or a name (the read the phone gets has none).
      trackPrescreenStep(`intake:${which}:read`, { status: read.status, quality: read.apps?.quality ?? null });
      const out = appsOutcome(read, appsFails);
      if (out.kind === 'done' || out.kind === 'sent') {
         setUpload({ state: 'done', error: null });
         return commit('apps', { status: out.kind === 'sent' ? 'sent' : which === 'apps' ? 'read' : 'shots' }, false);
      }
      if (out.kind === 'next') return appsNext(from);
      setAppsFails((n) => n + 1);
      const error = out.why === 'too_fast' ? APPS.tooFast[lang] : out.why === 'not_home' ? APPS.notHome[lang] : EVIDENCE.readAgain[lang];
      setUpload({ state: 'error', error });
   };
   // EVIDENCE: the parts the proof card and the GScore card draw (none at all with the switch off).
   const proofReadNow = readFor(answers, reads, 'proof');
   const evidenceParts: EvidenceParts | undefined = evidenceOn
      ? {
           exact: exactKind
              ? {
                   // The steps name the same month as the title (no "30 days").
                   steps: monthSteps(howToStepsOf(exactKind), month, monthDays),
                   bullets: exactKind === 'payslip' ? PROOF_COPY.job.needs.slice(0, 2).map((n) => n[lang]) : [],
                   button: EVIDENCE.sendButton(EVIDENCE.what[exactKind])[lang],
                   link: (exactKind === 'payslip' ? EVIDENCE.otherThing : EVIDENCE.otherApp)[lang],
                   onLink: () => setProofGeneric(true)
                }
              : null,
           seen: seenFactsOf(proofReadNow)
              ? {
                   facts: seenFactsOf(proofReadNow)!,
                   onOk: () => saveEvidence('seen:proof', { answer: 'ok', tries: seenTries }),
                   // "This is wrong": send again (a try). The third time it goes on and a person looks.
                   onWrong: () => {
                      const tries = Math.min(9, seenTries + 1);
                      setSeenTries(tries);
                      saveEvidence('seen:proof', { answer: 'wrong', tries });
                      if (tries < MAX_TRIES) return true;
                      // No follow-up questions about a read they say is wrong: a person looks.
                      commit('proof', latest.current.answers.proof, false, true);
                      return false;
                   }
                }
              : null,
           half: true,
           halfInBubble: true,
           onGscoreFiles: (files) => void onGscoreFiles(files),
           onGscoreCall: () => commit('gscore', { status: 'call' }, false),
           gscoreStep: gscoreHeld.card === 'gscore' ? gscoreHeld.step : 'ask',
           onGscoreStep: (step: GscoreStep) => setGscoreHeld({ card: 'gscore', step }),
           ...(businessOn
              ? {
                   onBizFiles: (slot: BizSlotCard, files: File[]) => void onBizFiles(slot, files),
                   onBizSkip: (slot: BizSlotCard, why: 'skip' | 'cant') =>
                      commit(slot, { type: latest.current.answers.biztype, status: why === 'skip' ? 'skip' : 'call' }, false),
                   Recorder: recorder
                }
              : {}),
           ...(appsOn
              ? {
                   apps: {
                      os: appsOsOf(typeof navigator === 'undefined' ? '' : navigator.userAgent),
                      step: appsStep,
                      onStep: (step: AppsStep) => {
                         setAppsFails(0);
                         setAppsStep(step);
                         setUpload({ state: 'idle', error: null });
                      },
                      onRecording: (files: File[]) => void onAppsFiles('apps', files),
                      onShots: (files: File[]) => void onAppsFiles('appsshots', files),
                      onCall: () => commit('apps', { status: 'call' }, false)
                   }
                }
              : {})
        }
      : undefined;
   // HOOK intake pictures (switch intake_pictures, default off): a painted scene + the card's own pose in the
   // header. Off / failing → today's header exactly. Decided when a card appears, never while it is open.
   const pictures = useIntakePictures(Boolean(token), started ? (partDone ? `part-${partDone.done}` : (current ?? '')) : 'start');
   // EVIDENCE variety: the step on screen inside a card (the read recap, the GScore and apps fallbacks): the speech bubble
   // says that step's line, and the picture follows it. Switch off: none, today's title and picture.
   const proofStep =
      evidenceOn && current === 'proof'
         ? proofStepOf({
              value: answers.proof as UploadValue | undefined,
              uploadState: upload.state,
              payHalves: reads.proof?.pay_halves ?? null,
              seen: evidenceParts?.seen ?? null
           })
         : null;
   const halves = reads.proof?.pay_halves ?? null;
   // The F-HALF line goes in the bubble only when the card would draw it (both halves named by their dates).
   const halfLine = proofStep === 'half' && halves?.got.length && halves.need ? EVIDENCE.half(halves.got.join(' + '), halves.need) : null;
   const sub: ScreenSub | null = !evidenceOn
      ? null
      : proofStep === 'seen'
        ? 'seen'
        : halfLine
          ? 'half'
          : current === 'gscore' && gscoreHeld.card === 'gscore' && gscoreHeld.step !== 'ask'
          ? gscoreHeld.step
          : current === 'apps' && appsOn && appsStep !== 'record'
            ? appsStep
            : null;
   const subTitle =
      sub === 'seen'
         ? EVIDENCE.seenTitle[lang]
         : sub === 'half' && halfLine
           ? halfLine[lang]
           : current === 'gscore' && sub === 'photo'
           ? EVIDENCE.photoLine[lang]
           : current === 'gscore' && sub === 'call'
             ? EVIDENCE.callTitle[lang]
             : current === 'apps' && sub === 'shots'
               ? APPS.shotsLine[lang]
               : current === 'apps' && sub === 'call'
                 ? APPS.callTitle[lang]
                 : null;
   // EVIDENCE variety: how far through the form. Every screen moves it on; it never goes back while they go forward
   // (a new card joining the route must not pull it back), and goes back with Back. Switch off: null, today's bar.
   const barHeld = useRef<{ key: string; trail: number; percent: number; card: CardId; frac: number } | null>(null);
   let evPercent: number | null = null;
   if (evidenceOn && current && started && !nav.done) {
      const ask = asking && asking.list.length ? { i: asking.i, n: asking.list.length } : null;
      const sent = upload.state === 'done';
      // EVIDENCE: the statement step's "Here is what I see" is a step of the card it stands in for.
      const barSub: ScreenSub | null = stmtAsk && !ask ? 'seen' : sub;
      const key = `${current}|${partDone ? 'part' : ''}|${barSub ?? ''}|${ask ? ask.i : ''}|${sent ? 'sent' : ''}|${stmtAsk ? 'stmt' : ''}`;
      const h = barHeld.current;
      if (h && h.key === key) evPercent = h.percent;
      else {
         const frac = screenFrac({ partDone: Boolean(partDone), sub: barSub, ask, sent });
         evPercent = barAfter(h, current, frac, answers, rr(reads), !h || nav.trail.length >= h.trail);
         barHeld.current = { key, trail: nav.trail.length, percent: evPercent, card: current, frac };
      }
   } else if (evidenceOn && started && nav.done && stmtAsk) {
      // The statement step after the last card: its recap and questions go on from where the bar stopped, forward
      // (the same steps a card's recap and questions take), never reaching the end before the last screen.
      const ask = asking && asking.list.length ? { i: asking.i, n: asking.list.length } : null;
      const from = barHeld.current?.percent ?? 95;
      evPercent = from + (100 - from) * screenFrac({ sub: ask ? null : 'seen', ask }) * 0.9;
   }

   // HOOK proof required: the chances meter's facts on the income cards (rules: src/lib/statement/meter.ts).
   const meterFacts: MeterFacts = {
      answered: Object.keys(plain.answers).length,
      proof: hasProof,
      days: reads.gcash?.statement === true ? Math.max(0, Number(reads.gcash?.shown_days ?? reads.gcash?.period_days) || 0) : 0,
      minDays: statement.state?.min_days ?? 28,
      skips: proofMisses + (answers.gcash && (answers.gcash as UploadValue).skipped && !hasProof ? 1 : 0),
      wrong: 0,
      pending: isMiss(meterEvent),
      // FULL LIST: every card on the longer list moves the meter a step (absent without it: 10 answers, as before).
      ...(fullList(reads) ? { steps: FULL_LIST_METER_STEPS } : {})
   };
   const meter = strict ? (
      <Suspense fallback={null}>
         <ChancesMeter event={meterEvent} facts={meterFacts} lang={lang} tone="card" />
      </Suspense>
   ) : null;
   /** EVIDENCE read-then-ask: one follow-up question (after a card's read, or after the statement step's). */
   const askScreen = (at: Asking, follow: Followup) => {
      const bar = <Progress answers={answers} current={current} percent={evPercent} reads={rr(reads)} />;
      const qTitle = boldText(followupTitle(follow, lang));
      return (
         <div className={card} key={`ask-${follow.id}`} {...guards}>
            {pictures ? (
               <IntakeScene
                  picture={evidenceOn && at.pics?.[at.i] ? at.pics[at.i] : INTAKE_PICTURES[current ?? at.card]}
                  title={qTitle}
                  trail={
                     <>
                        {bar}
                        {meter}
                     </>
                  }
               />
            ) : (
               <>
                  {bar}
                  {meter}
                  <ConnectHero image={CONNECT_HIPPOS.hello} title={qTitle} />
               </>
            )}
            <FollowupCard
               ask={follow}
               lang={lang}
               onAnswer={(option, text, amount) => {
                  saveFollowup(follow.id, option, text, amount);
                  followSoFar.current = {
                     ...followSoFar.current,
                     [follow.id]: { path: at.path, option, sender: follow.kind === 'sender' ? follow.text : null }
                  };
                  lock.current.lock(performance.now());
                  if (at.i + 1 < at.list.length) return setAsking({ ...at, i: at.i + 1 });
                  setAsking(null);
                  at.then();
               }}
            />
            {at.i > 0 || !at.noBack ? (
               <GhostButton onClick={() => (at.i > 0 ? setAsking({ ...at, i: at.i - 1 }) : setAsking(null))}>{UI.back[lang]}</GhostButton>
            ) : null}
         </div>
      );
   };
   if (!started) {
      return (
         <div className={card} {...guards}>
            {pictures ? (
               <IntakeScene picture={INTAKE_PICTURES.start} subtitle={UI.startSub[lang]} title={UI.startTitle[lang]} />
            ) : (
               <ConnectHero image={CONNECT_HIPPOS.hello} subtitle={UI.startSub[lang]} title={UI.startTitle[lang]} />
            )}
            <PrimaryButton
               onClick={() => {
                  lock.current.lock(performance.now());
                  setStarted(true);
               }}
            >
               {UI.start[lang]}
            </PrimaryButton>
            <GhostButton onClick={onExitBack}>{UI.back[lang]}</GhostButton>
         </div>
      );
   }
   // HOOK proof required: the send was refused without proof — only the proof ask, firm from the start.
   if (needProof && token)
      return statement.loading ? null : (
         <Suspense fallback={null}>
            <StatementStep
               answered={Object.keys(plain.answers).length}
               context="registration"
               payroll={reads.rules?.payroll === true}
               key="statement-need-proof"
               lang={lang}
               onDone={onStatement}
               startMisses={3}
               state={statement.state ?? NEED_PROOF_STATE}
               token={token}
            />
         </Suspense>
      );
   // EVIDENCE read-then-ask after the statement step: "Here is what I see", then the GCash card's questions (switch on only).
   if (stmtAsk && (evidenceOn || asking)) {
      if (asking && asking.list[asking.i]) return askScreen(asking, asking.list[asking.i]);
      const facts = seenFactsOf(stmtAsk.read);
      const startAsking = () => {
         lock.current.lock(performance.now());
         const done = stmtAsk;
         setAsking({
            card: 'gcash',
            path: done.read.path,
            list: done.list,
            i: 0,
            pics: done.pics,
            then: () => {
               setStmtAsk(null);
               done.rest();
            }
         });
      };
      // "This is wrong": its own record (seen:gcash, never the proof card's row), then on, with no questions about a
      // read they say is wrong: the team asks in the call. The statement step is not opened again (it keeps the
      // statement id it was given, which is closed once sent: a second send would fail). No Back here for that reason.
      const onWrong = () => {
         lock.current.lock(performance.now());
         saveEvidence('seen:gcash', { answer: 'wrong', tries: 1 });
         const done = stmtAsk;
         setStmtAsk(null);
         done.rest();
      };
      const seenTitle = boldText(EVIDENCE.seenTitle[lang]);
      const bar = <Progress answers={answers} current={current} percent={evPercent} reads={rr(reads)} />;
      return (
         <div className={card} data-testid="statement-seen" key="statement-seen" {...guards}>
            {pictures ? (
               <IntakeScene picture={varietyPicture('gcash', { sub: 'seen' })} title={seenTitle} trail={bar} />
            ) : (
               <>
                  {bar}
                  <ConnectHero image={CONNECT_HIPPOS.hello} title={seenTitle} />
               </>
            )}
            {facts ? (
               <SeenRecap facts={facts} lang={lang} onContinue={startAsking} onWrong={onWrong} />
            ) : (
               <PrimaryButton onClick={startAsking}>{UI.continue[lang]}</PrimaryButton>
            )}
         </div>
      );
   }
   // HOOK proof required: the proof card's "Can't add a file here?".
   if (proofOther && strict && statement.state && token)
      return (
         <Suspense fallback={null}>
            <StatementStep
               answered={Object.keys(plain.answers).length}
               context="registration"
               payroll={reads.rules?.payroll === true}
               key="statement-send"
               lang={lang}
               onDone={onStatement}
               startView="browser"
               state={statement.state}
               token={token}
            />
         </Suspense>
      );
   // HOOK statement step: after the last card and before the interview, for anyone not yet asked.
   if (nav.done && statementAt === 'ask' && statement.state && token)
      return (
         <Suspense fallback={null}>
            <StatementStep
               answered={Object.keys(plain.answers).length}
               context="registration"
               payroll={reads.rules?.payroll === true}
               key="statement-end"
               lang={lang}
               onDone={onStatement}
               state={statement.state}
               token={token}
            />
         </Suspense>
      );
   if (nav.done && (statementAt === 'checking' || statementAt === 'ask')) return null;
   // HOOK income interview: shown between the last card and the finish.
   if (nav.done && token && !noInterview && !interviewed)
      return (
         <Suspense fallback={null}>
            <InterviewFlow
               Recorder={recorder}
               proofIn={proofIn}
               answers={plain.answers}
               locale={locale}
               onDone={() => setInterviewed(true)}
               reads={plain.reads}
               token={token}
            />
         </Suspense>
      );
   if (!current || nav.done) return null;
   // EVIDENCE variety: "Part 1 of 3 done." — one short screen, then the next part. Back goes to the card before it.
   if (partDone && evidenceOn) {
      const pd = partDone;
      // The photos part: the business photos, or the business's short video, or only the apps recording.
      const words = partDoneCopy(pd);
      const line = boldText(`${PARTS.done(pd.done, pd.parts.length)[lang]} ${words.tail[lang]}`);
      const nextLabel = words.button;
      return (
         <div className={card} data-testid={`intake-part-done-${pd.done}`} key={`part-${pd.done}`} {...guards}>
            {pictures ? (
               <IntakeScene
                  picture={PART_PICTURES[pd.done] ?? PART_PICTURES[1]}
                  title={line}
                  trail={<Progress answers={answers} current={current} percent={evPercent} reads={rr(reads)} />}
               />
            ) : (
               <>
                  <Progress answers={answers} current={current} percent={evPercent} reads={rr(reads)} />
                  <ConnectHero image={CONNECT_HIPPOS.hello} title={line} />
               </>
            )}
            <PartsList done={pd.done} lang={lang} parts={pd.parts} photosName={photosPartName(pd)} />
            <PrimaryButton
               onClick={() => {
                  lock.current.lock(performance.now());
                  setPartDone(null);
                  window.scrollTo(0, 0);
               }}
            >
               {nextLabel[lang]}
            </PrimaryButton>
            <GhostButton
               onClick={() => {
                  setPartDone(null);
                  dispatch({ type: 'back' });
               }}
            >
               {UI.back[lang]}
            </GhostButton>
         </div>
      );
   }
   // HOOK statement step: the proof card (or the GCash card) becomes the statement step.
   if (statementHere(current) && statement.state && token)
      return (
         <Suspense fallback={null}>
            <StatementStep
               answered={Object.keys(plain.answers).length}
               context="registration"
               payroll={reads.rules?.payroll === true}
               key="statement-card"
               lang={lang}
               // Proof required: at the proof card, "I'll send a payslip instead" (the proof card comes next).
               payslipExit={current === 'proof'}
               onDone={onStatement}
               state={statement.state}
               token={token}
            />
         </Suspense>
      );
   // EVIDENCE read-then-ask: one follow-up question about the document just read.
   const follow = asking ? asking.list[asking.i] : null;
   if (asking && follow) return askScreen(asking, follow);
   return (
      <div className={card} key={current} {...guards}>
         {pictures ? (
            <IntakeScene
               picture={evidenceOn ? varietyPicture(current, { sub, biztype: answers.biztype, exact: exactKind }) : INTAKE_PICTURES[current]}
               subtitle={subTitle ? undefined : cardSub(current, lang, answers, rr(reads))}
               title={boldText(subTitle ?? title)}
               trail={
                  <>
                     <Progress answers={answers} current={current} percent={evPercent} reads={rr(reads)} />
                     {meter}
                  </>
               }
            />
         ) : (
            <>
               <Progress answers={answers} current={current} percent={evPercent} reads={rr(reads)} />
               {meter}
               <ConnectHero
                  image={CONNECT_HIPPOS.hello}
                  subtitle={subTitle ? undefined : cardSub(current, lang, answers, rr(reads))}
                  title={boldText(subTitle ?? title)}
               />
            </>
         )}
         <IntakeCard
            answers={answers}
            card={current}
            lang={lang}
            reads={rr(reads)}
            onChangePayAccount={onChangePayAccount}
            onAddPayShot={(files) => void onAddPayShot(files)}
            jobGuess={jobGuess}
            onCommit={(value, auto) => commit(current, value, auto)}
            onSkipUpload={() =>
               // HOOK proof required: the proof card has no skip; its link opens the send page (checked there).
               strict && current === 'proof' && !hasProof
                  ? (setProofMisses((n) => n + 1), setMeterEvent('skip'), setProofOther(true))
                  : commit(current, withFiles(answers[current]) ?? { files: [], skipped: true }, false)
            }
            skipLabel={strict && current === 'proof' && !hasProof ? PROOF_OTHER[lang] : undefined}
            uploadNote={strict && current === 'proof' ? PROOF_NOTE[lang] : undefined}
            onUploadExtra={(files) => void onUploadExtra(files)}
            onUpload={(files) => void onUpload(current as 'proof' | 'bill' | 'gcash', files)}
            // A payslip: the half that came and the half still to send, by the dates the AI read (server payslipCard).
            payHalves={current === 'proof' ? (reads.proof?.pay_halves ?? null) : null}
            onAddMore={(files) => void onUpload('proof', files, true)}
            evidence={evidenceParts}
            uploadError={upload.error}
            uploadState={upload.state}
         />
         {saveFailed && SURE_SAVE.has(current) ? (
            <p className="text-center text-[14px] font-semibold text-[#c2410c]" data-testid="intake-save-failed" role="alert">
               {UI.saveFailed[lang]}
            </p>
         ) : saving && SURE_SAVE.has(current) ? (
            <p className="text-center text-[14px] text-[#6b7280]" data-testid="intake-saving" role="status">
               {UI.saving[lang]}
            </p>
         ) : null}
         <GhostButton
            onClick={() => {
               if (timer.current) window.clearTimeout(timer.current);
               busy.current = false;
               setSaveFailed(false);
               setSaving(false);
               saveSeq.current++;
               if (nav.trail.length > 1) dispatch({ type: 'back' });
               else onExitBack();
            }}
         >
            {UI.back[lang]}
         </GhostButton>
      </div>
   );
}

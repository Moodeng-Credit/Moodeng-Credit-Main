// Statement step ("your last 30 days", spec 3.11 update; design: statement-cards/HANDOFF.md + STRINGS.md).
// ONE implementation for both places: registration (instead of the income questions' / interviewer's GCash
// history ask) and the front of the loan request form. Cards in the interviewer's approved look: the one
// Scene, Moodeng types each line, answers rise once she has spoken, one purple main button per card, nothing
// red. FILE FIRST (George 2026-12-21): the first card's gold opens their app's steps for its statement FILE;
// screenshots only after "My app can't make a file", or for an app with no file (machine.howToShow).
//
// useStatementStep() returns the scene (place, pose, lines) and the card for the caller's own Scene, so the
// interviewer keeps its single Scene; <StatementStep> wraps it in a Scene for the other places.
// Every rule is pure in src/lib/statement/machine.ts; the server re-checks everything (statement_submit).
//
// PROOF REQUIRED (2026-12-01, switch proof_required, registration only = "strict"): no way out without proof.
// A wrong document or "I don't have one" does not open another card: the SAME card changes in place (her pose,
// her words, firmer each time: escalationOf; their thumbnail + one line of what it was; the chances meter
// drops). The quiet way on is their own send page (moodeng.app/send/…, in Chrome / Safari, no sign-in; never the
// Messenger chat, George 2026-12-16): this card asks the server (pre_screening_proof_status) and goes on by itself when
// readable proof is in; "I'll come back later" keeps everything saved. When OUR read fails the files they already
// added are sent as their proof and read again in the background. Switch off = today's cards.
import { cloneElement, isValidElement, type ReactElement, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useSendInBrowser } from '@/components/SendInBrowser';
import '@/components/statement/statement.css';
import ChancesMeter from '@/components/statement/ChancesMeter';
import ListNotReceipt from '@/components/statement/ListNotReceipt';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { fetchIncomeDocStatus, uploadIncomeDocuments } from '@/app/documents/incomeDocUpload';
import { AskCard, Body, DropCard, Footer, LinkBtn, Main, ReadingCard, ReadingProp } from '@/app/screen/intake/interviewCards/cards';
import Keep, { kept } from '@/app/screen/intake/interviewCards/Keep';
import type { Bg } from '@/app/screen/intake/interviewCards/look';
import Scene from '@/app/screen/intake/interviewCards/Scene';
import { CARD_STRINGS } from '@/app/screen/intake/interviewCards/strings';
import { isMetaAndroid, usePickerWatch } from '@/app/screen/PickerHelp';
import type { ILang } from '@/lib/intake/interview';
import { REACT_MS, type TurnLine } from '@/lib/intake/typewriter';
import {
   fetchProofStatus,
   hasOwnVideo,
   markStatement,
   openStatement,
   readStatement,
   type SubmitReply,
   submitStatement,
   uploadStatementFiles
} from '@/lib/statement/api';
import { isBlankImageFile } from '@/lib/statement/blank';
import {
   fileRouteOf,
   FIRST_LIST,
   HOWTO,
   type HowToPic,
   isProviderId,
   MORE_LIST,
   ownVideoUrl,
   type ProviderId,
   providerOf
} from '@/lib/statement/howto';
import {
   afterProofCheck,
   askSecondAccount,
   sendStays,
   type Context,
   type DocKind,
   docKindKey,
   doneKind,
   escalationOf,
   howToShow,
   type HowToShow,
   IDLE_NUDGE_MS,
   routeMarkOf,
   isStrict,
   type MissKind,
   noShotOptionIds,
   needsFollowUp,
   noCheckButtons,
   type ReadReply,
   type StatementState,
   uploadButtons,
   type View,
   viewAfterRead,
   viewAfterWrongPassword
} from '@/lib/statement/machine';
import { isMiss, type MeterEvent, type MeterFacts } from '@/lib/statement/meter';
import { forgetRunningRead, keepRunningRead, type RunningRead, runningReadOf } from '@/lib/statement/readResume';
import { type StatementKey } from '@/lib/statement/strings';
import { barSegments, coverageLines, type CoverageView, dayWord, longDayWord, pesoWords, S, seenLabel } from '@/lib/statement/words';
import { waitEnded } from '@/lib/waiting/waitGame';

export type StatementResult = {
   /** proof_in: proof required, and readable proof reached us another way (their send page) — not a statement. */
   status: 'complete' | 'partial' | 'alternative' | 'no_statement' | 'proof_in';
   statementId: string | null;
   /** The files that count (registration: the income questions' GCash answer). */
   paths: string[];
   /** Registration: the server's read in the income questions' shape (reads.gcash), when there is one. */
   intakeRead: unknown | null;
};
export type StatementStepProps = {
   context: Context;
   lang: ILang;
   state: StatementState;
   /** Registration: the pre-screening link (files go to its own folder). */
   token?: string | null;
   onDone: (r: StatementResult) => void;
   /** Proof required only: the first card ('browser' = the income proof card's "Can't add a file here?"). */
   startView?: View;
   /** Proof required only: start as after this many misses (3 = the server refused the send without proof). */
   startMisses?: number;
   /** Proof required only: "I'll send a payslip instead" (the income proof card comes next, and it is required). */
   payslipExit?: boolean;
   /** Proof required only: income cards answered so far (the chances meter). */
   answered?: number;
};
export type StepScene = {
   bg: Bg;
   hip: string;
   view: 'desk' | 'talk';
   desk?: boolean;
   kick?: string;
   lines: TurnLine[];
   prop?: ReactNode;
   meter?: ReactNode;
};
/** The cards that change in place after a miss (proof required). */
const IN_PLACE: ReadonlySet<View> = new Set<View>(['ask', 'loan', 'howto', 'upload']);
const PICK_FROM: ReadonlySet<View> = new Set<View>(['ask', 'loan', 'howto', 'upload', 'pw', 'photo', 'web']);

const DOC_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const DOC_TYPES = new Set(DOC_ACCEPT.split(','));
const MAX_BYTES = 10 * 1024 * 1024;
const READ_STEP_MS = 1300;
const plain = (s: string) => s.replace(/\*\*/g, '');
const rise = (i: number) => ({ animationDelay: `${i * 90}ms` });

/** The drawn phone pictures on the how-to steps (simple shapes, always labelled "Example"; never a real logo). */
const PIC: Record<HowToPic, ReactNode> = {
   open: (
      <>
         <rect className="d" height="14" rx="4" width="14" x="14" y="20" />
         <rect className="hi" height="14" rx="4" width="14" x="33" y="20" />
         <rect className="d" height="14" rx="4" width="14" x="52" y="20" />
         <rect className="d" height="14" rx="4" width="14" x="14" y="40" />
         <rect className="d" height="14" rx="4" width="14" x="33" y="40" />
         <rect className="d" height="14" rx="4" width="14" x="52" y="40" />
         <circle className="tap" cx="46" cy="33" r="7" />
      </>
   ),
   menu: (
      <>
         <rect className="d" height="9" rx="3" width="56" x="12" y="18" />
         <rect className="hi" height="11" rx="3" width="56" x="12" y="31" />
         <rect className="d" height="9" rx="3" width="56" x="12" y="46" />
         <rect className="d" height="9" rx="3" width="56" x="12" y="59" />
         <circle className="tap" cx="58" cy="39" r="7" />
      </>
   ),
   range: (
      <>
         <rect className="hi" height="12" rx="4" width="56" x="12" y="18" />
         <text className="tx" textAnchor="middle" x="40" y="27">
            30
         </text>
         <rect className="d" height="5" rx="2" width="56" x="12" y="36" />
         <rect className="d" height="5" rx="2" width="56" x="12" y="45" />
         <rect className="d" height="5" rx="2" width="56" x="12" y="54" />
         <rect className="d" height="5" rx="2" width="40" x="12" y="63" />
      </>
   ),
   shot: (
      <>
         {[20, 29, 38, 47, 56].map((y) => (
            <rect className="d" height="5" key={y} rx="2" width="52" x="14" y={y} />
         ))}
         <path className="br" d="M9 24v-9h9M71 24v-9h-9M9 62v9h9M71 62v9h-9" />
      </>
   ),
   file: (
      <>
         <rect className="hi" height="42" rx="4" width="32" x="24" y="18" />
         <rect className="w" height="4" rx="2" width="22" x="29" y="26" />
         <rect className="w" height="4" rx="2" width="22" x="29" y="34" />
         <rect className="w" height="4" rx="2" width="14" x="29" y="42" />
         <path className="br" d="M40 64v10M35 70l5 5 5-5" />
      </>
   ),
   mail: (
      <>
         <rect className="hi" height="34" rx="5" width="52" x="14" y="26" />
         <path className="brw" d="M14 30l26 17 26-17" />
      </>
   )
};
function Phone({ pic, label }: { pic: HowToPic; label: string }) {
   return (
      <svg aria-label={label} role="img" viewBox="0 0 80 92">
         <rect className="ph0" height="88" rx="11" width="72" x="4" y="2" />
         <rect className="d" height="3" rx="1.5" width="16" x="32" y="6" />
         {PIC[pic]}
      </svg>
   );
}

/** A list of short notes (the approved "need" list). */
function Notes({ items }: { items: string[] }) {
   return (
      <ul className="need rise">
         {items.map((x) => (
            <li key={x}>{plain(x)}</li>
         ))}
      </ul>
   );
}

/**
 * The file picker (several files, PDF or pictures, never `capture`). On Android's Facebook / Messenger
 * browser a picker that never opened is noticed (the existing PickerHelp watch) and reported as blocked.
 */
const PICKER_OPENING_MS = 1500;
function useFilePick(onFiles: (f: File[]) => void, onBlocked: () => void) {
   const input = useRef<HTMLInputElement>(null);
   const watch = usePickerWatch();
   const meta = typeof navigator !== 'undefined' && isMetaAndroid(navigator.userAgent);
   useEffect(() => {
      if (watch.blocked) {
         watch.setBlocked(false);
         onBlocked();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per block
   }, [watch.blocked]);
   const el = (
      <input
         accept={DOC_ACCEPT}
         data-testid="statement-file-input"
         hidden
         multiple
         onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length) onFiles(files);
         }}
         ref={input}
         type="file"
      />
   );
   // The phone's own picker can take a second to come up, and a page that does not move gets tapped again: the button says
   // it is opening, until the picker took over or that second is gone.
   const [opening, setOpening] = useState(false);
   useEffect(() => {
      if (!opening) return undefined;
      const over = () => setOpening(false);
      const timer = window.setTimeout(over, PICKER_OPENING_MS);
      window.addEventListener('focus', over);
      return () => {
         window.clearTimeout(timer);
         window.removeEventListener('focus', over);
      };
   }, [opening]);
   const open = () => {
      setOpening(true);
      if (meta) watch.open(input.current);
      else input.current?.click();
   };
   return { el, open, opening };
}

type Busy = null | 'checking' | 'unlocking' | 'sending';

export function useStatementStep({
   context,
   lang,
   state,
   token,
   onDone,
   active = true,
   startView,
   startMisses = 0,
   payslipExit = false,
   answered = 0
}: StatementStepProps & { active?: boolean }): {
   scene: StepScene;
   content: ReactElement;
   card: string;
} {
   const L = useCallback((k: StatementKey, vars?: Record<string, string | number>) => S(k, lang, vars), [lang]);
   const strict = isStrict(state, context);
   const first: View = strict && startView ? startView : context === 'loan_request' ? 'loan' : 'ask';
   // A read that was running when they reloaded or left: the same wait again, from the first moment.
   // eslint-disable-next-line react/hook-use-state -- looked up once
   const [kept] = useState(() => runningReadOf(state.open_id));
   const [view, setView] = useState<View>(kept ? 'upload' : first);
   // Proof required: misses (wrong documents, "I don't have one") and what the meter counts.
   const [misses, setMisses] = useState(strict ? startMisses : 0);
   const [missKind, setMissKind] = useState<MissKind>('skip');
   const [missOn, setMissOn] = useState(strict && startMisses > 0);
   const [skips, setSkips] = useState(strict && startMisses > 0 ? 1 : 0);
   const [wrongs, setWrongs] = useState(0);
   const [docKind, setDocKind] = useState<DocKind | null>(null);
   const [thumb, setThumb] = useState<string | null>(null);
   // The last read's unreadable files had their amounts cut off: the blur card says so (ReadReply.cut).
   const [cut, setCut] = useState(false);
   const [meterEvent, setMeterEvent] = useState<MeterEvent>(null);
   const [proofIn, setProofIn] = useState(false);
   const [ck, setCk] = useState<null | 'ck_none' | 'ck_bad'>(null);
   const pickFrom = useRef<View>(first);
   // The pictures of the last add, by the path they went to: the thumbnail shows the one that was wrong.
   const lastImages = useRef(new Map<string, File>());
   const [app, setApp] = useState<ProviderId | null>(isProviderId(state.source_hint) ? state.source_hint : null);
   const [sid, setSid] = useState<string | null>(state.open_id);
   const [cov, setCov] = useState<(CoverageView & { window: { from: string; to: string } }) | null>(null);
   const [pages, setPages] = useState(kept?.pages ?? 0);
   const [paths, setPaths] = useState<string[]>(kept?.counted ?? []);
   // eslint-disable-next-line react/hook-use-state -- set through setBusy below, which also locks
   const [busy, setBusyShown] = useState<Busy>(kept ? 'checking' : null);
   // One send at a time. `locked` is true from the tap itself: a second tap (or Enter) before the screen has changed
   // still sees it, where `busy` would be the old one.
   const locked = useRef(Boolean(kept));
   const [waitSince, setWaitSince] = useState<number | null>(kept?.startedAt ?? null);
   const waitFrom = useRef(kept?.startedAt ?? 0);
   // Files that have arrived of the files picked, only while they are being sent.
   const [up, setUp] = useState<{ done: number; total: number } | null>(null);
   usePreloadFilms(READING_FILMS, !busy);
   const setBusy = (next: Busy, from = Date.now()) => {
      if (next && !locked.current) {
         waitFrom.current = from;
         setWaitSince(from);
      }
      locked.current = next !== null;
      if (!next) setUp(null);
      setBusyShown(next);
   };
   const onScreen = useRef(true);
   useEffect(() => {
      onScreen.current = true;
      return () => void (onScreen.current = false);
   }, []);
   const [covLines, setCovLines] = useState<TurnLine[] | null>(null);
   const [nudge, setNudge] = useState(false);
   const [more, setMore] = useState(false);
   // File first (2026-12-21): the how-to shows the app's file steps until they say "My app can't make a file".
   const [wantShots, setWantShots] = useState(false);
   const [docWord, setDocWord] = useState('photo');
   const [lockPath, setLockPath] = useState<string | null>(null);
   const [tries, setTries] = useState(0);
   /** A GCash file whose number did not open it: they chose to type the file's own password. */
   const [lockByPassword, setLockByPassword] = useState(false);
   const [result, setResult] = useState<SubmitReply | null>(null);
   const [readStep, setReadStep] = useState(0);
   const [reply, setReply] = useState<string | null>(null);
   const [ownVideo, setOwnVideo] = useState(false);
   const [playing, setPlaying] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const intakeRead = useRef<unknown>(null);
   const thatIsAll = useRef(false);
   // A quiet account: what the reads saw so far, whether we already asked for a second account, and adding it now.
   const seen = useRef<ReadReply['seen']>(null);
   const quietAsked = useRef(false);
   const [second, setSecond] = useState(false);
   // The one they sent is in another currency (Wise): the card then asks for the account they spend from.
   const [foreign, setForeign] = useState(false);
   const routeMark = useRef<string | null>(null);
   const sidRef = useRef<string | null>(state.open_id);
   sidRef.current = sid;
   const done = useRef(false);
   // Could not check (the read failed, not the file): the same read again, without picking files again.
   const retryRead = useRef<(() => Promise<void>) | null>(null);
   const [failedRetries, setFailedRetries] = useState(0);
   // Every file they picked here (the newest 6): sent as their proof when our read keeps failing.
   const pickedFiles = useRef<File[]>([]);
   // "It is mine. The name is different": said once, so the next pages do not ask it again.
   const saidMine = useRef(false);
   useEffect(() => () => (thumb && typeof URL.revokeObjectURL === 'function' ? URL.revokeObjectURL(thumb) : undefined), [thumb]);
   /** One more miss: she gets firmer on the same card and the meter drops. */
   const miss = (kind: MissKind) => {
      setMisses((n) => n + 1);
      setMissKind(kind);
      setMissOn(true);
      if (kind === 'wrong') setWrongs((n) => n + 1);
      else setSkips((n) => n + 1);
      setMeterEvent(kind);
   };

   // The statement row is opened when the first card shows (its started_at is the "time to complete" clock).
   useEffect(() => {
      if (!active) return;
      if (kept) return resumeRead(kept);
      if (sidRef.current) return;
      let here = true;
      void openStatement(context, app).then((id) => {
         if (!here || !id) return;
         setSid(id);
         // The loan form closed and opened again: the statement was opened after the form last asked about it.
         const running = locked.current || viewRef.current !== first ? null : runningReadOf(id);
         if (running) resumeRead(running);
      });
      return () => {
         here = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once when it becomes active
   }, [active]);
   const ensureSid = async () => sidRef.current ?? (await openStatement(context, app).then((id) => (id && setSid(id), id)));
   const mark = (what: string, value: string | null = null) => void ensureSid().then((id) => markStatement(id, what, value));

   // The first card: after 60 s with nothing added she offers to show how (only on that card).
   useEffect(() => {
      if (!active || (view !== 'ask' && view !== 'loan') || nudge || pages > 0) return undefined;
      const t = window.setTimeout(() => setNudge(true), IDLE_NUDGE_MS);
      return () => window.clearTimeout(t);
   }, [active, view, nudge, pages]);

   // Her own recording for this app, only when that file really exists.
   useEffect(() => {
      setPlaying(false);
      if (view !== 'howto') return undefined;
      let alive = true;
      setOwnVideo(false);
      void hasOwnVideo(ownVideoUrl(app ?? 'other')).then((ok) => alive && setOwnVideo(ok));
      return () => {
         alive = false;
      };
   }, [view, app]);

   const viewRef = useRef<View>(kept ? 'upload' : first);
   const go = (v: View) => {
      setCovLines(null);
      setNote(null);
      viewRef.current = v;
      setView(v);
   };
   /**
    * The steps for their app (which app first when we don't know it), the file first. `how` null = the first card's
    * gold, the normal way in since 2026-12-21: not marked, so the howto column still means "asked for help".
    */
   const openHowTo = (how: 'asked' | 'idle_60s' | 'wrong_doc' | null) => {
      if (how) mark('howto', how);
      // They asked for help: the steps, not the last firm words again (the next wrong photo brings those back).
      setMissOn(false);
      setWantShots(false);
      go(app ? 'howto' : 'which');
   };
   const finish = (r: StatementResult) => {
      if (done.current) return;
      done.current = true;
      onDone(r);
   };

   // ── adding files ──
   const onFiles = async (picked: File[]) => {
      if (locked.current) return;
      const from = viewRef.current;
      if (PICK_FROM.has(from)) pickFrom.current = from;
      const files = picked.filter((f) => DOC_TYPES.has(f.type) && f.size <= MAX_BYTES).slice(0, 6);
      if (!files.length) return (setCut(false), mark('problem', 'unreadable'), go('blur'));
      if (from === 'altdrop') return void addAlternative(files);
      // The wait is on screen before anything else happens: no check and no call comes first.
      setBusy('checking');
      setUp({ done: 0, total: files.length });
      setPages((n) => n + files.length);
      go('upload');
      const notSent = () => {
         setBusy(null);
         setPages((n) => Math.max(0, n - files.length));
         waitEnded(false);
      };
      // A blocked screenshot comes out blank: say so before anything is sent.
      const blanks = await Promise.all(files.map((f) => isBlankImageFile(f)));
      if (blanks.some(Boolean)) return (notSent(), mark('problem', 'blank'), go('blank'));
      pickedFiles.current = [...pickedFiles.current, ...files].slice(-6);
      const id = await ensureSid();
      const sent = id ? await uploadStatementFiles(whereFor(id), files, oneMoreUp) : null;
      if (!id || !sent) {
         notSent();
         mark('problem', 'upload_failed');
         return go('block');
      }
      setUp(null);
      lastImages.current = new Map(sent.flatMap((path, i) => (files[i]?.type.startsWith('image/') ? [[path, files[i]] as const] : [])));
      const route = routeMarkOf(routeMark.current, files.map((f) => f.type));
      if (route) mark('route', route);
      if (files.some((f) => f.type === 'application/pdf')) setBusy('unlocking');
      const read = () => readKept(id, sent, pages + files.length, paths);
      const r = await read();
      if (!r) return couldNotCheck(() => read().then((again) => (again ? afterRead(again, sent) : undefined)), files.length);
      afterRead(r, sent);
   };
   const whereFor = (id: string) =>
      context === 'registration' && token ? { context, token } : { context: 'loan_request' as const, statementId: id };
   const oneMoreUp = () => setUp((u) => (u ? { ...u, done: u.done + 1 } : u));
   /** The read, kept on this phone until it is over. Over while they were away = kept, so coming back finds the answer. */
   const readKept = async (id: string, sent: string[], total: number, counted: string[], running?: RunningRead) => {
      const tryId = running?.tryId ?? crypto.randomUUID();
      if (!running) keepRunningRead({ statementId: id, paths: sent, tryId, startedAt: waitFrom.current, pages: total, counted });
      const r = await readStatement(id, sent, { tryId, resume: Boolean(running) });
      if (onScreen.current) forgetRunningRead();
      return r;
   };
   /** They reloaded or left while it was being read: the wait goes on, and the running read's answer is picked up. */
   const resumed = useRef(false);
   const resumeRead = (run: RunningRead) => {
      if (resumed.current) return;
      resumed.current = true;
      const { statementId: id, paths: sent } = run;
      setBusy('checking', run.startedAt);
      setPages(run.pages);
      setPaths(run.counted);
      go('upload');
      void readKept(id, sent, run.pages, run.counted, run).then((r) => {
         if (r) return afterRead(r, sent);
         couldNotCheck(
            () => readKept(id, sent, run.pages, run.counted).then((again) => (again ? afterRead(again, sent) : undefined)),
            sent.length
         );
      });
   };
   /**
    * The read failed (an error or a timeout, not a bad file): say so kindly and keep the read to try again.
    * `again` resolves after a successful retry has moved on; a retry that fails again leaves us here.
    * `pagesOff`: pages counted for files that were not checked come off until they are.
    */
   const couldNotCheck = (again: () => Promise<unknown>, pagesOff = 0) => {
      setBusy(null);
      waitEnded(false);
      if (pagesOff) setPages((n) => Math.max(0, n - pagesOff));
      setFailedRetries(0);
      retryRead.current = async () => {
         if (locked.current) return;
         setBusy('checking');
         if (pagesOff) setPages((n) => n + pagesOff);
         const before = viewRef.current;
         await again();
         setBusy(null);
         // Still on this card: that retry failed too.
         if (viewRef.current === before && before === 'nocheck') {
            waitEnded(false);
            if (pagesOff) setPages((n) => Math.max(0, n - pagesOff));
            setFailedRetries((n) => n + 1);
         }
      };
      go('nocheck');
   };
   /**
    * After the retries: go on, the statement marked for a person (the team card says "could not check"). Proof required:
    * never on without proof, and never a third ask for the same files: they go in as their proof, read in the background.
    */
   const goOnUnchecked = () => {
      if (locked.current) return;
      setBusy('sending');
      const files = strict ? pickedFiles.current : [];
      if (files.length) setUp({ done: 0, total: files.length });
      void ensureSid().then(async (id) => {
         await markStatement(id, 'problem', 'read_failed');
         if (!strict) {
            await closeWithout(id);
            return setBusy(null);
         }
         const sent = files.length ? await uploadIncomeDocuments(files, { onFileDone: oneMoreUp }) : null;
         setBusy(null);
         go(sent?.ok ? 'reading' : 'browser');
      });
   };
   const afterRead = (r: ReadReply, sent: string[]) => {
      setBusy(null);
      setCov(r.coverage);
      seen.current = r.seen ?? null;
      if (r.intake_read) intakeRead.current = r.intake_read;
      const counted = r.files.filter((f) => f.problem === null || f.problem === 'other_name' || f.problem === 'old').map((f) => f.path);
      setPaths((p) => [...new Set([...p, ...counted])]);
      const bad = r.files.filter(
         (f) => f.problem === 'wrong_doc' || f.problem === 'unreadable' || f.problem === 'upload_failed' || f.problem === 'locked'
      ).length;
      if (bad) setPages((n) => Math.max(0, n - bad));
      const read = viewAfterRead(r);
      setCut(read === 'blur' && r.cut === true);
      const next = read === 'name' && saidMine.current ? 'upload' : read;
      waitEnded(next === 'upload' && counted.length > 0);
      if (strict && next === 'wrong') {
         // The same card again: her firmer words, their picture and what it was, the meter down.
         setDocKind(r.doc_kind ?? null);
         const wrongOne = lastImages.current.get(r.files.find((f) => f.problem === 'wrong_doc')?.path ?? '');
         setThumb((prev) => {
            if (prev && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev);
            return wrongOne && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(wrongOne) : null;
         });
         miss('wrong');
         return go(pickFrom.current);
      }
      if (strict && next === 'upload' && counted.length) {
         setMissOn(false);
         if (r.coverage.days > 0) setMeterEvent('proof');
      }
      if (next === 'lock') {
         setLockPath(r.locked_path ?? sent[0]);
         setTries(0);
         setLockByPassword(false);
      }
      if (next === 'wrong') setDocWord(r.doc_word ?? 'photo');
      go(next);
      if (next === 'upload') setCovLines(coverageLines(r.coverage, lang, { old: r.problem === 'old' }));
   };
   const tryPassword = async (pw: string) => {
      const id = sidRef.current;
      if (!id || !lockPath || locked.current) return;
      setBusy('unlocking');
      const r = await readStatement(id, [lockPath], { password: pw });
      setBusy(null);
      // Could not check is not a wrong password: no try is used up.
      if (!r) {
         const path = lockPath;
         return couldNotCheck(() =>
            readStatement(id, [path], { password: pw }).then((again) => {
               if (!again) return;
               if (again.problem !== 'locked') {
                  setPages((n) => n + 1);
                  return afterRead(again, [path]);
               }
               // Opened by nothing: a wrong password after all, counted like any other try (3 → the other ways).
               const n = tries + 1;
               setTries(n);
               if (n >= 3) mark('problem', 'password_failed');
               go(viewAfterWrongPassword(n));
            })
         );
      }
      if (r.problem !== 'locked') {
         setPages((n) => n + 1);
         return afterRead(r, [lockPath]);
      }
      waitEnded(false);
      const n = tries + 1;
      setTries(n);
      if (n >= 3) mark('problem', 'password_failed');
      go(viewAfterWrongPassword(n));
   };
   const addAlternative = async (files: File[]) => {
      setBusy('sending');
      setUp({ done: 0, total: files.length });
      const id = await ensureSid();
      const sent = id ? await uploadStatementFiles(whereFor(id), files, oneMoreUp) : null;
      const ok = id && sent ? await readStatement(id, sent, { attach: true }) : null;
      // Uploaded but not checked: the same files again, not "your pictures did not open".
      if (id && sent && !ok) {
         return couldNotCheck(async () => {
            const again = await readStatement(id, sent, { attach: true });
            const sub = again ? await submitStatement(id) : null;
            if (!sub) return;
            setResult(sub);
            setReply(L('ad_got'));
            go('altdrop');
            window.setTimeout(() => (setReply(null), go('person')), 1400);
         });
      }
      const sub = ok && id ? await submitStatement(id) : null;
      setBusy(null);
      if (!sub) {
         mark('problem', 'upload_failed');
         return go('block');
      }
      setResult(sub);
      setReply(L('ad_got'));
      window.setTimeout(() => (setReply(null), go('person')), 1400);
   };
   const closeWithout = async (id: string | null) => {
      await markStatement(id, 'no_statement');
      setResult({ status: 'no_statement', income_in_php: null, days_covered: null, bet_total_php: null, bet_name: null });
      go('person');
   };
   const noStatement = () => void ensureSid().then(closeWithout);
   /** Proof required: "I'll send a payslip instead": the statement closes and the income proof card comes next. */
   const payslipInstead = () =>
      void ensureSid().then(async (id) => {
         await markStatement(id, 'no_statement');
         finish(result$('no_statement'));
      });
   const proofCame = () => {
      waitEnded(true);
      setProofIn(true);
      setMeterEvent('proof');
      setCk(null);
      after(L('ck_got'), () => finish(result$('proof_in')));
   };
   /** Proof required: "I sent it" / "Check again": on only when readable proof is in (the submit gate's own rule). */
   const checkProof = async () => {
      if (locked.current) return;
      setBusy('checking');
      const status = await fetchProofStatus(token);
      setBusy(null);
      const a = afterProofCheck(status);
      if (a.go) return proofCame();
      setCk(a.line === 'ck_bad' ? 'ck_bad' : 'ck_none');
      if (viewRef.current !== 'browser' && viewRef.current !== 'reading') go('browser');
   };
   // Their send page is open somewhere else, or their files are being read: this card goes on by itself.
   const sendPage = useSendInBrowser('statement', { enabled: view === 'browser' });
   const waits = !reply && (view === 'reading' || (view === 'browser' && sendPage.opened));
   useEffect(() => {
      if (!waits) return undefined;
      const since = Date.now();
      let alive = true;
      let reading = view === 'reading';
      const look = async () => {
         if (document.visibilityState === 'hidden') return;
         if (!strict) {
            // A loan request: the send page's file is in, so the request goes on (a person reads the statement part).
            const doc = await fetchIncomeDocStatus();
            if (alive && doc && Date.parse(doc.sent_at) > since - 60_000) noStatement();
            return;
         }
         const status = await fetchProofStatus(token);
         if (!alive) return;
         if (status === 'readable') return proofCame();
         if (status === 'checking') {
            reading = true;
            setCk(null);
            if (viewRef.current === 'browser') go('reading');
            // An older file that was no proof says nothing about the one on its way.
         } else if (status === 'unreadable' && reading) setCk('ck_bad');
      };
      const timer = window.setInterval(() => void look(), 6000);
      const onShow = () => void look();
      document.addEventListener('visibilitychange', onShow);
      return () => {
         alive = false;
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', onShow);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- by view
   }, [waits, view]);
   const send = async (markFirst?: () => Promise<unknown>) => {
      const id = sidRef.current;
      if (!id || locked.current) return;
      // Little money in this account, or another currency: ask once for the one they use most, before anything is sent.
      if (askSecondAccount(seen.current, quietAsked.current)) {
         quietAsked.current = true;
         setForeign(seen.current?.foreign === true);
         return go('quiet');
      }
      setBusy('sending');
      await markFirst?.();
      if (thatIsAll.current) await markStatement(id, 'that_is_all');
      const r = await submitStatement(id);
      setBusy(null);
      if (!r) return setNote(L('p_block'));
      setResult(r);
      setReadStep(0);
      go('read');
   };
   // The reading card: three rows tick off, then one sentence about what came in.
   useEffect(() => {
      if (view !== 'read') return undefined;
      if (readStep < 3) {
         const t = window.setTimeout(() => setReadStep((n) => n + 1), READ_STEP_MS);
         return () => window.clearTimeout(t);
      }
      const t = window.setTimeout(() => go(result?.income_in_php ? 'saw' : 'users'), REACT_MS);
      return () => window.clearTimeout(t);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- by step
   }, [view, readStep]);

   const after = (text: string, then: () => void) => {
      setReply(text);
      window.setTimeout(() => (setReply(null), then()), 900 + REACT_MS);
   };
   const result$ = (status: StatementResult['status']): StatementResult => ({
      status,
      statementId: sidRef.current,
      paths,
      intakeRead: intakeRead.current
   });

   const pick = useFilePick(
      (f) => void onFiles(f),
      () => (mark('problem', 'picker_blocked'), go('block'))
   );   /** The button that opens their photos and files. */
   const pickMain = (label: string, mark?: () => void) => (
      <Main
         picks
         busy={pick.opening}
         disabled={pick.opening}
         onClick={() => {
            mark?.();
            pick.open();
         }}
      >
         {pick.opening ? L('h_opening') : label}
      </Main>
   );

   const prov = providerOf(app);
   const name = prov.name ?? '';
   /** The quiet swap on the steps: "My app can't make a file" → screenshots; back: "Get the {app} file instead". */
   const switchLink = (show: HowToShow) =>
      show.switchTo === 'shots' ? (
         <LinkBtn onClick={() => setWantShots(true)}>{L('h_nofile')}</LinkBtn>
      ) : show.switchTo === 'file' ? (
         <LinkBtn onClick={() => setWantShots(false)}>{L('ns_file', { app: name })}</LinkBtn>
      ) : null;

   // ── what the scene shows ──
   let scene: StepScene;
   let card: ReactElement;
   // Being sent or read: what is happening, how long it has been, and a game (never the step's own quick saves).
   const wait = <ReadingWait light lang={lang} progress={up} since={waitSince} stage={up ? 'sending' : 'reading'} />;
   const kick30 = L(context === 'loan_request' ? 'k_loan' : 'k_30');
   const oops = (lines: TurnLine[], hip = 'h-think'): StepScene => ({ bg: 'earn', hip, view: 'talk', kick: L('k_oops'), lines });
   switch (view) {
      case 'ask':
      case 'loan': {
         const stale = context === 'loan_request';
         // Never sent one: say which paper, their own app when we know it.
         const never = name && !prov.generic ? L('l_first_app', { app: name }) : L('l_first');
         const lines: TurnLine[] = nudge
            ? [{ text: L('a_nudge') }]
            : stale
              ? [{ text: L('l_q') }, { text: state.last_at ? L('l_stale', { date: longDayWord(state.last_at) }) : never }]
              : [{ text: L('a_why') }, { text: L('a_q') }];
         scene = { bg: 'earn', hip: stale ? 'h-calendar' : 'h-phone', view: 'talk', kick: kick30, lines };
         card = (
            <Card
               actions={
                  <>
                     {/* File first (2026-12-21): the gold opens their app's file steps; adding straight away is the link. */}
                     <Main onClick={() => openHowTo(nudge ? 'idle_60s' : null)}>{L('a_show')}</Main>
                     {pick.el}
                  </>
               }
               links={
                  <div className="lnkrow">
                     <LinkBtn onClick={pick.open}>{L('a_have')}</LinkBtn>
                     <LinkBtn onClick={() => go('cant')}>{L('cant_link')}</LinkBtn>
                  </div>
               }
            >
               {stale && app && state.last_at ? (
                  <div className="same rise">
                     <i>{HOWTO[app].mark}</i>
                     <span>{L('l_same', { app: name })}</span>
                     <button className="chg" onClick={() => (setMore(false), go('which'))} type="button">
                        {L('l_change')}
                     </button>
                  </div>
               ) : null}
               {/* After a wrong photo the picture alone; after "I don't have one" the words alone ("it still helps us"). */}
               {strict && missOn && missKind === 'skip' ? null : <ListNotReceipt lang={lang} />}
               {strict && missOn && missKind === 'wrong' ? null : (
                  <Notes items={stale ? [L('l_fresh'), L('a_n4')] : [L('a_n1'), L('a_n2'), L('a_n4')]} />
               )}
            </Card>
         );
         break;
      }
      case 'which': {
         scene = { bg: 'earn', hip: 'h-apps', view: 'talk', kick: kick30, lines: [{ text: L(more ? 'w_more' : second ? (foreign ? 'q_fx_which' : 'q_which') : 'w_q') }] };
         const ids = more ? [...MORE_LIST] : FIRST_LIST;
         card = (
            <WhichCard
               app={second ? null : app}
               ids={ids}
               lang={lang}
               more={more}
               onPick={(id) => (id === 'other' && !more ? setMore(true) : (setApp(id), mark(second ? 'second_account' : 'source_app', id), setWantShots(false), go('howto')))}
            />
         );
         break;
      }
      case 'howto': {
         const show = howToShow(prov.routes, wantShots);
         const r = show.route;
         scene = {
            bg: 'earn',
            hip: 'h-bulb',
            view: 'talk',
            kick: kick30,
            lines: [{ text: name && !prov.generic ? L('h_line', { app: name }) : L('h_line_gen') }]
         };
         card = (
            <Card
               actions={
                  <>
                     {pickMain(L(show.shots ? 'h_add' : 'h_add_file'), () => (routeMark.current = show.shots ? 'screenshots' : 'file'))}
                     {pick.el}
                  </>
               }
               links={
                  // On the file steps "My app can't make a file" comes first: on a 360 x 640 phone in Taglish the second
                  // link sits under the button until they scroll (the password link was hidden there before too).
                  show.shots ? (
                     <div className="lnkrow">
                        <LinkBtn onClick={() => (mark('problem', 'no_screenshot'), go('noshot'))}>{L('h_noshot')}</LinkBtn>
                        {switchLink(show)}
                     </div>
                  ) : (
                     <div className="lnkrow">
                        {switchLink(show)}
                        <LinkBtn onClick={() => go('pw')}>{L('h_pw')}</LinkBtn>
                     </div>
                  )
               }
            >
               <Steps label={L('example')} lang={lang} steps={r.steps} />
               {/* Screenshots let them choose what we see: say plainly what they must show. */}
               {show.shots ? <Notes items={[L('sh_need1'), L('sh_need2'), L('orig')]} /> : null}
               {state.test && r.confidence !== 'phone' ? <div className="phold rise">{L('h_unver')}</div> : null}
               {r.note ? <p className="cap rise">{r.note[lang]}</p> : null}
               {ownVideo ? (
                  playing ? (
                     // Her own recording: muted, plays inline only after a tap, never autoplays.
                     <video className="howvid rise" controls muted playsInline src={ownVideoUrl(app ?? 'other')} />
                  ) : (
                     <div className="hrow rise">
                        <button className="mini" onClick={() => setPlaying(true)} type="button">
                           <i className="pl" />
                           <span>{L('h_own')}</span>
                        </button>
                     </div>
                  )
               ) : null}
            </Card>
         );
         break;
      }
      case 'pw': {
         const pn = prov.routes.find((x) => x.password_note)?.password_note;
         scene = { bg: 'earn', hip: 'h-bulb', view: 'talk', kick: kick30, lines: [{ text: L('pw_line') }] };
         card = (
            <Card
               actions={
                  <>
                     {pickMain(L('h_add'), () => (routeMark.current = 'file'))}
                     {pick.el}
                  </>
               }
            >
               <div className="note rise">
                  <i aria-hidden="true">🔑</i>
                  <span>{(name ? `${L('pw_hint_lab', { app: name })}: ` : '') + (pn ? pn[lang] : L('pw_hint_gen'))}</span>
               </div>
               <p className="cap rise">{L('pw_cap')}</p>
            </Card>
         );
         break;
      }
      case 'upload': {
         const waiting = busy === 'checking' || busy === 'unlocking';
         const lines: TurnLine[] = waiting
            ? [{ text: L('u_wait') }]
            : busy
              ? [{ text: L('u_checking') }]
              : (covLines ??
                (pages
                   ? coverageLines(cov ?? { days: 0, complete: false, all: false, seen: [], need: [] }, lang)
                   : [{ text: L('u_q') }]));
         scene = { bg: 'earn', hip: waiting ? 'h-read' : 'h-phone', view: 'talk', kick: kick30, lines };
         const b = uploadButtons(pages, cov);
         card = (
            <Card
               actions={
                  busy ? null : (
                     <>
                        {b.main === 'send' ? (
                           <Main onClick={() => void send()}>{pages === 1 ? L('u_send1') : L('u_send', { n: pages })}</Main>
                        ) : (
                           pickMain(b.main === 'add' ? L('h_add') : L('u_more'))
                        )}
                        {b.another ? (
                           <button className="go dash rise" onClick={pick.open} type="button">
                              {L('u_another')}
                           </button>
                        ) : null}
                        {pick.el}
                     </>
                  )
               }
               links={
                  busy ? null : b.thatIsAll ? (
                     <LinkBtn onClick={() => ((thatIsAll.current = true), void send())}>{L('u_all')}</LinkBtn>
                  ) : !pages ? (
                     <LinkBtn onClick={() => openHowTo('asked')}>{L('a_how')}</LinkBtn>
                  ) : null
               }
               note={note}
               showWhileTalking
            >
               {waiting ? wait : null}
               <Stack busy={Boolean(busy)} cov={cov} lang={lang} pages={pages} />
            </Card>
         );
         break;
      }
      case 'read': {
         const lines = [L('read_1', { doc: L('doc_history') }), L('read_2'), L('read_3')];
         scene = {
            bg: 'home',
            hip: 'h-read',
            view: 'desk',
            desk: true,
            kick: L('k_read'),
            lines: [{ text: readStep >= 3 ? L('read_done') : lines[readStep] }],
            prop: <ReadingProp />
         };
         card = <ReadingCard lang={lang} step={Math.min(readStep, 3)} />;
         break;
      }
      case 'saw': {
         scene = {
            bg: 'home',
            hip: 'h-income',
            view: 'talk',
            lines: [{ text: reply ?? L('saw', { in: pesoWords(result?.income_in_php) }) }]
         };
         card = (
            <Card
               actions={
                  reply ? null : (
                     <Main
                        onClick={() =>
                           after(L('saw_fb'), () =>
                              go(context === 'loan_request' && needsFollowUp(result?.bet_total_php) ? 'follow' : 'users')
                           )
                        }
                     >
                        {L('next')}
                     </Main>
                  )
               }
            />
         );
         break;
      }
      case 'follow': {
         // The interviewer's own betting follow-up (betting_seen), asked once, after Send. Its answer ids are kept. Since
         // 2026-12-27 it names no site and offers no "that wasn't me" to tap: whoever has more to say can tell us in the chat.
         scene = {
            bg: 'bay',
            hip: 'h-phone',
            view: 'talk',
            lines: [{ text: reply ?? L('bt_q', { bet: pesoWords(result?.bet_total_php) }) }]
         };
         card = reply ? (
            <Body />
         ) : (
            <AskCard
               allowType={false}
               lang={lang}
               onNext={(a) => {
                  if ('id' in a) void markStatement(sidRef.current, 'followup', a.id);
                  after(L('bt_fb'), () => go('users'));
               }}
               options={[
                  { id: 'bet_yes', label: CARD_STRINGS.btA[lang] },
                  { id: 'bet_less', label: CARD_STRINGS.btB[lang] },
                  { id: 'bet_more', label: L('bt_c') }
               ]}
               said={false}
            />
         );
         break;
      }
      case 'users': {
         // Who uses this account? Asked of everybody, right after they sent it and before anybody has looked at it (George,
         // 2026-12-27). It is for the team: nothing is decided by it.
         scene = { bg: 'home', hip: 'h-phone', view: 'talk', lines: [{ text: reply ?? L('us_q') }] };
         card = reply ? (
            <Body />
         ) : (
            <AskCard
               allowType={false}
               lang={lang}
               onNext={(a) => {
                  if ('id' in a) void markStatement(sidRef.current, 'used_by', a.id);
                  after(L('bt_fb'), () => go('done'));
               }}
               options={[
                  { id: 'me', label: L('us_me') },
                  { id: 'me_and_other', label: L('us_both') },
                  { id: 'not_mine', label: L('us_other') }
               ]}
               said={false}
            />
         );
         break;
      }
      case 'quiet': {
         // Before Send: this account shows little. It still counts; we ask once for the one they use most. One in another
         // currency (Wise) can be full of money: then for the one they spend from.
         scene = {
            bg: 'earn',
            hip: 'h-thanks',
            view: 'talk',
            kick: L('k_quiet'),
            lines: foreign ? [{ text: L('q_fx') }, { text: L('q_fx_ask') }] : [{ text: name && !second ? L('q_thanks_app', { app: name }) : L('q_thanks') }, { text: L('q_ask') }]
         };
         card = (
            <Card
               actions={busy ? null : <Main onClick={() => (setSecond(true), setMore(false), go('which'))}>{L('q_add')}</Main>}
               links={
                  busy ? null : (
                     <LinkBtn onClick={() => void send(() => markStatement(sidRef.current, 'second_account', 'none'))}>
                        {L('q_only')}
                     </LinkBtn>
                  )
               }
               note={note}
            >
               <Notes items={foreign ? [L('q_fx_n1'), L('q_fx_n2')] : [L('q_n1'), L('q_n2')]} />
            </Card>
         );
         break;
      }
      case 'done': {
         const kind = doneKind(result?.status);
         scene = {
            bg: 'home',
            hip: kind === 'all' ? 'h-clap' : 'h-thanks',
            view: 'talk',
            lines: [{ text: L(kind === 'all' ? 'd_all' : 'd_part') }]
         };
         card = (
            <Card
               actions={
                  <Main onClick={() => finish(result$((result?.status as StatementResult['status']) ?? 'partial'))}>
                     {context === 'loan_request' ? L('l_done_btn') : L('cont')}
                  </Main>
               }
            />
         );
         break;
      }
      case 'cant': {
         scene = { bg: 'earn', hip: 'h-calm', view: 'talk', kick: kick30, lines: [{ text: L('ct_line') }] };
         card = (
            <AskCard
               allowType={false}
               lang={lang}
               onNext={(a) =>
                  'id' in a && a.id === 'shot'
                     ? (mark('problem', 'no_screenshot'), go('noshot'))
                     : strict
                       ? (miss('skip'), go(app ? 'howto' : 'ask'))
                       : go('alt')
               }
               options={[
                  { id: 'shot', label: L('ct_1') },
                  { id: 'none', label: L('ct_2') }
               ]}
               said={false}
            />
         );
         break;
      }
      case 'noshot':
      case 'blank': {
         const fileRoute = fileRouteOf(app);
         const blank = view === 'blank';
         scene = blank
            ? oops([{ text: L('p_blank') }], 'h-calm')
            : { bg: 'earn', hip: 'h-calm', view: 'talk', kick: L('k_oops'), lines: [{ text: L('ns_line') }, { text: L('ns_q') }] };
         card = blank ? (
            <Card
               actions={<Main onClick={() => go('noshot')}>{L('p_blank_btn')}</Main>}
               links={<LinkBtn onClick={pick.open}>{L('p_block_again')}</LinkBtn>}
            >
               {pick.el}
            </Card>
         ) : (
            <OptionsCard
               lang={lang}
               // Proof required: no "I can't do any of these"; the send page instead of other (never read) proof.
               none={strict ? undefined : { label: L('ns_none'), onClick: noStatement }}
               onPick={(id) => {
                  if (id === 'file' && fileRoute) {
                     setWantShots(false);
                     return go('howto');
                  }
                  if (id === 'photo') return go('photo');
                  if (id === 'web') return go('web');
                  if (id === 'send') return go('browser');
                  return go('alt');
               }}
               options={noShotOptionIds(strict, Boolean(fileRoute && name)).map((id) =>
                  id === 'file'
                     ? { id, label: L('ns_file', { app: name }), sub: L('ns_file_s') }
                     : id === 'photo'
                       ? { id, label: L('ns_photo'), sub: L('ns_photo_s') }
                       : id === 'web'
                         ? { id, label: L('ns_web') }
                         : id === 'send'
                           ? { id, label: L('x_send') }
                           : { id, label: L('ns_other') }
               )}
            />
         );
         break;
      }
      case 'photo':
      case 'web': {
         const photo = view === 'photo';
         scene = { bg: 'earn', hip: 'h-bulb', view: 'talk', kick: kick30, lines: [{ text: L(photo ? 'ph_line' : 'wb_line') }] };
         card = (
            <Card
               actions={
                  <>
                     {pickMain(L(photo ? 'ad_btn' : 'wb_btn'), () => (routeMark.current = photo ? 'photo' : 'website'))}
                     {pick.el}
                  </>
               }
            >
               <Notes items={photo ? [L('ph_1'), L('ph_2'), L('ph_3'), L('orig')] : [L('wb_1'), L('wb_2'), L('wb_3')]} />
            </Card>
         );
         break;
      }
      case 'alt': {
         scene = { bg: 'earn', hip: 'h-list', view: 'talk', kick: kick30, lines: [{ text: L('alt_line') }] };
         card = (
            <OptionsCard
               lang={lang}
               none={{ label: L('alt_none'), onClick: noStatement }}
               onPick={(id) => (mark('alternative', id), go('altdrop'))}
               options={[
                  { id: 'passbook', label: L('alt_1'), sub: L('alt_1s') },
                  { id: 'remittance', label: L('alt_2'), sub: L('alt_2s') },
                  { id: 'atm_receipts', label: L('alt_4'), sub: L('alt_4s') },
                  { id: 'employer_chat_deposits', label: L('alt_3'), sub: L('alt_3s') }
               ]}
            />
         );
         break;
      }
      case 'altdrop': {
         scene = { bg: 'home', hip: 'app-hello', view: 'desk', desk: true, kick: kick30, lines: [{ text: reply ?? L('ad_line') }] };
         card = reply ? (
            <Body />
         ) : busy ? (
            // Kept for a person, never read here: only the sending is waited for, so no game.
            <Card showWhileTalking>
               <ReadingWait light game={false} lang={lang} progress={up} since={waitSince} stage="sending" />
            </Card>
         ) : (
            <DropCard
               btn={L('ad_btn')}
               lang={lang}
               notes={[L('ad_n1'), L('ad_n2')]}
               onFiles={(f) => void onFiles(f)}
               said={false}
            />
         );
         break;
      }
      case 'person': {
         scene = { bg: 'dusk', hip: 'h-person-checks', view: 'talk', lines: [{ text: L('d_person') }] };
         card = (
            <Card
               actions={
                  <Main onClick={() => finish(result$(result?.status === 'alternative' ? 'alternative' : 'no_statement'))}>
                     {context === 'loan_request' ? L('l_done_btn') : L('cont')}
                  </Main>
               }
            >
               <Notes items={[L('d_note')]} />
            </Card>
         );
         break;
      }
      case 'lock':
      case 'lock3': {
         if (view === 'lock3') {
            scene = oops([{ text: L('p_lock3') }], 'h-calm');
            card = (
               <OptionsCard
                  lang={lang}
                  onPick={(id) =>
                     id === 'photo'
                        ? go('photo')
                        : ((routeMark.current = id === 'copy' ? 'file' : 'screenshots'), go('upload'), pick.open())
                  }
                  options={[
                     { id: 'copy', label: L('l3_1'), sub: L('l3_1s') },
                     { id: 'shots', label: L('l3_2') },
                     { id: 'photo', label: L('l3_3') }
                  ]}
                  extra={pick.el}
               />
            );
         } else if (busy) {
            scene = { bg: 'earn', hip: 'h-read', view: 'talk', kick: kick30, lines: [{ text: L('u_unlock') }] };
            card = <Card showWhileTalking>{wait}</Card>;
         } else {
            const pn = prov.routes.find((x) => x.password_note)?.password_note;
            // A GCash file: only the number is missing (the server makes the rest from their name).
            const byNumber = !lockByPassword && prov.routes.some((x) => x.password_rule === 'gcash_surname_last4');
            scene = oops([{ text: L(tries ? 'p_lock_again' : byNumber ? 'p_lock_num' : 'p_lock') }]);
            card = (
               <LockCard
                  byNumber={byNumber}
                  extra={pick.el}
                  hint={byNumber ? L('p_lock_why') : (name ? `${L('pw_hint_lab', { app: name })}: ` : '') + (pn ? pn[lang] : L('pw_hint_gen'))}
                  key={`${tries}-${byNumber}`}
                  lang={lang}
                  onPassword={byNumber && tries ? () => setLockByPassword(true) : undefined}
                  onSend={(pw) => void tryPassword(pw)}
                  onShots={() => ((routeMark.current = 'screenshots'), go('upload'), pick.open())}
               />
            );
         }
         break;
      }
      case 'wrong': {
         // The design's sentence names a payslip; the read's own word goes in its place ("an ID" in English).
         scene = oops([
            {
               text: L('p_wrong')
                  .replace(/\*\*payslip\*\*/, `**${docWord}**`)
                  .replace(/\ba \*\*ID\*\*/, 'an **ID**')
            }
         ]);
         card = (
            <Card
               actions={<Main onClick={() => openHowTo('wrong_doc')}>{L('a_show')}</Main>}
               links={<LinkBtn onClick={pick.open}>{L('p_wrong_link')}</LinkBtn>}
            >
               <ListNotReceipt lang={lang} />
               {pick.el}
            </Card>
         );
         break;
      }
      case 'blur': {
         scene = oops([{ text: L(cut ? 'p_cut' : 'p_blur') }]);
         // "A screenshot, not a photo of a screen" is left out after they chose the photo-of-a-screen route.
         // Cut off: the photo was clear, the amounts were missing (George 2026-12-21: a screenshot of the GCash PDF, the
         // phone too narrow for the Debit / Credit / Balance columns). The app's own PDF is read as text, every column,
         // so when the app makes one that is the first ask (its how-to); the whole page is the second.
         const cutPdf = cut && name ? fileRouteOf(app) : null;
         card = (
            <Card
               actions={
                  cutPdf ? (
                     <Main onClick={() => (setWantShots(false), go('howto'))}>{L('p_cut_pdf', { app: name })}</Main>
                  ) : (
                     pickMain(L('p_blur_btn'))
                  )
               }
               links={cutPdf ? <LinkBtn onClick={pick.open}>{L('p_cut_shot')}</LinkBtn> : undefined}
            >
               <Notes
                  items={
                     cutPdf
                        ? [L('p_cut_n0'), L('p_cut_n2')]
                        : cut
                          ? [L('p_cut_n1'), L('p_cut_n2')]
                          : routeMark.current === 'photo'
                            ? [L('p_blur_n2')]
                            : [L('p_blur_n1'), L('p_blur_n2')]
                  }
               />
               {pick.el}
            </Card>
         );
         break;
      }
      case 'nocheck': {
         // Could not check (server or network), never "your file is bad". The same files again; after two
         // failed retries they go on and a person looks (marked read_failed → the team card's "could not check").
         const b = noCheckButtons(failedRetries);
         scene = busy
            ? { bg: 'earn', hip: 'h-read', view: 'talk', kick: kick30, lines: [{ text: L('u_wait') }] }
            : oops([{ text: L(b.main === 'continue' ? 'p_nocheck2' : 'p_nocheck') }], 'h-calm');
         card = (
            <Card
               actions={
                  busy ? null : b.main === 'continue' ? (
                     <Main onClick={goOnUnchecked}>{L('cont')}</Main>
                  ) : (
                     <Main onClick={() => void retryRead.current?.()}>{L('p_block_again')}</Main>
                  )
               }
               links={busy || !b.retryLink ? null : <LinkBtn onClick={() => void retryRead.current?.()}>{L('p_block_again')}</LinkBtn>}
               showWhileTalking={Boolean(busy)}
            >
               {busy ? wait : null}
            </Card>
         );
         break;
      }
      case 'name': {
         scene = oops([{ text: L('p_name') }], 'h-note');
         card = (
            <Card
               actions={pickMain(L('p_name_btn'))}
               links={<LinkBtn onClick={() => ((saidMine.current = true), mark('holder_mine'), go('upload'))}>{L('p_name_link')}</LinkBtn>}
            >
               {pick.el}
            </Card>
         );
         break;
      }
      case 'block': {
         scene = oops([{ text: L('p_block') }], 'h-calm');
         card = (
            <Card
               actions={
                  <>
                     {pickMain(L('p_block_again'))}
                     <button className="go quiet rise" onClick={() => go('browser')} type="button">
                        {sendPage.browser ? L('b_open', { b: sendPage.browser }) : L('x_send')}
                     </button>
                     {pick.el}
                  </>
               }
            />
         );
         break;
      }
      case 'later': {
         // Proof required: "I'll come back later". Everything is saved; the pre-screening stays open until proof is in.
         scene = { bg: 'dusk', hip: 'h-thanks', view: 'talk', lines: [{ text: busy ? L('ck_wait') : L('lt_line') }] };
         card = (
            <Card actions={busy ? null : <Main onClick={() => void checkProof()}>{L('ck_again')}</Main>} showWhileTalking={Boolean(busy)}>
               <Notes items={[L('lt_note')]} />
            </Card>
         );
         break;
      }
      case 'reading': {
         // Their files are in and being read (our own read failed here, or they came through the send page).
         scene = {
            bg: 'home',
            hip: ck === 'ck_bad' ? 'h-sad' : 'h-read',
            view: 'talk',
            lines: [{ text: L(ck === 'ck_bad' ? 'ck_bad' : 'rd_line') }]
         };
         card = (
            <Card
               actions={
                  ck === 'ck_bad' ? (
                     <Main onClick={() => (setCk(null), go(pickFrom.current))}>{L('h_add')}</Main>
                  ) : (
                     <Main onClick={() => go('later')}>{L('ck_later')}</Main>
                  )
               }
            >
               {ck === 'ck_bad' ? null : <ReadingWait light lang={lang} note={L('rd_note')} />}
            </Card>
         );
         break;
      }
      case 'browser':
      default: {
         const inApp = sendPage.browser;
         scene = {
            bg: 'earn',
            hip: ck === 'ck_bad' ? 'h-sad' : ck ? 'h-think' : 'h-phone',
            view: 'talk',
            lines: [
               {
                  text: busy
                     ? L('ck_wait')
                     : ck
                       ? L(ck)
                       : sendPage.opened
                         ? L('b_wait')
                         : inApp
                           ? L('b_line', { b: inApp })
                           : L('b_line_here')
               }
            ]
         };
         card = (
            <Card
               actions={
                  busy ? null : (
                     <Main disabled={!sendPage.ready} onClick={sendPage.open}>
                        {inApp ? L('b_open', { b: inApp }) : L('b_here')}
                     </Main>
                  )
               }
               links={
                  busy ? null : sendPage.opened || ck ? (
                     <>
                        <LinkBtn onClick={() => (strict ? void checkProof() : noStatement())}>{L(ck ? 'ck_again' : 'b_sent')}</LinkBtn>
                        {strict ? <LinkBtn onClick={() => go('later')}>{L('ck_later')}</LinkBtn> : null}
                     </>
                  ) : inApp ? null : (
                     <LinkBtn onClick={sendPage.copy}>{L(sendPage.copied ? 'b_copied' : 'b_copy')}</LinkBtn>
                  )
               }
               showWhileTalking={Boolean(busy)}
            >
               {ck ? null : <Notes items={[L('b_n1'), L('b_n2')]} />}
               {sendPage.guide}
            </Card>
         );
         break;
      }
   }
   // Proof required: after a miss the same card changes in place (pose, firmer words, their picture, the meter).
   if (strict && missOn && IN_PLACE.has(view) && !busy && isValidElement<CardProps>(card)) {
      const esc = escalationOf(misses, missKind);
      const appName = name || 'GCash';
      scene = { ...scene, hip: esc.pose, kick: L('k_oops'), lines: [{ text: L(esc.line, { app: appName }) }] };
      // On the steps themselves "Show me where" would go nowhere: the file / screenshots swap stands there instead.
      const where =
         view !== 'howto' ? <LinkBtn onClick={() => openHowTo('asked')}>{L('x_where', { app: appName })}</LinkBtn> : switchLink(howToShow(prov.routes, wantShots));
      const other = <LinkBtn onClick={() => go('browser')}>{L('x_send')}</LinkBtn>;
      const cant = <LinkBtn onClick={() => go('cant')}>{L('cant_link')}</LinkBtn>;
      // The second wrong photo: they do not know where the list is, so the button shows them (12-16: 12 tries, the
      // steps never opened). On the steps themselves it stays "Add".
      const lost = missKind === 'wrong' && esc.level > 1 && view !== 'howto';
      card = cloneElement(card, {
         actions: (
            <>
               {lost ? (
                  <Main onClick={() => openHowTo('wrong_doc')}>{L('a_show')}</Main>
               ) : (
                  pickMain(esc.level === 3 ? L('x_add') : view === 'howto' && !howToShow(prov.routes, wantShots).shots ? L('h_add_file') : L('h_add'))
               )}
               {pick.el}
            </>
         ),
         links: (
            <div className={missKind === 'wrong' ? 'lnkrow two' : undefined}>
               {/* 1: where + "I can't do this"; 2: "I can't do this" + another way; 3: another way + where. */}
               {lost ? <LinkBtn onClick={pick.open}>{L('p_wrong_link')}</LinkBtn> : esc.level === 1 ? where : esc.level === 2 ? cant : other}
               {esc.level === 1 ? cant : lost || esc.level === 2 ? other : where}
               {payslipExit && missKind === 'skip' ? <LinkBtn onClick={payslipInstead}>{L('x_payslip')}</LinkBtn> : null}
               {/* On the steps the file / screenshots swap stays at every level (levels 1 and 3 have it as `where`). */}
               {view === 'howto' && esc.level === 2 ? where : null}
            </div>
         ),
         children: (
            <>
               {missKind === 'wrong' ? (
                  <div className="sent rise" data-testid="wrong-sent">
                     {thumb ? <img alt="" src={thumb} /> : <i aria-hidden="true" />}
                     <span>{L(docKindKey(docKind), { app: appName })}</span>
                  </div>
               ) : null}
               {card.props.children}
            </>
         ),
         note: null
      });
   }
   // All the days are in already: a refused extra picture, or the steps for one more account, never take Send away.
   const sendIsMain = view === 'upload' && !(strict && missOn);
   if (!busy && !sendIsMain && sendStays(view, cov, pages) && isValidElement<CardProps>(card)) {
      card = cloneElement(card, {
         links: (
            <>
               {card.props.links}
               <LinkBtn onClick={() => (setMissOn(false), go('upload'), void send())}>
                  {pages === 1 ? L('u_send1') : L('u_send', { n: pages })}
               </LinkBtn>
            </>
         )
      });
   }
   if (reply && view !== 'saw' && view !== 'follow' && view !== 'users' && view !== 'altdrop') scene = { ...scene, lines: [{ text: reply }] };
   if (strict) {
      const facts: MeterFacts = {
         answered,
         proof: proofIn,
         days: cov?.days ?? 0,
         minDays: state.min_days,
         skips,
         wrong: wrongs,
         pending: isMiss(meterEvent)
      };
      scene = { ...scene, meter: <ChancesMeter event={meterEvent} facts={facts} lang={lang} /> };
   }
   return { scene, content: card, card: `st-${view}` };
}

type CardProps = {
   said?: boolean;
   children?: ReactNode;
   actions?: ReactNode;
   links?: ReactNode;
   note?: string | null;
   showWhileTalking?: boolean;
};
/** One card body: notes/content first, then (sticky) the one purple button and at most two quiet links. */
function Card({
   said,
   children,
   actions,
   links,
   note,
   showWhileTalking
}: {
   said?: boolean;
   children?: ReactNode;
   actions?: ReactNode;
   links?: ReactNode;
   note?: string | null;
   /** The upload stack stays on screen while she talks (its count and bar are the point of the card). */
   showWhileTalking?: boolean;
}) {
   return (
      <>
         <Body>
            <Keep waiting={!said && !showWhileTalking}>{children}</Keep>
            {note || links ? (
               <Keep waiting={!said}>
                  {note ? (
                     <p className="cap rise" role="status">
                        {note}
                     </p>
                  ) : null}
                  {links}
               </Keep>
            ) : null}
         </Body>
         <Keep waiting={!said}>
            <Footer>{actions}</Footer>
         </Keep>
      </>
   );
}

/** Options with a tap-to-select and the purple Next (the approved AskCard), plus a quiet "none" link. */
/** Options: a tap selects, the purple Next confirms (the approved AskCard look); a quiet "none" link above it. */
function OptionsCardView({
   lang,
   options,
   onPick,
   none,
   extra
}: {
   said?: boolean;
   lang: ILang;
   options: Array<{ id: string; label: string; sub?: string }>;
   onPick: (id: string) => void;
   none?: { label: string; onClick: () => void };
   extra?: ReactNode;
}) {
   const [sel, setSel] = useState<string | null>(null);
   return (
      <>
         <Body>
            <div className="opts" role="group">
               {options.map((o, i) => (
                  <button
                     aria-pressed={sel === o.id}
                     className="opt rise"
                     data-id={o.id}
                     key={o.id}
                     onClick={() => setSel(o.id)}
                     style={rise(i)}
                     type="button"
                  >
                     <span className="tx">
                        {o.label}
                        {o.sub ? <small>{o.sub}</small> : null}
                     </span>
                  </button>
               ))}
            </div>
            {none ? <LinkBtn onClick={none.onClick}>{none.label}</LinkBtn> : null}
            {extra}
         </Body>
         <Footer>
            <Main disabled={!sel} onClick={() => sel && onPick(sel)}>
               {S('next', lang)}
            </Main>
         </Footer>
      </>
   );
}
const OptionsCard = kept(OptionsCardView);

function WhichCardView({
   lang,
   ids,
   app,
   more,
   onPick
}: {
   said?: boolean;
   lang: ILang;
   ids: readonly ProviderId[];
   app: ProviderId | null;
   more: boolean;
   onPick: (id: ProviderId) => void;
}) {
   const [sel, setSel] = useState<ProviderId | null>(app && ids.includes(app) ? app : null);
   return (
      <>
         <Body>
            <div className={`grid2 rise${more ? ' more' : ''}`} role="group">
               {ids.map((id, i) => (
                  <button
                     aria-pressed={sel === id}
                     className="chip"
                     data-app={id}
                     key={id}
                     onClick={() => setSel(id)}
                     style={rise(i)}
                     type="button"
                  >
                     <i aria-hidden="true">{HOWTO[id].mark}</i>
                     <span>{HOWTO[id].name ?? S(more ? 'w_nothere' : 'w_other', lang)}</span>
                  </button>
               ))}
            </div>
         </Body>
         <Footer>
            <Main disabled={!sel} onClick={() => sel && onPick(sel)}>
               {S('next', lang)}
            </Main>
         </Footer>
      </>
   );
}
const WhichCard = kept(WhichCardView);

function Steps({ steps, lang, label }: { steps: Array<{ pic: HowToPic; en: string; fil: string }>; lang: ILang; label: string }) {
   const strip = useRef<HTMLDivElement>(null);
   const [on, setOn] = useState(0);
   return (
      <div className="howx rise">
         <div
            className="strip"
            onScroll={() => {
               const s = strip.current;
               const w = (s?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 124;
               if (s) setOn(Math.round(s.scrollLeft / (w + 8)));
            }}
            ref={strip}
            role="list"
         >
            {steps.map((s, i) => (
               <div className="stepc" key={s.en} role="listitem">
                  <div className="pic">
                     <em>{label}</em>
                     <Phone label={label} pic={s.pic} />
                  </div>
                  <p>
                     <b>{i + 1}</b>
                     <span>{s[lang]}</span>
                  </p>
               </div>
            ))}
         </div>
         <div aria-hidden="true" className="dots">
            {steps.map((s, i) => (
               <i className={i === on ? 'on' : ''} key={s.en} />
            ))}
         </div>
      </div>
   );
}

/** The pages stack with a segmented "30 days ago → Today" bar (a gap stays visible). */
function Stack({
   pages,
   cov,
   busy,
   lang
}: {
   pages: number;
   cov: (CoverageView & { window: { from: string } }) | null;
   busy: boolean;
   lang: ILang;
}) {
   const k = Math.min(pages, 5);
   const segs = cov ? barSegments(cov, cov.window.from) : [];
   // The bar's two ends, when it does not run up to today.
   const ends = cov?.month ?? cov?.quiet;
   return (
      <div className="stack rise">
         <div className={`th${busy ? ' busy' : ''}`} style={{ width: pages ? 40 + (k - 1) * 9 : 0 }}>
            {Array.from({ length: k }, (_, i) => (
               <b
                  key={i}
                  style={{ left: i * 9, transform: `rotate(${(i % 2 ? 3 : -3) + i}deg)`, ...(i < k - 1 ? { animation: 'none' } : {}) }}
               />
            ))}
            {pages ? <span className="cnt">{pages}</span> : null}
         </div>
         <div className="tx">
            <b>
               {!pages
                  ? S('u_none', lang)
                  : cov?.seen.length || cov?.month
                    ? seenLabel(cov, lang)
                    : pages === 1
                      ? S('u_n1', lang)
                      : S('u_n', lang, { n: pages })}
            </b>
            <div aria-label={`${cov?.days ?? 0} / 30`} className="cov" role="img">
               {segs.map((s) => (
                  <u key={`${s.left}`} style={{ left: `${s.left}%`, width: `${s.width}%` }} />
               ))}
            </div>
            <small>
               <span>{ends ? dayWord(ends.from) : S('u_from', lang)}</span>
               <span>{ends ? dayWord(ends.to) : S('u_to', lang)}</span>
            </small>
         </div>
      </div>
   );
}

/**
 * A locked file: "Which number is your GCash under?", or for the other banks "What is its password?". One plain text
 * field (not a password-manager field), used once for this file. Screenshots are always the other way.
 */
function LockCardView({
   lang,
   hint,
   byNumber,
   extra,
   onSend,
   onShots,
   onPassword
}: {
   said?: boolean;
   lang: ILang;
   hint: string;
   byNumber: boolean;
   /** The file picker, for the screenshots. */
   extra?: ReactNode;
   onSend: (pw: string) => void;
   onShots: () => void;
   /** Their number did not open it: they may know the file's own password. */
   onPassword?: () => void;
}) {
   const [pw, setPw] = useState('');
   const label = S(byNumber ? 'p_lock_num_ph' : 'p_lock_ph', lang);
   const ready = byNumber ? pw.replace(/\D/g, '').length >= 10 : Boolean(pw.trim());
   return (
      <form
         // Never recorded (ph-no-capture: PostHog, data-clarity-mask: Clarity).
         className="ph-no-capture"
         data-clarity-mask="true"
         onSubmit={(e) => {
            e.preventDefault();
            if (ready) onSend(pw.trim());
         }}
      >
         <Body>
            <div className="note rise">
               <i aria-hidden="true">{byNumber ? '📱' : '🔑'}</i>
               <span>{hint}</span>
            </div>
            <input
               aria-label={label}
               autoCapitalize="none"
               autoComplete="off"
               autoCorrect="off"
               className="field rise"
               data-lpignore="true"
               inputMode={byNumber ? 'tel' : undefined}
               name="statement-file-code"
               onChange={(e) => setPw(e.target.value)}
               placeholder={byNumber ? '0917 123 4567' : label}
               spellCheck={false}
               type="text"
               value={pw}
            />
            <p className="cap rise">{S('p_lock_cap', lang)}</p>
         </Body>
         <Footer>
            <Main disabled={!ready} type="submit">
               {S('p_lock_btn', lang)}
            </Main>
            <LinkBtn onClick={onShots}>{S('p_lock_shots', lang)}</LinkBtn>
            {onPassword ? <LinkBtn onClick={onPassword}>{S('p_lock_pw', lang)}</LinkBtn> : null}
            {extra}
         </Footer>
      </form>
   );
}
const LockCard = kept(LockCardView);

/** The step in its own Scene (the loan request form, the income questions' GCash card, after the questions). */
export default function StatementStep(props: StatementStepProps) {
   const { scene, content, card } = useStatementStep({ ...props, active: true });
   const linesKey = scene.lines.map((l) => l.text).join('\n');
   const [saidKey, setSaidKey] = useState<string | null>(null);
   const said = saidKey === linesKey;
   const name = useMemo(() => S('who', props.lang), [props.lang]);
   return (
      <Scene {...scene} card={card} name={name} onSaid={() => setSaidKey(linesKey)}>
         {isValidElement<{ said?: boolean }>(content) ? cloneElement(content, { said }) : content}
      </Scene>
   );
}

// Income questions inside pre-screening (one more stage of src/app/screen/page.tsx, behind
// prescreen_config.intake). The cards and every rule are data in src/lib/intake/cards.ts; the end is
// worked out on the server from the saved answers (the end screen asks for it: fetchIntakeEnd); the phone only
// knows whether the answers say "Not yet".
// Behaviour: Back keeps answers; the phone's Back moves one card back; a reload picks up from the saved
// answers (draft_intake); one-tap answers go on after a 250 ms highlight; after every card change input is
// ignored for 350 ms so a double tap can't answer the next card unseen.
import { type ComponentType, lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import type { StatementResult } from '@/components/statement/StatementStep';

import { cardSub, cardTitle, langOf, UI } from '@/app/screen/intake/copy';
import IntakeCard, { type UploadState } from '@/app/screen/intake/IntakeCard';
import IntakeScene from '@/app/screen/intake/IntakeScene';
import type { RecorderProps } from '@/app/screen/intake/InterviewFlow';
// HOOK: income interview
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { type IntakeFinish, readIntakeCard, saveIntakeCard, uploadIntakeFiles } from '@/lib/intake/api';
import {
   cardById,
   type CardId,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   notYetReason,
   type UploadValue,
   visibleAnswers
} from '@/lib/intake/cards';
import { INTAKE_PICTURES, useIntakePictures } from '@/lib/intake/pictures';
import { AUTO_ADVANCE_MS, createInputLock, navReducer, progressOf } from '@/lib/intake/ui';
import { asUploadFile, STATEMENT_NONE_READ, useStatementGate } from '@/lib/statement/useStatementGate';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// HOOK income interview: loaded only when the start reply says it is on (its styles and art come with it).
const InterviewFlow = lazy(() => import('@/app/screen/intake/InterviewFlow'));
// HOOK statement step (spec 3.11 update): the 30-day history, for every tier, when my_statement_state() says
// required (switch statement_required). It replaces the GCash card's ask and, for anyone the questions did not
// ask, comes after the last card. Off / failing → nothing of it mounts.
const StatementStep = lazy(() => import('@/components/statement/StatementStep'));

const card = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_DOC_BYTES = 10 * 1024 * 1024;

/** Before the proof is read: one plain filling line. After: one segment per card. */
function Progress({ current, answers, reads }: { current: CardId | null; answers: IntakeAnswers; reads: IntakeReads }) {
   const p = progressOf(current, answers, reads);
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

export default function IntakeFlow({
   token,
   boot,
   locale,
   onFinish,
   onExitBack,
   recorder,
   interview = false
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
}) {
   const lang = langOf(locale);
   const [answers, setAnswers] = useState<IntakeAnswers>(boot.answers ?? {});
   const [reads, setReads] = useState<IntakeReads>(boot.reads ?? {});
   // Opened with every card answered (Back from the next question): show the last card, don't finish again.
   const [nav, dispatch] = useReducer(navReducer, undefined, () => ({
      ...navReducer({ trail: [], done: false }, { type: 'resume', answers: boot.answers ?? {}, reads: boot.reads ?? {} }),
      done: false
   }));
   const [started, setStarted] = useState(Object.keys(boot.answers ?? {}).length > 0);
   const [upload, setUpload] = useState<{ state: UploadState; error: string | null }>({ state: 'idle', error: null });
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
      if (nav.done && statementWaits()) return;
      if (nav.done && (interviewed || noInterview)) onFinish({ notYet: notYet !== null, notYetReason: notYet }, { answers, reads });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish
   }, [nav.done, interviewed, statementAt]);
   /** The step's result as the GCash card's answer and read; then the cards go on from the first open one. */
   const onStatement = (r: StatementResult) => {
      if (!token) return;
      const value: UploadValue = r.paths.length ? { files: r.paths.slice(0, 6).map(asUploadFile) } : { files: [], skipped: true };
      const read = (r.intakeRead as IntakeRead | null) ?? (r.paths.length ? null : STATEMENT_NONE_READ);
      const nextAnswers: IntakeAnswers = { ...latest.current.answers, gcash: value };
      const nextReads: IntakeReads = read ? { ...latest.current.reads, gcash: read } : latest.current.reads;
      setAnswers(nextAnswers);
      setReads(nextReads);
      latest.current = { ...latest.current, answers: nextAnswers, reads: nextReads };
      saveIntakeCard(token, 'gcash', value);
      setStatementGiven(true);
      setStatementAt('done');
      dispatch({ type: 'resume', answers: nextAnswers, reads: nextReads });
   };
   const statementHere = (c: CardId | null) =>
      (c === 'proof' || c === 'gcash') && !statementGiven && statement.gate === 'ask' && Boolean(statement.state) && Boolean(token);

   // Every card change: lock input for a moment, one analytics event, back to the top.
   useEffect(() => {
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
      (id: CardId, value: unknown, auto: boolean) => {
         if (busy.current) return;
         const next: IntakeAnswers = { ...latest.current.answers, [id]: value };
         // An amount on "bills" drops the "who pays the bills" card and its answer.
         if (id === 'bills' && (value as { none?: boolean })?.none === false && next.billsby) {
            delete next.billsby;
            if (token) saveIntakeCard(token, 'billsby', null);
         }
         // A "pay it back" answer that no longer fits their answers is cleared.
         if (next.payback && !cardById('payback')!.valid(next.payback, next)) {
            delete next.payback;
            if (token) saveIntakeCard(token, 'payback', null);
         }
         setAnswers(next);
         if (token) saveIntakeCard(token, id, value);
         const go = () => {
            busy.current = false;
            dispatch({ type: 'next', answers: next, reads: latest.current.reads });
         };
         if (auto) {
            busy.current = true;
            timer.current = window.setTimeout(go, AUTO_ADVANCE_MS);
         } else go();
      },
      [token]
   );

   const onUpload = async (id: 'proof' | 'bill' | 'gcash', files: File[]) => {
      if (!token) return;
      if (files.some((f) => !DOC_TYPES.has(f.type))) return setUpload({ state: 'error', error: UI.badFile[lang] });
      if (files.some((f) => f.size > MAX_DOC_BYTES)) return setUpload({ state: 'error', error: UI.bigFile[lang] });
      setUpload({ state: 'uploading', error: null });
      const sent = await uploadIntakeFiles(token, id, files);
      if (!sent) return setUpload({ state: 'error', error: UI.uploadFailed[lang] });
      const value: UploadValue = { files: sent };
      setAnswers((prev) => ({ ...prev, [id]: value }));
      saveIntakeCard(token, id, value);
      setUpload({ state: 'checking', error: null });
      const read = await readIntakeCard(token, id, sent);
      setReads((prev) => ({ ...prev, [id]: read }));
      trackPrescreenStep(`intake:${id}:read`, { status: read.status });
      setUpload({ state: 'done', error: null });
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

   const title = useMemo(() => (current ? cardTitle(current, answers, lang, reads) : ''), [current, answers, lang, reads]);
   // HOOK intake pictures (switch intake_pictures, default off): a painted scene + the card's own pose in the
   // header. Off / failing → today's header exactly. Decided when a card appears, never while it is open.
   const pictures = useIntakePictures(Boolean(token), started ? (current ?? '') : 'start');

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
   // HOOK statement step: after the last card and before the interview, for anyone not yet asked.
   if (nav.done && statementAt === 'ask' && statement.state && token)
      return (
         <Suspense fallback={null}>
            <StatementStep
               context="registration"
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
               answers={answers}
               locale={locale}
               onDone={() => setInterviewed(true)}
               reads={reads}
               token={token}
            />
         </Suspense>
      );
   if (!current || nav.done) return null;
   // HOOK statement step: the proof card (or the GCash card) becomes the statement step.
   if (statementHere(current) && statement.state && token)
      return (
         <Suspense fallback={null}>
            <StatementStep
               context="registration"
               key="statement-card"
               lang={lang}
               onDone={onStatement}
               state={statement.state}
               token={token}
            />
         </Suspense>
      );
   return (
      <div className={card} key={current} {...guards}>
         {pictures ? (
            <IntakeScene
               picture={INTAKE_PICTURES[current]}
               subtitle={cardSub(current, lang, answers)}
               title={title}
               trail={<Progress answers={answers} current={current} reads={reads} />}
            />
         ) : (
            <>
               <Progress answers={answers} current={current} reads={reads} />
               <ConnectHero image={CONNECT_HIPPOS.hello} subtitle={cardSub(current, lang, answers)} title={title} />
            </>
         )}
         <IntakeCard
            answers={answers}
            card={current}
            lang={lang}
            onCommit={(value, auto) => commit(current, value, auto)}
            onSkipUpload={() => commit(current, { files: [], skipped: true }, false)}
            onUploadExtra={(files) => void onUploadExtra(files)}
            onUpload={(files) => void onUpload(current as 'proof' | 'bill' | 'gcash', files)}
            uploadError={upload.error}
            uploadState={upload.state}
         />
         <GhostButton
            onClick={() => {
               if (timer.current) window.clearTimeout(timer.current);
               busy.current = false;
               if (nav.trail.length > 1) dispatch({ type: 'back' });
               else onExitBack();
            }}
         >
            {UI.back[lang]}
         </GhostButton>
      </div>
   );
}

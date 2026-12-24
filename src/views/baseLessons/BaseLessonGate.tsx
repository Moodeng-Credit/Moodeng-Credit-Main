// The one hook the cash-out and repay flows use. It decides once, when it mounts, from public.my_base_lessons():
//  - nothing to show (switch off, not in the test list, still loading, RPC error / missing / timed out, an
//    exchange without a lesson): it returns its children untouched. No wrapper element, so the flow renders
//    byte-for-byte as before (src/test/baseLessonsGate.test.ts);
//  - first-timer steps (lesson, pinball, basket): shown in front of the flow, one at a time, no skip
//    (owner 2026-12-02); then the flow;
//  - returning borrowers: the flow, plus a context that the address step reads (useCashOutBaseTick /
//    BaseAddressReveal) for the tick box or the one-tap reminder.
// The games load as their own chunk. If that chunk fails or takes too long (cash-out 8 s, repay 20 s), the flow shows without them.

import './baseLessons.css';

import { Component, createContext, type ReactNode, Suspense, useContext, useEffect, useState } from 'react';

import { forgetFailedPages, isPageLoadError, lazyPage } from '@/lib/lazyPage';
import { reloadIfNewBuild } from '@/lib/staleChunkReload';
import { useBaseLessons, useRefreshBaseLessons } from '@/views/baseLessons/api';
import CashOutBaseTick from '@/views/baseLessons/CashOutBaseTick';
import BaseOnlyReminder from '@/views/baseLessons/BaseOnlyReminder';
import type { BaseApp } from '@/views/baseLessons/networks';
import { useBaseCopy } from '@/views/baseLessons/ui';
import {
   type BaseLessonsServerState,
   type BaseStep,
   type BaseWhere,
   decideBaseLessons,
   isBlockingStep,
   type QueryStatus
} from '@/views/baseLessons/placement';

const BaseLessonSteps = lazyPage(() => import('@/views/baseLessons/BaseLessonSteps'));
/** Fetch the games early. It never throws and never reloads the page. */
export const preloadBaseLessonSteps = () => void BaseLessonSteps.preload();

// Fail-open, per flow. Money never waits on a lesson: no answer from the server, or games that don't load in time,
// and the flow shows without them. What differs is whether that sticks:
//  - cash-out: a flow shown without an answer stays that way all browser session (face-check return, reload);
//  - repay: never remembered. The quiz is owed on every repayment (owner 2026-12-03), so the next time the address
//    card mounts (reload, back to that card) it asks again. Repay also waits longer for the games on a slow phone,
//    with a visible "Loading the Base check…" line instead of a blank card.
// Dec 2026: a borrower on slow internet started the quiz once, and on his next try reached the address with no quiz
// at all (no attempt row), and nothing would have brought it back that session.
export const rememberSkipWithoutAnswer = (where: BaseWhere) => where !== 'repay';
export const gamesGiveUpMs = (where: BaseWhere) => (where === 'repay' ? 20_000 : 8_000);

function LoadingCheck({ where }: { where: BaseWhere }) {
   const c = useBaseCopy();
   if (where !== 'repay') return null;
   return (
      <p
         role="status"
         className="rounded-[14px] border border-[#f0e6c8] bg-white px-4 py-3 text-center text-[15px] font-bold text-[#7a6a4f] dark:border-[#2e2638] dark:bg-[#1a1524] dark:text-[#bfb29a]"
      >
         {c.loadingCheck}
      </p>
   );
}

export { useBaseLessons };

// `revealed` lives here, not in the address card: the repay guide unmounts a card when they move on, and the
// reminder must stay one tap.
type FlowCtx = { where: BaseWhere; app: BaseApp | null; inFlow: 'tick' | 'reminder' | null; revealed: boolean; reveal: () => void };
const BaseFlowContext = createContext<FlowCtx | null>(null);

const SESSION_KEY = (where: BaseWhere) => `base_lessons_shown:${where}`;
function shownThisSession(where: BaseWhere): boolean {
   try {
      return window.sessionStorage?.getItem(SESSION_KEY(where)) === '1';
   } catch {
      return false;
   }
}
function markShown(where: BaseWhere) {
   try {
      window.sessionStorage?.setItem(SESSION_KEY(where), '1');
   } catch {
      // fine: the server state still moves on
   }
}

// Steps finished this browser session. A borrower who leaves the repay guide half-way (to the dashboard, to
// check history) and comes back carries on from the next step, instead of doing the quiz again from the start
// (Dec 2026: one borrower passed the quiz, left, and was made to redo it three more times in seven minutes).
const DONE_KEY = (where: BaseWhere) => `base_lessons_done:${where}`;
function doneThisSession(where: BaseWhere): BaseStep[] {
   try {
      const raw = JSON.parse(window.sessionStorage?.getItem(DONE_KEY(where)) ?? '[]');
      return Array.isArray(raw) ? (raw.filter((s) => typeof s === 'string') as BaseStep[]) : [];
   } catch {
      return [];
   }
}
function markStepDone(where: BaseWhere, step: BaseStep) {
   try {
      const done = doneThisSession(where);
      if (!done.includes(step)) window.sessionStorage?.setItem(DONE_KEY(where), JSON.stringify([...done, step]));
   } catch {
      // fine: they only redo a step
   }
}

type StepsState = { failed: false | 'checking' | 'yes' };

/** The games' file would not load. If that is because the site was updated, reload: the new version has the check, and
 *  the address was not shown yet. If not (no signal), show the flow without it, as always. */
class StepsBoundary extends Component<{ checking: ReactNode; fallback: ReactNode; children: ReactNode }, StepsState> {
   state: StepsState = { failed: false };
   static getDerivedStateFromError(error: unknown): StepsState {
      return { failed: isPageLoadError(error) ? 'checking' : 'yes' };
   }
   componentDidCatch() {
      forgetFailedPages();
      if (this.state.failed !== 'checking') return;
      void reloadIfNewBuild().then((reloading) => {
         if (!reloading) this.setState({ failed: 'yes' });
      });
   }
   render() {
      if (!this.state.failed) return this.props.children;
      return this.state.failed === 'checking' ? this.props.checking : this.props.fallback;
   }
}

export function BaseLessonGateView({
   where,
   app,
   status,
   state,
   children,
   onFinished
}: {
   where: BaseWhere;
   app: BaseApp | null;
   status: QueryStatus;
   state: BaseLessonsServerState | null | undefined;
   children: ReactNode;
   onFinished?: () => void;
}) {
   // Decided once, at mount: a flow already on screen is never replaced when data arrives later.
   const [plan] = useState<BaseStep[]>(() => {
      if (!app) return [];
      const steps = decideBaseLessons({ where, status, state });
      // A flow resumed in the same browser session (face-check return, reload mid-send) never gets games in front.
      if (shownThisSession(where)) return steps.filter((s) => !isBlockingStep(s));
      // Left half-way: the steps already finished this session are not shown again.
      const done = doneThisSession(where);
      return steps.filter((s) => !isBlockingStep(s) || !done.includes(s));
   });
   const blocking = plan.filter(isBlockingStep);
   const inFlow = (plan.find((s) => s === 'tick' || s === 'reminder') as 'tick' | 'reminder' | undefined) ?? null;
   const [stepsDone, setStepsDone] = useState(blocking.length === 0);
   const [gaveUp, setGaveUp] = useState(false);
   const [stepsReady, setStepsReady] = useState(false);
   const [revealed, setRevealed] = useState(false);

   // Shown without a decision (still loading / error): the flow is on screen. Cash-out keeps it that way this session,
   // even if the answer arrives before a remount (face-check return, reload mid-send); repay asks again next mount.
   useEffect(() => {
      if (app && status !== 'success' && rememberSkipWithoutAnswer(where)) markShown(where);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   useEffect(() => {
      if (stepsDone || stepsReady) return;
      const t = setTimeout(() => setGaveUp(true), gamesGiveUpMs(where));
      return () => clearTimeout(t);
   }, [stepsDone, stepsReady]);

   if (plan.length === 0 || (!stepsDone && gaveUp && !stepsReady)) return <>{children}</>;
   if (!stepsDone) {
      const done = () => {
         markShown(where);
         setStepsDone(true);
         onFinished?.();
      };
      return (
         <StepsBoundary checking={<LoadingCheck where={where} />} fallback={children}>
            <Suspense fallback={<LoadingCheck where={where} />}>
               <BaseLessonSteps
                  steps={blocking}
                  where={where}
                  app={app}
                  onReady={() => setStepsReady(true)}
                  onStepDone={(step) => markStepDone(where, step)}
                  onAllDone={done}
               />
            </Suspense>
         </StepsBoundary>
      );
   }
   if (!inFlow) return <>{children}</>;
   return (
      <BaseFlowContext.Provider value={{ where, app, inFlow, revealed, reveal: () => setRevealed(true) }}>{children}</BaseFlowContext.Provider>
   );
}

/** Wrap the part of a flow that sends money to an exchange address (cash-out) or shows the pay-to address (repay). */
export function BaseLessonGate({ where, app, children }: { where: BaseWhere; app: BaseApp | null; children: ReactNode }) {
   const q = useBaseLessons();
   const refresh = useRefreshBaseLessons();
   return (
      <BaseLessonGateView where={where} app={app} status={q.status} state={q.data} onFinished={refresh}>
         {children}
      </BaseLessonGateView>
   );
}

/** Cash-out address step: the tick box node (or null) and whether the paste box is locked. */
export function useCashOutBaseTick(): { node: ReactNode; locked: boolean } {
   const ctx = useContext(BaseFlowContext);
   const [ticked, setTicked] = useState(false);
   if (!ctx || ctx.inFlow !== 'tick') return { node: null, locked: false };
   return { node: <CashOutBaseTick app={ctx.app} ticked={ticked} onTick={setTicked} />, locked: !ticked };
}

/** Repay address card: returning borrowers tap BASE first; everyone else sees the card as it was. */
export function BaseAddressReveal({ children }: { children: ReactNode }) {
   const ctx = useContext(BaseFlowContext);
   if (!ctx || ctx.inFlow !== 'reminder') return <>{children}</>;
   return (
      <BaseOnlyReminder app={ctx.app} revealed={ctx.revealed} onReveal={ctx.reveal}>
         {children}
      </BaseOnlyReminder>
   );
}

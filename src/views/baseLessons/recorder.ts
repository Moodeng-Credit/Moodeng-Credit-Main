// One recorder per attempt (a lesson, a game, a tick box, a reminder). `start` goes out when the step opens;
// `finish` / `abandon` once, with everything counted on the way. Sending never blocks or throws: a failed
// start still lets `finish` go out (the server then inserts a finished row on its own).
//
// `leave` is for the page going away in the middle (the phone drops it when they open GCash): an `abandon` with where they are, and
// the attempt stays open. Back on the page it goes on, also after a reload (`memory` → `resume`), and its `finish` wins.

import { useEffect, useMemo, useRef } from 'react';

import { sendBaseLessonEvent, sendBaseLessonLeaving } from '@/views/baseLessons/api';
import {
   type BaseAttemptLog,
   type BaseKind,
   type BaseShownAt,
   buildBaseLessonEvent,
   deviceHint,
   type BaseEventPayload,
   type LeftAt,
   newAttemptLog
} from '@/views/baseLessons/events';
import type { BaseApp } from '@/views/baseLessons/networks';
import type { BaseLang } from '@/views/baseLessons/strings';

export type BaseRecorder = {
   wrong: (net: string, at: string) => void;
   answer: (q: number, pick: string, ok: boolean) => void;
   checkTry: () => void;
   readAgain: () => void;
   panel: (i: number, ms: number) => void;
   tapVersion: () => void;
   setApp: (app: BaseApp) => void;
   finish: () => void;
   abandon: () => void;
   /** The page goes away now. false = there is nothing open to report. */
   leave: (at: LeftAt) => boolean;
   /** The open attempt, to go on with it after a reload; null before the server has answered and after the end. */
   memory: () => SavedAttempt | null;
   wrongCount: () => number;
   seconds: () => number;
};

/** An attempt that was left, as this phone remembers it. */
export type SavedAttempt = { id: string; seconds: number; log: BaseAttemptLog };

type Send = (p: BaseEventPayload) => Promise<string | null>;

const copyLog = (l: BaseAttemptLog): BaseAttemptLog => ({ ...l, wrong: l.wrong.slice(), answers: l.answers.slice(), panels: l.panels.slice() });

export function createRecorder(opts: {
   kind: BaseKind;
   where: BaseShownAt;
   app: BaseApp | null;
   replay?: boolean;
   lang: BaseLang;
   resume?: SavedAttempt | null;
   send?: Send;
   sendLeaving?: Send;
   now?: () => number;
   ua?: string;
   onEnd?: (how: 'finish' | 'abandon') => void;
}): BaseRecorder & { start: () => void } {
   const send = opts.send ?? sendBaseLessonEvent;
   const sendLeaving = opts.sendLeaving ?? sendBaseLessonLeaving;
   const now = opts.now ?? (() => Date.now());
   const device = deviceHint(opts.ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : ''));
   const resume = opts.resume ?? null;
   const log: BaseAttemptLog = resume ? copyLog(resume.log) : newAttemptLog();
   let id: string | null = resume?.id ?? null;
   let app = opts.app;
   let t0 = now();
   let started: Promise<string | null> | null = null;
   let ended = false;
   const base = () => ({ kind: opts.kind, where: opts.where, app, replay: opts.replay, lang: opts.lang, device });
   const seconds = () => (now() - t0) / 1000;
   const end = (action: 'finish' | 'abandon') => {
      if (ended) return;
      ended = true;
      const event = { ...base(), action, seconds: seconds(), log: copyLog(log) };
      void (started ?? Promise.resolve(null)).then(async (attemptId) => {
         const got = await send(buildBaseLessonEvent({ ...event, attemptId }));
         // the remembered attempt is not theirs or not there any more (another account on this phone): the finish still counts
         if (!got && resume && action === 'finish') await send(buildBaseLessonEvent(event));
      });
      opts.onEnd?.(action);
   };
   return {
      start() {
         if (started) return;
         t0 = now() - (resume ? resume.seconds * 1000 : 0);
         if (resume) {
            started = Promise.resolve(resume.id);
            return;
         }
         started = send(buildBaseLessonEvent({ ...base(), action: 'start' }))
            .catch(() => null)
            .then((got) => (id = got));
      },
      wrong: (net, at) => void log.wrong.push({ net, at }),
      answer: (q, pick, ok) => void log.answers.push({ q, pick, ok }),
      checkTry: () => void log.checkTries++,
      readAgain: () => void log.readAgain++,
      panel: (i, ms) => void log.panels.push({ i, ms }),
      tapVersion: () => void (log.tapVersion = true),
      setApp: (a) => void (app = a),
      finish: () => end('finish'),
      abandon: () => end('abandon'),
      leave(at) {
         if (ended || !started) return false;
         const event = { ...base(), action: 'abandon' as const, seconds: seconds(), log: copyLog(log), left: at };
         if (id) void sendLeaving(buildBaseLessonEvent({ ...event, attemptId: id }));
         // the start is still on its way: after it, and before anything that comes later
         else
            started = started.then(async (attemptId) => {
               const got = await sendLeaving(buildBaseLessonEvent({ ...event, attemptId })).catch(() => null);
               return (id = attemptId ?? got);
            });
         return true;
      },
      memory: () => (ended || !id ? null : { id, seconds: started ? seconds() : (resume?.seconds ?? 0), log: copyLog(log) }),
      wrongCount: () => log.wrong.length,
      seconds
   };
}

/** A recorder that starts when the component mounts. */
export function useRecorder(opts: Parameters<typeof createRecorder>[0]): BaseRecorder {
   const ref = useRef(opts);
   ref.current = opts;
   // eslint-disable-next-line react-hooks/exhaustive-deps
   const rec = useMemo(() => createRecorder({ ...opts, onEnd: (how) => ref.current.onEnd?.(how) }), []);
   useEffect(() => {
      (rec as ReturnType<typeof createRecorder>).start();
   }, [rec]);
   return rec;
}

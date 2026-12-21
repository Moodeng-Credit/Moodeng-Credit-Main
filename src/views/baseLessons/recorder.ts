// One recorder per attempt (a lesson, a game, a tick box, a reminder). `start` goes out when the step opens;
// `finish` / `abandon` once, with everything counted on the way. Sending never blocks or throws: a failed
// start still lets `finish` go out (the server then inserts a finished row on its own).

import { useEffect, useMemo, useRef } from 'react';

import { sendBaseLessonEvent } from '@/views/baseLessons/api';
import {
   type BaseAttemptLog,
   type BaseKind,
   type BaseShownAt,
   buildBaseLessonEvent,
   deviceHint,
   type BaseEventPayload,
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
   wrongCount: () => number;
   seconds: () => number;
};

type Send = (p: BaseEventPayload) => Promise<string | null>;

export function createRecorder(opts: {
   kind: BaseKind;
   where: BaseShownAt;
   app: BaseApp | null;
   replay?: boolean;
   lang: BaseLang;
   send?: Send;
   now?: () => number;
   ua?: string;
   onEnd?: (how: 'finish' | 'abandon') => void;
}): BaseRecorder & { start: () => void } {
   const send = opts.send ?? sendBaseLessonEvent;
   const now = opts.now ?? (() => Date.now());
   const device = deviceHint(opts.ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : ''));
   const log: BaseAttemptLog = newAttemptLog();
   let app = opts.app;
   let t0 = now();
   let started: Promise<string | null> | null = null;
   let ended = false;
   const base = () => ({ kind: opts.kind, where: opts.where, app, replay: opts.replay, lang: opts.lang, device });
   const end = (action: 'finish' | 'abandon') => {
      if (ended) return;
      ended = true;
      const seconds = (now() - t0) / 1000;
      const snapshot = { ...log, wrong: log.wrong.slice(), answers: log.answers.slice(), panels: log.panels.slice() };
      void (started ?? Promise.resolve(null)).then((attemptId) =>
         send(buildBaseLessonEvent({ ...base(), action, attemptId, seconds, log: snapshot }))
      );
      opts.onEnd?.(action);
   };
   return {
      start() {
         if (started) return;
         t0 = now();
         started = send(buildBaseLessonEvent({ ...base(), action: 'start' })).catch(() => null);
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
      wrongCount: () => log.wrong.length,
      seconds: () => (now() - t0) / 1000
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

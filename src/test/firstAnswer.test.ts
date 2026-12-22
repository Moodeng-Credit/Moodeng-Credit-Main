import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { firstAnswer } from '../../supabase/functions/_shared/firstAnswer';

const PLAN = { startsAt: [0, 6_000, 14_000], giveUpMs: 40_000 };
type R = { ok: boolean; status?: number; text?: string };
const verdict = (r: R) => (r.ok ? 'good' : r.status === 401 ? 'final' : 'again');

/** Each call: [seconds until it answers, the answer]. null = it never answers. */
const ai = (...script: Array<[number, R | Error] | null>) => {
   const signals: AbortSignal[] = [];
   const ask = (signal: AbortSignal) => {
      const step = script[signals.length];
      signals.push(signal);
      return new Promise<R>((resolve, reject) => {
         signal.addEventListener('abort', () => reject(new Error('aborted')));
         if (step) setTimeout(() => (step[1] instanceof Error ? reject(step[1]) : resolve(step[1])), step[0] * 1000);
      });
   };
   return { ask, signals };
};
const good = (text: string): R => ({ ok: true, text });

const run = async (a: ReturnType<typeof ai>) => {
   const t0 = Date.now();
   const p = firstAnswer(a.ask, verdict, PLAN).then((r) => ({ ...r, s: (Date.now() - t0) / 1000 }));
   await vi.advanceTimersByTimeAsync(60_000);
   return p;
};

describe('firstAnswer: a person is waiting and the AI is slow', () => {
   beforeEach(() => void vi.useFakeTimers());
   afterEach(() => void vi.useRealTimers());

   it('a normal answer: one call, no waiting', async () => {
      const a = ai([4, good('one')]);
      expect(await run(a)).toEqual({ value: good('one'), calls: 1, s: 4 });
      expect(a.signals).toHaveLength(1);
   });

   it('the first is stuck: the second answers, and the stuck one is stopped', async () => {
      const a = ai(null, [5, good('two')]);
      expect(await run(a)).toEqual({ value: good('two'), calls: 2, s: 11 });
      expect(a.signals[0].aborted).toBe(true);
   });

   it('the first is only slow: its answer still counts when it comes before the second', async () => {
      const a = ai([9, good('one')], [20, good('two')]);
      expect(await run(a)).toEqual({ value: good('one'), calls: 2, s: 9 });
      expect(a.signals[1].aborted).toBe(true);
   });

   it('busy or a dropped line: the next call starts at once, and the clock starts no extra one', async () => {
      const a = ai([1, { ok: false, status: 503 }], [2, good('two')]);
      expect(await run(a)).toEqual({ value: good('two'), calls: 2, s: 3 });
      const b = ai([1, new Error('network')], [8, good('two')]);
      expect(await run(b)).toEqual({ value: good('two'), calls: 2, s: 9 });
   });

   it('key or billing refused: no second call', async () => {
      const a = ai([1, { ok: false, status: 401 }]);
      expect(await run(a)).toEqual({ value: { ok: false, status: 401 }, calls: 1, s: 1 });
   });

   it('all fail: the last failure, right away', async () => {
      const busy: R = { ok: false, status: 503 };
      expect(await run(ai([1, busy], [1, busy], [1, busy]))).toEqual({ value: busy, calls: 3, s: 3 });
   });

   it('never an answer: gives up at 40 s, and every call is stopped', async () => {
      const a = ai(null, null, null);
      expect(await run(a)).toEqual({ value: null, calls: 3, s: 40 });
      expect(a.signals.every((s) => s.aborted)).toBe(true);
   });
});

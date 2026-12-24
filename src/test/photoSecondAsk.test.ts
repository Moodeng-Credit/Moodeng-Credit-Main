import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { callAskingAgain, callsError, type TryResult } from '../../supabase/functions/_shared/statementCalls';

const ok = (n = 1): TryResult => ({ status: 200, raw: { n }, input: 10, output: 5, finish: 'STOP', cutOff: false, error: null });
const no = (status: number, error = `gemini ${status}: no`): TryResult => ({
   status,
   raw: null,
   input: 0,
   output: 0,
   finish: null,
   cutOff: false,
   error
});

/** Each request to Google: [seconds until it answers, the answer]. null = it never answers. */
const google = (...script: Array<[number, TryResult] | null>) => {
   const signals: AbortSignal[] = [];
   const attempt = (signal: AbortSignal) => {
      const step = script[signals.length];
      signals.push(signal);
      return new Promise<TryResult>((resolve, reject) => {
         signal.addEventListener('abort', () => reject(new Error('aborted')));
         if (step) setTimeout(() => resolve(step[1]), step[0] * 1000);
      });
   };
   return { attempt, signals };
};
const run = async (g: ReturnType<typeof google>, budgetS = 85) => {
   const t0 = Date.now();
   const p = callAskingAgain(g.attempt, { deadline: t0 + budgetS * 1000 }).then((o) => ({ o, s: (Date.now() - t0) / 1000 }));
   await vi.advanceTimersByTimeAsync(120_000);
   return p;
};

describe('a photo Google never answers on is asked again (2026-12-24: 2 of 10 hung, the whole read was lost)', () => {
   beforeEach(() => void vi.useFakeTimers());
   afterEach(() => void vi.useRealTimers());

   it('a normal answer: one request', async () => {
      const g = google([8, ok()]);
      const { o, s } = await run(g);
      expect([o.raw, o.error, o.asks, o.tries, s]).toEqual([{ n: 1 }, null, 1, 1, 8]);
      expect(g.signals).toHaveLength(1);
   });

   it('no answer: asked again at 25 s, that answer counts and the stuck request is stopped', async () => {
      const g = google(null, [6, ok(2)]);
      const { o, s } = await run(g);
      expect([o.raw, o.error, o.asks, s]).toEqual([{ n: 2 }, null, 2, 31]);
      expect(g.signals[0].aborted).toBe(true);
      expect(callsError([o])).toBeNull();
   });

   it('two stuck in a row: the third, at 50 s', async () => {
      const { o, s } = await run(google(null, null, [6, ok(3)]));
      expect([o.raw, o.asks, s]).toEqual([{ n: 3 }, 3, 56]);
   });

   it('only slow (a full statement photo, 70 s): never stopped, its answer still counts', async () => {
      const g = google([70, ok(1)], null, null);
      const { o, s } = await run(g);
      expect([o.raw, o.error, s]).toEqual([{ n: 1 }, null, 70]);
      expect(g.signals.slice(1).every((x) => x.aborted)).toBe(true);
   });

   it('refused before 25 s: as before, no extra request', async () => {
      const bad = await run(google([2, no(400)]));
      expect([bad.o.error, bad.o.asks, bad.o.tries, bad.s]).toEqual(['gemini 400: no', 1, 1, 2]);
      const busy = await run(google([1, no(503)], [1, no(503)], [1, no(503)]));
      expect([busy.o.error, busy.o.asks, busy.o.tries]).toEqual(['gemini 503: no', 1, 3]);
   });

   it('the second is refused while the first still runs: the first counts', async () => {
      const { o, s } = await run(google([40, ok(1)], [1, no(400)]));
      expect([o.raw, s]).toEqual([{ n: 1 }, 40]);
   });

   it('never an answer: ends when the time is up, as before, with the same words', async () => {
      // 84, not 85: looking up the key takes a moment of the 85 s first.
      const g = google(null, null, null);
      const { o, s } = await run(g, 84);
      expect([o.raw, o.out_of_time, s]).toEqual([null, true, 84]);
      expect(callsError([o])).toBe('Ran out of time after 0 of 1 calls');
      expect(g.signals.every((x) => x.aborted)).toBe(true);
   });

   it('Google was busy on the second ask: that is the reason we keep, not "out of time"', async () => {
      const { o } = await run(google(null, [1, no(503)], [1, no(503)], [1, no(503)], null));
      expect([o.out_of_time, o.error]).toEqual([false, 'gemini 503: no']);
   });

   it('a stopped call starts no new try while it waits to retry', async () => {
      // The second ask is refused at 26 s and would try again at 27 s; the first answers at 26.5 s.
      const g = google([26.5, ok(1)], [1, no(503)]);
      const { o } = await run(g);
      expect(o.raw).toEqual({ n: 1 });
      expect(g.signals).toHaveLength(2);
   });

   it('little time in all: no second request that could not finish', async () => {
      const g = google(null);
      const { o, s } = await run(g, 30);
      expect([o.out_of_time, s, g.signals.length]).toEqual([true, 30, 1]);
   });
});

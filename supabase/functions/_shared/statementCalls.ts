// For the Test lab (Admin → "Statement photo reader", statementPhotoRead.ts) and the backup reader for gambling photos
// (gamblingBackupRead.ts): one model call with retries, a per-call timeout and an overall time budget, so a slow or busy model gives back
// what it has with a plain error instead of a request the platform kills at 150 s.
//
//   retries    HTTP 429 / 500 / 503 only, up to 2 more tries after a short wait (1 s, then 3 s). Never 400 / 401 / 402,
//              never a timeout or a network error.
//   timeout    each try gets CALL_TIMEOUT_MS, or less when the arm's budget is nearly spent.
//   budget     ARM_BUDGET_MS from the start of the arm (picture cutting included). With under MIN_TRY_MS left no new
//              try starts; a try stopped by the budget (not by its own timeout) is "out of time".
//   cut off    an answer stopped by the length limit is never parsed into rows: it is reported as cut off.
//   slow       callAskingAgain: no answer after ASK_AGAIN_AT_MS, the same call is made again beside the first one.
import { firstAnswer } from './firstAnswer.ts';

/** The arm's whole budget: the edge function is killed at 150 s wall clock; this leaves time to answer. */
export const ARM_BUDGET_MS = 135_000;
/**
 * One try's limit. Higher than the brief's "about 60 s" on purpose: in the first live test one Gemini whole-photo
 * call took about 70 s (two photos in parallel, 71 s wall), so a 60 s cap would stop the one reader that worked.
 */
export const CALL_TIMEOUT_MS = 85_000;
/** Don't start a try (first or retry) with less than this left in the budget. */
export const MIN_TRY_MS = 10_000;
export const RETRY_STATUSES: ReadonlySet<number> = new Set([429, 500, 503]);
/** Waits before the 2nd and 3rd try. */
export const BACKOFF_MS: readonly number[] = [1_000, 3_000];

/** One HTTP try, as the provider answered it. `raw` is set only for a usable answer (and then `error` is null). */
export type TryResult = {
   status: number | null;
   raw: Record<string, unknown> | null;
   input: number;
   output: number;
   finish: string | null;
   cutOff: boolean;
   error: string | null;
   /** Set when it was not the model that was asked: Claude's batch (claudeLine.ts). */
   by?: string;
};

/** One call after its tries. Never thrown: a failure is `error`. Tokens add up over every try that was billed. */
export type CallOutcome = {
   raw: Record<string, unknown> | null;
   input: number;
   output: number;
   finish: string | null;
   cut_off: boolean;
   out_of_time: boolean;
   tries: number;
   error: string | null;
   by?: string;
};

export type CallOptions = {
   /** Epoch ms after which the arm has no time left. */
   deadline: number;
   callTimeoutMs?: number;
   minTryMs?: number;
   backoffMs?: readonly number[];
   now?: () => number;
   sleep?: (ms: number) => Promise<void>;
   /** Aborted = another call already answered: stop this one and start no new try. */
   stop?: AbortSignal;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const seconds = (ms: number) => `${Math.round(ms / 100) / 10} s`;

/** Runs `attempt` with the retry, timeout and budget rules above. Never throws. */
export const callWithRetries = async (attempt: (signal: AbortSignal) => Promise<TryResult>, opts: CallOptions): Promise<CallOutcome> => {
   const now = opts.now ?? Date.now;
   const sleep = opts.sleep ?? defaultSleep;
   const cap = opts.callTimeoutMs ?? CALL_TIMEOUT_MS;
   const minTry = opts.minTryMs ?? MIN_TRY_MS;
   const backoff = opts.backoffMs ?? BACKOFF_MS;
   const out: CallOutcome = { raw: null, input: 0, output: 0, finish: null, cut_off: false, out_of_time: false, tries: 0, error: null };
   const outOfTime = (why: string) => Object.assign(out, { out_of_time: true, error: why });
   for (let i = 0; i <= backoff.length; i++) {
      if (opts.stop?.aborted) return Object.assign(out, { error: 'not needed any more' });
      const left = opts.deadline - now();
      if (left < minTry) return outOfTime(out.error ? `${out.error}; no time left to try again` : 'no time left to start this call');
      const limit = Math.min(cap, left);
      const controller = new AbortController();
      const stopped = () => controller.abort();
      opts.stop?.addEventListener('abort', stopped, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => {
         timedOut = true;
         controller.abort();
      }, limit);
      out.tries++;
      let r: TryResult;
      try {
         r = await attempt(controller.signal);
      } catch (err) {
         if (timedOut) {
            return limit < cap
               ? outOfTime(`stopped after ${seconds(limit)}: the run's time was up`)
               : Object.assign(out, { error: `no answer within ${seconds(limit)}` });
         }
         return Object.assign(out, { error: (err instanceof Error ? err.message : String(err)).slice(0, 400) });
      } finally {
         clearTimeout(timer);
         opts.stop?.removeEventListener('abort', stopped);
      }
      out.input += r.input;
      out.output += r.output;
      out.finish = r.finish;
      out.cut_off = r.cutOff;
      out.error = r.error;
      if (r.by) out.by = r.by;
      if (r.raw && !r.error) {
         out.raw = r.raw;
         return out;
      }
      if (r.status === null || !RETRY_STATUSES.has(r.status) || i === backoff.length) return out;
      if (opts.deadline - now() - backoff[i] < minTry) return outOfTime(`${r.error}; no time left to try again`);
      await sleep(backoff[i]);
   }
   return out;
};

/**
 * When a call with no answer yet is made again. 2026-12-24: 8 of 10 photos came back within 10 s and 2 never did, so the
 * whole read was lost at 85 s. The first call is NOT stopped: a full statement photo can take 70 s and still be good.
 */
export const ASK_AGAIN_AT_MS: readonly number[] = [0, 25_000, 50_000];

/**
 * callWithRetries, made again beside itself while there is no answer; the first good one counts and stops the others.
 * A call that fails while nothing else is running is the result, exactly as before. Never throws.
 */
export const callAskingAgain = async (
   attempt: (signal: AbortSignal) => Promise<TryResult>,
   opts: Omit<CallOptions, 'stop'> & { askAgainAtMs?: readonly number[] }
): Promise<CallOutcome & { asks: number }> => {
   const { askAgainAtMs = ASK_AGAIN_AT_MS, ...call } = opts;
   const ended: CallOutcome[] = [];
   let open = 0;
   const { value, calls } = await firstAnswer(
      async (stop) => {
         open++;
         const o = await callWithRetries(attempt, { ...call, stop });
         open--;
         ended.push(o);
         return o;
      },
      (o) => (o.raw && !o.error ? 'good' : open ? 'again' : 'final'),
      // Each call ends itself at the deadline; this is only for one that does not listen.
      { startsAt: askAgainAtMs, giveUpMs: Math.max(0, call.deadline - (call.now ?? Date.now)()) + 1_000 }
   );
   // What really went wrong says more than "no time left".
   const out = value?.raw && !value.error ? value : (ended.find((o) => !o.out_of_time) ?? value);
   const sum = (k: 'input' | 'output' | 'tries') => ended.reduce((n, o) => n + o[k], 0);
   return {
      ...(out ?? { raw: null, finish: null, cut_off: false, out_of_time: true, error: "the run's time was up" }),
      input: sum('input'),
      output: sum('output'),
      tries: sum('tries'),
      asks: calls
   };
};

/**
 * The arm's error from its calls, or null when every call answered: "Ran out of time after N of M calls" first, then
 * each failed call's own error (prefixed with its photo when there are several). Pure.
 */
export const callsError = (outcomes: CallOutcome[]): string | null => {
   const answered = outcomes.filter((o) => o.raw).length;
   const bits: string[] = [];
   if (outcomes.some((o) => o.out_of_time)) bits.push(`Ran out of time after ${answered} of ${outcomes.length} calls`);
   outcomes.forEach((o, i) => {
      if (o.error && !o.out_of_time) bits.push(outcomes.length > 1 ? `photo ${i + 1}: ${o.error}` : o.error);
   });
   return bits.length ? bits.join('; ').slice(0, 500) : null;
};

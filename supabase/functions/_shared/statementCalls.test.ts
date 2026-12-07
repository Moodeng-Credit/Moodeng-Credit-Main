// Fake tries only: no model is called.
import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { ARM_BUDGET_MS, CALL_TIMEOUT_MS, type CallOutcome, callsError, callWithRetries, type TryResult } from './statementCalls.ts';

const ok = (raw: Record<string, unknown> = { transactions: [] }): TryResult => ({
   status: 200,
   raw,
   input: 100,
   output: 10,
   finish: 'stop',
   cutOff: false,
   error: null
});
const http = (status: number): TryResult => ({
   status,
   raw: null,
   input: 0,
   output: 0,
   finish: null,
   cutOff: false,
   error: `gemini ${status}: busy`
});
const far = () => Date.now() + 60_000;
const fast = { backoffMs: [0, 0], sleep: () => Promise.resolve() };

/** A try that answers in `ms` unless its signal stops it first (then it throws like fetch does). Timers are cleared. */
const slow =
   (ms: number, answer: TryResult = ok()) =>
   (signal: AbortSignal) =>
      new Promise<TryResult>((resolve, reject) => {
         const timer = setTimeout(() => resolve(answer), ms);
         signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('The signal has been aborted', 'AbortError'));
         });
      });

Deno.test('limits: the arm budget fits under the 150 s platform limit; one call may take longer than the 70 s Gemini read', () => {
   assertEquals(ARM_BUDGET_MS, 135_000);
   assertEquals(CALL_TIMEOUT_MS > 75_000 && CALL_TIMEOUT_MS < ARM_BUDGET_MS, true);
});

Deno.test('retry: 503 then an answer = 2 tries, the answer kept', async () => {
   const seen: number[] = [];
   const waits: number[] = [];
   const out = await callWithRetries(
      () => {
         seen.push(seen.length);
         return Promise.resolve(seen.length === 1 ? http(503) : ok({ transactions: [1] }));
      },
      { deadline: far(), backoffMs: [5, 7], sleep: (ms) => (waits.push(ms), Promise.resolve()) }
   );
   assertEquals(out.tries, 2);
   assertEquals(waits, [5]);
   assertEquals(out.raw, { transactions: [1] });
   assertEquals(out.error, null);
   assertEquals([out.input, out.output, out.finish], [100, 10, 'stop']);
});

Deno.test('retry: 429 and 500 retry too, at most 3 tries in all', async () => {
   for (const status of [429, 500, 503]) {
      let n = 0;
      const out = await callWithRetries(() => (n++, Promise.resolve(http(status))), { deadline: far(), ...fast });
      assertEquals([n, out.tries, out.raw, out.out_of_time], [3, 3, null, false]);
      assertEquals(out.error, `gemini ${status}: busy`);
   }
});

Deno.test('no retry: 400, 401, 402 and 404 are tried once', async () => {
   for (const status of [400, 401, 402, 404]) {
      let n = 0;
      const out = await callWithRetries(() => (n++, Promise.resolve(http(status))), { deadline: far(), ...fast });
      assertEquals([n, out.tries], [1, 1]);
      assertEquals(out.error, `gemini ${status}: busy`);
   }
});

Deno.test('no retry: a cut-off answer is kept as cut off, with its tokens', async () => {
   let n = 0;
   const out = await callWithRetries(
      () => {
         n++;
         return Promise.resolve({ ...http(200), input: 900, output: 65_536, finish: 'length', cutOff: true, error: 'cut off' });
      },
      { deadline: far(), ...fast }
   );
   assertEquals([n, out.cut_off, out.finish, out.output, out.raw], [1, true, 'length', 65_536, null]);
});

Deno.test('timeout: a call slower than its own limit stops with a plain error and is not retried', async () => {
   let n = 0;
   const out = await callWithRetries((s) => (n++, slow(200)(s)), { deadline: far(), callTimeoutMs: 20, ...fast });
   assertEquals(n, 1);
   assertEquals(out.out_of_time, false);
   assertEquals(out.error, 'no answer within 0 s');
});

Deno.test('budget: a call still going when the run is out of time is stopped as out of time', async () => {
   const out = await callWithRetries(slow(500), { deadline: Date.now() + 40, callTimeoutMs: 10_000, minTryMs: 5, ...fast });
   assertEquals(out.out_of_time, true);
   assertStringIncludes(out.error ?? '', "the run's time was up");
});

Deno.test('budget: no retry starts without enough time left; no first try either', async () => {
   let n = 0;
   const late = await callWithRetries(() => (n++, Promise.resolve(http(503))), {
      deadline: Date.now() + 50,
      minTryMs: 20,
      backoffMs: [40, 40]
   });
   assertEquals([n, late.tries, late.out_of_time], [1, 1, true]);
   assertEquals(late.error, 'gemini 503: busy; no time left to try again');
   const none = await callWithRetries(() => (n++, Promise.resolve(ok())), { deadline: Date.now() - 1 });
   assertEquals([n, none.tries, none.out_of_time, none.error], [1, 0, true, 'no time left to start this call']);
});

Deno.test('callsError: out of time first with how many answered, then each failure by photo', () => {
   const answered: CallOutcome = {
      raw: {},
      input: 1,
      output: 1,
      finish: 'stop',
      cut_off: false,
      out_of_time: false,
      tries: 1,
      error: null
   };
   const late = { ...answered, raw: null, out_of_time: true, error: 'x' };
   const cut = { ...answered, raw: null, cut_off: true, finish: 'length', error: 'gemini answer too long (stopped at 65536 tokens)' };
   assertEquals(callsError([answered, answered]), null);
   assertEquals(callsError([answered, late, late]), 'Ran out of time after 1 of 3 calls');
   assertEquals(callsError([answered, cut]), 'photo 2: gemini answer too long (stopped at 65536 tokens)');
   assertEquals(callsError([cut]), 'gemini answer too long (stopped at 65536 tokens)');
   assertEquals(callsError([late, cut]), 'Ran out of time after 0 of 2 calls; photo 2: gemini answer too long (stopped at 65536 tokens)');
});

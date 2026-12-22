// Someone is waiting on screen and the AI is slow (Gemini, 2026-12-22: two questions sent in the same second took 6 s and
// over 20 s, and the chat gave up at 20 s). Slow is per call, not for everyone, so a second call usually answers sooner.
//
//   no answer after startsAt[1]   the same question is asked again WHILE the first keeps running; the first good answer wins
//   a call fails                  the next one starts at once
//   nothing by giveUpMs           null, or the last failure
//
// Only for a person waiting: the slow extra call is billed too. Queues have their own waits.

export type FirstAnswerPlan = { startsAt: readonly number[]; giveUpMs: number };
export type FirstAnswer<T> = { value: T | null; calls: number };

/** `verdict`: 'good' = use it, 'again' = another call may do better, 'final' = asking again changes nothing (key, billing). */
export const firstAnswer = <T>(
   ask: (signal: AbortSignal) => Promise<T>,
   verdict: (value: T) => 'good' | 'again' | 'final',
   plan: FirstAnswerPlan
): Promise<FirstAnswer<T>> =>
   new Promise((resolve) => {
      const running = new Set<AbortController>();
      const timers: Array<ReturnType<typeof setTimeout>> = [];
      let calls = 0;
      let last: T | null = null;
      let done = false;

      const finish = (value: T | null) => {
         if (done) return;
         done = true;
         timers.forEach(clearTimeout);
         running.forEach((c) => c.abort());
         resolve({ value, calls });
      };
      const failed = () => {
         if (done || running.size) return;
         if (calls < plan.startsAt.length) start();
         else finish(last);
      };
      const start = () => {
         if (done || calls >= plan.startsAt.length) return;
         calls += 1;
         const ctrl = new AbortController();
         running.add(ctrl);
         ask(ctrl.signal).then(
            (value) => {
               running.delete(ctrl);
               if (done) return;
               if (verdict(value) !== 'again') return finish(value);
               last = value;
               failed();
            },
            () => {
               running.delete(ctrl);
               failed();
            }
         );
      };

      plan.startsAt.forEach((at, i) => {
         if (i === 0) start();
         // A call that failed may have started this one early.
         else timers.push(setTimeout(() => calls === i && start(), at));
      });
      timers.push(setTimeout(() => finish(last), plan.giveUpMs));
   });

import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   ADMIN_BRAIN_URL,
   learnInput,
   learnMessage,
   MAX_NEW,
   MIN_LOANS,
   NO_ANSWER,
   reviewCalibration,
   runBrainLearn,
   toProposals
} from './aiBrainLearn.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';

const row = (outcome: string, signals: Record<string, string> = {}) => ({ outcome, days_late: 0, fast_repay: false, signals });

Deno.test('reviewCalibration counts only finished loans', () => {
   const cal = reviewCalibration([
      { repay_chance: 90, verdict: 'lend', outcome: 'on_time' },
      { repay_chance: 85, verdict: 'lend', outcome: 'late' },
      { repay_chance: 50, verdict: 'hold', outcome: 'unpaid' },
      { repay_chance: 70, verdict: 'careful', outcome: 'not_due' }
   ]);
   assertEquals(cal.loans, 3);
   assertEquals(
      cal.byVerdict.find((v) => v.verdict === 'lend'),
      { verdict: 'lend', loans: 2, onTimePct: 50 }
   );
   assertEquals(cal.byBand.find((b) => b.band === '80-100')?.predicted, 88);
});

Deno.test('toProposals drops small, duplicate and extra lessons', () => {
   const existing = [{ id: 'a', lesson: 'Old lesson here', status: 'live', area: 'repay' }];
   const many = Array.from({ length: MAX_NEW + 3 }, (_, i) => ({
      area: 'repay',
      lesson: `Lesson number ${i}`,
      n: MIN_LOANS + i,
      why: 'x'
   }));
   const out = toProposals(
      {
         lessons: [
            { lesson: 'old lesson here', n: 20 },
            { lesson: 'Too few loans', n: MIN_LOANS - 1 },
            { lesson: 'Bad area', n: 9, area: 'weird' },
            ...many
         ],
         retire: [{ id: 'a', why: 'contradicted' }, { id: 'nope' }]
      },
      existing
   );
   assertEquals(out.lessons.length, MAX_NEW);
   assertEquals(out.lessons[0], { area: 'lending', lesson: 'Bad area', n: 9, why: '' });
   assertEquals(out.retire, [{ id: 'a', why: 'contradicted' }]);
});

Deno.test('learnMessage says when there is nothing new, and links the admin page', () => {
   const input = learnInput([row('on_time', { amount: 'under $20' }), row('late', { amount: 'under $20' }), row('not_due')], [], []);
   assertEquals(input.finished_loans, 2);
   const msg = learnMessage(input, [], [], [], '');
   assertStringIncludes(msg, 'No new lessons this week');
   assertStringIncludes(msg, ADMIN_BRAIN_URL);
});

Deno.test('an answer cut off in the middle is asked again; twice = the post still goes out, with what the checks missed', async () => {
   const good =
      '{"lessons":[{"area":"repay","lesson":"Weekend due dates repay later: lower a little.","n":12,"why":"48% vs 64%"}],"retire":[],"note":""}';
   const run = async (answers: string[]) => {
      const realFetch = globalThis.fetch;
      let calls = 0;
      globalThis.fetch = (() => {
         const text = answers[Math.min(calls++, answers.length - 1)];
         return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })));
      }) as unknown as typeof fetch;
      try {
         // No misses this week, so every call is the one about loans.
         const svc = fakeSvc(
            { ai_brain_lessons: [], check_misses: [] },
            { gemini_api_key: 'test', loan_signal_rows: [], ai_review_outcomes: [] }
         );
         return { out: (await runBrainLearn(svc as never, { dry: true })) as { message: string; proposals: unknown[] }, calls };
      } finally {
         globalThis.fetch = realFetch;
      }
   };
   const again = await run([good.slice(0, 60), good]);
   assertEquals([again.calls, again.out.proposals.length, again.out.message.includes(NO_ANSWER)], [2, 1, false]);
   const never = await run([good.slice(0, 60)]);
   assertEquals([never.calls, never.out.proposals.length], [2, 0]);
   assertStringIncludes(never.out.message, NO_ANSWER);
   assertStringIncludes(never.out.message, ADMIN_BRAIN_URL);
});

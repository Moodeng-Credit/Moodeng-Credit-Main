import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   isQuickAnswer,
   nextQuickQuestion,
   QUICK_OPTIONS,
   QUICK_QUESTIONS,
   quickAnswerLine,
   RATHER_NOT,
   REPAY_SOURCES
} from './quickQuestions.ts';

Deno.test('rotation: first = repay_plan, then pool order, wraps, never the same twice in a row', () => {
   assertEquals(nextQuickQuestion(null), 'repay_plan');
   assertEquals(nextQuickQuestion('garbage'), 'repay_plan');
   let last: string | null = null;
   const seen: string[] = [];
   for (let i = 0; i < 12; i++) {
      const q = nextQuickQuestion(last);
      assert(q !== last);
      seen.push(q);
      last = q;
   }
   assertEquals(seen.slice(0, 6), ['repay_plan', 'what_changed', 'next_payday', 'new_debt', 'dependents', 'repay_plan']);
});

Deno.test('each question has 5 tap options; rather_not is valid for all; cross answers are not', () => {
   for (const q of QUICK_QUESTIONS) {
      assertEquals(QUICK_OPTIONS[q].length, 5);
      assert(isQuickAnswer(q, RATHER_NOT));
      for (const a of QUICK_OPTIONS[q]) assert(isQuickAnswer(q, a));
   }
   assert(!isQuickAnswer('repay_plan', 'this_week'));
   assert(!isQuickAnswer('nope', 'salary'));
   assertEquals(REPAY_SOURCES.length, 6);
});

Deno.test('team line: compact, null without a valid question', () => {
   assertEquals(quickAnswerLine('dependents', 'kids'), '❓ Depends on it: kids');
   assertEquals(quickAnswerLine(null, 'kids'), null);
   assertEquals(quickAnswerLine('repay_plan', null), null);
});

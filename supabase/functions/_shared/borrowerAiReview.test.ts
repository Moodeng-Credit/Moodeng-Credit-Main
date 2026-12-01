import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { MAX_LESSONS, REVIEW_SYSTEM, reviewSystem, toReview } from './borrowerAiReview.ts';

Deno.test('toReview keeps good fields and drops bad ones', () => {
   const r = toReview({
      tier_suggested: 'G3',
      repay_chance: 112.4,
      verdict: 'Careful',
      summary: '  Steady BPO pay, one late loan.  ',
      reasons: ['a', '', 7, 'b', 'c', 'd', 'e'],
      flags: 'gambling'
   });
   assertEquals(r.tier_suggested, 'g3');
   assertEquals(r.repay_chance, 100);
   assertEquals(r.verdict, 'careful');
   assertEquals(r.summary, 'Steady BPO pay, one late loan.');
   assertEquals(r.reasons, ['a', 'b', 'c', 'd']);
   assertEquals(r.flags, []);
});

Deno.test('toReview turns nonsense into nulls', () => {
   const r = toReview({ tier_suggested: 'tier 9', repay_chance: 'high', verdict: 'approve' });
   assertEquals(r.tier_suggested, null);
   assertEquals(r.repay_chance, null);
   assertEquals(r.verdict, null);
   assertEquals(toReview(null).reasons, []);
});

Deno.test('reviewSystem adds only live lessons, capped', () => {
   assertEquals(reviewSystem([]), REVIEW_SYSTEM);
   assertEquals(reviewSystem(['  ', '']), REVIEW_SYSTEM);
   const many = Array.from({ length: MAX_LESSONS + 5 }, (_, i) => `lesson ${i}`);
   const out = reviewSystem(many);
   assertStringIncludes(out, 'Lessons the team approved');
   assertStringIncludes(out, `lesson ${MAX_LESSONS - 1}`);
   assertEquals(out.includes(`lesson ${MAX_LESSONS}\n`) || out.endsWith(`lesson ${MAX_LESSONS}`), false);
});

Deno.test('reviewSystem adds our track record only with enough finished loans', () => {
   assertEquals(reviewSystem([], { finished: 10, onTimePct: 90 }), REVIEW_SYSTEM);
   assertStringIncludes(reviewSystem([], { finished: 56, onTimePct: 80 }), '80% of 56 finished loans');
});

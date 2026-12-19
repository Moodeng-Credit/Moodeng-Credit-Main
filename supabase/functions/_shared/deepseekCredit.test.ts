import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type DeepSeekCreditState, deepSeekCreditStep, deepSeekCreditText, parseDeepSeekCredit } from './deepseekCredit.ts';

/** One check an hour over these balances, saving what each check says to save: what was posted each hour. */
const hours = (balances: number[], start: DeepSeekCreditState | null = null) => {
   let state = start;
   return balances.map((b) => {
      const step = deepSeekCreditStep(state, b);
      state = parseDeepSeekCredit(JSON.stringify(step.next));
      return step.warn;
   });
};

Deno.test('steady fall: one post when low, one when empty, nothing in between', () => {
   assertEquals(hours([4, 3, 2, 1.01, 1, 0.9, 0.5, 0.02, 0.01, 0, 0, 0]), [
      null,
      null,
      null,
      null,
      'low',
      null,
      null,
      null,
      'empty',
      null,
      null,
      null
   ]);
});

Deno.test('a small top-up after a warning is the new 100% and arms both warnings again', () => {
   // Never back above the first $4: the old watch stayed silent here for good.
   assertEquals(hours([4, 0.9, 2, 1, 0.5, 0.4, 0, 1.5, 0.3, 0]), [null, 'low', null, null, 'low', null, 'empty', null, 'low', 'empty']);
   assertEquals(deepSeekCreditStep({ last: 0, full: 4, told: 'empty' }, 2).next, { last: 2, full: 2, told: 'ok' });
});

Deno.test('a few cents up is not a top-up', () => {
   const low: DeepSeekCreditState = { last: 0.5, full: 4, told: 'low' };
   assertEquals(deepSeekCreditStep(low, 0.59).next, { last: 0.59, full: 4, told: 'low' });
   assertEquals(deepSeekCreditStep(low, 0.6).next, { last: 0.6, full: 0.6, told: 'ok' });
});

Deno.test('straight to empty: only the strong post', () => {
   assertEquals(hours([4, 0, 0]), [null, 'empty', null]);
   assertEquals(deepSeekCreditStep({ last: 4, full: 4, told: 'ok' }, -0.02).warn, 'empty');
   assertEquals(deepSeekCreditStep({ last: 0.06, full: 4, told: 'low' }, 0.05, false).warn, 'empty');
});

Deno.test('first run: an empty account is posted once, a filled one is the new 100%', () => {
   assertEquals(hours([0, 0]), ['empty', null]);
   assertEquals(deepSeekCreditStep(null, 5), {
      level: 'ok',
      warn: null,
      seen: { last: 5, full: 5, told: 'ok' },
      next: { last: 5, full: 5, told: 'ok' }
   });
});

Deno.test('a post that failed is tried again next hour', () => {
   const { seen } = deepSeekCreditStep({ last: 0.2, full: 4, told: 'low' }, 0);
   assertEquals(deepSeekCreditStep(seen, 0).warn, 'empty');
});

Deno.test('a broken saved state reads as none', () => {
   for (const raw of [null, '', '{', '1', '{"last":1}', '{"last":1,"full":2,"told":"x"}']) assertEquals(parseDeepSeekCredit(raw), null);
});

Deno.test('the two texts', () => {
   assert(deepSeekCreditText('low', 0.9, 4).startsWith('🔋 DeepSeek credit is low: $0.90 left of $4.00.'));
   assert(deepSeekCreditText('empty', 0, 4, 'CNY').startsWith('🚨 DeepSeek credit has run out (0.00 CNY left).'));
   assert(!/</.test(deepSeekCreditText('low', 1, 4) + deepSeekCreditText('empty', 0, 4)));
});

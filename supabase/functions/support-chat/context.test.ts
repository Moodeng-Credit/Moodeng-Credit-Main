import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { clipContext } from './context.ts';

Deno.test('a real screen name is kept, anything else becomes one short line', () => {
   assertEquals(clipContext('Set up your Instant Wallet (or connect a Base Account)'), 'Set up your Instant Wallet (or connect a Base Account)');
   assertEquals(clipContext('a'.repeat(5000))?.length, 80);
   assertEquals(clipContext('repay"\nx'), 'repay  x');
   assertEquals(clipContext({ step: 'repay' }), undefined);
});

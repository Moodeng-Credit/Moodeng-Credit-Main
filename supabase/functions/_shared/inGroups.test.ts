import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { inGroups } from './inGroups.ts';

Deno.test('results keep the order of the items, and never more than the group runs at once', async () => {
   let running = 0;
   let most = 0;
   const out = await inGroups([5, 1, 4, 2, 3, 0, 6], 3, async (n) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 10;
   });
   assertEquals([out, most], [[50, 10, 40, 20, 30, 0, 60], 3]);
   assertEquals(await inGroups([], 3, (n) => Promise.resolve(n)), []);
});

// "Pay with the money you have here", for everyone: which money, by name.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { moneyName } from './payAbroadPlace.ts';

Deno.test('the money is named the way people call it, with its sign', () => {
   assertEquals(moneyName('PHP'), 'Philippine pesos (₱)');
   assertEquals(moneyName('mop'), 'Macau patacas (MOP$)');
   assertEquals(moneyName('SAR'), 'Saudi riyals (SAR)');
   assertEquals(moneyName('EUR'), 'euros (€)');
   // A code we have no name for stays the code: never a wrong name.
   assertEquals(moneyName('xyz'), 'XYZ');
});

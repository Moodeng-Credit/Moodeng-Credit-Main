// "Pay with the money you have here", for everyone: which money, by name, and when it works.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { hoursFor, moneyName, OPEN_FROM, OPEN_TO, openNow } from './payAbroadPlace.ts';

const at = (iso: string) => Date.parse(iso);

Deno.test('the money is named the way people call it, with its sign', () => {
   assertEquals(moneyName('PHP'), 'Philippine pesos (₱)');
   assertEquals(moneyName('mop'), 'Macau patacas (MOP$)');
   assertEquals(moneyName('SAR'), 'Saudi riyals (SAR)');
   assertEquals(moneyName('EUR'), 'euros (€)');
   // A code we have no name for stays the code: never a wrong name.
   assertEquals(moneyName('xyz'), 'XYZ');
});

Deno.test('it works from 9 in the morning to 9 at night, in the time of the place the money is used in', () => {
   assertEquals([OPEN_FROM, OPEN_TO], [9, 21]);
   // Manila is 8 hours ahead of UTC: 01:00 UTC is 09:00 there.
   assertEquals(hoursFor('PHP', at('2027-01-04T01:00:00Z')), { open: true, from: 9, to: 21, time: 'Philippine' });
   assertEquals(hoursFor('PHP', at('2027-01-04T00:59:00Z'))?.open, false);
   assertEquals(hoursFor('PHP', at('2027-01-04T12:59:00Z'))?.open, true);
   // 21:00 sharp in Manila is shut.
   assertEquals(hoursFor('PHP', at('2027-01-04T13:00:00Z'))?.open, false);
   // The same minute is daytime in Riyadh (UTC+3) and night in Manila.
   assertEquals(hoursFor('SAR', at('2027-01-04T13:00:00Z'))?.open, true);
   assertEquals(hoursFor('SAR', at('2027-01-04T13:00:00Z'))?.time, 'Saudi');
});

Deno.test('a currency used across several time zones has no hours, and nobody is shut out by a guess', () => {
   for (const fiat of ['USD', 'EUR', 'CAD', 'AUD', 'XYZ']) {
      assertEquals(hoursFor(fiat, at('2027-01-04T20:00:00Z')), null, fiat);
      assertEquals(openNow(fiat, at('2027-01-04T20:00:00Z')), true, fiat);
   }
   assertEquals(openNow('PHP', at('2027-01-04T20:00:00Z')), false);
   assertEquals(openNow('PHP', at('2027-01-04T05:00:00Z')), true);
});

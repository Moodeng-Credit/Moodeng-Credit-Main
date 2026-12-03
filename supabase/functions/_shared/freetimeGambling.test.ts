import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { freetimeGamblingFlag } from './freetimeGambling.ts';
import { plainRedFlags } from './preScreeningAsk.ts';

const a = (free: string | null, earn: string | null) => [
   { q: 'intro', transcript: 'Hi I am Ana' },
   { q: 'freetime', transcript: free },
   { q: 'freetime_money', transcript: earn }
];

Deno.test('ordinary free time and "no" earnings: no flag', () => {
   assertEquals(freetimeGamblingFlag(a('Basketball and church with my family', 'No')), null);
   assertEquals(freetimeGamblingFlag(a('I play Mobile Legends', 'Wala po')), null);
   assertEquals(freetimeGamblingFlag(a('Selling crafts', 'Yes, about 500 a month from my crafts')), null);
   assertEquals(freetimeGamblingFlag(a('No, I don’t do betting', 'No')), null);
   assertEquals(freetimeGamblingFlag(null), null);
   assertEquals(freetimeGamblingFlag([]), null);
});

Deno.test('betting, casino, e-sabong or game money: flagged', () => {
   assert(freetimeGamblingFlag(a('Online sabong with friends', 'No'))?.startsWith('🎰'));
   assert(freetimeGamblingFlag(a('Watching TV', 'Yes from Casino Plus sometimes'))?.includes('earns “Yes from Casino Plus sometimes”'));
   assert(freetimeGamblingFlag(a('Online games', 'Yes, from online games around 2k')));
   assert(freetimeGamblingFlag(a('Scrolling', 'minsan sa color game')));
   assert(freetimeGamblingFlag(a('Tongits', 'yes betting on BingoPlus')));
});

Deno.test('the flag blocks auto ✅', () => {
   const flags = plainRedFlags({ answers: a('Basketball', 'Yes, from online games') } as never);
   assert(flags.some((f) => f.startsWith('🎰 Betting / game money')));
   assertEquals(plainRedFlags({ answers: a('Basketball', 'No') } as never).some((f) => f.startsWith('🎰')), false);
});

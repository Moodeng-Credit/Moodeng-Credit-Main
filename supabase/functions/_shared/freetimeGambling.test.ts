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

Deno.test('a no at the start does not hide what comes after it', () => {
   for (const free of [
      'Nothing much, just online sabong',
      'Nothing much just online sabong',
      'Wala masyado, scatter lang minsan',
      'Wala masyado scatter lang minsan',
      'No hobbies. I play Casino Plus at night',
      'Hindi ako lumalabas pero nag color game ako',
      'Not really, sabong on weekends',
      'None, gambling with friends',
      'Tidak ada, cuma judi online'
   ])
      assert(freetimeGamblingFlag(a(free, 'No')), free);
   for (const earn of [
      'No but sometimes I win in BingoPlus',
      'Wala po, minsan sa scatter lang',
      'Yes from online casino',
      'No, but I won 500 in online games',
      'Not much, around 1k from games',
      'No. Only online games, 300 pesos a week'
   ])
      assert(freetimeGamblingFlag(a('Basketball', earn)), earn);
});

Deno.test('a real no stays clean', () => {
   for (const s of [
      'No',
      'Wala po',
      'No, I don’t do betting',
      'No. I do not play casino or bet',
      'I don’t do betting, casino or sabong',
      'I don’t do betting, casino, or sabong',
      'No betting, no casino, no sabong, just work',
      'Hindi po ako naglalaro ng scatter',
      'Wala po, hindi ako nagsusugal',
      'I never gamble',
      'No, just basketball with my kids',
      'Saya tidak judi'
   ]) {
      assertEquals(freetimeGamblingFlag(a(s, 'No')), null, s);
      assertEquals(freetimeGamblingFlag(a('Basketball', s)), null, s);
   }
   for (const s of [
      'No, I play online games only for fun',
      'No I don’t earn from online games',
      'Wala po, naglalaro lang ng games',
      'No, online games are just a hobby',
      'No, I play games 30 minutes a day',
      'No, games for fun, not for money'
   ])
      assertEquals(freetimeGamblingFlag(a('Mobile Legends', s)), null, s);
});

Deno.test('the flag blocks auto ✅', () => {
   const flags = plainRedFlags({ answers: a('Basketball', 'Yes, from online games') } as never);
   assert(flags.some((f) => f.startsWith('🎰 Betting / game money')));
   assertEquals(
      plainRedFlags({ answers: a('Basketball', 'No') } as never).some((f) => f.startsWith('🎰')),
      false
   );
});

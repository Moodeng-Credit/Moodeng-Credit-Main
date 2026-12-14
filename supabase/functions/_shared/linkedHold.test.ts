import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { holdLine, holdModeOf, strongLoansOf } from './linkedHold.ts';

Deno.test('hold mode: hold/on hold, off/false off, anything else observe', () => {
   assertEquals(holdModeOf('hold'), 'hold');
   assertEquals(holdModeOf('on'), 'hold');
   assertEquals(holdModeOf('off'), 'off');
   assertEquals(holdModeOf('false'), 'off');
   assertEquals(holdModeOf('observe'), 'observe');
   assertEquals(holdModeOf(null), 'observe');
   assertEquals(holdModeOf('typo'), 'observe');
});

Deno.test('strong loans: 1–10, default 2', () => {
   assertEquals(strongLoansOf('3'), 3);
   assertEquals(strongLoansOf(null), 2);
   assertEquals(strongLoansOf('0'), 2);
   assertEquals(strongLoansOf('abc'), 2);
   assertEquals(strongLoansOf('11'), 2);
});

Deno.test('hold line names the link and the record', () => {
   assertEquals(
      holdLine({ user_id: 'aaaaaaaa-1', username: 'first', via: ['same home internet'], funded: 1, on_time: 0, late: 0, overdue: false }),
      '@first — same home internet (1 loan, 0 repaid on time)'
   );
   assertEquals(
      holdLine({
         user_id: 'bbbbbbbb-2',
         username: null,
         via: ['same phone/device', 'same WhatsApp number'],
         funded: 3,
         on_time: 2,
         late: 1,
         overdue: true
      }),
      'bbbbbbbb — same phone/device, same WhatsApp number (3 loans, 2 repaid on time, 1 late, one past due now)'
   );
});

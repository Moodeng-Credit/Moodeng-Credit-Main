import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { amountOnLine, betWords, biggestBet, dayIn, isSmallBetting, mergeDays, sizeOfLines, smallBetsUnder, statementBet } from './betSize.ts';

Deno.test('the line: ₱1,000 unless the setting says otherwise; 0 switches it off', () => {
   assertEquals([null, '', 'not json', '{"mode":"on"}', '{"gambling_hold_under":-5}'].map((v) => smallBetsUnder(v)), [1000, 1000, 1000, 1000, 1000]);
   assertEquals([smallBetsUnder('{"gambling_hold_under":500}'), smallBetsUnder('{"gambling_hold_under":0}')], [500, 0]);
   assertEquals([0, 10, 999.99, 1000, 3098].map((php) => isSmallBetting({ php, open: 0 })), [true, true, true, false, false]);
   assertEquals([isSmallBetting(null), isSmallBetting({ php: 0, open: 10 }), isSmallBetting({ php: 10, open: 0 }, 0)], [true, true, false]);
});

Deno.test('a PDF line: the amount, never the balance after it; one number alone is not read', () => {
   assertEquals(amountOnLine('2026-12-06 02:21 PM Payment to Play Zone # 10.00 93.51'), 10);
   assertEquals(amountOnLine('Payment to Play Zone 1,200.00 93.51'), 1200);
   assertEquals(amountOnLine('Payment to Play Zone 93.51'), null);
   assertEquals(amountOnLine('Payment to Play Zone 1234567890123'), null);
});

Deno.test('what was bet: money won is not added, an overlap counts once, an unread amount stays unread', () => {
   const l = { line: 'Payment to Play Zone', amount: 50, dir: 'out', when: 'Dec 6 2:21 PM' };
   assertEquals(sizeOfLines([l, l, { ...l, when: 'Dec 6 2:30 PM' }]), { php: 100, open: 0 });
   assertEquals(sizeOfLines([l, { line: 'Received from Play Zone', amount: 900 }, { line: 'Play Zone', amount: 900, dir: 'in' }]), { php: 50, open: 0 });
   assertEquals(sizeOfLines([{ line: 'Payment to Play Zone' }, l]), { php: 50, open: 1 });
});

Deno.test('several papers: the biggest, never the sum; the words', () => {
   assertEquals(biggestBet([{ php: 80, open: 0 }, null, { php: 700, open: 1 }]), { php: 700, open: 1 });
   assertEquals(biggestBet([null]), null);
   assertEquals([betWords({ php: 80, open: 0 }), betWords({ php: 1200, open: 2 }), betWords({ php: 0, open: 3 }), betWords(null), betWords({ php: 0, open: 0 })], ['₱80', '₱1,200 or more (2 amounts not read)', 'amount not read', 'amount not read', 'only money back from it, no bets seen']);
});

Deno.test('a statement: its rows or its files, whichever is more; names with no amount are one amount not read', () => {
   assertEquals(statementBet({ bet_total_php: 1850, files: [] }), { php: 1850, open: 0 });
   assertEquals(statementBet({ bet_total_php: 100, files: [{ bet: { php: 1500, open: 0 } }, {}] }), { php: 1500, open: 0 });
   assertEquals(statementBet({ bet_total_php: null, files: [] }), { php: 0, open: 1 });
   assertEquals(statementBet({ bet_total_php: 100, page_capped: true, files: [] }), { php: 100, open: 1 });
});

Deno.test('the day of each bet: what a person accepted before is told from what is new', () => {
   assertEquals(dayIn('2026-12-09 02:21 PM Payment to Play Zone 200.00 93.51'), '2026-12-09');
   assertEquals(dayIn('Dec 9, 2026 2:21 PM'), '2026-12-09');
   assertEquals(dayIn('9 December 2026'), '2026-12-09');
   for (const no of ['12/09/2026', '2:21 PM', 'Dec 9', 'Feb 31, 2026', '2026-13-01', '', null]) assertEquals(dayIn(no), null, String(no));
   const read = sizeOfLines([
      { line: 'Payment to Play Zone', amount: 200, dir: 'out', when: 'Dec 9, 2026 2:21 PM' },
      { line: 'Payment to Play Zone', amount: 50, dir: 'out', when: 'Dec 9, 2026 5:00 PM' },
      { line: 'Payment to Play Zone', amount: 30, dir: 'out', when: null }
   ]);
   assertEquals(read, { php: 280, open: 0, days: [{ d: '2026-12-09', php: 250 }] });
   // The same history twice: a day counts once, at the most that was seen.
   assertEquals(mergeDays([read.days, [{ d: '2026-12-09', php: 200 }, { d: '2026-12-01', php: 5 }], null]), [
      { d: '2026-12-01', php: 5 },
      { d: '2026-12-09', php: 250 }
   ]);
   assertEquals(biggestBet([{ php: 100, open: 0, days: [{ d: '2026-12-01', php: 100 }] }, read])?.days?.length, 2);
   assertEquals(statementBet({ bet_total_php: 300, bet_by_day: [{ d: '2026-12-02', php: 300 }], files: [] }), { php: 300, open: 0, days: [{ d: '2026-12-02', php: 300 }] });
});

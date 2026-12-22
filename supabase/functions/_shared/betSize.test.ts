import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { amountOnLine, betWords, biggestBet, isSmallBetting, sizeOfLines, smallBetsUnder, statementBet } from './betSize.ts';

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

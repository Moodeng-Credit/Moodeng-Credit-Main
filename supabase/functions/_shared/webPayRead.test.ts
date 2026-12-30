// Invented people, shops and amounts only.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import type { Row } from './unnamedPays.ts';
import { type WebPayPaper, type WebPayPapers, webPayRead } from './webPayRead.ts';

const SITE = 'Sample Casino';
/** A line of the app's own list: no name. */
const app = (date: string, time: string, php: number, description = 'Online Payment - Web Pay'): Row => ({
   date,
   amount: -php,
   description,
   source_text: `${time} ${description} -${php.toFixed(2)}`
});
/** A line of GCash's PDF: who got it. */
const pdf = (date: string, time: string, php: number, to = SITE): Row => ({
   date,
   amount: -php,
   description: `Payment to ${to}`,
   source_text: `${date} ${time} Payment to ${to} 1234567890123 ${php.toFixed(2)} 10.20`,
   balance: 10.2
});
const paper = (rows: Row[], o: Partial<WebPayPaper> = {}): WebPayPaper => ({ type: 'gcash_history', holder: null, rows, ...o });
const read = (papers: WebPayPaper[], o: Partial<WebPayPapers> = {}) =>
   webPayRead({ papers, merchants: [SITE, 'Sample Bingo'], name: 'Andres Demo Reyes', betting: false, ...o });

Deno.test('no Web Pay anywhere: nothing to say', () => {
   assertEquals(read([]), null);
   assertEquals(read([paper([pdf('2026-11-01', '03:42 PM', 100)]), paper([])]), null);
   assertEquals(webPayRead({ papers: [{ type: null, holder: null, rows: null }, { type: null, holder: null, rows: [null, 'x'] as never }], merchants: [], name: null, betting: false }), null);
});

Deno.test('the PDF names the same payment, up to 3 minutes before the app: traced to the betting site', () => {
   const r = read([
      paper([app('2026-11-01', '3:43 PM', 100), app('2026-11-03', '8:43 PM', 50), app('2026-11-20', '9:00 AM', 75)]),
      paper([pdf('2026-11-01', '03:42 PM', 100), pdf('2026-11-03', '08:41 PM', 50, 'Sample Bingo'), pdf('2026-11-20', '11:00 AM', 75)])
   ])!;
   assertEquals([r.level, r.n, r.php], ['betting', 3, 225]);
   assertEquals([r.bet, r.other, r.open], [{ n: 2, php: 150 }, { n: 0, php: 0 }, { n: 1, php: 75 }]);
   assertEquals(r.names.map((x) => [x.name, x.n, x.bet]), [[SITE, 1, true], ['Sample Bingo', 1, true]]);
   assertEquals(r.pays, [
      { day: '2026-11-20', at: '09:00', php: 75, name: null, bet: false },
      { day: '2026-11-03', at: '20:43', php: 50, name: 'Sample Bingo', bet: true },
      { day: '2026-11-01', at: '15:43', php: 100, name: SITE, bet: true }
   ]);
   assertEquals(r.line, '2 of 3 “Web Pay” payments went to Sample Casino, Sample Bingo (₱150): another paper of theirs names the same payment. For 1 (₱75) we have no name.');
   assert(r.ask?.includes('PDF'));
});

Deno.test('across midnight the clock still fits', () => {
   assertEquals(read([paper([app('2026-11-02', '12:01 AM', 100)]), paper([pdf('2026-11-01', '11:59 PM', 100)])])!.level, 'betting');
});

Deno.test('another amount, 10 minutes off, no time printed: not the same payment', () => {
   for (const other of [pdf('2026-11-01', '03:42 PM', 101), pdf('2026-11-01', '03:32 PM', 100), pdf('2026-11-01', '03:50 PM', 100), pdf('2026-11-02', '03:42 PM', 100)])
      assertEquals(read([paper([app('2026-11-01', '3:43 PM', 100)]), paper([other])])!.bet.n, 0);
   assertEquals(read([paper([{ ...app('2026-11-01', '', 100) }]), paper([pdf('2026-11-01', '03:42 PM', 100)])])!.bet.n, 0);
});

Deno.test('a named line on the same screenshot is another payment', () => {
   assertEquals(read([paper([app('2026-11-01', '3:43 PM', 100), pdf('2026-11-01', '03:42 PM', 100)])])!.bet.n, 0);
});

Deno.test('one named line explains one payment, not two', () => {
   const two = [app('2026-11-01', '3:43 PM', 100), app('2026-11-01', '3:44 PM', 100)];
   assertEquals(read([paper(two), paper([pdf('2026-11-01', '03:43 PM', 100)])])!.bet.n, 1);
   assertEquals(read([paper(two), paper([pdf('2026-11-01', '03:42 PM', 100), pdf('2026-11-01', '03:43 PM', 100)])])!.bet.n, 2);
});

Deno.test('a shop explains it: not betting; a transfer or a bank line does not', () => {
   const web = paper([app('2026-11-01', '3:43 PM', 100)]);
   const shop = read([web, paper([pdf('2026-11-01', '03:42 PM', 100, 'SAMPLE BAKERY')])])!;
   assertEquals([shop.level, shop.other, shop.ask, shop.week], ['named', { n: 1, php: 100 }, null, null]);
   assertEquals(shop.line, 'The one “Web Pay” payment went to SAMPLE BAKERY, not to a betting site.');
   const both = read([paper([app('2026-11-01', '3:43 PM', 100), app('2026-11-02', '3:43 PM', 50)]), paper([pdf('2026-11-01', '03:42 PM', 100, 'SAMPLE BAKERY'), pdf('2026-11-02', '03:42 PM', 50, 'SAMPLE BAKERY')])])!;
   assertEquals(both.line, 'Both “Web Pay” payments went to SAMPLE BAKERY, not to a betting site.');
   const transfer = { ...pdf('2026-11-01', '03:42 PM', 100), description: 'Transfer to a friend', source_text: '2026-11-01 03:42 PM Transfer to a friend 100.00' };
   assertEquals(read([web, paper([transfer])])!.open.n, 1);
   // The bank's side of the cash-in, a minute before.
   assertEquals(read([web, paper([pdf('2026-11-01', '03:42 PM', 100, 'GCash Wallet')], { type: 'bank_statement' })])!.open.n, 1);
   // A line that is a payment and still names nobody.
   assertEquals(read([web, paper([pdf('2026-11-01', '03:42 PM', 100, 'Bancnet P2M Send')])])!.open.n, 1);
});

Deno.test('two names fit equally well: not said', () => {
   const r = read([paper([app('2026-11-01', '3:43 PM', 100)]), paper([pdf('2026-11-01', '03:42 PM', 100), pdf('2026-11-01', '03:42 PM', 100, 'SAMPLE BAKERY')])])!;
   assertEquals([r.bet.n, r.other.n, r.open.n], [0, 0, 1]);
});

Deno.test('the same payments on several screenshots, or a paper kept twice, count once', () => {
   const lines = [app('2026-11-01', '3:43 PM', 100), app('2026-11-02', '3:43 PM', 100)];
   const named = paper([pdf('2026-11-01', '03:42 PM', 100)]);
   const r = read([paper(lines), paper(lines.slice(1)), paper(lines), named, named])!;
   assertEquals([r.n, r.bet.n, r.open.n], [2, 1, 1]);
});

Deno.test('one a day: maybe from three in 7 days, likely with betting by name elsewhere, few under that', () => {
   const daily = ['2026-11-01', '2026-11-04', '2026-11-07'].map((d) => paper([app(d, '8:00 PM', 50)]));
   const maybe = read(daily)!;
   assertEquals([maybe.level, maybe.week], ['maybe', { from: '2026-11-01', to: '2026-11-07', n: 3, php: 150 }]);
   assertEquals(maybe.line, '“Web Pay” payments with no name, again and again: 3 payments from 1 Nov to 7 Nov (₱150). Betting sites are often paid this way, but it is not proven.');
   assertEquals(read([...daily, paper([pdf('2026-10-01', '01:00 PM', 20)])])!.level, 'likely');
   assertEquals(read(daily, { betting: true })!.level, 'likely');
   const few = read([...daily.slice(0, 2), paper([app('2026-11-08', '8:00 PM', 50)])], { betting: true })!;
   assertEquals([few.level, few.week, few.ask], ['few', null, null]);
});

Deno.test('a history in another person’s name is left out', () => {
   const other = paper([pdf('2026-11-01', '03:42 PM', 100)], { holder: 'Lucia Sample Santos' });
   assertEquals(read([paper([app('2026-11-01', '3:43 PM', 100)]), other])!.bet.n, 0);
   assertEquals(read([paper([app('2026-11-01', '3:43 PM', 100)], { holder: 'Lucia Sample Santos' })]), null);
});

import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   agentItems,
   agreed,
   askedWords,
   clockOf,
   type HistoryDoc,
   type HistoryRow,
   isAgentLink,
   notAgentFiles,
   paymentWords,
   pickPayments,
   picksIn,
   type SiteRow,
   siteRows
} from './agentProof.ts';

const SITES = ['Play Zone', 'ArionPlay', 'Casino Plus', 'Casino'];
/** A made-up history: [day, time, words, amount], the running balance is worked out. */
const history = (id: string, list: Array<[string, string, string, number]>, start = 1000): HistoryDoc => {
   let left = start;
   const rows: HistoryRow[] = list.map(([date, time, description, amount]) => {
      left = Math.round((left + amount) * 100) / 100;
      return {
         date,
         amount,
         balance: left,
         description,
         source_text: `${date} ${time} ${description} 0001112223334 ${Math.abs(amount).toFixed(2)} ${left.toFixed(2)}`
      };
   });
   return { id, rows };
};
const DOC = history('a', [
   ['2026-11-20', '09:00 AM', 'Received GCash from Player One', 500],
   ['2026-11-20', '09:10 AM', 'Payment to Play Zone', -500],
   ['2026-11-20', '10:10 AM', 'Payment to Play Zone', -100],
   ['2026-11-21', '01:15 PM', 'Payment to Casino Plus', -300],
   ['2026-11-22', '02:14 PM', 'Payment to ArionPlay', -250],
   ['2026-11-22', '08:00 PM', 'Received GCash from ARIONPLAY Withdraw', 900],
   ['2026-11-23', '08:00 PM', 'Payment to Casino Store', -999],
   ['2026-11-24', '08:00 PM', 'Payment to ArionPlay', -50]
]);

const rowsOf = (...docs: HistoryDoc[]): SiteRow[] => docs.flatMap((d) => siteRows(d, SITES));

Deno.test('the biggest payment of each day, oldest first, and the money that came back', () => {
   const p = pickPayments(rowsOf(DOC));
   assertEquals(
      p.paid.map((x) => paymentWords(x, 'paid')),
      ['₱500 to Play Zone, Nov 20, 9:10 AM', '₱300 to Casino Plus, Nov 21, 1:15 PM', '₱250 to ArionPlay, Nov 22, 2:14 PM']
   );
   assertEquals(
      p.back.map((x) => paymentWords(x, 'back')),
      ['₱900 from ArionPlay, Nov 22, 8:00 PM']
   );
});

Deno.test('the same history sent twice counts once, also when one copy shows no time', () => {
   const copy = { id: 'b', rows: DOC.rows!.map((r) => ({ ...r, source_text: r.source_text!.replace(/ \d\d:\d\d [AP]M/, '') })) };
   assertEquals(pickPayments(rowsOf(copy, DOC)), pickPayments(rowsOf(DOC)));
});

Deno.test('a row whose amount or day is not what is printed on it is left out', () => {
   const off = [
      {
         date: '2026-11-20',
         amount: -70,
         balance: null,
         description: 'Payment to ArionPlay',
         source_text: '2026-11-20 09:00 AM Payment to ArionPlay 170.00'
      },
      {
         date: '2026-11-20',
         amount: -80,
         balance: null,
         description: 'Payment to ArionPlay',
         source_text: '2026-11-21 09:00 AM Payment to ArionPlay 80.00'
      }
   ];
   assertEquals(rowsOf({ id: 'y', rows: off }), []);
});

const pay = (day: string, at: string | null, who: string, php: number, way: 'in' | 'out' = 'out'): SiteRow => ({ php, who, day, at, way });
Deno.test('only what two different looks agree on counts', () => {
   const real = pay('2026-11-23', '13:55', 'Casino Plus', 120);
   // Made up by the first reader, with balances that add up: the others do not see it.
   const madeUp = pay('2026-11-24', '15:59', 'Casino Plus', 120);
   const day = pay('2026-11-25', '10:02', 'Play Zone', 260);
   const reads = (saved: SiteRow[], whole: SiteRow[], big: SiteRow[]) => [
      { by: 'saved', rows: saved },
      { by: 'whole', rows: whole },
      { by: 'big', rows: big }
   ];
   const sure = (...r: Parameters<typeof reads>) => pickPayments(agreed(reads(...r)));
   assertEquals(sure([real, madeUp], [real], [real]).paid.length, 1);
   assertEquals(sure([madeUp], [], []), { paid: [], back: [] });
   // Read wrong by the first one, right by the two others: the right one is asked about.
   const wrong = { ...day, day: '2026-11-26', at: '10:07' };
   assertEquals(sure([wrong], [day], [day]).paid, [{ php: 260, who: 'Play Zone', day: '2026-11-25', at: '10:02' }]);
   // Another minute, amount, day, site or direction is another payment.
   for (const other of [{ at: '10:07' }, { php: 250 }, { day: '2026-11-26' }, { who: 'ArionPlay' }, { way: 'in' as const }])
      assertEquals(sure([], [day], [{ ...day, ...other }]), { paid: [], back: [] });
   // The same kind of look twice is not enough.
   assertEquals(
      agreed([
         { by: 'whole', rows: [day] },
         { by: 'whole', rows: [day] }
      ]),
      []
   );
   // One of them saw no time: the payment is there, the time is not sure.
   assertEquals(sure([], [day], [{ ...day, at: null }]).paid, [{ php: 260, who: 'Play Zone', day: '2026-11-25', at: null }]);
   // "PlayZone" and "Play Zone" are both on our list.
   assertEquals(sure([], [day], [{ ...day, who: 'PlayZone' }]).paid.length, 1);
});

Deno.test('the asks: no casino money = nothing to ask; no payouts = that ask is left out', () => {
   assertEquals(agentItems({ paid: [], back: [] }), null);
   const { paid, back } = pickPayments(rowsOf(DOC));
   assertEquals(
      agentItems({ paid, back })!.map((i) => i.id),
      ['bet_business', 'agent_payouts', 'agent_page', 'agent_account']
   );
   assertEquals(
      agentItems({ paid, back: [] })!.map((i) => i.id),
      ['bet_business', 'agent_page', 'agent_account']
   );
   assertEquals(
      agentItems({ paid: [], back })!.map((i) => i.id),
      ['agent_payouts', 'agent_page', 'agent_account']
   );
   // The database cuts at 140 and 200.
   assert(agentItems({ paid, back })!.every((i) => i.label.length <= 140 && i.hint.length <= 200));
   assertEquals(picksIn(agentItems({ paid, back })), { paid, back });
   assertStringIncludes(askedWords({ paid, back }), 'receipts for 3 casino payments and 1 payout we picked');
});

Deno.test('which link it is, and what the automatic betting check may see', () => {
   const items = agentItems(pickPayments(rowsOf(DOC)))!;
   assert(isAgentLink(items));
   assert(!isAgentLink([{ id: 'bet_business' }]));
   const files = [{ item: 'bet_business' }, { item: 'agent_page' }, { item: 'papers_history' }, { item: 'something' }];
   assertEquals(notAgentFiles([...items, { id: 'papers_history', kind: 'proof' }], files), [{ item: 'papers_history' }]);
   assertEquals(notAgentFiles([{ id: 'bet_business', kind: 'proof' }], files.slice(0, 1)), []);
   assertEquals(notAgentFiles([{ id: 'wallet', kind: 'proof' }], [{ item: 'wallet' }, { item: 'something' }]).length, 2);
});

Deno.test('times as they are printed', () => {
   assertEquals(['02:14 PM', '12:05 AM', '12:05 PM', '14:14', '2:14pm', '13:00 PM', 'no time'].map(clockOf), [
      '14:14',
      '00:05',
      '12:05',
      '14:14',
      '14:14',
      null,
      null
   ]);
});

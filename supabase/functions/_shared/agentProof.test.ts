import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   agentItems,
   askedWords,
   clockOf,
   type HistoryDoc,
   type HistoryRow,
   isAgentLink,
   notAgentFiles,
   paymentWords,
   pickPayments,
   picksIn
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

Deno.test('the biggest payment of each day, oldest first, and the money that came back', () => {
   const p = pickPayments([DOC], SITES);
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
   assertEquals(pickPayments([copy, DOC], SITES), pickPayments([DOC], SITES));
});

Deno.test('a row that was read wrong is never asked about', () => {
   const rows = DOC.rows!.map((r, i) => (i === 1 ? { ...r, amount: -5000, source_text: r.source_text!.replace('500.00', '5000.00') } : r));
   const p = pickPayments([{ id: 'x', rows }], SITES);
   assert(!p.paid.some((x) => x.php === 5000), 'the balance does not add up');
   // The amount or the day is not what is printed.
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
   assertEquals(pickPayments([{ id: 'y', rows: off }], SITES), { paid: [], back: [] });
});

Deno.test('single screenshots without a balance are used only when there is nothing better', () => {
   const shot = {
      id: 's',
      rows: [
         {
            date: '2026-12-01',
            amount: -80,
            balance: null,
            description: 'Your payment to Play Zone',
            source_text: 'Dec 1, 2026 Your payment of P 80.00 to Play Zone'
         }
      ]
   };
   assertEquals(pickPayments([shot], SITES).paid, [{ php: 80, who: 'Play Zone', day: '2026-12-01', at: null }]);
   assert(!pickPayments([shot, DOC], SITES).paid.some((p) => p.php === 80));
});

Deno.test('the asks: no casino money = nothing to ask; no payouts = that ask is left out', () => {
   assertEquals(agentItems({ paid: [], back: [] }), null);
   const { paid, back } = pickPayments([DOC], SITES);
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
   const items = agentItems(pickPayments([DOC], SITES))!;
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

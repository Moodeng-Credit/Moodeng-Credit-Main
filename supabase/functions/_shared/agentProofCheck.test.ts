import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { agentItems, type HistoryDoc, type HistoryRow, pickPayments, siteRows } from './agentProof.ts';
import { agentRead, inHistory, matchPicks, readAgentProof, readSeen, type SeenPayment, splitAgent } from './agentProofCheck.ts';

// Made-up people and payments only.
const history = (id: string, list: Array<[string, string, string, number]>): HistoryDoc => {
   let left = 1000;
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
   ['2026-11-18', '09:00 AM', 'Payment to Store', -10],
   ['2026-11-20', '09:00 AM', 'Received GCash from Player One', 500],
   ['2026-11-20', '09:10 AM', 'Payment to Play Zone', -500],
   ['2026-11-21', '12:55 PM', 'Received GCash from Player Two', 310],
   ['2026-11-21', '01:15 PM', 'Payment to Casino Plus', -300],
   ['2026-11-22', '02:14 PM', 'Payment to ArionPlay', -250],
   ['2026-11-22', '08:00 PM', 'Received GCash from ARIONPLAY Withdraw', 900],
   ['2026-11-22', '08:20 PM', 'Sent GCash to Player One', -880],
   ['2026-11-25', '08:00 PM', 'Payment to Store', -5]
]);
const PICKED = pickPayments(siteRows(DOC, ['Play Zone', 'Casino Plus', 'ArionPlay']));
const ITEMS = agentItems(PICKED)!;
const pay = (o: Partial<SeenPayment>): SeenPayment => ({
   file: 1,
   php: 500,
   day: '2026-11-20',
   at: '09:00',
   from: 'PL**R O.',
   to: null,
   ref: null,
   ...o
});
const GOOD = [
   pay({}),
   pay({ file: 2, php: 310, day: '2026-11-21', at: '12:55', from: 'Player Two' }),
   pay({ file: 3, php: 880, day: '2026-11-22', at: '20:21', from: null, to: 'Player One' })
];
const FILES = [
   { item: 'bet_business', n: 1 },
   { item: 'bet_business', n: 2 },
   { item: 'agent_payouts', n: 3 },
   { item: 'agent_page', n: 4 },
   { item: 'agent_account', n: 5 }
];
const SCREENS = [
   {
      file: 4,
      what: 'agent_page' as const,
      site: 'Luckyhippo.example',
      name: 'ana_agent',
      earned: '₱3,200 in November',
      says: '12 players'
   },
   { file: 5, what: 'account' as const, site: 'Luckyhippo.example', name: '…4567', earned: null, says: null }
];
const read = (payments: SeenPayment[], over: Partial<Parameters<typeof agentRead>[0]> = {}) =>
   agentRead({
      items: ITEMS,
      answers: null,
      files: FILES,
      seen: { payments, screens: SCREENS },
      docs: [DOC],
      theirName: 'Ana Maria Cruz',
      ...over
   });

Deno.test('receipts that fit, and one payment without: said one by one, asked for in one sentence', () => {
   const r = read(GOOD);
   assertStringIncludes(r.lines[0], '2 of 3 casino payments we picked');
   assertStringIncludes(r.lines[0], '1 of 1 payout: passed on');
   assertEquals(
      r.checks!.map((c) => c.tone),
      ['good', 'good', 'warn', 'good', 'note', 'note']
   );
   assertStringIncludes(
      r.checks![0].text,
      '₱500 to Play Zone, Nov 20, 9:10 AM: a receipt of ₱500 on Nov 20, 9:00 AM from a player, and that money is in their own history too'
   );
   assertStringIncludes(r.checks![2].text, '₱250 to ArionPlay');
   const asks = r.checks!.flatMap((c) => c.ask ?? []);
   assertEquals(asks.length, 1);
   assertStringIncludes(asks[0], 'Please send the GCash receipt for: ₱250 to ArionPlay, Nov 22, 2:14 PM.');
   assertEquals(r.worry, 'some');
   assertStringIncludes(r.checks![4].text, '₱3,200 in November');
});

Deno.test('a receipt from their own name, or for money that never came in: said, and red', () => {
   const own = read([pay({ from: 'Ana Maria Cruz' })]);
   assertStringIncludes(own.checks![0].text, 'from their own name, not a player');
   assertEquals(own.worry, 'serious');
   // Nov 21 is inside a history we read well, and no ₱305 came in.
   const made = read([pay({ php: 305, day: '2026-11-21', at: '13:00', from: 'Somebody Else' })]);
   assertStringIncludes(made.checks!.find((c) => c.text.includes('Casino Plus'))!.text, 'that money is not in their own history');
   assertEquals(made.worry, 'serious');
   // Stars in a name hide who it is: that is not "their own name".
   assertEquals(matchPicks(PICKED.paid, 'paid', [pay({ from: 'AN* MA*** C.' })], [DOC], 'Ana Maria Cruz')[0].state, 'shown');
});

Deno.test('time and amount must fit: after the payment, days before, or another amount is not proof', () => {
   const one = (o: Partial<SeenPayment>) => matchPicks([PICKED.paid[0]], 'paid', [pay(o)], [], null)[0].state;
   assertEquals(one({ at: '09:12' }), 'shown', 'two phones, two minutes apart');
   assertEquals(one({ at: '11:00' }), 'none');
   assertEquals(one({ day: '2026-11-17' }), 'none');
   assertEquals(one({ day: '2026-11-19', at: '21:00' }), 'shown');
   assertEquals(one({ php: 200 }), 'other_amount');
   assertEquals(one({ day: null }), 'none');
   // No clock on the receipt: the same day or the day before.
   assertEquals(one({ at: null }), 'shown');
});

Deno.test('two players loaded in one go; one receipt never explains two payments', () => {
   const two = matchPicks([PICKED.paid[0]], 'paid', [pay({ php: 300 }), pay({ php: 200, at: '09:05' })], [], null)[0];
   assertEquals([two.state, two.by.length], ['shown', 2]);
   const twice = { ...PICKED.paid[0], at: '09:30' };
   assertEquals(
      matchPicks([PICKED.paid[0], twice], 'paid', [pay({})], [], null).map((r) => r.state),
      ['shown', 'none']
   );
});

Deno.test('"not in their history" only when a history we read well covers that day', () => {
   assertEquals(inHistory(pay({}), 'paid', [DOC]), 'yes');
   assertEquals(inHistory(pay({ php: 77, day: '2026-11-21' }), 'paid', [DOC]), 'no');
   assertEquals(inHistory(pay({ php: 77, day: '2026-12-20' }), 'paid', [DOC]), 'unknown');
   assertEquals(inHistory(pay({ php: 77, day: '2026-11-18' }), 'paid', [DOC]), 'unknown', 'the first day can be cut off');
   const broken = { id: 'b', rows: DOC.rows!.map((r, i) => (i % 2 ? { ...r, balance: 1 } : r)) };
   assertEquals(inHistory(pay({ php: 77, day: '2026-11-21' }), 'paid', [broken]), 'unknown');
   // The reference number is enough.
   assertEquals(inHistory(pay({ php: 1, day: null, ref: '0001112223334' }), 'paid', [DOC]), 'yes');
});

Deno.test('they say they can not send it: their words, and nothing is asked again', () => {
   const r = read([], { answers: { bet_business: { missing: true, text: 'my players paid cash' } }, files: FILES.slice(3) });
   assertStringIncludes(r.checks![0].text, 'No receipts for the 3 casino payments we picked. They say: “my players paid cash”');
   assertEquals(r.checks!.flatMap((c) => c.ask ?? []).length, 1, 'only the payout');
   assertStringIncludes(r.checks!.find((c) => c.ask)!.ask!, '₱900 from ArionPlay');
   assertEquals(r.worry, 'some');
});

Deno.test('a page that is not an agent page is said', () => {
   const r = read(GOOD, { seen: { payments: GOOD, screens: [{ ...SCREENS[0], what: 'chat', earned: null, says: 'a group chat' }] } });
   assertStringIncludes(r.checks!.map((c) => c.text).join('\n'), 'does not look like one');
   assertStringIncludes(r.checks!.map((c) => c.text).join('\n'), 'No account page that we can read');
});

Deno.test('what the AI copied, cleaned: long numbers are cut on the page of the site', () => {
   const s = readSeen(
      {
         payments: [
            { file: 1, amount: '₱1,250.00', date: '2026-11-22', time: '2:02 PM', from: 'null', ref: '1234 567 890123' },
            { amount: 0 }
         ],
         screens: [{ file: 2, what: 'x', name: '0917 555 0123' }]
      },
      8
   )!;
   assertEquals(s.payments, [{ file: 9, php: 1250, day: '2026-11-22', at: '14:02', from: null, to: null, ref: '1234567890123' }]);
   assertEquals([s.screens[0].what, s.screens[0].name, s.screens[0].file], ['other', '…0123', 10]);
   assertEquals(readSeen({ a: 1 }), null);
   assertEquals(readSeen('no'), null);
});

Deno.test('a payslip the team added goes to the usual read, the rest stays here', () => {
   const row = {
      items: [...ITEMS, { id: 'work', kind: 'proof' }, { id: 'ai_1_q1', kind: 'question' }],
      files: [{ item: 'work' }, { item: 'agent_page' }]
   };
   const { agent, rest } = splitAgent(row);
   assertEquals([(agent.files as unknown[]).length, (rest!.items as unknown[]).length, (rest!.files as unknown[]).length], [1, 2, 1]);
   assertEquals(splitAgent({ items: ITEMS, files: [] }).rest, null);
});

Deno.test('the whole read: files are numbered over two calls, a file that will not open is said', async () => {
   const svc = {
      rpc: () => Promise.resolve({ data: { docs: [DOC], merchants: [], ask: false }, error: null }),
      from: () => {
         const q: Record<string, unknown> = {};
         for (const k of ['select', 'eq', 'not', 'is', 'order', 'limit', 'neq', 'in']) q[k] = () => q;
         q.maybeSingle = () => Promise.resolve({ data: null, error: null });
         return q;
      },
      storage: {
         from: () => ({ download: (p: string) => Promise.resolve({ data: p === 'gone' ? null : new Blob([new Uint8Array([1, 2, 3])]) }) })
      }
   };
   const file = (item: string, path: string) => ({ item, path, name: path, mime: 'image/jpeg', size: 3 });
   const files = [
      ...Array.from({ length: 8 }, (_, i) => file('bet_business', `p${i}`)),
      file('agent_payouts', 'out'),
      file('agent_page', 'gone')
   ];
   let calls = 0;
   const r = await readAgentProof(
      svc as never,
      { user_id: 'u', items: ITEMS, answers: {}, files },
      {
         ask: (parts) => {
            calls++;
            return Promise.resolve(
               parts.length > 4
                  ? { payments: [{ file: 1, amount: 500, date: '2026-11-20', time: '9:00 AM', from: 'Player One' }], screens: [] }
                  : { payments: [{ file: 1, amount: 880, date: '2026-11-22', time: '8:20 PM', to: 'Player One' }], screens: [] }
            );
         }
      }
   );
   assertEquals(calls, 2);
   assertStringIncludes(r!.lines[0], '1 of 3 casino payments');
   assertStringIncludes(r!.lines[0], '1 of 1 payout');
   assert(r!.checks!.some((c) => c.text.includes('Not read: gone')));
   const none = await readAgentProof(
      svc as never,
      { user_id: 'u', items: ITEMS, answers: {}, files },
      { ask: () => Promise.reject(new Error('down')) }
   );
   assertEquals(none, null);
});

Deno.test('a receipt whose file says an AI made or redrew it: red, first, and a worry', async () => {
   const stamped = new TextEncoder().encode('PNG trainedAlgorithmicMedia Created by Google Generative AI');
   const q: Record<string, unknown> = { maybeSingle: () => Promise.resolve({ data: null, error: null }) };
   for (const k of ['select', 'eq', 'not', 'is', 'order', 'limit', 'neq', 'in']) q[k] = () => q;
   const svc = {
      rpc: () => Promise.resolve({ data: { docs: [DOC], merchants: [], ask: false }, error: null }),
      from: () => q,
      storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([stamped]) }) }) }
   };
   const r = await readAgentProof(
      svc as never,
      { user_id: 'u', items: ITEMS, answers: {}, files: [{ item: 'agent_payouts', path: 'out', name: 'out', mime: 'image/jpeg', size: 3 }] },
      { ask: () => Promise.resolve({ payments: [{ file: 1, amount: 880, date: '2026-11-22', time: '8:20 PM', to: 'Player One' }], screens: [] }) }
   );
   assertEquals([r!.checks![0].red, r!.worry === 'none'], [true, false]);
   assertStringIncludes(r!.checks![0].text, 'says an AI made or redrew it');
});

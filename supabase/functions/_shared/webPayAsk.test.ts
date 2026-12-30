// Invented people and amounts only.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import { listOf } from './agentProof.ts';
import { nameOf } from './askMissing.ts';
import {
   type DocRow,
   hasNamedBets,
   isEnough,
   pickWebPay,
   type ScanRow,
   type UserRow,
   webPayItem,
   webPayPapers,
   webPaysOf,
   whoToAsk
} from './webPayAsk.ts';
import { webMaybeDetail, webRuns } from './webPays.ts';

const NOW = Date.parse('2026-12-20T04:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const row = (date: string, time: string, amount: number, description = 'Online Payment - Web Pay') => ({
   date,
   amount,
   description,
   source_text: `${description} ${time} ${amount.toFixed(2)}`
});
const day = (d: string, amounts: number[]) => amounts.map((a, i) => row(d, `8:${10 + i} PM`, -a));
const five = day('2026-12-17', [100, 1200, 50, 300, 75]);
const pay = (php: number, at: string | null, d = '2026-12-17') => ({ php, who: 'Web Pay', day: d, at });

Deno.test('what the link asks for: with the payments, and with only the day', () => {
   assertEquals(webPayItem('2026-12-17', [pay(1200, '20:11')]), {
      id: 'web_pay_screen',
      kind: 'proof',
      label: 'Screenshot of one Web Pay payment',
      hint: 'Your GCash history shows online payments (“Web Pay”) but not who got the money. Open one of the payments below in your GCash app and send a screenshot of it.',
      list: [pay(1200, '20:11')]
   });
   assertEquals(webPayItem('2026-12-17', []), {
      id: 'web_pay_screen',
      kind: 'proof',
      label: 'Screenshot of one Web Pay payment',
      hint: 'Your GCash history shows online payments (“Web Pay”) on Dec 17 but not who got the money. Open one of them in your GCash app and send a screenshot of it.'
   });
});

Deno.test('the words never name betting, fit what is saved, and can be asked again', () => {
   for (let m = 1; m <= 12; m++) {
      const d = `2026-${String(m).padStart(2, '0')}-09`;
      for (const item of [webPayItem(d, []), webPayItem(d, [pay(5, null, d)])]) {
         const text = `${item.label} ${item.hint}`;
         assert(!/gambl|casino|\bbets?\b|betting|sabong|bingo|slot|lotto|games?|gaming/i.test(text), text);
         assert(!/undefined|NaN|null/.test(text), text);
         assert(item.hint.length <= 200 && item.label.length >= 3 && item.label.length <= 70 && !item.label.includes('?'));
         // askMissing.ts: null for an id that is not a paper, or a label it can't use.
         assertEquals(nameOf(item), '“Screenshot of one Web Pay payment”');
      }
   }
});

Deno.test('the payments of that day: largest first, five at most, not a named one, not one that came back', () => {
   const rows = [...five, row('2026-12-18', '9:00 PM', -5000), row('2026-12-17', '9:00 PM', -9000, 'Payment to Sample Store')];
   const list = webPaysOf(rows, '2026-12-17');
   assertEquals(list, [pay(1200, '20:11'), pay(300, '20:13'), pay(100, '20:10'), pay(75, '20:14'), pay(50, '20:12')]);
   assertEquals(listOf({ list }), list); // the page shows them all
   assertEquals(
      webPaysOf(day('2026-12-17', [1, 2, 3, 4, 5, 6, 7]), '2026-12-17').map((p) => p.php),
      [7, 6, 5, 4, 3]
   );
   assertEquals(webPaysOf([...five, row('2026-12-17', '9:30 PM', 1200, 'Reversal')], '2026-12-17')[0].php, 300);
   assertEquals(webPaysOf([{ ...five[0], source_text: 'Online Payment - Web Pay 100.00' }], '2026-12-17'), [pay(100, null)]);
   assertEquals(webPaysOf(null, '2026-12-17'), []);
});

Deno.test('the day with the most payments, then the most money; saved runs have no payments to list', () => {
   const big = day('2026-12-16', [2000, 2000, 2000]);
   const rows = [...big, ...five];
   const pick = pickWebPay([{ rows, runs: webRuns(rows) }]);
   assertEquals([pick?.run, pick?.item.list?.length], [{ d: '2026-12-17', n: 5, php: 1725 }, 5]);
   const two = [...big, ...day('2026-12-15', [10, 20, 30])];
   assertEquals(pickWebPay([{ rows: two, runs: webRuns(two) }])?.run.d, '2026-12-16');
   // Another paper shows more of that day, and its lines were not kept.
   const more = pickWebPay([
      { rows, runs: webRuns(rows) },
      { rows: null, runs: [{ d: '2026-12-17', n: 7, php: 1900 }] }
   ]);
   assertEquals([more?.run.n, more?.item.list], [7, undefined]);
   assertEquals(pickWebPay([]), null);
});

const flag = { code: 'gambling_maybe', severity: 'orange', detail: webMaybeDetail(webRuns(five)) };
const doc = (o: Partial<DocRow> = {}): DocRow => ({
   user_id: 'a',
   status: 'done',
   decision: null,
   created_at: ago(1),
   flags: [flag],
   transactions: five,
   ...o
});
const scan = (o: Partial<ScanRow> = {}): ScanRow => ({
   user_id: 'b',
   origin: 'intake_card',
   created_at: ago(1),
   web_pays: [{ d: '2026-12-17', n: 4, php: 400 }],
   ...o
});

Deno.test('which papers count', () => {
   const users = (docs: DocRow[], scans: ScanRow[] = []) => [...webPayPapers(docs, scans, NOW).keys()];
   assertEquals(users([doc({ created_at: ago(2) })], [scan()]), ['b', 'a']);
   assertEquals(users([doc({ decision: 'approved' })]), ['a']);
   for (const o of [
      { created_at: ago(8) },
      { decision: 'declined' },
      { status: 'reading' },
      { user_id: null },
      { flags: null },
      { flags: [{ ...flag, detail: 'Something else' }] },
      { transactions: null }
   ])
      assertEquals(users([doc(o)]), [], JSON.stringify(Object.keys(o)));
   for (const o of [{ created_at: ago(8) }, { user_id: null }, { web_pays: null }, { web_pays: 'odd' }, { origin: 'income_doc' }])
      assertEquals(users([], [scan(o)]), [], JSON.stringify(o));
});

Deno.test('who can be asked', () => {
   const papers = webPayPapers([doc()], [], NOW);
   const user = (o: Partial<UserRow> = {}): UserRow => ({
      id: 'a',
      is_test: false,
      market: 'PH',
      account_status: 'active',
      loan_access_status: null,
      blocked_for_good_at: null,
      ghosted_at: null,
      messenger_psid: 'chat-a',
      ...o
   });
   const ask = (users: UserRow[], skip: string[] = []) => whoToAsk(papers, users, new Set(skip)).asks.length;
   for (const o of [{}, { loan_access_status: 'approved' }, { messenger_psid: null }, { market: null }]) assertEquals(ask([user(o)]), 1);
   for (const o of [
      { loan_access_status: 'rejected' },
      { blocked_for_good_at: ago(3) },
      { ghosted_at: ago(3) },
      { is_test: true },
      { market: 'ID' },
      { account_status: 'banned' }
   ])
      assertEquals(ask([user(o)]), 0, JSON.stringify(o));
   assertEquals(ask([]), 0);
   assertEquals(ask([user()], ['a']), 0);
});

Deno.test('only a red flag is betting by name', () => {
   assert(hasNamedBets([{ code: 'gambling', severity: 'red' }]));
   assert(!hasNamedBets([{ code: 'gambling', severity: 'orange' }, flag]));
   assert(!hasNamedBets(null));
});

Deno.test('only more than small change: ₱1,000 on all such days of one paper together', () => {
   const run = (d: string, php: number) => ({ d, n: 3, php });
   assert(!isEnough({ runs: [] }));
   assert(!isEnough({ runs: [run('2026-12-17', 999)] }));
   assert(!isEnough({ runs: [run('2026-12-17', 999.99)] }));
   assert(isEnough({ runs: [run('2026-12-17', 1000)] }));
   assert(isEnough({ runs: [run('2026-12-15', 333.4), run('2026-12-16', 333.3), run('2026-12-17', 333.3)] }));
});

Deno.test('small change is left out and counted; two small papers are not added up', () => {
   const user: UserRow = {
      id: 'b',
      is_test: false,
      market: 'PH',
      account_status: 'active',
      loan_access_status: null,
      blocked_for_good_at: null,
      ghosted_at: null,
      messenger_psid: null
   };
   const who = (scans: ScanRow[]) => {
      const r = whoToAsk(webPayPapers([], scans, NOW), [user], new Set());
      return [r.asks.map((a) => a.run.d), r.small];
   };
   const small = scan({ web_pays: [{ d: '2026-12-16', n: 9, php: 600 }] });
   const enough = scan({ web_pays: [{ d: '2026-12-17', n: 3, php: 1000 }] });
   assertEquals(who([small]), [[], 1]);
   assertEquals(who([small, small]), [[], 1]);
   assertEquals(who([small, enough]), [['2026-12-17'], 0]);
});

Deno.test('one a day for a week: the team is told (webPays.ts), but nobody gets a link for it', () => {
   const rows = ['2026-12-15', '2026-12-16', '2026-12-17'].map((d) => row(d, '8:00 PM', -500));
   assertEquals(webRuns(rows), [{ d: '2026-12-15', to: '2026-12-17', n: 3, php: 1500 }]);
   const scan = { user_id: 'u1', origin: 'statement', created_at: '2026-12-18T00:00:00Z', web_pays: webRuns(rows) };
   assertEquals(webPayPapers([], [scan], Date.parse('2026-12-19')).size, 0);
});

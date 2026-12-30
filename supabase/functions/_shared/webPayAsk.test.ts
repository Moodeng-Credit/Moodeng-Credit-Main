// Invented people and amounts only.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import { nameOf } from './askMissing.ts';
import { itemTakes, paperOf } from './stillNeeded.ts';
import { type DocRow, hasNamedBets, pickWebPay, type ScanRow, type UserRow, webPayItem, webPayPapers, whoToAsk } from './webPayAsk.ts';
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

const RUN = { from: '2026-12-15', to: '2026-12-17' };
Deno.test('what the link asks for: the PDF, in fixed words that never name betting and fit what is saved', () => {
   const item = webPayItem(RUN);
   assertEquals(item, {
      id: 'web_pay_pdf',
      kind: 'proof',
      label: 'Your GCash history as a PDF, last 30 days',
      hint: 'Some payments in your GCash screenshots do not show who got the money. The PDF from GCash does. In GCash: Transactions, then Request transaction history. GCash emails it to you.',
      run: RUN
   });
   assert(!/gambl|casino|\bbets?\b|betting|sabong|bingo|slot|lotto|games?|gaming|web pay/i.test(`${item.label} ${item.hint}`));
   assert(item.hint.length <= 200 && item.label.length <= 70 && !item.label.includes('?'));
   assertEquals(nameOf(item), '“Your GCash history as a PDF, last 30 days”');
});

Deno.test('it is a history row, for the GCash only', () => {
   assertEquals(paperOf(webPayItem(RUN)), 'papers_history');
   assertEquals((['gcash', 'maya', 'bank', null] as const).map((a) => itemTakes('web_pay_pdf', a)), [true, false, false, true]);
});

Deno.test('the run with the most payments, and the days of all of them', () => {
   const rows = [...day('2026-12-16', [2000, 2000, 2000]), ...five];
   const pick = pickWebPay([{ runs: webRuns(rows), from: 'income' }]);
   assertEquals([pick?.run, pick?.paper, pick?.item.run], [{ d: '2026-12-17', n: 5, php: 1725 }, 'income', { from: '2026-12-16', to: '2026-12-17' }]);
   // Another paper shows more of that day.
   const more = pickWebPay([
      { runs: webRuns(rows), from: 'income' },
      { runs: [{ d: '2026-12-17', n: 7, php: 1900 }], from: 'read' }
   ]);
   assertEquals([more?.run.n, more?.paper], [7, 'read']);
   const week = pickWebPay([{ runs: [{ d: '2026-12-12', to: '2026-12-17', n: 3, php: 60 }], from: 'read' }]);
   assertEquals(week?.item.run, { from: '2026-12-12', to: '2026-12-17' });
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
   const ask = (users: UserRow[], skip: string[] = []) => whoToAsk(papers, users, new Set(skip)).length;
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

const OPEN: UserRow = {
   id: 'b',
   is_test: false,
   market: 'PH',
   account_status: 'active',
   loan_access_status: null,
   blocked_for_good_at: null,
   ghosted_at: null,
   messenger_psid: null
};
const runsAsked = (scans: ScanRow[]) => whoToAsk(webPayPapers([], scans, NOW), [OPEN], new Set()).map((a) => a.run.d);

Deno.test('any amount, and one a day for a week too', () => {
   assertEquals(runsAsked([scan({ web_pays: [{ d: '2026-12-16', n: 3, php: 30 }] })]), ['2026-12-16']);
   const rows = ['2026-12-15', '2026-12-16', '2026-12-17'].map((d) => row(d, '8:00 PM', -50));
   assertEquals(webRuns(rows), [{ d: '2026-12-15', to: '2026-12-17', n: 3, php: 150 }]);
   assertEquals(runsAsked([scan({ web_pays: webRuns(rows) })]), ['2026-12-15']);
   assertEquals(whoToAsk(webPayPapers([doc({ transactions: rows })], [], NOW), [{ ...OPEN, id: 'a' }], new Set())[0].item.run, RUN);
   // Two are not a run.
   assertEquals(runsAsked([scan({ web_pays: [{ d: '2026-12-16', n: 2, php: 5000 }] })]), []);
});

Deno.test('a run the PDF of the last 30 days would not show is left out', () => {
   const at = (d: string) => runsAsked([scan({ web_pays: [{ d, n: 5, php: 500 }] })]);
   assertEquals([at('2026-11-25'), at('2026-11-24')], [['2026-11-25'], []]);
   // The older one of two does not pull the days back.
   const both = scan({ web_pays: [{ d: '2026-11-01', n: 9, php: 900 }, { d: '2026-12-16', n: 3, php: 300 }] });
   assertEquals(whoToAsk(webPayPapers([], [both], NOW), [OPEN], new Set())[0].item.run, { from: '2026-12-16', to: '2026-12-16' });
});

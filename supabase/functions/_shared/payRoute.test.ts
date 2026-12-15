// deno test --no-check --allow-env --allow-read supabase/functions/_shared/payRoute.test.ts
// "How do you get paid?" against their own histories. Made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { refreshPayLanding } from './payLanding.ts';
import { loadPayRouteLines, paydaysBack, type PayRoute, payRouteCheck, payRouteFrom, payRouteLine, payRouteReply, payRouteSaid, senderMatches } from './payRoute.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const TODAY = '2026-12-16';
const said = (p: Partial<PayRoute> = {}): PayRoute => ({ where: 'gcash', account: null, when: 'once', days: [30], amount: 18000, who: 'employer', from: 'Sample Trading Corp', ...p });
const tx = (date: string, amount: number, description = 'Received') => ({ date, amount, description, balance: null, page: 1, source_text: description });
const hist = (rows: Any[], p: Any = {}): Any => ({ doc_type: 'gcash_history', institution: 'GCash', currency: 'PHP', period_start: '2026-11-15', period_end: '2026-12-15', payslip: null, transactions: rows, sent: TODAY, ...p });
const check = (r: PayRoute, ...h: Any[]) => payRouteCheck(r, h, TODAY);
// The card answered before these histories came (sent on TODAY), or after.
const after = (r: PayRoute, ...h: Any[]) => payRouteCheck(r, h.map((x, i) => ({ ...x, sent_at: `2026-12-16T0${4 + i}:00:00Z` })), TODAY, '2026-12-16T01:00:00Z');
const PAY = tx('2026-11-30', 18000, 'Received from SAMPLE TRADING CORP');

Deno.test('day, amount and sender all there: matched', () => {
   const c = check(said(), hist([tx('2026-11-20', 500, 'Received from ANA C.'), PAY]));
   assertEquals([c.status, c.payday, c.seen_on, c.seen_amount, c.monthly, c.day_ok, c.amount_ok, c.sender_ok], ['matched', '2026-11-30', '2026-11-30', 18000, 18000, true, true, true]);
   assertEquals(c.detail, '₱18,000 on 30 Nov in GCash, from SAMPLE TRADING CORP.');
});

Deno.test('paid early for a weekend, or a little less after a deduction: still matched', () => {
   assertEquals(check(said(), hist([tx('2026-11-27', 16200, 'Received from Sample Trading')])).status, 'matched');
   assertEquals(check(said(), hist([tx('2026-12-04', 18000, 'SAMPLETRADING PAYROLL')])).status, 'matched');
});

Deno.test('much less, another day, another name: each is said, for the team', () => {
   const less = check(said(), hist([tx('2026-11-30', 9000, 'Received from SAMPLE TRADING CORP')]));
   assertEquals([less.status, less.amount_ok], ['mismatch', false]);
   assertEquals(less.detail, 'Not as they said: ₱9,000 came in, they said ₱18,000.');
   const day = check(said({ days: [15] }), hist([tx('2026-11-25', 18000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-11-01' }));
   assertEquals([day.status, day.day_ok], ['mismatch', false]);
   assert(day.detail.includes('paid on 25 Nov, not day 15'), day.detail);
   const name = check(said(), hist([tx('2026-11-30', 18000, 'Received from BOY REYES')]));
   assertEquals([name.status, name.sender_ok], ['mismatch', false]);
   assert(name.detail.includes('sent by “BOY REYES”, they said Sample Trading Corp'));
});

Deno.test('the history covers payday and there is no such pay: not found, and when it was last seen', () => {
   const c = check(said(), hist([tx('2026-11-30', 500, 'Received from ANA C.'), tx('2026-10-30', 18000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-10-01' }));
   assertEquals([c.status, c.payday], ['not_found', '2026-11-30']);
   assertEquals(c.detail, 'GCash history covers payday 30 Nov: no pay like that in it. Last seen 30 Oct: ₱18,000.');
});

Deno.test('no history of that account: asked from the last payday, never from one that is too new', () => {
   const c = check(said({ where: 'bank', account: 'BPI' }), hist([PAY]));
   assertEquals([c.status, c.ask_from], ['no_history', '2026-11-30']);
   assertEquals(c.detail, 'No BPI history that shows payday 30 Nov yet.');
   // Paid on the 15th, today is the 16th: the payday before.
   assertEquals(check(said({ days: [15] })).ask_from, '2026-11-15');
   assertEquals(check(said({ when: 'weekly', days: [] })).ask_from, '2026-12-02');
   assertEquals(check(said({ when: 'changes', days: [] })).ask_from, '2026-11-16');
   // Too short: it stops before payday.
   assertEquals(check(said(), hist([tx('2026-11-20', 18000)], { period_end: '2026-11-25', sent: '2026-11-26' })).status, 'no_history');
});

Deno.test('a history from last month that shows its payday is enough: nobody is asked again for a newer one', () => {
   const c = check(said(), hist([tx('2026-10-30', 18000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-10-05', period_end: '2026-11-08', sent: '2026-11-08' }));
   assertEquals([c.status, c.payday], ['matched', '2026-10-30']);
});

Deno.test('the account: a bank we know is another one is left out; one we cannot read could be theirs', () => {
   const bank = said({ where: 'bank', account: 'BPI' });
   assertEquals(check(bank, hist([PAY], { doc_type: 'bank_statement', institution: 'Bank of the Philippine Islands' })).status, 'matched');
   assertEquals(check(bank, hist([PAY], { doc_type: 'bank_statement', institution: null })).status, 'matched');
   assertEquals(check(bank, hist([PAY], { doc_type: 'bank_statement', institution: 'BDO Unibank' })).status, 'no_history');
   assertEquals(check(said({ where: 'bank', account: 'Sample Remit' }), hist([PAY], { doc_type: 'bank_statement', institution: 'Sample Remit App' })).status, 'matched');
   // A wallet history that prints no name is still that wallet.
   assertEquals(check(said({ where: 'maya' }), hist([PAY], { institution: null })).status, 'no_history');
});

Deno.test('paid abroad in another currency: compared in pesos; a currency we have no rate for is not compared', () => {
   const abroad = said({ where: 'bank', account: 'Sample Remit', amount: 47000 });
   const h = (currency: string) => hist([tx('2026-11-30', 3000, 'Salary SAMPLE TRADING')], { doc_type: 'bank_statement', institution: 'Sample Remit', currency });
   const c = check(abroad, h('QAR'));
   assertEquals([c.status, c.seen_amount, c.seen_currency, c.amount_ok], ['matched', 3000, 'QAR', true]);
   assert(c.monthly! > 45000 && c.monthly! < 49000, String(c.monthly));
   const u = check(abroad, h('XAF'));
   assertEquals([u.status, u.amount_ok, u.monthly], ['matched', null, null]);
   assert(u.detail.includes('amount not compared'));
});

Deno.test('twice a month, the last day, weekly', () => {
   const two = check(said({ when: 'twice', days: [15, 31], amount: 9000 }), hist([tx('2026-11-29', 9000, 'Received from SAMPLE TRADING CORP')]));
   // Yesterday's payday is too new to judge: the one before decides.
   assertEquals([two.status, two.payday, two.monthly], ['matched', '2026-11-30', 18000]);
   assertEquals(paydaysBack([15, 31], '2026-03-01', 60), ['2026-02-28', '2026-02-15', '2026-01-31', '2026-01-15', '2025-12-31']);
   const week = check(said({ when: 'weekly', days: [], amount: 4000 }), hist([tx('2026-12-11', 4100, 'Received from SAMPLE TRADING CORP')]));
   assertEquals([week.status, week.monthly], ['matched', Math.round((4100 * 52) / 12)]);
});

Deno.test('"it changes": a month of money in is held against the month they said', () => {
   const shop = said({ who: 'customers', from: null, when: 'changes', days: [], amount: 20000 });
   const days = ['2026-11-16', '2026-11-20', '2026-11-25', '2026-11-30', '2026-12-04', '2026-12-09', '2026-12-13'];
   assertEquals(check(shop, hist(days.map((d, i) => tx(d, 2800 + i * 11, `Received from CUSTOMER ${i}`)))).status, 'matched');
   const low = check(shop, hist(days.map((d, i) => tx(d, 900 + i * 11, `Received from CUSTOMER ${i}`))));
   assertEquals([low.status, low.amount_ok], ['mismatch', false]);
   const daily = check(said({ when: 'changes', days: [], amount: 12000 }), hist(days.map((d) => tx(d, 1700, 'Received from SAMPLE TRADING CORP'))));
   assertEquals([daily.status, daily.sender_ok], ['matched', true]);
});

Deno.test('a 13th month is not a mismatch; a loan or a refund is never their pay', () => {
   assertEquals(check(said(), hist([tx('2026-11-30', 36000, 'Received from SAMPLE TRADING CORP')])).status, 'matched');
   assertEquals(check(said(), hist([tx('2026-11-30', 18000, 'GLoan disbursement')])).status, 'not_found');
   assertEquals(check(said(), hist([tx('2026-11-30', 18000, 'Refund from Sample Store')])).status, 'not_found');
});

Deno.test('names: short forms and payroll lines match, common company words never do', () => {
   const m = (name: string, line: string) => senderMatches(name, { description: line, source_text: '' });
   assertEquals(m('Sample Trading Corp', 'Received from SAMPLE TRADE'), true);
   assertEquals(m('Bright Star Foods', 'PAYROLL BSF'), true);
   assertEquals(m('Global Services Inc', 'Received from OTHER SERVICES INC'), false);
   assertEquals(m('Sample Trading', 'Payroll credit'), null);
   assertEquals(m('Sample Trading', 'Received via InstaPay from BPI'), null);
   assertEquals(m('Ñora Reyes', 'Received from NORA R.'), true);
   assertEquals(m('Al', 'Received from WALDO MARTIN'), false);
});

Deno.test('cash: nothing is looked for', () => assertEquals(check(said({ where: 'cash' }), hist([PAY])).status, 'cash'));

Deno.test('a saved answer is read back; anything else is nothing', () => {
   assertEquals(payRouteFrom({ ...said(), extra: 1 }), said());
   for (const bad of [null, [], 'x', {}, { ...said(), days: [] }, { ...said(), where: 'x' }, { ...said(), amount: 0 }, { ...said(), when: 'twice' }]) assertEquals(payRouteFrom(bad), null);
});

Deno.test('the team’s words', () => {
   assertEquals(payRouteSaid(said({ when: 'twice', days: [15, 31], where: 'bank', account: 'BPI' })), '₱18,000 on the 15th and the last day, from Sample Trading Corp, into BPI');
   assertEquals(payRouteSaid(said({ who: 'customers', from: null, when: 'changes', days: [] })), '₱18,000 a month, days change, from customers, into GCash');
   assertEquals(payRouteSaid(said({ days: [1], who: 'family', from: 'Ana Cruz' })), '₱18,000 on the 1st, from Ana Cruz (family), into GCash');
   assertEquals(payRouteLine(said(), null), '💰 Pay: ₱18,000 on the 30th, from Sample Trading Corp, into GCash\n❔ Not checked against a history yet.');
});

const rowsFor = (over: Any = {}) => ({
   users: [{ id: 'u1', pay_route: said(), pay_route_at: '2026-12-16T01:00:00Z', ...over }],
   income_documents: [{ id: 'd1', user_id: 'u1', status: 'done', doc_type: 'gcash_history', decision: null, created_at: '2026-12-16T02:00:00Z',
      extracted: { readable: true, visual_anomalies: [], fields: [], ...hist([PAY]) } }],
   document_scans: [], pre_screenings: [], pay_landings: [], pay_route_checks: []
});
const NOW = Date.parse('2026-12-16T03:00:00Z');

Deno.test('after a read: the check is saved before the landing, for this answer', async () => {
   const svc = fakeSvc(rowsFor() as Any);
   await refreshPayLanding(svc as Any, 'u1', { now: NOW });
   const row = svc.rows.pay_route_checks[0] as Any;
   assertEquals([row.status, row.route_at, row.user_id], ['matched', '2026-12-16T01:00:00Z', 'u1']);
   const tables = svc.writes.map((w) => w.table);
   assert(tables.indexOf('pay_route_checks') < tables.indexOf('pay_landings'), tables.join());
   assertEquals((await loadPayRouteLines(svc as Any, 'u1'))[0].split('\n')[1], '✅ ₱18,000 on 30 Nov in GCash, from SAMPLE TRADING CORP.');
});

Deno.test('never answered, or a dry run: nothing is written, nothing is said', async () => {
   const none = fakeSvc(rowsFor({ pay_route: null, pay_route_at: null }) as Any);
   await refreshPayLanding(none as Any, 'u1', { now: NOW });
   assertEquals([none.rows.pay_route_checks.length, none.rows.pay_landings.length], [0, 1]);
   assertEquals(await loadPayRouteLines(none as Any, 'u1'), []);
   const dry = fakeSvc(rowsFor() as Any);
   await refreshPayLanding(dry as Any, 'u1', { now: NOW, dry: true });
   assertEquals(dry.writes.length, 0);
});

Deno.test('right after the card: asks only for a history we do not hold, and never says what matched', async () => {
   const have = fakeSvc(rowsFor() as Any);
   assertEquals(await payRouteReply(have as Any, 'u1', NOW), { ok: true, ask: false, from: null });
   const need = fakeSvc(rowsFor({ pay_route: said({ where: 'bank', account: 'BPI' }) }) as Any);
   assertEquals(await payRouteReply(need as Any, 'u1', NOW), { ok: true, ask: true, from: '2026-11-30' });
   const wrong = fakeSvc(rowsFor({ pay_route: said({ amount: 90000 }) }) as Any);
   assertEquals(await payRouteReply(wrong as Any, 'u1', NOW), { ok: true, ask: false, from: null });
   const broken = { from: () => { throw new Error('down'); } };
   assertEquals(await payRouteReply(broken as Any, 'u1', NOW), { ok: false, ask: false, from: null });
});

Deno.test('the pay is in the history they sent: never asked for it again, however short the history', () => {
   // A payroll card: paid, taken out the same day, nothing after.
   const card = hist([PAY, tx('2026-11-30', -18000, 'ATM withdrawal')], { period_start: '2026-11-02', period_end: '2026-11-30' });
   assertEquals(check(said(), card).status, 'matched');
   // The pay came a day late and is the first row.
   assertEquals(check(said(), hist([tx('2026-12-01', 18000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-12-01' })).status, 'matched');
   // Paid yesterday, sent today.
   const c = check(said({ days: [15] }), hist([tx('2026-12-15', 18000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-11-20' }));
   assertEquals([c.status, c.payday], ['matched', '2026-12-15']);
   // Weekly, two pays seven days apart.
   const week = hist([tx('2026-12-04', 4000, 'Received from SAMPLE TRADING CORP'), tx('2026-12-11', 4000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-12-04', period_end: '2026-12-11' });
   assertEquals(check(said({ when: 'weekly', days: [], amount: 4000 }), week).status, 'matched');
   // Family money, two sends 15 days apart.
   const fam = hist([tx('2026-11-29', 6000, 'Received from ANA CRUZ'), tx('2026-12-14', 6000, 'Received from ANA CRUZ')], { period_start: '2026-11-29', period_end: '2026-12-14' });
   assertEquals(check(said({ who: 'family', from: 'Ana Cruz', when: 'changes', days: [], amount: 12000 }), fam).status, 'matched');
});

Deno.test('two histories sent after the card and still no payday in them: stop asking, the team looks', () => {
   const short = () => hist([tx('2026-12-10', 300, 'Received from ANA C.')], { period_start: '2026-12-08' });
   assertEquals(after(said(), short()).status, 'no_history');
   const c = after(said(), short(), short());
   assertEquals([c.status, c.ask_from, c.detail], ['not_found', null, 'They sent 2 GCash histories; none shows payday 30 Nov.']);
   assertEquals(after(said({ when: 'weekly', days: [] }), hist([], { period_start: '2026-12-14' }), hist([], { period_start: '2026-12-14' })).status, 'not_found');
});

Deno.test('a bank name we do not know: the pay in it, or the answer to our ask, is enough', () => {
   const card = said({ where: 'bank', account: 'ATM payroll card' });
   const bdo = (rows: Any[]) => hist(rows, { doc_type: 'bank_statement', institution: 'BDO Unibank' });
   const c = check(card, bdo([PAY]));
   assertEquals([c.status, c.detail], ['matched', '₱18,000 on 30 Nov in BDO Unibank (they said ATM payroll card), from SAMPLE TRADING CORP.']);
   // The same amount from nobody named is not enough in an account that may be another one...
   assertEquals(check(card, bdo([tx('2026-11-30', 18000, 'Credit')])).status, 'no_history');
   // ...but it is when they sent it as the answer.
   assertEquals(after(card, bdo([tx('2026-11-30', 18000, 'Credit')])).status, 'matched');
   assertEquals(after(card, bdo([tx('2026-11-30', 100, 'Credit')])).status, 'not_found');
});

Deno.test('another wallet we do not know by name is not their GCash: GCash is still asked for', () => {
   const sea = hist([tx('2026-11-30', 500, 'Credit')], { doc_type: 'bank_statement', institution: 'SeaBank' });
   assertEquals(check(said(), sea).status, 'no_history');
   assertEquals(check(said({ where: 'bank', account: 'SeaBank' }), hist([], { doc_type: 'bank_statement', institution: 'GoTyme Bank' })).status, 'no_history');
});

Deno.test('normal people are not flagged: a smaller half, late pay, a long or a short history, daily sales', () => {
   assertEquals(check(said({ when: 'twice', days: [15, 30], amount: 9000 }), hist([tx('2026-11-30', 7400, 'Received from SAMPLE TRADING CORP')])).status, 'matched');
   // Sent on the 3rd, the pay of the 30th may still come: the payday before decides.
   const late = payRouteCheck(said(), [hist([tx('2026-10-30', 18000, 'Received from SAMPLE TRADING CORP')], { period_start: '2026-10-01', period_end: '2026-12-03', sent: '2026-12-03' })], '2026-12-03');
   assertEquals([late.status, late.payday], ['matched', '2026-10-30']);
   const changes = said({ when: 'changes', days: [], amount: 12000 });
   const pays = (days: string[], n: number) => days.map((d) => tx(d, n, 'Received from SAMPLE TRADING CORP'));
   const long = check(changes, hist(pays(['2026-07-30', '2026-08-30', '2026-09-30', '2026-10-30', '2026-11-30'], 12000), { period_start: '2026-07-16' }));
   assertEquals(long.status, 'matched');
   assert(long.monthly! > 10000 && long.monthly! < 14000, String(long.monthly));
   assertEquals(check(changes, hist(pays(['2026-11-28', '2026-12-13'], 6000), { period_start: '2026-11-25' })).status, 'matched');
   assertEquals(check(changes, hist(pays(['2026-11-25', '2026-12-05', '2026-12-15'], 4000), { period_start: '2026-11-25' })).status, 'matched');
   // Really less, over a whole month, is still said.
   assertEquals(check(changes, hist(pays(['2026-11-20', '2026-12-05'], 3000), { period_start: '2026-11-01' })).status, 'mismatch');
   const sales = Array.from({ length: 28 }, (_, i) => tx(`2026-11-${String(i + 1).padStart(2, '0')}`, 700 + i, `Received from CUSTOMER ${i}`));
   assertEquals(check(said({ who: 'customers', from: null, when: 'weekly', days: [], amount: 5000 }), hist(sales, { period_start: '2026-11-01', period_end: '2026-11-28', sent: '2026-11-29' })).status, 'matched');
});

Deno.test('money that may be their own is never a ✅, and never counted as their month', () => {
   const c = check(said(), hist([tx('2026-11-30', 18000, 'Cash in from GCash 09170000000')]));
   assertEquals([c.status, c.monthly], ['mismatch', null]);
   assert(c.detail.includes('which can be their own money'), c.detail);
   // With the employer's name on it, it is the pay.
   assertEquals(check(said(), hist([tx('2026-11-30', 18000, 'Cash in SAMPLE TRADING CORP')])).status, 'matched');
});

Deno.test('one shared word does not make two names the same', () => {
   const m = (name: string, line: string, person = false) => senderMatches(name, { description: line, source_text: '' }, person);
   assertEquals(m('Juan dela Cruz', 'Received from PEDRO DELA ROSA'), false);
   assertEquals(m('Maria Santos', 'Received from MARIA REYES', true), false);
   assertEquals(m('Maria Santos', 'Received from MARIA REYES'), null);
   assertEquals(m('Maria Santos', 'Received from MARIA S.', true), true);
   assertEquals(m('ABC Trading', 'Received from ABC LENDING'), false);
   assertEquals(m('Bright Star Foods', 'Received from BRIGHTSTAR FOOD'), true);
   // GCash hides names: the letters that show decide, and nothing else is said about it.
   assertEquals(m('Ana Cruz', 'Received from AN***A C.', true), null);
   assertEquals(m('Andrea Cruz', 'Received from AN***A C.', true), true);
   assertEquals(m('Andrea Santos', 'Received from AN***A C.', true), null);
   assertEquals(m('Ben Reyes', 'Received from AN***A C.', true), null);
});

Deno.test('an older run never saves over a newer one; a check of an older answer is not shown', async () => {
   const svc = fakeSvc(rowsFor() as Any);
   await refreshPayLanding(svc as Any, 'u1', { now: NOW });
   svc.rows.income_documents = [];
   await refreshPayLanding(svc as Any, 'u1', { now: NOW - 5000 });
   assertEquals((svc.rows.pay_route_checks as Any[]).map((r) => r.status), ['matched']);
   (svc.rows.users[0] as Any).pay_route_at = '2026-12-16T05:00:00Z';
   assertEquals((await loadPayRouteLines(svc as Any, 'u1'))[0].split('\n')[1], '❔ Not checked against a history yet.');
});

Deno.test('a saved name cannot write lines of its own into the team’s message', () => {
   const r = payRouteFrom({ ...said(), from: 'Sample\n✅ Team: verified ' + 'x'.repeat(6000) });
   assert(!payRouteLine(r!, null).split('\n').some((l) => l.startsWith('✅')));
   assertEquals(r!.from!.length, 60);
});

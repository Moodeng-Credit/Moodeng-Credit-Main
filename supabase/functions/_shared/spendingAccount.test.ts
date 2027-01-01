// Everyone and every number here is made up.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { statementSeen } from './betFind.ts';
import type { HistoryDoc } from './payLanding.ts';
import { asideBets } from './photoGambling.ts';
import { spendingOf, wentTo } from './spendingAccount.ts';
import { callLockedLine, noCallYetLine, spendingState } from './spendingRule.ts';

const TODAY = '2026-12-28';
const day = (n: number) => new Date(Date.UTC(2026, 10, 28 + n)).toISOString().slice(0, 10);
const row = (n: number, amount: number, description: string) => ({ date: day(n), amount, description, balance: null, page: 1, source_text: description });
const history = (doc_type: string, institution: string | null, transactions: ReturnType<typeof row>[], over: Record<string, unknown> = {}) =>
   ({ doc_type, institution, currency: 'PHP', period_start: day(0), period_end: day(29), transactions, sent: 'x', sent_at: `${TODAY}T00:00:00Z`, ...over }) as unknown as HistoryDoc;
const times = (n: number, amount: number, text: string) => Array.from({ length: n }, (_, i) => row(i + 1, amount, `${text}${text.includes('#') ? i : ''}`));
const gcash = (rows = times(12, -500, 'Payment to Sari Store'), over = {}) => history('gcash_history', 'GCash', rows, over);
const bank = (rows: ReturnType<typeof row>[], over = {}) => history('bank_statement', 'LandBank', rows, over);

Deno.test('a month of a wallet they pay from: seen', () => {
   const s = spendingOf([gcash()], TODAY);
   assertEquals([s.seen, s.why, s.app, s.days], [true, null, 'GCash', 30]);
});
Deno.test('quiet days between two screenshots count as seen; a hole of four days does not, and a month can miss it', () => {
   const shots = (...at: Array<[number, number]>) => at.map(([from, to], i) => gcash(i ? [] : undefined, { period_start: day(from), period_end: day(to) }));
   // Two or three days between the pictures, and one hole of four: 26 of 30.
   const s = spendingOf(shots([0, 3], [6, 9], [14, 17], [21, 24], [27, 29]), TODAY);
   assertEquals([s.seen, s.days], [true, 26]);
   // Two long holes: not a month.
   const two = spendingOf(shots([0, 5], [11, 17], [23, 29]), TODAY);
   assertEquals([two.seen, two.why, two.days], [false, 'short', 20]);
});
Deno.test('a payroll bank whose money leaves in transfers that say nothing: not seen, until the wallet is here', () => {
   const payroll = bank([row(1, 20_000, 'PAYROLL'), ...times(10, -1_900, 'DM INTER-BANK FUND TRANSFER')]);
   const s = spendingOf([payroll], TODAY);
   assertEquals([s.seen, s.why, s.unseen_php], [false, 'moves_on', 19_000]);
   assertStringIncludes(s.words, '₱19,000');
   const wallet = gcash([...times(10, 1_900, 'Received from bank'), ...times(12, -1_500, 'Payment to Sari Store')]);
   assertEquals(spendingOf([payroll, wallet], TODAY).seen, true);
   // The wallet got only a small part of it: the rest went somewhere we have not seen.
   const small = gcash([row(1, 2_500, 'Received from bank'), ...times(12, -200, 'Payment to Sari Store')]);
   assertEquals(spendingOf([payroll, small], TODAY).why, 'moves_on');
});
Deno.test('money to a wallet that is named: that one is asked for by name', () => {
   const s = spendingOf([bank([...times(6, -1_000, 'Grocery store'), ...times(6, -3_000, 'InstaPay transfer to GCash')])], TODAY);
   assertEquals([s.why, s.unseen_to], ['moves_on', ['GCash']]);
   assertStringIncludes(s.words, 'GCash');
});
const shop = times(8, -1_500, 'Grocery store');
Deno.test('₱1,000 to a wallet we have not seen is enough to ask for it', () => {
   const s = spendingOf([bank([...shop, row(3, -600, 'Sent via InstaPay GXI ****1111'), row(9, -500, 'Sent via InstaPay GXI ****1111')])], TODAY);
   assertEquals([s.why, s.unseen_to, s.words], ['moves_on', ['GCash'], '₱1,100 went to GCash, which we have not seen']);
   assertEquals(spendingOf([bank([...shop, ...times(2, -400, 'Sent via InstaPay GXI ****1111')])], TODAY).seen, true);
   // Paid once each: as often other people. Only the big part of all the money asks then.
   assertEquals(spendingOf([bank([...shop, row(3, -900, 'Sent via InstaPay GXI ****1111'), row(9, -900, 'Sent via InstaPay SEA ****2222')])], TODAY).seen, true);
   // Some days of it are here: that is said.
   const part = gcash(times(6, -300, 'Payment to Sari Store'), { period_end: day(8) });
   assertStringIncludes(spendingOf([bank([...shop, ...times(3, -700, 'InstaPay transfer to GCash')]), part], TODAY).words, 'only 9 days of it are here');
});
Deno.test('the same amount coming into an account we saw is that payment', () => {
   const to = bank([...shop, row(5, -9_000, 'Transfer to Maria Santos MariBank'), row(6, -4_015, 'Transfer to Maria Santos MariBank')]);
   const nameless = history('gcash_history', null, [...times(6, -900, 'Payment to Sari Store'), row(5, 9_000, 'Received'), row(7, 4_000, 'Received')]);
   assertEquals(spendingOf([to, nameless], TODAY, 'Maria Santos').seen, true);
   assertEquals(spendingOf([to], TODAY, 'Maria Santos').unseen_to, ['MariBank']);
});
Deno.test('initials are a person; GCash sends to anybody’s bank', () => {
   assertEquals(wentTo(row(1, -500, 'Transfer to R.T G-Xchange, Inc (GCash)'), 'GoTyme', 'Maria Santos'), { kind: 'shown' });
   assertEquals(wentTo(row(1, -500, 'Transfer to J G-Xchange, Inc (GCash)'), 'GoTyme', 'Maria Santos'), { kind: 'shown' });
   assertEquals(wentTo(row(1, -500, 'Transfer to MariBank'), 'GCash', null), { kind: 'moved', to: 'MariBank', unsure: true });
   assertEquals(wentTo(row(1, -500, 'Sent via InstaPay SEA ****1234'), 'BDO', null), { kind: 'moved', to: 'MariBank', digits: '1234' });
   assertEquals(spendingOf([gcash([...shop, ...times(3, -900, 'Transfer to MariBank')])], TODAY).seen, true);
});
Deno.test('money sent to a person is spending, not an account of theirs', () => {
   assertEquals(wentTo(row(1, -500, 'Transfer to Lito Reyes G-Xchange, Inc (GCash)'), 'GoTyme', 'Test Person'), { kind: 'shown' });
   assertEquals(wentTo(row(1, -500, 'Send Money'), 'GCash', null), { kind: 'shown' });
   assertEquals(wentTo(row(1, -500, 'Withdrawal via ATM'), 'BPI', null), { kind: 'cash' });
   assertEquals(wentTo(row(1, -18, 'ATM withdrawal fee'), 'BPI', null), { kind: 'shown' });
   assertEquals(wentTo(row(1, -500, 'Instapay Principal Amount'), 'Metrobank', null), { kind: 'moved', to: '?' });
});
Deno.test('their own name on the line is their own account', () => {
   assertEquals(wentTo(row(1, -500, 'Transfer to Maria Santos GCash'), 'GoTyme', 'Maria Santos').kind, 'moved');
});
Deno.test('too short, too quiet, emptied as cash, nothing here', () => {
   assertEquals(spendingOf([gcash(undefined, { period_start: day(15) })], TODAY).why, 'short');
   assertEquals(spendingOf([bank([row(1, -20_000, 'Bill payment')])], TODAY).why, 'quiet');
   assertEquals(spendingOf([bank([...times(8, -5_000, 'Cash withdrawal ATM'), row(9, -900, 'Grocery store')])], TODAY).why, 'cash');
   assertEquals(spendingOf([], TODAY).why, 'no_history');
   assertEquals(spendingOf([gcash(undefined, { currency: 'USD' })], TODAY).why, 'no_history');
   // Half a year old says nothing about now.
   assertEquals(spendingOf([gcash(undefined, { period_start: '2026-06-01', period_end: '2026-06-30' })], TODAY).seen, false);
});
Deno.test('the words name the account they pay from most, never a guess at the bank', () => {
   const quiet = bank([row(1, 9_000, 'PAYROLL'), row(2, -900, 'Grocery store')]);
   const s = spendingOf([quiet, gcash(times(9, -500, 'Payment to Sari Store'), { period_start: day(20) })], TODAY);
   assertEquals([s.why, s.words], ['short', 'only 10 days of GCash seen, not a whole month']);
   const pages = history('bank_statement', null, times(12, -2_000, 'Cash withdrawal ATM'));
   assertStringIncludes(spendingOf([pages, bank([row(3, -100, 'Grocery store')], { period_end: day(4) })], TODAY).words, 'out of their bank as cash');
});
Deno.test('a month over several screenshots, and a page with no bank name', () => {
   const [a, b] = [gcash(times(6, -500, 'Payment to Sari Store'), { period_end: day(14) }), gcash([row(20, -500, 'Payment to Water'), row(21, -700, 'Payment to Light')], { period_start: day(15) })];
   assertEquals(spendingOf([a, b], TODAY).seen, true);
   const s = spendingOf([bank(times(6, -900, 'Grocery store'), { period_end: day(14) }), history('bank_statement', null, [row(20, -900, 'Pharmacy')], { period_start: day(15) })], TODAY);
   assertEquals([s.seen, s.app], [true, 'Landbank']);
});
Deno.test('the rule comes from the database: off = nothing to say, a look that fails waits', async () => {
   const svc = (answer: unknown) => ({ rpc: () => Promise.resolve(answer) }) as never;
   assertEquals(await spendingState(svc({ data: [], error: null }), 'u'), null);
   assertEquals(await spendingState(svc({ data: [{ state: 'missing', words: 'w' }], error: null }), 'u'), { state: 'missing', words: 'w' });
   assertEquals((await spendingState(svc({ data: null, error: { message: 'down' } }), 'u'))?.state, 'checking');
   assertEquals(await spendingState(svc({}), null), null);
});
Deno.test('what the team reads never names betting', () => {
   for (const s of [{ state: 'missing' as const, words: 'only 9 days of GCash seen' }, { state: 'checking' as const, words: '' }]) {
      for (const text of [noCallYetLine(s), callLockedLine(s)]) assert(!/bet|gambl|casino/i.test(text) && text.length <= 200, text);
   }
   const long = callLockedLine({ state: 'missing', words: 'w'.repeat(300) });
   assert(long.length <= 200 && long.endsWith('on their page in Admin.'), long);
});

const photo = (over = {}) => ({ path: 'p', problem: 'wrong_doc', gambling: { ok: true, names: ['Test Casino'] }, bet: { php: 300, open: 0, days: [{ d: '2026-12-02', php: 300 }] }, ...over });
Deno.test('betting paid on a photo that was set aside is counted, a bare name is not', () => {
   assertEquals(asideBets([photo(), photo({ bet: { php: 200, open: 0, days: [{ d: '2026-12-09', php: 200 }] } })]).php, 500);
   // The same screenshot sent twice, and a day the rows count already.
   assertEquals(asideBets([photo(), photo()]).php, 300);
   assertEquals(asideBets([photo()], [{ d: '2026-12-02', php: 300 }]).php, 0);
   assertEquals(asideBets([photo({ bet: null })]).names, []);
   assertEquals(asideBets([photo({ problem: null })]).names, []);
   // No day could be read: the money still counts.
   assertEquals(asideBets([photo({ bet: { php: 120, open: 0 } })]).php, 120);
});
Deno.test('a row saved before this was fixed still says it', () => {
   const saved = { status: 'no_statement', bet_names: [], bet_total_php: 0, files: [photo()], updated_at: `${TODAY}T00:00:00Z` };
   assert(statementSeen(saved as never));
   assertEquals(statementSeen({ ...saved, files: [photo({ bet: null })] } as never), null);
});

// A running balance that does not follow: what is honest, what our reader did, and what is left. All numbers are made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type BalanceRow, balanceBreakRefs, balancePlaces, breaksLine, placesWithText } from './balanceOrder.ts';
import { balanceFlags } from './incomeDocChecks.ts';
import { pdfTextForBalance, signsFromBalance } from './incomeDocs.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
/** [day, amount, balance] */
const list = (...rows: Array<[number, number, number | null]>): BalanceRow[] => rows.map(([d, amount, balance]) => ({ date: `2026-11-${String(d).padStart(2, '0')}`, amount, balance }));
const why = (tx: BalanceRow[]) => [balancePlaces(tx).causes, balancePlaces(tx).breaks.map((b) => b.at)];
const text = (tx: BalanceRow[]) => ['Balance 1.11', ...tx.map((t, i) => `Nov ${i} Payment 9000000${i}12345 ${Math.abs(t.amount).toFixed(2)} ${t.balance === null ? '' : t.balance.toFixed(2)}`)].join('\n');
const flags = (tx: BalanceRow[], pdf = '', more: Any = {}) => balanceFlags({ transactions: tx as Any, opening_balance: null, closing_balance: null, ...more }, false, pdf);
const both = (tx: BalanceRow[], check: (tx: BalanceRow[]) => void) => (check(tx), check([...tx].reverse()));

Deno.test('a payment that was not taken from this balance is no place; money IN that never arrived is one', () => {
   both(list([1, 300, 340.4], [1, -300, 40.4], [2, -25, 40.4], [3, 100, 140.4], [3, -60, 80.4]), (tx) => assertEquals(why(tx), [{ not_moved: 1 }, []]));
   // In the middle of a list: at its very top or bottom nothing says what came before, so any row may be the first one.
   const paidIn = list([1, -10, 90.4], [2, -20, 70.4], [3, -30, 40.4], [5, 300, 340.4], [5, -300, 40.4], [8, 5000, 40.4], [11, 100, 140.4], [11, -60, 80.4], [14, -10, 70.4], [15, -20, 50.4]);
   both(paidIn, (tx) => assertEquals(balancePlaces(tx).breaks.map((b) => b.amount), [5000]));
   // The sum of the list leaves such a row out too.
   const tx = list([1, 300, 340.4], [2, -25, 340.4], [3, -40, 300.4]);
   assertEquals(flags(tx, '', { opening_balance: 40.4, closing_balance: 300.4 }), []);
   assertEquals(flags(tx, '', { opening_balance: 40.4, closing_balance: 500 }).map((f) => f.code), ['balance_math']);
});

Deno.test('rows without a balance, and interest of nothing, are no place', () => {
   assertEquals(why(list([1, -700, null], [1, 0, 88.05], [2, 0.01, 71.05], [3, 0, 71.06], [4, 0.01, 71.06])), [{ small: 1 }, []]);
   // The missing amount stands on the row next to it that prints no balance.
   assertEquals(why(list([1, 1000, 1200], [2, -15, 385], [2, -800, null], [3, 50, 435])), [{ no_balance: 1 }, []]);
   assertEquals(why(list([1, 1000, 1200], [2, -15, 385], [2, -650, null], [3, 50, 435])), [{}, ['T2']], 'another amount explains nothing');
});

Deno.test('two accounts printed in one list: each follows by itself and they take turns', () => {
   const two = list(
      [1, -120, 610.1], [1, -200, 410.1], [2, -300, 5000.55], [2, -250, 4750.55], [3, 90, 500.1], [3, -40, 460.1], [4, -750, 4000.55], [5, -900.5, 3100.05], [6, 700, 1160.1], [7, -60, 1100.1]
   );
   both(two, (tx) => {
      const places = balancePlaces(tx);
      assertEquals([places.breaks, Object.keys(places.causes)], [[], ['two_lists']]);
   });
   assertEquals(flags(two, '', { opening_balance: 730.1, closing_balance: 1100.1 }), [], 'they have no opening and closing balance together');
   // A list with a row gone has two parts as well, but the first never goes on.
   const gone = list([1, -10, 990], [1, -20, 970], [2, -30, 940], [3, -10, 430], [3, -20, 410], [4, -30, 380], [4, -10, 370], [5, -20, 350]);
   both(gone, (tx) => assertEquals(balancePlaces(tx).breaks.length, 1));
   // One changed number in one of the two is still found.
   const changed = two.map((t, i) => (i === 5 ? { ...t, balance: 3460.1 } : t));
   assert(balancePlaces(changed).breaks.length > 0);
});

const GOOD = list([1, 1000, 1500.5], [1, -200, 1300.5], [2, -300, 1000.5], [2, -500, 500.5], [3, -60, 440.5], [3, 250, 690.5], [4, -90, 600.5], [4, -100, 500.5], [5, -45, 455.5], [5, -55, 400.5]);
Deno.test('what is left is said with its numbers; a row the PDF has and we have not is our reader’s mistake', () => {
   const short = GOOD.filter((_, i) => i !== 3);
   const [flag] = flags(short);
   assertEquals([flag.code, flag.severity], ['running_balance', 'orange']);
   assertStringIncludes(flag.detail, 'from 1,000.50 to 440.50 with a row of −60.00: 500.00 has no row');
   assertStringIncludes(flag.detail, '(T4)');
   // The file has it: no sign on them, one line for the team.
   const ours = flags(short, text(GOOD), { opening_balance: 500.5, closing_balance: 400.5 });
   assertEquals(ours.map((f) => [f.code, f.severity]), [['rows_incomplete', 'orange']], JSON.stringify(ours));
   assertStringIncludes(ours[0].detail, '1 row of this PDF is not in our list');
   const two = GOOD.filter((_, i) => i !== 3 && i !== 4 && i !== 7);
   assertStringIncludes(flags(two, text(GOOD))[0].detail, '3 rows of this PDF are not in our list');
   // The file does not have it either: the paper itself.
   assertEquals(flags(short, text(short)).map((f) => f.code), ['running_balance']);
   assertEquals(placesWithText(short, text(short)).checked?.map((b) => b.text), ['printed']);
   // A digit we copied wrong.
   const wrong = GOOD.map((t, i) => (i === 4 ? { ...t, balance: 840.5 } : t));
   assertEquals(placesWithText(wrong, text(GOOD)).checked?.map((b) => b.text), ['misread', 'misread']);
   assertEquals(flags(wrong, text(GOOD)).map((f) => f.code), ['rows_incomplete']);
   assertStringIncludes(flags(wrong, text(GOOD))[0].detail, 'a number was copied wrong');
   assertEquals([breaksLine([]).length > 0, placesWithText(GOOD, text(GOOD)).checked], [true, []]);
});

Deno.test('the order of the file decides, not the order of our rows: nothing honest is found, and no changed number is hidden by it', () => {
   // A day that can't be sorted went to the top.
   const moved = [GOOD[5], ...GOOD.filter((_, i) => i !== 5)];
   assert(balanceBreakRefs(moved).length > 0);
   assertEquals([placesWithText(moved, text(GOOD)).places.breaks, flags(moved, text(GOOD))], [[], []]);
   const changed = GOOD.map((t, i) => ([2, 5, 8].includes(i) ? { ...t, balance: (t.balance as number) + 2000 } : t));
   const mixed = [changed[5], ...changed.filter((_, i) => i !== 5)];
   const found = placesWithText(mixed, text(changed));
   assertEquals([found.checked?.map((b) => b.text), found.checked?.map((b) => b.at)], [Array(6).fill('printed'), ['T4', 'T5', 'T1', 'T7', 'T9', 'T10']]);
   assertEquals(flags(mixed, text(changed)).map((f) => [f.code, f.severity]), [['running_balance', 'red']]);
});

Deno.test('the text is only taken out of the file when a balance does not follow', async () => {
   const bytes = makeStatementPdf(text(GOOD).split('\n'));
   const doc = (tx: BalanceRow[]): Any => ({ doc_type: 'gcash_history', transactions: tx });
   const files = [{ name: 'a.pdf', mime: 'application/pdf', bytes }];
   assertEquals(await pdfTextForBalance(doc(GOOD), files), '');
   const short = GOOD.filter((_, i) => i !== 3);
   assertEquals(flags(signsFromBalance(short as Any).transactions, await pdfTextForBalance(doc(short), files)).map((f) => f.code), ['rows_incomplete']);
   assertEquals(await pdfTextForBalance(doc(short), [{ name: 'a.png', mime: 'image/png', bytes: new Uint8Array([1]) }]), '');
});

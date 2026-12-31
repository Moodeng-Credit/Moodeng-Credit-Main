// GCash's own PDF leaves movements out: a line for a person, never "edited". And pictures only the backup reader read: no automatic yes.
// Every name and number here is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { GCASH_LIST_GAPS, isGcashList, NEXT_FILE } from './balanceOrder.ts';
import { balanceFlags } from './incomeDocChecks.ts';
import { flagsForOpinion } from './incomeDocPhotos.ts';
import { buildSections, computeMetrics, type Flag, readIncomplete, riskOf, scoreOf, verdictOf } from './incomeDocs.ts';
import { lateLookDue } from './lateLooks.ts';
import { BACKUP_READER_FLAG, backupReaderFlag, LATER_LOOKS, notLooked } from './notLooked.ts';
import { makePhotoReader } from './photoReader.ts';
import { printedSigns } from './printedBreaks.ts';
import { freshMath } from './savedDocMath.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
/** Rows of 2026-11; `hidden` = what moves the balance just before this row without a row of its own. */
const list = (from: number, rows: Array<[number, number, number?]>): Any[] => {
   let balance = from;
   return rows.map(([d, amount, hidden = 0]) => {
      balance = Math.round((balance + hidden + amount) * 100) / 100;
      return { date: `2026-11-${String(d).padStart(2, '0')}`, amount, balance, description: 'Payment to Tindahan Uno', page: 1, source_text: '' };
   });
};
const ROWS = (h: number[]) => list(3000.5, [[1, -145], [1, -20], [2, -35, h[0]], [3, -60], [4, -75], [5, -80, h[1]], [6, -90], [7, -110], [8, -500, h[2]], [9, -25], [10, 700], [11, -33]]);
const TX = ROWS([140, 500, -600]);
const body = (tx: Any[]) => tx.map((t, i) => `2026-11-${t.date.slice(8)} 0${1 + (i % 9)}:15 PM   ${t.description}   90000000${10000 + i}   ${Math.abs(t.amount).toFixed(2)}   ${t.balance.toFixed(2)}`).join('\n');
const HEADS = 'Date and Time   Description   Reference No.   Debit   Credit   Balance';
const gcash = (tx: Any[]) => `   GCash Transaction History\n   2026-11-01 to 2026-11-30\n${HEADS}\nSTARTING BALANCE   3000.50\n${body(tx)}`;
const bank = (tx: Any[]) => `   Sampaguita Savings Bank\n   Statement of Account\n${HEADS}\n${body(tx)}`;
const doc = (tx: Any[], more: Any = {}): Any => ({ doc_type: 'gcash_history', readable: true, transactions: tx, opening_balance: 3000.5, closing_balance: tx[tx.length - 1].balance, fields: [], visual_anomalies: [], ...more });
const said = (tx: Any[], text: string, more: Any = {}) => balanceFlags(doc(tx, more), false, text).map((f) => [f.code, f.severity]);

Deno.test('GCash’s own PDF by its title and columns; a bank’s table, or a row that names GCash, is not it', () => {
   assertEquals([isGcashList(gcash(TX)), isGcashList(bank(TX)), isGcashList(''), isGcashList(`${bank(TX)}\nGCash Transaction History`)], [true, false, false, false]);
   assertEquals(isGcashList('GCash Transaction History\nsome words'), false, 'the title alone');
   assertEquals(isGcashList(`Statement\nPayment for GCash Transaction History\n${HEADS}`), false);
});

Deno.test('three movements without a row: neutral on GCash’s own PDF with the totals, red on a bank’s; the closing balance says nothing more', () => {
   const [flag, ...more] = balanceFlags(doc(TX), false, gcash(TX));
   assertEquals([flag.code, flag.severity, more], [GCASH_LIST_GAPS, 'orange', []]);
   assertEquals(flag.detail, 'GCash’s list leaves some movements out: at 3 places the balance moves with no row. 600.00 went out and 640.00 came in that the list does not show.');
   assertEquals(said(TX, bank(TX)).find(([c]) => c === 'running_balance'), ['running_balance', 'red']);
   assert(said(TX, '').some(([c]) => c === 'running_balance'), 'no text: as before');
   // Newest on top.
   const up = [...TX].reverse();
   assertStringIncludes(balanceFlags(doc(up, { opening_balance: null }), false, gcash(up))[0].detail, '600.00 went out and 640.00 came in');
   // One way only, and at most two places: nothing.
   const out = ROWS([-140, -500, -600]);
   assertStringIncludes(balanceFlags(doc(out), false, gcash(out))[0].detail, 'no row. 1,240.00 went out that');
   for (const h of [[140, 0, 0], [140, 0, -600]]) assertEquals(said(ROWS(h), gcash(ROWS(h))), []);
   // A closing balance that is off by something else is still told.
   assert(said(TX, gcash(TX), { closing_balance: 9000 }).some(([c]) => c === 'balance_math'));
});

Deno.test('a bank PDF next to GCash’s in one send is not excused by it', () => {
   const both = [gcash(ROWS([0, 0, 0])), bank(TX)].join(NEXT_FILE);
   assert(said(TX, both).some(([c, s]) => c === 'running_balance' && s === 'red'));
   assertEquals(said(TX, [bank(ROWS([0, 0, 0]).map((t) => ({ ...t, balance: t.balance + 7 }))), gcash(TX)].join(NEXT_FILE)), [[GCASH_LIST_GAPS, 'orange']]);
});

Deno.test('what it does: a person looks, "Not edited" stays ✅, no points, no question; a link says the same words', () => {
   const [flag] = balanceFlags(doc(TX), false, gcash(TX));
   const checks = buildSections([flag], { ok: true });
   assertEquals([checks.find((c) => c.key === 'authentic')?.status, checks.find((c) => c.key === 'readable')?.status], ['pass', 'warn']);
   assertEquals([readIncomplete([flag]), verdictOf([flag], 'gcash_history').verdict, riskOf([flag]), flagsForOpinion([flag])], [true, 'needs_review', 'orange', []]);
   const metrics = computeMetrics(doc(TX));
   assertEquals(scoreOf(doc(TX), metrics, [flag]), scoreOf(doc(TX), metrics, []));
   assertEquals(printedSigns(TX, gcash(TX)), [flag.detail]);
   assertStringIncludes(printedSigns(TX, bank(TX))[0], 'The balance printed in the PDF itself does not follow at 3 places');
   assertEquals(printedSigns(ROWS([140, 0, 0]), gcash(ROWS([140, 0, 0]))), []);
   // The saved sums, looked at again without the PDF, keep it.
   const row: Any = { created_at: '2026-12-31T00:00:00Z', analyzed_at: null, doc_type: 'gcash_history', files: [{ mime: 'application/pdf' }], extracted: doc(TX), metrics, flags: [flag], risk: 'orange', score: 50 };
   assertEquals(freshMath(row), null);
});

Deno.test('the photo reader knows when Gemini gave a read; the whole form is in incomeDocPhotos.test.ts', async () => {
   const answer = { readable: true, doc_type: 'payslip', payslip: { employer: 'Sampaguita Foods', gross_pay: 9000, total_deductions: 0, net_pay: 9000 }, transactions: [], fields: [], visual_anomalies: [] };
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(Response.json([]))) as typeof fetch;
   const reader = (by: string) =>
      makePhotoReader({
         key: () => Promise.resolve('k'),
         fetchImpl: (() => Promise.resolve(Response.json({ modelVersion: by, candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }] }, by === 'claude-batch' ? { headers: { 'x-answered-by': 'claude' } } : {}))) as typeof fetch
      });
   try {
      const gemini = reader('gemini');
      const claude = reader('claude-batch');
      const photo = { name: 'a.png', mime: 'image/png', data: 'AAAA' };
      assertEquals([gemini.byGemini, claude.byGemini], [false, false]);
      await gemini.read([photo], { system: 's', feature: 'history_dates' });
      assertEquals(gemini.byGemini, false, 'only the dates');
      await gemini.read([photo], { system: 's', feature: 'income_read' });
      await claude.read([photo], { system: 's', feature: 'income_read' });
      assertEquals([gemini.byGemini, claude.byGemini], [true, false]);
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('the backup reader’s mark: no yes, "Not edited" is not ✅, no points off, nothing asked, and no later look takes it', () => {
   const flag = backupReaderFlag() as Flag;
   assertStringIncludes(flag.detail, 'does not see changed numbers: look at the pictures');
   assertEquals([flag.code, notLooked([flag]), LATER_LOOKS.has(BACKUP_READER_FLAG), flagsForOpinion([flag])], [BACKUP_READER_FLAG, true, false, []]);
   assertEquals(buildSections([flag], { ok: true }).find((c) => c.key === 'authentic')?.status, 'skip');
   assertEquals(verdictOf([flag], 'payslip').verdict, 'needs_review');
   const d = doc(ROWS([0, 0, 0]));
   assertEquals(scoreOf(d, computeMetrics(d), [flag]), scoreOf(d, computeMetrics(d), []));
   assertEquals(lateLookDue({ status: 'done', decision: null, flags: [flag], created_at: '2026-12-31T00:00:00Z', analyzed_at: '2026-12-31T00:00:00Z' }, Date.parse('2027-01-01T00:00:00Z')), false);
});

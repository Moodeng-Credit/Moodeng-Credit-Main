// deno test --no-check --allow-env --allow-read supabase/functions/_shared/docAccounts.test.ts
// Two accounts in one send are never read as one history (George, 2026-12-16). Made-up people, banks and amounts only.
import { balancePlaces } from './balanceOrder.ts';
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { makeStatementPdf } from './statementPdf.test-helper.ts';

for (const [k, v] of Object.entries({
   SUPABASE_URL: 'https://stub.supabase.test',
   SUPABASE_SERVICE_ROLE_KEY: 'k',
   TELEGRAM_API_TOKEN: 't',
   SENDPULSE_API_KEY: 'sp'
}))
   Deno.env.set(k, v);
const { accountsLine, allRows, otherAccounts, pageGroups, pagesInSend, splitAccounts, splitByPage } = await import('./docAccounts.ts');
const {
   analyseIncomeDocument,
   balanceFlags,
   computeMetrics,
   gamblingInSend,
   mergeExtracted,
   monthlyIncomeUsd,
   otherAccountFlags,
   reviewWithAnswers,
   runChecks
} = await import('./incomeDocs.ts');
const { historiesOf, payLandingOf, payslipsOf } = await import('./payLanding.ts');
const { correctedPayFlag } = await import('./checkRefresh.ts');
const { freshMath } = await import('./savedDocMath.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const empty: Any = {
   readable: true,
   unreadable_reason: null,
   doc_type: 'bank_statement',
   holder_name: 'Ana Cruz',
   institution: null,
   currency: null,
   period_start: null,
   period_end: null,
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions: [],
   visual_anomalies: [],
   id_numbers: [],
   slips: []
};
/** Rows with a running balance that follows: [day, amount, words]. */
const rows = (start: number, page: number, list: Array<[string, number, string]>) => {
   let balance = start;
   return list.map(([date, amount, description]) => {
      balance = Math.round((balance + amount) * 100) / 100;
      return { date, description, amount, balance, page, source_text: description };
   });
};
const riyal = (): Any => ({
   ...empty,
   institution: 'Test Riyal Wallet',
   currency: 'QAR',
   period_start: '2026-10-01',
   period_end: '2026-12-10',
   transactions: rows(100, 1, [
      ['2026-10-12', 3000, 'Salary Sample Trading WLL'],
      ['2026-10-14', -1500, 'Transfer out'],
      ['2026-10-20', -900, 'Shop'],
      ['2026-11-12', 3000, 'Salary Sample Trading WLL'],
      ['2026-11-15', -2000, 'Transfer out'],
      ['2026-12-10', 3000, 'Salary Sample Trading WLL']
   ])
});
const peso = (): Any => ({
   ...empty,
   institution: 'Union Bank of the Philippines',
   currency: 'PHP',
   period_start: '2026-10-02',
   period_end: '2026-12-09',
   transactions: rows(500, 2, [
      ['2026-10-13', 21000, 'Transfer in'],
      ['2026-10-15', -8000, 'Transfer out'],
      ['2026-11-13', 12000, 'Transfer in'],
      ['2026-11-16', -9000, 'Bills'],
      ['2026-12-01', 4000, 'Transfer in'],
      ['2026-12-09', -1000, 'Transfer out']
   ])
});
const income = (d: Any) => monthlyIncomeUsd(d, computeMetrics(d));
const split = (parts: Any[]) => splitAccounts(parts, mergeExtracted, income);

Deno.test('both accounts mixed by date do not follow as one list, each one alone does', () => {
   const mixed = mergeExtracted([riyal(), peso()]);
   // Seven false breaks once; since 2026-12-31 the check sees two lists that take turns (balanceOrder.ts).
   const { breaks, causes } = balancePlaces(mixed.transactions);
   assertEquals([breaks, (causes.two_lists ?? 0) > 2], [[], true]);
   assertEquals(balanceFlags(riyal(), false), []);
   assertEquals(balanceFlags(peso(), false), []);
});

Deno.test('two PDFs, two currencies: each one its own, the one with the pay is the main one', () => {
   const doc = split([
      { doc: peso(), file: 0 },
      { doc: riyal(), file: 1 }
   ]);
   assertEquals([doc.institution, doc.currency, doc.transactions.length], ['Test Riyal Wallet', 'QAR', 6]);
   assertEquals(
      otherAccounts(doc).map((a: Any) => [a.currency, a.transactions.length, a.from_photos]),
      [['PHP', 6, false]]
   );
   const flags = [
      ...runChecks(doc, computeMetrics(doc), {
         pdfs: [],
         duplicateOf: [],
         kycName: null,
         statedMonthlyIncome: 41000,
         loan: null,
         now: Date.parse('2026-12-12')
      } as Any),
      ...otherAccountFlags(doc, null)
   ];
   assertEquals(
      flags.filter((f: Any) => f.severity === 'red'),
      []
   );
   // "₱41,000 a month" is never held against an amount in riyals.
   assert(!flags.some((f: Any) => f.code === 'income_below_stated'));
   assert(accountsLine(doc)!.includes('2 accounts in this send') && accountsLine(doc)!.includes('Test Riyal Wallet (QAR), 6 rows'));
});

Deno.test('a real edit in the SECOND account is still red, and named', () => {
   const edited = peso();
   for (const i of [1, 3, 5]) edited.transactions[i].amount -= 700;
   const doc = split([
      { doc: riyal(), file: 0 },
      { doc: edited, file: 1 }
   ]);
   const red = otherAccountFlags(doc, null).filter((f: Any) => f.severity === 'red');
   assert(red.length >= 1 && red[0].detail.startsWith('Union Bank of the Philippines (PHP): '));
});

Deno.test('someone else’s name on the second account is said', () => {
   const doc = split([
      { doc: riyal(), file: 0 },
      { doc: { ...peso(), holder_name: 'Boy Reyes' }, file: 1 }
   ]);
   assert(otherAccountFlags(doc, 'Ana Cruz').some((f: Any) => /name/.test(f.code) && f.detail.includes('PHP')));
   assert(
      !otherAccountFlags(
         split([
            { doc: riyal(), file: 0 },
            { doc: peso(), file: 1 }
         ]),
         'Ana Cruz'
      ).some((f: Any) => /name/.test(f.code))
   );
});

Deno.test('gambling in the second account counts like gambling in the first', () => {
   const bad = peso();
   bad.transactions[3].description = 'Payment to BingoPlus';
   const doc = split([
      { doc: riyal(), file: 0 },
      { doc: bad, file: 1 }
   ]);
   const f = gamblingInSend(doc, ['BingoPlus'], ['Ana Cruz']);
   assertEquals([f?.severity, f?.code], ['red', 'gambling']);
   assert(f!.detail.includes('Union Bank of the Philippines'));
   assertEquals(
      gamblingInSend(
         split([
            { doc: riyal(), file: 0 },
            { doc: peso(), file: 1 }
         ]),
         ['BingoPlus'],
         []
      ),
      null
   );
});

Deno.test('one account in several files or screenshots is the same merge as always', () => {
   const h = peso();
   const a = { ...h, transactions: h.transactions.slice(0, 3) };
   const b = { ...h, institution: 'UnionBank', transactions: h.transactions.slice(3) };
   assertEquals(
      split([
         { doc: a, file: 0 },
         { doc: b, file: 1 }
      ]),
      mergeExtracted([a, b])
   );
   assertEquals(
      split([
         { doc: a, file: null },
         { doc: b, file: null }
      ]),
      mergeExtracted([a, b])
   );
   // Later pages that print no bank or currency stay with their own file, also next to another account.
   const bare = { ...b, institution: null, currency: null, holder_name: null };
   const doc = split([
      { doc: riyal(), file: 0 },
      { doc: a, file: 1 },
      { doc: bare, file: 1 }
   ]);
   assertEquals([doc.transactions.length, otherAccounts(doc).map((x: Any) => x.transactions.length)], [6, [6]]);
   // A screenshot that prints nothing joins the screenshots, not a PDF of another bank.
   const g = { ...peso(), doc_type: 'gcash_history', institution: 'GCash' };
   const d2 = split([
      { doc: riyal(), file: 0 },
      { doc: { ...g, transactions: g.transactions.slice(0, 3) }, file: null },
      { doc: { ...bare, transactions: g.transactions.slice(3) }, file: null }
   ]);
   assertEquals(
      otherAccounts(d2).map((x: Any) => [x.currency, x.transactions.length, x.from_photos]),
      [['PHP', 6, true]]
   );
});

// 2026-12-17: a US client's letter was read before the GCash PDF, and the pesos were shown as dollars.
const gcash = (over: Any = {}): Any => ({
   ...empty,
   doc_type: 'gcash_history',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-11-17',
   period_end: '2026-12-16',
   transactions: rows(0, 2, [
      ['2026-11-18', 5400, 'Received from a sample account'],
      ['2026-11-20', -3550, 'Payment to a sample shop'],
      ['2026-12-02', 12250, 'Received from a sample account'],
      ['2026-12-03', -8592, 'Transfer out']
   ]),
   ...over
});
const clientLetter = (over: Any = {}): Any => ({
   ...empty,
   doc_type: 'other',
   institution: 'Sample Client LLC',
   currency: 'USD',
   period_start: '2025-11-16',
   fields: [{ key: 'rate', label: 'Fee', value: '$400.00 semimonthly', page: 1, source_text: 'earns $400.00 as semimonthly fees' }],
   ...over
});
const dollarInvoice = (): Any => ({
   ...empty,
   doc_type: 'freelance_earnings',
   institution: 'Deel',
   currency: 'USD',
   period_start: '2026-11-17',
   period_end: '2026-12-01',
   transactions: [{ date: '2026-12-01', description: 'Fixed contract invoice', amount: 400, balance: null, page: 1, source_text: '$400.00 USD' }]
});

Deno.test('a dollar letter next to a GCash history: the pesos stay pesos, whichever was read first', () => {
   const letter = { doc: clientLetter(), file: null };
   const history = { doc: gcash(), file: 0 };
   for (const parts of [[letter, history], [history, letter]]) {
      const doc = split(parts);
      assertEquals([doc.doc_type, doc.institution, doc.currency], ['gcash_history', 'GCash', 'PHP']);
      // The contract's start a year ago is not the start of the history.
      assertEquals([doc.period_start, doc.period_end], ['2026-11-17', '2026-12-16']);
      assertEquals(doc.transactions.length, 4);
      assertEquals(doc.accounts, undefined);
      assert(doc.fields.some((f: Any) => f.value === '$400.00 semimonthly'), 'what the letter says is kept');
   }
   // The reader may call the letter a freelancer's paper: still the history's money.
   const freelance = split([{ doc: clientLetter({ doc_type: 'freelance_earnings' }), file: null }, history]);
   assertEquals([freelance.doc_type, freelance.currency, freelance.history_in], ['gcash_history', 'PHP', undefined]);
});

Deno.test('a history that prints no currency or bank never borrows the letter’s', () => {
   const doc = split([
      { doc: clientLetter(), file: null },
      { doc: gcash({ currency: null, institution: null }), file: 0 }
   ]);
   assertEquals([doc.currency, doc.institution], [null, null]);
   // Two histories and the letter: the same.
   const three = split([
      { doc: clientLetter(), file: null },
      { doc: gcash({ currency: null, institution: null }), file: 0 },
      { doc: riyal(), file: 1 }
   ]);
   const pesos = [three, ...otherAccounts(three)].find((a: Any) => a.doc_type === 'gcash_history') as Any;
   assert(pesos.currency !== 'USD' && pesos.institution !== 'Sample Client LLC', JSON.stringify([pesos.currency, pesos.institution]));
});

Deno.test('a cover page without rows still names the bank of its history', () => {
   const doc = split([
      { doc: clientLetter(), file: null },
      { doc: { ...empty, institution: 'Sample Bank', currency: 'PHP' }, file: null },
      { doc: gcash({ doc_type: 'bank_statement', institution: null, currency: null }), file: 0 }
   ]);
   assertEquals([doc.institution, doc.currency], ['Sample Bank', 'PHP']);
});

Deno.test('a dollar invoice with rows next to a GCash history: never added up together', () => {
   for (const parts of [
      [{ doc: dollarInvoice(), file: null }, { doc: gcash(), file: 0 }],
      [{ doc: gcash(), file: 0 }, { doc: dollarInvoice(), file: null }]
   ]) {
      const doc = split(parts);
      const all = [doc, ...otherAccounts(doc)] as Any[];
      assertEquals(all.map((a) => [a.currency, a.transactions.length]).sort(), [['PHP', 4], ['USD', 1]]);
      for (const a of all) assertEquals(a.doc_type, a.currency === 'PHP' ? 'gcash_history' : 'freelance_earnings');
      assertEquals(allRows(doc).length, 5);
      assertEquals(doc.history_in, undefined);
   }
});

Deno.test('a dollar payslip and a peso history: the payslip keeps dollars, the history its pesos', () => {
   const slip = { ...empty, doc_type: 'payslip', institution: 'Sample Client LLC', currency: 'USD', payslip: { employer: 'Sample Client LLC', gross_pay: 400, total_deductions: 0, net_pay: 400, deduction_sections: [] } };
   const doc = split([{ doc: slip, file: 1 }, { doc: gcash(), file: 0 }]);
   assertEquals([doc.doc_type, doc.currency, doc.payslip?.net_pay], ['payslip', 'USD', 400]);
   assertEquals([doc.history_in?.institution, doc.history_in?.currency], ['GCash', 'PHP']);
});

Deno.test('two PDFs of one bank: one account, unless two account numbers are printed', () => {
   const with4 = (n: string) => ({ ...peso(), fields: [{ key: 'account_last4', label: 'Account', value: n, page: 1, source_text: '' }] });
   assertEquals(
      otherAccounts(
         split([
            { doc: with4('1111'), file: 0 },
            { doc: with4('1111'), file: 1 }
         ])
      ).length,
      0
   );
   assertEquals(
      otherAccounts(
         split([
            { doc: with4('1111'), file: 0 },
            { doc: with4('2222'), file: 1 }
         ])
      ).length,
      1
   );
});

Deno.test('screenshots of two wallets read together: split by the page each row is on, no row lost', () => {
   const g = rows(10, 1, [
      ['2026-12-01', 100, 'a'],
      ['2026-12-02', -50, 'b']
   ]);
   const m = rows(900, 2, [
      ['2026-12-01', 500, 'c'],
      ['2026-12-03', -20, 'd']
   ]);
   const read = {
      ...empty,
      doc_type: 'gcash_history',
      institution: 'GCash',
      currency: 'PHP',
      opening_balance: 10,
      closing_balance: 1380,
      transactions: [...g, ...m, { ...g[0], page: 9, description: 'stray' }],
      page_accounts: [
         { page: 1, institution: 'GCash', currency: 'PHP', holder_name: null },
         { page: 2, institution: 'Maya', currency: 'PHP', holder_name: null }
      ]
   };
   const two = splitByPage(read);
   assertEquals(
      two.map((d: Any) => [d.doc_type, d.transactions.length, d.opening_balance]),
      [
         ['gcash_history', 3, null],
         ['maya_history', 2, null]
      ]
   );
   const doc = split([{ doc: read, file: null }]);
   assertEquals(allRows(doc).length, 5);
   assertEquals(doc.from_photos, true);
   assert(!('page_accounts' in doc));
   // Every page the same wallet: nothing is split.
   assertEquals(splitByPage({ ...read, page_accounts: read.page_accounts.map((p: Any) => ({ ...p, institution: 'GCash' })) }).length, 1);
});

Deno.test('a misread photo of the second account never takes the score away from the first', () => {
   const photo = { ...peso(), doc_type: 'gcash_history', institution: 'GCash' };
   for (const i of [1, 2, 4, 5]) photo.transactions[i].balance += 333 * (i + 1);
   const doc = split([
      { doc: riyal(), file: 0 },
      { doc: photo, file: null }
   ]);
   const f = otherAccountFlags(doc, null);
   assert(f.some((x: Any) => x.code === 'read_slips') && !f.some((x: Any) => x.code === 'read_unreliable' || x.severity === 'red'));
});

Deno.test('two half-month payslips in two PDFs stay two payslips; the newest is the payslip', () => {
   const slip = (from: string, to: string, net: number) => ({
      ...empty,
      doc_type: 'payslip',
      institution: 'Sample Co',
      currency: 'PHP',
      period_start: from,
      period_end: to,
      payslip: { employer: 'Sample Co', gross_pay: net + 500, total_deductions: 500, net_pay: net }
   });
   const doc = split([
      { doc: slip('2026-11-01', '2026-11-15', 9000), file: 0 },
      { doc: slip('2026-11-16', '2026-11-30', 9500), file: 1 }
   ]);
   assertEquals([doc.slips?.map((s: Any) => s.net_pay), doc.payslip?.net_pay, doc.doc_type], [[9000, 9500], 9500, 'payslip']);
   // A peso payslip next to two histories: the peso account is the main one.
   const three = split([
      { doc: slip('2026-11-01', '2026-11-30', 12000), file: 0 },
      { doc: riyal(), file: 1 },
      { doc: peso(), file: 2 }
   ]);
   assertEquals([three.doc_type, three.currency, three.payslip?.net_pay, three.transactions.length], ['payslip', 'PHP', 12000, 6]);
   assertEquals(
      otherAccounts(three).map((a: Any) => a.currency),
      ['QAR']
   );
});

Deno.test('pages: PDFs alone, photos together; the model’s own numbering is put back', () => {
   const p = (file: number, pdf: boolean, at: number) => ({ file, pdf, at });
   assertEquals(
      pageGroups([p(0, true, 0), p(0, true, 1), p(1, false, 2), p(2, true, 3), p(3, false, 4)]).map((g: Any) => g.map((x: Any) => x.at)),
      [[0, 1], [2, 4], [3]]
   );
   const on = (...pages: number[]) => ({
      ...empty,
      transactions: pages.map((page) => ({ ...rows(0, page, [['2026-12-01', 1, 'x']])[0] }))
   });
   const back = (d: Any, from: number, n: number) => pagesInSend(d, from, n).transactions.map((t: Any) => t.page);
   assertEquals(back(on(2, 3), 1, 3), [2, 3]); // already the send's numbers
   assertEquals(back(on(1, 2), 1, 3), [2, 3]); // counted from 1 again
   assertEquals(back(on(1, 2), 0, 2), [1, 2]);
});

Deno.test('the pay is looked for in every account of a send', () => {
   const doc = split([
      { doc: riyal(), file: 0 },
      { doc: peso(), file: 1 }
   ]);
   assertEquals(
      historiesOf([{ source: 'doc', group: 'd1', extracted: doc, created_at: '2026-12-12T01:00:00Z' }]).map((h: Any) => [
         h.currency,
         h.transactions.length
      ]),
      [
         ['QAR', 6],
         ['PHP', 6]
      ]
   );
});

const payslip = (): Any => ({
   ...empty,
   doc_type: 'payslip',
   institution: 'Sample Co',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   payslip: { employer: 'Sample Co', gross_pay: 12500, total_deductions: 500, net_pay: 12000 }
});
const named = (doc: Any) =>
   historiesOf([{ source: 'doc', group: 'd1', extracted: doc, created_at: '2026-12-12T01:00:00Z' }]).map((h: Any) => [
      h.doc_type,
      h.currency,
      h.transactions.length,
      h.period_start,
      h.period_end
   ]);

Deno.test('a payslip first, then histories in the same send: the pay is still looked for in them', () => {
   // The payslip gives the document its type; its history keeps its own name and dates.
   const one = split([
      { doc: payslip(), file: 0 },
      { doc: peso(), file: 1 }
   ]);
   assertEquals([one.doc_type, one.payslip?.net_pay, otherAccounts(one).length], ['payslip', 12000, 0]);
   assertEquals(named(one), [['bank_statement', 'PHP', 6, '2026-10-02', '2026-12-09']]);
   const two = split([
      { doc: payslip(), file: 0 },
      { doc: peso(), file: 1 },
      { doc: riyal(), file: 2 }
   ]);
   assertEquals(
      named(two).map((h: Any) => [h[0], h[1], h[2]]),
      [
         ['bank_statement', 'PHP', 6],
         ['bank_statement', 'QAR', 6]
      ]
   );
   // A payslip alone has no history in it, and a history alone carries no extra mark.
   assertEquals(named(split([{ doc: payslip(), file: 0 }])), []);
   assert(!('history_in' in split([{ doc: peso(), file: 0 }])));
});

Deno.test('old or short: the account that is newest, and the one that goes back furthest, count', () => {
   const ctx = (step: Any = null) => ({ pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null, step, now: Date.parse('2026-12-12') }) as Any;
   const codes = (doc: Any, step: Any = null) => runChecks(doc, computeMetrics(doc), ctx(step)).map((f: Any) => f.code);
   const old = { ...riyal(), period_end: '2026-08-12' };
   const both = split([
      { doc: old, file: 0 },
      { doc: peso(), file: 1 }
   ]);
   assertEquals(both.currency, 'QAR');
   assert(codes(old).includes('old_document') && !codes(both).includes('old_document'));
   // Two weeks of the account with the pay, next to more than two months of the other.
   const brief = { ...riyal(), transactions: riyal().transactions.slice(0, 1).map((t: Any) => ({ ...t, amount: 9000 })), period_start: '2026-12-01' };
   const step = { min: 60, months: 2, maxShare: 0.5 };
   const pair = split([
      { doc: brief, file: 0 },
      { doc: peso(), file: 1 }
   ]);
   assertEquals(pair.currency, 'QAR');
   assert(codes(brief, step).includes('short_history') && !codes(pair, step).includes('short_history'));
});

Deno.test('the same reference twice in the second wallet is seen too', () => {
   const ref = (t: Any, n: string) => ({ ...t, description: `${t.description} Ref No. ${n}`, source_text: `${t.description} Ref No. ${n}` });
   const g = (copied: boolean) => {
      const d = { ...peso(), doc_type: 'gcash_history', institution: 'GCash' };
      d.transactions = d.transactions.map((t: Any, i: number) => ref(t, `70123456789${copied ? 10 : 10 + i}`));
      return d;
   };
   const found = (copied: boolean) => {
      const doc = split([
         { doc: riyal(), file: 0 },
         { doc: g(copied), file: null }
      ]);
      assertEquals([doc.currency, otherAccounts(doc).length], ['QAR', 1]);
      return runChecks(doc, computeMetrics(doc), { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null } as Any)
         .filter((f: Any) => /ref/.test(f.code)).length;
   };
   assertEquals([found(true) > 0, found(false)], [true, 0]);
});

Deno.test('saved and checked again: an edit in the second account keeps its flag', () => {
   const edited = peso();
   for (const i of [1, 3, 5]) edited.transactions[i].amount -= 700;
   const saved = (second: Any) => {
      const doc = split([
         { doc: riyal(), file: 0 },
         { doc: second, file: 1 }
      ]);
      const metrics = computeMetrics(doc);
      const flags = [
         ...runChecks(doc, metrics, { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null } as Any),
         ...otherAccountFlags(doc, null)
      ];
      return { created_at: '2026-12-16T05:00:00Z', analyzed_at: '2026-12-16T05:00:00Z', doc_type: doc.doc_type, files: [{ mime: 'application/pdf' }], extracted: doc, metrics, flags, risk: 'red', score: 10 } as Any;
   };
   const row = saved(edited);
   assert(row.flags.some((f: Any) => f.severity === 'red'));
   const again = freshMath(row, [row]);
   assert(again == null || again.flags.some((f: Any) => f.severity === 'red' && f.detail.startsWith('Union Bank')), JSON.stringify(again));
   const clean = saved(peso());
   assertEquals(freshMath(clean, [clean])?.flags.filter((f: Any) => f.severity === 'red') ?? [], []);
});

Deno.test('a payslip and one history in one send: the pay found there counts, its absence asks nothing new', () => {
   const landing = (history: Any, net = 12000) => {
      const doc = split([
         { doc: { ...payslip(), payslip: { employer: 'Sample Co', gross_pay: net + 500, total_deductions: 500, net_pay: net } }, file: 0 },
         { doc: history, file: 1 }
      ]);
      const reads = [{ source: 'doc', group: 'd1', extracted: doc, created_at: '2026-12-12T01:00:00Z' }];
      return payLandingOf(payslipsOf(reads), historiesOf(reads), '2026-12-12');
   };
   const found = landing(peso());
   assertEquals([found.status, found.landed_on, found.histories], ['landed', '2026-11-13', 1]);
   const not = landing(peso(), 9999);
   assertEquals([not.status, not.histories], ['no_history', 0]);
   // The same two papers in two sends: "not there" is said, as always.
   const reads = [
      { source: 'doc', group: 'd1', extracted: split([{ doc: { ...payslip(), payslip: { employer: 'Sample Co', gross_pay: 10499, total_deductions: 500, net_pay: 9999 } }, file: 0 }]), created_at: '2026-12-12T01:00:00Z' },
      { source: 'doc', group: 'd2', extracted: split([{ doc: peso(), file: 0 }]), created_at: '2026-12-12T01:00:00Z' }
   ];
   assert(['not_landed', 'unclear'].includes(payLandingOf(payslipsOf(reads), historiesOf(reads), '2026-12-12').status));
});

Deno.test('an old "pay not seen" note is corrected when the pay is in the second account', () => {
   const slipDoc = split([{ doc: payslip(), file: 0 }]);
   const note: Any = { code: 'salary_not_landed', severity: 'orange', detail: "Payslip net pay ₱12,000 doesn't show up in GCash." };
   const two = split([
      { doc: riyal(), file: 0 },
      { doc: { ...peso(), transactions: [...peso().transactions, ...rows(0, 1, [['2026-11-30', 12000, 'Payroll credit']])] }, file: 1 }
   ]);
   assertEquals([two.currency, otherAccounts(two).length], ['QAR', 1]);
   const row = (id: string, extracted: Any, flags: Any[] = []): Any => ({ id, user_id: U, flags, ai_note: null, extracted });
   const fixed = correctedPayFlag(row('a', slipDoc, [note]), [row('b', two)], '2026-12-15');
   assertEquals(fixed?.flags[0].code, 'salary_landed');
});

// ---- The whole check, from the files to the team's card --------------------------------------------------------------
const U = '00000000-0000-4000-8000-000000000001';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const FILES: Record<string, Uint8Array> = {
   [`${U}/riyal.pdf`]: makeStatementPdf(['Test Riyal Wallet statement of account, currency QAR', 'Salary 3,000.00']),
   [`${U}/peso.pdf`]: makeStatementPdf(['Union Bank of the Philippines statement, currency PHP', 'Transfer in 21,000.00']),
   [`${U}/g.png`]: PNG
};
const table = (store: Record<string, Any[]>, name: string) => {
   const tests: Array<(r: Any) => boolean> = [];
   let patch: Any = null;
   let one = false;
   const known: Any = {
      update: (p: Any) => (patch = p),
      eq: (k: string, v: unknown) => tests.push((r) => r[k] === v),
      neq: (k: string, v: unknown) => tests.push((r) => r[k] !== v),
      in: (k: string, v: unknown[]) => tests.push((r) => v.includes(r[k])),
      contains: (k: string, v: string[]) => tests.push((r) => v.every((x) => (r[k] ?? []).includes(x))),
      maybeSingle: () => (one = true)
   };
   const run = () => {
      const hit = (store[name] ??= []).filter((r) => tests.every((t) => t(r)));
      if (patch) for (const r of hit) Object.assign(r, patch);
      return one ? (hit[0] ?? null) : hit;
   };
   const b: Any = new Proxy(
      {},
      {
         get: (_t, prop: string) =>
            prop === 'then'
               ? (ok: Any, bad: Any) =>
                    Promise.resolve()
                       .then(() => ({ data: run(), error: null }))
                       .then(ok, bad)
               : (...a: Any[]) => (known[prop]?.(...a), b)
      }
   );
   return b;
};
const check = async (names: string[], auto = false, answered = false, chat: string | null = null) => {
   const store: Record<string, Any[]> = {
      users: [
         {
            id: U,
            username: 'ana',
            display_name: 'Ana Cruz',
            market: 'PH',
            loan_access_status: 'approved',
            account_status: 'active',
            monthly_income: '41k+'
         }
      ],
      telegram_bot_settings: [
         { key: 'kyc_alert_chat_id', value: '-1' },
         ...(auto
            ? [
                 { key: 'income_doc_tiers', value: JSON.stringify([{ min: 0, months: 0, maxShare: 0.9, autoApprove: true }]) },
                 { key: 'income_doc_auto_lean_lend', value: 'on' }
              ]
            : [])
      ],
      income_documents: [
         {
            id: D1,
            user_id: U,
            status: 'pending',
            note: null,
            decision: null,
            requested_amount: 40,
            requested_repay: 44,
            created_at: new Date().toISOString(),
            files: names.map((p) => ({ path: `${U}/${p}`, name: p, mime: /pdf$/.test(p) ? 'application/pdf' : 'image/png' }))
         }
      ]
   };
   const prompts: string[] = [];
   const opinions: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, i: Any) => {
      const body = String(i?.body ?? '');
      if (!String(u?.url ?? u).includes('deepseek')) return Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}'));
      let answer: Any = {
         direction: 'LEND',
         verdict: 'lend',
         note: 'Pay comes in.',
         ask: [],
         repay_chance: 80,
         reasons: [],
         mismatches: [],
         questions: []
      };
      if (body.includes('their_answers_to_our_questions')) opinions.push(body);
      if (body.includes('You read proof-of-income documents')) {
         prompts.push(body);
         const [r, p, g] = [
            body.includes('Test Riyal Wallet'),
            body.includes('Union Bank of the Philippines statement'),
            body.includes('g.png')
         ];
         // What the live reader did with all three at once: one list by date, one currency.
         answer =
            Number(r) + Number(p) + Number(g) > 1
               ? mergeExtracted([riyal(), peso()])
               : r
                 ? riyal()
                 : p
                   ? peso()
                   : {
                        ...empty,
                        doc_type: 'gcash_history',
                        institution: 'GCash',
                        currency: 'PHP',
                        transactions: rows(5, 3, [['2026-12-08', 700, 'Received']])
                     };
      }
      return Promise.resolve(
         new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] }))
      );
   }) as Any;
   const svc: Any = {
      from: (n: string) => table(store, n),
      rpc: () => Promise.resolve({ data: null, error: null }),
      auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
      storage: {
         from: () => ({
            download: (p: string) => Promise.resolve(p.endsWith('/lost.png') ? { data: null, error: { message: 'gone' } } : { data: new Blob([new Uint8Array(FILES[p])]), error: null }),
            createSignedUrl: () => Promise.resolve({ data: null, error: null })
         })
      }
   };
   try {
      await analyseIncomeDocument(svc, D1, 'key');
      await new Promise((r) => setTimeout(r, 200));
      if (answered) {
         // Undecided, one question asked and answered.
         Object.assign(store.income_documents[0], {
            decision: null,
            decided_by: null,
            questions: [{ id: 'q1', en: 'Is this pay every month?', fil: 'Is this pay every month?', type: 'text' }],
            answers: [{ id: 'q1', a: 'Yes, every month' }, ...(chat ? [{ id: 'p2', a: chat }] : [])]
         });
         await reviewWithAnswers(svc, D1, 'key');
      }
   } finally {
      globalThis.fetch = real;
   }
   return { row: store.income_documents[0], prompts, opinions };
};

Deno.test({
   name: 'the whole check on three files from three accounts: no false "edited", every account kept, a person decides',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const { row, prompts } = await check(['riyal.pdf', 'peso.pdf', 'g.png'], true);
      assertEquals(prompts.length, 3); // no read ever saw two files
      assertEquals(row.status, 'done');
      assertEquals(
         [row.extracted.currency, row.extracted.accounts.map((a: Any) => a.institution).sort()],
         ['QAR', ['GCash', 'Union Bank of the Philippines']]
      );
      assertEquals(
         row.flags.filter((f: Any) => ['running_balance', 'balance_math'].includes(f.code)),
         []
      );
      assert(row.risk !== 'red' && row.score > 30, `${row.risk} ${row.score}`);
      assert(row.memo.includes('3 accounts in this send'));
      assertEquals(row.row_keys.length, 13);
      assertEquals(row.decision, null); // never by itself
      assert(!JSON.stringify(row).includes('page_accounts'));
   }
});

Deno.test({
   name: 'their answers to our questions never approve a two-account send; one account still can',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const two = await check(['riyal.pdf', 'peso.pdf'], true, true);
      assertEquals([two.row.extracted.accounts.length, two.row.decision], [1, null]);
      assert(two.opinions.length > 0 && two.opinions.every((b) => b.includes('other_accounts_in_this_send')));
      const one = await check(['riyal.pdf'], true, true);
      assertEquals([one.row.decision, one.row.decided_by], ['approved', 'auto (AI lend, with their answers)']);
      assert(one.opinions.every((b) => !b.includes('other_accounts_in_this_send')));
      // They sent the chat screenshot we asked for, and our read of it gave no answer: its date is not known, so a person looks.
      const unread = await check(['riyal.pdf'], true, true, `photo:${U}/lost.png`);
      assertEquals([unread.row.decision, unread.opinions.length > 0], [null, true]);
   }
});

Deno.test({
   name: 'one file: read exactly as before, with the prompt as it was',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const { row, prompts } = await check(['riyal.pdf']);
      assertEquals(prompts.length, 1);
      assert(!prompts[0].includes('page_accounts') && prompts[0].includes('Read these 1 page(s) as one person'));
      assert(!('accounts' in row.extracted) && !('from_photos' in row.extracted));
   }
});

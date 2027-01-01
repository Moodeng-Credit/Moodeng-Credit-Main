// A file on a proof link that has no copy: made again later, and a person is told. And a sign on a file keeps the link open.
// Everyone and everything here is made up. No AI is called.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { lateLinkFiles, linksDue } from './lateLinkFiles.ts';
import { lateLook } from './lateLooks.ts';
import { keepFound, type PaperChecks } from './paperChecks.ts';
import { balanceFlags } from './incomeDocChecks.ts';
import { signsFromBalance } from './incomeDocs.ts';
import { checkSavedScan, formBalanceDry, linkNews, linkNumbersDry, numbersOff, placesOf } from './paperChecksRun.ts';
import { memoryDb } from './paperTryDb.ts';
import { moneyIn } from './balanceOrder.ts';
import { printedBreaks, printedBreaksLine, PRINTED_BREAKS } from './printedBreaks.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';
import { copyProofFiles } from './proofRequests.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const U = '00000000-0000-4000-8000-000000000001';
const LINK = '00000000-0000-4000-8000-0000000000aa';
const SCAN = '00000000-0000-4000-8000-0000000000bb';
Deno.env.set('TELEGRAM_API_TOKEN', 't');

const net = async (go: () => Promise<unknown>, look: Any = null): Promise<string[]> => {
   const posts: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((url: Any, init: Any) => {
      if (String(url).includes('api.telegram.org')) posts.push(JSON.parse(String(init.body)).text);
      if (String(url).includes('generativelanguage') && look) return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(look) }] } }] }));
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
   }) as typeof fetch;
   try {
      await go();
   } finally {
      globalThis.fetch = real;
   }
   return posts;
};
const file = (n: number, mime = 'image/jpeg') => ({ item: 'papers_bill', path: `t/${n}`, name: `bill-${n}.jpg`, mime });
/** The database's side of it (tested in links_nobody_looked.sh): which files have no copy, and the tries. */
const house = (files: Any[], tries = 0, due = true) => {
   const state = { files, tries, due };
   const m = memoryDb(
      { telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }], users: [{ id: U, display_name: 'Sample Person' }], income_documents: [], document_scans: [], pre_screenings: [] },
      {
         file: (p) => (p === 't/404' ? null : { bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]), mime: 'image/jpeg' }),
         rpc: {
            link_files_due: (a) => (state.files.length && (a.p_link || state.due) ? [{ id: LINK, user_id: U, tries: state.tries, due: state.due, files: state.files }] : []),
            link_files_try: (a) => (a.p_stop ? (state.tries = 4) : state.due ? ++state.tries : null)
         }
      }
   );
   return { ...m, state };
};
const run = async (h: ReturnType<typeof house>, copy: Any, o: Any = {}) => {
   let out: Any;
   const posts = await net(async () => (out = await lateLinkFiles(h.svc, LINK, o, copy, 50)));
   return { out, posts };
};
const none = () => Promise.resolve();

Deno.test('the copy is made again: nobody hears anything', async () => {
   const h = house([file(1), file(2)]);
   const got: Any[] = [];
   const { out, posts } = await run(h, (_l: Any, files: Any[]) => (got.push(...files), (h.state.files = []), Promise.resolve()));
   assertEquals([out, posts, got.map((f) => f.path)], [{ ok: true, copied: 2, left: 0 }, [], ['t/1', 't/2']]);
});

Deno.test('it fails: told once with the names, quiet in between, and theirs after the last try', async () => {
   const h = house([file(1), file(2)]);
   const first = await run(h, none);
   assertEquals([first.out.ok, first.posts.length], [false, 1]);
   for (const w of ['Sample Person', 'bill-1.jpg, bill-2.jpg', 'does not close by itself', 'told nothing']) assertStringIncludes(first.posts[0], w);
   assertEquals([(await run(h, none)).posts.length, (await run(h, () => Promise.reject(new Error('down')))).posts.length], [0, 0]);
   const last = await run(h, () => new Promise((r) => setTimeout(r, 200)));
   assertEquals(last.posts.length, 1);
   assertStringIncludes(last.posts[0], 'Please open them by hand');
   assertStringIncludes(last.posts[0], '4 times');
});

Deno.test('a kind nobody can open: no more tries, a person at once; next to a photo that failed it waits', async () => {
   const h = house([file(1, 'image/heic')]);
   let asked = 0;
   const { posts } = await run(h, () => (asked++, Promise.resolve()));
   assertEquals([asked, h.state.tries, posts.length], [0, 4, 1]);
   assertStringIncludes(posts[0], 'We can’t open that kind of file');
   const both = house([file(1, 'image/heic'), file(2)]);
   await run(both, none);
   assertEquals(both.state.tries, 1);
});

Deno.test('not its turn, a dry run, a file that is gone, more than one read takes', async () => {
   const early = house([file(1)], 1, false);
   assertEquals([(await run(early, none)).out.error, await linksDue(early.svc)], ['not due', []]);
   const dry = house([file(1)]);
   assertEquals([(await run(dry, none, { dry: true })).out, dry.state.tries], [{ ok: true, due: true, tries: 0, files: 1 }, 0]);
   assertEquals(await linksDue(dry.svc), [{ id: LINK, tries: 0 }]);
   let n = -1;
   await run(house([file(404)]), (_l: Any, f: Any[]) => ((n = f.length), Promise.resolve()));
   assertEquals(n, -1, 'nothing to read: no read is started');
   await run(house(Array.from({ length: 25 }, (_, i) => file(i + 1))), (_l: Any, f: Any[]) => ((n = f.length), Promise.resolve()));
   assertEquals(n, 20);
   // The same call as for the other later looks finds it.
   const via = house([file(1)]);
   assertEquals(((await lateLook(via.svc, LINK, { dry: true }, { now: () => 0, aiUp: () => Promise.resolve(true), look: () => Promise.reject(new Error('no')) })) as Any).files, 1);
   const broken = { rpc: () => Promise.resolve({ data: null, error: { message: 'no such function' } }) } as Any;
   assertEquals(await linksDue(broken), [], 'before the migration: the other looks go on');
});

Deno.test('a copy that is saved tells the link which files it has, before our looks', async () => {
   const was = Deno.env.get('DEEPSEEK_API_KEY');
   Deno.env.set('DEEPSEEK_API_KEY', 'k');
   try {
      const told: Any[] = [];
      const m = memoryDb({ kyc_identities: [], pre_screenings: [], document_scans: [] }, { rpc: { document_scan_save: () => SCAN, link_files_copied: (a) => void told.push(a) } });
      const doc: Any = { readable: true, doc_type: 'other', transactions: [], fields: [] };
      const f = (item: string, n: number): Any => ({ item, path: `t/${n}`, name: `${n}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array([n]) });
      await net(() => Promise.all(copyProofFiles(m.svc, { id: LINK, user_id: U }, [f('a', 1), f('b', 2), f('a', 3)], false, (_k: Any, files: Any[]) => Promise.resolve({ read: {} as Any, doc: files[0].name === '2.jpg' ? null : doc }))));
      assertEquals(told, [{ p_link: LINK, p_paths: ['t/1', 't/3'], p_scan: SCAN }], 'the read that gave nothing has no copy');
      await new Promise((r) => setTimeout(r, 50));
   } finally {
      if (was === undefined) Deno.env.delete('DEEPSEEK_API_KEY');
      else Deno.env.set('DEEPSEEK_API_KEY', was);
   }
});

const checks = (more: Partial<PaperChecks>): PaperChecks => ({ v: 1, hold: [], name: { on: null, id: null, level: null }, ...more });
Deno.test('what the team hears about a file of a link: the sign itself, once', () => {
   const edited = checks({ hold: ['edited'], made_with: 'saved by Photoshop' });
   assertStringIncludes(linkNews(edited, null, true) ?? '', 'saved by Photoshop');
   assertEquals(linkNews(edited, edited, true), null, 'read again: said already');
   assertStringIncludes(linkNews(checks({ hold: ['edited', 'reused'], made_with: 'x' }), edited, true) ?? '', 'another account sent the same file');
   assertEquals([linkNews(checks({ hold: ['name_unsure', 'old'] }), null, true), linkNews(checks({ hold: ['sample'], sample: ['Sample'] }), null, true), linkNews(null, null, true)], [null, null, null]);
   assert(linkNews(checks({ hold: ['sample'], sample: ['Sample payslip'] }), null, false));
});

Deno.test('a sample on a copy that was made later is for a person: the account stays as it is', async () => {
   const row: Any = { id: SCAN, user_id: U, origin: 'proof_request', slot: LINK, paths: ['t/1.jpg'], doc_checks: null };
   const m = memoryDb(
      {
         telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }, { key: 'sample_papers', value: 'reject' }], users: [{ id: U, display_name: 'Sample Person', loan_access_status: 'approved' }],
         kyc_identities: [], income_documents: [], document_scans: [row], loans: []
      },
      { rpc: { gemini_api_key: () => 'key', document_scan_checked: (a) => void (row.doc_checks = a.p_checks) } }
   );
   const posts = await net(
      () => checkSavedScan(m.svc, SCAN, { userId: U, origin: 'proof_request', slot: LINK, paths: row.paths, doc: { readable: false, doc_type: 'payslip', transactions: [], fields: [] } as Any, bytes: [new Uint8Array([0xff, 0xd8, 0xff, 1])], late: true }, ['h']),
      { lines: ['SAMPLE PAYSLIP - NOT AN OFFICIAL PAYROLL DOCUMENT'], company: null, addresses: [] }
   );
   assertEquals([row.doc_checks.hold, row.doc_checks.late_find, m.tables.users[0].loan_access_status, posts.length], [['sample'], true, 'approved', 1]);
   assertStringIncludes(posts[0], 'Nothing was decided');
});

const rows = (balances: number[], amount = -10): Any[] => balances.map((balance, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, description: 'Sample', amount, balance }));
/** The text of a PDF as pdf.js gives it: each row its date, reference, amount and balance. */
const asText = (tx: Any[]) => ['Opening balance 100.00', ...tx.map((t, i) => `Nov ${i + 1}, 2026 Payment to Sample 90000000${i}1234 ${Math.abs(t.amount).toFixed(2)} ${t.balance.toFixed(2)}`), 'Page 1 of 1'].join('\n');
/** Three balances changed by hand: 70, 40 and 10 became 270, 240 and 210. */
/** One time for all of them: on a busy computer two calls of new Date() put them in another order. */
const NOW = new Date().toISOString();
const CHANGED = rows([90, 80, 270, 60, 50, 240, 30, 20, 210, 0]);
Deno.test('a balance that does not follow is a sign only when the PDF itself prints it so, and at more than two places', () => {
   const line = printedBreaksLine(printedBreaks(CHANGED, asText(CHANGED))) ?? '';
   for (const w of [PRINTED_BREAKS, 'from 80.00 to 270.00 with a row of −10.00: 180.00 has no row']) assertStringIncludes(line, w);
   assert(printedBreaks([...CHANGED].reverse(), asText(CHANGED)).length > 2, 'our rows the other way round');
   // Our reader copied the balances wrong; the paper is fine.
   const good = rows([90, 80, 70, 60, 50, 40, 30, 20, 10, 0]);
   assertEquals(printedBreaks(CHANGED, asText(good)), []);
   // Our reader left rows out: every number is right, and another row stands between them.
   const long = rows(Array.from({ length: 30 }, (_, i) => 1000 - 10 * i));
   assertEquals(printedBreaks(long.filter((_: Any, i: number) => i % 5 !== 3), asText(long)), []);
   // An amount copied wrong on a list with the newest row on top.
   const down = rows([10, 20, 30, 40, 50, 60, 70, 80]);
   assertEquals(printedBreaks(down.map((t, i) => (i % 2 ? { ...t, amount: -11 } : t)), asText(down)), []);
   // One changed balance is two places: not enough, as on the form.
   const one = rows([90, 80, 270, 60, 50, 40]);
   assertEquals(printedBreaksLine(printedBreaks(one, asText(one))), null);
   assertEquals([printedBreaks(CHANGED, ''), moneyIn('Ref 9257577672600 576.00 5,544.25 PHP1.50 12.345 v1.2')], [[], ['576.00', '5544.25', '1.50']]);
});

Deno.test('a photo never gives a numbers sign; what the reader saw stays one; the dry list says why the others fall away', async () => {
   const doc: Any = { doc_type: 'bank_statement', transactions: CHANGED };
   const pdf = makeStatementPdf(asText(CHANGED).split('\n'));
   assertEquals(await numbersOff(doc, [{ mime: 'image/jpeg', bytes: new Uint8Array([1]) }]), []);
   assertEquals((await numbersOff(doc, [{ mime: 'application/pdf', bytes: pdf }])).length, 1);
   assertEquals((await numbersOff({ ...doc, transactions: [], accounts: [doc] }, [{ mime: 'application/pdf', bytes: pdf }])).length, 1, 'a second account in the same file');
   const c = checks({ numbers: ['x at 3 places'] });
   assertStringIncludes(linkNews(checks({}), null, true, ['Row 4 is in another font']) ?? '', 'it looks changed: Row 4 is in another font');
   assertEquals([linkNews(c, null, true), linkNews(c, c, true, ['Row 4 is in another font'])], ['🟠 x at 3 places', null]);
   assertEquals(keepFound(checks({}), c)?.numbers, c.numbers, 'a later look at the name keeps them');
   const copy = (id: string, path: string, extracted: Any): Any => ({ id, origin: 'proof_request', readable: true, slot: LINK, paths: [path], doc_type: 'bank_statement', created_at: NOW, extracted });
   const m = memoryDb(
      { document_scans: [copy('a', 't/1.pdf', doc), copy('b', 't/2.jpg', doc), copy('c', 't/3.pdf', { ...doc, transactions: rows([90, 80, 270, 60]) }), copy('d', 't/other.pdf', doc), copy('e', 't/5.jpg', { ...doc, transactions: [], visual_anomalies: ['Net pay is off'] }), copy('f', 't/6.pdf', { ...doc, transactions: rows([90, 80]) })] },
      { file: (p) => ({ mime: 'application/pdf', bytes: p === 't/other.pdf' ? makeStatementPdf(['Nothing of it 1.00']) : pdf }) }
   );
   const dry: Any = await linkNumbersDry(m.svc, 30);
   assertEquals([dry.copies, dry.would_hold, dry.found.map((f: Any) => f.copy), m.writes.length], [6, 2, ['a', 'e'], 0]);
   assertEquals(dry.falls_away.map((f: Any) => [f.copy, f.why_not.split(':')[0]]), [['b', 'photos'], ['c', 'at most two places the PDF prints so'], ['d', 'our read']]);
   assertEquals([dry.found[0].explained, dry.found[0].in_the_pdf, dry.found[0].rows[0].at, dry.found[0].rows[0].around.length], [{}, { printed: 6, lost: 0, misread: 0, rows_we_lost: 0 }, 'T3', 5]);
   assertEquals(dry.places_in_pdfs.printed, 8, 'six on one copy, two on another');
});

// A GCash PDF: three times GCash printed a payment above the cash-in of the same minute that paid for it. The text of a PDF has no columns, so our
// reader guesses in or out from the words: some are the wrong way round.
const GCASH: Any[] = [
   ['2026-11-01', 500, 620.26], ['2026-11-02', -50, 450.26], ['2026-11-02', -120, 500.26], ['2026-11-03', -450, 0.26], ['2026-11-04', -104, 146.26], ['2026-11-04', 250, 250.26],
   ['2026-11-05', -100, 46.26], ['2026-11-06', 518, 562.26], ['2026-11-06', -2, 44.26], ['2026-11-06', -40, 522.26], ['2026-11-07', -22.26, 500], ['2026-11-07', -200, 300], ['2026-11-08', -10, 290]
].map(([date, amount, balance]) => ({ date, amount, balance, description: 'Sample', page: 1, source_text: '' }));
Deno.test('GCash prints two rows of one minute the other way round: no sign, on a link or on the form, also with in and out read wrong', async () => {
   const read = (tx: Any[]): Any => ({ doc_type: 'gcash_history', readable: true, transactions: tx, opening_balance: null, closing_balance: null });
   const wrongWay = GCASH.map((t, i) => ([1, 4, 5, 8].includes(i) ? { ...t, amount: -t.amount } : t));
   for (const tx of [GCASH, wrongWay, [...GCASH].reverse(), [...wrongWay].reverse()]) {
      const places = placesOf(read(tx));
      assertEquals([places.not_explained, Object.keys(places.explained), places.explained.order >= 3], [0, ['order'], true], JSON.stringify(places));
      assertEquals(balanceFlags({ ...read(tx), transactions: signsFromBalance(tx).transactions }, false), []);
   }
   const pdf = [{ mime: 'application/pdf', bytes: makeStatementPdf(asText(GCASH).split('\n')) }];
   assertEquals(await numbersOff(read(wrongWay), pdf), []);
   // A number changed inside one of those pairs: the balance, or the amount. No order explains it.
   for (const change of [{ balance: 3146.26 }, { amount: -1104 }]) {
      const bad = GCASH.map((t, i) => (i === 4 ? { ...t, ...change } : t));
      const [flag] = balanceFlags({ ...read(bad), transactions: signsFromBalance(bad).transactions }, false);
      assertEquals(flag?.code, 'running_balance', JSON.stringify(change));
      assert(placesOf(read(bad)).rows.some((r) => r.around.some((x: Any) => x[1] === bad[4].amount && x[2] === bad[4].balance)), 'the rows are shown');
   }
   // Three changed numbers, each inside a pair: a sign on a link too.
   const three = GCASH.map((t, i) => ([1, 4, 8].includes(i) ? { ...t, balance: t.balance + 3000 } : t));
   assertStringIncludes((await numbersOff(read(three), [{ mime: 'application/pdf', bytes: makeStatementPdf(asText(three).split('\n')) }]))[0], '3,450.26');
});

Deno.test('the form, dry: which saved papers lose their balance flag today, which keep it and with which rows; nothing is written', async () => {
   const red = [{ code: 'running_balance', severity: 'red', detail: 'x' }];
   const paper = (id: string, tx: Any[], flags: Any[], mime = 'application/pdf'): Any => ({ id, status: 'done', doc_type: 'gcash_history', created_at: NOW, decision: null, verdict: 'needs_review', files: [{ mime }], flags, extracted: { doc_type: 'gcash_history', readable: true, transactions: tx } });
   const m = memoryDb({ income_documents: [paper('order', GCASH, red), paper('changed', CHANGED, red), paper('photo', CHANGED, [], 'image/png'), paper('fine', rows([90, 80, 70]), [])] }, {});
   const out: Any = await formBalanceDry(m.svc, 30);
   // All of one moment: then they come by their id.
   out.papers.sort((a: Any, b: Any) => ['order', 'changed', 'photo'].indexOf(a.paper) - ['order', 'changed', 'photo'].indexOf(b.paper));
   assertEquals([out.histories, out.running_balance_was, out.loses_it, out.keeps_it, out.gets_it, out.papers.map((p: Any) => p.paper), m.writes.length], [4, 2, 1, 1, 0, ['order', 'changed', 'photo'], 0]);
   assertEquals([out.papers[0].now, out.papers[1].now, out.papers[2].now, out.papers[1].rows[0].at], [[], ['running_balance (red)'], ['read_unreliable (orange)'], 'T3']);
});

Deno.test('the form, dry: an old saved read is said as that, not as a new mark; lost rows are put in first and counted', async () => {
   const bare = (date: string, amount: number): Any => ({ date, amount, balance: null, description: 'Transfer', page: 1, source_text: '' });
   const old = (id: string, created_at: string): Any => ({
      id, status: 'done', doc_type: 'bank_statement', created_at, decision: 'approved', verdict: 'looks_good', files: [{ mime: 'application/pdf' }], flags: [],
      extracted: { doc_type: 'bank_statement', readable: true, opening_balance: 100, closing_balance: 800, transactions: [bare('2026-11-03', 5000), bare('2026-11-10', -3900), bare('2026-11-12', -200)] }
   });
   const good = rows([90, 80, 70, 60, 50, 40, 30, 20, 10, 0]);
   const short = { ...old('short', NOW), doc_type: 'gcash_history', files: [{ mime: 'application/pdf', path: 'u/a.pdf' }], extracted: { doc_type: 'gcash_history', readable: true, transactions: good.filter((_: Any, i: number) => i !== 4) } };
   const m = memoryDb({ income_documents: [old('old', '2026-12-12T01:00:00Z'), old('new', '2026-12-20T01:00:00Z'), short] }, { file: () => ({ mime: 'application/pdf', bytes: makeStatementPdf(asText(good).split('\n')) }) });
   const out: Any = await formBalanceDry(m.svc, 20_000);
   const of = (id: string) => out.papers.find((p: Any) => p.paper === id);
   assertEquals([of('old').now, typeof of('old').old_read, of('old').sum], [[], 'string', { closing_minus_rows: -200, rows: 3, rows_without_balance: 3, one_row_is_that_much: true }]);
   assertEquals([of('new').now, of('new').old_read], [['balance_math (red)'], undefined]);
   assertEquals([of('short').put_in, of('short').now, out.places_in_pdfs.put_in, out.places_in_pdfs.rows_we_lost], [1, [], 1, 0]);
});

// A file on a proof link that has no copy: made again later, and a person is told. And a sign on a file keeps the link open.
// Everyone and everything here is made up. No AI is called.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { lateLinkFiles, linksDue } from './lateLinkFiles.ts';
import { lateLook } from './lateLooks.ts';
import { keepFound, type PaperChecks } from './paperChecks.ts';
import { checkSavedScan, linkNews, linkNumbersDry, numbersOff } from './paperChecksRun.ts';
import { memoryDb } from './paperTryDb.ts';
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
Deno.test('numbers that do not follow, by the form’s own check, and what the reader saw: the team hears both', async () => {
   const good: Any = { doc_type: 'bank_statement', transactions: rows([90, 80, 70, 60, 50]) };
   const bad: Any = { ...good, transactions: rows([90, 80, 270, 260, 250]) };
   assertEquals([numbersOff(good), numbersOff({ doc_type: 'payslip', transactions: [] } as Any)], [[], []]);
   assertEquals([numbersOff(bad).length, numbersOff({ ...good, transactions: [], accounts: [bad] }).length], [1, 1]);
   assertStringIncludes(numbersOff(bad)[0], 'T3');
   assert(/misread/.test(numbersOff(bad, true)[0]), 'on a photo it is called what it most likely is');
   const c = checks({ numbers: numbersOff(bad) });
   assertStringIncludes(linkNews(c, null, true, ['Row 4 is in another font']) ?? '', 'it looks changed: Row 4 is in another font');
   assertStringIncludes(linkNews(c, null, true) ?? '', 'T3');
   assertEquals(linkNews(c, c, true, ['Row 4 is in another font']), null, 'once');
   assertEquals(keepFound(checks({}), c)?.numbers, c.numbers, 'a later look at the name keeps them');
   const m = memoryDb({ document_scans: [{ id: SCAN, origin: 'proof_request', readable: true, slot: LINK, paths: ['t/1.pdf'], doc_type: 'bank_statement', created_at: new Date().toISOString(), extracted: bad }, { id: 'b', origin: 'proof_request', readable: true, slot: LINK, paths: ['t/2.pdf'], doc_type: 'bank_statement', created_at: new Date().toISOString(), extracted: good }] }, {});
   const dry: Any = await linkNumbersDry(m.svc, 30);
   assertEquals([dry.copies, dry.would_hold, dry.links, m.writes.length], [2, 1, 1, 0]);
});

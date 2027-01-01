// "No answer" is never "clean" on a proof link, at sign-up, and when our own database does not say whether another account sent the paper.
// Everyone and everything here is made up. No AI is called.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { heldDue, heldKind, heldPlan } from './heldAsk.ts';
import { onlyMoneyIn } from './incomeDocChecks.ts';
import { photoFindings } from './incomeDocPhotos.ts';
import { afterGradeLook, type CopyLook, lateScanLook, lateSignLook, neverChecked, openDue } from './lateCopies.ts';
import { lateLook, startLateLooks } from './lateLooks.ts';
import { GARBLED_UNCHECKED_FLAG, NOT_LOOKED_MARK, type NotLooked, notLookedOf, OTHERS_UNCHECKED_FLAG, SAMPLE_UNCHECKED_FLAG } from './notLooked.ts';
import { askedThrice, seenOnOthers } from './othersLook.ts';
import { keepFound, type PaperChecks } from './paperChecks.ts';
import { checkSavedScan, openNow } from './paperChecksRun.ts';
import { memoryDb } from './paperTryDb.ts';
import { aiNotesOf } from './preScreenCard.ts';
import { gradePreScreening } from './preScreening.ts';
import { gradeWarnings, plainRedFlags } from './preScreeningAsk.ts';
import { photoUnread } from './unreadPhotos.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const U = '00000000-0000-4000-8000-000000000001';
const LINK = '00000000-0000-4000-8000-0000000000aa';
const SCAN = '00000000-0000-4000-8000-0000000000bb';
const SIGN = '00000000-0000-4000-8000-0000000000cc';
const NOW = Date.parse('2026-12-31T12:00:00Z');
const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const quick = () => Promise.resolve();
Deno.env.set('TELEGRAM_API_TOKEN', 't');
Deno.env.delete('DEEPSEEK_API_KEY');

/** Runs it with a fake network. `ai` = what the look for "sample" says; null = no answer. Back comes what was posted. */
const net = async (ai: (() => Any) | null, go: () => Promise<unknown>): Promise<Any[]> => {
   const posts: Any[] = [];
   const real = globalThis.fetch;
   const wait = globalThis.setTimeout;
   globalThis.fetch = ((url: Any, init: Any) => {
      if (String(url).includes('api.telegram.org')) {
         posts.push(JSON.parse(String(init.body)));
         return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
      }
      if (String(url).includes('generativelanguage')) {
         const said = ai?.();
         return Promise.resolve(said ? Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(said) }] } }] }) : new Response('busy', { status: 400 }));
      }
      return Promise.resolve(Response.json({}));
   }) as typeof fetch;
   // The waits between two tries are not waited for here.
   globalThis.setTimeout = ((f: Any, ms?: number, ...a: Any[]) => wait(f, ms && ms < 10_000 ? 0 : ms, ...a)) as Any;
   try {
      await go();
   } finally {
      globalThis.fetch = real;
      globalThis.setTimeout = wait;
   }
   return posts;
};
const db = (tables: Any = {}) => {
   const m = memoryDb(
      {
         telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }, { key: 'sample_papers', value: 'reject' }],
         users: [{ id: U, username: 'sample', display_name: 'Sample Person', loan_access_status: 'approved' }],
         kyc_identities: [{ user_id: U, full_name: 'Sample Person', session_created_at: at(99) }],
         income_documents: [], document_scans: [], pre_screenings: [], ...tables
      },
      {
         file: () => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]), mime: 'image/jpeg' }),
         rpc: {
            gemini_api_key: () => 'key',
            document_scan_checked: (a, t) => void Object.assign(t.document_scans.find((s: Any) => s.id === a.p_id) as Any, { doc_checks: a.p_checks })
         }
      }
   );
   return m;
};
/** The same database, but some questions get no answer. */
const broken = (svc: Any, when: (table: string, method: string) => boolean) => ({
   ...svc,
   from: (table: string) => {
      const q = svc.from(table);
      const none: Any = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: Any) => ok({ data: null, error: { message: 'canceling statement due to statement timeout' } }) : () => none) });
      return new Proxy(q, { get: (t, k: string) => (when(table, k) ? () => none : k === 'then' ? t[k] : (...a: Any[]) => {
         const next = t[k](...a);
         return new Proxy(next, { get: (n, j: string) => (when(table, j) ? () => none : n[j]) });
      }) });
   }
});

Deno.test('did another account send it: asked three times, and a question without an answer is said', async () => {
   let n = 0;
   const err = { data: null, error: { message: 'timeout' } };
   assertEquals(await askedThrice(() => (n++, Promise.resolve(n < 3 ? err : { data: [{ user_id: 'x' }], error: null })), quick), [{ user_id: 'x' }]);
   n = 0;
   assertEquals([await askedThrice(() => (n++, Promise.resolve(err)), quick), n], [null, 3]);
   assertEquals(await askedThrice(() => Promise.reject(new Error('gone')), quick), null);
   const m = db({ income_documents: [{ id: 'a', user_id: 'other', file_hashes: ['h1'], row_keys: ['1', '2', '3', '4', '5'], id_hashes: ['i'] }] });
   const all = { hashes: ['h1'], keys: ['1', '2', '3', '4', '5'], idHashes: ['i'] };
   const seen = await seenOnOthers(m.svc, U, all, quick);
   assertEquals([seen.answered, seen.files.length, seen.rows.length, seen.ids.length], [true, 1, 1, 1]);
   assertEquals((await seenOnOthers(m.svc, U, { hashes: ['h1'], keys: ['1'] }, quick)).rows, [], 'under five rows is not asked');
   assertEquals((await seenOnOthers(broken(m.svc, (_t, k) => k === 'overlaps'), U, all, quick)).answered, false);
});

const scan = (more: Any = {}) => ({
   id: SCAN, user_id: U, origin: 'proof_request', slot: LINK, paths: ['t/1.jpg', 't/2.jpg'], doc_type: 'payslip', readable: true, file_hashes: ['h1'], created_at: at(1),
   extracted: { readable: true, doc_type: 'payslip', holder_name: 'Sample Person', period_end: '2026-12-15', transactions: [], fields: [], payslip: { net_pay: 12000 } }, doc_checks: null, ...more
});
const send = (r: Any) => ({ userId: U, origin: r.origin, slot: r.slot, paths: r.paths, doc: r.extracted, bytes: r.paths.map((_p: string, i: number) => new Uint8Array([0xff, 0xd8, 0xff, i])) });
const NOTHING = { lines: [], company: null, addresses: [] };

Deno.test('a link: no answer is kept on the copy, the team hears which files, the borrower nothing', async () => {
   const m = db({ document_scans: [scan()] });
   const row = m.tables.document_scans[0];
   const posts = await net(null, () => checkSavedScan(m.svc, SCAN, send(row), ['h1']));
   const open = row.doc_checks.not_looked as NotLooked;
   assertEquals([row.doc_checks.hold, open.codes, open.files], [[], [SAMPLE_UNCHECKED_FLAG], ['t/1.jpg', 't/2.jpg']]);
   assertEquals([posts.length, posts[0].chat_id], [1, '-1']);
   for (const w of ['Sample Person', '1.jpg', '2.jpg', 'does not close by itself']) assertStringIncludes(posts[0].text, w);
   // The same files read again (they answered a question), still no answer: not said twice.
   assertEquals((await net(null, () => checkSavedScan(m.svc, SCAN, send(row), ['h1']))).length, 0);
   assertEquals(row.doc_checks.not_looked.files.length, 2);
   // And with an answer it is over.
   assertEquals((await net(() => NOTHING, () => checkSavedScan(m.svc, SCAN, send(row), ['h1']))).length, 0);
   assertEquals([row.doc_checks.not_looked, row.doc_checks.late_find], [undefined, undefined]);
   // From now on a read without an answer takes nothing away: these files were looked at.
   assertEquals((await net(null, () => checkSavedScan(m.svc, SCAN, send(row), ['h1']))).length, 0);
   assertEquals(row.doc_checks.not_looked, undefined);
});

Deno.test('a link: the question about other accounts fails; a history page is marked and not posted; the switch off changes nothing', async () => {
   const m = db({ document_scans: [scan()] });
   const row = m.tables.document_scans[0];
   const svc = broken(m.svc, (_t, k) => k === 'overlaps');
   const posts = await net(() => NOTHING, () => checkSavedScan(svc, SCAN, send(row), ['h1']));
   assertEquals([row.doc_checks.not_looked.codes, posts.length], [[OTHERS_UNCHECKED_FLAG], 1]);
   const page = db({ document_scans: [scan({ origin: 'statement', slot: null })] });
   assertEquals((await net(null, () => checkSavedScan(page.svc, SCAN, send(page.tables.document_scans[0]), ['h1']))).length, 0);
   assertEquals(page.tables.document_scans[0].doc_checks.not_looked.codes, [SAMPLE_UNCHECKED_FLAG]);
   const off = db({ document_scans: [scan()], telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }] });
   assertEquals((await net(null, () => checkSavedScan(off.svc, SCAN, send(off.tables.document_scans[0]), ['h1']))).length, 0);
   assertEquals(off.tables.document_scans[0].doc_checks.not_looked, undefined);
});

Deno.test('what is open: only what had no answer before either', () => {
   const was = (not_looked?: Any): PaperChecks => ({ v: 1, hold: [], name: { on: null, id: null, level: null }, ...(not_looked ? { not_looked } : {}) });
   assertEquals(openNow(null, ['a'], false, 'now')?.files, ['a']);
   assertEquals(openNow(was(), ['a'], true, 'now'), null);
   assertEquals(openNow(was({ codes: [SAMPLE_UNCHECKED_FLAG], files: ['a'], line: '' }), ['a', 'b'], true, 'now')?.files, ['a']);
   assertEquals(notLookedOf([{ code: SAMPLE_UNCHECKED_FLAG, files: [] }]), null);
   assertEquals(keepFound(was(), was({ codes: ['x'], files: [], line: 'x' }))?.not_looked?.codes, ['x'], 'a later look at the name keeps it');
});

const open = (more: Any = {}): NotLooked => ({ ...notLookedOf([{ code: SAMPLE_UNCHECKED_FLAG, files: ['t/1.jpg'] }])!, since: at(1), at: at(1), ...more });
const marked = (n: NotLooked, more: Any = {}) => scan({ doc_checks: { v: 1, hold: [], name: { on: null, id: null, level: null }, not_looked: n }, ...more });
const look = (more: Partial<CopyLook> = {}): CopyLook => ({ print: null, garbled: null, others: null, left: [], ...more });
const late = async (row: Any, l: CopyLook, now = NOW, o: Any = {}) => {
   const m = db({ document_scans: [row] });
   let out: Any;
   const posts = await net(null, async () => (out = await lateScanLook(m.svc, structuredClone(m.tables.document_scans[0]) as Any, o, { now: () => now, look: () => Promise.resolve(l) })));
   return { out, posts, row: m.tables.document_scans[0] };
};
const FOUND = { sample: { level: 'fake' as const, words: ['SAMPLE PAYSLIP'] }, printed: [] };

Deno.test('later, a copy: answered and clean = the mark goes; a find waits for a person and decides nothing', async () => {
   const clean = await late(marked(open()), look());
   assertEquals([clean.out.ok, clean.row.doc_checks.not_looked, clean.row.doc_checks.late_find, clean.posts.length], [true, undefined, undefined, 0]);
   const found = await late(marked(open()), look({ print: FOUND as Any }));
   assertEquals([found.row.doc_checks.hold, found.row.doc_checks.late_find, found.row.doc_checks.not_looked, found.posts.length], [['sample'], true, undefined, 1]);
   assertStringIncludes(found.posts[0].text, 'Nothing was decided');
   const page = await late(marked(open(), { origin: 'statement', slot: null }), look({ print: FOUND as Any, others: true }));
   assertEquals([page.row.doc_checks.hold, page.row.doc_checks.sample, page.row.doc_checks.late_find], [[], ['SAMPLE PAYSLIP'], true], 'a history page is told, not held');
   assertEquals(keepFound({ v: 1, hold: [], name: { on: null, id: null, level: null } }, page.row.doc_checks)?.hold, []);
   const other = await late(marked(open({ codes: [OTHERS_UNCHECKED_FLAG], files: [] })), look({ others: true }));
   assertEquals([other.row.doc_checks.hold, other.posts.length], [['reused'], 1]);
});

Deno.test('later, a copy: no answer counts the try and keeps the mark; after the last one a person is told; never twice at once', async () => {
   const none = look({ left: [{ code: SAMPLE_UNCHECKED_FLAG, files: ['t/1.jpg'] }] });
   const first = await late(marked(open()), none);
   assertEquals([first.out.ok, first.row.doc_checks.not_looked.tries, first.row.doc_checks.not_looked.since, first.posts.length], [false, 1, at(1), 0]);
   assertEquals((await late(first.row, none, NOW + 3_600_000)).out.error, 'not due');
   const last = await late(marked(open({ tries: 3, at: at(12), since: at(20) })), none);
   assertEquals([last.row.doc_checks.not_looked.tries, last.posts.length], [4, 1]);
   assert(!last.posts[0].text.includes('look again by ourselves'), last.posts[0].text);
   const m = db({ document_scans: [marked(open({ at: at(0.5) }))] });
   assertEquals(((await lateScanLook(m.svc, marked(open()) as Any, {}, { now: () => NOW, look: () => Promise.resolve(look()) })) as Any).error, 'taken');
   const dry = await late(marked(open()), look(), NOW, { dry: true });
   assertEquals([dry.out.ok, dry.row.doc_checks.not_looked.tries], [true, undefined]);
   assertEquals([openDue(open({ tries: 4 }), NOW), openDue(open({ since: at(80), at: at(1) }), NOW), openDue(null, NOW)], [false, false, false]);
});

Deno.test('a copy off a link whose checks were never saved is looked at later too, and gets its checks', async () => {
   assertEquals([neverChecked(scan() as Any)?.codes, neverChecked(scan({ origin: 'statement' }) as Any), neverChecked(marked(open()) as Any)], [[SAMPLE_UNCHECKED_FLAG, OTHERS_UNCHECKED_FLAG], null, null]);
   const m = db({ document_scans: [scan()] });
   const posts = await net(() => NOTHING, () => lateLook(m.svc, SCAN, {}, { now: () => NOW, aiUp: () => Promise.resolve(true), look: () => Promise.reject(new Error('the other kind')) }));
   assertEquals([m.tables.document_scans[0].doc_checks.name.level, m.tables.document_scans[0].doc_checks.not_looked, posts.length], ['same', undefined, 0]);
});

const LINE = notLookedOf([{ code: SAMPLE_UNCHECKED_FLAG, files: ['p/1.jpg'] }], () => 'slip.jpg')!;
const sign = (more: Any = {}): Any => ({
   id: SIGN, user_id: U, name: 'Sample Person', status: 'graded', team_decision: null, team_card: { chat: 1, msg: 1 }, graded_at: at(1), followup_sent_at: null, files_removed_at: null,
   income_files: [{ path: 'p/1.jpg', name: 'slip.jpg', mime: 'image/jpeg' }],
   grade: { flags: [LINE.line, 'talks fast'], not_looked: { ...LINE, since: at(1), at: at(1) } },
   auto_check: { stage: 'grade', result: 'held', flags: [LINE.line], at: at(1), runs: 1 }, ...more
});

Deno.test('sign-up: it stops the automatic yes as our own failure, and is never a question to them', () => {
   const s = sign();
   assertEquals(gradeWarnings(s.grade), ['talks fast']);
   assert(plainRedFlags(s.grade).includes(LINE.line));
   assertEquals([heldKind(LINE.line), heldPlan([LINE.line])], ['ours', 'again']);
   assertEquals(aiNotesOf([LINE.line]), []);
   assertEquals(heldDue(s, plainRedFlags(s.grade), NOW), false, 'still open: the look goes first');
   assert(!/borrower has|send|sample paper/i.test(LINE.line));
});

Deno.test('the grade itself: a look without an answer is on the card and in the grade, one with an answer is not', async () => {
   const graded = async (answers: boolean, on = true) => {
      const m = db({
         ...(on ? { telegram_bot_settings: [{ key: 'sample_papers', value: 'reject' }, { key: 'garbled_words', value: 'on' }] } : { telegram_bot_settings: [] }),
         pre_screenings: [{
            id: SIGN, token: 'tok', name: 'Sample Person', user_id: null, status: 'sent', created_at: at(2), sent_at: at(1), graded_at: null, grade: null, team_decision: null, intake_flow: false, intake_reads: null,
            questions: [{ id: 'pay', text: 'What do you earn?', kind: 'text', good: '' }], answers: [{ q: 'pay', text: 'I earn 15,000 a month' }],
            income_files: [{ path: 'tok/a.jpg', name: 'slip.jpg', mime: 'image/jpeg' }]
         }]
      });
      const grade = { answers: [{ q: 'pay', score: 8, note: '' }], income: null, medical: null, flags: [], summary: 'Fine.', repay_chance: 70, reasons: [] };
      const real = globalThis.fetch;
      const wait = globalThis.setTimeout;
      globalThis.setTimeout = ((f: Any, ms?: number, ...a: Any[]) => wait(f, ms && ms < 10_000 ? 0 : ms, ...a)) as Any;
      globalThis.fetch = ((url: Any, init: Any) => {
         if (!String(url).includes('generativelanguage')) return Promise.resolve(Response.json({}));
         const isLook = /You copy printed text from photos of papers|Proofread this paper/.test(String(init.body));
         if (isLook && !answers) return Promise.resolve(new Response('busy', { status: 400 }));
         return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(isLook ? { ...NOTHING, wrong_words: [], names: [] } : grade) }] } }] }));
      }) as typeof fetch;
      try {
         await gradePreScreening(m.svc, SIGN, undefined, { quiet: true });
      } finally {
         globalThis.fetch = real;
         globalThis.setTimeout = wait;
      }
      return m.tables.pre_screenings[0].grade;
   };
   const open = await graded(false);
   assertEquals([open.not_looked.codes, open.not_looked.files], [[SAMPLE_UNCHECKED_FLAG, GARBLED_UNCHECKED_FLAG], ['tok/a.jpg']]);
   assert(open.flags.some((f: string) => f.startsWith(NOT_LOOKED_MARK) && f.includes('slip.jpg')));
   assertEquals([(await graded(true)).not_looked, (await graded(false, false)).not_looked], [undefined, undefined]);
});

Deno.test('sign-up, later: clean = the check runs again by itself; decided or asked = the line goes from it too', () => {
   const after = afterGradeLook(sign(), LINE, look(), '2026-12-31');
   assertEquals([after.grade.not_looked, after.grade.flags, after.found], [undefined, ['talks fast'], []]);
   assertEquals(heldDue({ ...sign(), grade: after.grade, auto_check: after.auto_check }, plainRedFlags(after.grade as Any), NOW), true);
   for (const more of [{ team_decision: 'good' }, { followup_sent_at: at(1) }, { auto_check: { stage: 'loan', flags: [LINE.line] } }]) assertEquals(afterGradeLook(sign(more), LINE, look(), '2026-12-31').auto_check?.flags, []);
   const both = afterGradeLook(sign({ auto_check: { stage: 'grade', flags: ['nobody on camera in an answer', LINE.line] } }), LINE, look(), '2026-12-31');
   assertEquals(both.auto_check?.flags, ['nobody on camera in an answer']);
});

Deno.test('sign-up, later: a sample found now is for a person, never the automatic no', async () => {
   const after = afterGradeLook(sign({ team_decision: 'good' }), LINE, look({ print: FOUND as Any, garbled: '🖨️ words' }), '2026-12-31');
   assertEquals([after.grade.sample_paper?.fake, after.grade.garbled_print, after.found.length], [false, '🖨️ words', 2]);
   assertEquals(after.auto_check?.flags, after.found, 'so "all clean" stops at it');
   const m = db({ pre_screenings: [sign()] });
   const posts = await net(null, () => lateSignLook(m.svc, sign(), {}, { now: () => NOW, look: () => Promise.resolve(look({ print: FOUND as Any })) }));
   const r = m.tables.pre_screenings[0];
   assertEquals([r.team_decision, r.status, r.grade.not_looked, r.grade.sample_paper.fake, posts.length, posts[0].chat_id], [null, 'graded', undefined, false, 1, '-1']);
   // No answer again, with the real look.
   const again = db({ pre_screenings: [sign()] });
   await net(null, () => lateSignLook(again.svc, sign(), {}, { now: () => NOW }));
   assertEquals([again.tables.pre_screenings[0].grade.not_looked.tries, again.tables.pre_screenings[0].grade.not_looked.files], [1, ['p/1.jpg']]);
   assertStringIncludes(again.tables.pre_screenings[0].grade.not_looked.line, 'slip.jpg');
});

Deno.test('the sweep starts all kinds, and leaves the ones that are not due', async () => {
   const m = db({ document_scans: [marked(open()), { ...marked(open({ at: at(0.1) })), id: 'later' }, { ...scan(), id: 'never' }, { ...scan({ origin: 'statement' }), id: 'old' }], pre_screenings: [sign(), sign({ id: 'no', team_decision: 'not_fit' })] });
   const started: string[] = [];
   await startLateLooks(m.svc, { now: NOW }, (id) => void started.push(id), () => Promise.resolve(true));
   assertEquals(started.sort(), [SCAN, SIGN, 'never'].sort());
});

Deno.test('a picture that is no paper is a clear answer; a blurred paper stays unreadable', () => {
   const unread = (unreadable_reason: string, doc_type = 'other', alone = true) => photoUnread({ readable: false, unreadable_reason, doc_type }, false, alone);
   for (const why of ['Selfie-style picture of a person (blurry head and shoulders), no document and no text', 'Blurry photo of a room, no paper in it', 'Blank white picture, nothing on it', 'Avatar or user profile illustration, not a financial document'])
      assertEquals(unread(why), false, why);
   for (const why of ['Too blurry to read', 'Blurry photo of a payslip on a table', 'A person holding a paper, too blurry to read', 'Blurry picture of numbers', 'Blank payslip form']) assertEquals(unread(why), true, why);
   assertEquals(unread('Too blurry: it looks like a payslip, but no name, date or amount can be read', 'payslip'), true);
   assertEquals(unread('A person, too blurry', 'payslip'), true, 'the reader took it for a payslip');
   assertEquals(unread('Blank white picture', 'other', false), true, 'next to other pages it may be a page of the paper');
});

Deno.test('the betting read of a list that is no account history: "no lines" is its answer, not a failed check', () => {
   const doc = (doc_type: string, amounts: number[], more: Any = {}): Any => ({ doc_type, transactions: amounts.map((amount) => ({ amount })), ...more });
   assertEquals(
      [doc('gig_earnings', [722, 0, 860]), doc('seller_payout', [389]), doc('remittance', [12000]), doc('other', [850, 1113]), doc('gcash_history', [500]), doc('bank_statement', [500]), doc('payslip', [500]), doc('other', [850, -50]), doc('gig_earnings', [700], { accounts: [doc('gcash_history', [5])] })].map(onlyMoneyIn),
      [true, true, true, true, false, false, false, false, false]
   );
   const read: Any = { files: 1, ok: true, lines: 0, listed: [], ai: [], error: null };
   assertEquals(photoFindings(null, read, { redCode: 'gambling', history: true, rowsFromPhotos: 0 }), { red: null, hold: [], photos: 'checked' });
   // The look itself failed: still said.
   assertEquals(photoFindings(null, { ...read, ok: false }, { redCode: 'gambling', history: true, rowsFromPhotos: 0 }).photos, 'not_checked');
   assertEquals(photoFindings(null, read, { redCode: 'gambling', history: true, rowsFromPhotos: 7 }).photos, 'not_checked', 'a history whose rows it did not see');
});

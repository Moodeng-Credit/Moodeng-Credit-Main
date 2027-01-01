// Is the newest end of a history in its photos (listTop.ts)? Made-up papers and faked answers, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { claudeInstead, hashesBefore, type LineQuestion, type LineRow, type LineStore, questionOf, waitsForClaude } from './claudeLine.ts';
import { readIncomeDoc } from './incomeDocs.ts';
import { GCASH_ROW_NOTE } from './gcashRow.ts';
import { LIST_TOP_NOTE, listTopCheck, listTopOf, pageTop } from './listTop.ts';
import { setMainAi } from './mainAi.ts';
import { makePhotoReader, PHOTO_NOTE } from './photoReader.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const TODAY = '2026-12-31';
const row = (date: string, amount = 500) => ({ date, description: `Received ${date} ${amount}`, amount, balance: null, page: 1, source_text: `${date} ${amount}` });
const page = (dates: string[], more: Record<string, unknown> = {}) => ({
   readable: true, unreadable_reason: null, doc_type: 'gcash_history', holder_name: null, institution: 'GCash', institution_shown: 'yes', currency: 'PHP',
   period_start: null, period_end: null, opening_balance: null, closing_balance: null, payslip: null, fields: [], visual_anomalies: [], id_numbers: [],
   transactions: dates.map((d, i) => row(d, 500 + i)), ...more
});
/** One answer per photo, by the photo's last byte. */
const readOf = async (answers: unknown[], opts: Any = {}) => {
   setMainAi({ gemini: false, key: null });
   const prompts: string[] = [];
   const fetchImpl = ((_u: Any, init: Any) => {
      const body = JSON.parse(String(init.body));
      prompts.push(body.systemInstruction.parts[0].text);
      const at = atob(body.contents[0].parts.find((p: Any) => p.inlineData).inlineData.data).charCodeAt(3);
      return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answers[at - 1]) }] } }], usageMetadata: {} }));
   }) as typeof fetch;
   const files = answers.map((_, i) => ({ name: `p${i + 1}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, i + 1]) }));
   const photoReader = makePhotoReader({ key: () => Promise.resolve('k'), fetchImpl, alert: () => Promise.resolve() });
   return { ...(await readIncomeDoc('ds', files, { photoReader, ...opts })), prompts };
};

Deno.test('one picture: the fixed words and a real date, anything else is dropped', () => {
   assertEquals(pageTop({ doc_type: 'gcash_history', list_top: 'shown', as_of: '2026-12-31' }), { top: 'shown', as_of: '2026-12-31' });
   assertEquals(pageTop({ doc_type: 'bank_statement', list_top: 'not_shown', as_of: null }), { top: 'not_shown' });
   for (const bad of [{ list_top: 'yes', as_of: 'today' }, { list_top: true, as_of: '2026-02-31' }, { list_top: null, as_of: '31 Dec 2026' }, {}])
      assertEquals(pageTop({ doc_type: 'maya_history', ...bad }), {});
   assertEquals([pageTop({ doc_type: 'payslip', list_top: 'shown', as_of: '2026-12-31' }), pageTop(null)], [{}, {}]);
});

Deno.test('all pictures: only one with rows of the newest day can show the newest end', () => {
   const rows = [{ date: '2026-12-10', page: 2 }, { date: '2026-12-23', page: 1 }, { date: '2026-12-23', page: 3 }];
   const of = (tops: Array<[number, Any]>, transactions = rows, doc_type: Any = 'gcash_history') => listTopOf({ doc_type, transactions }, new Map(tops), TODAY);
   assertEquals(of([[1, { top: 'shown' }], [2, { top: 'not_shown' }]]), { list_top: 'shown' });
   // The newest day runs over two pictures: the lower one starts in the middle, the upper one has the top.
   assertEquals(of([[1, { top: 'not_shown' }], [3, { top: 'shown' }]]), { list_top: 'shown' });
   assertEquals(of([[1, { top: 'not_shown' }]]), { list_top: 'not_shown' });
   // A row with its time on it is that day too.
   assertEquals(of([[1, { top: 'shown' }]], [{ date: '2026-12-23 10:14', page: 1 }]), { list_top: 'shown' });
   // An older picture says "shown" (taken another day): it says nothing about the newest end.
   assertEquals(of([[2, { top: 'shown' }]]), {});
   // The date of the list: the newest printed, never before the newest row or after today.
   assertEquals(of([[1, { as_of: '2026-12-30' }], [2, { as_of: '2026-12-31' }]]), { as_of: '2026-12-31' });
   assertEquals(of([[1, { as_of: '2026-12-22' }], [2, { as_of: '2027-01-02' }]]), {});
   assertEquals([of([[1, { top: 'shown' }]], []), of([[1, { top: 'shown' }]], rows, 'payslip')], [{}, {}]);
});

Deno.test('the prompt: at the end of the photo note, in the words of the reader', async () => {
   assert(PHOTO_NOTE.endsWith(LIST_TOP_NOTE));
   for (const words of ['Copy what you see. Never guess', '"shown"', '"not_shown"', 'cut in half at the top edge', 'a month, a date range, a search or a filter is chosen', 'Never the clock of the phone']) assertStringIncludes(LIST_TOP_NOTE, words);
   const { prompts } = await readOf([page(['2026-12-20'])]);
   assertStringIncludes(prompts[0], LIST_TOP_NOTE);
});

Deno.test('the read: it is on the document, by picture; a read without it is what it was', async () => {
   const two = [page(['2026-12-10', '2026-12-12'], { list_top: 'not_shown' }), page(['2026-12-20', '2026-12-23'], { list_top: 'shown', as_of: '2026-12-24' })];
   for (const splitAccounts of [false, true]) {
      const { doc } = await readOf(two, { splitAccounts });
      assertEquals([doc?.list_top, doc?.transactions.length], ['shown', 4]);
      const plain = await readOf(two.map(({ list_top: _t, as_of: _a, ...p }: Any) => p), { splitAccounts });
      const { list_top: _t, as_of: _a, ...rest } = doc as Any;
      assertEquals(rest, plain.doc);
      assert(!('list_top' in (plain.doc as Any)) && !('as_of' in (plain.doc as Any)));
   }
   assertEquals((await readOf([page(['2026-12-23'], { list_top: 'top' })])).doc?.list_top, undefined);
});

Deno.test('two accounts in one send: each has its own', async () => {
   const { doc } = await readOf([page(['2026-12-20', '2026-12-21', '2026-12-22'], { list_top: 'shown' }), page(['2026-12-15'], { doc_type: 'maya_history', institution: 'Maya', list_top: 'not_shown' })], { splitAccounts: true });
   assertEquals([doc?.list_top, doc?.accounts?.map((a) => a.list_top)].flat().sort(), ['not_shown', 'shown']);
});

Deno.test("the team's line: only when the list ends before the day it was sent, and never a mark that counts", () => {
   const doc = (more: Any = {}): Any => ({ doc_type: 'gcash_history', institution: 'GCash', transactions: [row('2026-12-02'), row('2026-12-23')], ...more });
   assertEquals(listTopCheck(doc({ list_top: 'shown' }), TODAY), { key: 'list_top', label: 'Newest days', status: 'skip', notes: ['The top of the list is showing: nothing newer than 23 Dec.'] });
   assertEquals(listTopCheck(doc({ list_top: 'shown', as_of: '2026-12-30' }), TODAY)?.notes, ['The top of the list is showing, as of 30 Dec: nothing newer than 23 Dec.']);
   assertEquals(listTopCheck(doc({ list_top: 'not_shown' }), TODAY)?.notes, ['The photos start in the middle of the list: there may be rows after 23 Dec.']);
   assertEquals([listTopCheck(doc(), TODAY), listTopCheck(doc({ list_top: 'shown' }), '2026-12-23')], [null, null]);
   assertEquals(listTopCheck(doc({ list_top: 'shown', accounts: [{ ...doc({ list_top: 'not_shown', institution: 'Maya' }) }] }), TODAY)?.notes.map((n) => n.split(':')[0]), ['GCash', 'Maya']);
});

// ── the line of papers that wait for Claude, at the moment the new words go live ──
const body = (system: string) => JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: 'Read photo 1 of 1.' }] }], generationConfig: { responseMimeType: 'application/json' } });
const NEW = `Read the paper.${PHOTO_NOTE} More.`;
const OLD = NEW.replace(LIST_TOP_NOTE, '');
const line = async (row: LineRow | null) => {
   const rows = new Map<string, LineRow>();
   const old = (await questionOf('income_read', body(OLD))) as LineQuestion;
   if (row) rows.set(old.hash, row);
   const added: string[] = [];
   const store: LineStore = { on: () => Promise.resolve(true), find: (h) => Promise.resolve(rows.get(h) ?? null), add: (q) => (added.push(q.hash), rows.set(q.hash, { status: 'waiting', answer: null }), Promise.resolve()) };
   return { store, added, rows, old };
};
Deno.test('a question from before keeps its place and its answer: nothing is asked twice', async () => {
   const answered = await line({ status: 'answered', answer: { readable: true } });
   const res = await claudeInstead('income_read', body(NEW), answered.store);
   assertEquals([res?.status, answered.added.length], [200, 0]);
   assertStringIncludes((await res?.text()) ?? '', 'readable');
   const waiting = await line({ status: 'waiting', answer: null, asked_at: new Date().toISOString() });
   assert(waitsForClaude(await (await claudeInstead('income_read', body(NEW), waiting.store))?.text()));
   assertEquals(waiting.added.length, 0);
   // Claude could not answer it, or no batch came for 20 hours: Gemini, as before.
   for (const row of [{ status: 'failed', answer: null }, { status: 'waiting', answer: null, asked_at: new Date(Date.now() - 21 * 3_600_000).toISOString() }]) {
      const l = await line(row);
      assertEquals([await claudeInstead('income_read', body(NEW), l.store), l.added.length], [null, 0]);
   }
});
Deno.test('a new paper is asked with the new words, once; a question without them has no older one', async () => {
   const l = await line(null);
   await claudeInstead('income_read', body(NEW), l.store);
   await claudeInstead('income_read', body(NEW), l.store);
   assertEquals(l.added, [((await questionOf('income_read', body(NEW))) as LineQuestion).hash]);
   assertEquals([await hashesBefore((await questionOf('x', body(NEW))) as LineQuestion), await hashesBefore(l.old)], [[l.old.hash], []]);
});
Deno.test('two waves of new words: a question from before either of them is found', async () => {
   const now = `Read.${GCASH_ROW_NOTE}${PHOTO_NOTE}`;
   const [noRow, neither] = [now.replace(GCASH_ROW_NOTE, ''), now.replace(GCASH_ROW_NOTE, '').replace(LIST_TOP_NOTE, '')];
   const hash = async (s: string) => ((await questionOf('x', body(s))) as LineQuestion).hash;
   assertEquals(await hashesBefore((await questionOf('x', body(now))) as LineQuestion), [await hash(noRow), await hash(neither)]);
   for (const old of [noRow, neither]) {
      const at = await hash(old);
      const added: string[] = [];
      const store: LineStore = { on: () => Promise.resolve(true), find: (h) => Promise.resolve(h === at ? { status: 'answered', answer: { readable: true } } : null), add: (q) => (added.push(q.hash), Promise.resolve()) };
      assertEquals([(await claudeInstead('income_read', body(now), store))?.status, added], [200, []]);
   }
});

// A picture the reader calls no paper; a proof link our AI did not read; the balance dry call in slices; GCash's taller row. Everything is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { readCallFollowupAnswers } from './callFollowups.ts';
import { unreadLinks } from './checkRefresh.ts';
import { GCASH_ROW_NOTE } from './gcashRow.ts';
import { readerSystem } from './incomeDocs.ts';
import { startLateLooks } from './lateLooks.ts';
import { lateLinkRead, linkReadsDue, readDue, type UnreadLink, waitsSince } from './lateLinkReads.ts';
import { formBalanceDry } from './paperChecksRun.ts';
import { memoryDb } from './paperTryDb.ts';
import { photoUnread, saidNoPaper } from './unreadPhotos.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const t = (name: string, fn: () => Promise<void> | void) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });
const NOW = Date.parse('2027-01-01T06:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

t('the reader says it is no paper and what it is: a wrong paper, not "send a clearer one"; a blurred paper stays unreadable', () => {
   const unread = (unreadable_reason: string, doc_type = 'other') => photoUnread({ readable: false, unreadable_reason, doc_type }, false, true);
   for (const why of ['Not proof of income: blurry avatar or abstract graphic, not a financial document', 'Selfie-style picture of a person (blurry head and shoulders), no document and no text', 'Blurry logo, not a financial document', 'Not proof of income: company ID card, too blurry to read', 'Not a financial document: blurry abstract graphic', 'Not a financial document; abstract or blurred illustration of a person'])
      assertEquals(unread(why), false, why);
   for (const why of ['Not proof of income: too blurry to read', 'Image is too blurry, not a financial document', 'Blurry, possibly a logo, not a financial document', 'Not proof of income: blurry document', 'Not proof of income: a blurry page of text', 'Not a financial document: too blurry to read', 'Not a financial document: possibly a logo, blurred', 'Too blurry to read'])
      assertEquals([unread(why), saidNoPaper(why)], [true, false], why);
   for (const why of ['Too blurry: it looks like a payslip, but no name, date or amount can be read', 'Image is too blurry to read text and numbers clearly', 'Not proof of income: blurry avatar, not a financial document']) assertEquals(unread(why, 'payslip'), true, why);
});

const link = (more: Any = {}): UnreadLink & Any => ({
   id: 'l1', user_id: 'u1', status: 'submitted', review: null, files: [{ item: 'papers_bill', path: 'a.jpg' }], submitted_at: ago(1), submit_count: 1, ai_read: null,
   ai_ask: { for: 1, at: ago(1), list: [], answers: [], failed: true }, ...more
});
t('whose turn it is: not read since they sent it or answered; 15 minutes, then 1, 6 and 24 hours; never a decided, old or empty one', () => {
   const due = (more: Any) => readDue(link(more), NOW);
   assertEquals([due({}), due({ submitted_at: ago(0.1) }), due({ ai_ask: null }), due({ ai_read: { at: ago(0.5) } }), due({ ai_read: { at: ago(2) } })], [true, false, true, false, true]);
   // The read with their answers failed: the first read is older than the answers.
   assertEquals([waitsSince(link({ ai_read: { at: ago(0.9) }, ai_ask: { done_at: ago(0.5) } })) !== null, waitsSince(link({ ai_read: { at: ago(0.4) }, ai_ask: { done_at: ago(0.5) } }))], [true, null]);
   const tried = (read_tries: number, h: number) => due({ submitted_at: ago(100), ai_ask: { read_tries, read_tried_at: ago(h) } });
   assertEquals([tried(1, 0.5), tried(1, 1), tried(2, 5), tried(2, 6), tried(3, 23), tried(3, 24), tried(4, 90)], [false, true, false, true, false, true, false]);
   assertEquals([due({ status: 'sent' }), due({ review: 'ok' }), due({ files: [] }), due({ submitted_at: ago(24 * 22) }), due({ review: 'ask_again' })], [false, false, false, false, true]);
});

const db = (row: Any) => memoryDb({ proof_requests: [row], users: [{ id: 'u1', display_name: 'Maria Santos' }], telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }] }, {});
const posts = async (fn: () => Promise<unknown>) => {
   const said: string[] = [];
   const real = globalThis.fetch;
   Deno.env.set('TELEGRAM_API_TOKEN', 't');
   globalThis.fetch = ((u: Any, i: Any) => (String(u?.url ?? u).includes('telegram') && said.push(String(i?.body ?? '')), Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } })))) as typeof fetch;
   try {
      return { out: (await fn()) as Any, said };
   } finally {
      globalThis.fetch = real;
   }
};
t('a link nobody read: read again and the team gets the lines; each failed try is counted, the last one is said', async () => {
   const m = db(link());
   assertEquals(await linkReadsDue(m.svc, NOW), [{ id: 'l1', tries: 0 }]);
   assertEquals([await lateLinkRead(m.svc, 'l1', { dry: true, now: NOW }), m.writes.length], [{ ok: true, link_read: true, tries: 0 }, 0]);
   const good = await posts(() => lateLinkRead(m.svc, 'l1', { now: NOW }, () => Promise.resolve({ ok: true, dry: false, read: { worry: 'some', lines: ['A bill of a clinic.'] }, copied: null } as Any)));
   assertEquals([good.out.ok, good.said.length, m.tables.proof_requests[0].ai_ask.read_tries, m.tables.proof_requests[0].ai_ask.failed], [true, 1, 1, true]);
   for (const w of ['has read it now', 'A bill of a clinic.', 'Maria Santos']) assertStringIncludes(good.said[0], w);
   // Not its turn: nothing, and the other look of links goes on.
   assertEquals(await lateLinkRead(m.svc, 'l1', { now: NOW }), null);
   // No question yet, and it fails every time.
   const bad = db(link({ ai_ask: null }));
   let at = NOW;
   const said: number[] = [];
   for (const h of [0, 1, 6, 24]) {
      at += h * 3_600_000;
      const r = await posts(() => lateLinkRead(bad.svc, 'l1', { now: at }, () => Promise.reject(new Error('no answer'))));
      assertEquals(r.out.ok, false);
      said.push(r.said.length);
      if (h === 24) assertStringIncludes(r.said[0], 'could not read it, 4 tries');
   }
   assertEquals([said, bad.tables.proof_requests[0].ai_ask.read_tries, await linkReadsDue(bad.svc, at + 99 * 3_600_000)], [[0, 0, 0, 1], 4, []]);
   // Two runs at the same moment: one of them reads.
   const two = db(link());
   let reads = 0;
   const both = await Promise.all([1, 2].map(() => lateLinkRead(two.svc, 'l1', { now: NOW }, () => (reads++, Promise.resolve({ ok: false, error: 'x' } as Any)))));
   assertEquals([reads, both.filter((b) => b?.error === 'taken').length], [1, 1]);
});
t('the sweep starts it, and the run of once a day sees a link whose read with the answers failed', async () => {
   const started: string[] = [];
   const m = db(link());
   await startLateLooks(m.svc, { now: NOW }, (id) => void started.push(id), () => Promise.resolve(true));
   assertEquals(started, ['l1']);
   const row: Any = { id: 'a', user_id: 'u', files: [{}], submitted_at: ago(5), ai_read: { at: ago(4), marks: [] } };
   assertEquals([unreadLinks([row]).length, unreadLinks([{ ...row, ai_ask: { done_at: ago(3) } }]).length, unreadLinks([{ ...row, ai_ask: { done_at: ago(4.5) } }]).length], [0, 1, 0]);
});

t('the balance dry call in slices: every paper once, and where the next slice starts', async () => {
   const paper = (n: number): Any => ({ id: `p${n}`, status: 'done', doc_type: 'gcash_history', created_at: new Date(Date.now() - n * 60_000).toISOString(), files: [{ mime: 'image/png' }], flags: [{ code: 'read_slips', severity: 'orange', detail: 'x' }], extracted: { doc_type: 'gcash_history', readable: true, transactions: [] } });
   const m = memoryDb({ income_documents: [0, 1, 2, 3, 4].map(paper) }, {});
   const seen: string[] = [];
   const next: unknown[] = [];
   for (let from: number | null = 0; from !== null; ) {
      const out: Any = await formBalanceDry(m.svc, 30, { from, count: 2 });
      seen.push(...out.papers.map((p: Any) => p.paper));
      next.push((from = out.next));
   }
   assertEquals([seen, next], [['p0', 'p1', 'p2', 'p3', 'p4'], [2, 4, null]]);
   const all: Any = await formBalanceDry(m.svc, 30);
   assertEquals([all.histories, 'next' in all], [5, false]);
});

t('GCash’s taller row is on the reader’s list of what is no editing, in the one question both readers get', () => {
   const system = readerSystem('');
   assertStringIncludes(system, `is not editing either.${GCASH_ROW_NOTE}`);
   assert(GCASH_ROW_NOTE.includes('taller') && GCASH_ROW_NOTE.includes('not editing'));
});

t('an answer about a link that has no lines in it is asked for once more, and only once', async () => {
   const real = globalThis.fetch;
   const ask = async (answers: Any[]) => {
      let n = 0;
      globalThis.fetch = ((u: Any) => {
         if (!String(u?.url ?? u).includes('generativelanguage')) return Promise.resolve(Response.json([]));
         return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answers[n++] ?? {}) }] } }] }));
      }) as typeof fetch;
      try {
         // A link with only a question: nothing is copied from papers first.
         const m = memoryDb({ users: [{ id: 'u1' }] }, { rpc: { gemini_api_key: () => 'g' } });
         const r = await readCallFollowupAnswers(m.svc, { user_id: 'u1', items: [{ id: 'q', kind: 'question', label: 'Who pays you?' }] as Any, answers: { q: { text: 'My aunt' } } as Any, files: [] });
         return [r?.lines ?? null, n];
      } finally {
         globalThis.fetch = real;
      }
   };
   const good = { worry: 'none', lines: ['The aunt pays.'] };
   assertEquals([await ask([good]), await ask([{ lines: [] }, good]), await ask([{ lines: [] }, { note: 'x' }, good])], [[['The aunt pays.'], 1], [['The aunt pays.'], 2], [null, 2]]);
});

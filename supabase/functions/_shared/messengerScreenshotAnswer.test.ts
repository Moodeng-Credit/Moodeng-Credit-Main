import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { intakeExpectedPhotos, openPayslipScreenshot, screenshotOpen, splitForScreenshot } from './messengerPhotoIntake.ts';

const doc = (over: Record<string, unknown> = {}) => ({
   id: 'd1',
   decision: null,
   decided_by: null,
   questions: [
      { id: 'p1', kind: 'text' },
      { id: 'p2', kind: 'photo' }
   ],
   answers: [{ id: 'p1' }],
   ...over
});

Deno.test('a Messenger photo is the payslip screenshot answer only while that question is open', () => {
   assert(screenshotOpen(doc()));
   // Approved by itself (small step): still open.
   assert(screenshotOpen(doc({ decision: 'approved', decided_by: 'auto ($40 step)' })));
   // Already answered, a team decision, or no such question: a new document instead.
   assert(!screenshotOpen(doc({ answers: [{ id: 'p1' }, { id: 'p2' }] })));
   assert(!screenshotOpen(doc({ decision: 'approved', decided_by: 'george' })));
   assert(!screenshotOpen(doc({ decision: 'declined', decided_by: 'george' })));
   assert(!screenshotOpen(doc({ questions: [{ id: 'q1', kind: 'text' }] })));
});

const names = (o: Record<string, string | null>) => (u: string) => o[u] ?? null;

Deno.test('a money history is never the screenshot answer: it is a paper, and the chat next to it is still the answer', () => {
   assertEquals(splitForScreenshot(['a'], names({ a: 'money_history' })), { papers: ['a'], answer: [], look: [] });
   // Its other pages come along, whatever they were called; a sticker does not.
   assertEquals(splitForScreenshot(['a', 'b', 'c', 'd'], names({ a: 'money_history', b: null, c: 'screenshot', d: 'meme_or_sticker' })), { papers: ['a', 'b'], answer: ['c'], look: [] });
});

Deno.test('no history: the answer as before, and what is not a chat is also read quietly', () => {
   assertEquals(splitForScreenshot(['a', 'b'], names({ a: 'screenshot', b: 'payslip' })), { papers: [], answer: ['a', 'b'], look: [] });
   // The sorter is down, or it is a receipt or a wallet screen.
   assertEquals(splitForScreenshot(['a', 'b', 'c'], names({ b: 'payment_proof', c: 'wallet_screen' })), { papers: [], answer: ['a', 'b', 'c'], look: ['a', 'b', 'c'] });
});

type Row = Record<string, unknown>;
/** A payslip with the screenshot question open, and what is saved from the chat. */
const chat = (docs: Row[]) => {
   const saved: { papers: Row[]; answers: Row[] } = { papers: [], answers: [] };
   const table = (name: string) => {
      let added: Row | null = null;
      let filters: Row = {};
      // deno-lint-ignore no-explicit-any
      const q: any = {
         select: () => q, gte: () => q, order: () => q, in: () => q, is: () => q, update: () => q,
         eq: (k: string, v: unknown) => ((filters = { ...filters, [k]: v }), q),
         insert: (r: Row) => (saved.papers.push((added = { id: `new${saved.papers.length}`, ...r })), q),
         limit: () => q,
         maybeSingle: () => Promise.resolve({ data: name === 'users' ? { user_role: 'borrower', preferred_locale: 'en', market: 'PH' } : null, error: null }),
         single: () => Promise.resolve({ data: added, error: null }),
         then: (ok: (r: unknown) => void) => ok({ data: name === 'income_documents' && filters.status === 'done' ? docs : [], error: null })
      };
      return q;
   };
   const svc = {
      from: table,
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }) }) },
      // Their website link in the reply is a call of its own.
      rpc: (fn: string, args: Row) => {
         if (fn === 'save_income_doc_answer') saved.answers.push(args);
         return Promise.resolve({ data: fn === 'save_income_doc_answer' ? 1 : null, error: null });
      }
   };
   return { svc, saved };
};
const send = async (labels: Array<string | null>, docs: Row[] = [doc()]) => {
   const { svc, saved } = chat(docs);
   const urls = labels.map((_, i) => `https://scontent.xx.fbcdn.net/v/${i}.jpg`);
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(new Response(new Uint8Array(3), { headers: { 'content-type': 'image/jpeg' } }))) as typeof fetch;
   try {
      const taken = await intakeExpectedPhotos(svc, 'u1', 'c1', urls, 'payslip_screenshot', { each: () => Promise.resolve((u) => labels[urls.indexOf(u)]) });
      return { taken, papers: saved.papers.map((p) => [p.note, (p.files as unknown[]).length]), answers: saved.answers.map((a) => a.p_qid) };
   } finally {
      globalThis.fetch = real;
   }
};
// The new paper's check starts 40 s later on its own: not part of these tests.
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

test('a GCash history sent while we wait for the screenshot goes in as a paper, and the question stays open', async () => {
   assertEquals(await send(['money_history', 'money_history']), { taken: true, papers: [['Sent on Messenger', 2]], answers: [] });
   assertEquals(await send(['money_history', 'screenshot']), { taken: true, papers: [['Sent on Messenger', 1]], answers: ['p2'] });
});

test('the screenshot is the answer as before; with no word from the sorter it is read quietly too', async () => {
   assertEquals(await send(['screenshot']), { taken: true, papers: [], answers: ['p2'] });
   assertEquals(await send([null]), { taken: true, papers: [['Sent on Messenger · unasked', 1]], answers: ['p2'] });
});

test('after a history from the chat the screenshot is still taken as the answer; after any other paper it is not', async () => {
   const history = { id: 'h1', decision: null, decided_by: null, questions: [], answers: [], doc_type: 'gcash_history', note: 'Sent on Messenger' };
   const open = (docs: Row[]) => openPayslipScreenshot(chat(docs).svc, 'u1');
   assertEquals(await open([history, doc()]), 'd1');
   assertEquals(await open([{ ...history, note: 'Sent on Messenger · unasked' }, doc()]), 'd1');
   assertEquals(await open([{ ...history, note: null }, doc()]), null);
   assertEquals(await open([{ ...history, doc_type: 'payslip' }, doc()]), null);
   assertEquals(await open([]), null);
});

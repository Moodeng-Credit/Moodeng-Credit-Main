// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/stillNeeded.test.ts
// One list of what we still need: the exact missing days in fixed words, nothing we hold, no fourth ask in a day.
// Fake database, fake AI. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { askMissing, missingNote } from './askMissing.ts';
import { writeProofQuestions } from './proofQuestions.ts';
import { noteNotAsked } from './proofRequests.ts';
import { askedTooOften, dayRanges, fetchStillNeeded, historyAsk, isNotAskedLine, neededForAi, type NotAsked, notAskedLine, paperOf, parseStillNeeded } from './stillNeeded.ts';

const r = (from: string, to: string) => ({ from: `2026-${from}`, to: `2026-${to}` });
const HAVE = [r('11-28', '12-16')];
const MISSING = [r('10-29', '11-27')];
const raw = (over: Record<string, unknown> = {}, more: unknown[] = []) => ({
   papers: [{ id: 'papers_history', label: 'Two months of GCash or bank history', done: false, state: 'not_enough', account: 'gcash', have: HAVE, missing: MISSING, asked: 1, last_asked_at: null, ...over }, ...more],
   asks: [{ at: 'x', by: 'team', paper: 'papers_history', words: 'Please send the last 2 months', ref: 'x' }],
   asked_24h: 1,
   open_links: 1
});
const list = (over: Record<string, unknown> = {}, more: unknown[] = []) => parseStillNeeded(raw(over, more))!;
const EN = 'We have your GCash history for Nov 28–Dec 16. Please send Oct 29–Nov 27 too, from the same account.';
const TL = 'Nasa amin na ang GCash history mo para sa Nov 28–Dec 16. Paki-send din po ang Oct 29–Nov 27, galing sa parehong account.';

Deno.test('dayRanges: one, two, three; a single day; four are too many', () => {
   const four = [r('10-01', '10-05'), r('10-10', '10-12'), r('11-02', '11-02'), r('12-01', '12-09')];
   assertEquals([1, 2, 3, 4, 0].map((n) => dayRanges(four.slice(0, n), 'and')), [
      'Oct 1–Oct 5',
      'Oct 1–Oct 5 and Oct 10–Oct 12',
      'Oct 1–Oct 5, Oct 10–Oct 12 and Nov 2',
      null,
      null
   ]);
   assertEquals([2, 3, 4].map((n) => dayRanges(four.slice(0, n), 'at')), ['Oct 1–Oct 5 at Oct 10–Oct 12', 'Oct 1–Oct 5, Oct 10–Oct 12 at Nov 2', null]);
});

Deno.test('historyAsk: the fixed sentences', () => {
   assertEquals(historyAsk(list()), { en: EN, tl: TL });
   assertEquals(historyAsk(list({ have: [] })), {
      en: 'Please send your GCash or bank history for Oct 29–Nov 27.',
      tl: 'Paki-send po ang GCash o bank history mo para sa Oct 29–Nov 27.'
   });
   const two = [r('10-29', '11-27'), r('12-17', '12-25')];
   assertEquals(historyAsk(list({ missing: two }))?.en, 'We have your GCash history for Nov 28–Dec 16. Please send Oct 29–Nov 27 and Dec 17–Dec 25 too, from the same account.');
   const three = [r('10-29', '11-01'), r('11-05', '11-27'), r('12-17', '12-25')];
   assertEquals(historyAsk(list({ missing: three }))?.en, 'We have your GCash history for Nov 28–Dec 16. Please send Oct 29–Nov 1, Nov 5–Nov 27 and Dec 17–Dec 25 too, from the same account.');
   const four = [r('10-29', '11-01'), r('11-05', '11-06'), r('11-10', '11-27'), r('12-17', '12-25')];
   assertEquals(historyAsk(list({ missing: four }))?.en, 'We have your GCash history for Nov 28–Dec 16. Please send the days between Oct 29 and Dec 25 that are not in what you sent too, from the same account.');
   for (const over of [{ done: true }, { missing: [] }]) assertEquals(historyAsk(list(over)), null);
   assertEquals(historyAsk(null), null);
});

Deno.test('historyAsk: the account by its name, "at" in Taglish, and the long forms name it too', () => {
   assertEquals(historyAsk(list({ account: 'maya' }))?.en, EN.replace('GCash', 'Maya'));
   assertEquals(historyAsk(list({ account: 'bank' })), { en: EN.replace('GCash', 'bank'), tl: TL.replace('GCash', 'bank') });
   for (const account of [null, undefined, 'paypal', 'GCash', 1, {}]) {
      const l = list({ account });
      assertEquals(l.papers[0].account, null);
      assertEquals(historyAsk(l), {
         en: 'We have your history for Nov 28–Dec 16. Please send Oct 29–Nov 27 too.',
         tl: 'Nasa amin na ang history mo para sa Nov 28–Dec 16. Paki-send din po ang Oct 29–Nov 27.'
      });
   }
   const have = [r('11-28', '12-16'), r('12-18', '12-18')];
   const missing = [r('10-29', '11-27'), r('12-17', '12-17'), r('12-19', '12-29')];
   assertEquals(historyAsk(list({ have, missing })), {
      en: 'We have your GCash history for Nov 28–Dec 16 and Dec 18. Please send Oct 29–Nov 27, Dec 17 and Dec 19–Dec 29 too, from the same account.',
      tl: 'Nasa amin na ang GCash history mo para sa Nov 28–Dec 16 at Dec 18. Paki-send din po ang Oct 29–Nov 27, Dec 17 at Dec 19–Dec 29, galing sa parehong account.'
   });
   const four = [r('11-01', '11-02'), r('11-05', '11-06'), r('11-10', '11-11'), r('11-20', '11-21')];
   assertEquals(historyAsk(list({ have: four, missing: four })), {
      en: 'We have your GCash history for some days between Nov 1 and Nov 21. Please send the days between Nov 1 and Nov 21 that are not in what you sent too, from the same account.',
      tl: 'Nasa amin na ang GCash history mo para sa ilang araw mula Nov 1 hanggang Nov 21. Paki-send din po ang mga araw mula Nov 1 hanggang Nov 21 na wala sa pinadala mo, galing sa parehong account.'
   });
});

Deno.test('neededForAi: with the days, and without them only what is complete', () => {
   const l = list({}, [
      { id: 'papers_bill', label: 'The bill', done: true, have: [], missing: [], asked: 0 },
      { id: 'papers_payslips', label: 'Payslips', done: false, have: [], missing: [], asked: 3 }
   ]);
   const paper = 'Two months of GCash or bank history';
   const bill = { paper: 'The bill', days: 'complete' };
   const asked_today = [{ by: 'team', words: 'Please send the last 2 months' }];
   assertEquals(neededForAi(l, true), { on_file: [{ paper, days: 'Nov 28–Dec 16' }, bill], still_missing: [{ paper, days: 'Oct 29–Nov 27' }], asked_today });
   assertEquals(neededForAi(l, false), { on_file: [bill], still_missing: [{ paper, days: null }], asked_today });
});

Deno.test('the list: an unknown shape is no list, and a database without it never throws', async () => {
   for (const bad of [null, 'x', [], {}, { papers: 'x' }, { papers: [null] }, { papers: [{ id: 'a' }] }, raw({ missing: [{ from: 'soon', to: '2026-11-01' }] }), raw({ missing: [r('11-31', '12-01')] }), raw({ missing: [r('12-01', '11-01')] })])
      assertEquals(parseStillNeeded(bad), null);
   const db = (rpc: unknown) => ({ rpc }) as never;
   assertEquals((await fetchStillNeeded(db(() => Promise.resolve({ data: raw(), error: null })), 'u1'))?.papers.length, 1);
   assertEquals(await fetchStillNeeded(db(() => Promise.resolve({ data: null, error: { message: 'no such function' } })), 'u1'), null);
   assertEquals(await fetchStillNeeded(db(() => { throw new Error('down'); }), 'u1'), null);
   assertEquals(await fetchStillNeeded(db(() => new Promise(() => {})), 'u1', 10), null);
   assertEquals(await fetchStillNeeded({} as never, 'u1'), null);
   assertEquals(await fetchStillNeeded(db(() => Promise.resolve({ data: raw(), error: null })), null), null);
});

Deno.test('paperOf and askedTooOften', () => {
   assertEquals(['papers_history', 'cf_bank', 'wallet', 'bank', 'cf_payslips', 'cf_bills', 'work', 'q_job'].map((id) => paperOf({ id })), [
      'papers_history', 'papers_history', 'papers_history', 'papers_history', 'papers_payslips', 'papers_bill', null, null
   ]);
   assertEquals(paperOf({ id: 'papers_bill', paper_kind: 'medical' }), 'papers_bill_medical');
   assertEquals([2, 3, 4].map((asked) => askedTooOften(list({ asked }), 'papers_history')), [false, true, true]);
   assertEquals([askedTooOften(null, 'papers_history'), askedTooOften(list({ asked: 9 }), 'papers_bill'), askedTooOften(list({ asked: 9 }), null)], [false, false, false]);
});

const WALLET = { id: 'wallet', kind: 'proof' as const, label: 'GCash or Maya history' };
const BILL = { id: 'papers_bill', kind: 'proof' as const, label: 'The bill' };
const BILL_ASK = 'Your electric bill has the name Maria Cruz on it. Who is that, and how are you related?';
const PAY_ASK = 'Please send your GCash history, Dec 5 to Dec 12. It should show your pay arriving.';
const q = (en: string, over: Record<string, unknown> = {}) => ({ ready: null, team: 't', en, local: null, kind: 'file', item: null, ...over });
type Input = Parameters<typeof writeProofQuestions>[1];
/** What the writer returns when the AI answers `questions` ('down' = it can't be reached), and what the AI was given. */
const ask = async (questions: unknown[] | 'down', over: Partial<Input> = {}) => {
   const real = globalThis.fetch;
   let sent: { messages: Array<{ content: string }> } | null = null;
   globalThis.fetch = ((_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return Promise.resolve(
         questions === 'down'
            ? new Response('{}', { status: 500 })
            : new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ questions }) } }] }))
      );
   }) as typeof fetch;
   try {
      const read = { lines: ['x'], worry: 'some', why: [], checks: [{ tone: 'warn', text: 'open', ask: BILL_ASK }] } as never;
      const got = await writeProofQuestions('k', { items: [WALLET, BILL], answers: {}, read, market: null, ...over });
      const body = sent as { messages: Array<{ content: string }> } | null;
      return { got, system: body?.messages[0].content ?? '', input: body ? JSON.parse(body.messages[1].content) : null };
   } finally {
      globalThis.fetch = real;
   }
};
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

t('the scans may not be saved yet (daysReady not given): no history sentence, and no day of the list reaches the AI', async () => {
   const answer = [q('Can you send the rest of your GCash history?', { item: 'wallet' }), q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' })];
   const w = await ask(answer, { needed: list() });
   assertEquals(w.got.map((x) => [x.id, x.en]), [['q1', 'Can you send the rest of your GCash history?'], ['q2', 'Who is Maria Cruz?']]);
   assertEquals(w.input.on_file, []);
   assertEquals(w.input.still_missing, [{ paper: 'Two months of GCash or bank history', days: null }]);
   assertEquals(w.input.asked_today, [{ by: 'team', words: 'Please send the last 2 months' }]);
   assert(!('goes_out_already' in w.input));
   const given = w.system + JSON.stringify(w.input);
   for (const d of ['Nov 28', 'Dec 16', 'Oct 29', 'Nov 27', '–', ...[...HAVE, ...MISSING].flatMap((x) => [x.from, x.to])]) assert(!given.includes(d), d);
   // The prompt is the one without a list plus exactly two lines.
   const before = (await ask(answer)).system.split('\n');
   assertEquals(w.system.split('\n').filter((l) => !before.includes(l)), [
      '- "on_file" is what we already have from them, complete: never ask for a paper listed there',
      '- "asked_today" was already asked in the last 24 hours, by us, our app or a team member: never ask the same thing again in other words'
   ]);
   assertEquals(await ask(answer, { needed: list(), daysReady: false }), w);
   // The AI is down, or the read is clean: only our own checks' words, nothing about the days.
   assertEquals((await ask('down', { needed: list() })).got.map((x) => x.en), [BILL_ASK]);
   assertEquals((await ask([], { needed: list(), read: { lines: ['x'], worry: 'none' } as never })).got, []);
});

t('daysReady: the missing days go first in fixed words, and the history is asked once', async () => {
   const notAsked: NotAsked[] = [];
   const w = await ask([q('Please send 2 months', { item: 'wallet' }), q('Can you send your Maya history?'), q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' })], { daysReady: true, needed: list(), notAsked });
   assertEquals(w.got.map((x) => [x.id, x.en, x.local, x.kind, x.item, x.ready]), [
      ['q1', EN, TL, 'file', 'wallet', true],
      ['q2', 'Who is Maria Cruz?', null, 'text', 'papers_bill', undefined]
   ]);
   assertEquals(notAsked, []);
   assertEquals(w.input.on_file, [{ paper: 'Two months of GCash or bank history', days: 'Nov 28–Dec 16' }]);
   assertEquals(w.input.still_missing, [{ paper: 'Two months of GCash or bank history', days: 'Oct 29–Nov 27' }]);
   assertEquals(w.input.asked_today, [{ by: 'team', words: 'Please send the last 2 months' }]);
   assert(w.system.includes('"still_missing"'));
   // Other markets: English only. Our own check's words about the history are not a second question.
   const id = await ask([], { daysReady: true, needed: list(), market: 'ID', read: { lines: ['x'], worry: 'some', checks: [{ tone: 'warn', text: 'o', ask: PAY_ASK }] } as never });
   assertEquals(id.got.map((x) => [x.en, x.local]), [[EN, null]]);
   assertEquals(id.input.ready_questions, []);
});

t('the AI is down, or the read is clean: the missing days are still asked', async () => {
   assertEquals((await ask('down', { daysReady: true, needed: list() })).got.map((x) => [x.id, x.en]), [['q1', EN], ['q2', BILL_ASK]]);
   const clean = await ask([], { daysReady: true, needed: list(), read: { lines: ['x'], worry: 'none' } as never });
   assertEquals([clean.got.map((x) => x.en), clean.input], [[EN], null]);
});

t('not asked: they can’t send it, it is complete, or it is not on this link', async () => {
   const none = { lines: ['x'], worry: 'none' } as never;
   assertEquals((await ask([], { daysReady: true, needed: list(), read: none, answers: { wallet: { missing: true } } })).got, []);
   assertEquals((await ask([], { daysReady: true, needed: list({ done: true, missing: [] }), read: none })).got, []);
   assertEquals((await ask([], { daysReady: true, needed: list(), read: none, items: [BILL] })).got, []);
});

t('asked 3 times today: no question about it from anyone, and one line for the team', async () => {
   const read = { lines: ['x'], worry: 'some', checks: [{ tone: 'warn', text: 'o', ask: PAY_ASK }] } as never;
   const often = list({ asked: 4 }, [{ id: 'papers_payslips', label: 'Payslips', done: false, have: [], missing: [], asked: 3 }]);
   const answer = [q('Send it all', { item: 'wallet' }), q('Please send your GCash history'), q('Can you send the Nov 1-15 payslip?'), q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' })];
   const notAsked: NotAsked[] = [];
   const w = await ask(answer, { needed: often, notAsked, read });
   assertEquals(w.got.map((x) => [x.id, x.en]), [['q1', 'Who is Maria Cruz?']]);
   assertEquals(w.input.still_missing, []);
   assertEquals(notAsked.map(notAskedLine), [
      'Not asked again: asked 4 times today already (Two months of GCash or bank history). A person decides.',
      'Not asked again: asked 3 times today already (Payslips). A person decides.'
   ]);
   const withDays: NotAsked[] = [];
   const d = await ask(answer, { needed: often, notAsked: withDays, read, daysReady: true });
   assertEquals([d.got, d.input.still_missing, withDays], [w.got, [], notAsked]);
   const down: NotAsked[] = [];
   assertEquals([(await ask('down', { needed: often, notAsked: down, read })).got, down.length], [[], 1]);
});

t('no list: the same questions and the same words to the AI as before; forbidden words stay out with a list too', async () => {
   const answer = [q('Please send 2 months of history', { item: 'wallet' }), q('Was this edited?')];
   const before = await ask(answer);
   assertEquals(before.got.map((x) => x.en), ['Please send 2 months of history']);
   assertEquals(await ask(answer, { needed: parseStillNeeded({ papers: 'x' }), notAsked: [] }), before);
   assert(!before.system.includes('still_missing') && !('on_file' in before.input));
   assertEquals((await ask([q('Is this from betting?', { kind: 'text' })], { daysReady: true, needed: list(), read: { lines: ['x'], worry: 'some' } as never })).got.map((x) => x.en), [EN]);
});

Deno.test('the team line is a quiet note on the read we loaded, once for each paper', async () => {
   const read = { at: 'then', lines: ['x'], worry: 'some', checks: [{ tone: 'good', text: 'fine' }, { tone: 'note', text: notAskedLine({ paper: 'p', label: 'Payslips', asked: 3 }) }] };
   const saved: Array<{ payload: { ai_read: typeof read }; eqs: unknown[][] }> = [];
   const svc = {
      from: () => ({
         select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { ai_read: read } }) }) }),
         update: (payload: never) => {
            const eqs: unknown[][] = [];
            saved.push({ payload, eqs });
            return { eq: (...a: unknown[]) => (eqs.push(a), { eq: (...b: unknown[]) => (eqs.push(b), Promise.resolve({ error: null })) }) };
         }
      })
   } as never;
   await noteNotAsked(svc, 'l1', []);
   assertEquals(saved.length, 0);
   await noteNotAsked(svc, 'l1', [{ paper: 'p', label: 'Payslips', asked: 5 }]);
   assertEquals(saved[0].payload.ai_read.checks, [
      { tone: 'good', text: 'fine' },
      { tone: 'note', text: 'Not asked again: asked 5 times today already (Payslips). A person decides.' }
   ]);
   assertEquals(saved[0].eqs, [['id', 'l1'], ['ai_read->>at', 'then']]);
   assert(isNotAskedLine(saved[0].payload.ai_read.checks[1].text));
});

Deno.test('askMissing: a part of the history is asked by its exact days; without the list, as before', async () => {
   const link = (need: string) => ({ items: [WALLET], marks: [{ item: 'wallet', mark: 'missing', need }] });
   assertEquals(missingNote(link('part'), 'read', EN), EN);
   assertEquals(missingNote(link('part'), 'read'), 'Only part of “GCash or Maya history” arrived. Please send all of it, every page.');
   assertEquals(missingNote(link('nothing'), 'read', EN), 'We did not get “GCash or Maya history”. Please send it.');
   assertEquals(missingNote(link('part'), 'history', EN), EN);
   const run = async (still: unknown) => {
      const row = { id: 'l1', user_id: 'u1', items: [WALLET], answers: {}, files: [], ai_read: { marks: link('part').marks } };
      const svc = {
         rpc: (fn: string) => Promise.resolve(fn === 'link_missing' ? { data: { mark: 'missing', code: 'read' }, error: null } : still),
         from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row }) }) }) })
      } as never;
      return (await askMissing(svc, 'l1', { dry: true })).message?.body;
   };
   const tail = ' Tap below to add it — it only takes a minute.';
   assertEquals(await run({ data: raw(), error: null }), EN + tail);
   assertEquals(await run({ data: null, error: { message: 'no such function' } }), `Only part of “GCash or Maya history” arrived. Please send all of it, every page.${tail}`);
});

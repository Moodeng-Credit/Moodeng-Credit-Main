// deno test --no-check --no-lock --node-modules-dir=none -A supabase/functions/_shared/stillNeeded.test.ts
// One list of what we still need: the exact missing days in fixed words, nothing we hold, no fourth ask in a day.
// Fake database, fake AI. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { askMissing, missingNote } from './askMissing.ts';
import { writeProofQuestions } from './proofQuestions.ts';
import { noteNotAsked } from './proofRequests.ts';
import { askedTooOften, dayRanges, fetchStillNeeded, historyAccount, historyAsk, historyMonths, isNotAskedLine, itemTakes, mayBeIn, neededForAi, type NotAsked, notAskedLine, paperOf, parseStillNeeded, waitsWithUs, weHold } from './stillNeeded.ts';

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

Deno.test('a file our reader has: the new fields come through, and the paper is not asked for', () => {
   const received = { at: '2026-01-02T03:04:05Z', door: 'messenger', files: 1 };
   const needed = list({ state: 'waiting_team', wait: 'claude', received });
   assertEquals([needed.papers[0].wait, needed.papers[0].code, needed.papers[0].received], ['claude', undefined, received]);
   assert(waitsWithUs(needed, 'papers_history'));
   assertEquals(neededForAi(needed, true).still_missing, []);
   // A file that may be it: the paper is still missing, and still nobody asks for it now.
   const maybe = list({ state: 'missing', received: { ...received, unsure: true } });
   assertEquals(maybe.papers[0].received?.unsure, true);
   assert(waitsWithUs(maybe, 'papers_history'));
   assert(!weHold(maybe, 'papers_history'));
   assertEquals(neededForAi(maybe, true).still_missing, []);
   assert(!waitsWithUs(list({ state: 'missing' }), 'papers_history'));
   const h = 'papers_history';
   assertEquals([mayBeIn(maybe, h), mayBeIn(needed, h), mayBeIn(list({ state: 'missing' }), h), mayBeIn(list({ done: true, received }), h), mayBeIn(null, h)], [true, false, false, false, false]);
   assertEquals(Object.keys(list().papers[0]).filter((k) => ['wait', 'code', 'received'].includes(k)), []);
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
   assertEquals(historyAsk(list({ missing: four }))?.en, 'We have your GCash history for Nov 28–Dec 16. Please send the other days between Oct 29 and Dec 25 too, from the same account.');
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
      en: 'We have your GCash history for some days between Nov 1 and Nov 21. Please send the other days between Nov 1 and Nov 21 too, from the same account.',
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
   // What was asked, in its own words, with the paper it was about. The payslips were asked for 3 times: nobody asks again.
   const asked_today = [{ by: 'team', words: 'Please send the last 2 months', paper }];
   const do_not_ask = ['Payslips'];
   assertEquals(neededForAi(l, true), { on_file: [{ paper, days: 'Nov 28–Dec 16' }, bill], still_missing: [{ paper, days: 'Oct 29–Nov 27' }], asked_today, do_not_ask });
   assertEquals(neededForAi(l, false), { on_file: [bill], asked_today, do_not_ask });
   // What they sent or answered on the loan form waits for a person: it is not "still missing".
   const waiting = list({}, [{ id: 'papers_electric', label: 'Electric bill', done: false, state: 'waiting_team', have: [], missing: [], asked: 0 }]);
   assertEquals(neededForAi(waiting, true).still_missing, [{ paper, days: 'Oct 29–Nov 27' }]);
});

Deno.test('asked_today: this link’s own request is left out; every other ask in its own words, with its paper', () => {
   const history = 'Two months of GCash or bank history';
   const asks = [
      { at: 'x', by: 'ai', paper: null, words: 'Who is Maria Cruz on the bill?', ref: 'this' },
      { at: 'x', by: 'app', paper: 'papers_history', words: history, ref: 'this' },
      { at: 'x', by: 'team', paper: 'papers_history', words: 'GCash or Maya history', ref: 'other' },
      { at: 'x', by: 'team', paper: 'papers_history', words: 'GCash or Maya history', ref: 'other2' },
      { at: 'x', by: 'ai', paper: 'papers_gscore', words: `Please send your GScore. ${'x'.repeat(400)}`, ref: 'other' }
   ];
   const l = parseStillNeeded({ ...raw(), asks })!;
   assertEquals(neededForAi(l, false, 'this').asked_today, [
      { by: 'ai', words: 'Who is Maria Cruz on the bill?' },
      { by: 'team', words: 'GCash or Maya history', paper: history },
      { by: 'ai', words: `Please send your GScore. ${'x'.repeat(400)}`.slice(0, 300) }
   ]);
   // No link given (an older caller): the request counts like any other ask.
   assertEquals(neededForAi(l, false).asked_today.slice(0, 2), [
      { by: 'ai', words: 'Who is Maria Cruz on the bill?' },
      { by: 'app', words: history, paper: history }
   ]);
   const many = parseStillNeeded({ ...raw(), asks: Array.from({ length: 20 }, (_, n) => ({ at: 'x', by: 'ai', paper: null, words: `Question ${n}`, ref: 'other' })) })!;
   assertEquals(neededForAi(many, false, 'this').asked_today.length, 12);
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
   assertEquals(['papers_history', 'cf_bank', 'wallet', 'bank', 'cf_payslips', 'cf_bills', 'papers_electric', 'work', 'q_job'].map((id) => paperOf({ id })), [
      'papers_history', 'papers_history', 'papers_history', 'papers_history', 'papers_payslips', 'papers_bill', 'papers_electric', null, null
   ]);
   assertEquals(paperOf({ id: 'papers_bill', paper_kind: 'medical' }), 'papers_bill_medical');
   assertEquals([2, 3, 4].map((asked) => askedTooOften(list({ asked }), 'papers_history')), [false, true, true]);
   assertEquals([askedTooOften(null, 'papers_history'), askedTooOften(list({ asked: 9 }), 'papers_bill'), askedTooOften(list({ asked: 9 }), null)], [false, false, false]);
});

Deno.test('the prescription or hospital bill and an ordinary bill share an id: each has its own count', () => {
   const row = (over: Record<string, unknown>) => ({ id: 'papers_bill', label: 'The bill', done: false, have: [], missing: [], asked: 3, ...over });
   const medical = list({}, [row({ label: 'The prescription or hospital bill' })]);
   assertEquals([askedTooOften(medical, 'papers_bill_medical'), askedTooOften(medical, 'papers_bill')], [true, false]);
   const byKind = list({}, [row({ label: 'Reseta', kind: 'medical' })]);
   assertEquals([askedTooOften(byKind, 'papers_bill_medical'), askedTooOften(byKind, 'papers_bill')], [true, false]);
   const ordinary = list({}, [row({})]);
   assertEquals([askedTooOften(ordinary, 'papers_bill_medical'), askedTooOften(ordinary, 'papers_bill')], [false, true]);
   const both = list({}, [row({ asked: 1 }), row({ label: 'The prescription or hospital bill', kind: 'medical' })]);
   assertEquals([askedTooOften(both, 'papers_bill_medical'), askedTooOften(both, 'papers_bill')], [true, false]);
});

Deno.test('itemTakes: a wallet item is never asked for a bank’s days, nor a bank item for a wallet’s', () => {
   assertEquals(
      (['gcash', 'maya', 'bank', null] as const).map((a) => ['wallet', 'bank', 'papers_history', 'cf_bank'].map((id) => itemTakes(id, a))),
      [[true, false, true, true], [true, false, true, true], [false, true, true, true], [true, true, true, true]]
   );
   assertEquals([historyAccount(list()), historyAccount(list({ account: 'bank' })), historyAccount(null)], ['gcash', 'bank', null]);
});

Deno.test('weHold, waitsWithUs, historyMonths', () => {
   const h = 'papers_history';
   assertEquals([weHold(list({ done: true }), h), weHold(list(), h), weHold(null, h), weHold(list({ done: true }), null)], [true, false, false, false]);
   assertEquals(['waiting_team', 'reading', 'not_enough'].map((state) => waitsWithUs(list({ state }), h)), [true, true, false]);
   assertEquals(waitsWithUs(list({ done: true, state: 'waiting_team' }), h), false);
   assertEquals([historyMonths(list()), historyMonths(list({ label: 'One month of GCash or bank history' })), historyMonths(null)], [2, 1, null]);
   assertEquals(historyMonths(parseStillNeeded({ papers: [] })), null);
   const bill = (label: string) => parseStillNeeded({ papers: [{ id: 'papers_bill', label, done: true, have: [], missing: [], asked: 0 }] });
   const both = (l: ReturnType<typeof bill>) => [weHold(l, 'papers_bill_medical'), weHold(l, 'papers_bill')];
   assertEquals([both(bill('The prescription or hospital bill')), both(bill('The bill'))], [[true, false], [false, true]]);
});

const WALLET = { id: 'wallet', kind: 'proof' as const, label: 'GCash or Maya history' };
const BILL = { id: 'papers_bill', kind: 'proof' as const, label: 'The bill' };
const BILL_ASK = 'Your electric bill has the name Maria Cruz on it. Who is that, and how are you related?';
const PAY_ASK = 'Please send your GCash history, Dec 5 to Dec 12. It should show your pay arriving.';
const q = (en: string, over: Record<string, unknown> = {}) => ({ ready: null, team: 't', en, local: null, kind: 'file', item: null, ...over });
type Input = Parameters<typeof writeProofQuestions>[1];
/** What the writer returns when the AI answers `questions` ('down' = it can't be reached), what it kept for the team (`wanted`), and what the AI was given. */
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
      const wanted: string[] = [];
      const got = await writeProofQuestions('k', { items: [WALLET, BILL], answers: {}, read, market: null, wanted, ...over });
      const body = sent as { messages: Array<{ content: string }> } | null;
      return { got, wanted, system: body?.messages[0].content ?? '', input: body ? JSON.parse(body.messages[1].content) : null };
   } finally {
      globalThis.fetch = real;
   }
};
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

t('the scans may not be saved yet (daysReady not given): no history sentence, and no day of the list reaches the AI', async () => {
   const answer = [q('Can you send the rest of your GCash history?', { item: 'wallet' }), q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' })];
   const w = await ask(answer, { needed: list() });
   // The AI's own ask for a paper is for the team: the list asks for what is missing.
   assertEquals([w.got.map((x) => [x.id, x.en]), w.wanted], [[['q1', 'Who is Maria Cruz?']], ['Can you send the rest of your GCash history?']]);
   // Each question says which paper it asks about: the database counts the ask by it.
   assertEquals(w.got.map((x) => x.paper), ['papers_bill']);
   assertEquals((await ask([q('Please send your payslips for November')], { needed: list() })).wanted, ['Please send your payslips for November']);
   assertEquals(w.input.on_file, []);
   assert(!('still_missing' in w.input));
   assertEquals(w.input.asked_today, [{ by: 'team', words: 'Please send the last 2 months', paper: 'Two months of GCash or bank history' }]);
   assert(!('do_not_ask' in w.input));
   // The link's own request (asked on this link, not by the AI) is not "asked before" for the round about what they sent.
   const own = parseStillNeeded({ ...raw(), asks: [{ at: 'x', by: 'app', paper: 'papers_history', words: 'GCash or Maya history', ref: 'l1' }] })!;
   assertEquals((await ask(answer, { needed: own, linkId: 'l1' })).input.asked_today, []);
   assert(!('goes_out_already' in w.input));
   const given = w.system + JSON.stringify(w.input);
   for (const d of ['Nov 28', 'Dec 16', 'Oct 29', 'Nov 27', '–', ...[...HAVE, ...MISSING].flatMap((x) => [x.from, x.to])]) assert(!given.includes(d), d);
   // The prompt is the one without a list plus exactly three lines.
   const before = (await ask(answer)).system.split('\n');
   assertEquals(w.system.split('\n').filter((l) => !before.includes(l)), [
      '- "on_file" is what we already have from them, complete: never ask for a paper listed there',
      '- "asked_today" was already asked in the last 24 hours, by us, our app or a team member: do not ask the same thing again in other words. When they sent only a part of a paper, you may still ask for exactly what is missing of it',
      '- "do_not_ask", when there is one, lists papers they were asked for 3 times already: ask nothing about those, in no words, a person takes over'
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
   assertEquals(w.input.asked_today, [{ by: 'team', words: 'Please send the last 2 months', paper: 'Two months of GCash or bank history' }]);
   assert(w.system.includes('"still_missing"'));
   // The list's days are a bank's and the link asks for "GCash or Maya history": the fixed sentence does not go out under that name.
   const bank = await ask([], { daysReady: true, needed: list({ account: 'bank' }), read: { lines: ['x'], worry: 'none' } as never });
   assertEquals(bank.got, []);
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

t('asked 3 times in 24 hours: no question about it from anyone, and one line for the team', async () => {
   const read = { lines: ['x'], worry: 'some', checks: [{ tone: 'warn', text: 'o', ask: PAY_ASK }] } as never;
   const often = list({ asked: 4 }, [{ id: 'papers_payslips', label: 'Payslips', done: false, have: [], missing: [], asked: 3 }]);
   const answer = [q('Send it all', { item: 'wallet' }), q('Please send your GCash history'), q('Can you send the Nov 1-15 payslip?'), q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' })];
   const notAsked: NotAsked[] = [];
   const w = await ask(answer, { needed: often, notAsked, read });
   assertEquals(w.got.map((x) => [x.id, x.en]), [['q1', 'Who is Maria Cruz?']]);
   assert(!('still_missing' in w.input));
   assertEquals(w.input.do_not_ask, ['Two months of GCash or bank history', 'Payslips']);
   assertEquals(notAsked.map(notAskedLine), [
      'Not asked again: asked 4 times in the last 24 hours (Two months of GCash or bank history). A person decides.',
      'Not asked again: asked 3 times in the last 24 hours (Payslips). A person decides.'
   ]);
   const withDays: NotAsked[] = [];
   const d = await ask(answer, { needed: often, notAsked: withDays, read, daysReady: true });
   assertEquals([d.got, d.input.still_missing, withDays], [w.got, [], notAsked]);
   const down: NotAsked[] = [];
   assertEquals([(await ask('down', { needed: often, notAsked: down, read })).got, down.length], [[], 1]);
   // The model ties a request for the history to another item, or writes it as plain text: it is still an ask for the history.
   const some = { lines: ['x'], worry: 'some' } as never;
   const sly = [q('Please send the GCash history that shows your Dec 5 pay arriving.', { item: 'papers_bill' }), q('Can you send your GCash history for Nov 1 to Nov 27?', { kind: 'text' })];
   assertEquals((await ask(sly, { needed: often, notAsked: [], read: some })).got, []);
   // Our own check's question about a paper asked too often does not come back when the model is silent or down.
   const WHY = 'On your payslip of Nov 30, the pay minus the deductions is ₱11,000, but the take-home pay says ₱12,000. Why are they different?';
   const own = { lines: ['x'], worry: 'some', checks: [{ tone: 'warn', text: 'o', ask: WHY }] } as never;
   for (const silent of [[], 'down'] as const) {
      const kept: NotAsked[] = [];
      assertEquals([(await ask(silent as never, { needed: often, notAsked: kept, read: own })).got, kept.map((n) => n.paper)], [[], ['papers_payslips']]);
   }
   // The electric bill: asked for as a file or by a question, the stop finds both.
   const POWER = { id: 'papers_electric', kind: 'proof' as const, label: 'Electric bill' };
   const power = list({}, [{ id: 'papers_electric', label: 'Electric bill', done: false, have: [], missing: [], asked: 5 }]);
   const dark: NotAsked[] = [];
   const e = await ask([q('Please send a clear photo of your whole electric bill.', { item: 'papers_electric' }), q('Whose name is on your electric bill?', { kind: 'text' })], { items: [POWER], needed: power, notAsked: dark, read: some });
   assertEquals([e.got, dark.map(notAskedLine)], [[], ['Not asked again: asked 5 times in the last 24 hours (Electric bill). A person decides.']]);
   // The prescription: its row has the id of the ordinary bill, and the stop still finds it.
   const RX = { id: 'papers_bill', kind: 'proof' as const, label: 'The prescription or hospital bill', paper_kind: 'medical' };
   const rx = list({}, [{ id: 'papers_bill', label: 'The prescription or hospital bill', kind: 'medical', done: false, have: [], missing: [], asked: 3 }]);
   const medical: NotAsked[] = [];
   const m = await ask([q('Please send a clear photo of the whole prescription.', { item: 'papers_bill' })], { items: [RX], needed: rx, notAsked: medical, read: { lines: ['x'], worry: 'some' } as never });
   assertEquals([m.got, medical.map(notAskedLine)], [[], ['Not asked again: asked 3 times in the last 24 hours (The prescription or hospital bill). A person decides.']]);
});

t('a paper that came in another way and waits with us is not asked for; one sent on this very link is', async () => {
   const read = { lines: ['x'], worry: 'some' } as never;
   const file = (item: string) => [{ item, path: 'a.jpg' }];
   const SEND_HISTORY = q('Please send your GCash history', { item: 'wallet' });
   // (1 = not held back: an ask for a paper is then the AI's wish, for the team)
   const asked = async (question: unknown, needed: unknown, files: unknown, over: Partial<Input> = {}) => {
      const r = await ask([question], { needed: needed as never, files, read, ...over });
      return r.got.length + r.wanted.length;
   };
   const received = { at: '2026-01-02T03:04:05Z', door: 'documents', files: 1, unsure: true };
   for (const over of [{ state: 'waiting_team' }, { state: 'reading' }, { state: 'missing', received }]) {
      assertEquals(await asked(SEND_HISTORY, list(over), []), 0);
      assertEquals(await asked(SEND_HISTORY, list(over), file('papers_bill')), 0);
      assertEquals(await asked(SEND_HISTORY, list(over), file('wallet')), 1);
      // The caller did not say which files are here: as before.
      assertEquals(await asked(SEND_HISTORY, list(over), undefined), 1);
      // A question that asks for no paper is not touched.
      assertEquals(await asked(q('What was the big payment for?', { kind: 'text', item: 'wallet' }), list(over), []), 1);
   }
   assertEquals(await asked(SEND_HISTORY, list({ state: 'missing' }), []), 1);
   assertEquals(await asked(SEND_HISTORY, list({ done: true }), file('wallet')), 0);
   // The history sent here is what "where the pay arrives" waits on, and a payslip can come under "proof of your job".
   const wait = (id: string) => parseStillNeeded({ papers: [{ id, label: id, done: false, state: 'waiting_team', have: [], missing: [], asked: 0 }] });
   assertEquals([await asked(q(PAY_ASK), wait('papers_pay_lands'), file('wallet')), await asked(q(PAY_ASK), wait('papers_pay_lands'), [])], [1, 0]);
   const SLIP = q('Please send the other payslip');
   assertEquals([await asked(SLIP, wait('papers_payslips'), file('work')), await asked(SLIP, wait('papers_payslips'), file('ai_1_q1')), await asked(SLIP, wait('papers_payslips'), file('wallet'))], [1, 1, 0]);
   // Our own check's words are held the same way, also when the AI is down.
   const own = { lines: ['x'], worry: 'some', checks: [{ tone: 'warn', text: 'o', ask: PAY_ASK }] } as never;
   assertEquals((await ask('down', { needed: wait('papers_pay_lands')!, files: [], read: own })).got, []);
   assertEquals((await ask('down', { needed: wait('papers_pay_lands')!, files: file('wallet'), read: own })).got.length, 1);
});

t('typed in the chat: the AI hears of every paper it asked for', async () => {
   const typed = { at: 'x', by: 'team', words: 'typed in the chat', ref: 't1' };
   const SLIP = { id: 'papers_payslips', label: 'Payslips', done: false, have: [], missing: [], asked: 1 };
   const needed = parseStillNeeded({ ...raw({}, [SLIP]), asks: [{ ...typed, paper: 'papers_history' }, { ...typed, paper: 'papers_payslips' }, { ...typed, ref: 't2', paper: 'papers_payslips' }] })!;
   assertEquals((await ask([], { needed })).input.asked_today, [
      { by: 'team', words: 'typed in the chat', paper: 'Two months of GCash or bank history' },
      { by: 'team', words: 'typed in the chat', paper: 'Payslips' }
   ]);
});

t('no list: the same questions and the same words to the AI as before; forbidden words stay out with a list too', async () => {
   const answer = [q('Please send 2 months of history', { item: 'wallet' }), q('Was this edited?')];
   const before = await ask(answer);
   assertEquals([before.got.map((x) => x.en), before.wanted], [[BILL_ASK], ['Please send 2 months of history']]);
   assertEquals(await ask(answer, { needed: parseStillNeeded({ papers: 'x' }), notAsked: [] }), before);
   assert(!before.system.includes('still_missing') && !('on_file' in before.input));
   assertEquals((await ask([q('Is this from betting?', { kind: 'text' })], { daysReady: true, needed: list(), read: { lines: ['x'], worry: 'some' } as never })).got.map((x) => x.en), [EN]);
});

t('we hold it, complete: nobody is asked to send it again, whatever the AI writes', async () => {
   const done = list({ done: true, missing: [] });
   const WHO = q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' });
   const again = [
      q('Could you please send your GCash or Maya transaction history as requested?', { item: 'wallet' }),
      q('Please send a screenshot or PDF of your GCash or Maya transaction history.'),
      q('Can you send your full history too?', { kind: 'text' }),
      q('Can you send the complete one, all pages?', { item: 'wallet' }),
      WHO
   ];
   const words = async (...a: Parameters<typeof ask>) => (await ask(...a)).got.map((x) => x.en);
   const wanted = async (...a: Parameters<typeof ask>) => (await ask(...a)).wanted;
   assertEquals((await ask(again, { needed: done })).got.map((x) => [x.id, x.en]), [['q1', 'Who is Maria Cruz?']]);
   // Not complete, or no list: the team hears of it, the person gets the real question.
   const four = again.slice(0, 4).map((x) => x.en);
   assertEquals([await words(again, { needed: list() }), await wanted(again, { needed: list() }), await wanted(again, { needed: done })], [[WHO.en], four, []]);
   assertEquals([await words(again), await wanted(again)], [[WHO.en], four]);
   // What is IN a paper we hold may still be asked, also when it is about money they sent.
   for (const en of ['Is the ₱5,000 on Nov 14 in your history from your employer?', 'Who did you send the ₱5,000 to on Nov 14?', 'Why do you often send money to Maria Cruz?'])
      assertEquals(await words([q(en, { kind: 'text', item: 'wallet' })], { needed: done }), [en]);
   // Our own check's request for a paper we hold does not come back when the AI is down.
   const own = (ask: string) => ({ lines: ['x'], worry: 'some', checks: [{ tone: 'warn', text: 'o', ask }] }) as never;
   const PAGE = 'Please send the page of your BDO history with your ₱12,000 pay again, with the date showing above it.';
   assertEquals(await words('down', { needed: done, read: own(PAGE) }), []);
   // A row that asks for it: only the row does. The file is with us, or nobody else asks: our check's words go out.
   assertEquals(await words('down', { needed: list(), read: own(PAGE) }), []);
   for (const needed of [list({ state: 'waiting_team' }), parseStillNeeded({ papers: [] }), null]) assertEquals(await words('down', { needed, read: own(PAGE) }), [PAGE]);
   // The pay arriving is a paper of its own: judged by its own row.
   assertEquals(await words('down', { needed: done, read: own(PAY_ASK) }), [PAY_ASK]);
   const lands = list({ done: true, missing: [] }, [{ id: 'papers_pay_lands', label: 'Where your pay arrives', done: true, have: [], missing: [], asked: 0 }]);
   assertEquals(await words('down', { needed: lands, read: own(PAY_ASK) }), []);
});

t('we hold the prescription or hospital bill, complete: not asked again, also when the question says "bill"', async () => {
   const RX = { id: 'papers_bill', kind: 'proof' as const, label: 'The prescription or hospital bill', paper_kind: 'medical' };
   const rx = (done: boolean) => list({}, [{ id: 'papers_bill', label: RX.label, kind: 'medical', done, have: [], missing: [], asked: 1 }]);
   const plain = list({}, [{ id: 'papers_bill', label: 'The bill', done: true, have: [], missing: [], asked: 1 }]);
   const asked = async (en: string, item: string | null, needed: Input['needed'], row: Input['items'][number] = RX) =>
      (await ask([q(en, { item })], { items: [row], needed })).wanted.includes(en);
   const again: Array<[string, string | null]> = [
      ['Please send a clear photo of your hospital bill again.', 'papers_bill'],
      ['Could you send the hospital bill or the prescription?', null],
      ['Please send the prescription again.', 'papers_bill'],
      ['Please send the bill from the hospital again.', null]
   ];
   for (const [en, item] of again) {
      assertEquals([en, await asked(en, item, rx(true))], [en, false]);
      assertEquals([en, await asked(en, item, rx(false))], [en, true]);
      // The ordinary bill we hold never answers for it.
      assertEquals([en, await asked(en, item, plain)], [en, true]);
   }
   // Nor the other way round: the ordinary bill is asked for while we hold the medical one, and not when we hold it.
   const bill = 'Please send a clear photo of the bill again.';
   assertEquals([await asked(bill, 'papers_bill', rx(true), BILL), await asked(bill, 'papers_bill', plain, BILL)], [true, false]);
   // Another paper that only comes from a hospital is not the bill.
   for (const en of ['Please send your hospital ID.', 'Please send the medical certificate.']) assertEquals([en, await asked(en, null, rx(true))], [en, true]);
});

t('a row with a file the reader did not get: nothing is asked about it', async () => {
   const read = (marks: unknown[]) => ({ lines: ['x'], worry: 'some', marks, checks: [{ tone: 'warn', text: 'o', ask: PAY_ASK }] }) as never;
   const unseen = read([{ item: 'wallet', mark: 'unseen' }]);
   const answer = [
      q('Please send the rest of your GCash history', { item: 'wallet' }),
      q('Could you send your Maya history too?'),
      q('Please send it again'),
      q('Who is Maria Cruz?', { kind: 'text', item: 'papers_bill' })
   ];
   assertEquals((await ask(answer, { read: unseen })).got.map((x) => [x.id, x.en]), [['q1', 'Who is Maria Cruz?']]);
   assertEquals((await ask('down', { read: unseen })).got, []);
   assertEquals((await ask(answer, { read: read([{ item: 'wallet', mark: 'missing' }]) })).wanted, [answer[0].en, answer[1].en, answer[2].en]);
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
      { tone: 'note', text: 'Not asked again: asked 5 times in the last 24 hours (Payslips). A person decides.' }
   ]);
   assertEquals(saved[0].eqs, [['id', 'l1'], ['ai_read->>at', 'then']]);
   assert(isNotAskedLine(saved[0].payload.ai_read.checks[1].text));
   // What the AI would like: a note of its own, and never read as a check by an AI that writes to them.
   await noteNotAsked(svc, 'l1', [], ['Can you send the first page?', 'Can you send the first page?'].slice(0, 1));
   const note = saved[1].payload.ai_read.checks.at(-1)!;
   assertEquals([note.tone, note.text.includes('“Can you send the first page?”'), isNotAskedLine(note.text), saved[1].payload.ai_read.checks.length], ['note', true, true, 3]);
});

Deno.test('askMissing: a part of the history is asked by its exact days; without the list a person asks', async () => {
   const link = (need: string) => ({ items: [WALLET], marks: [{ item: 'wallet', mark: 'missing', need }] });
   assertEquals(missingNote(link('part'), 'read', EN), EN);
   assertEquals(missingNote(link('part'), 'read'), 'Only part of “GCash or Maya history” arrived. Please send all of it, every page.');
   assertEquals(missingNote(link('nothing'), 'read', EN), 'We did not get “GCash or Maya history”. Please send it.');
   assertEquals(missingNote(link('part'), 'history', EN), EN);
   // The days are a bank's, the link asks for "GCash or Maya history": the old words, never a bank's days under that name.
   const BANK_EN = EN.replace('GCash', 'bank');
   assertEquals(missingNote(link('part'), 'read', BANK_EN, 'bank'), 'Only part of “GCash or Maya history” arrived. Please send all of it, every page.');
   assertEquals(missingNote(link('part'), 'history', BANK_EN, 'bank'), 'The history you sent does not show the whole last month. Please send every day of the last 30 days, all pages.');
   assertEquals(missingNote(link('part'), 'read', EN, 'gcash'), EN);
   const any = { items: [{ id: 'papers_history', kind: 'proof', label: 'Two months of GCash or bank history' }], marks: [{ item: 'papers_history', mark: 'missing', need: 'part' }] };
   assertEquals([missingNote(any, 'read', BANK_EN, 'bank'), missingNote(any, 'history', BANK_EN, 'bank')], [BANK_EN, BANK_EN]);
   const run = async (still: unknown) => {
      const row = { id: 'l1', user_id: 'u1', items: [WALLET], answers: {}, files: [], ai_read: { marks: link('part').marks } };
      const svc = {
         rpc: (fn: string) => Promise.resolve(fn === 'link_missing' ? { data: { mark: 'missing', code: 'read' }, error: null } : still),
         from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row }) }) }) })
      } as never;
      const got = await askMissing(svc, 'l1', { dry: true });
      return got.message?.body ?? got.why;
   };
   const tail = ' Tap below to add it — it only takes a minute.';
   assertEquals(await run({ data: raw(), error: null }), EN + tail);
   // A file they sent for the history has no copy (it was never counted): the app does not ask again, a person looks.
   const counted = async (scans: unknown, files: unknown[]) => {
      const row = { id: 'l1', user_id: 'u1', items: [WALLET], answers: {}, files, ai_read: { marks: link('part').marks } };
      const calls: string[] = [];
      const svc = {
         rpc: (fn: string) => (calls.push(fn), Promise.resolve(fn === 'link_missing' ? { data: { mark: 'missing', code: 'read' }, error: null } : { data: raw(), error: null })),
         from: (table: string) =>
            table === 'document_scans'
               ? { select: () => ({ eq: () => ({ eq: () => Promise.resolve(scans) }) }) }
               : { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row }) }) }) }
      } as never;
      const got = await askMissing(svc, 'l1', { dry: true });
      return [got.ok, got.message?.body ?? got.why, calls.includes('still_needed_for')];
   };
   const sent = [{ item: 'wallet', path: 'a.jpg' }, { item: 'wallet', path: 'b.jpg', ask: 'q1' }];
   assertEquals(await counted({ data: [{ paths: ['a.jpg'] }, { paths: ['b.jpg', 'x.jpg'] }], error: null }, sent), [true, EN + tail, true]);
   assertEquals(await counted({ data: [{ paths: ['a.jpg'] }], error: null }, sent), [false, 'a person looks: a file they sent for the history was not counted', false]);
   assertEquals(await counted({ data: [], error: null }, sent), [false, 'a person looks: a file they sent for the history was not counted', false]);
   // It can't be told (the copies can't be read), or the link has no file for the history: as before.
   assertEquals(await counted({ data: null, error: { message: 'down' } }, sent), [true, EN + tail, true]);
   assertEquals(await counted({ data: [], error: null }, [{ item: 'work', path: 'w.jpg' }]), [true, EN + tail, true]);
   assertEquals(await run({ data: raw({ account: 'bank' }), error: null }), `Only part of “GCash or Maya history” arrived. Please send all of it, every page.${tail}`);
   assertEquals(await run({ data: null, error: { message: 'no such function' } }), 'a person asks: the list of what we hold could not be read');
});

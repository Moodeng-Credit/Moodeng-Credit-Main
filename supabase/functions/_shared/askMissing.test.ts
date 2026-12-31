import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { askMissing, missingNote, nameOf, notToAsk, payslipWords, rowsAsked, wroteAbout } from './askMissing.ts';
import { parseStillNeeded } from './stillNeeded.ts';

const PAYSLIPS = { id: 'papers_payslips', kind: 'proof', label: 'Payslips for the whole month' };
const WALLET = { id: 'wallet', kind: 'proof', label: 'GCash or Maya history' };
const OTHER_PAYSLIPS =
   'Thank you for what you sent. For this one we need a payslip, a COE that shows your pay, or your contract. Don’t have any of these? Tell us on the same page, that is okay.';

Deno.test('nameOf: a paper is named by its own label; a question, a betting item or a label we would not show is not', () => {
   assertEquals(nameOf(PAYSLIPS), '“Payslips for the whole month”');
   assertEquals(nameOf({ id: 'applicant_ask', kind: 'proof', label: 'Your payslip' }), null);
   assertEquals(nameOf({ id: 'bet_business', kind: 'proof', label: 'Proof of your business' }), null);
   assertEquals(nameOf({ id: 'ai_1_q1', kind: 'proof', label: 'Your Maya history' }), null);
   assertEquals(nameOf({ id: 'p_1', kind: 'question', label: 'Where do you work' }), null);
   assertEquals(nameOf({ id: 'p_1', kind: 'proof', label: 'What were the payments on Dec 22?' }), null);
   assertEquals(nameOf({ id: 'p_1', kind: 'proof', label: 'Receipts of the casino payments' }), null);
   assertEquals(nameOf({ id: 'p_1', kind: 'proof', label: 'Screenshot of your loan app' }), null);
   assertEquals(nameOf({ id: 'p_1', kind: 'proof', label: 'x'.repeat(71) }), null);
   assertEquals(nameOf(undefined), null);
});

Deno.test('missingNote: the read marked a paper missing: one fixed sentence by what they have to do', () => {
   const row = (need?: string) => ({
      items: [PAYSLIPS, WALLET],
      marks: [
         { item: 'papers_payslips', mark: 'missing', why: 'only Dec 15', need },
         { item: 'wallet', mark: 'ok' }
      ]
   });
   assertEquals(
      missingNote(row('part'), 'read'),
      'Only part of “Payslips for the whole month” arrived. Please send all of it, every page.'
   );
   assertEquals(missingNote(row('other_paper'), 'read'), OTHER_PAYSLIPS);
   assertEquals(
      missingNote(row('unclear'), 'read'),
      'We could not read what you sent for “Payslips for the whole month”. Please send a clear photo of the whole page, or the PDF file.'
   );
   assertEquals(missingNote(row('nothing'), 'read'), 'We did not get “Payslips for the whole month”. Please send it.');
   // A read from before the kinds existed, or a kind we don't know: still fixed words.
   assertEquals(
      missingNote(row(), 'read'),
      'What you sent for “Payslips for the whole month” was not enough. Please send it again, clear and complete.'
   );
});

Deno.test('missingNote: two missing papers get two sentences, a third is left to the page', () => {
   const items = [PAYSLIPS, WALLET, { id: 'address', kind: 'proof', label: 'Proof of address' }];
   const marks = items.map((i) => ({ item: i.id, mark: 'missing', need: 'nothing' }));
   assertEquals(
      missingNote({ items, marks }, 'read'),
      'We did not get “Payslips for the whole month”. Please send it. We did not get “GCash or Maya history”. Please send it.'
   );
});

Deno.test('missingNote: something we cannot name in fixed words stays with a person', () => {
   const ask = { id: 'applicant_ask', kind: 'proof', label: '1. What were the payments in your Maya on Dec 22?' };
   assertEquals(missingNote({ items: [ask], marks: [{ item: 'applicant_ask', mark: 'missing', need: 'answer' }] }, 'read'), null);
   // One of two cannot be named: nothing goes out, or they would be asked for half of it.
   assertEquals(
      missingNote(
         {
            items: [PAYSLIPS, ask],
            marks: [
               { item: 'papers_payslips', mark: 'missing' },
               { item: 'applicant_ask', mark: 'missing' }
            ]
         },
         'read'
      ),
      null
   );
   // The missing answer is to one of the AI's own questions: not a paper of the link, so it is not counted.
   assertEquals(
      missingNote(
         {
            items: [PAYSLIPS],
            marks: [
               { item: 'papers_payslips', mark: 'missing', need: 'part' },
               { item: 'ai_1_q1', mark: 'missing' }
            ]
         },
         'read'
      ),
      'Only part of “Payslips for the whole month” arrived. Please send all of it, every page.'
   );
   assertEquals(
      missingNote(
         {
            items: [PAYSLIPS],
            marks: [
               { item: 'papers_payslips', mark: 'ok' },
               { item: 'ai_1_q1', mark: 'missing' }
            ]
         },
         'read'
      ),
      null
   );
   assertEquals(missingNote({ items: [PAYSLIPS], marks: [{ item: 'papers_payslips', mark: 'ok' }] }, 'read'), null);
   assertEquals(missingNote({ items: [PAYSLIPS], marks: [] }, null), null);
   assertEquals(missingNote({ items: [], marks: [] }, 'history'), null);
});

Deno.test('missingNote: what our own look found has its own words, and "nothing sent" names what has no file and no answer', () => {
   assertEquals(
      missingNote({ items: [WALLET] }, 'history'),
      'The history you sent does not show the whole last month. Please send every day of the last 30 days, all pages.'
   );
   assertEquals(
      missingNote({ items: [PAYSLIPS] }, 'payslips'),
      'The payslips you sent do not cover the whole last month. Please send every payslip of the last month.'
   );
   assertEquals(
      missingNote({ items: [PAYSLIPS] }, 'unreadable'),
      'One of the files you sent could not be read. Please send a clear photo of the whole page, or the PDF file.'
   );
   const row = { items: [PAYSLIPS, WALLET], files: [{ item: 'wallet', path: 'a/b.jpg' }], answers: { papers_payslips: { text: '  ' } } };
   assertEquals(missingNote(row, 'nothing'), 'We did not get “Payslips for the whole month”. Please send it.');
   assertEquals(missingNote({ ...row, answers: { papers_payslips: { text: 'I am paid in cash' } } }, 'nothing'), null);
});

// A stand-in for the database: what link_missing says, the row, the list of what we still need, the copies we keep, and
// what was called.
const fake = (
   mark: Record<string, unknown>,
   row: Record<string, unknown> | null,
   psid: string | null = 'psid-1',
   opened = true,
   still: unknown = { papers: [], asks: [] },
   scans: unknown = { data: [], error: null }
) => {
   const calls: string[] = [];
   const client = {
      rpc: (fn: string, args: Record<string, unknown>) => {
         calls.push(`${fn}${fn === 'link_ask_again_by_app' ? `:${args.p_note}` : ''}`);
         if (fn === 'still_needed_for')
            return Promise.resolve(still === null ? { data: null, error: { message: 'down' } } : { data: still, error: null });
         return Promise.resolve({ data: fn === 'link_missing' ? mark : fn === 'link_ask_again_by_app' ? opened : null, error: null });
      },
      from: (table: string) => ({
         select: () => ({
            eq: () =>
               table === 'document_scans'
                  ? { eq: () => Promise.resolve(scans) }
                  : { maybeSingle: () => Promise.resolve({ data: table === 'users' ? { messenger_psid: psid } : row }) }
         })
      })
   };
   // deno-lint-ignore no-explicit-any
   return { client: client as any, calls };
};
const ROW = {
   id: 'l1',
   user_id: 'u1',
   items: [PAYSLIPS],
   answers: {},
   files: [],
   ai_read: { marks: [{ item: 'papers_payslips', mark: 'missing', need: 'part' }] }
};
const NOTE = 'Only part of “Payslips for the whole month” arrived. Please send all of it, every page.';
const out = (inChat = false, sent: string[] = ['Messenger'], payslips: string | null = null) => {
   const did: string[] = [];
   return {
      did,
      stepIn: () => Promise.resolve(inChat),
      payslips: () => Promise.resolve(payslips),
      send: (_s: unknown, id: string) => {
         did.push(`send:${id}`);
         return Promise.resolve({ ok: true, sent });
      }
   };
};

Deno.test('askMissing: something missing: the link opens again with our note and the message goes out', async () => {
   const db = fake({ mark: 'missing', code: 'read', app_asks: 0, skip: false }, ROW);
   const o = out();
   const res = await askMissing(db.client, 'l1', {}, o);
   assertEquals(res.ok, true);
   assertEquals(res.message, { title: 'We need a bit more from you', body: `${NOTE} Tap below to add it — it only takes a minute.` });
   assertEquals(db.calls, ['link_missing', 'still_needed_for', `link_ask_again_by_app:${NOTE}`]);
   assertEquals(o.did, ['send:l1']);
});

Deno.test('askMissing: dry shows the words and touches nothing', async () => {
   const db = fake({ mark: 'missing', code: 'read', app_asks: 1, skip: false }, ROW);
   const o = out();
   const res = await askMissing(db.client, 'l1', { dry: true }, o);
   assertEquals([res.ok, res.dry, res.asked_before], [true, true, 1]);
   assertEquals(db.calls, ['link_missing', 'still_needed_for']);
   assertEquals(o.did, []);
});

Deno.test('askMissing: not missing, left to a person, a team member in the chat, or changed meanwhile: nothing goes out', async () => {
   for (const mark of [{ mark: 'clean' }, { mark: 'problem' }, { mark: 'person' }, {}, { mark: 'missing', code: 'read', skip: true }]) {
      const db = fake(mark, ROW);
      const o = out();
      assertEquals((await askMissing(db.client, 'l1', {}, o)).ok, false);
      assertEquals([db.calls, o.did], [['link_missing'], []]);
   }
   const typing = fake({ mark: 'missing', code: 'read' }, ROW);
   const o1 = out(true);
   assertEquals(await askMissing(typing.client, 'l1', {}, o1), { ok: false, held: 'a team member is in their chat' });
   assertEquals([typing.calls, o1.did], [['link_missing', 'still_needed_for'], []]);
   const raced = fake({ mark: 'missing', code: 'read' }, ROW, 'psid-1', false);
   const o2 = out();
   assertEquals(await askMissing(raced.client, 'l1', {}, o2), { ok: false, why: 'changed meanwhile' });
   assertEquals([raced.calls, o2.did], [['link_missing', 'still_needed_for', `link_ask_again_by_app:${NOTE}`], []]);
});

Deno.test('askMissing: no fixed words fit: this send is handed to a person once, and nothing goes out', async () => {
   const ask = {
      ...ROW,
      items: [{ id: 'applicant_ask', kind: 'proof', label: 'What is this payment?' }],
      ai_read: { marks: [{ item: 'applicant_ask', mark: 'missing' }] }
   };
   const db = fake({ mark: 'missing', code: 'read' }, ask);
   const o = out();
   assertEquals((await askMissing(db.client, 'l1', {}, o)).ok, false);
   assertEquals([db.calls, o.did], [['link_missing', 'still_needed_for', 'link_ask_skip'], []]);
   const dry = fake({ mark: 'missing', code: 'read' }, ask);
   await askMissing(dry.client, 'l1', { dry: true }, out());
   assertEquals(dry.calls, ['link_missing', 'still_needed_for']);
});

const READ = { mark: 'missing', code: 'read' };
const paper = (over: Record<string, unknown> = {}) => ({
   id: 'papers_payslips',
   label: 'Payslips for the whole month',
   done: false,
   have: [],
   missing: [],
   asked: 1,
   ...over
});
const still = (...papers: unknown[]) => ({ papers, asks: [] });
const HELD = 'nothing to ask: the list says we hold it, or it came in another way';
const WROTE = 'a person reads it: they wrote to us about this paper';
const TAIL = ' Tap below to add it — it only takes a minute.';

Deno.test('the one list is read first: a paper we hold complete is not asked for, whichever door it came in by', async () => {
   const db = fake(READ, ROW, 'psid-1', true, still(paper({ done: true })));
   const o = out();
   assertEquals(await askMissing(db.client, 'l1', {}, o), { ok: false, why: HELD, code: 'read' });
   assertEquals([db.calls, o.did], [['link_missing', 'still_needed_for', 'link_ask_skip'], []]);
   const dry = fake(READ, ROW, 'psid-1', true, still(paper({ done: true })));
   assertEquals((await askMissing(dry.client, 'l1', { dry: true }, out())).why, HELD);
   assertEquals(dry.calls, ['link_missing', 'still_needed_for']);
});

Deno.test('two rows missing, one of them held: only the other is asked for', async () => {
   const items = [PAYSLIPS, { id: 'papers_gscore', kind: 'proof', label: 'Your GScore' }];
   const row = { ...ROW, items, ai_read: { marks: items.map((i) => ({ item: i.id, mark: 'missing', need: 'nothing' })) } };
   const db = fake(READ, row, 'psid-1', true, still(paper({ done: true })));
   assertEquals((await askMissing(db.client, 'l1', {}, out())).message?.body, `We did not get “Your GScore”. Please send it.${TAIL}`);
});

Deno.test('nothing sent here, and the paper waits with a person (sent another way): not asked; a bad file on this link is', async () => {
   const waiting = still(paper({ state: 'waiting_team' }));
   const db = fake({ mark: 'missing', code: 'nothing' }, { ...ROW, ai_read: { marks: [] } }, 'psid-1', true, waiting);
   assertEquals(await askMissing(db.client, 'l1', {}, out()), { ok: false, why: HELD, code: 'nothing' });
   const row = {
      ...ROW,
      files: [{ item: 'papers_payslips', path: 'a.jpg' }],
      ai_read: { marks: [{ item: 'papers_payslips', mark: 'missing', need: 'unclear' }] }
   };
   const here = fake(READ, row, 'psid-1', true, waiting, { data: [{ paths: ['a.jpg'] }], error: null });
   assertEquals(
      (await askMissing(here.client, 'l1', {}, out())).message?.body,
      `We could not read what you sent for “Payslips for the whole month”. Please send a clear photo of the whole page, or the PDF file.${TAIL}`
   );
});

Deno.test('nothing to ask only because an unread file may be the paper: wait and look again, never left to a person', async () => {
   const nothing = { mark: 'missing', code: 'nothing' };
   const received = { at: '2026-01-02T03:04:05Z', door: 'documents', files: 1, ref: 'd1', unsure: true };
   const maybe = paper({ state: 'missing', received });
   const GSCORE = { id: 'papers_gscore', kind: 'proof', label: 'Your GScore' };
   const HISTORY_ROW = { id: 'papers_history', kind: 'proof', label: 'One month of history' };
   const row = (...items: unknown[]) => ({ ...ROW, items, ai_read: { marks: [] } });
   const run = async (r: unknown, list: unknown, dry: boolean) => {
      const db = fake(nothing, r, 'psid-1', true, list);
      const o = out();
      const res = await askMissing(db.client, 'l1', { dry }, o);
      return { res, calls: db.calls, did: o.did };
   };
   for (const dry of [false, true]) {
      // All of it may be in: wait. One held for sure next to it: still wait.
      for (const [r, list] of [
         [row(PAYSLIPS), still(maybe)],
         [row(PAYSLIPS, HISTORY_ROW), still(maybe, paper({ id: 'papers_history', done: true }))]
      ]) {
         const w = await run(r, list, dry);
         assertEquals(w.res, { ok: false, why: 'a file of theirs is not read yet', mark: 'wait' });
         assertEquals([w.calls, w.did], [['link_missing', 'still_needed_for'], []]);
      }
      // Another row is open: only that one is asked for.
      const other = await run(row(PAYSLIPS, GSCORE), still(maybe), dry);
      assertEquals(other.res.ok, true);
      assertEquals([other.res.message?.body.includes('GScore'), other.res.message?.body.includes('Payslips')], [true, false]);
      // Held for sure, all of it: a person, as before.
      const sure = await run(row(PAYSLIPS), still(paper({ state: 'waiting_team' })), dry);
      assertEquals(sure.res, { ok: false, why: HELD, code: 'nothing' });
      assertEquals(sure.calls, ['link_missing', 'still_needed_for', ...(dry ? [] : ['link_ask_skip'])]);
   }
});

Deno.test('no list: the app does not ask, a person does', async () => {
   const db = fake(READ, ROW, 'psid-1', true, null);
   const o = out();
   assertEquals(await askMissing(db.client, 'l1', {}, o), {
      ok: false,
      why: 'a person asks: the list of what we hold could not be read',
      code: 'read'
   });
   assertEquals([db.calls, o.did], [['link_missing', 'still_needed_for', 'link_ask_skip'], []]);
});

Deno.test('they wrote to us about the paper: a person reads it', async () => {
   const row = {
      ...ROW,
      answers: { papers_payslips: { text: 'I can only send my bank history, this is a side job' } },
      ai_read: { marks: [{ item: 'papers_payslips', mark: 'missing', need: 'other_paper' }] }
   };
   const db = fake(READ, row);
   const o = out();
   assertEquals(await askMissing(db.client, 'l1', {}, o), { ok: false, why: WROTE, code: 'read' });
   assertEquals([db.calls, o.did], [['link_missing', 'still_needed_for', 'link_ask_skip'], []]);
   // Words under another paper don't stop this one.
   const other = {
      ...ROW,
      items: [PAYSLIPS, { id: 'papers_bill', kind: 'proof', label: 'The bill' }],
      answers: { papers_bill: { text: 'see the second page' } },
      ai_read: { marks: [...ROW.ai_read.marks, { item: 'papers_bill', mark: 'ok' }] }
   };
   assertEquals((await askMissing(fake(READ, other).client, 'l1', {}, out())).message?.body, NOTE + TAIL);

   const bill = (text: string) => wroteAbout('papers_bill', { papers_bill: { text } }, null);
   assertEquals(
      [bill('My name is on it'), bill('Name on it: Maria Cruz, my mother'), bill('   '), bill('It is on the back')],
      [false, false, false, true]
   );
   const round = { list: [{ id: 'q1', item: 'wallet' }], answers: [{ id: 'q1', a: 'I do not use GCash' }] };
   assertEquals(wroteAbout('wallet', {}, round), true);
   assertEquals(wroteAbout('wallet', {}, { list: [], answers: [], past: [round] }), true);
   assertEquals(wroteAbout('papers_bill', {}, round), false);
   assertEquals(wroteAbout('wallet', {}, { ...round, list: [{ id: 'q1', item: null }] }), false);
   assertEquals(wroteAbout('wallet', {}, { ...round, answers: [{ id: 'q1', files: 1 }] }), false);
});

Deno.test('payslips with a part missing: the days we hold and the one cut-off missing', async () => {
   const words = 'We have your payslip for Nov 16–30. We still need the one for Dec 1–15. No payslip for those days? Just tell us why.';
   for (const mark of [READ, { mark: 'missing', code: 'payslips' }]) {
      const db = fake(mark, ROW);
      const res = await askMissing(db.client, 'l1', {}, out(false, ['Messenger'], words));
      assertEquals(res.message?.body, words + TAIL);
      assertEquals(db.calls, ['link_missing', 'still_needed_for', `link_ask_again_by_app:${words}`]);
   }
   // The days could not be worked out: the old words.
   assertEquals((await askMissing(fake(READ, ROW).client, 'l1', {}, out())).message?.body, NOTE + TAIL);
   assertEquals(
      (await askMissing(fake({ mark: 'missing', code: 'payslips' }, ROW).client, 'l1', {}, out())).message?.body,
      `The payslips you sent do not cover the whole last month. Please send every payslip of the last month.${TAIL}`
   );
});

Deno.test('a payslip file with no copy: a person looks', async () => {
   const row = { ...ROW, files: ['a.jpg', 'b.jpg'].map((path) => ({ item: 'papers_payslips', path })) };
   const db = fake(READ, row, 'psid-1', true, undefined, { data: [{ paths: ['a.jpg'] }], error: null });
   assertEquals(await askMissing(db.client, 'l1', {}, out()), {
      ok: false,
      why: 'a person looks: a file they sent for the payslips was not counted',
      code: 'read'
   });
   assertEquals(db.calls, ['link_missing', 'link_ask_skip']);
});

Deno.test('missingNote: another paper came on a history or payslips row: it says which papers count', () => {
   type Args = Parameters<typeof missingNote>;
   const note = (item: { id: string; kind: string; label: string }, more?: Args[4], history: Args[2] = null, account: Args[3] = null) =>
      missingNote({ items: [item], marks: [{ item: item.id, mark: 'missing', need: 'other_paper' }] }, 'read', history, account, more);
   const RULE = { id: 'papers_history', kind: 'proof', label: 'One month of GCash or bank history' };
   const START = 'Thank you for what you sent. Here we need something else: ';
   const END = '. It is the list of money coming in and going out, with the dates.';
   const PAY = 'the history of the account your pay goes into (GCash, Maya or your bank)';
   assertEquals(
      note(RULE, { months: 1 }),
      'Thank you for what you sent. Here we need something else: the history of the account your pay goes into (GCash, Maya or your bank), every day of the last 30 days. It is the list of money coming in and going out, with the dates.'
   );
   assertEquals(note(RULE, { months: 2 }), `${START}${PAY}, every day of the last two months${END}`);
   for (const months of [1, 2, null] as const) assertEquals(note(WALLET, { months }), `${START}your GCash or Maya history${END}`);
   assertEquals(note({ id: 'bank', kind: 'proof', label: 'Bank statement' }), `${START}your bank history${END}`);
   assertEquals(note({ id: 'cf_bank', kind: 'proof', label: 'Your GCash or bank statement' }, { months: 1 }), `${START}${PAY}${END}`);
   const DAYS = 'Please send your GCash or bank history for Oct 30–Dec 29.';
   assertEquals(note(RULE, {}, DAYS), `Thank you for what you sent. Here we need something else. ${DAYS}`);
   // The days are a bank's: never under a wallet's name.
   assertEquals(note(WALLET, {}, DAYS, 'bank'), `${START}your GCash or Maya history${END}`);
   assertEquals(
      note({ id: 'papers_payslips', kind: 'proof', label: 'Proof of what you earn' }),
      'What you sent for “Proof of what you earn” is a different paper. Please send the right one.'
   );
   assertEquals(
      note({ id: 'address', kind: 'proof', label: 'Proof of address' }),
      'What you sent for “Proof of address” is a different paper. Please send the right one.'
   );
   const two = {
      items: [WALLET, PAYSLIPS],
      marks: [
         { item: 'wallet', mark: 'missing', need: 'part' },
         { item: 'papers_payslips', mark: 'missing', need: 'other_paper' }
      ]
   };
   assertEquals(
      missingNote(two, 'read', null, null, { only: new Set(['wallet']) }),
      'Only part of “GCash or Maya history” arrived. Please send all of it, every page.'
   );
   // Two sentences longer than the database keeps: the first one only, never half a sentence.
   const long = 'x'.repeat(350);
   assertEquals(missingNote(two, 'read', long), long);
   assertEquals(missingNote(two, 'read', DAYS), `${DAYS} ${OTHER_PAYSLIPS}`);
});

Deno.test('rowsAsked and notToAsk: the rows an ask is about, and which of them are not ours to ask for', () => {
   const LANDS = { id: 'papers_pay_lands', kind: 'proof', label: 'Where your pay arrives' };
   const ADDRESS = { id: 'address', kind: 'proof', label: 'Proof of address' };
   const row = {
      items: [PAYSLIPS, WALLET, LANDS, ADDRESS],
      answers: { address: { text: 'I rent' } },
      files: [
         { item: 'wallet', path: 'w.jpg' },
         { item: 'address', path: 'a.jpg' }
      ],
      marks: [
         { item: 'wallet', mark: 'missing' },
         { item: 'papers_payslips', mark: 'ok' },
         { item: 'ai_1_q1', mark: 'missing' }
      ]
   };
   const ids = (code: Parameters<typeof rowsAsked>[1]) => rowsAsked(row, code).map((i) => i.id);
   assertEquals(ids('read'), ['wallet']);
   assertEquals(ids('nothing'), ['papers_payslips', 'papers_pay_lands']);
   assertEquals(ids('history'), ['wallet']);
   assertEquals(ids('payslips'), ['papers_payslips']);
   assertEquals(ids('unreadable'), ['wallet']);
   assertEquals(ids(null), []);

   const l = (...papers: unknown[]) => parseStillNeeded(still(...papers))!;
   const file = [{ item: 'papers_payslips', path: 'a.jpg' }];
   assertEquals(notToAsk(l(paper({ done: true })), PAYSLIPS, file), true);
   assertEquals(notToAsk(l(paper({ state: 'waiting_team' })), PAYSLIPS, []), true);
   assertEquals(notToAsk(l(paper({ state: 'waiting_team' })), PAYSLIPS, file), false);
   assertEquals(notToAsk(l(paper({ done: true })), ADDRESS, []), false);
   assertEquals(notToAsk(l(), PAYSLIPS, []), false);
});

Deno.test('payslipWords: the days come from everything they sent, by any door', async () => {
   // deno-lint-ignore no-explicit-any
   type Any = any;
   const db = (tables: Record<string, Any>): Any => ({
      from: (table: string) => {
         const q: Any = new Proxy(
            {},
            {
               get: (_t, k) => (k === 'then' ? (ok: Any) => Promise.resolve(tables[table] ?? { data: [], error: null }).then(ok) : () => q)
            }
         );
         return q;
      }
   });
   const slip = (period_start: string, period_end: string) => ({
      period_start,
      period_end,
      gross_pay: 9000,
      net_pay: 8000,
      employer: 'Sample Co',
      frequency: null
   });
   const read = (...slips: ReturnType<typeof slip>[]) => ({
      readable: true,
      doc_type: 'payslip',
      currency: 'PHP',
      period_start: slips[0].period_start,
      period_end: slips[0].period_end,
      payslip: { employer: 'Sample Co', gross_pay: 9000, net_pay: 8000 },
      slips
   });
   const late = slip('2026-11-16', '2026-11-30');
   const scan = (extracted: unknown) => ({
      origin: 'proof_request',
      pre_screening_id: null,
      slot: 'l1',
      created_at: '2026-12-20T02:00:00Z',
      extracted
   });
   const scans = { data: [scan(read(late))], error: null };
   const doc = (extracted: unknown) => ({
      data: [{ id: 'd1', decision: null, created_at: '2026-12-19T02:00:00Z', extracted }],
      error: null
   });
   const words = (tables: Record<string, Any>) => payslipWords(db(tables), 'u1', 'l1', '2026-12-29');
   assertEquals(
      await words({ document_scans: scans }),
      'We have your payslip for Nov 16–30. We still need the one for Dec 1–15. No payslip for those days? Just tell us why.'
   );
   // The same payslip came in by another door before.
   assertEquals(
      await words({ document_scans: scans, income_documents: doc(read(late)) }),
      'We already have your payslip for Nov 16–30, so please don’t send it again. We still need the one for Dec 1–15. No payslip for those days? Just tell us why.'
   );
   // Our own sum is a month: no day is named.
   assertEquals(
      await words({ document_scans: scans, income_documents: doc(read(slip('2026-11-01', '2026-11-15'), late)) }),
      'Got your payslip. If you are paid twice a month, please send the other payslip too, so we can count your full month.'
   );
   // Nothing was read as a payslip: we don't say that we got one.
   assertEquals(await words({ document_scans: { data: [scan({ ...read(late), readable: false })], error: null } }), null);
   assertEquals(await words({ document_scans: scans, income_documents: { data: null, error: { message: 'down' } } }), null);
});

Deno.test('"I can’t get this" about one paper: only the other one is asked for (2027-01-01)', () => {
   const HISTORY = { id: 'papers_history', kind: 'proof', label: 'One month of GCash or bank history' };
   const BILL = { id: 'papers_bill', kind: 'proof', label: 'The prescription or hospital bill', paper_kind: 'medical' };
   const LANDS = { id: 'papers_pay_lands', kind: 'proof', label: 'Where your pay arrives' };
   const link = {
      items: [HISTORY, BILL, LANDS],
      answers: { papers_pay_lands: { text: 'My pay is in cash', missing: true } } as Record<string, { text?: string; missing?: boolean }>,
      files: [
         { item: 'papers_history', path: 'm/1.jpg' },
         { item: 'papers_bill', path: 'm/2.jpg' }
      ],
      marks: [
         { item: 'papers_history', mark: 'missing', need: 'part' },
         { item: 'papers_bill', mark: 'ok' },
         { item: 'papers_pay_lands', mark: 'missing', need: 'nothing' }
      ]
   };
   const HISTORY_WORDS = 'Only part of “One month of GCash or bank history” arrived. Please send all of it, every page.';
   assertEquals(rowsAsked(link, 'read'), [HISTORY]);
   assertEquals(missingNote(link, 'read'), HISTORY_WORDS);
   const days = 'Please send your GCash history from Dec 1 to Dec 30, all pages.';
   assertEquals(missingNote(link, 'read', days, 'gcash'), days);
   // Said without a reason: still not asked for.
   assertEquals(rowsAsked({ ...link, answers: { papers_pay_lands: { missing: true } } }, 'nothing'), []);
   // The only one missing is the one they can't get: nothing to ask, a person.
   assertEquals(missingNote({ ...link, marks: link.marks.slice(1) }, 'read'), null);
   // Nobody said "I can't get this": both, as before.
   for (const answers of [{}, { papers_pay_lands: { missing: false } }]) {
      assertEquals(rowsAsked({ ...link, answers }, 'read'), [HISTORY, LANDS]);
      assertEquals(missingNote({ ...link, answers }, 'read'), `${HISTORY_WORDS} We did not get “Where your pay arrives”. Please send it.`);
   }
});

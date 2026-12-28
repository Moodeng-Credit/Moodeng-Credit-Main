import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { askMissing, missingNote, nameOf } from './askMissing.ts';

const PAYSLIPS = { id: 'papers_payslips', kind: 'proof', label: 'Payslips for the whole month' };
const WALLET = { id: 'wallet', kind: 'proof', label: 'GCash or Maya history' };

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
   assertEquals(
      missingNote(row('other_paper'), 'read'),
      'What you sent for “Payslips for the whole month” is a different paper. Please send the right one.'
   );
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

// A stand-in for the database: what link_missing says, the row, and what was called.
const fake = (mark: Record<string, unknown>, row: Record<string, unknown> | null, psid: string | null = 'psid-1', opened = true) => {
   const calls: string[] = [];
   const client = {
      rpc: (fn: string, args: Record<string, unknown>) => {
         calls.push(`${fn}${fn === 'link_ask_again_by_app' ? `:${args.p_note}` : ''}`);
         return Promise.resolve({ data: fn === 'link_missing' ? mark : fn === 'link_ask_again_by_app' ? opened : null, error: null });
      },
      from: (table: string) => ({
         select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: table === 'users' ? { messenger_psid: psid } : row }) })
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
const out = (inChat = false, sent: string[] = ['Messenger']) => {
   const did: string[] = [];
   return {
      did,
      stepIn: () => Promise.resolve(inChat),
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
   assertEquals(db.calls, ['link_missing', `link_ask_again_by_app:${NOTE}`]);
   assertEquals(o.did, ['send:l1']);
});

Deno.test('askMissing: dry shows the words and touches nothing', async () => {
   const db = fake({ mark: 'missing', code: 'read', app_asks: 1, skip: false }, ROW);
   const o = out();
   const res = await askMissing(db.client, 'l1', { dry: true }, o);
   assertEquals([res.ok, res.dry, res.asked_before], [true, true, 1]);
   assertEquals(db.calls, ['link_missing']);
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
   assertEquals([typing.calls, o1.did], [['link_missing'], []]);
   const raced = fake({ mark: 'missing', code: 'read' }, ROW, 'psid-1', false);
   const o2 = out();
   assertEquals(await askMissing(raced.client, 'l1', {}, o2), { ok: false, why: 'changed meanwhile' });
   assertEquals(o2.did, []);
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
   assertEquals([db.calls, o.did], [['link_missing', 'link_ask_skip'], []]);
   const dry = fake({ mark: 'missing', code: 'read' }, ask);
   await askMissing(dry.client, 'l1', { dry: true }, out());
   assertEquals(dry.calls, ['link_missing']);
});

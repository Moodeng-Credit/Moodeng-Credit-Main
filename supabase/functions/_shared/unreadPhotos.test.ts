// One photo or file nobody can read refuses the whole send (George, 2026-12-22). unreadPhotos.ts. Made-up papers.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { dryAnswer } from './incomeDocDry.ts';
import { readIncomeDoc } from './incomeDocs.ts';
import { setMainAi } from './mainAi.ts';
import { makePhotoReader } from './photoReader.ts';
import { classifyRead } from './statementRead.ts';
import { leftOutLine, photoUnread, refuseUnreadFor, unreadPhotosOn } from './unreadPhotos.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const page = (month: number, extra: Any = {}) => ({
   readable: true,
   doc_type: 'gcash_history',
   institution: 'GCash',
   currency: 'PHP',
   transactions: Array.from({ length: 5 }, (_, i) => ({
      date: `2026-${month}-0${i + 1}`,
      description: `Received ${month} ${i}`,
      amount: 500 + i,
      // The balances add up, as on a real paper: one that doesn't is looked at twice.
      balance: 1000 + 500 * i + (i * (i + 1)) / 2,
      page: 1,
      source_text: 'x'
   })),
   ...extra
});
const blurry = { readable: false, doc_type: 'gcash_history', unreadable_reason: 'too blurry to read', transactions: [] };
const home = { readable: false, doc_type: 'other', unreadable_reason: 'GCash home screen, balance only, no history', transactions: [] };

/** Photo n is answered with answers[n-1]; a list there = its first, second… read. 'down' = the AI fails. */
const read = async (answers: Any[], opts: Any = {}, more: Any[] = []) => {
   setMainAi({ gemini: false, key: null });
   const asked: number[] = [];
   const fetchImpl = ((_u: Any, init: Any) => {
      const parts = JSON.parse(String(init.body)).contents[0].parts;
      const at = atob(parts.find((p: Any) => p.inlineData).inlineData.data).charCodeAt(3);
      const nth = asked.filter((x) => x === at).length;
      asked.push(at);
      const all = answers[at - 1];
      const a = Array.isArray(all) ? all[Math.min(nth, all.length - 1)] : all;
      if (a === 'down') return Promise.resolve(new Response('no', { status: 400 }));
      return Promise.resolve(
         Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(a) }] } }], usageMetadata: {} })
      );
   }) as typeof fetch;
   const files = [
      ...answers.map((_, i) => ({ name: `p${i + 1}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, i + 1]) })),
      ...more
   ];
   const photoReader = makePhotoReader({ key: () => Promise.resolve('k'), fetchImpl, alert: () => Promise.resolve() });
   return { ...(await readIncomeDoc('ds', files, { splitAccounts: true, photoReader, refuseUnread: true, ...opts })), asked };
};

Deno.test('the switch: only "on" is on', () => {
   assertEquals(
      ['on', ' ON ', 'off', '', null].map((value) => unreadPhotosOn([{ key: 'unread_photo_blocks', value }])),
      [true, true, false, false, false]
   );
   assertEquals([unreadPhotosOn([]), unreadPhotosOn(null), unreadPhotosOn([{ key: 'paper_cut_off', value: 'on' }])], [false, false, false]);
});

Deno.test('one unreadable photo refuses the whole send, wherever it is, and no row is counted', async () => {
   for (const [answers, n] of [
      [[page(10), blurry], 2],
      [[blurry, page(10)], 1],
      [[page(10), page(11), blurry, page(12)], 3]
   ] as Any[]) {
      const { read: r, doc, failed } = await read(answers);
      assertEquals([r.readable, doc?.readable, doc?.photo_unread, doc?.transactions.length, failed], [false, false, n, 0, undefined]);
      assert(r.problem?.startsWith(`photo ${n} of ${answers.length} cannot be read (too blurry to read)`), String(r.problem));
      assertEquals(doc?.doc_type, 'gcash_history');
   }
   // Next to another bank's photo (two accounts in one send) too, and also when accounts are not split.
   const bank = page(10, { doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'SAR' });
   assertEquals((await read([page(10), bank, blurry])).doc?.photo_unread, 3);
   assertEquals((await read([page(10), blurry], { splitAccounts: false })).doc?.photo_unread, 2);
   // Next to a half payslip, which is otherwise read again together.
   const half = { readable: true, doc_type: 'payslip', payslip: { employer: 'Sample Co', gross_pay: 10_000, net_pay: null } };
   assertEquals((await read([half, blurry])).doc?.photo_unread, 2);
});

Deno.test('it is read a second time first: readable then = nothing is refused', async () => {
   const { doc, asked } = await read([page(10), [blurry, page(11)]]);
   assertEquals([doc?.readable, doc?.photo_unread, doc?.transactions.length], [true, undefined, 10]);
   assertEquals(asked.filter((x) => x === 2).length, 2);
   assertEquals(asked.filter((x) => x === 1).length, 1);
   // The second try breaks on our side: the first answer stands, it is not passed.
   assertEquals((await read([page(10), [blurry, 'down']])).doc?.photo_unread, 2);
});

Deno.test('rows that do not follow from each other: that photo is read once more, and the better read counts', async () => {
   const whole = page(10);
   const skipped = { ...whole, transactions: whole.transactions.filter((_: Any, i: number) => i !== 2) };
   const better = await read([[skipped, whole], page(11)]);
   assertEquals([better.doc?.transactions.length, better.asked.filter((x) => x === 1).length, better.asked.filter((x) => x === 2).length], [10, 2, 1]);
   // No better, or our AI is down: the first read stands, nothing is refused.
   for (const again of [skipped, blurry, 'down']) {
      const same = await read([[skipped, again], page(11)]);
      assertEquals([same.failed, same.doc?.readable, same.doc?.transactions.length, same.doc?.photo_unread], [undefined, true, 9, undefined]);
   }
   // One look more, never a third.
   assertEquals((await read([[skipped, skipped, whole], page(11)])).asked.filter((x) => x === 1).length, 2);
});

Deno.test('our AI down is never their photo: the read fails as ours', async () => {
   const { failed, doc } = await read([page(10), 'down']);
   assertEquals([failed, doc], [true, null]);
});

Deno.test('a clear photo that is not proof refuses nothing, and the team is told', async () => {
   const { doc } = await read([page(10), home, page(11)]);
   assertEquals([doc?.readable, doc?.transactions.length, doc?.left_out], [true, 10, [{ page: 2, what: home.unreadable_reason }]]);
   assertEquals(leftOutLine(doc?.left_out ?? []), 'Not counted: photo 2 (GCash home screen, balance only, no history).');
   assertEquals((await read([page(10), page(11)])).doc?.left_out, undefined);
});

Deno.test('a file we cannot open next to good photos: refused, never left out', async () => {
   const heic = { name: 'IMG_1.heic', mime: 'image/heic', bytes: new Uint8Array([1, 2, 3]) };
   const scan = { name: 'scan.pdf', mime: 'application/pdf', bytes: new TextEncoder().encode('%PDF-1.4 nothing here') };
   for (const f of [heic, scan]) {
      const { read: r, doc, failed } = await read([page(10)], {}, [f]);
      assertEquals([f.name, r.readable, doc, failed], [f.name, false, null, undefined]);
      assert(r.problem?.includes(f.name));
      assertEquals(classifyRead({ read: r, doc }, { accountNames: [] }).problem, 'unreadable');
   }
});

Deno.test('switch off: exactly as before', async () => {
   const { doc, asked } = await read([page(10), blurry, home], { refuseUnread: false });
   assertEquals(
      [doc?.readable, doc?.transactions.length, doc?.photo_unread, doc?.left_out, asked.length],
      [true, 5, undefined, undefined, 3]
   );
});

Deno.test('statement step: an unread photo is asked for again, never called a wrong paper', async () => {
   const { read: r, doc } = await read([{ readable: false, doc_type: 'other', unreadable_reason: 'OTHER: photo too blurry to read' }]);
   assertEquals(classifyRead({ read: r, doc }, { accountNames: [] }).problem, 'unreadable');
   // Clear, and not a history: still a wrong paper. A list with no dates keeps its own rule.
   const wrong = await read([{ readable: false, doc_type: 'other', unreadable_reason: 'HOME: GCash wallet screen' }]);
   assertEquals(classifyRead({ read: wrong.read, doc: wrong.doc }, { accountNames: [] }).problem, 'wrong_doc');
   const undated = await read([{ readable: false, doc_type: 'gcash_history', unreadable_reason: 'NODATE: rows without a date line' }]);
   assertEquals(
      [undated.doc?.photo_unread, classifyRead({ read: undated.read, doc: undated.doc }, { accountNames: [] }).undated],
      [undefined, true]
   );
});

Deno.test('unread, or read and not proof: the words that decide', () => {
   const u = (why: string | null, doc_type = 'other', pdf = false) =>
      photoUnread({ readable: false, unreadable_reason: why, doc_type }, pdf);
   for (const why of [
      'too blurry',
      'Image is too dark',
      'text cannot be read',
      "can't be clearly read",
      'low resolution',
      'illegible',
      'glare hides the amounts',
      'completely black image',
      'blank',
      null
   ])
      assert(u(why), String(why));
   // Real answers about clear screens that are not proof.
   for (const why of [
      'GCash Inbox/Notifications screen showing notification summaries only',
      'Single GCash "Transaction Details" screen for one received transfer',
      'Zoom app home screen showing an error — not a financial document',
      'HOME: Maya wallet'
   ])
      assert(!u(why), why);
   // Refused wrongly in the first try on real papers (2026-12-22): a clear shop photo, and part of a payslip.
   assert(!u('Photo of craft shelves and goods; a certificate on the wall in the background is too small and blurry to read'));
   assert(!u('Photo of a shelving unit with snacks, craft supplies, and an unreadable framed certificate in the background; not a paper'));
   // The photo itself is what can't be read: still refused, whatever else is behind it.
   assert(u('Photo of a paper, too dark to read, with a wall in the background'));
   assert(u('Very blurry photo with a table in the background'));
   assert(!u('Payslip screenshot is cropped and incomplete; net pay and deductions are cut off', 'payslip'));
   assert(!u('Partial screenshot of a payslip showing only the earnings; net pay cannot be seen', 'payslip'));
   // A kind of paper it knew and still could not read, wherever it says so. A blank page inside a scanned PDF is normal.
   assert(u('Payslip photo; the amounts are too blurry to read', 'payslip'));
   assert(u('Low resolution screenshot of a statement where numbers are extremely pixelated', 'gcash_history'));
   assertEquals(
      [u('blank page', 'other', true), photoUnread({ readable: true, unreadable_reason: 'a bit blurry', doc_type: 'other' })],
      [false, false]
   );
});

Deno.test('the dry run says what it would do to each photo', () => {
   assertEquals(dryAnswer({ raw: blurry, text: false }).unread, true);
   assertEquals(dryAnswer({ raw: page(10), text: false }), {
      readable: true,
      unread: false,
      doc_type: 'gcash_history',
      bank: 'GCash',
      bank_guess: null,
      why: null,
      rows: 5,
      from: '2026-10-01',
      to: '2026-10-05'
   });
});

Deno.test('a caller without settings asks for the switch itself; a failed read of it is off', async () => {
   const svc = (reply: Any) =>
      ({
         from: () => ({ select: () => ({ in: () => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)) }) })
      }) as Any;
   assertEquals(await refuseUnreadFor(svc({ data: [{ key: 'unread_photo_blocks', value: 'on' }], error: null })), { refuseUnread: true });
   for (const r of [{ data: [], error: null }, { data: null, error: { message: 'x' } }, new Error('down')])
      assertEquals(await refuseUnreadFor(svc(r)), {});
});

Deno.test('part of a paper next to good photos: not refused, not counted, and marked so nobody approves it unseen', async () => {
   const part = { readable: false, doc_type: 'payslip', unreadable_reason: 'cropped: only the earnings show', transactions: [] };
   const { doc } = await read([page(10), part]);
   assertEquals(
      [doc?.readable, doc?.transactions.length, doc?.left_out],
      [true, 5, [{ page: 2, what: 'cropped: only the earnings show', paper: true }]]
   );
});

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { netPayHidden, tinyPhoto } from './hiddenPay.ts';
import { cutOffRefused, normalizeExtracted, readIncomeDoc } from './incomeDocs.ts';
import { marksNeedASign, namesASign } from './markNeedsSign.ts';
import { startList, tryInput } from './paperTry.ts';
import { halfAskOf, payMonth } from './payslipMonth.ts';

const slip = (from: string, to: string, employer: string | null, net = 8000) => ({
   period_start: from,
   period_end: to,
   gross_pay: net + 1000,
   net_pay: net,
   employer,
   frequency: null
});
Deno.test('two employers: the half we name is of one of them, and the other one’s payslip is not in the way', () => {
   const [a, b] = [slip('2026-11-01', '2026-11-15', 'Sample Foods Inc.', 6500), slip('2026-11-16', '2026-11-30', 'Test Laundry')];
   assertEquals(payMonth([a, b]).status, 'part');
   assertEquals(halfAskOf([b], [a], '2026-12-12').need, { from: '2026-11-01', to: '2026-11-15' });
   assertEquals(payMonth([a, b, slip('2026-11-01', '2026-11-15', 'Test Laundry')]).status, 'full');
});

const raw = (over: Record<string, unknown> = {}) => ({
   readable: true,
   doc_type: 'payslip',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   fields: [],
   transactions: [],
   payslip: { employer: 'Sample Foods', gross_pay: 20000, total_deductions: 1500, net_pay: 18500, ...over }
});
Deno.test('a net pay the reader names as covered is never taken from the sum', () => {
   const read = (over: Record<string, unknown>, opts = {}) => {
      const d = normalizeExtracted(raw(over), opts);
      return [d.payslip?.net_pay ?? null, d.net_pay_hidden ?? false, d.net_pay_no_words ?? false];
   };
   assertEquals(read({ hidden: ['net_pay'], net_pay_text: '' }), [null, true, false]);
   assertEquals(read({ hidden: [], net_pay_text: '' }), [18500, false, true], 'no words: it stays as read');
   assertEquals(read({ hidden: [], net_pay_text: 'NET PAY 18,500.00' }), [18500, false, false]);
   assertEquals(read({}), [18500, false, false], 'a reader that says nothing about it: as before');
   assertEquals(read({ hidden: ['net_pay'], net_pay_text: '' }, { text: true }), [18500, false, false], 'the text of a PDF hides nothing');
   assertEquals(netPayHidden({ hidden: ['total_deductions'], net_pay: 1, net_pay_text: 'NET 1' }), null);
});

/** A PNG header of this size: enough for the reader's stand-in and for the size check. */
const png = (w: number, h: number): Uint8Array<ArrayBuffer> => {
   const b = new Uint8Array(64);
   b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
   new DataView(b.buffer).setUint32(16, w);
   new DataView(b.buffer).setUint32(20, h);
   return b;
};
const readBy = async (answers: Array<Array<Record<string, unknown>>>, photos: number, refuseUnread = true) => {
   let calls = 0;
   // each call = the answers for its photos, in turn
   const photoReader = { model: 'stand-in', read: () => Promise.resolve(answers[Math.min(calls++, answers.length - 1)]) } as never;
   const out = await readIncomeDoc(
      'key',
      Array.from({ length: photos }, (_, i) => ({ name: `p${i}.png`, mime: 'image/png', bytes: png(1080, 1900) })),
      { photoReader, ...(refuseUnread ? { refuseUnread: true } : {}) }
   );
   return { doc: out.doc, calls };
};
Deno.test('named as covered: the photo is asked for again; no words copied: nothing is asked', async () => {
   const covered = await readBy([[raw({ hidden: ['net_pay'], net_pay_text: '' })]], 1);
   assertEquals(
      [covered.doc?.readable, covered.doc?.net_pay_hidden, covered.doc?.doc_type, cutOffRefused(covered.doc)],
      [false, true, 'payslip', false]
   );
   for (const refuse of [true, false]) {
      const bare = await readBy([[raw({ net_pay_text: '' })]], 1, refuse);
      assertEquals([bare.doc?.readable, bare.doc?.payslip?.net_pay, bare.doc?.net_pay_no_words, bare.calls], [true, 18500, true, 1]);
   }
   const other = await readBy([[raw()]], 1);
   assertEquals(
      [other.doc?.readable, other.doc?.payslip?.net_pay, other.doc?.net_pay_no_words],
      [true, 18500, undefined],
      'a reader that does not know the key'
   );
   const off = await readBy([[raw({ hidden: ['net_pay'], net_pay_text: '' })]], 1, false);
   assertEquals([off.doc?.readable, off.doc?.payslip?.net_pay], [true, null], 'the switch off: only taken off');
});
Deno.test('a long payslip in two photos is not refused: the second one shows the net pay', async () => {
   const top = raw({ net_pay: null, hidden: ['net_pay'], net_pay_text: '' });
   const bottom = raw({ gross_pay: null, total_deductions: null, net_pay_text: 'NET PAY 18,500.00' });
   const whole = raw({ net_pay_text: 'NET PAY 18,500.00', hidden: [] });
   const { doc } = await readBy([[top, bottom], [whole]], 2);
   assertEquals([doc?.readable, doc?.payslip?.net_pay, doc?.net_pay_hidden], [true, 18500, undefined]);
});

Deno.test('a tiny picture is a copy; a phone screenshot and a long narrow strip are not', () => {
   assertEquals([png(150, 325), png(320, 568), png(720, 1600), png(1080, 2400), png(400, 6000)].map(tinyPhoto), [
      true,
      true,
      false,
      false,
      false
   ]);
   assertEquals(tinyPhoto(new Uint8Array([1, 2, 3])), false);
});

Deno.test('a problem must name a sign a person can check', () => {
   for (const why of [
      'looks fabricated with plain fonts and lacks authentic utility layout details',
      'Generic styling and no company logo',
      'The bill appears to be made up, simple typography',
      'signs of editing',
      'no visible signs that digits were edited, but it looks fake',
      ''
   ])
      assertEquals(namesASign(why), false, why);
   for (const why of [
      'the charges do not add up to the total',
      'the total amount does not match the sum of the lines',
      'the due date is Feb 30, a date that does not exist',
      'digits in the amount are in a different font',
      'the balance was pasted over a white box',
      '"SAMPLE" is printed across it',
      'the file has a ChatGPT watermark',
      'the payslip belongs to another person',
      'the name on the statement does not match the ID',
      'it contradicts what they told us about their job',
      'printed words are misspelled',
      'The payslip has the name Juana Sample',
      'The totals look typed over.',
      'Looks photoshopped',
      'casino payments'
   ])
      assertEquals(namesASign(why), true, why);
});
Deno.test('looks alone: the paper is ok and the team gets a line; a real sign keeps everything', () => {
   const items = [
      { id: 'papers_electric', kind: 'proof', label: 'Your electric bill' },
      { id: 'q1', kind: 'question', label: 'Your job?' }
   ];
   const read = {
      lines: ['Electric bill: 1,118.75, due 4 Jan.', 'The bill looks fabricated with plain fonts.'],
      worry: 'serious' as const,
      why: ['edited'],
      reasons: ['edited'],
      marks: [{ item: 'papers_electric', mark: 'problem' as const, why: 'looks fabricated with plain fonts' }]
   };
   const out = marksNeedASign(read, items);
   assertEquals([out.marks, out.worry, out.why, out.reasons, out.lines], [
      [{ item: 'papers_electric', mark: 'ok' }],
      'some',
      [],
      [],
      read.lines
   ] as never);
   assertEquals(
      (out as { checks?: Array<{ tone: string }> }).checks?.map((c) => c.tone),
      ['note']
   );
   const real = { ...read, marks: [{ item: 'papers_electric', mark: 'problem' as const, why: 'the charges do not add up' }] };
   assertEquals(marksNeedASign(real, items), real);
   const both = marksNeedASign({ ...read, marks: [...read.marks, { item: 'q1', mark: 'problem' as const, why: 'odd' }] }, items);
   assertEquals(
      [both.marks?.[1].mark, both.worry, both.reasons],
      ['problem', 'serious', ['edited']],
      'a typed answer is left as it was, and carries the worry'
   );
   assertEquals(marksNeedASign({ ...read, reasons: ['edited', 'gambling'] }, items).worry, 'serious');
   // A paper about their income keeps its mark, and everything with it.
   for (const id of ['papers_payslips', 'papers_history', 'papers_pay_lands', 'cf_bank', 'wallet', 'work']) {
      const pay = { ...read, marks: [{ item: id, mark: 'problem' as const, why: 'looks fabricated with plain fonts' }] };
      assertEquals(marksNeedASign(pay, [{ id, kind: 'proof', label: 'x' }]), pay, id);
   }
   // Next to one of those the bill is ok, and the link is still held.
   const mixed = marksNeedASign(
      { ...read, marks: [...read.marks, { item: 'papers_payslips', mark: 'problem' as const, why: 'looks odd' }] },
      [...items, { id: 'papers_payslips', kind: 'proof', label: 'Payslips' }]
   );
   assertEquals([mixed.marks?.map((m) => m.mark), mixed.worry, mixed.reasons], [['ok', 'problem'], 'serious', ['edited']]);
});

Deno.test('the door: a list to start with, and a photo on Messenger nobody asked for', () => {
   const body = { files: [{ mime: 'image/png', base64: 'AAAA' }], door: 'messenger', paper: 'papers_history' };
   const of = (more: object) => tryInput({ ...body, ...more }) as Exclude<ReturnType<typeof tryInput>, string>;
   assertEquals(of({}).needed, startList(null));
   assertEquals(startList('I run a business').papers[1].label, 'Proof of what you earn');
   assertEquals([of({ needed: null }).needed, of({ needed: { papers: [] } }).needed], [null, { papers: [] }]);
   assertEquals([of({}).note, of({ asked: false }).note], ['Sent on Messenger', 'Sent on Messenger · unasked']);
});

Deno.test('an older payslip that does not add up and a second read with no answer: said, not asked, and never clean', async () => {
   const one = (from: string, to: string, net: number) => ({ period_start: from, period_end: to, gross_pay: 10000, net_pay: net, employer: 'Sample Foods', frequency: null, total_deductions: 1000, deduction_sections: [] });
   const send = { ...raw(), payslip: { employer: 'Sample Foods', gross_pay: 10000, total_deductions: 1000, net_pay: 9000 }, payslips: [one('2026-11-16', '2026-11-30', 9000), one('2026-11-01', '2026-11-15', 9900)] };
   let calls = 0;
   const reader = (second: () => Promise<unknown[]>) => ({ model: 'stand-in', read: () => (calls++ ? second() : Promise.resolve([send])) }) as never;
   const files = [{ name: 'p.png', mime: 'image/png', bytes: png(1080, 1900) }];
   const silent = await readIncomeDoc('key', files, { photoReader: reader(() => Promise.reject(new Error('busy'))) });
   assertEquals([silent.doc?.sums_unsure, silent.doc?.sums_off], [true, undefined]);
   calls = 0;
   const agreed = await readIncomeDoc('key', files, { photoReader: reader(() => Promise.resolve([send])) });
   assertEquals([agreed.doc?.sums_unsure, agreed.doc?.sums_off?.length], [undefined, 1]);
});

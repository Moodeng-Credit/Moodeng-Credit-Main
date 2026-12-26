// deno test --no-check --node-modules-dir=none supabase/functions/_shared/proofChecks.test.ts
// Made-up people and amounts.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { toFollowupRead } from './callFollowups.ts';
import { billNotes, type CopiedPay, historyOf, paydayChecks, type PayHistory, payslipOff, sumChecks, toCopiedPapers } from './proofChecks.ts';

const raw = (o: Record<string, unknown> = {}) => ({
   employer: 'Acme', currency: 'PHP', period_start: '2026-11-16', period_end: '2026-11-30', pay_date: '2026-11-30', paid_to: 'MariBank',
   earnings: [{ label: 'Basic', amount: 18000 }, { label: 'Allowance', amount: 2000 }],
   gross_pay: 20000, deductions: [{ label: 'Deductions', amount: 3000 }], total_deductions: 3000, net_pay: 17000, ...o
});
const one = (o: Record<string, unknown> = {}): CopiedPay => toCopiedPapers({ payslips: [raw(o)] }).payslips[0];
const bank = (o: Partial<PayHistory> = {}): PayHistory => ({
   institution: 'MariBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-12-15', money_in: [], ...o
});

Deno.test('two payslips stay two, the same one sent twice counts once, junk is left out', () => {
   const c = toCopiedPapers({ payslips: [raw(), raw(), raw({ period_start: '2026-12-01', period_end: '2026-12-15', net_pay: '18,500.50' }), raw({ net_pay: null }), 'x'] });
   assertEquals(c.payslips.map((p) => p.slip.net_pay), [17000, 18500.5]);
   assertEquals(toCopiedPapers(null), { payslips: [], histories: [], bills: [] });
   assertEquals(toCopiedPapers({ histories: [{ money_in: [{ date: 'Nov 3', amount: 5 }, { date: '2026-11-03', amount: -5 }] }] }).histories[0].money_in, []);
});

Deno.test('a payslip that adds up says so', () => {
   const [c] = sumChecks([one()], null);
   assertEquals(c, { tone: 'good', text: 'Payslip 16 Nov to 30 Nov: the numbers add up (net ₱17,000)' });
});

Deno.test('a gross that is 5,000 over its own lines is named, only after two equal reads', () => {
   const bad = one({ gross_pay: 25000 });
   assert(payslipOff(bad));
   const [twice] = sumChecks([bad], [one({ gross_pay: 25000 })]);
   assertEquals(twice.tone, 'warn');
   for (const part of ['gross says ₱25,000', 'add up to ₱20,000', '₱5,000 apart', 'net pay fits the lines']) assertStringIncludes(twice.text, part);
   // The second read is right: our misread, so nothing is said against them.
   assertEquals(sumChecks([bad], [one()])[0].tone, 'good');
   // Different each time, or no second read: never an accusation.
   for (const again of [[one({ gross_pay: 26000 })], null]) assertStringIncludes(sumChecks([bad], again)[0].text, 'by hand');
   // Not read a second time is not "read differently".
   assertEquals(sumChecks([bad], null)[0].text.includes('different numbers'), false);
});

Deno.test('lines printed outside the gross are no alarm when gross, deductions and net fit', () => {
   assertEquals(sumChecks([one({ earnings: [{ label: 'Basic', amount: 18000 }, { label: 'Meal (not taxed)', amount: 900 }] })], null)[0].tone, 'good');
});

Deno.test('pay seen landing; about that much from someone else is not it', () => {
   const [yes] = paydayChecks([one()], [bank({ money_in: [{ date: '2026-12-01', amount: 17000 }] })], '2026-12-15');
   assertEquals(yes, { tone: 'good', text: 'The ₱17,000 pay landed on 1 Dec in MariBank' });
   const [no] = paydayChecks([one()], [bank({ money_in: [{ date: '2026-11-29', amount: 16800 }] })], '2026-12-15');
   assertEquals(no.tone, 'warn');
   assertStringIncludes(no.text, 'is not in their MariBank history');
});

Deno.test('a statement that stops on payday proves nothing: it says which one to ask for', () => {
   const slips = [one(), one({ period_start: '2026-12-01', period_end: '2026-12-15', pay_date: '2026-12-15' })];
   const out = paydayChecks(slips, [bank({ period_end: '2026-11-30' })], '2026-12-15');
   assertEquals(out.length, 1);
   assertStringIncludes(out[0].text, 'Our MariBank statement stops on 30 Nov. Ask for MariBank, 30 Nov to 15 Dec.');
   assert(!/not in their/.test(out[0].text));
   assertEquals(
      out[0].ask,
      'Please send your MariBank history, from 30 Nov until today. It should show your pay arriving. If you were paid in cash, tell us.'
   );
});

Deno.test('every problem comes with the words to ask them', () => {
   const bad = one({ gross_pay: 25000 });
   assertStringIncludes(sumChecks([bad], [bad])[0].ask ?? '', 'your payslip for 16 Nov to 30 Nov');
   const [no] = paydayChecks([one()], [bank()], '2026-12-15');
   assertStringIncludes(no.ask ?? '', "We can't find your ₱17,000 pay from 30 Nov in the MariBank history");
   for (const c of [...sumChecks([one()], null), ...paydayChecks([one()], [bank({ money_in: [{ date: '2026-12-01', amount: 17000 }] })], '2026-12-15')])
      assertEquals(c.ask, undefined);
});

Deno.test("a bill in someone else's name: pointed out with who it is, or the question to ask; never a warning", () => {
   const bills = toCopiedPapers({ bills: [{ kind: 'Electric bill', name: 'REYES, MARIA C.', file: 2 }, { kind: 'bill', name: null }] }).bills;
   assertEquals(bills.length, 1);
   const [asked] = billNotes(bills, 'Juan Santos Reyes', () => null);
   assertEquals(asked.tone, 'note');
   assertStringIncludes(asked.text, 'maybe family');
   assertEquals(asked.ask, 'Your electric bill has the name REYES, MARIA C. on it. Who is that, and how are you related?');
   const [told] = billNotes(bills, 'Juan Santos Reyes', (f) => ({ item: 'b', said: f === 2 ? 'Name on it: Maria Reyes, my mother' : null }));
   assertEquals(told.ask, undefined);
   assertStringIncludes(told.text, 'They say: “Maria Reyes, my mother”');
   assertStringIncludes(billNotes(bills, 'Juan Santos Reyes', () => ({ item: 'b', said: 'My name is on it' }))[0].text, 'They said it is their own name');
   // Their own name, in any order; and no name on file to compare with.
   assertEquals(billNotes([{ kind: 'bill', name: 'Reyes, Juan S.', file: 1 }], 'Juan Santos Reyes', () => null), []);
   assertEquals(billNotes(bills, null, () => null), []);
});

const under = (item: string, said: string | null = null) => () => ({ item, said });
const billOf = (name: string, file = 1) => ({ kind: 'electric bill', name, file });

Deno.test('Filipino names: one surname however it is written; a brother or mother is not them', () => {
   for (const [bill, theirs] of [
      ['JUAN DELACRUZ', 'Juan Dela Cruz'], ['DELA CRUZ, JUAN S.', 'Juan Santos Dela Cruz'], ['Juan De La Cruz Jr.', 'Juan Dela Cruz'],
      ['ANA UY', 'Ana Uy'], ['Miguel Santos', 'Juan Miguel Santos'], ['Juan Reyes', 'REYES, JUAN'],
      ['MA TERESA CRUZ', 'Maria Teresa Santos Cruz'], ['Maria Teresa Cruz', 'Ma. Teresa Cruz'], ['Juan Sto. Domingo', 'Juan Santo Domingo']
   ])
      assertEquals(billNotes([billOf(bill)], theirs, under('b')), [], bill);
   for (const [bill, theirs] of [
      ['Maria Dela Cruz', 'Juan Dela Cruz'], ['Pedro De Los Santos', 'Ana De Los Santos'], ['Ana Santos Reyes', 'Juan Santos Reyes'], ['Ben Uy', 'Ana Uy']
   ])
      assertEquals(billNotes([billOf(bill)], theirs, under('b')).length, 1, bill);
});

Deno.test('what they wrote goes with the right bill', () => {
   // Two other names under one item: the answer is about the one it names, the other is asked.
   const two = [billOf('Maria Cruz', 1), billOf('Pedro Lim', 2)];
   const [a, b] = billNotes(two, 'Juan Reyes', under('b', 'Name on it: Maria Cruz, my mother'));
   assertStringIncludes(a.text, 'They say: “Maria Cruz, my mother”');
   assertStringIncludes(b.ask ?? '', 'Pedro Lim');
   // Answered without the name: enough for the only bill there.
   assertEquals(billNotes([two[0]], 'Juan Reyes', under('b', 'Name on it: my mother'))[0].ask, undefined);
   // Their own bill next to it doesn't make the answer unclear.
   assertEquals(billNotes([two[1], billOf('Juan Reyes', 3)], 'Juan Reyes', under('b', 'Name on it: my landlord'))[0].ask, undefined);
   // An older free note that names the person counts; one that doesn't is quoted, and still asked.
   assertStringIncludes(billNotes([two[0]], 'Juan Reyes', under('b', 'This is my mom Maria Cruz, she was admitted'))[0].text, 'They say: “This is my mom');
   const [plain] = billNotes([two[0]], 'Juan Reyes', under('b', 'Paid last week'));
   assertStringIncludes(plain.text, 'They wrote: “Paid last week”');
   assertStringIncludes(plain.ask ?? '', 'Who is that');
   // They say it is someone else's although the names look alike: shown.
   assertStringIncludes(billNotes([billOf('Juan Reyes')], 'Juan Reyes', under('b', 'Name on it: Juan Reyes, my father'))[0].text, 'my father');
});

Deno.test('a payday still to come is no question yet', () => {
   const [c] = paydayChecks([one({ pay_date: '2026-12-20' })], [], '2026-12-15');
   assertEquals([c.tone, c.ask], ['note', undefined]);
   assertStringIncludes(c.text, '20 Dec, still to come');
   // Paid early: seen landing beats the date.
   const [early] = paydayChecks([one({ pay_date: null, period_start: '2026-12-01', period_end: '2026-12-31' })], [bank({ money_in: [{ date: '2026-12-10', amount: 17000 }] })], '2026-12-15');
   assertEquals(early.tone, 'good');
});

Deno.test('a GCash history says nothing about pay that goes to a bank', () => {
   const [c] = paydayChecks([one()], [bank({ institution: 'GCash' })], '2026-12-15');
   assertStringIncludes(c.text, 'We have no MariBank statement.');
});

Deno.test('the AI cannot write our checks itself', () => {
   assertEquals(toFollowupRead({ lines: ['a'], worry: 'none', checks: [{ tone: 'good', text: 'fake' }] }), { lines: ['a'], worry: 'none' });
});

Deno.test('a file that was not read: never "we have no statement", nothing to send', () => {
   const [c] = paydayChecks([one()], [], '2026-12-15', ['bank.pdf']);
   assertStringIncludes(c.text, 'bank.pdf');
   assertEquals([c.tone, c.ask, c.text.includes('We have no')], ['warn', undefined, false]);
});

Deno.test('no account on the payslip: the ask names GCash, Maya or a bank', () => {
   const [c] = paydayChecks([one({ paid_to: null })], [], '2026-12-15');
   assertStringIncludes(c.text, 'the account it is paid to (GCash, Maya or a bank), 30 Nov to 7 Dec.');
   assertEquals(
      c.ask,
      'Please send the history of the account your pay goes into (GCash, Maya or your bank), 30 Nov to 7 Dec. It should show your pay arriving. If you were paid in cash, tell us.'
   );
   const [idr] = paydayChecks([one({ paid_to: null, currency: 'IDR' })], [], '2026-12-15');
   assertStringIncludes(idr.ask ?? '', '(your bank or e-wallet)');
});

Deno.test('a newer pay seen landing: the older ones are a note, nothing is asked', () => {
   const slips = [
      one({ paid_to: null }),
      one({ paid_to: null, period_start: '2026-10-16', period_end: '2026-10-31', pay_date: '2026-10-31', net_pay: 16000 }),
      one({ paid_to: null, period_start: '2026-10-01', period_end: '2026-10-15', pay_date: '2026-10-15', net_pay: 15000 })
   ];
   const landed = bank({ institution: 'UnionBank', period_start: '2026-11-16', money_in: [{ date: '2026-11-29', amount: 17000 }] });
   // The same statement read before without its name, and a GCash history that covers the older paydays: it goes to UnionBank.
   const out = paydayChecks(slips, [{ ...landed, institution: null }, landed, bank({ institution: 'GCash', period_start: '2026-10-01' })], '2026-12-15');
   assertEquals(out.map((c) => c.tone), ['good', 'note']);
   assertStringIncludes(out[0].text, 'landed on 29 Nov in UnionBank');
   assertStringIncludes(out[1].text, '₱15,000 on 15 Oct and ₱16,000 on 31 Oct');
   assert(out.every((c) => !c.ask));
});

Deno.test('a newer pay not seen, or a pay from another job, is still asked, by the name of the account we know', () => {
   const old = one({ paid_to: null });
   const later = one({ paid_to: null, period_start: '2026-12-01', period_end: '2026-12-15', pay_date: '2026-12-15', net_pay: 18000 });
   const landed = bank({ institution: 'UnionBank', period_end: '2026-12-01', money_in: [{ date: '2026-11-30', amount: 17000 }] });
   assertStringIncludes(paydayChecks([old, later], [landed], '2026-12-26')[1].ask ?? '', 'Please send your UnionBank history, 15 Dec to 22 Dec');
   const other = one({ employer: 'Other Example Foods', paid_to: null, period_start: '2026-10-01', period_end: '2026-10-15', pay_date: '2026-10-15', net_pay: 9000 });
   assertStringIncludes(paydayChecks([old, other], [landed], '2026-12-15')[1].ask ?? '', '(GCash, Maya or your bank)');
});

Deno.test('days no page shows never read as "the pay is not there"', () => {
   const gap = bank({ institution: 'GCash', unseen: [{ from: '2026-11-20', to: '2026-12-02' }] });
   const [c] = paydayChecks([one({ paid_to: null })], [gap], '2026-12-15');
   assertStringIncludes(c.text, "We can't see yet if the pay landed");
   assertStringIncludes(paydayChecks([one({ paid_to: null })], [{ ...gap, unseen: undefined }], '2026-12-15')[0].text, 'is not in their GCash history');
});

Deno.test('a pay whose day is not sure is never said to have landed on it: look, and ask for the page with its date', () => {
   const h = historyOf({
      doc_type: 'bank_statement', institution: 'MariBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-12-15',
      transactions: [{ date: '2026-12-01', amount: 17000, page: 2, date_unsure: true }]
   }) as PayHistory;
   const [c] = paydayChecks([one()], [h], '2026-12-15');
   assertEquals(c.tone, 'warn');
   for (const part of ['₱17,000', 'MariBank', '1 Dec?', 'not sure']) assertStringIncludes(c.text, part);
   assertStringIncludes(c.ask ?? '', 'with the date showing');
   // The same pay on a page with its date wins.
   assertEquals(paydayChecks([one()], [h, bank({ money_in: [{ date: '2026-12-01', amount: 17000 }] })], '2026-12-15')[0].tone, 'good');
});

Deno.test('the same amount on a row with no date may be this pay: never "not in their history"', () => {
   const h = historyOf({
      doc_type: 'bank_statement', institution: 'MariBank', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-12-15',
      transactions: [{ date: '2026-11-01', amount: 50, page: 1 }, { date: '', amount: 17000, page: 2 }]
   }) as PayHistory;
   const [c] = paydayChecks([one()], [h], '2026-12-15');
   assert(!c.text.includes('is not in their'), c.text);
   assertStringIncludes(c.text, 'its date does not show: look at the photo');
   assertStringIncludes(c.ask ?? '', 'the date must show on every page');
   assertStringIncludes(paydayChecks([one()], [bank()], '2026-12-15')[0].text, 'is not in their');
   // Another amount without a date says nothing about this pay.
   assertStringIncludes(paydayChecks([one()], [bank({ undated_in: [{ amount: 500, page: 2 }] })], '2026-12-15')[0].text, 'is not in their');
});

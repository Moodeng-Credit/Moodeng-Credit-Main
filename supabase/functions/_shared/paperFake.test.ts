// deno test --no-lock --no-check --node-modules-dir=none -A supabase/functions/_shared/paperFake.test.ts
// What can't be real on one paper: a day still to come, an example address. Every person, company and address is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { addressSign, afterSecondLook, dayPrinted, dayThatIsNone, isExampleAddress, isTestName, isTestNumber, madeUpSigns, nameSign, namesNobody, paidTooEarly, paymentToCome, printedInText, toPrinted, worthSecondLook } from './paperFake.ts';

const SENT = '2026-11-27';
const signs = (docType: string | null, extracted: Record<string, unknown>, printed: Parameters<typeof madeUpSigns>[0]['printed'] = null, sentDay = SENT) => madeUpSigns({ docType, extracted, printed, sentDay });

Deno.test('example addresses, as a template or an AI writes them', () => {
   for (const a of ['123 Business Avenue, New York, NY 10001', '123 Main Street', '1234 Corporate Blvd., Suite 500', '123 Main St, Anytown, USA', '45 Oak Road, Any Town', '[Company Address]', '<Street, City, State>', 'Your Company Address', 'Insert Address Here', 'Street Address, City, State ZIP', '000 Office Park', '12345 Sample Rd'])
      assertEquals(isExampleAddress(a), true, a);
});

Deno.test('real addresses are left alone, also short ones and ones that sound general', () => {
   for (const a of [
      '45 Main Street, Baguio City', '123 Main Street, Brgy. San Roque, Cebu', 'Blk 12 Lot 3 Main Road, Sunrise Village', '123 Mabini St., Quezon City', '1234 Rizal Avenue, Manila', 'Commerce Avenue, Alabang', '88 Business Park Road, Taguig',
      'Unit 1203 Corporate Center, 123 Ayala Avenue, Makati', '12F Sunny Tower, Ortigas', 'Company Address', 'Company Address: 12 Mabini St', '350 Fifth Avenue, New York, NY 10118', '10 High Street, London', 'Main Street', 'Purok 3, Sitio Maligaya', 'Dubai, UAE', 'PO Box 123, Main Post Office'
   ]) assertEquals(isExampleAddress(a), false, a);
});

Deno.test('words in a PDF are not addresses: only a real example line counts', () => {
   const page = 'Please tell us about any change in your address.\nCity, State ZIP\nCompany Address\nPrepared for: 12 Mabini St\nNet pay 9,000.00';
   assertEquals(printedInText(page).addresses, []);
   assertEquals(printedInText(`${page}\n123 Business Avenue, New York`).addresses, ['123 Business Avenue, New York']);
   // "Paid" in a sentence or a label is not a stamp.
   assertEquals(printedInText('Paid to: BPI\nDate paid 11/30').paid, undefined);
   assertEquals(printedInText('Payslip\nPAID\n').paid?.words, 'PAID');
});

Deno.test('the unreadable picture of a payslip: the example address and "no company" are one line', () => {
   const [line, ...more] = signs('other', { readable: false }, [{ addresses: ['123 Business Avenue, New York, NY'], company: null }]);
   assertEquals(more, []);
   assertStringIncludes(line, 'The address on it is an example, like in a template: “123 Business Avenue, New York, NY”, and no company name is printed.');
   // With a company on it the address still counts, and the line does not say that none is there.
   assertEquals(/no company/.test(signs('payslip', { payslip: { employer: 'Blue Lagoon Media LLC' } }, [{ addresses: ['123 Main Street'], company: 'Blue Lagoon Media LLC' }])[0]), false);
});

Deno.test('no company name and only a general address: said for a payslip, never for a named company or a bill', () => {
   const printed = (company: string | null) => [{ addresses: ['45 Business Street, New York'], company }];
   assertStringIncludes(signs('payslip', { payslip: {} }, printed(null))[0], 'No company name is printed on it, only a general address: “45 Business Street, New York”');
   assertStringIncludes(signs('payslip', { payslip: { employer: 'Company Name' } }, printed('Company Name'))[0], 'No company name');
   assertEquals(signs('payslip', { payslip: {} }, printed('Tiny Shop')), []);
   assertEquals(signs('payslip', { payslip: { employer: 'Tiny Shop' } }, printed(null)), []);
   assertEquals(signs('other', {}, printed(null)), []);
   // Nobody looked for a company: a missing name says nothing.
   assertEquals(signs('payslip', { payslip: {} }, [{ addresses: ['45 Business Street'] }]), []);
   // No company name alone is never a finding.
   assertEquals(signs('payslip', { payslip: {} }, [{ addresses: ['12 Mabini St, Cebu'], company: null }]), []);
   assertEquals(['Company Name', 'Your Company, Inc.', 'ABC Company', null, 'n/a'].map(namesNobody), [true, true, true, true, true]);
   assertEquals(['ABC Trading', 'Company Store Cebu', 'The Company Kitchen'].map(namesNobody), [false, false, false]);
});

Deno.test('an address our reader saved counts too, one in a row of payments does not', () => {
   const field = (key: string, value: string) => ({ key, label: key, value });
   assertEquals(signs('payslip', { payslip: { employer: 'Tiny Shop' }, fields: [field('employer_address', '123 Main Street, Anytown')] }).length, 1);
   assertEquals(signs('bank_statement', { transactions: [{ date: '2026-11-03', amount: -200, description: 'POS 123 Main Street Cafe', source_text: 'Nov 3, 2026 POS 123 Main Street Cafe 200.00' }] }), []);
});

Deno.test('PAID on a day still to come, on every paper that shows somebody was paid', () => {
   const paid = (date: string | null, printed: string | null = null) => [{ addresses: [], paid: { words: 'PAID', date, printed } }];
   assertStringIncludes(signs('payslip', { payslip: { pay_date: '2026-11-30' } }, paid(null))[0], 'A payslip says it was already paid (“PAID”) on 30 Nov');
   assertStringIncludes(signs('other', { readable: false }, paid('2026-11-30'))[0], 'The paper says it was already paid (“PAID”) on 30 Nov');
   assertStringIncludes(signs('remittance', {}, paid('2026-11-30'))[0], 'The paper says it was already paid');
   // A bill paid before it is due, a payslip handed out early, a day later (a clock), no date on it.
   assertEquals(signs('other', {}, paid('2026-11-30')), []);
   assertEquals(signs('payslip', { payslip: { pay_date: '2026-11-30' } }), []);
   assertEquals([signs('payslip', {}, paid('2026-11-28')), signs('payslip', {}, paid(null))], [[], []]);
});

Deno.test('a guessed year or a swapped day and month is not a finding', () => {
   // "Dec 30" sent on January 3, read with the new year; 02/01 read as February 1.
   assertEquals(paidTooEarly({ paid: 'PAID', pay_date: '2027-12-30' }, '2027-01-03'), null);
   assertEquals(paidTooEarly({ paid: 'PAID', pay_date: '2027-02-01', printed: '02/01/2027' }, '2027-01-03'), null);
   assertStringIncludes(paidTooEarly({ paid: 'PAID', pay_date: '2027-02-01', printed: 'February 1, 2027' }, '2027-01-03') ?? '', 'on 1 Feb');
   assertEquals(signs('payslip', { period_start: '2027-03-01', payslip: {} }, null, '2027-01-04'), []);
   assertEquals([dayPrinted('03/12/2026'), dayPrinted('28/12/2026'), dayPrinted('12/28/2026'), dayPrinted('Dec 28'), dayPrinted('28 Dec 2026'), dayPrinted('2026-12-28 09:15')], [null, '2026-12-28', '2026-12-28', null, '2026-12-28', '2026-12-28']);
});

const row = (date: string, source_text: string, more = {}) => ({ date, amount: 500, source_text, ...more });
Deno.test('a payment dated after the day they sent it: weekend rows and the new year are normal', () => {
   // A bank prints Saturday's payments with Monday's date.
   assertEquals(signs('bank_statement', { transactions: [row('2026-12-28', '28 Dec 2026 InstaPay 500.00')] }, null, '2026-12-26'), []);
   assertEquals(signs('bank_statement', { transactions: [row('2027-01-04', '04 Jan 2027 InstaPay 500.00')] }, null, '2026-12-30'), []);
   const late = { transactions: [row('2026-12-20', '20 Dec 2026 InstaPay 500.00'), row('2026-12-21', '21 Dec 2026 InstaPay 500.00')] };
   assertEquals(signs('gcash_history', late).length, 1);
   assertStringIncludes(signs('gcash_history', late)[0], 'A payment on it is dated 20 Dec 2026, but they sent it on 27 Nov');
   // The other account on the same send.
   assertEquals(signs('bank_statement', { transactions: [], accounts: [late] }).length, 1);
   // The year is a guess, the day is a guess, or it is only planned.
   assertEquals(signs('gcash_history', { transactions: [row('2026-12-20', 'Dec 20 9:14 AM')] }), []);
   assertEquals(signs('gcash_history', { transactions: [row('2026-12-20', '20 Dec 2026', { date_unsure: 'guess' })] }), []);
   assertEquals(paymentToCome({ date: '2026-12-20', printed: 'Scheduled for 20 Dec 2026' }, SENT, false), null);
   assertEquals(paymentToCome({ date: '2026-12-20', printed: 'Should arrive by December 20, 2026' }, SENT, false), null);
   // A receipt has one day of room, not five.
   assertEquals(!!paymentToCome({ date: '2026-11-30', printed: 'Sent on November 30, 2026' }, SENT, false), true);
});

Deno.test('dates that may lie ahead are never a finding: due dates, the end of a period, a permit, pay dates', () => {
   const f = (key: string, value: string) => ({ key, label: key, value, source_text: value });
   const fields = ['due_date', 'valid_until', 'expiry_date', 'period_end', 'statement_period_end', 'pay_date', 'payroll_date', 'next_bill_date', 'date_of_birth'].map((k) => f(k, 'December 31, 2026'));
   assertEquals(signs('other', { period_end: '2026-12-31', fields }), []);
   assertEquals(signs('payslip', { period_start: '2026-11-16', period_end: '2026-11-30', payslip: { pay_date: '2026-12-05' }, fields }), []);
   // A bill for next month, and a pay period that starts next month.
   assertEquals(signs('other', { period_start: '2026-12-16' }), []);
   assertStringIncludes(signs('payslip', { period_start: '2026-12-16', payslip: {} })[0], 'It pays for days that start on 16 Dec');
   for (const k of ['statement_date', 'as_of_date', 'date_generated', 'issue_date', 'date_issued', 'date_printed', 'bill_date', 'letter_date']) {
      assertEquals(signs('other', { fields: [f(k, 'December 20, 2026')] }).length, 1, k);
      assertEquals(signs('other', { fields: [f(k, 'November 28, 2026')] }), [], k);
   }
});

Deno.test('a day that does not exist: only written month first, with its year', () => {
   assertEquals([dayThatIsNone('February 30, 2026'), dayThatIsNone('Paid Nov 31, 2026'), dayThatIsNone('Feb 29, 2028'), dayThatIsNone('31 Nov 2026'), dayThatIsNone('0.32 Nov 2026'), dayThatIsNone('Nov 30, 2026')], ['February 30, 2026', 'Nov 31, 2026', null, null, null, null]);
   assertStringIncludes(signs('payslip', { fields: [{ key: 'pay_date', value: 'February 30, 2026' }] })[0], 'A date on it does not exist: “February 30, 2026”');
});

Deno.test('nothing on an unreadable paper counts but what was copied; the reader\'s answer is only text', () => {
   assertEquals(signs('payslip', { readable: false, period_start: '2026-12-16', fields: [{ key: 'address', value: '123 Main Street' }] }), []);
   assertEquals(toPrinted(null), { addresses: [] });
   assertEquals(toPrinted({ addresses: ['12 Mabini St', 7, null, ' null ', { a: 1 }], company: 'null', paid: { words: 'none' } }), { addresses: ['12 Mabini St'], company: null });
   assertEquals(toPrinted({ addresses: 'x', paid: { words: 'PAID', date: '2026-11-30T00:00', printed: 'Nov 30, 2026' } }), { addresses: [], paid: { words: 'PAID', date: '2026-11-30', printed: 'Nov 30, 2026' } });
   assertEquals([worthSecondLook({ addresses: ['123 Main Street'], company: 'Tiny Shop' }), worthSecondLook({ addresses: ['45 Main Street'], company: null }), worthSecondLook({ addresses: ['45 Main Street'], company: 'Tiny Shop' })], [true, true, false]);
});

Deno.test('the words are for the team: long text is cut, and they never look like the rule that turns down by itself', () => {
   const line = addressSign([`123 Main Street ${'x'.repeat(300)}`], { payPaper: true, nobody: false }) ?? '';
   assertEquals(line.length < 220, true);
   assertEquals(/carries an? .+ tag/i.test(line), false); // the words that turn somebody down by themselves (preScreeningAsk.ts)
});

Deno.test('the last days of December printed with next year, as GCash on an iPhone does: nothing to look at', () => {
   const asOf = (words: string, sentDay: string) => madeUpSigns({ docType: 'gcash_history', sentDay, extracted: { readable: true, fields: [{ key: 'as_of_date', value: words, source_text: `As of ${words}` }] } }).length;
   assertEquals(asOf('Dec 29, 2027', '2026-12-29'), 0);
   assertEquals(asOf('Dec 27, 2027', '2027-01-09'), 0); // the same screenshot, sent after New Year
   assertEquals(asOf('Dec 28, 2026', '2025-12-28'), 0);
   const row = (date: string, words: string, sentDay: string) => paymentToCome({ date, printed: `${words} Cash in 5.00` }, sentDay, true);
   assertEquals(row('2027-12-28', 'Dec 28, 2027', '2026-12-29'), null);
   // Still a finding: another day of the year, two years off, and a day in December that has not been yet.
   assertEquals([asOf('Dec 20, 2027', '2026-12-29'), asOf('Dec 29, 2028', '2026-12-29'), asOf('Dec 29, 2026', '2026-11-27')], [1, 1, 1]);
   assert(row('2026-12-29', 'Dec 29, 2026', '2026-11-27'));
   assert(paidTooEarly({ paid: 'PAID', pay_date: '2026-12-31', printed: 'Dec 31, 2026' }, '2026-11-27'));
});

Deno.test('a test name is one only when every word of it is', () => {
   for (const n of ['TESTING 3 TESTING 3 SAMPLE 3', 'Testing', 'Test3', 'Test, Employee A.', 'SAMPLE', 'Dummy User', 'Sample Name']) assertEquals(isTestName(n), true, n);
   for (const n of ['Joe Sample', 'Lina Testa', 'Demo Santos', 'Rosa T. Villar', 'DEMO******', 'T*** S*****', 'Employee Name', 'Customer', '', null]) assertEquals(isTestName(n), false, String(n));
   for (const n of ['TEST-03', 'TEST03', 'sample 1', 'TESTING']) assertEquals(isTestNumber(n), true, n);
   for (const n of ['DEMO-12', 'T-03', 'TSTG-0412', '000123', 'EMP-TEST-1', 'N/A', null]) assertEquals(isTestNumber(n), false, String(n));
});

Deno.test('a payslip from a test page: the name first, and one line for one paper', () => {
   const slip = (holder_name: string | null, employee_no: string | null = null, account: string | null = null) =>
      madeUpSigns({ docType: 'payslip', sentDay: SENT, account, extracted: { readable: true, holder_name, payslip: { employer: 'Tiny Shop' }, fields: employee_no ? [{ key: 'employee_no', label: 'Employee No.', value: employee_no }] : [] } });
   assertEquals(slip('TESTING 3 TESTING 3 SAMPLE 3', 'TEST-03').length, 1);
   assertStringIncludes(slip('TESTING 3 TESTING 3 SAMPLE 3', 'TEST-03')[0], 'The name on it is a test name, as on a page made to try out a program: “TESTING 3 TESTING 3 SAMPLE 3”');
   assertStringIncludes(slip('Lina Villar', 'TEST-03')[0], 'The employee number on it is a test number: “TEST-03”');
   assertEquals(slip('Lina Villar', '20-0113'), []);
   // On any paper, also one our reader could not use, and before anything else on it.
   assertStringIncludes(signs('gcash_history', { readable: true, holder_name: 'Dummy Account' })[0], '“Dummy Account”');
   const unread = signs(null, { readable: false }, [{ addresses: ['123 Main Street, Anytown'], name: 'Sample Employee' }]);
   assertEquals([unread.length, unread[0].includes('“Sample Employee”')], [2, true]);
});

Deno.test('a name from examples that real people have too: only on their own paper, next to an account in another name', () => {
   const said = (account: string | null, own = true, name = 'Juan P. Dela Cruz') => nameSign([name], [], { account, own }) !== null;
   assertEquals([said('Lina Villar'), said('Lina Villar', true, 'DELA CRUZ, JUAN'), said('Lina Villar', true, 'John Doe')], [true, true, true]);
   assertEquals(said('Juan Perez Dela Cruz'), false); // it is them
   assertEquals(said(null), false); // no ID check yet: nothing to compare with
   assertEquals(said('Lina Villar', false), false); // a bill can be the father's
   for (const n of ['Juan Miguel Dela Cruz', 'Juan Cruz', 'Maria Dela Cruz', 'John Dorado']) assertEquals(said('Lina Villar', true, n), false, n);
   // Somebody whose real name is a word like these.
   assertEquals(nameSign(['Sample, Tester'], [], { account: 'Tester Sample', own: true }), null);
   // The whole way: a father's electric bill, their own payslip.
   const on = (docType: string) => madeUpSigns({ docType, sentDay: SENT, account: 'Lina Villar', extracted: { readable: true, holder_name: 'Juan Dela Cruz', payslip: { employer: 'Tiny Shop' } } }).length;
   assertEquals([on('other'), on('remittance'), on('payslip'), on('gcash_history')], [0, 0, 1, 1]);
});

Deno.test('a test name on a photo counts only when the second read sees one too', () => {
   const first = toPrinted({ addresses: [], company: 'Tiny Shop', name: 'TESTING 3', employee_no: 'TEST-03' });
   assertEquals([first.name, first.employeeNo, worthSecondLook(first)], ['TESTING 3', 'TEST-03', true]);
   assertEquals(worthSecondLook(toPrinted({ addresses: [], company: 'Tiny Shop', name: 'Lina Villar', employee_no: '20-0113' })), false);
   const kept = afterSecondLook(first, toPrinted({ addresses: [], name: 'Testing 3', employee_no: 'T3ST-03' }));
   assertEquals([kept.name, kept.employeeNo], ['TESTING 3', null]);
   assertEquals(afterSecondLook(first, toPrinted({ addresses: [], name: 'Tessie Ting' })).name, null);
});

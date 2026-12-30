import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { otherNameOn } from './notAddingUp.ts';
import { AI_STAMP_WORDS, holdWords, isAiStamp, loansOn, loanWords, type ChecksInput, keepFound, looksUnreal, paperChecks } from './paperChecks.ts';
import { labelledNames, settleName, withSecondName } from './secondName.ts';

// Everyone here is made up.
const ID = 'Lina Santos Villar';
const SENT = Date.parse('2026-12-18T04:00:00Z');
const run = (docType: string, extracted: Record<string, unknown>, more: Partial<ChecksInput> = {}) =>
   paperChecks({ docType, extracted: { readable: true, period_end: '2026-11-30', ...extracted }, idName: ID, sentAt: SENT, ...more });
const holds = (...a: Parameters<typeof run>) => run(...a)?.hold;

Deno.test('a payslip must show a name, and it must be theirs', () => {
   assertEquals(holds('payslip', { holder_name: 'LINA S VILLAR' }), []);
   assertEquals(holds('payslip', { holder_name: null }), ['no_name']);
   assertEquals(holds('payslip', { holder_name: 'Employee Name' }), ['no_name']);
   assertEquals(holds('payslip', { holder_name: 'Carlo Santos Villar' }), ['name_other']);
   assertEquals(holds('payslip', { holder_name: 'LIMA S VELLAR' }), ['name_unsure']);
   assertEquals(holds('payslip', { holder_name: 'TORRES' }), ['name_unsure']);
   assertEquals(holds('payslip', { holder_name: 'Carlo Torres' }, { idName: null }), []);
});

Deno.test('other papers: no name is fine, another name is not', () => {
   assertEquals(holds('gcash_history', { holder_name: null }), []);
   assertEquals(holds('bank_statement', { holder_name: 'Carlo Torres' }), ['name_other']);
   assertEquals(holds('bank_statement', { holder_name: 'Lina Villar', accounts: [{ holder_name: 'Carlo Torres' }] }), ['name_other']);
   assertEquals(holds('business_permit', { holder_name: 'Sunny Day Trading' }), ['business_name']);
   assertEquals(holds('other', { holder_name: 'Carlo Torres' }), []);
   const sides = [{ key: 'sender', label: 'Sender', value: 'Mark Torres' }, { key: 'receiver', label: 'Receiver', value: 'Lina Villar' }];
   assertEquals(holds('remittance', { holder_name: 'Mark Torres', fields: sides }), []);
   assertEquals(holds('remittance', { holder_name: 'Mark Torres', fields: sides.slice(0, 1) }), ['name_other']);
});

Deno.test('old, changed or sent by someone else', () => {
   assertEquals(holds('payslip', { holder_name: 'Lina Villar', period_end: '2025-11-30' }), ['old']);
   assertEquals(holds('payslip', { holder_name: 'Lina Villar', period_end: '2025-11-30', slips: [{ period_end: '2026-11-15' }] }), []);
   assertEquals(holds('other', { period_end: null, fields: [{ key: 'due_date', value: '2026-08-01' }] }), ['old']);
   assertEquals(holds('gcash_history', { period_end: '2026-01-31' }), []);
   assertEquals(holds('gcash_history', {}, { madeWith: 'saved by Photoshop', reused: true }), ['edited', 'reused']);
   assertEquals(run('payslip', { readable: false }), null);
});

Deno.test('a paper our reader could not use keeps the stamp in its file, and says what to do', () => {
   const c = run('other', { readable: false }, { madeWith: 'labelled as AI-made (Content Credentials)' });
   assertEquals([c?.hold, isAiStamp(c?.made_with)], [['edited'], true]);
   assertEquals(holdWords(c!), [AI_STAMP_WORDS]);
   // Another tool keeps its own words, and is no AI stamp.
   const edited = run('payslip', { holder_name: 'Lina Villar' }, { madeWith: 'saved by Photoshop' });
   assertEquals([holdWords(edited!), isAiStamp(edited?.made_with)], [['the file was changed or made with a tool: saved by Photoshop'], false]);
});

Deno.test('every loan on a payslip, also the ones not taken', () => {
   const payslip = {
      deduction_lines: [
         { label: 'GSIS PERSONAL SHARE', amount: 3000 },
         { label: 'BIR WITHHOLDING TAX', amount: 1300 },
         { label: 'SUNNY SAVINGS BANK', amount: 4000 },
         { label: 'RURAL BANK OF SAMPLE', amount: 1500 },
         { label: 'SSS LOAN', amount: 500 },
         { label: 'COOP SHARE', amount: 100 },
         { label: 'SAMPLE COOPERATIVE DEDUCTION', amount: 200 },
         { label: 'SAMPLEBANK', amount: 1000 }
      ],
      undeducted: [{ label: 'RURAL BANK OF SAMPLE', amount: 8700 }]
   };
   assertEquals(loansOn({ payslip })?.taken, 7000);
   assertEquals(loanWords(run('payslip', { holder_name: 'Lina Villar', payslip })!), 'Loans on this payslip: ₱7,000 taken from the pay, ₱8,700 more due but not taken');
   assertEquals(loansOn({ payslip: { deduction_lines: payslip.deduction_lines.slice(0, 2) } }), null);
});

Deno.test('the second read of a name', () => {
   const says = (lines: string[], first = 'LIMA S VELLAR') => settleName(lines, first, ID).says;
   assertEquals(labelledNames(['Employee Name: LINA S VILLAR Employee No. 6100', 'Company Name: Sunny Corp', 'NAME', 'Carlo Torres']), ['LINA S VILLAR', 'Carlo Torres']);
   assertEquals(says(['DEPARTMENT OF SAMPLES', 'Name: LINA S VILLAR', 'Net Pay 12,000']), 'theirs');
   assertEquals(says(['6100 LINA S VILLAR Teacher I']), 'theirs');
   assertEquals(says(['Name: LIMA S VELLAR']), 'unsure');
   assertEquals(says(['Net Pay 12,000']), 'unsure');
   assertEquals(says([]), 'unsure');
   assertEquals(says(['Name: CARLO M TORRES', 'Approved by: Lina Villar'], 'CARLO M TORES'), 'other');
   assertEquals(says(['CARLO TORRES', 'sent to Lina Villar'], 'CARLO TORRES'), 'unsure');
   assertEquals(says(['Name: LORNA CRUZ'], 'CARLO TORRES'), 'unsure');
});

Deno.test('a name put right passes; two reads that disagree wait for a person and nobody is asked', () => {
   const doc = { holder_name: 'LIMA S VELLAR' as string | null };
   const right = withSecondName(doc, { first: 'LIMA S VELLAR', second: 'LINA S VILLAR', says: 'theirs' });
   assertEquals([right.holder_name, holds('payslip', right)], ['LINA S VILLAR', []]);
   const unsure = withSecondName({ holder_name: 'CARLO TORRES' as string | null }, { first: 'CARLO TORRES', second: 'LORNA CRUZ', says: 'unsure' });
   assertEquals(holds('payslip', unsure), ['name_unsure']);
   assertEquals(otherNameOn({ doc_type: 'payslip', extracted: unsure }, ID), null);
   assertEquals(otherNameOn({ doc_type: 'payslip', extracted: { holder_name: 'CARLO TORRES' } }, ID), 'CARLO TORRES');
   assertEquals(holdWords(run('payslip', unsure)!), ['the name is hard to read: CARLO TORRES or LORNA CRUZ']);
   assertEquals(holdWords(run('payslip', { holder_name: 'Carlo Torres', period_end: '2025-11-30' })!), ['the name on it is Carlo Torres, not Lina Santos Villar', 'it is old: up to Nov 30, 2025']);
});

Deno.test('an app screen with no year printed: a wrongly guessed year is not an old paper', () => {
   const screen = (source_text: string, date = '2025-12-10') => ({ holder_name: null, period_end: date, transactions: [{ date, source_text }] });
   assertEquals(holds('remittance', screen('Lina Villar Sent 1,500')), []);
   assertEquals(holds('remittance', screen('10 Dec 2025 Lina Villar Sent 1,500')), ['old']);
   // One year later is still old, or not here yet.
   assertEquals(holds('remittance', screen('Lina Villar Sent 1,500', '2025-08-10')), ['old']);
   assertEquals(holds('remittance', screen('Lina Villar Sent 1,500', '2026-09-01')), ['old']);
   // A payslip prints its year.
   assertEquals(holds('payslip', { ...screen('Basic pay 1,500'), holder_name: 'Lina Villar' }), ['old']);
});

Deno.test('a date or an address that can not be real holds any paper, in the words of the shared rule', () => {
   const c = run('payslip', { holder_name: 'Lina Villar', payslip: { employer: 'Tiny Shop' } }, { printed: [{ addresses: ['123 Main Street, Anytown'], company: 'Tiny Shop' }] });
   assertEquals(c?.hold, ['made_up']);
   assertEquals(holdWords(c)[0].startsWith('the address on it is an example, like in a template: “123 Main Street, Anytown”'), true);
   assertEquals(c && looksUnreal(c), true);
   const row = { date: '2027-01-20', amount: 5, source_text: '20 Jan 2027 Cash in 5.00' };
   assertEquals(holds('gcash_history', { transactions: [row] }), ['made_up']);
   // Next to another reason both stay.
   assertEquals(holds('gcash_history', { transactions: [row] }, { madeWith: 'saved by Photoshop' }), ['edited', 'made_up']);
   assertEquals(holds('payslip', { holder_name: 'Lina Villar' }, { printed: [{ addresses: ['12 Mabini St'], company: null }] }), []);
});

Deno.test('a later look at the name alone keeps what the file and the print said when it came', () => {
   const before = { v: 1, hold: ['edited', 'no_name', 'made_up'], made_with: 'labelled as AI-made', made_up: ['The address on it is an example.'], sample: null };
   const now = run('payslip', { holder_name: 'Lina Villar' });
   assertEquals(keepFound(now, before)?.hold, ['edited', 'made_up']);
   assertEquals(keepFound(now, before)?.made_with, 'labelled as AI-made');
   // Only told (a page of a money history): it stays told, and is not held now.
   assertEquals(keepFound(now, { hold: [], made_with: 'labelled as AI-made', made_up: ['x'] })?.hold, []);
   assertEquals(keepFound(null, { hold: ['sample'], sample: ['Sample payslip'] })?.hold, ['sample']);
   assertEquals([keepFound(now, null), keepFound(null, null)], [now, null]);
});
